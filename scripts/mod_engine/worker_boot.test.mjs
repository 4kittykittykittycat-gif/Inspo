import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const allocation="const m=engineMods({side,table:p.table,jars:p.jars,";
assert.equal(source.split(allocation).length,2);
const script=new vm.Script(source.replace(allocation,allocation.replace("engineMods(","testEngine(")));
const parts={table:"table",classes:"classes",mixins:"mixins",wasm:"wasm"};

// Exercise the production download and load sequencing. Replace the Wasm
// instance at the module boundary to control failure before and after attach.
function fixture(failure) {
    const events=[];
    const module={instance:{exports:{}}};
    const runtime={load:async()=>{events.push("wasm"); return module;}};
    const context=vm.createContext({
        TextEncoder,TextDecoder,console:{warn(){},log(){},error(){}},Response,ReadableStream,
        DecompressionStream,URL,performance,setTimeout,clearTimeout,atob,btoa,Uint8Array,
        postMessage:({ch,dat})=>events.push([ch,...new Uint8Array(dat)]),
        fetch:async url=>new Response("{}",{status:url===failure ? 404 : 200}),
        TeaVM:{wasmGC:runtime},
        testEngine:()=>({
            attach(){events.push("attached");},configs(){return 0;},runtime:{},
            load(){
                events.push("load");
                if (failure==="load") throw Error("broken class");
                return [];
            }
        })
    });
    context.self=context;
    script.runInContext(context);
    return {events,module,runtime,begin:worker=>context.EaglerJvmTranslator.engineBegin({worker,parts})};
}

test("the mod worker reports downloads and class loading but never transport readiness",async()=>{
    const {events,begin,runtime,module}=fixture();
    assert.equal((await begin(true)).wasm,"wasm");
    assert.deepEqual(events,[["BOOT",5,1]]);
    assert.equal(await runtime.load("wasm"),module);
    assert.deepEqual(events,[["BOOT",5,1],"wasm","attached","load",["BOOT",5,2]]);
});

test("worker failures prevent reporting the affected phase",async()=>{
    const download=fixture("mixins");
    await assert.rejects(download.begin(true),/HTTP 404/);
    assert.deepEqual(download.events,[]);
    const start=fixture("load");
    await start.begin(true);
    await assert.rejects(start.runtime.load("wasm"),/broken class/);
    assert.deepEqual(start.events,[["BOOT",5,1],"wasm","attached","load"]);
    const page=fixture();
    assert.equal(await page.begin(false),null);
    assert.deepEqual(page.events,[]);
});
