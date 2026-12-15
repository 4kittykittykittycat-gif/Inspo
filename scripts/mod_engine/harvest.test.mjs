import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readHarvest,checkYield,plot,trees,treeTrial,stages,confirmAges} from "./harvest.mjs";

const cases=JSON.parse(readFileSync(new URL("cases/harvest.json",import.meta.url)));
const pos=[-3,220,12];

test("harvest cases reject incomplete expectations and unknown flags",()=>{
    assert.equal(readHarvest(cases),cases);
    assert.ok(readHarvest({tree:{crouch:false,replant:false,damage:1}}));
    for (const bad of [null,{},[],{field:null},{tree:{}},{field:true,any:true},{field:1},
            ...[{crouch:0},{replant:"yes"},{damage:0},{damage:7},{damage:1.5},{skip:true}]
                .map(t=>({tree:{...cases.tree,...t}}))]) assert.throws(()=>readHarvest(bad));
});

test("one log control and six log harvest use the same trunk with opposite inputs",()=>{
    const cells=trees(pos);
    assert.equal(new Set(cells.map(c=>c.join())).size,9);
    for (let i=0;i<6;i++) assert.deepEqual(cells[i],[-3,220+i,15]);
    const control=treeTrial(cases.tree,true),trial=treeTrial(cases.tree,false);
    assert.equal(control.crouch,false);
    assert.equal(trial.crouch,true);
    assert.deepEqual(control.expected,["minecraft:air",...Array(5).fill("minecraft:oak_log"),
        ...Array(3).fill("minecraft:oak_leaves")]);
    assert.deepEqual(trial.expected,["minecraft:oak_sapling",...Array(8).fill("minecraft:air")]);
    assert.equal(trial.damage,6);
    assert.equal(control.damage,1);
    assert.equal(trial.quantity,6);
    assert.equal(control.quantity,1);
});

test("one unripe plant inside the grid must survive and eight ripe plants must reset",async()=>{
    const cells=plot(pos);
    assert.deepEqual(cells[4],[-3,220,15]);
    assert.deepEqual(stages(true),[7,7,7,7,7,7,7,7,3]);
    assert.deepEqual(stages(false),[0,0,0,0,0,0,0,0,3]);
    const pass=Array(9).fill("[CHAT] Test passed");
    const driver={
        waitEv:async()=>stages(false).map(value=>({value})),
        query:async requests=>{
            assert.equal(new Set(requests).size,9);
            assert.equal(requests[4],"block -3 220 15 minecraft:wheat[age=0]");
            assert.equal(requests[8],"block -2 220 16 minecraft:wheat[age=3]");
            return pass;
        },
    };
    const result={};
    await confirmAges(driver,cells,stages(false),result);
    assert.deepEqual(result.replies,pass);
    for (const replies of [pass.slice(1),pass.with(8,"[CHAT] Test failed"),pass.with(4,"[CHAT] Test passed. Count: 1")])
        await assert.rejects(confirmAges({...driver,query:async()=>replies},cells,stages(false),{}),/Server/);
});

test("survival pickups require the exact increase above the recorded stock",()=>{
    for (const quantity of [1,6,8]) {
        const correct={quantity,before:10,after:10+quantity};
        checkYield(correct);
        for (const after of [quantity,9+quantity,11+quantity,NaN,undefined])
            assert.throws(()=>checkYield({...correct,after}));
    }
    for (const quantity of [0,3,4]) assert.throws(()=>checkYield({quantity,before:0,after:quantity}));
});
