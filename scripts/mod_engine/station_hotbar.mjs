// Some workstations change block state and close their menu when the
// player takes the result. Close with the item on the cursor. Read every
// player slot again after a fresh open, independently of server replies.
import {isDeepStrictEqual as same} from "node:util";
import {queryResults,validateQueries} from "./feature_checks.mjs";
import {screenProbe} from "./screen_probe.mjs";

export function readHotbarResult(spec,station) {
    const {slot,cost,variant,...rest}=spec || {};
    const {result,inputs}=station;
    if (!result?.repair || result.count!==1 || inputs.length!==2 ||
        inputs.filter(s=>s.item===result.item && s.damage>0).length!==1 ||
        !inputs.every(s=>s.count===1) || new Set(inputs.map(s=>s.item)).size!==2 ||
        Object.keys(rest).length || !Number.isInteger(slot) || slot<0 || slot>8 ||
        !Number.isInteger(cost) || cost<1 || cost>30 ||
        (variant!==undefined && (typeof variant!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(variant) ||
            variant===station.block || variant==="minecraft:air")))
        throw Error("Expected a single repair, an empty hotbar destination and an exact level cost");
    const test={...station,at:[-29999984,-64,-29999984],result:{...result,hotbar:spec}};
    for (const block of [station.block,variant].filter(Boolean))
        validateQueries(hotbarQueries(test,30,65535,block,true).checks);
    validateQueries(hotbarQueries(test,30,65535,station.block,false).checks);
    return spec;
}

export function hotbarQueries(s,levels,damage,block,after) {
    const {item,hotbar:{slot,cost}}=s.result,tool=item+"[minecraft:damage="+damage+"]";
    const material=s.inputs.find(entry=>entry.item!==item).item;
    return {
        checks:["entity @s[gamemode=survival,level="+(levels-(after?cost:0))+"]",
            "block "+s.at.join(" ")+" "+block,
            "items entity @s hotbar."+slot+" "+(after?tool:"*"),
            "items entity @s container.* "+item,
            "items entity @s container.* "+material],
        counts:[1,true,+after,+after,0]
    };
}

// The server can omit the Items list for empty containers in some formats.
// This transaction requires a positive empty list as well as the UI check.
export function emptyRepair(data) {
    return typeof data==="string" && data.startsWith("{") && data.endsWith("}") &&
        (data.match(/[{,]\s*Items:/g)||[]).length===1 &&
        /[{,]\s*Items:\s*\[\s*\]\s*[,}]/.test(data);
}

function inventory(menu) {
    if (menu.carried!==null) throw Error("Occupied cursor");
    const player=menu.slots.filter(slot=>slot.player);
    if (player.length!==36 || new Set(player.map(s=>s.slot)).size!==36 ||
        player.some(s=>!Number.isInteger(s.slot) || s.slot<0 || s.slot>=36))
        throw Error("Missing or ambiguous inventory slots");
    return player.sort((a,b)=>a.slot-b.slot).map(s=>s.stack);
}

export function hotbarEvidence(s,source) {
    try {
        const r=s.hotbar,{slot,cost,variant}=s.result.hotbar;
        const before=inventory(r.before),after=inventory(r.after);
        const input=s.inputs.find(v=>v.item===source.id);
        const levels=r.before.levels;
        if (!Number.isInteger(levels) || levels<cost || r.after.levels!==levels-cost ||
            !Number.isInteger(source.damage) || source.damage<0 || source.damage>=input.damage ||
            source.id!==s.result.item || source.index!==s.result.index || source.count!==1 ||
            r.hovered!==source.index || before.indexOf(null)!==slot ||
            !(r.action==="close" && same({index:source.index,...r.pickup},source) ||
                r.action==="closed" && r.pickup===null) ||
            before.some(stack=>s.inputs.some(v=>v.item===stack?.id)) ||
            r.block!==s.block && (!variant || r.block!==variant) ||
            !same(r.recheck.hit.target,s.at) || [r.before,r.after,r.recheck.info].some(m=>m.name!==s.screen) ||
            !r.before.slots.every(sl=>typeof sl.player==="boolean") ||
            !r.after.slots.every(sl=>typeof sl.player==="boolean" && (sl.player || sl.stack===null))) return false;
        const station=menu=>menu.slots.filter(a=>!a.player);
        const layout=menu=>station(menu).map(sl=>sl.index);
        const occupied=station(r.before).filter(sl=>sl.stack);
        if (!same(layout(r.before),layout(r.after)) ||
            new Set(layout(r.before)).size!==station(r.before).length ||
            !same(occupied.map(({index,stack})=>({index,...stack})),s.restored)) return false;
        const output=occupied.find(sl=>sl.index===source.index);
        if (!same({index:output.index,...output.stack},source) || !same(output.point,r.point) ||
            r.point.length!==2 || !r.point.every(Number.isFinite)) return false;
        before[slot]=output.stack;
        return same(before,after) &&
            queryResults(r.initial,hotbarQueries(s,levels,source.damage,s.block,false)) &&
            queryResults(r.confirm,hotbarQueries(s,levels,source.damage,r.block,true));
    } catch {return false;}
}

export async function takeHotbarResult(driver,s,source,open,close,prefix) {
    const {ev,waitEv,ask,click,query,screen,shot,inWorld}=driver;
    const {slot,variant}=s.result.hotbar;
    const menu="("+screenProbe+")('service')";
    const r=s.hotbar={before:await ev(menu)};
    if (r.before.name!==s.screen) throw Error("Wrong repair screen");
    if (inventory(r.before).indexOf(null)!==slot) throw Error("Wrong first empty slot for repair");
    const from=r.before.slots.find(a=>!a.player && a.index===source.index);
    if (!from?.stack || !same({index:from.index,...from.stack},source))
        throw Error("Changed repair result");
    const verify=async(block,after)=>{
        const q=hotbarQueries(s,r.before.levels,source.damage,block,after);
        const proof={checks:q.checks,replies:await query(q.checks)};
        if (!queryResults(proof,q)) throw Error("Wrong repair result, material or cost");
        return proof;
    };
    r.initial=await verify(s.block,false);
    r.point=from.point;
    await click(...r.point,source.index,"left");
    r.hovered=source.index;
    const held=await waitEv("("+inWorld+") ? 'closed' : ("+menu+")?.carried",20000,"station repair pickup");
    if (held==="closed") {
        r.action="closed";
        r.pickup=null;
    } else {
        if (!same(held,from.stack)) throw Error("Wrong cursor after repair");
        r.pickup=held;
        r.action="close";
        await driver.sleep(400);
        if (await ev(screen)) await close();
    }
    await waitEv(inWorld,20000,"after station result");
    r.block=s.block;
    if (variant && !await ask("block "+s.at.join(" ")+" "+s.block)) r.block=variant;
    r.confirm=await verify(r.block,true);
    r.recheck=await open({...s,block:r.block});
    r.after=await ev(menu);
    if (!hotbarEvidence(s,source)) throw Error("Unconfirmed station hotbar transfer");
    await shot(prefix+"-taken");
    await close();
}
