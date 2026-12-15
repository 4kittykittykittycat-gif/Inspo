// Survival input on a fixed field or tree. Commands prepare the fixtures,
// then the checks only observe real client and server changes and pickups.
import {preparePlatform} from "./menus.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {checkPlane} from "./area_tools.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {randomTicks,clientAge} from "./crops.mjs";
import {placementProbe} from "./travel.mjs";
import {waitForTicking} from "./placement.mjs";

const wheat="minecraft:wheat",wood="minecraft:oak_log",leaves="minecraft:oak_leaves";
const air="minecraft:air",sapling="minecraft:oak_sapling",axe="minecraft:diamond_axe";
export function readHarvest(data) {
    if (!data || !(data.field || data.tree || data.decay) ||
            Object.keys(data).some(k=>!["field","tree","decay"].includes(k)) ||
            ("decay" in data && data.decay!==true) ||
            ("field" in data && data.field!==true && data.field!=="single")) throw Error("Expected a harvest case");
    if ("tree" in data) {
        const t=data.tree;
        if (!t || typeof t.crouch!=="boolean" || typeof t.replant!=="boolean" ||
                !Number.isInteger(t.damage) || t.damage<1 || t.damage>6 || Object.keys(t).length!==3)
            throw Error("Expected crouch, replant and axe damage");
    }
    return data;
}

export function plot([x,y,z]) {
    return Array.from({length:9},(_,i)=>[x+i%3-1,y,z+2+Math.floor(i/3)]);
}

export function trees([x,y,z]) {
    return [...Array.from({length:6},(_,i)=>[x,y+i,z+3]),
        [x-2,y+3,z+3],[x+2,y+4,z+3],[x,y+6,z+3]];
}

export function treeTrial(tree,control) {
    const single=control ? wood : air, canopy=control ? leaves : air;
    return {control,crouch:control ? !tree.crouch : tree.crouch,
        damage:control ? 1 : tree.damage,quantity:control ? 1 : 6,
        expected:[!control && tree.replant ? sapling : air,...Array(5).fill(single),...Array(3).fill(canopy)]};
}

export function checkYield(result) {
    if (!Number.isSafeInteger(result.before) || result.before<0 || !Number.isSafeInteger(result.after) ||
            result.after-result.before!==result.quantity || ![1,6,8].includes(result.quantity))
        throw Error("Unexpected survival pickup count");
}

const stock=({count},id)=>count("entity @s container.* "+id);

async function pickup(driver,id,points,entry) {
    const {chat,ask,sleep}=driver;
    // Drops can bounce to the edges of the test area. Walk the pickup
    // volume without changing the inventory or moving the entities.
    entry.samples=[];
    for (const [x,y,z] of points) {
        await chat(`/tp @s ${x+.5} ${y} ${z+.5} 0 30`);
        if (!await ask(`entity @s[gamemode=survival,x=${x+.5},y=${y},z=${z+.5},distance=..0.5]`))
            throw Error("Pickup position not confirmed");
        await sleep(1200);
        entry.after=await stock(driver,id);
        entry.samples.push(entry.after);
        if (entry.after>=entry.before+entry.quantity) break;
    }
    checkYield(entry);
}

async function showTarget(driver,position,at,pitch,entry,prefix) {
    const {waitEv,shot,sleep,ask}=driver;
    entry.hit=await aim(driver,position,0,pitch,at);
    await waitEv(`(${placementProbe})(${at.join(",")}).layers`,30000,"rendered harvest section");
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Harvest requires survival");
    await sleep(900);
    await shot(prefix+"-before");
}

export function stages(ripe,single=false) {
    // The rear corner is an unripe control inside the same harvest radius.
    return [...Array.from({length:8},(_,i)=>ripe || (single && i!==4) ? 7 : 0),3];
}

export async function confirmAges(driver,cells,ages,record) {
    const {waitEv,query}=driver;
    const parser=`${JSON.stringify(cells)}.map(at=>(${clientAge})(at))`;
    const checks=cells.map((at,i)=>"block "+at.join(" ")+" "+wheat+"[age="+ages[i]+"]");
    record.expected=ages;
    record.client=await waitEv(`(v=>v.length===9 && v.every((s,i)=>s?.value===${JSON.stringify(ages)}[i]) && v)(${parser})`,
        30000,"all wheat stages on client");
    record.replies=await query(checks);
    if (record.replies.length!==9 || !record.replies.every(r=>/\[CHAT\] Test passed$/.test(r)))
        throw Error("Server did not confirm all wheat stages");
}

async function field(driver,position,record,single) {
    const {chat,ask,sleep,shot,press}=driver;
    const cells=record.cells=plot(position);
    const [x,y,z]=position;
    await chat(`/fill ${x-1} ${y-1} ${z+2} ${x+1} ${y-1} ${z+4} minecraft:farmland[moisture=7]`);
    await chat("/fill "+cells[0].join(" ")+" "+cells[8].join(" ")+" "+wheat+"[age=7]");
    await chat("/setblock "+cells[8].join(" ")+" "+wheat+"[age=3]");
    const hoe="minecraft:diamond_hoe";
    await selectInput(driver,hoe);
    await checkPlane(driver,cells,Array(9).fill(wheat),record.crop={});
    await confirmAges(driver,cells,stages(true),record.ripe={});
    record.before=await stock(driver,wheat);
    record.quantity=single ? 1 : 8;
    // Ray crosses y=1 only once it is beyond the near row of ripe wheat.
    await showTarget(driver,position,cells[4],12,record,"field");
    await press("right",0);
    await confirmAges(driver,cells,stages(false,single),record.replanted={});
    if (!await ask("items entity @s weapon.mainhand "+hoe)) throw Error("Hoe lost");
    await sleep(800);
    await shot("field-after");
    await pickup(driver,wheat,[4,0,2,8,6,4].map(i=>cells[i]),record);
    await shot("field-collected");
}

// Accept only output from the observer in its own realm. In particular a
// command echo or a chat message containing the same tokens is not evidence.
export function cutEvent(line) {
    const m=line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] (\{W\} )?(?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_(POSE|HIT|BREAK) (.+)$/);
    if (!m) return;
    const side=m[1]?"server":"client",fields=m[3].trim().split(/\s+/);
    const type=m[2];
    if (type==="HIT" ? fields.shift()!==side : side!=="server") throw Error("Wrong realm for "+type);
    const dimension=fields.shift(),tick=Number(fields.shift());
    const hand=type==="HIT"?fields.shift():"MAIN_HAND";
    const item=fields.shift(),at=fields.splice(0,3).map(Number);
    if (at.length!==3 || ![tick,...at].every(Number.isSafeInteger) || tick<0 ||
            fields.length!==2 || !fields.every(s=>s==="true" || s==="false") ||
            ![dimension,item].every(s=>/^[a-z0-9._-]+:[a-z0-9._/-]+$/.test(s)) ||
            !["MAIN_HAND","OFF_HAND"].includes(hand)) throw Error("Invalid "+type+" event");
    return {type,side,dimension,tick,hand,item,at,shift:fields[0]==="true",crouch:fields[1]==="true"};
}

export function matchesCut(event,at,crouch) {
    return event?.dimension==="minecraft:overworld" && event.item===axe && event.hand==="MAIN_HAND" &&
        event.at.every((v,i)=>v===at[i]) && event.shift===crouch && event.crouch===crouch;
}

// The first 20-tick sample after a key press can precede the server's
// input packet. Wait with the key held, before sending any interaction.
// Only stance can still be in flight. Reject movement, item changes,
// malformed samples and replayed ticks, and keep one bounded deadline.
export async function waitStance({log,waitLog},position,item,crouch,label,now=Date.now) {
    let mark=log.length,tick=-1;
    const until=now()+30000;
    for (;;) {
        const left=until-now();
        if (left<=0) throw Error("Timed out waiting for "+label);
        const i=await waitLog(/WEBCRAFT_POSE /,left,label,mark);
        const pose=cutEvent(log[i]);
        if (i<mark || pose?.type!=="POSE" || pose.side!=="server" || pose.tick<=tick ||
                pose.dimension!=="minecraft:overworld" || pose.item!==item ||
                pose.at.some((v,j)=>v!==position[j])) throw Error("Invalid "+label);
        if (pose.shift===crouch && pose.crouch===crouch) return pose;
        tick=pose.tick;
        mark=i+1;
    }
}

export async function observeCut({log,waitLog},position,at,entry,input) {
    entry.pose=await waitStance({log,waitLog},position,axe,entry.crouch,"server pose before cutting");
    if (entry.pose?.type!=="POSE" || !matchesCut(entry.pose,position,entry.crouch)) throw Error("Server stance before cut differed");
    const mark=log.length;
    await input();
    entry.attacks=[];
    let index=mark;
    const deadline=Date.now()+30000;
    for (let i=0;i<2;i++) {
        index=await waitLog(/WEBCRAFT_HIT /,Math.max(1,deadline-Date.now()),"client and server cut observations",index);
        const hit=cutEvent(log[index++]);
        entry.attacks.push(hit);
        if (hit?.type!=="HIT" || !matchesCut(hit,at,entry.crouch) || (hit.side==="server" && hit.tick<entry.pose.tick))
            throw Error("Unexpected block, tool or stance at the cut");
    }
    if (entry.attacks[0].side===entry.attacks[1].side) throw Error("Cut missing one realm");
    // The mouse is released as soon as the prediction changes. Keep the
    // stance held until the server processes the actual break, even on lag.
    const server=entry.attacks.find(event=>event.side==="server");
    const before=await waitLog(/WEBCRAFT_BREAK /,Math.max(1,deadline-Date.now()),"server break decision",mark);
    entry.breakEvent=cutEvent(log[before]);
    if (entry.breakEvent?.type!=="BREAK" || !matchesCut(entry.breakEvent,at,entry.crouch) ||
            entry.breakEvent.tick<server.tick) throw Error("Unexpected server break event");
}

async function cut(driver,position,cells,entry) {
    const {waitEv,press,chord}=driver;
    const [at]=cells;
    // Release the button as soon as the first log changes. Do not break a
    // second block or depend on observing a transient air state at the base.
    const removed=`(${clientBlocks})([{at:${JSON.stringify(at)}}])[0]`;
    const input=()=>press("left",()=>waitEv(`[${JSON.stringify(air)},${JSON.stringify(sapling)}].includes(${removed})`,
        20000,"felled base log"));
    const prefix=entry.control?"trunk-control":"trunk";
    const action=async()=>{
        await showTarget(driver,position,at,entry.crouch ? 16 : 21,entry,prefix);
        await observeCut(driver,position,at,entry,input);
    };
    if (entry.crouch) await chord(["Shift"],action);
    else await action();
    // A prediction that gets undone on the next tick cannot earn a pass.
    await driver.sleep(1400);
    await checkPlane(driver,cells,entry.expected,entry.afterBlocks={});
    if (!await driver.ask("items entity @s weapon.mainhand "+axe+"[minecraft:damage="+entry.damage+"]"))
        throw Error("Axe damage mismatch");
    await driver.shot(prefix+"-after");
    const [x,y,z]=at;
    await pickup(driver,wood,[[x,y,z-1],[x-1,y,z],[x+1,y,z],[x,y,z+1]],entry);
    await driver.shot(prefix+"-collected");
}

async function forest(driver,position,tree,record) {
    const {chat,ask}=driver;
    const cells=record.cells=trees(position);
    const [x,y,z]=position;
    record.trials=[];
    for (const control of [true,false]) {
        const entry=treeTrial(tree,control);
        record.trials.push(entry);
        await chat(`/tp @s ${x+.5} ${y} ${z+.5} 0 0`);
        if (!await ask(`entity @s[x=${x+.5},y=${y},z=${z+.5},distance=..0.25]`))
            throw Error("Tree fixture area not clear of player");
        await chat(`/fill ${x-2} ${y} ${z+1} ${x+2} ${y+7} ${z+5} ${air}`);
        await chat(`/setblock ${x} ${y-1} ${z+3} minecraft:dirt`);
        await chat("/fill "+cells[0].join(" ")+" "+cells[5].join(" ")+" "+wood);
        await chat(`/fill ${x-2} ${y+3} ${z+1} ${x+2} ${y+6} ${z+5} ${leaves}[persistent=false] keep`);
        await checkPlane(driver,cells,[...Array(6).fill(wood),...Array(3).fill(leaves)],entry.beforeBlocks={});
        await selectInput(driver,axe);
        if (!await ask("items entity @s weapon.mainhand "+axe+"[minecraft:damage=0]"))
            throw Error("Expected fresh axe");
        entry.before=await stock(driver,wood);
        await cut(driver,position,cells,entry);
    }
}

// Three disconnected columns. Only the center log is cut. The upper
// leaf is persistent, the lower leaf depends on its distance to the log.
export function leafPlot([x,y,z],removed) {
    const cells=[],ids=[],states=[];
    for (const dx of [0,-2,2]) {
        const cut=removed && dx===0;
        for (let h=0;h<3;h++) {
            cells.push([x+dx,y+h,z+3]);
            const block=cut && h<2 ? air : h===0 ? wood : leaves;
            ids.push(block);
            states.push(block!==leaves ? block :
                block+"[distance="+(cut?7:h)+",persistent="+(h===2)+"]");
        }
    }
    return {cells,ids,states};
}

export function leafTick(line) {
    const m=/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_LEAF (\d+) (\d+) (-?\d+) (-?\d+) (-?\d+) ([a-z0-9._-]+:[a-z0-9._/-]+) ([0-7]) (true|false)$/.exec(line);
    if (!m) throw Error("Invalid server leaf tick");
    const [start,tick,...at]=m.slice(1,6).map(Number);
    if (![start,tick,...at].every(Number.isSafeInteger)) throw Error("Invalid leaf time or location");
    return {start,tick,at,block:m[6],distance:Number(m[7]),persistent:m[8]==="true"};
}

// Measure from the first unsupported tick, after distance propagation.
// A leaf disappearing immediately during felling must fail this check.
export function decayDelay(lines,start,at) {
    if (!Array.isArray(lines) || !lines.length || lines.length>41 || !Number.isSafeInteger(start) ||
            start<0 || !Array.isArray(at) || at.length!==3) throw Error("Missing leaf trace");
    let unsupported,previous;
    for (const [i,line] of lines.entries()) {
        const sample=leafTick(line);
        const {tick,block,distance,persistent}=sample;
        if (sample.start!==start || !sample.at.every((n,j)=>n===at[j]) || persistent ||
                tick>start+40 || (i===0 ? tick<start || tick>start+1 : tick!==previous+1))
            throw Error("Leaf trace does not follow this cut");
        previous=tick;
        if (block===air && distance===0 && i===lines.length-1 && unsupported!==undefined) {
            const delay=tick-unsupported;
            if (delay>=5 && delay<=20) return delay;
        }
        if (block!==leaves || !distance || (unsupported!==undefined && distance!==7))
            throw Error("Unexpected change above the cut");
        if (distance===7) unsupported??=tick;
    }
    throw Error("Missing delayed decay");
}

async function leafDecay(driver,position,entry) {
    const {chat,ask,press,waitEv,waitLog,log,shot}=driver;
    const [x,y,z]=position,prior=leafPlot(position,false),after=leafPlot(position,true);
    const cells=entry.cells=prior.cells;
    const [base,leaf]=cells;
    entry.quantity=1;
    entry.crouch=false;
    await chat("/tp @s "+(x+.5)+" "+y+" "+(z+.5)+" 0 0");
    await chat("/fill "+[x-3,y,z+1,x+3,y+8,z+6,air].join(" "));
    for (let i=0;i<cells.length;i+=3) {
        for (const j of [0,1,2])
            await chat("/setblock "+cells[i+j].join(" ")+" "+prior.states[i+j]);
    }
    await selectInput(driver,axe);
    await checkPlane(driver,cells,prior.ids,entry.prior={},prior.states);
    if (!await ask("items entity @s weapon.mainhand "+axe+"[minecraft:damage=0]"))
        throw Error("Decay control requires an unused axe");
    entry.before=await stock(driver,wood);
    entry.speed=await randomTicks(driver);
    if (entry.speed!==0) throw Error("Random ticks enabled before cutting");
    await showTarget(driver,position,base,21,entry,"decay");
    const read="("+clientBlocks+")("+JSON.stringify([{at:base}]) + ")[0]";
    let mark=log.length;
    await observeCut(driver,position,base,entry,()=>press("left",()=>waitEv(read+'==="minecraft:air"',20000,"cut support")));
    const deadline=Date.now()+30000;
    entry.lines=[];
    for (let i=0;i<=40;i++) {
        const index=await waitLog(/WEBCRAFT_LEAF /,Math.max(1,deadline-Date.now()),"leaf after cut",mark);
        mark=index+1;
        entry.lines.push(log[index]);
        const sample=leafTick(log[index]);
        if (sample.block!==leaves || sample.tick>=entry.breakEvent.tick+40) break;
    }
    entry.delay=decayDelay(entry.lines,entry.breakEvent.tick,leaf);
    await checkPlane(driver,cells,after.ids,entry.final={},after.states);
    entry.endSpeed=await randomTicks(driver);
    if (entry.endSpeed!==0 || !await ask("items entity @s weapon.mainhand "+axe+"[minecraft:damage=1]"))
        throw Error("Tick rule or tool cost changed during decay");
    await shot("decay-after");
    await pickup(driver,wood,[base],entry);
    await shot("decay-collected");
}

export async function harvest(driver,tests,report,waitTicking=false) {
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    if (waitTicking) report.active=await waitForTicking(driver,x,z,driver.log.length);
    await driver.chat(`/fill ${x-4} ${y-1} ${z+1} ${x+4} ${y-1} ${z+7} minecraft:smooth_stone`);
    await waitForClient([x,y-1,z+4],"minecraft:smooth_stone",driver.waitEv);
    const speed=report.speed=await randomTicks(driver);
    await randomTicks(driver,0);
    try {
        if (tests.field) await field(driver,report.platform,report.field={},tests.field==="single");
        if (tests.tree) await forest(driver,report.platform,tests.tree,report.tree={});
        if (tests.decay) await leafDecay(driver,report.platform,report.decay={});
    } finally {
        report.restored=await randomTicks(driver,speed);
    }
}
