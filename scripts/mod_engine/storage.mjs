import {hoverSlot, screenProbe, transferSlots} from "./screen_probe.mjs";

export async function openWorldList(driver) {
    const {ev,click,waitEv,sleep,screen} = driver;
    await sleep(1500);
    await click(512,366);
    await waitEv(`/SelectWorld/.test(${screen} || "")`,60000,"saved worlds screen");
    const until = Date.now()+30000;
    let worlds;
    do {
        worlds = await ev(`(${screenProbe})("worlds")`);
        if (worlds) break;
        await sleep(500);
    } while (Date.now() < until);
    if (worlds?.size !== 1 || !worlds.first) throw Error("Expected one named world after saving");
    return worlds;
}

// The local profile starts empty. Use the one world that we just left. Exercise
// the normal save and selection flows, including their worker shutdown/startup.
export async function reopenWorld(driver, evidence) {
    if (driver.sharedSave) return driver.sharedSave(evidence);
    const {ev, key, click, shot, waitEv, sleep, screen, inWorld, worldMs} = driver;
    const read = mode => ev(`(${screenProbe})(${JSON.stringify(mode)})`);
    await key("Escape","Escape",27);
    await waitEv(`/PauseScreen/.test(${screen} || "")`,15000,"pause menu");
    const pause = await read("pause");
    if (!pause?.disconnect?.active) throw Error("Save and quit button missing");
    await shot("pause");
    await click(...pause.disconnect.point);
    await waitEv(`/TitleScreen/.test(${screen} || "")`,worldMs,"return to title after saving");
    evidence.disconnected = true;
    await shot("saved");
    let worlds = await openWorldList(driver);
    evidence.world = worlds.first;
    if (driver.worldSelection) worlds = await driver.worldSelection(worlds);
    if (worlds.first !== evidence.world) throw Error("Selected world changed");
    await click(...worlds.point);
    await sleep(500);
    const selected = await read("worlds");
    if (selected?.first !== worlds.first || !selected?.play?.active) throw Error("Could not select saved world");
    await shot("world-list");
    await click(...selected.play.point);
    await waitEv(inWorld,worldMs,"reopened world");
    await sleep(2000);
    if (!await ev(inWorld)) throw Error("Disconnected on reopen");
    evidence.reopened = true;
    await shot("reopened");
}

// Click on both ends of the transfer. The source, cursor and destination must
// all agree before the caller can check authority on the integrated server.
export async function transferStack(driver, item, quantity, withdraw, prefix="") {
    const {ev, click, sleep, shot, key, waitEv, inWorld} = driver;
    const read = () => ev(`(${screenProbe})("slots")`);
    const before = await read();
    const {from,to} = transferSlots(before,item,withdraw);
    if (from.stack.count !== quantity) throw Error("Unexpected stack size before transfer");
    await click(...from.point,from.index);
    await sleep(300);
    const cursor = await read();
    const empty=slot=>cursor.slots.some(s=>s.index===slot.index && s.player===slot.player && !s.stack);
    if (cursor?.carried?.id !== item || cursor.carried.count !== quantity || !empty(from) || !empty(to))
        throw Error("Cursor did not pick up " + item);
    await click(...to.point,to.index);
    await sleep(600);
    const after = await read();
    const source = after.slots.find(s => s.index === from.index);
    const dest = after.slots.find(s => s.index === to.index);
    if (!source || source.stack || after.carried || dest?.stack?.id !== item || dest.stack.count !== quantity)
        throw Error("Transfer did not update both slots and clear cursor");
    await shot(prefix + (withdraw ? "withdrawn" : "deposited"));
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"closing container");
    return {title:before.title, from:from.index, to:to.index};
}

// Run in the page while the menu is open. Count the entire menu to catch
// ghost stacks, a stuck cursor or a move between two player slots.
export function wheelSlots(menu,item,playerIndex,quantity,stored) {
    if (!menu || menu.carried) return null;
    const stacks = menu.slots.filter(slot => slot.stack?.id === item);
    const source = stacks.find(slot => slot.index === playerIndex && slot.player);
    const dest = stacks.find(slot => !slot.player);
    if (stacks.length !== (stored ? 2 : 1) || source?.stack.count !== quantity-stored ||
            (dest?.stack.count ?? 0) !== stored) return null;
    return {player:source.index, carried:source.stack.count, container:dest?.index, stored};
}

export async function wheelTransfer(driver,item,quantity,withdraw) {
    const {ev,wheel,shot,key,waitEv,inWorld} = driver;
    const read = `(${screenProbe})("slots")`;
    const menu = await ev(read);
    const source = menu.slots.find(s => s.player && s.stack?.id === item);
    if (!source || !wheelSlots(menu,item,source.index,quantity,withdraw ? 1 : 0))
        throw Error("Unexpected inventory before scrolling " + item);
    // SDL and GLFW scale one 100-pixel browser wheel delta to one step.
    const deltaY = withdraw ? -100 : 100;
    // Reopening a menu can recenter the pointer after its slots appear.
    // Require a fresh in-game hover before issuing the single wheel step.
    await hoverSlot(driver,...source.point,source.index);
    await wheel(...source.point,deltaY);
    const args = [item,source.index,quantity,withdraw ? 0 : 1].map(v => JSON.stringify(v));
    const after = await waitEv(`(${wheelSlots})(${read},${args})`,15000,"one item moved by wheel");
    await shot(withdraw ? "wheel-withdrawn" : "wheel-deposited");
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"closing container after scrolling");
    return {deltaY,hovered:source.index,...after};
}

// Other checks may already have recovered items from a different container.
// Reserve two unused IDs before writing either slot. Keep the subsequent
// whole-inventory totals exact so duplicate stacks are still detected.
export async function prepareStorage({count,chat}) {
    const total=id=>count("entity @s container.* "+id);
    const unused=[];
    for (const name of ["lapis_lazuli","amethyst_shard","flint","prismarine_shard","quartz","clay_ball"]) {
        const id="minecraft:"+name;
        if (await total(id)===0) unused.push(id);
        if (unused.length===2) break;
    }
    if (unused.length!==2) throw Error("Need two distinct unused storage items");
    const [item,control]=unused,quantity=3;
    await chat("/item replace entity @s hotbar.7 with "+item+" "+quantity);
    await chat("/item replace entity @s hotbar.6 with "+control);
    if (await total(item)!==quantity || await total(control)!==1) throw Error("Unexpected initial storage counts");
    return {item,quantity,control};
}

export async function storageRoundTrip(driver, position, block, evidence) {
    const {ask, count, shot, waitEv, sleep, press, screen} = driver;
    const at = position.join(" ");
    const inv = "entity @s container.*";
    const box = "block " + at + " container.*";
    const {item, quantity, control} = evidence;
    async function assertCounts(stored) {
        const checks = [[box,item,stored], [inv,item,quantity-stored], [inv,control,1]];
        const result = [];
        for (const [where,id,expected] of checks) {
            const actual = await count(where + " " + id);
            if (actual !== expected) throw Error(`Expected ${expected} of ${id} in ${where}, got ${actual}`);
            result.push(actual);
        }
        return {stored:result[0], carried:result[1], control:result[2]};
    }
    async function transfer(withdraw) {
        const result = await transferStack(driver,item,quantity,withdraw);
        return {...result, server:await assertCounts(withdraw ? 0 : quantity)};
    }
    async function reopen() {
        await press("right",100);
        await waitEv(`!!${screen}`,15000,"reopening the container");
        await sleep(600);
    }
    if (driver.wheel) {
        evidence.wheel = [];
        for (const withdraw of [false,true]) {
            const result = await wheelTransfer(driver,item,quantity,withdraw);
            result.server = await assertCounts(withdraw ? 0 : 1);
            evidence.wheel.push(result);
            await reopen();
        }
    }
    evidence.deposit = await transfer(false);
    await reopenWorld(driver,evidence);
    evidence.blockRestored = await ask("block " + at + " " + block);
    if (!evidence.blockRestored) throw Error("Missing container after reload");
    evidence.restored = await assertCounts(quantity);
    await reopen();
    await shot("storage-reopened");
    evidence.withdraw = await transfer(true);
}
