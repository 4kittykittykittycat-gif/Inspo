import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";

test("the worker reports only the active engine pack inputs before vanilla prewarm", () => {
    const source = readFileSync(new URL("../../target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerServer.java",
        import.meta.url),"utf8");
    const end = source.indexOf("private static native String jsEngineRunsWithPacks()");
    const start = source.lastIndexOf("@org.teavm.jso.JSBody(script =",end);
    assert.ok(start >= 0 && end > start);
    const script = source.slice(start,end).match(/"(?:[^"\\]|\\.)*"/g).map(s=>JSON.parse(s)).join("");
    const packs = new Function("self",script);
    const run = s => packs({__minecraftEngineSite:s});
    const selected = {mode:"engine",packs:true,runs:{"a.jar":true,"b.jar":false}};
    assert.equal(packs(undefined),"");
    assert.equal(run(undefined),"");
    assert.equal(run({...selected,mode:"vanilla"}),"");
    assert.equal(run({...selected,packs:false}),"");
    assert.equal(run({...selected,runs:{}}),"");
    assert.equal(run({...selected,runs:Object.create({"a.jar":true})}),"");
    assert.equal(run(selected),"a.jar");
    assert.equal(run({...selected,runs:{},tags:true}),"?tags");
    assert.equal(run({...selected,tags:true}),"a.jar\n?tags");
});

test("the server captures its own engine thread callback and skips vanilla workers",()=>{
    const source = readFileSync(new URL("../../target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerServer.java",
        import.meta.url),"utf8");
    const end = source.indexOf("private static native org.teavm.jso.JSObject jsEngineThreadStep()");
    const start = source.lastIndexOf("@org.teavm.jso.JSBody(script =",end);
    assert.ok(start >= 0 && end > start);
    const body = source.slice(start,end).match(/"(?:[^"\\]|\\.)*"/g).map(s=>JSON.parse(s)).join("");
    const bind = new Function("self",body);
    for (const site of [undefined,{}, {mode:"none"}, {engine:{runtime:{}}}])
        assert.equal(bind({__minecraftEngineSite:site}),null);
    let calls=0;
    const worker={__minecraftEngineSite:{engine:{runtime:{__stepEngineThreads(){++calls;}}}}};
    const run=bind(worker);
    assert.equal(calls,0);
    worker.__minecraftEngineSite={engine:{runtime:{__stepEngineThreads(){assert.fail();}}}};
    // A nullable JSFunctor return crashes the Wasm adapter before the Java null check.
    const invoke = source.match(/params = \{"step"\}, script = "([^"]+)"\)\s*private static native void runEngineThreadStep/);
    assert.ok(invoke);
    new Function("step",invoke[1])(run);
    assert.equal(calls,1);
    assert.match(source,/tickServerFast\(this, tc\);\s*} else if \(this.engineThreadStep != null\) \{\s*runEngineThreadStep\(this.engineThreadStep\);/);
});
