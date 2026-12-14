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
    report.station = [x,y,z-1];
    const at = report.station.join(" ");
    await chat("/setblock " + at + " minecraft:crafting_table");
    if (!await ask("block "+at+" minecraft:crafting_table")) throw Error("No server crafting table");
    await waitForClient(report.station,"minecraft:crafting_table",waitEv);
    return {station:report.station,position:[x,y,z],test:[x,y,z+1]};
}

export async function waitForClient(at,id,waitEv) {
    await waitEv(`(${clientBlocks})([{at:${JSON.stringify(at)}}])[0]===${JSON.stringify(id)}`,
        30000,"client block " + id);
}

export async function aim(driver,position,yaw,pitch,at) {
    const {chat,waitEv} = driver;
    const [x,y,z] = position;
    await chat(`/tp @s ${x+.5} ${y} ${z+.5} ${yaw} ${pitch}`);
    return waitEv(`((hit)=>hit.target?.join(",")==="${at.join(",")}" && hit)((${placementProbe})(${at.join(",")}))`,
        20000,"crosshair on " + at);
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
    await press("right",90);
    report.placed = await is(output);
    if (!report.placed) throw Error("No placed " + output);
    await waitForClient(test,output,waitEv);
    report.afterUse = await total();
    if (report.afterUse !== report.after-1) throw Error("Placement did not consume one " + output);
    await key("9","Digit9",57);
    // The center ray at 60 degrees misses a narrow post or pane. A 48 degree
    // pitch aims through the center and also works for a lower slab.
    report.blockHit = await aim(driver,position,0,48,test);
    await waitEv(`(${placementProbe})(${test.join(",")}).layers`,45000,"rendered block section");
    await sleep(1800);
    await shot("built-" + sequence);
    if (toggle) {
        const state = v=>output + "[" + toggle.property + "=" + v + "]";
        report.initialState = await is(state(toggle.before));
        if (!report.initialState) throw Error("Unexpected initial block state");
        await press("right",90);
        report.changed = await is(state(toggle.after));
        if (!report.changed) throw Error("Right click did not toggle " + output);
        await sleep(800);
        await shot("changed-" + sequence);
        // An open door or trapdoor may no longer intersect the original ray.
        await press("right",90);
        report.reset = await is(state(toggle.before));
        if (!report.reset) throw Error("Block did not return to starting state");
    }
    await chat("/gamemode creative");
    try {
        if (!await ask("entity @s[gamemode=creative]")) throw Error("Failed to switch to creative");
        await aim(driver,position,0,48,test);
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
