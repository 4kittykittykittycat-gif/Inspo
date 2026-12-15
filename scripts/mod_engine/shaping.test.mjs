import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {inspectActions} from "./action_evidence.mjs";
import {readShaping,shapeChecks,shapePoint,shapeReplies,shapeView,shapingEvidence} from "./shaping.mjs";

const spec=readShaping(JSON.parse(readFileSync(new URL("./cases/shaping.json",import.meta.url))));
const {tool,input,count,choices,screen}=spec,result=choices.at(-1).output;
const recipes=[{output:tool,received:{id:tool,count:1},outputSlot:9,before:0,after:1}];
const area={x:41,y:6,w:260,h:243,scale:[3,3]};
const state=(id,where)=>{
    const stack=key=>key===where?{id,count}:null;
    return shapeView({area,slots:[
        {index:0,player:false,slot:0,stack:stack("work")},
        {index:30,player:true,slot:2,stack:null},
        {index:33,player:true,slot:5,stack:stack("source")}],carried:stack("cursor")});
};
const replies=(...values)=>values.map(n=>n?"[CHAT] Test passed. Count: "+n:"[CHAT] Test failed");
function sample() {
    const hit=(x,y)=>({face:"UP",target:[x,y,20]});
    return structuredClone({
        platform:[17,216,19],world:"Survival",disconnected:true,reopened:true,
        tool:{item:tool,source:9},screen,restoredScreen:screen,
        ready:state(input,"source"),held:state(input,"cursor"),loaded:state(input,"work"),
        initial:replies(1,1,1,4,0,4),stored:replies(1,1,1,0,0,0),saved:replies(1,1,1,0,0,0),
        states:choices.map(({output},i)=>({...state(output,"work"),click:[[300,153],[831,378]][i]})),
        restored:state(result,"work"),withdrawn:state(result,"cursor"),returned:state(result,"source"),
        taken:replies(1,1,1,0,4,4),
        placement:{output:result,outputSlot:5,pair:true,after:4,afterUse:3,placed:true,removed:true,
            floorHit:hit(17,215),blockHit:hit(17,216),removalHit:hit(17,216),
            neighbor:{remaining:2,removed:true,at:[18,216,20],floor:hit(18,215),
                hit:hit(18,216),removalHit:hit(18,216)}}
    });
}

test("the choices are distinct, inside the actual menu and scaled to pixels",()=>{
    assert.deepEqual(shapePoint(area,spec.size,choices[0].point),[300,153]);
    assert.throws(()=>shapePoint({...area,h:222},spec.size,choices[0].point));
    for (const change of [{count:1},{count:65},{tool:input},{component:tool},{choices:[]},
        {choices:[{point:[260,20],output:result}]},{choices:[{...choices[0],output:input}]},
        {choices:[choices[0],{point:choices[0].point,output:result}]},{screen:"?"}])
        assert.throws(()=>readShaping({...spec,...change}));
    assert.throws(()=>shapeView({slots:[{player:false},{player:false},{player:true,slot:5}]}));
});

test("check the held component as well as inventory totals and the destination slot",()=>{
    assert.equal(shapeChecks(spec,"stored")[1],
        'items entity @s weapon.mainhand rechiseled:chisel[rechiseled:chisel_held_stack={"id":"rechiseled:cobblestone_beams_connecting","count":4}]');
    assert.match(shapeChecks(spec,"initial")[1],/\[!rechiseled:chisel_held_stack\]$/);
    assert.equal(shapeChecks(spec,"taken").at(-1),"items entity @s hotbar.5 "+result);
    assert.ok(shapeReplies(spec,"stored",sample().saved));
    assert.ok(!shapeReplies(spec,"stored",sample().initial));
    assert.ok(!shapeReplies(spec,"taken",replies(1,1,1,0,4,0)));
    assert.ok(!shapeReplies(spec,"taken",replies(1,1,1,0,4)));
});

test("require the same tool, menu slots, payment and two separate placed blocks",()=>{
    const ok=(r,source=recipes)=>shapingEvidence(spec,r,source);
    assert.ok(ok(sample()));
    assert.ok(!ok(sample(),[]));
    assert.ok(!ok(sample(),[...recipes,...recipes]));
    for (const alter of [r=>r.tool.source++,r=>r.screen="CraftingScreen",r=>r.reopened=false,
        r=>r.held.cursor=null,r=>r.loaded.source.stack={id:input,count},
        r=>r.states[0].work.index=1,r=>r.states[1].source.index=32,r=>r.restored.source.player=false,
        r=>r.states[0].click[1]++,r=>r.states.reverse(),r=>r.states[1].work.stack.count++,
        r=>r.restored.work.stack.id=input,r=>r.withdrawn.cursor.count--,r=>r.returned.source.slot--,
        r=>r.saved[1]="[CHAT] Test failed",r=>r.taken[3]="[CHAT] Test passed. Count: 4",
        r=>r.placement.afterUse++,r=>r.placement.neighbor.remaining++,r=>r.placement.neighbor.at[0]--,
        r=>r.placement.neighbor.hit.target[2]--,r=>r.placement.removalHit=null,r=>r.placement.removed=false]) {
        const r=sample();
        alter(r);
        assert.ok(!ok(r),String(alter));
    }
});

test("revalidation flags an absent picture and invalid saved count independently",()=>{
    const shots=["shape-loaded","shape-choice-1","shape-choice-2","shape-pause","shape-saved","shape-world-list",
        "shape-reopened","shape-restored","shape-taken","built-shape","pair-shape","single-shape","removed-shape"]
        .map(s=>"demo-"+s+".jpg");
    const shaping=sample(),report={name:"demo",check:{shaping:spec},interactions:{recipes,shaping}};
    const audit=()=>inspectActions(report,shots).shaping[0];
    assert.deepEqual(audit().gaps,[]);
    const missing=shots.splice(10,1)[0];
    assert.deepEqual(audit().gaps,[missing]);
    shaping.saved[4]="[CHAT] Test passed. Count: 1";
    assert.equal(audit().gaps.length,2);
});
