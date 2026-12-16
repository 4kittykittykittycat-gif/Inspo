import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {workerThreads,sampleWorkerThreads} from "./worker_threads.mjs";

test("capture an isolated bounded worker stack without invoking the scheduler or exposing arguments",async()=>{
    const symbol="x".repeat(400);
    const frames=Array.from({length:8},(_,idx)=>({idx,cls:{name:symbol},method:{name:"step"},
        locals:["private"],stack:["private"]}));
    const fiber={id:7,state:"WAITING",frames,waitQueue:["private"]};
    const rt={_bgThreads:Array(18).fill(fiber),__stepEngineThreads(){assert.fail("must not advance");},
        _bgLoggedErrors:new Set(["private"]),__bridgeCtx:{_scheduledTasks:["private"]}};
    const raw=async (op,params,session,timeout)=>{
        assert.equal(op,"Runtime.evaluate");
        assert.equal(params.returnByValue,true);
        assert.equal(session,"worker1");
        assert.equal(timeout,3000);
        const value=vm.runInNewContext(params.expression,
            {__minecraftEngineSite:{side:"server",engine:{runtime:rt}}});
        return {result:{value}};
    };
    const r=await sampleWorkerThreads(raw,"worker1");
    assert.equal(r.count,18);
    assert.equal(r.dispatch,true);
    assert.equal(r.errors,1);
    assert.equal(r.scheduled,1);
    assert.equal(r.threads.length,12);
    const t=r.threads[0];
    assert.equal(t.state,"WAITING");
    assert.equal(t.depth,8);
    assert.deepEqual(Array.from(t.stack,f=>f.index),[3,4,5,6,7]);
    assert.equal(t.stack[0].owner.length,160);
    assert.doesNotMatch(JSON.stringify(r),/private/);
    assert.equal(rt._bgThreads.length,18);
    assert.equal(fiber.frames.length,8);
});

test("a missing worker cannot be mistaken for an empty server queue",async()=>{
    assert.equal(workerThreads(),null);
    await assert.rejects(()=>sampleWorkerThreads(async()=>({result:{value:null}}),"gone"),/unavailable/);
    await assert.rejects(()=>sampleWorkerThreads(async()=>({exceptionDetails:{}}),"gone"),/unavailable/);
});
