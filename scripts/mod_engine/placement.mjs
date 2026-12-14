import {travelTarget, sampleTerrain, placementProbe} from "./travel.mjs";
import {storageRoundTrip} from "./storage.mjs";
import {travelLoaded} from "./visits.mjs";

export async function testPlacement(driver,steps,blocks,biomes,storage) {
    const {ev,chat,ask,key,click,shot,waitEv,sleep,press,screen:SCREEN,phase,inWorld} = driver;
	// Travel to a fresh chunk in this disposable world, wait for the
	// client and server to agree on the position, then use real mouse input.
	const [x,z] = await ev("(() => { const p = EaglerMods.getState().player; return [Math.floor(p.x) + 768, Math.floor(p.z) + 768]; })()");
	const y = 220;
	if (![x,z].every(Number.isInteger)) throw Error("Missing player position");
	await chat("/gamemode creative");
	await sleep(450);
	const target = travelTarget(x,y,z);
	const look = pitch => chat(target.teleport(pitch));
	const travelStart = Date.now();
	steps.destination = [x,y,z];
	steps.loaded = await travelLoaded(driver,x,y,z,-90);
	phase("travel", travelStart);
	// Query generated terrain through the same public Java methods used
	// by mods, then check a sample against the integrated server.
	if (biomes.length) {
		const until = Date.now()+60000;
		let terrain;
		do {
			terrain = await ev("(" + sampleTerrain + ")(" + x + "," + z + ")");
			if (!steps.initialTerrain) steps.initialTerrain = terrain;
			if (!terrain.pending) break;
			await sleep(800);
		} while (Date.now() < until);
		steps.observed = terrain.observed;
		steps.biomeSamples = terrain.samples;
		steps.unloadedSamples = terrain.pending;
		if (!terrain.samples) throw Error("Client did not receive the destination terrain");
		const sample = steps.observed.find(([name]) => biomes.includes(name)) || steps.observed[0];
		if (!sample || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(sample[0])) throw Error("No biome at destination");
		steps.checkedBiome = sample;
		steps.checkedModdedBiome = biomes.includes(sample[0]);
		steps.biomeMatches = await ask("biome " + sample[1].join(" ") + " " + sample[0]);
		if (!steps.biomeMatches) throw Error("Client and server biome checks disagreed");
	}
	await chat(`/fill ${x-3} ${y-1} ${z-3} ${x+3} ${y-1} ${z+3} minecraft:smooth_stone`);
	await chat(`/fill ${x-2} ${y} ${z-2} ${x+2} ${y+3} ${z+2} minecraft:air`);
	steps.block = blocks.has(steps.item) ? steps.item : "minecraft:oak_planks";
	await chat("/item replace entity @s hotbar.0 with " + steps.block);
	if (storage) {
		steps.storage = {item:"minecraft:lapis_lazuli", quantity:3, control:"minecraft:amethyst_shard"};
		await chat("/item replace entity @s hotbar.7 with " + steps.storage.item + " " + steps.storage.quantity);
		await chat("/item replace entity @s hotbar.6 with " + steps.storage.control);
	}
	await look(-90);
	await sleep(1700);
	await click(512,384);
	await sleep(700);
	await look(60);
	steps.atDestination = await ask(target.atBlock);
	if (!steps.atDestination) throw Error("Server position differs from placement platform");
	await waitEv(`(() => {
		const p = EaglerMods.getState().player;
		return p && Math.hypot(p.x - ${x+0.5},p.y - ${y},p.z - ${z+0.5}) < 0.25;
	})()`, 15000, "client position on platform");
	steps.position = await ev("(({x,y,z}) => [x,y,z])(EaglerMods.getState().player)");
	await sleep(1000);
	await key("1","Digit1",49);
	const readHand = `(() => {
		const p = EaglerMods.getState().player;
		return {yaw:p.yaw,pitch:p.pitch,slot:p.selectedHotbarSlot,item:p.mainHand};
	})()`;
	steps.hand = await ev(readHand);
	await waitEv(`((hand) => hand.slot === 0 && hand.item === ${JSON.stringify(steps.block)})(${readHand})`,
		15000, "placement item in selected slot");
	steps.hand = await ev(readHand);
	steps.serverHeld = await ask("items entity @s weapon.mainhand " + steps.block);
	if (!steps.serverHeld) throw Error("Server selected item differs from the client");
	const probe = `(${placementProbe})(${x},${y},${z+1})`;
	const waitForHit = async (height, name) => {
		const expected = [x,height,z+1].join(",");
		const until = Date.now()+30000;
		do {
			steps[name] = await ev(probe);
			if (steps[name].target?.join(",") === expected) return;
			await sleep(500);
		} while (Date.now() < until);
		throw Error("Crosshair did not reach " + expected);
	};
	await waitForHit(y-1,"placementHit");
	await press("right",90);
	steps.placed = await ask(`block ${x} ${y} ${z+1} ${steps.block}`);
	await key("9","Digit9",57);
	if (steps.placed) {
		const start = Date.now();
		do {
			steps.section = await ev(probe);
			if (steps.section.layers) break;
			await sleep(650);
		} while (Date.now()-start < 60000);
		steps.sectionWait = Date.now()-start;
	}
	await sleep(3800);
	await key("F1","F1",112);
	await sleep(550);
	await shot("placed");
	await key("F1","F1",112);
	if (!steps.placed) throw Error("Server did not confirm placement of " + steps.block);
	await waitForHit(y,"blockHit");
	await press("right",100);
	if (storage) await waitEv(`!!${SCREEN}`,15000,"a storage screen after right-click");
	await sleep(700);
	steps.blockScreen = await ev(SCREEN);
	if (steps.blockScreen) {
		await shot("block-screen");
		if (storage) {
			await storageRoundTrip(driver,[x,y,z+1],steps.block,steps.storage);
		} else {
			await key("Escape","Escape",27);
			await waitEv(inWorld,12000,"return from block screen");
		}
		await sleep(650);
	} else if (storage) throw Error("Storage interaction did not open a screen");
	await press("left",160);
	steps.broken = await ask(`block ${x} ${y} ${z+1} minecraft:air`);
	if (!steps.broken) throw Error("Server did not confirm block removal");
	await waitEv(inWorld, 10000, "play after block removal");
	if (!steps.section?.layers) throw Error("No rendered layers at the placed block within 60 seconds");
}
