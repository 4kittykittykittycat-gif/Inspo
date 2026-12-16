import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {checkPlane} from "./area_tools.mjs";
import {readHarvest,leafPlot,leafTick,decayDelay} from "./harvest.mjs";
import {inspectActions} from "./action_evidence.mjs";

const at=[17,300,-7],prior=leafPlot(at,false),after=leafPlot(at,true);
const [base,leaf]=prior.cells,oak="minecraft:oak_leaves";
const air="minecraft:air",pass="[CHAT] Test passed";
function trace(delay=7) {
    return Array.from({length:delay+3},(_,i)=>{
        const value=i===delay+2?air+" 0":oak+" "+[1,5,7][Math.min(i,2)];
        return "42.0 [log] {W} WEBCRAFT_LEAF 601 "+(601+i)+" 17 301 -4 "+value+" false";
    });
}

test("the center cut alone loses its nonpersistent leaf",()=>{
    const grove=JSON.parse(readFileSync(new URL("./cases/grove.json",import.meta.url)));
    assert.equal(readHarvest(grove).decay,true);
    for (const decay of [false,1,null,"yes"]) assert.throws(()=>readHarvest({field:true,decay}));
    assert.deepEqual(prior.cells,after.cells);
    assert.deepEqual(leaf,[17,301,-4]);
    assert.equal(new Set(prior.cells.map(c=>c.join())).size,9);
    assert.equal(prior.states[1],oak+"[distance=1,persistent=false]");
    assert.deepEqual(after.states.slice(0,3),[air,air,oak+"[distance=7,persistent=true]"]);
    assert.deepEqual(prior.states.slice(3),after.states.slice(3));
});

test("bind the entire unsupported interval to a single physical cut",()=>{
    const delay=t=>decayDelay(t,601,leaf);
    for (const n of [5,7,20]) assert.equal(delay(trace(n)),n);
    assert.equal(delay(trace().slice(1)),7);
    for (const bad of [trace(1),trace(4),trace(21),trace().slice(2),trace().slice(0,-1),[],
        trace().filter((_,i)=>i!==4),[...trace(),trace().at(-1)]]) assert.throws(()=>delay(bad));
    for (const [a,b] of [["{W} ",""],["{W} ","{W} [CHAT] "],["LEAF 601","LEAF 600"],["301","302"],
        ["false","true"],[oak,"minecraft:spruce_leaves"],["7 false","4 false"],["7 false","0 false"]]) {
        const lines=trace();
        lines[6]=lines[6].replace(a,b);
        assert.throws(()=>delay(lines));
    }
    assert.throws(()=>leafTick("1 [log] {W} WEBCRAFT_LEAF 601 601 17 301 -4 "+oak+" 99 false"));
});

test("send nine independent server predicates for distance, persistence and controls",async()=>{
    const record={};
    const driver={waitEv:async()=>after.ids,query:async commands=>{
        assert.equal(commands[1],"block 17 301 -4 minecraft:air");
        assert.equal(commands[2],"block 17 302 -4 "+oak+"[distance=7,persistent=true]");
        assert.equal(commands[7],"block 19 301 -4 "+oak+"[distance=1,persistent=false]");
        return Array(9).fill(pass);
    }};
    await checkPlane(driver,after.cells,after.ids,record,after.states);
    assert.deepEqual(record.states,after.states);
    await assert.rejects(checkPlane(driver,after.cells,after.ids,{},prior.states),/properties/);
    await assert.rejects(checkPlane({...driver,query:async()=>Array(8).fill(pass)},after.cells,after.ids,{},after.states));
});

test("an independent audit requires the stroke, the control trees, the interval and the pickup",()=>{
    const note=({states,ids})=>({states,expected:[...ids],blocks:[...ids],replies:Array(9).fill(pass)});
    const event=(type,side,pos=base)=>({type,side,at:pos,tick:601,hand:"MAIN_HAND",crouch:false,
        shift:false,dimension:"minecraft:overworld",item:"minecraft:diamond_axe"});
    const decay={prior:note(prior),final:note(after),cells:prior.cells,crouch:false,speed:0,endSpeed:0,
        lines:trace(),delay:7,hit:{target:base,layers:true},quantity:1,before:6,after:7,samples:[6,7],
        pose:event("POSE","server",at),attacks:[event("HIT","server"),event("HIT","client")],
        breakEvent:event("BREAK","server")};
    const audit=d=>inspectActions({name:"grove",check:{harvest:{decay:true}},
        interactions:{harvest:{platform:at,speed:3,restored:3,decay:d}}},
        ["before","after","collected"].map(id=>"grove-decay-"+id+".jpg")).harvest[0].gaps;
    assert.deepEqual(audit(decay),[]);
    for (const edit of [r=>r.speed++,r=>r.endSpeed++,r=>r.lines.splice(4,1),r=>r.delay++,r=>r.after++,
        r=>r.prior.blocks[4]=air,r=>r.final.states[2]=oak,r=>r.final.replies[7]="[CHAT] Test failed",
        r=>r.attacks.pop(),r=>r.breakEvent.tick++,r=>r.breakEvent=null,r=>r.hit.layers=false]) {
        const r=structuredClone(decay);
        edit(r);
        assert.ok(audit(r).length,String(edit));
    }
});
