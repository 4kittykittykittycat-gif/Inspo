// Use real survival clicks to insert distinct items around an End portal.
// Prepare an empty vanilla frame in a disposable world. The driver never
// writes a filled frame, the inventory cost, block data or a portal block.
import {preparePlatform} from "./menus.mjs";
import {aim,selectInput} from "./workbench.mjs";
import {clientProperty} from "./pairs.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {reopenWorld} from "./storage.mjs";
import {generatedWorld} from "./world_evidence.mjs";
import {waitForTicking} from "./placement.mjs";

const empty="minecraft:end_portal_frame",open="minecraft:end_portal";
export function readPortal({frame,field,items,...rest}) {
    const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_.-]+$/.test(v);
    if (Object.keys(rest).length || !id(frame) || frame===empty || frame===open ||
        typeof field!=="string" || !/^[a-z_][a-z0-9_]*$/.test(field) ||
        !Array.isArray(items) || items.length!==12 || !items.every(id) ||
        new Set(items.map(s=>s.split(":")[1])).size!==12)
        throw Error("Expected a frame, saved field and twelve distinct eye items");
    return {frame,field,items};
}

export function portalPlan([x,y,z],spec) {
    const frames=[],center=[];
    for (const [dx,dz,yaw,facing] of [[0,1,0,"south"],[-1,0,90,"west"],[0,-1,180,"north"],[1,0,-90,"east"]]) {
        for (let n=-1;n<=1;n++) {
            const pos=r=>[x-r*dx+n*dz,y,z-r*dz-n*dx];
            const item=spec.items[frames.length],at=pos(2),stand=pos(3);
            const initial=empty+"[eye=false,facing="+facing+"]";
            const final=spec.frame+"[eye=true,facing="+facing+"]{"+spec.field+":"+JSON.stringify(item.split(":")[1])+"}";
            frames.push({at,stand,yaw,facing,item,initial,final});
        }
    }
    for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++) center.push({at:[x+dx,y,z+dz]});
    return {frames,center};
}

export function confirmInsert(events,{at,item},face) {
    if (events.length!==2 || !["client","server"].every(side=>events.some(e=>
        e.side===side && e.item===item && e.hand==="MAIN_HAND" && e.dimension==="minecraft:overworld" &&
        e.face===face && e.at.every((v,i)=>v===at[i]) && e.at.length===3)))
        throw Error("Missing or repeated portal interaction for "+item);
}

async function verify(driver,rows) {
    const checks=[];
    for (let i=0;i<rows.length;i+=9) {
        const conditions=rows.slice(i,i+9);
        const replies=await driver.query(conditions);
        if (replies.length!==conditions.length) throw Error("Missing portal checks");
        const wrong=replies.findIndex(line=>!/\[CHAT\] Test passed$/.test(line));
        if (wrong>=0) throw Error("Portal state mismatch for "+conditions[wrong]);
        checks.push({conditions,replies});
    }
    return checks;
}

async function inspect(driver,spec,items) {
    const states=items.map(({at,facing,final,initial})=>({at,facing,filled:!!final,block:final || initial}));
    const rows=states.map(p=>"block "+p.at.join(" ")+" "+p.block);
    const server=await verify(driver,rows);
    const client=await driver.waitEv(`(()=>{
        const states=${JSON.stringify(states)},blocks=(${clientBlocks})(states),property=${clientProperty};
        const results=states.map((s,i)=>blocks[i]===(s.filled?${JSON.stringify(spec.frame)}:${JSON.stringify(empty)}) &&
            property(s.at,"eye",String(s.filled)) && property(s.at,"facing",s.facing));
        return results.every(Boolean) && results;
    })()`,driver.worldMs,"portal frame states");
    return {server,client};
}

async function centerCheck(driver,center,id) {
    const server=await verify(driver,center.map(p=>"block "+p.at.join(" ")+" "+id));
    const client=await driver.waitEv(`(a=>a.length===9 && a.every(v=>v===${JSON.stringify(id)}) && a)
        ((${clientBlocks})(${JSON.stringify(center)}))`,driver.worldMs,"portal interior "+id);
    return {server,client};
}

export async function testPortal(driver,spec,report) {
    const {ask,chat,count,press,shot,log,waitEv,worldMs}=driver;
    await preparePlatform(driver,report);
    const {frames,center}=portalPlan(report.platform,spec);
    const unfilled=f=>({...f,final:null});
    for (let i=0;i<frames.length;i+=6)
        await driver.sendCommands(frames.slice(i,i+6).map(f=>"/setblock "+f.at.join(" ")+" "+f.initial));
    report.initial=await inspect(driver,spec,frames.map(unfilled));
    report.empty=await centerCheck(driver,center,"minecraft:air");
    const click=async (frame,item,accepted)=>{
        const {at,stand,yaw}=frame;
        const step={at,item,accepted};
        report.uses.push(step);
        await selectInput(driver,item);
        const total=()=>count("entity @s container.* "+item);
        step.before=await total();
        if (step.before<1 || !await ask("entity @s[gamemode=survival]")) throw Error("Missing survival portal input");
        const hit=step.hit=await aim(driver,stand,yaw,47,at);
        if (hit.face!=="UP") throw Error("Missed portal frame surface");
        const start=log.length;
        await press("right",0);
        step.after=await total();
        const events=step.events=generatedWorld(log.slice(start)).uses;
        confirmInsert(events,{at,item},hit.face);
        if (step.before-step.after!==Number(accepted)) throw Error("Unexpected eye cost for "+item);
        step.state=await inspect(driver,spec,[accepted ? frame : unfilled(frame)]);
        if (!accepted && !await ask("items entity @s weapon.mainhand "+item))
            throw Error("Duplicate eye left the player's hand");
    };
    report.uses=[];
    for (const frame of frames.slice(0,-1)) await click(frame,frame.item,true);
    const last=frames.at(-1);
    await click(last,frames[0].item,false);
    const partial=[...frames.slice(0,-1),unfilled(last)];
    report.before=await inspect(driver,spec,partial);
    report.inactive=await centerCheck(driver,center,"minecraft:air");
    await shot("portal-duplicate");
    await reopenWorld(driver,report);
    const p=await driver.ev("EaglerMods.getState().player");
    report.activeChunk=await waitForTicking(driver,p.x,p.z,log.length);
    report.restored=await inspect(driver,spec,partial);
    report.closed=await centerCheck(driver,center,"minecraft:air");
    if (!await ask("items entity @s weapon.mainhand "+frames[0].item))
        throw Error("Duplicate eye missing after rejoin");
    await shot("portal-restored");
    await click(last,last.item,true);
    report.completed=await inspect(driver,spec,frames);
    report.portal=await centerCheck(driver,center,open);
    await chat("/tp @s "+[last.stand[0]+.5,last.stand[1],last.stand[2]+.5,last.yaw,24].join(" "));
    await waitEv("Math.abs(EaglerMods.getState().player.pitch-24)<.1",worldMs,"portal view");
    await shot("portal-complete");
}
