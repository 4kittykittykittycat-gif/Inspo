import {reopenWorld} from "./storage.mjs";
import {travelLoaded} from "./visits.mjs";
import {travelTarget} from "./travel.mjs";

// Each member already has a single before/after persistence check. Keep
// paid station services last so their XP check runs immediately on rejoin.
// A merchant must spend any emeralds before face storage is withdrawn.
const order=["armor","crops","faceStorage","terminal","market","entities","stations"];

// A plot without a reload has no persistence boundary. Multiple requested
// reloads within one crop sequence stay independent.
export const saveCrop=plots=>plots?.filter(plot=>plot.reload).length===1;
export function saveMembers(available) {
    const members=order.filter(k=>available[k]);
    if (members.length<2) throw Error("--share-save requires at least two independent persistence checks");
    return members;
}

// A separate height keeps even a large pen or a multi-block network from
// overwriting another test. Walk back through the actual checks in reverse
// order. Server inventory, blocks and entities are never restored by us.
export function saveFloor(index) {
    if (!Number.isInteger(index) || index<0 || index>=order.length) throw Error("Invalid platform index");
    return 220+10*index;
}

async function resume(driver,entry) {
    const [x,y,z]=entry.platform;
    // Return to the recorded viewpoint's platform with a confirmed server
    // position. Individual checks acquire their own targets and UI again.
    await travelLoaded(driver,x,y,z,0);
    await driver.waitEv(`((p)=>p && Math.hypot(p.x-(${x+.5}),p.y-(${y}),p.z-(${z+.5}))<.1)(EaglerMods.getState().player)`,
        driver.worldMs,"return to persistence platform");
    if (!await driver.ask(travelTarget(x,y,z).atBlock) || !await driver.ask("entity @s[gamemode=survival]"))
        throw Error("Lost position or survival during shared save");
}

export function groupedChecks(driver,steps,checks,members,plots) {
    const result={},selected=saveMembers({...checks,crops:checks.crops && saveCrop(plots)});
    if (selected.length!==members.length || selected.some((k,i)=>members[i]!==k))
        throw Error("Persistence participants differ from the plan");
    for (const [k,run] of Object.entries(checks)) {
        if (!members.includes(k)) result[k]=run;
        else result.sharedSave??=()=>runTogether(driver,steps,checks,members);
    }
    return result;
}

async function runTogether(driver,steps,checks,members) {
    const start=Date.now();
    const report=steps.sharedSave={members,prepared:[],confirmed:[]};
    async function prepare(i) {
        const name=members[i],floor=saveFloor(i);
        let boundary=false;
        await checks[name]({...driver,saveFloor:floor,sharedSave:async entry=>{
            if (boundary || entry!==steps[name] || entry?.platform?.length!==3 ||
                !entry.platform.every(Number.isSafeInteger) || entry.platform[1]!==floor ||
                entry.disconnected || entry.reopened || entry.world)
                throw Error("Invalid save boundary for "+name);
            boundary=true;
            report.prepared.push({name,platform:[...entry.platform],ms:Date.now()-start});
            if (i+1<members.length) {
                await prepare(i+1);
                await resume(driver,entry);
            } else {
                const saved=Date.now();
                await reopenWorld({...driver,shot:s=>driver.shot("shared-"+s)},report);
                report.reloadMs=Date.now()-saved;
            }
            if (!report.disconnected || !report.world || !report.reopened ||
                report.prepared.length!==members.length) throw Error("Incomplete shared world save");
            // These facts all refer to the same observed save. Each caller
            // still has its original independent post-reload assertions.
            entry.sharedSave=true;
            entry.disconnected=report.disconnected;
            entry.world=report.world;
            entry.reopened=report.reopened;
        }});
        if (!boundary || !steps[name]?.reopened) throw Error("Missing save boundary for "+name);
        report.confirmed.push({name,ms:Date.now()-start});
    }
    await prepare(0);
    if (report.confirmed.length!==members.length) throw Error("Incomplete post-reload checks");
}
