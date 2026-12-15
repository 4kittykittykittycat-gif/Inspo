import {isDeepStrictEqual as same} from "node:util";
import {stationInWorld,stationContents} from "./stations.mjs";
import {activityOutput,validateGroup} from "./station_activity.mjs";
import {emptyInventory,heatEvidence} from "./station_heat.mjs";
import {emptyRepair,hotbarEvidence} from "./station_hotbar.mjs";
import {serviceOutput} from "./station_service.mjs";

// Project recorded station slots back into the format of the live
// validators. World data, server receipts and the cursor remain separate.
const slots=records=>({slots:records.map(({index,...stack})=>({index,stack}))});
const number=n=>Number.isSafeInteger(n) && n>=0;
const button=(actual,name)=>actual?.name===name && actual.active===true;
const contains=(text,item)=>typeof text==="string" && text.includes(JSON.stringify(item));

function paid(s,need,shot,row) {
    const {repair,enchant}=s.service,p=s.payment;
    const input=s.inputs[0];
    let remaining=p.before;
    row.levels=[remaining];
    need(number(remaining) && s.loaded[0].enchanted===false,"initial levels and item");
    if (repair) {
        need(button(p.repair,repair.button) && number(p.afterRepair) && remaining-p.afterRepair===repair.levels &&
            same(serviceOutput(slots(p.repaired),input,false),p.repaired),"repair and exact cost");
        row.levels.push(remaining=p.afterRepair);
        shot("repaired");
    }
    if (enchant) {
        need(p.fields?.length===1 && p.fields[0].active && !p.fields[0].value &&
            p.filtered?.inputs?.[0]?.value===enchant.search && button(p.add,enchant.add) &&
            button(p.enchant,enchant.button),"filter and enchant controls");
        need(number(p.afterEnchant) && p.afterEnchant<remaining &&
            same(serviceOutput(slots(p.enchanted),input,true),p.enchanted) &&
            [s.stored,s.persisted].every(data=>contains(data,enchant.id)),"saved enchantment and charge");
        row.levels.push(remaining=p.afterEnchant);
        shot("filtered");
        shot("enchanted");
    }
    need(remaining===p.remaining && same(s.completed,p.enchanted??p.repaired),"paid output");
}

function visitors(s,need,shot) {
    const v=s.visitors,{kind,entity}=s.activity;
    validateGroup(v.group,kind);
    const n=kind==="breed"?2:1;
    need(v.initial===s.inputs[0].count && v.remaining===(n===2?1:0) &&
        v.arrived.length>=n && v.arrived.every(a=>v.group.some(g=>g.uuid===a.uuid)) &&
        v.group.every(g=>g.id===entity),"visitor identity and consumption");
    need(s.processed?.info?.name===s.screen && same(s.processed.hit?.target,s.at) &&
        same(activityOutput(slots(s.payout),s),s.payout) && v.total===s.payout[0].count &&
        contains(v.after,s.payout[0].id),"processed contents");
    for (const name of ["visitors","processed","payout"]) shot(name);
}

// A station may put a stack larger than the inventory limit on the
// cursor. Follow every portion all the way to its specific inventory slot.
export function stationReceipts(output,transfers,received) {
    if (!Array.isArray(output) || !output.length || !Array.isArray(transfers) || !Array.isArray(received))
        return false;
    const left=new Map(output.map(o=>[o.index,o.count])),used=new Set();
    let index=0;
    if (left.size!==output.length) return false;
    for (const t of transfers) {
        const source=output.find(s=>s.index===t.index);
        if (!source || !number(source.count) || !source.count || !number(source.max) ||
            !number(t.pickup?.left) || !number(t.pickup?.carried) || !t.pickup.carried ||
            t.item!==source.id || t.damage!==source.damage || !Array.isArray(t.deposits) ||
            t.pickup.carried+t.pickup.left!==left.get(t.index)) return false;
        left.set(t.index,t.pickup.left);
        let held=t.pickup.carried;
        for (const d of t.deposits) {
            if (!number(d.slot) || d.slot<9 || d.slot>35 || used.has(d.slot) ||
                !number(d.amount) || !d.amount || d.amount>source.max || !number(d.carried) || d.left!==t.pickup.left ||
                d.carried+d.amount!==held || !same(received[index++],{
                    item:t.item,amount:d.amount,slot:d.slot,damage:t.damage})) return false;
            held=d.carried;
            used.add(d.slot);
        }
        if (held) return false;
    }
    return index===received.length && [...left.values()].every(n=>n===0);
}

export function stationReview(observe,plan,result,i,run) {
    const {row,need,image}=observe(i),shot=key=>image("station-"+i+"-"+key);
    const s=result;
    row.block=plan?.block;
    if (!plan || !s) {
        need(false,plan?"not reached":"unexpected station");
        return row;
    }
    try {
        need(Object.entries(plan).every(([k,v])=>same(s[k],v)),"station plan");
        const [x,y,z]=run.platform,[dx,dz]=[[0,1],[-1,0],[0,-1],[1,0]][i-1];
        need([x,y,z].every(Number.isSafeInteger) && same(s.at,[x+dx,y,z+dz]) &&
            same(s.floor?.target,[x+dx,y-1,z+dz]) && s.floor.face==="UP" && s.mesh?.layers===true,
            "placement, floor and render section");
        need(run.disconnected===true && run.reopened===true && !!run.world &&
            [s.open,s.reopen].every(m=>m?.info?.name===plan.screen && same(m.hit?.target,s.at)),
            "same block and screen on rejoin");
        need(same(stationContents(slots(s.loaded),plan.inputs,plan.result),s.loaded),"loaded menu");
        need([s.stored,s.persisted].every(d=>stationInWorld(d,plan.inputs)),"server block data and persistence");
        if (plan.service) paid(s,need,shot,row);
        const saved=plan.service?s.completed:s.loaded;
        need(same(s.restored,saved),"restored quantities, damage and components");
        if (plan.activity) visitors(s,need,shot);
        if (plan.heat) {
            need([s.processed,s.collect].every(m=>m?.info?.name===plan.screen && same(m.hit?.target,s.at)) &&
                same(stationContents(slots(s.payout),[],plan.heat.output),s.payout) && heatEvidence(s),
                "heated output, exact slot counts and consumption");
            shot("cooked");
        }
        const output=plan.activity||plan.heat?s.payout:plan.result?saved.filter(o=>o.index===plan.result.index):saved;
        if (plan.result?.hotbar) {
            need(output.length===1 && hotbarEvidence(s,output[0]) && emptyRepair(s.empty),
                "repair hotbar, level cost, empty server list and receipts");
            row.hotbar=plan.result.hotbar.slot;
        } else {
            need(stationReceipts(output,s.transfers,s.received),"pickup, deposits and slot receipts");
            row.slots=s.received.map(t=>[t.slot,t.amount]);
        }
        need(typeof s.empty==="string" && s.empty.startsWith("{") && s.empty.endsWith("}") &&
            (plan.heat ? emptyInventory(s.empty) : !plan.inputs.some(input=>stationInWorld(s.empty,[input]))),"empty server block");
        row.items=output.map(o=>[o.id,o.count,o.damage]);
    } catch {
        need(false,"complete station evidence");
    }
    for (const name of ["loaded","closed","restored","taken"]) shot(name);
    return row;
}
