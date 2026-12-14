import test from "node:test";
import assert from "node:assert/strict";
import {checkFeatures,FeatureFailure} from "./feature_checks.mjs";

test("completed assertions still fail the pack after independent observations",async()=>{
    const calls=[], steps={};
    const driver={inWorld:"playing",ev:async s=>s==="playing"};
    await assert.rejects(checkFeatures(driver,steps,{
        menus:()=>{throw new FeatureFailure("no result");},
        recipes:0,
        visits:async()=>{calls.push("visit"); throw new FeatureFailure("no village");},
        placement:async()=>calls.push("place")
    }),/menus no result, visits no village/);
    assert.deepEqual(calls,["visit","place"]);
    assert.deepEqual(steps.failures.map(f=>f.name),["menus","visits"]);
});

test("incomplete actions and disconnections abort remaining controls",async()=>{
    for (const error of [Error("timeout"),new FeatureFailure("missing")]) {
        let called=false;
        await assert.rejects(checkFeatures({ev:async()=>false},{},{
            first:()=>{throw error;},
            next:()=>called=true
        }),new RegExp(error.message));
        assert.equal(called,false);
    }
});
