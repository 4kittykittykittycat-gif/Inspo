import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const allocation="const m=engineMods({side,table:p.table,jars:p.jars,";
assert.equal(source.split(allocation).length,2);
const script=new vm.Script(source.replace(allocation,allocation.replace("engineMods(","testEngine(")));
const first=["BOOT",5,1,0xfe,0xdc,0xba,0x98,0x76,0x01];
const second=["BOOT",5,2,0xff,0xdc,0xba,0x98,0x76,0x01];
const parts={table:"table",classes:"classes",mixins:"mixins",wasm:"wasm"};

// Exercise the production download and load sequencing. Replace the Wasm
// instance at the module boundary to control failure before and after attach.
function fixture(failure) {
    const events=[],reports=[];
    let millis=0x017698badcfe;
    const module={instance:{exports:{}}};
    const runtime={load:async()=>{events.push("wasm"); return module;}};
    const context=vm.createContext({
        TextEncoder,TextDecoder,console:{warn(){},log(){},error(){}},Response,ReadableStream,
        DecompressionStream,URL,performance,setTimeout,clearTimeout,atob,btoa,Uint8Array,
        postMessage:({ch,dat,__webcraftModFailure:issue})=>{
            if (issue) reports.push({...issue});
            else events.push([ch,...new Uint8Array(dat)]);
        },
        fetch:async url=>new Response("{}",{status:url===failure ? 404 : 200}),
        TeaVM:{wasmGC:runtime},
        Date:class extends Date { static now(){return millis;} },
        testEngine:({onError})=>({
            attach(){events.push("attached");},configs(){return 0;},runtime:{},
            load(){
                events.push("load"); millis++;
                if (failure==="load") throw Error("broken class");
                if (failure==="init") {
                    for(let i=0;i<300;i++) onError("example","Entrypoint main",{
                        __cls:"java/lang/IllegalStateException",
                        cause:{__cls:"java/io/IOException",detailMessage:"bad data"}
                    });
                    return [{name:"Missing requirement",version:"4",runtimeStatus:"inactive",runtimeReason:"Needs a library"}];
                }
                return [];
            }
        })
    });
    context.self=context;
    script.runInContext(context);
    return {events,reports,module,runtime,begin:worker=>context.EaglerJvmTranslator.engineBegin({worker,parts})};
}

test("the mod worker reports downloads and class loading but never transport readiness",async()=>{
    const {events,reports,begin,runtime,module}=fixture();
    assert.equal((await begin(true)).wasm,"wasm");
    assert.deepEqual(events,[first]);
    assert.equal(await runtime.load("wasm"),module);
    assert.deepEqual(events,[first,"wasm","attached","load",second]);
    assert.deepEqual(reports,[]);
});

test("worker failures prevent reporting the affected phase",async()=>{
    const download=fixture("mixins");
    await assert.rejects(download.begin(true),/HTTP 404/);
    assert.deepEqual(download.events,[]);
    assert.equal(download.reports.length,1);
    assert.equal(download.reports[0].stage,"Preparing mods");
    assert.match(download.reports[0].detail,/mixins: HTTP 404/);
    const start=fixture("load");
    await start.begin(true);
    await assert.rejects(start.runtime.load("wasm"),/broken class/);
    assert.deepEqual(start.events,[first,"wasm","attached","load"]);
    assert.deepEqual(start.reports,[{side:"server",mod:"Mod loader",version:"",stage:"Starting mod engine",detail:"broken class"}]);
    const page=fixture();
    assert.equal(await page.begin(false),null);
    assert.deepEqual(page.events,[]);
    assert.deepEqual(page.reports,[]);
});

test("server failures include causes, stay out of BOOT and repeat only once",async()=>{
    const {begin,events,runtime,reports}=fixture("init");
    await begin(true);
    await runtime.load("wasm");
    assert.deepEqual(events,[first,"wasm","attached","load",second]);
    assert.deepEqual(reports,[
        {side:"server",mod:"example",version:"",stage:"Entrypoint main",
            detail:"java.lang.IllegalStateException [caused by java.io.IOException: bad data]"},
        {side:"server",mod:"Missing requirement",version:"4",stage:"Checking requirements",detail:"Needs a library"}
    ]);
});

test("the transport forwards an error once and keeps ordinary messages working",()=>{
    const java=readFileSync(new URL("../../target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerTransport.java",import.meta.url),"utf8");
    const start=java.indexOf('"worker.onmessage = function(e) {"');
    const end=java.indexOf("private static native void attach(",start);
    assert.ok(start>0&&end>start);
    const script=java.slice(start,end).match(/"(?:[^"\\]|\\.)*"/g).map(x=>JSON.parse(x)).join("");
    const worker={},issues=[],packets=[];
    vm.runInNewContext(script,{worker,window:{MinecraftWeb:{modFailure:issue=>issues.push(issue)}},
        handler:(ch,dat)=>packets.push([ch,dat])});
    const issue={mod:"example",side:"server",detail:"I/O error"};
    worker.onmessage({data:{__webcraftModFailure:issue}});
    worker.onmessage({data:{ch:"BOOT",dat:7}});
    worker.onmessage({data:{ch:"DATA",dat:8}});
    assert.deepEqual(issues,[issue]);
    assert.deepEqual(packets,[["BOOT",7],["DATA",8]]);
});
