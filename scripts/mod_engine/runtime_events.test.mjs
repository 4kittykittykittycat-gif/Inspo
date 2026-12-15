import {strict as assert} from "node:assert";
import test from "node:test";
import {observeRuntime,runtimeMessage} from "./runtime_events.mjs";

test("the optional inspector depth adjustment follows mandatory event subscription",async()=>{
    const calls=[];
    assert.equal(await observeRuntime(async (...args)=>calls.push(args)),8);
    assert.deepEqual(calls,[["Runtime.enable"],["Runtime.setMaxCallStackSizeToCapture",{size:8}]]);
    const unsupported=Error("Method wasn't found");
    assert.equal(await observeRuntime(async method=>{
        if (method!=="Runtime.enable") throw unsupported;
    }),null);
    await assert.rejects(observeRuntime(async()=>{throw unsupported;}),unsupported);
    await assert.rejects(observeRuntime(async method=>{
        if (method!=="Runtime.enable") throw Error("Closed");
    }),/Closed/);
});

test("console values and errors survive absent inspector metadata",()=>{
    const message=(type,...args)=>runtimeMessage({method:"Runtime.consoleAPICalled",params:{type,args}},true);
    assert.deepEqual(message("log",{value:0},{value:false},{description:"x"},{value:null}),
        {text:"{W} 0 false x null",error:false,type:"log"});
    for (const value of ["[ERROR] failed","[FATAL] crash"])
        assert.equal(message("warning",{value}).error,true);
    assert.equal(message("error",{description:"failed\nline 2"}).error,true);
    for (const exceptionDetails of [{text:"error"},{exception:{description:"error"},text:"fallback"}])
        assert.deepEqual(runtimeMessage({method:"Runtime.exceptionThrown",params:{exceptionDetails}},false),
            {type:"uncaught",text:"UNCAUGHT error",error:true});
    assert.equal(runtimeMessage({method:"Page.loadEventFired"}),undefined);
});
