import {programComputer} from "./computer.mjs";
import {preparePlatform} from "./menus.mjs";
import {placementProbe} from "./travel.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {screenProbe} from "./screen_probe.mjs";

// A station behind the player and an unobstructed test block in front.
// The station is a fixture. Only mouse input touches the recipe output.
export async function prepareWorkbench(driver,report) {
    const {chat,ask,waitEv} = driver;
    await preparePlatform(driver,report);
    const [x,y,z] = report.platform;
    // The client may know all the floor block IDs while the renderer
    // still has no geometry. Check the work area before any recipe input.
    const floor=[[x,y-1,z-1],[x,y-1,z],[x,y-1,z+1],[x+1,y-1,z+1]];
    const start=Date.now();
    await waitEv(`${JSON.stringify(floor)}.every(p=>(${placementProbe})(...p).layers)`,
        Math.min(driver.worldMs,120000),"workbench floor meshes");
    report.floorReady={floor,ms:Date.now()-start};
    report.station = [x,y,z-1];
    const at = report.station.join(" ");
    await chat("/setblock " + at + " minecraft:crafting_table");
    if (!await ask("block "+at+" minecraft:crafting_table")) throw Error("No server crafting table");
    await waitForClient(report.station,"minecraft:crafting_table",waitEv);
    // A pack can require a one-time conversion on use. Exercise it with
    // player input and verify the new block before supplying ingredients.
    if (driver.workbenchConversion) {
        const expected=driver.workbenchConversion;
        const change=report.conversion={expected};
        await chat("/item replace entity @s hotbar.8 with minecraft:air");
        await driver.key("9","Digit9",57);
        await waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",20000,"empty hand slot");
        change.hit=await aim(driver,[x,y,z],180,60,report.station);
        if (await ask("items entity @s weapon.mainhand *")) throw Error("Expected empty hand for conversion");
        await driver.press("right",110);
        await waitForClient(report.station,expected,waitEv);
        if (!(change.server=await ask("block "+at+" "+expected)))
            throw Error("Server did not confirm workbench conversion to "+expected);
        await waitEv(driver.inWorld,20000,"workbench converted without opening a screen");
        await driver.shot("workbench-converted");
    }
    return {station:report.station,position:[x,y,z],test:[x,y,z+1]};
}

export async function waitForClient(at,id,waitEv,timeout=30000) {
    await waitEv(`(${clientBlocks})([{at:${JSON.stringify(at)}}])[0]===${JSON.stringify(id)}`,
        timeout,"client block " + id);
}

// Selecting a slot can beat the server's replacement packet. A previous
// test may already have a different stack in the same position.
export async function selectInput(driver,item,components="",timeout=20000) {
    await driver.chat("/item replace entity @s hotbar.6 with "+item+components);
    await driver.key("7","Digit7",55);
    const held=await driver.waitEv(`((p)=>p.selectedHotbarSlot===6 && p.mainHand===${JSON.stringify(item)} &&
        p.mainHand)(EaglerMods.getState().player)`,timeout,"selecting "+item);
    if (!await driver.ask("items entity @s weapon.mainhand "+item))
        throw Error("Server hand mismatch for "+item);
    return held;
}

export function aligned(p,x,y,z,yaw,pitch) {
    if (!p) return false;
    const turn=Math.abs((p.yaw-yaw)%360);
    return Math.hypot(p.x-x,p.y-y,p.z-z)<0.06 && Math.abs(p.pitch-pitch)<0.05 &&
        Math.min(turn,360-turn)<0.05;
}

export async function alignCamera(driver,position,yaw,pitch) {
    const {chat,waitEv,ev,ask} = driver;
    const [x,y,z] = position;
    const view=`(${aligned})(EaglerMods.getState().player,${x+.5},${y},${z+.5},${yaw},${pitch})`;
    // A toggled block can have the same outline. A redundant teleport
    // leaves the server waiting for acknowledgement while the client
    // already reports the old hit. The next use would be discarded.
    if (!await ev(view)) {
        await chat(`/tp @s ${x+.5} ${y} ${z+.5} ${yaw} ${pitch}`);
        await waitEv(view,20000,"camera alignment");
        if (!await ask(`entity @s[x=${x+.5},y=${y},z=${z+.5},distance=..0.25]`))
            throw Error("Server did not confirm aim position");
    }
    return view;
}

export async function aim(driver,position,yaw,pitch,at) {
    const view=await alignCamera(driver,position,yaw,pitch);
    return driver.waitEv(view+` && ((hit)=>hit.target?.join(",")==="${at.join(",")}" && hit)((${placementProbe})(${at.join(",")}))`,
        20000,"crosshair on " + at);
}

// The middle of a block may be air. Resolve the current selection shape,
// including any change after opening a door, before aiming at a solid part.
export function selectionBoxes(at,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",pos="net/minecraft/core/BlockPos";
    const call=(o,n,d,a=[])=>r.invokeVirtual(o,n,d,a);
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const p=r.invokeStatic(pos,"containing","(DDD)L"+pos+";",at);
    const state=call(level,"getBlockState","(L"+pos+";)Lnet/minecraft/world/level/block/state/BlockState;",[p]);
    const shape=call(state,"getShape","(Lnet/minecraft/world/level/BlockGetter;L"+pos+
        ";)Lnet/minecraft/world/phys/shapes/VoxelShape;",[level,p]);
    const list=call(shape,"toAabbs","()Ljava/util/List;");
    const n=r.invokeInterface(list,"java/util/List","size","()I",[]);
    if (!Number.isSafeInteger(n) || n<=0 || n>65536) throw Error("Unusable outline at "+at);
    const vector=(o,name)=>{
        const v=call(o,name,"()Lnet/minecraft/world/phys/Vec3;");
        return ["x","y","z"].map(k=>call(v,k,"()D"));
    };
    const centers=[];
    for (let i=0;i<n;i++) {
        const box=r.invokeInterface(list,"java/util/List","get","(I)Ljava/lang/Object;",[i]);
        centers.push(vector(box,"getCenter"));
    }
    return {eye:vector(player,"getEyePosition"),centers};
}

export function aimAngles(at,{eye,centers}) {
    const point=p=>Array.isArray(p) && p.length===3 && p.every(Number.isFinite);
    if (!point(eye) || !point(at) || !Array.isArray(centers) || !centers.every(point))
        throw Error("Invalid selection geometry");
    let best;
    for (const center of centers) {
        if (center.some(c=>c<0 || c>1)) continue;
        const [x,y,z]=center.map((v,i)=>at[i]+v-eye[i]);
        const d=Math.hypot(x,y,z);
        if (!d || (best && best.distance<=d)) continue;
        const yaw=-Math.atan2(x,z)*180/Math.PI;
        const pitch=-Math.atan2(y,Math.hypot(x,z))*180/Math.PI;
        best={yaw,pitch,distance:d,center};
    }
    if (!best) throw Error("No part of the selection shape inside "+at);
    return best;
}

export async function aimAtShape(driver,position,at) {
    const geometry=await driver.ev(`(${selectionBoxes})(${JSON.stringify(at)})`);
    const view=aimAngles(at,geometry);
    const aimHit=await aim(driver,position,view.yaw.toFixed(5),view.pitch.toFixed(5),at);
    return {...aimHit,view};
}

export async function openWorkbench(driver,station,report) {
    const {ev,key,press,waitEv,screen} = driver;
    // Start with an empty slot so no held item can consume the right click.
    await key("9","Digit9",57);
    report.stationHit = await aim(driver,station.position,180,60,station.station);
    await press("right",110);
    await waitEv("!!" + screen,30000,"crafting table screen");
    report.menu = await ev(`(${screenProbe})("summary")`);
    if (report.menu?.name !== "CraftingScreen") throw Error("Unexpected table menu " + report.menu?.name);
}

export async function useCraftedBlock(driver,station,report,sequence,total) {
    const {chat,ask,key,press,waitEv,sleep,shot} = driver;
    const {position,test} = station;
    const {output,toggle} = report;
    const [x,y,z] = test;
    const at = test.join(" ");
    const is = block=>ask("block " + at + " " + block);
    if (!await is("minecraft:air")) throw Error("Occupied test position");
    const keyName = String(report.outputSlot+1);
    await key(keyName,"Digit"+keyName,keyName.charCodeAt(0));
    await waitEv(`EaglerMods.getState().player.mainHand === ${JSON.stringify(output)}`,15000,"holding crafted stack");
    if (!await ask("items entity @s weapon.mainhand " + output)) throw Error("Server did not equip crafted stack");
    report.floorHit = await aim(driver,position,0,60,[x,y-1,z]);
    // Placement and toggles are single uses. Queue both mouse edges before
    // a slow frame can turn a timed hold into four ticks of auto-repeat.
    await press("right",0);
    report.placed = await is(output);
    if (!report.placed) throw Error("No placed " + output);
    await waitForClient(test,output,waitEv);
    report.afterUse = await total();
    if (report.afterUse !== report.after-1) throw Error("Placement did not consume one " + output);
    await key("9","Digit9",57);
    report.blockHit = await aimAtShape(driver,position,test);
    await waitEv(`(${placementProbe})(${test.join(",")}).layers`,45000,"rendered block section");
    await sleep(1800);
    await shot("built-" + sequence);
    if (station.afterPlace) await station.afterPlace();
    if (report.computer)
        await programComputer(driver,report.computer,station,output,report.program={},sequence);
    if (report.pair) {
        // Compare the shared edge and the same face after removing its
        // neighbor. Keep the viewpoint fixed for the two captures.
        const next = report.neighbor = {at:[x+1,y,z],view:[x+.75,y,z-2]};
        const check = id => ask("block "+next.at.join(" ")+" "+id);
        if (!await check("minecraft:air")) throw Error("Occupied neighbor position");
        await key(keyName,"Digit"+keyName,keyName.charCodeAt(0));
        await waitEv(`EaglerMods.getState().player.mainHand === ${JSON.stringify(output)}`,15000,"holding second block");
        if (!await ask("items entity @s weapon.mainhand "+output)) throw Error("Missing second block");
        next.floor = await aim(driver,[x+1,y,z-1],0,60,[x+1,y-1,z]);
        await press("right",0);
        if (!await check(output) || !await is(output)) throw Error("Server did not confirm the pair");
        await waitForClient(next.at,output,waitEv);
        next.remaining = await total();
        if (next.remaining !== report.afterUse-1) throw Error("Pair did not consume second "+output);
        await key("9","Digit9",57);
        // Measure the outline from the comparison position. A fixed
        // pitch can overshoot thin blocks and hit the floor behind them.
        await alignCamera(driver,next.view,0,29);
        next.hit = await aimAtShape(driver,next.view,next.at);
        await waitEv(`(${placementProbe})(${next.at.join(",")}).layers`,45000,"rendered neighbor section");
        await key("F1","F1",112);
        try {
            await sleep(1800);
            await shot("pair-"+sequence);
        } finally { await key("F1","F1",112); }
    }
    if (toggle) {
        const state = v=>output + "[" + toggle.property + "=" + v + "]";
        report.initialState = await is(state(toggle.before));
        if (!report.initialState) throw Error("Unexpected initial block state");
        await press("right",0);
        report.changed = await is(state(toggle.after));
        if (!report.changed) throw Error("Right click did not toggle " + output);
        await sleep(800);
        await shot("changed-" + sequence);
        // An open door or trapdoor may no longer intersect the original ray.
        report.changedHit = await aimAtShape(driver,position,test);
        await press("right",0);
        report.reset = await is(state(toggle.before));
        if (!report.reset) throw Error("Block did not return to starting state");
    }
    await chat("/gamemode creative");
    try {
        if (!await ask("entity @s[gamemode=creative]")) throw Error("Failed to switch to creative");
        if (report.pair) {
            const next=report.neighbor;
            const {yaw,pitch}=next.hit.view;
            next.removalHit=await aim(driver,next.view,yaw.toFixed(5),pitch.toFixed(5),next.at);
            await press("left",150);
            next.removed=await ask("block "+next.at.join(" ")+" minecraft:air");
            if (!next.removed || !await is(output)) throw Error("Unexpected result removing neighbor");
            await waitForClient(next.at,"minecraft:air",waitEv);
            await waitForClient(test,output,waitEv);
            await key("F1","F1",112);
            try {
                await sleep(1800);
                await shot("single-"+sequence);
            } finally { await key("F1","F1",112); }
            await alignCamera(driver,position,0,48);
        }
        report.removalHit = await aimAtShape(driver,position,test);
        await press("left",150);
        report.removed = await is("minecraft:air");
        if (!report.removed) throw Error("Server did not remove " + output);
        await waitForClient(test,"minecraft:air",waitEv);
        await shot("removed-" + sequence);
    } finally {
        await chat("/gamemode survival");
    }
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Failed to return to survival");
}
