import test from "node:test";
import assert from "node:assert/strict";
import {checkPlane,plane,planeAgrees,readTools,toolMove} from "./area_tools.mjs";

test("diagnostics preserve client and server disagreement and never forgive a late snapshot",async()=>{
    const cells=plane([1,2,3],3),ids=Array(9).fill("minecraft:air");
    const pass=Array(9).fill("[CHAT] Test passed");
    const record={},driver={
        waitEv:async()=>{throw Error("timeout waiting for nine matching blocks on client");},
        ev:async()=>ids,
        query:async conditions=>{
            assert.equal(conditions.length,9);
            assert.equal(conditions[0],"block 0 2 6 minecraft:air");
            return pass;
        },
    };
    await assert.rejects(checkPlane(driver,cells,ids,record),/timeout/);
    assert.deepEqual(record.blocks,ids);
    assert.deepEqual(record.replies,pass);
    const disagreement={};
    await assert.rejects(checkPlane({...driver,waitEv:async()=>ids,query:async()=>pass.with(1,"[CHAT] Test failed")},
        cells,ids,disagreement),/disagree/);
    assert.equal(disagreement.replies[1],"[CHAT] Test failed");
});

test("wall, approach and hit occupy distinct blocks in the same vertical plane",()=>{
    const pos=[-3,220,-4],wall=plane(pos,3),front=plane(pos,2);
    assert.deepEqual(wall[0],[-4,220,-1]);
    assert.deepEqual(wall[8],[-2,222,-1]);
    assert.deepEqual(wall[4],[-3,221,-1]);
    assert.deepEqual(front[4],[-3,221,-2]);
    assert.equal(new Set([...wall,...front].map(String)).size,18);
});

test("all nine client readings and all nine individual server replies must match",()=>{
    const expected=Array(9).fill("test:brick");
    const pass=Array(9).fill("3.2 [CHAT] Test passed");
    assert.ok(planeAgrees(expected,expected,pass));
    for (let i=0;i<9;i++) {
        assert.ok(!planeAgrees(expected.with(i,null),expected,pass));
        assert.ok(!planeAgrees(expected.with(i,"test:soil"),expected,pass));
        assert.ok(!planeAgrees(expected,expected,pass.with(i,"[CHAT] Test failed")));
    }
    assert.ok(!planeAgrees(expected,expected,pass.slice(1)));
});

test("only a unique crafted tool moves from inventory to the empty hotbar slot",()=>{
    const item="sample:tool",stack={id:item,count:1};
    const [tool]=readTools([{action:"mine",item}]);
    assert.equal(tool.crafted,true);
    const cycle={key:"v",field:"mode",steps:3};
    assert.deepEqual(readTools([{item,action:"extend",cycle}])[0].cycle,cycle);
    for (const bad of [null,{...cycle,key:"vv"},{...cycle,steps:1.5},{...cycle,field:"mode:3"}])
        assert.throws(()=>readTools([{item,action:"extend",cycle:bad}]));
    for (const test of [null,[],[{action:"mine",item:"tool"}],[{action:"extend",item,give:true}]])
        assert.throws(()=>readTools(test));
    const from={player:true,slot:18,stack},dest={player:true,slot:6};
    const slots=[from,dest];
    assert.deepEqual(toolMove({slots},18,item),{from,dest});
    for (const bad of [{slots,carried:stack},{slots:[from,{...dest,stack}]},
        {slots:[{...from,stack:{id:item,count:2}},dest]}])
        assert.throws(()=>toolMove(bad,18,item));
    assert.throws(()=>toolMove({slots},19,item));
});
