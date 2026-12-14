import test from "node:test";
import assert from "node:assert/strict";
import {readUses,useSequence} from "./uses.mjs";

const inputs = [{item:"test:base",block:"test:base",state:{type:"bottom"}},
    {item:"test:paint",block:"test:painted",consume:false}];

test("item sequences validate every identifier, property and click",()=>{
    const steps = readUses(inputs);
    assert.equal(steps[0].predicate,"test:base[type=bottom]");
    assert.equal(steps[1].predicate,"test:painted");
    assert.equal(steps[1].pitch,48);
    for (const options of [{item:"test:a 3"},{block:"test:a[x]"}, {pitch:92},{reload:1},
        {state:{type:"top]"}},{state:{X:"a"}},{state:[]},{cost:true}])
        assert.throws(()=>readUses([{...inputs[0],...options}]),/Invalid/);
});

test("use requires a transition, consumption on the server and a live client",async()=>{
    const run = async (costs=[1,0,1,1],live=true,occupied=false)=>{
        const shots=[],match=new Set(),report={},commands=[];
        const driver = {
            worldMs:1000, inWorld:"playing", ev:async s=>s==="playing" ? live : s.includes("Math.floor") ? [1,4] : true,
            chat:async cmd=>commands.push(cmd),waitEv:async()=>({layers:true}),
            press:async()=>{match.add(report.steps.at(-1).predicate);},
            key:async()=>{},click:async()=>{},sleep:async()=>{},count:async()=>costs.shift(),
            shot:async s=>shots.push(s),
            ask:async cmd=>!cmd.startsWith("block 1 220 5 ") || cmd.endsWith("minecraft:air") ||
                occupied || match.has(cmd.split(" ").at(-1))
        };
        await useSequence(driver,readUses(inputs),report);
        assert.equal(report.steps.length,2);
        assert.deepEqual(shots,["use-1-changed","use-2-changed"]);
        assert.ok(commands.every(c=>!c.includes("test:painted")));
    };
    await run();
    await assert.rejects(run([1,1]),/cost/);
    await assert.rejects(run(undefined,false),/Left gameplay/);
    await assert.rejects(run(undefined,true,true),/already matches/);
});
