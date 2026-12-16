import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readHarvest,checkYield,plot,trees,treeTrial,stages,confirmAges,cutEvent,observeCut,waitStance} from "./harvest.mjs";

const cases=JSON.parse(readFileSync(new URL("cases/harvest.json",import.meta.url)));
const pos=[-3,220,12];

test("tree cuts require a fresh server stance and a matching attack on both sides",async()=>{
    const pose="30.1 [log] {W} WEBCRAFT_POSE minecraft:overworld 100 minecraft:diamond_axe -3 220 12 true true";
    const hit="30.2 [log] [JVM] WEBCRAFT_HIT client minecraft:overworld 99 MAIN_HAND minecraft:diamond_axe -3 220 15 true true";
    const other="30.4 [log] {W} WEBCRAFT_HIT server minecraft:overworld 103 MAIN_HAND minecraft:diamond_axe -3 220 15 true true";
    const decision=other.replace("HIT server","BREAK").replace("103","112").replace("MAIN_HAND ","");
    const run=async(p,a,b,c=decision)=>{
        const log=[pose,hit,other,decision],entry={crouch:true};
        const waitLog=async(pattern,ms,label,start)=>{
            if (label.includes("pose")) log.push(p);
            const i=log.findIndex((s,i)=>i>=start && pattern.test(s));
            if (i<0) throw Error("timeout");
            return i;
        };
        await observeCut({log,waitLog},pos,trees(pos)[0],entry,async()=>log.push(a,b,c));
        return entry;
    };
    const entry=await run(pose,hit,other);
    assert.deepEqual(entry.attacks.map(v=>v.side),["client","server"]);
    assert.equal(entry.pose.tick,100);
    assert.equal(entry.breakEvent.tick,112);
    assert.equal((await run(pose,other,hit)).attacks[0].tick,103);
    for(const p of [pose.replace("true true","true false"),pose.replace("12 true","13 true"),
            pose.replace("{W} ",""),pose.replace("POSE","CHAT] WEBCRAFT_POSE")])
        await assert.rejects(run(p,hit,other));
    for (const b of [hit,other.replace("103","89"),other.replace("MAIN_HAND","OFF_HAND"),
            other.replace("103","oops"),other.replace("axe","pickaxe"),other.replace("true","false"),
            other.replace("{W} ",""),other.replace("15 true","14 true"),other.replace("true","maybe")])
        await assert.rejects(run(pose,hit,b));
    assert.equal(cutEvent("0.0 [log] [CHAT] WEBCRAFT_HIT client"),undefined);
    for (const c of ["",decision.replace("112","102"),decision.replace("{W} ",""),
            decision.replace("15 true","16 true"),decision.replace("true true","false false"),
            decision.replace("axe","pickaxe"),decision.replace("BREAK","CHAT] WEBCRAFT_BREAK")])
        await assert.rejects(run(pose,hit,other,c));
});

test("harvest cases reject incomplete expectations and unknown flags",()=>{
    assert.equal(readHarvest(cases),cases);
    assert.equal(readHarvest({field:"single"}).field,"single");
    assert.throws(()=>readHarvest({field:"one"}));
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
    assert.deepEqual(stages(true,true),stages(true));
    assert.deepEqual(stages(false,true),[7,7,7,7,0,7,7,7,3]);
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

test("wait for the server to acknowledge a key before committing an interaction",async()=>{
    const name="minecraft:diamond_pickaxe",pose=(n,keys)=>
        "10.1 [log] {W} WEBCRAFT_POSE minecraft:overworld "+n+" "+name+" -3 220 12 "+keys;
    const pending=pose(1440,"false false"),ready=pose(1460,"true true");
    const run=async (messages,shift=true)=>{
        const log=[ready],waits=[];
        let time=0;
        const event=await waitStance({log,waitLog:async(pattern,left,label,mark)=>{
            assert.equal(mark,log.length);
            waits.push(left);
            time+=8000;
            if (!messages.length) throw Error("missing");
            log.push(messages.shift());
            return mark;
        }},pos,name,shift,"pose",()=>time);
        return {event,waits};
    };
    assert.deepEqual(await run([pending,ready]),{event:cutEvent(ready),waits:[30000,22000]});
    assert.equal((await run([pose(1420,"true true"),pending],false)).event.tick,1440);
    await assert.rejects(run([pending]),/missing/);
    await assert.rejects(run([pending,pose(1460,"true false"),pose(1480,"false false"),
        pose(1500,"false false"),pose(1520,"true true")]),/Timed out/);
    for (const invalid of [pending.replace("12 false","13 false"),pending.replace("pickaxe","axe"),
        pending.replace("{W} ",""),pending.replace("overworld","the_nether"),
        pending.replace("false","bad"),pose(1460,"false false")])
        await assert.rejects(run([invalid,ready]));
});
