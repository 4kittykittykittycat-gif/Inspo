import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readInputs,physicalKey,readBindings,measureView,runInput,viewTransition} from "./key_trials.mjs";

const zoom={kind:"zoom",binding:"a.zoom",toggle:false};
const gamma={kind:"gamma",binding:"b.bright",toggle:true};
const menu={kind:"screen",binding:"map",toggle:true,screen:"MapScreen"};
test("key plans cannot inject expressions or alias previous trials",()=>{
    assert.equal(readInputs([zoom,menu,gamma]).length,3);
    for(const row of [null,{...zoom,more:1},{...zoom,binding:"f()"}, {...zoom,kind:"test"},
        {...menu,screen:""}, {...menu,toggle:false}, {...menu,screen:"abc()"}, {...zoom,toggle:1}])
        assert.throws(()=>readInputs([row]));
    assert.throws(()=>readInputs([zoom,zoom]));
});

test("only an unambiguous active keyboard letter can trigger a trial",()=>{
    const key={name:"zoom",code:"key.keyboard.z",unbound:false};
    assert.equal(physicalKey([key],"zoom"),"Z");
    for (const bindings of [[],[key,key],[{...key,unbound:true}],[{...key,code:"key.mouse.right"}],
            [key,{...key,name:"other"}]]) assert.throws(()=>physicalKey(bindings,"zoom"));
});

test("check zoom magnitude, gamma, exact screen and baseline restoration",()=>{
    const check=runInNewContext("("+viewTransition+")");
    for(const [spec,start,next] of [[zoom,70,35],[gamma,0.5,12],[menu,null,"MapScreen"]]){
        assert.ok(check(spec,start,next,true));
        assert.ok(check(spec,start,start,false));
        assert.ok(!check(spec,start,start,true));
        assert.ok(!check(spec,start,next,false));
    }
    for(const now of [NaN,0,69.99,null,Infinity]) assert.ok(!check(zoom,70,now,true));
    assert.ok(!check(menu,null,"InventoryScreen",true));
    assert.ok(!check(gamma,1,1.1,true));
});

test("the browser probes read the game's camera, gamma, controls and screen",()=>{
    const view=runInNewContext("("+measureView+")"),bindings=runInNewContext("("+readBindings+")");
    const game={options:{keyMappings:[{getName:"a.zoom",saveString:"key.keyboard.z",isUnbound:false}],
        gamma:{get:{doubleValue:0.8}}},gameRenderer:{mainCamera:{getFov:70}},gui:{screen:"pkg/MapScreen"}};
    const runtime={invokeStatic:()=>game,getField:(o,c,k)=>o[k],invokeVirtual:(o,k)=>o[k],_getClassName:v=>v};
    assert.equal(view("zoom",runtime),70);
    assert.equal(view("gamma",runtime),0.8);
    assert.equal(view("screen",runtime),"MapScreen");
    assert.equal(physicalKey(bindings(runtime),zoom.binding),"Z");
});

test("a held change must still be visible after easing and revert on release",async()=>{
    const run=async measured=>{
        const results=[],row={letter:"Z"};
        await runInput({inWorld:"playing",ev:async s=>s==="playing" || measured.shift(),
            waitEv:async()=>true,sleep:async()=>{},shot:async label=>results.push(label),
            chord:async (keys,f)=>{results.push(...keys);await f();results.push("release");}},zoom,row,1);
        return results;
    };
    assert.deepEqual(await run([70,24,70]),["input-1-before","Z","input-1-active","release","input-1-restored"]);
    await assert.rejects(run([70,70,70]),/Unstable/);
    await assert.rejects(run([70,23,23]),/Unstable/);
});
