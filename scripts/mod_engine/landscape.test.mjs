import test from "node:test";
import assert from "node:assert/strict";
import {readLandscape,observedSpreads,clientSurface,checkLandscape,workerFields,matchFields} from "./landscape.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

const spec = {chunk:[-1,3],biome:"x:valley",blocks:["x:sprout"],spread:{"x:ruins":[28,6]}};
const marker = "332.4 [log] {W} WEBCRAFT_SPREAD x:ruins 28 6";

test("bound the surface scan and validate expected placement",()=>{
    assert.equal(readLandscape(spec).radius,1);
    for (const invalid of [{blocks:[]},{blocks:["x:plant","x:plant"]},{blocks:["x:y z"]},
        {chunk:[1.3,0]},{chunk:[1]},{radius:3},{radius:-1},{biome:"#x:valley"},
        {spread:{"x:a":[6,6]}},{spread:false},{block:"x:plant"}])
        assert.throws(()=>readLandscape({...spec,...invalid}));
});
test("structure settings require worker output and consistent observations",()=>{
    assert.deepEqual(observedSpreads([marker.replace("{W} ",""),marker.replace("{W}","[CHAT] {W}"),
        marker.replace("28","-1")],spec.spread),{});
    assert.deepEqual(observedSpreads([marker,marker],spec.spread),spec.spread);
    assert.throws(()=>observedSpreads([marker,marker.replace("28","7")],spec.spread),/Conflicting/);
});
test("the client checks its actual cache and reads the top occupied height",()=>{
    let present=false;
    const r={invokeStatic(){},getField(){},getStatic(){return 123;},invokeVirtual(o,name,d,args) {
        if (name==="getChunkSource") return {};
        if (name==="hasChunk") { assert.deepEqual(args,[-1,3]); return present; }
        assert.equal(name,"getHeight");
        assert.equal(args[0],123);
        return 68;
    }};
    assert.equal(clientSurface(-1,3,null,r),null);
    present=true;
    const samples = clientSurface(-1,3,s=>s.map(()=>"x:tile"),r);
    assert.equal(samples.length,256);
    assert.deepEqual(samples[0],{at:[-16,67,48],id:"x:tile"});
    assert.deepEqual(samples.at(-1),{at:[-1,67,63],id:"x:tile"});
});

test("a client match outside the requested biome cannot count and each block needs a server check",async()=>{
    const shots=[];
    const sample=(biome)=>({samples:1,observed:[[biome,[-8,80,56]]]});
    const driver={log:[marker,"2.1 [log] {W} WEBCRAFT_CHUNK minecraft:overworld -1 3 x:valley 61 x:stone"],
        chat:async()=>{},waitEv:async()=>{},sleep:async()=>{},worldMs:8000,shot:async n=>shots.push(n),
        ask:async q=>!q.startsWith("block "),
        ev:async expr=>expr.includes("function clientSurface") ? [
            {id:"x:sprout",at:[-5,61,53]},{id:"x:sprout",at:[-6,61,53]}] :
            sample(expr.includes("(-5,53,0")?"x:river":"x:valley")};
    const result={};
    await assert.rejects(()=>checkLandscape(driver,readLandscape(spec),result),FeatureFailure);
    assert.deepEqual(result.hits.map(a=>a.at),[[-6,61,53]]);
    assert.equal(result.hits[0].block,false);
    assert.deepEqual(shots,["landscape","landscape-1"]);
    driver.ask=async()=>true;
    await checkLandscape(driver,readLandscape(spec),{});
});


test("landmarks require an explicitly named dimension and read-only debug syntax",()=>{
    const dimension="sample:city",inspect={command:"sample debug",fields:{"getName()":"pack:*",isCity:"true"}};
    assert.deepEqual(readLandscape({...spec,dimension,inspect}),{...spec,radius:1,dimension,inspect});
    for (const bad of [{dimension:"#sample:x"},{inspect},{dimension,inspect:{}},
        {dimension,inspect:{...inspect,command:"sample debug extra"}},
        {dimension,inspect:{...inspect,command:"sample\ndebug"}},
        {dimension,inspect:{...inspect,fields:{}}},
        {dimension,inspect:{...inspect,fields:{name:"*"}}}])
        assert.throws(()=>readLandscape({...spec,...bad}));
});

test("a client message, wrong namespace or conflicting server line cannot confirm generation",()=>{
    const fields={"getStyle()":"example:*",isCity:"true",chunkX:"-9"};
    const log=["3.1 [log] {W} [JVM] getStyle() = example:urban",
        "3.2 [info] {W} [INFO] minecraft - [STDOUT]: isCity = true","3.3 [log] {W} chunkX = -9"];
    assert.ok(matchFields(workerFields(log,fields),fields));
    assert.ok(!matchFields(workerFields(log.slice(1),fields),fields));
    for (const bad of ["3.1 [log] [JVM] getStyle() = example:urban",
        "3.1 [log] {W} [CHAT] getStyle() = example:urban",
        "3.1 [log] {W} getStyle() = example:",
        "3.1 [log] {W} getStyle() = other:urban"])
        assert.ok(!matchFields(workerFields([bad,...log.slice(1)],fields),fields));
    assert.throws(()=>workerFields([...log,"3.4 [log] {W} chunkX = 3"],fields),/Conflicting/);
});
