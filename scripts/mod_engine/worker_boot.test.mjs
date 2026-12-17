import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";
import {deflateSync} from "node:zlib";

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

test("client-only and support-library mod sets skip server mod engine while content mods enable it",()=>{
    function makeMiniJar(modJson) {
        const name=Buffer.from("fabric.mod.json","utf8");
        const data=Buffer.from(JSON.stringify(modJson),"utf8");
        const lfh=Buffer.alloc(30+name.length);
        lfh.writeUInt32LE(0x04034b50,0); lfh.writeUInt16LE(20,4);
        lfh.writeUInt32LE(data.length,18); lfh.writeUInt32LE(data.length,22);
        lfh.writeUInt16LE(name.length,26); name.copy(lfh,30);
        const cdh=Buffer.alloc(46+name.length);
        cdh.writeUInt32LE(0x02014b50,0); cdh.writeUInt16LE(20,4); cdh.writeUInt16LE(20,6);
        cdh.writeUInt32LE(data.length,20); cdh.writeUInt32LE(data.length,24);
        cdh.writeUInt16LE(name.length,28); name.copy(cdh,46);
        const eocd=Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50,0); eocd.writeUInt16LE(1,8); eocd.writeUInt16LE(1,10);
        eocd.writeUInt32LE(cdh.length,12); eocd.writeUInt32LE(lfh.length+data.length,16);
        return new Uint8Array(Buffer.concat([lfh,data,cdh,eocd]));
    }
    const ctx=vm.createContext({TextEncoder,TextDecoder,console:{warn(){},log(){},error(){}},Uint8Array,URL,performance});
    ctx.self=ctx;
    new vm.Script(source).runInContext(ctx);
    const {engineJarsNeedServer,createRuntime}=ctx.EaglerJvmTranslator;
    const fapi={filename:"fabric-api-0.169.0+26.3.jar",bytes:makeMiniJar({schemaVersion:1,id:"fabric-api",version:"0.169.0",environment:"*",depends:{minecraft:"26.3"}})};
    const xaero={filename:"xaerominimap-26.3.jar",bytes:makeMiniJar({schemaVersion:1,id:"xaerominimap",version:"26.6.3",environment:"*",depends:{minecraft:"26.3"}})};
    const zoom={filename:"zoomify-26.3.jar",bytes:makeMiniJar({schemaVersion:1,id:"zoomify",version:"2.0",environment:"client",depends:{minecraft:"26.3"}})};
    const way={filename:"waystones-26.3.jar",bytes:makeMiniJar({schemaVersion:1,id:"waystones",version:"26.3.0",environment:"*",depends:{minecraft:"26.3"}})};
    assert.equal(engineJarsNeedServer([fapi]),false);
    assert.equal(engineJarsNeedServer([fapi,xaero,zoom]),false);
    assert.equal(engineJarsNeedServer([fapi,xaero,way]),true);
    // DedicatedServer assignability for WebWorkerServer in server-alone mode
    const rt=createRuntime();
    rt.registerNativeClass("net/minecraft/server/MinecraftServer",{superName:"java/lang/Object"});
    rt.registerNativeClass("net/minecraft/server/dedicated/DedicatedServer",{superName:"net/minecraft/server/MinecraftServer"});
    rt.registerNativeClass("net/minecraft/client/web/WebWorkerServer",{superName:"net/minecraft/server/MinecraftServer"});
    assert.equal(rt._isAssignableFrom("net/minecraft/client/web/WebWorkerServer","net/minecraft/server/dedicated/DedicatedServer"),false);
    rt._workerIsDedicatedServer=true;
    rt._invalidateCaches(false);
    assert.equal(rt._isAssignableFrom("net/minecraft/client/web/WebWorkerServer","net/minecraft/server/dedicated/DedicatedServer"),true);

    // Regression: bundled Fabric API satisfies content mod dependency on server fast-path check
    const bundledFapi={filename:"fabric-api.jar",bundled:true,bytes:makeMiniJar({schemaVersion:1,id:"fabric-api",version:"0.169.0",environment:"*",depends:{minecraft:"26.3"}})};
    const depContent={filename:"my-blocks-1.0.jar",bytes:makeMiniJar({schemaVersion:1,id:"my_blocks",version:"1.0.0",environment:"*",depends:{minecraft:"26.3","fabric-api":"*"}})};
    assert.equal(engineJarsNeedServer([depContent,bundledFapi]),true);
    assert.equal(engineJarsNeedServer([xaero,bundledFapi]),false);

    // Regression: nested JiJ server content mod inside a library bundle enables server mod engine
    function makeZip(entries) {
        const parts=[], cds=[];
        let off=0;
        for (const [entryName, rawBytes] of entries) {
            const name=Buffer.from(entryName,"utf8");
            const data=Buffer.isBuffer(rawBytes)?rawBytes:Buffer.from(rawBytes);
            const lfh=Buffer.alloc(30+name.length);
            lfh.writeUInt32LE(0x04034b50,0); lfh.writeUInt16LE(20,4);
            lfh.writeUInt32LE(data.length,18); lfh.writeUInt32LE(data.length,22);
            lfh.writeUInt16LE(name.length,26); name.copy(lfh,30);
            const cdh=Buffer.alloc(46+name.length);
            cdh.writeUInt32LE(0x02014b50,0); cdh.writeUInt16LE(20,4); cdh.writeUInt16LE(20,6);
            cdh.writeUInt32LE(data.length,20); cdh.writeUInt32LE(data.length,24);
            cdh.writeUInt16LE(name.length,28); cdh.writeUInt32LE(off,42); name.copy(cdh,46);
            parts.push(lfh,data); cds.push(cdh); off+=lfh.length+data.length;
        }
        const cdBuf=Buffer.concat(cds);
        const eocd=Buffer.alloc(22);
        eocd.writeUInt32LE(0x06054b50,0); eocd.writeUInt16LE(entries.length,8); eocd.writeUInt16LE(entries.length,10);
        eocd.writeUInt32LE(cdBuf.length,12); eocd.writeUInt32LE(off,16);
        return new Uint8Array(Buffer.concat([...parts,cdBuf,eocd]));
    }
    const nestedSrvBytes=makeMiniJar({schemaVersion:1,id:"nested_content",version:"1.0.0",environment:"server",depends:{minecraft:"26.3"}});
    const archBundle={filename:"architectury-bundle.jar",bytes:makeZip([
        ["fabric.mod.json",JSON.stringify({schemaVersion:1,id:"architectury",version:"15.0.0",environment:"*",depends:{minecraft:"26.3"},jars:[{file:"META-INF/jars/nested.jar"}]})],
        ["META-INF/jars/nested.jar",Buffer.from(nestedSrvBytes)]
    ])};
    assert.equal(engineJarsNeedServer([archBundle]),true);

    // Regression: explicit environment:"server" mod with fabric-*-v1 ID is NOT misclassified as Fabric API
    const fabricHouses={filename:"fabric-houses-v1.jar",bytes:makeMiniJar({schemaVersion:1,id:"fabric-houses-v1",version:"1.0.0",environment:"server",depends:{minecraft:"26.3"}})};
    assert.equal(engineJarsNeedServer([fabricHouses]),true);
    const fabricHousesCommon={filename:"fabric-houses-v1-common.jar",bytes:makeMiniJar({schemaVersion:1,id:"fabric-houses-v1",version:"1.0.0",environment:"*",depends:{minecraft:"26.3"}})};
    assert.equal(engineJarsNeedServer([fabricHousesCommon]),true);
});

test("ImageReader destination read honors negative destination offsets and subsampling",()=>{
    const bridgeSrc=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-bridge.js",import.meta.url),"utf8");
    const ctx=vm.createContext({TextEncoder,TextDecoder,console:{warn(){},log(){},error(){}},Uint8Array,Int8Array,Int32Array,Uint32Array,DataView,ArrayBuffer,URL,performance});
    ctx.self=ctx;
    new vm.Script(source).runInContext(ctx);
    new vm.Script(bridgeSrc).runInContext(ctx);
    const rt=ctx.EaglerJvmTranslator.createRuntime();
    // Build a valid 3x1 RGBA PNG: [Red, Green, Blue]
    function crc32(buf){
        let c=0xffffffff;
        for(let i=0;i<buf.length;i++){c^=buf[i];for(let k=0;k<8;k++)c=(c>>>1)^(c&1?0xedb88320:0);}
        return (c^0xffffffff)>>>0;
    }
    function chunk(type,data){
        const t=Buffer.from(type,"ascii");
        const len=Buffer.alloc(4); len.writeUInt32BE(data.length,0);
        const body=Buffer.concat([t,data]);
        const crc=Buffer.alloc(4); crc.writeUInt32BE(crc32(body),0);
        return Buffer.concat([len,body,crc]);
    }
    const ihdr=Buffer.alloc(13);
    ihdr.writeUInt32BE(3,0); ihdr.writeUInt32BE(1,4); ihdr[8]=8; ihdr[9]=6;
    const rawRow=Buffer.from([0, 255,0,0,255, 0,255,0,255, 0,0,255,255]);
    const idat=deflateSync(rawRow);
    const pngBytes=Buffer.concat([Buffer.from([137,80,78,71,13,10,26,10]),chunk("IHDR",ihdr),chunk("IDAT",idat),chunk("IEND",Buffer.alloc(0))]);
    function makeObj(cn,desc,args){const o=rt.newInstance(cn);rt.invokeSpecial(o,cn,"<init>",desc,args);return o;}
    const jBytes=new ctx.Int8Array(pngBytes.length);
    for(let i=0;i<pngBytes.length;i++)jBytes[i]=(pngBytes[i]<<24)>>24;
    jBytes.__cls="[B";
    const bais=makeObj("java/io/ByteArrayInputStream","([B)V",[jBytes]);
    const iis=rt.invokeStatic("javax/imageio/ImageIO","createImageInputStream","(Ljava/lang/Object;)Ljavax/imageio/stream/ImageInputStream;",[bais]);
    const it=rt.invokeStatic("javax/imageio/ImageIO","getImageReaders","(Ljava/lang/Object;)Ljava/util/Iterator;",[iis]);
    const reader=rt.invokeInterface(it,"java/util/Iterator","next","()Ljava/lang/Object;",[]);
    rt.invokeVirtual(reader,"setInput","(Ljava/lang/Object;ZZ)V",[iis,1,1]);
    // Also verify getImageTypes(0) yields a valid ImageTypeSpecifier (Xaero minimap block colors)
    const typesIt=rt.invokeVirtual(reader,"getImageTypes","(I)Ljava/util/Iterator;",[0]);
    assert.equal(rt.invokeInterface(typesIt,"java/util/Iterator","hasNext","()Z",[]),1);
    // 1. Negative destOffset (-1, 0) into 2x1 dest -> expects [Green, Blue]
    const dest1=makeObj("java/awt/image/BufferedImage","(III)V",[2,1,2]);
    const p1=rt.invokeVirtual(reader,"getDefaultReadParam","()Ljavax/imageio/ImageReadParam;",[]);
    rt.invokeVirtual(p1,"setDestination","(Ljava/awt/image/BufferedImage;)V",[dest1]);
    const pt=makeObj("java/awt/Point","(II)V",[-1,0]);
    rt.invokeVirtual(p1,"setDestinationOffset","(Ljava/awt/Point;)V",[pt]);
    rt.invokeVirtual(reader,"read","(ILjavax/imageio/ImageReadParam;)Ljava/awt/image/BufferedImage;",[0,p1]);
    assert.equal(rt.invokeVirtual(dest1,"getRGB","(II)I",[0,0])>>>0, 0xff00ff00);
    assert.equal(rt.invokeVirtual(dest1,"getRGB","(II)I",[1,0])>>>0, 0xff0000ff);
    // 2. Horizontal subsampling xSub=2 into 2x1 dest -> expects [Red, Blue]
    const dest2=makeObj("java/awt/image/BufferedImage","(III)V",[2,1,2]);
    const p2=rt.invokeVirtual(reader,"getDefaultReadParam","()Ljavax/imageio/ImageReadParam;",[]);
    rt.invokeVirtual(p2,"setDestination","(Ljava/awt/image/BufferedImage;)V",[dest2]);
    rt.invokeVirtual(p2,"setSourceSubsampling","(IIII)V",[2,1,0,0]);
    rt.invokeVirtual(reader,"read","(ILjavax/imageio/ImageReadParam;)Ljava/awt/image/BufferedImage;",[0,p2]);
    assert.equal(rt.invokeVirtual(dest2,"getRGB","(II)I",[0,0])>>>0, 0xffff0000);
    assert.equal(rt.invokeVirtual(dest2,"getRGB","(II)I",[1,0])>>>0, 0xff0000ff);
});

test("dormant hook regexes reject third-party ModifyConstant, ModifyArgs, and unknown Mixin handlers",()=>{
    const mHandler=source.match(/const DORMANT_HANDLER_RE=(\/[^;\n]+\/);/);
    const mAny=source.match(/const DORMANT_ANY_MIXIN_RE=(\/[^;\n]+\/);/);
    assert.ok(mHandler&&mAny);
    const handlerRe=new RegExp(mHandler[1].slice(1,-1));
    const anyMixinRe=new RegExp(mAny[1].slice(1,-1));
    assert.equal(handlerRe.exec("handler$zba000$fabric-lifecycle-events-v1$onEndTick")?.[1],"fabric-lifecycle-events-v1");
    assert.equal(handlerRe.exec("constant$zba000$thirdparty$tweakVal")?.[1],"thirdparty");
    assert.equal(handlerRe.exec("args$zba000$thirdparty$tweakArgs")?.[1],"thirdparty");
    assert.equal(anyMixinRe.test("futureInjector$zba000$thirdparty$hook"),true);
    assert.equal(anyMixinRe.test("lambda$tick$0"),false);
});

test("bridge Window singleton supplies getGuiScaledWidth even in _engine mode",()=>{
    const bridge=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-bridge.js",import.meta.url),"utf8");
    const winSection=bridge.match(/function ensureWindowJsMethods\(ctx,w\)\{[\s\S]*?return ensureWindowJsMethods\(ctx,ctx\.windowSingleton\);\}/);
    assert.ok(winSection,"ensureWindowJsMethods missing");
    assert.ok(/typeof w\.getGuiScaledWidth==="function"/.test(winSection[0]));
    assert.ok(/w\.getGuiScaledWidth=/.test(winSection[0]));
    assert.ok(/w\.getGuiScaledHeight=/.test(winSection[0]));
});

test("translator prepareMixinCache includes incremental v6 per-target reuse with mixin interface pairing",()=>{
    assert.ok(source.includes('const incKey="v6:"+side+":"+pd[0]+":"+pd[1]+":"+pd[2];'));
    assert.ok(source.includes("function analyzeStaticTargets()"));
    assert.ok(source.includes("function collectMixinInterfaceClasses()"));
    assert.ok(source.includes("function isWebUiTakeoverMixin(parsedMx)"));
    assert.ok(source.includes("function engineRecoverFromFailure(error,stage)"));
    assert.ok(source.includes('if(name.indexOf("$md$")>=0)'));
});
