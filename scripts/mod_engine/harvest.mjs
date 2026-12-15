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
    if (!data || !(data.field || data.tree) || Object.keys(data).some(k=>!["field","tree"].includes(k)) ||
            ("field" in data && data.field!==true)) throw Error("Expected a harvest case");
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

export function stages(ripe) {
    // The rear corner is an unripe control inside the same harvest radius.
    return [...Array(8).fill(ripe ? 7 : 0),3];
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

async function field(driver,position,record) {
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
    record.quantity=8;
    // Ray crosses y=1 only once it is beyond the near row of ripe wheat.
    await showTarget(driver,position,cells[4],12,record,"field");
    await press("right",0);
    await confirmAges(driver,cells,stages(false),record.replanted={});
    if (!await ask("items entity @s weapon.mainhand "+hoe)) throw Error("Hoe lost");
    await sleep(800);
    await shot("field-after");
    await pickup(driver,wheat,[4,0,2,8,6,4].map(i=>cells[i]),record);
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
        await input();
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

export async function harvest(driver,tests,report,waitTicking=false) {
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    if (waitTicking) report.active=await waitForTicking(driver,x,z,driver.log.length);
    await driver.chat(`/fill ${x-4} ${y-1} ${z+1} ${x+4} ${y-1} ${z+7} minecraft:smooth_stone`);
    await waitForClient([x,y-1,z+4],"minecraft:smooth_stone",driver.waitEv);
    const speed=report.speed=await randomTicks(driver);
    await randomTicks(driver,0);
    try {
        if (tests.field) await field(driver,report.platform,report.field={});
        if (tests.tree) await forest(driver,report.platform,tests.tree,report.tree={});
    } finally {
        report.restored=await randomTicks(driver,speed);
    }
}
