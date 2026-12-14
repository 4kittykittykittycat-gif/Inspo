import {preparePlatform} from "./menus.mjs";
import {commandReply} from "./signals.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {travelLoaded} from "./visits.mjs";
import {aimAtShape} from "./workbench.mjs";

// Keep samples inside a continuous roof. Snow on top of the leaves or
// outside their footprint does not demonstrate ground-level accumulation.
export function canopyPlot([x,y,z]) {
    const columns=[];
    for (let i=5;i<=14;i++) for (let j=-4;j<=5;j++) columns.push([x+i,y,z+j]);
    return {columns,from:[x+4,y,z-5],to:[x+15,y,z+6]};
}

export function canopyColumn([x,y,z]) {
    return [-1,0,1,2,3,4].map(dy=>({at:[x,y+dy,z]}));
}

// Serialized to Chromium. Missing chunks return null in clientBlocks.
// Don't accept snow above the ceiling or a partially loaded column.
export function matchColumn(ids,ground) {
    return ids.length===6 && ids[0]==="minecraft:grass_block" && ids[1]===ground &&
        ids[2]==="minecraft:air" && ids[3]==="minecraft:air" && ids[4]==="minecraft:air" &&
        ids[5]==="minecraft:oak_leaves";
}

export async function checkCanopy(driver,result) {
    const {ask,waitEv,sleep,shot}=driver;
    const weather=mode=>commandReply(driver,"weather "+mode+" 300","Set the weather to "+mode,true);
    result.clear=await weather("clear");
    await preparePlatform(driver,result);
    const {columns,from,to}=canopyPlot(result.platform);
    result.from=from;
    result.to=to;
    const offset=([x,y,z],dy)=>[x,y+dy,z].join(" ");
    const fill=(dy,id)=>commandReply(driver,"fill "+offset(from,dy)+" "+offset(to,dy)+" "+id+" keep",
        "Successfully filled 144 block(s)",true);
    await fill(-1,"minecraft:grass_block");
    await fill(4,"minecraft:oak_leaves[persistent=true]");
    const positions=columns.flatMap(canopyColumn);
    const read=samples=>"("+clientBlocks+")("+JSON.stringify(samples)+")";
    const initial="(ids=>ids.length==="+positions.length+" && ids.every((_,i)=>i%6!==0 || ("+
        matchColumn+")(ids.slice(i,i+6),'minecraft:air')))("+read(positions)+")";
    await waitEv(initial,60000,"empty ground below continuous leaves");
    result.empty=columns.length;
    result.rain=await weather("rain");
    const cells=columns.map(at=>({at}));
    const landed=await waitEv("(ids=>ids.includes('minecraft:snow') && ids)("+read(cells)+")",
        120000,"snow forming below leaves");
    const index=landed.indexOf("minecraft:snow");
    result.at=columns[index];
    result.accumulated=landed.filter(id=>id==="minecraft:snow").length;
    result.stopped=await weather("clear");
    const samples=canopyColumn(result.at);
    result.client=await waitEv("(ids=>("+matchColumn+")(ids,'minecraft:snow') && ids)("+read(samples)+")",
        30000,"intact canopy above new snow");
    result.server=[];
    for (const [i,{at}] of samples.entries()) {
        const id=result.client[i]+(i===0?"[snowy=true]":i===5?"[persistent=true]":"");
        if (!await ask("block "+at.join(" ")+" "+id)) throw Error("Server disagrees on "+id+" at "+at);
        result.server.push(id);
    }
    const [x,y,z]=result.at;
    // Compute the selection angle from the new eye position.
    const view=await travelLoaded(driver,x,y,z-1,50);
    if (!await ask("entity @s[x="+(x+.5)+",y="+y+",z="+(z-.5)+",distance=..0.1]"))
        throw Error("Server did not reach the snow observation point");
    result.hit=await aimAtShape(driver,view,result.at);
    await sleep(1700);
    await shot("canopy-snow");
}
