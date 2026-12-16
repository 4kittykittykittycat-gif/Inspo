import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {matchesOrbs,orbPhases,orbQueries,orbReplies,orbState} from "./orbs.mjs";
import {inspectActions} from "./action_evidence.mjs";

const center=[1.5,220,-3.5],id="aa111111-bbbb-cccc-5555-ffff88888888";
const one="[CHAT] Test passed. Count: 1",none="[CHAT] Test failed";
const observation=(value,xp=0)=>({xp,level:0,progress:xp/7,orbs:value?[{at:center,id,value}]:[]});

test("count one unequal-value merge and verify both original values before and after loading",()=>{
    assert.deepEqual(orbQueries(center,"merged"),orbQueries(center,"restored"));
    assert.match(orbQueries(center,"single")[2],/Value:2s/);
    assert.match(orbQueries(center,"merged")[2],/Value:5s,clumpedMap:\{"2":1,"3":1\}/);
    assert.ok(orbReplies([one,one,one],"merged"));
    assert.ok(orbReplies([none,one],"collected"));
    assert.ok(!orbReplies([none,one],"single"));
    assert.ok(!orbReplies(["[CHAT] Test passed. Count: 2",one,one],"merged"));
    assert.ok(!orbReplies([one,one,none],"restored"));
    assert.ok(!orbReplies([one,one],"collected"));
});

test("require the exact restored entity and XP balance in the browser predicate",()=>{
    const match=runInNewContext("("+matchesOrbs+")");
    assert.ok(match(observation(2),"single",center));
    assert.ok(match(observation(5),"merged",center));
    assert.ok(match(observation(5),"restored",center,id));
    assert.ok(!match(observation(5),"restored",center,id+"a"));
    assert.ok(!match(observation(5),"merged",[2.5,220,-3.5]));
    assert.ok(!match(observation(2),"merged",center));
    assert.ok(!match(observation(5,5),"collected",center));
    assert.ok(!match(observation(0,4),"collected",center));
    assert.ok(match(observation(0,5),"collected",center));
    const stacked=observation(5);
    stacked.orbs.push(...observation(2).orbs);
    assert.ok(!match(stacked,"merged",center));
});

test("the orb probe distinguishes nearby orbs from unrelated entities",()=>{
    const at=(x,y,z)=>({getX:x,getY:y,getZ:z,getValue:5,getStringUUID:id});
    const mobs=[{living:true},at(12,220,-4),at(...center)];
    const player={totalExperience:0,experienceLevel:0,experienceProgress:0};
    const client={level:{entitiesForRendering:mobs},player};
    const r={getField:(o,c,k)=>o[k],invokeStatic:()=>client,invokeVirtual:(o,k)=>o[k],isInstanceOf:o=>!o.living,
        invokeInterface:(o,c,k)=>k==="iterator"?o:k==="hasNext"?o.length:o.shift()};
    assert.deepEqual(orbState(center,r),observation(5));
});

test("the full XP record needs the original UUID, restored component totals, save and all images",()=>{
    const xpOrbs={platform:[1,220,-14],center,disconnected:true,world:"test",reopened:true};
    for (const [phase,value] of Object.entries({empty:0,single:2,merged:5,restored:5,collected:0}))
        xpOrbs[phase]={client:observation(value,phase==="collected"?5:0),
            conditions:orbQueries(center,phase),replies:value?[one,one,one]:[none,one]};
    const report={name:"demo",check:{xpOrbs:true},interactions:{xpOrbs}};
    const files=[...orbPhases,"pause","saved","world-list","reopened"].map(k=>"demo-orbs-"+k+".jpg");
    const gaps=()=>inspectActions(report,files).xpOrbs[0].gaps;
    assert.deepEqual(gaps(),[]);
    xpOrbs.reopened=false;
    xpOrbs.merged.conditions[2]=xpOrbs.single.conditions[2];
    xpOrbs.restored.client.orbs[0].id=id.replace("aa","ff");
    xpOrbs.collected.client.progress=0;
    files.pop();
    assert.deepEqual(gaps(),["orb save","merged server","restored client","collected client","demo-orbs-reopened.jpg"]);
});
