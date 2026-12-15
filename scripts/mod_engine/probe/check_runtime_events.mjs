// Compare every field consumed by live_check in two real Chromium realms.
// No game assets, accounts, existing sessions or external pages are needed.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {existsSync,mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {setTimeout as delay} from "node:timers/promises";
import {observeRuntime,runtimeMessage} from "../runtime_events.mjs";
import {InspectorPipe,pipeStdio,attachPage} from "../inspector_pipe.mjs";
import {recordCPU} from "../recording.mjs";
import {readRecording} from "../recording_evidence.mjs";
import {exceptionFixture} from "./throwable_fixture.mjs";

function exercise() {
    function nested(n,fn) { return n ? nested(n-1,fn) : fn(); }
    function trial() {
        const saved=Error.stackTraceLimit;
        Error.stackTraceLimit=48;
        const example=new Error("logged");
        console.error(example);
        console.warn("[ERROR] mod warning");
        console.log("[FATAL] fatal marker");
        console.info("ordinary",true,0);
        const start=performance.now();
        let last;
        for (let i=0;i<1000;i++) {
            try { throw fixture.create(); } catch (ex) { last=ex; }
        }
        const ms=performance.now()-start;
        const frames=fixture.get(last).map(f=>[f._className,f._methodName]);
        Error.stackTraceLimit=saved;
        return {frames,stack:example.stack,ms};
    }
    setTimeout(()=>nested(80,()=>{throw new Error("uncaught");}),10);
    globalThis.fireRejection=()=>setTimeout(()=>nested(80,()=>{Promise.reject(new Error("rejected"));}),20);
    return nested(80,trial);
}

const pipe=process.argv.includes("--inspector-pipe");
const dir=mkdtempSync(join(tmpdir(),"event-probe-"));
const source=readFileSync(new URL("../../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const chrome=spawn(process.env.CHROME_PATH||"chromium",["--user-data-dir="+dir,pipe?"--remote-debugging-pipe":"--remote-debugging-port=0",
    "--headless=new","--disable-extensions","--no-first-run","--no-default-browser-check","--disable-gpu","about:blank"],{stdio:pipe?pipeStdio:"ignore"});
const exit=new Promise(resolve=>chrome.once("exit",resolve));
const deadline=setTimeout(()=>chrome.kill(),120000);
let ws;
try {
    if (pipe) ws=new InspectorPipe(chrome);
    else {
        const port=join(dir,"DevToolsActivePort");
        for (let i=0;i<150 && !existsSync(port);i++) await delay(100);
        const origin="http://127.0.0.1:"+Number(readFileSync(port,"utf8").split("\n")[0]);
        const page=(await (await fetch(origin+"/json/list")).json()).find(t=>t.type==="page");
        ws=new WebSocket(page.webSocketDebuggerUrl);
        await new Promise((ok,no)=>{ws.onopen=ok;ws.onerror=no;});
    }
    const pending=new Map();
    let worker,id=0;
    const request=sessionId=>(method,params={})=>new Promise((ok,no)=>{
        pending.set(++id,{ok,no});
        ws.send(JSON.stringify({method,params,id,sessionId}));
    });
    const events=[];
    ws.addEventListener("close",e=>{for (const {no} of pending.values()) no(Error(e.reason||"Chrome closed"));});
    ws.addEventListener("message",({data})=>{
        const m=JSON.parse(data);
        if (m.id) {
            const {ok,no}=pending.get(m.id);
            pending.delete(m.id);
            return m.error ? no(Error(m.error.message)) : ok(m.result);
        }
        if (m.method==="Target.attachedToTarget" && m.params.targetInfo.type==="worker") worker=m.params.sessionId;
        const row=runtimeMessage(m,!!worker && m.sessionId===worker);
        if (row) events.push({row,realm:m.sessionId});
    });
    const pageSession=pipe?(await attachPage(request())).sessionId:undefined;
    const send=request(pageSession);
    await send("Target.setAutoAttach",{autoAttach:true,waitForDebuggerOnStart:false,flatten:true});
    const evaluate=async (send,expression)=>{
        const response=await send("Runtime.evaluate",{expression,returnByValue:true});
        if (response.exceptionDetails) throw Error(response.exceptionDetails.exception?.description);
        return response.result.value;
    };
    await evaluate(send,'globalThis.probeWorker=new Worker(URL.createObjectURL(new Blob(["self.onmessage=()=>{}"],{type:"application/javascript"}))); true');
    for (let i=0;i<100 && !worker;i++) await delay(100);
    assert.ok(worker,"worker not attached");
    if (process.argv.includes("--large-reply")) {
        const n=129*1024*1024;
        const response=await evaluate(request(worker),`"begin:"+"x".repeat(${n})+":end"`);
        assert.equal(response.length,n+10);
        assert.ok(response.startsWith("begin:") && response.endsWith(":end"));
        assert.equal(/[^x]/.test(response.slice(6,-4)),false);
        console.log("Received all",response.length,"bytes from worker");
    }
    for (const session of [pageSession,worker]) {
        const req=request(session);
        await req("Runtime.enable");
        await evaluate(req,source+"\n;true");
        await evaluate(req,"globalThis.fixture=("+exceptionFixture+")(EaglerJvmTranslator.createRuntime());true");
        const run=async()=>{
            events.length=0;
            await req("Profiler.enable");
            await req("Profiler.setSamplingInterval",{interval:1000});
            await req("Profiler.start");
            const {ms,frames,stack}=await evaluate(req,"("+exercise+")()\n//# sourceURL=observation.js");
            const {profile}=await req("Profiler.stop");
            await req("Profiler.disable");
            // Worker delivery of an uncaught timer and an unhandled promise
            // can race. Trigger the latter only after observing the former.
            for (let i=0;i<100 && events.filter(e=>e.realm===session).length<5;i++) await delay(50);
            const beforeRejection=events.filter(e=>e.realm===session);
            assert.equal(beforeRejection.length,5);
            assert.match(beforeRejection.at(-1).row.text,/UNCAUGHT Error: uncaught/);
            await evaluate(req,"globalThis.fireRejection()");
            for (let i=0;i<100 && events.filter(e=>e.realm===session).length<6;i++) await delay(50);
            const records=events.filter(e=>e.realm===session).map(e=>e.row);
            assert.equal(records.length,6);
            assert.equal(records.filter(e=>e.error).length,5);
            for (const word of ["uncaught","rejected"])
                assert.ok(records.some(e=>e.type==="uncaught" && e.text.includes(word)),word);
            assert.equal(stack.split("\n").length,49);
            assert.deepEqual(frames[0],["example.Source","create"]);
            assert.ok(profile.samples.length>0 && profile.nodes.some(n=>/^jvm__\d+$/.test(n.callFrame.functionName)));
            console.log(session===worker?"worker":"page",ms.toFixed(1),"ms",profile.samples.length,"samples");
            return {frames,stack,records};
        };
        const original=await run();
        assert.equal(await observeRuntime(req),8);
        assert.deepEqual(await run(),original);
        const files=new Map();
        const finish=await recordCPU({request:req,intervalUs:1000,partMs:100,withSources:true,
            save:(suffix,data)=>files.set("probe"+suffix,data)});
        for(let i=0;i<4;i++) {
            await evaluate(req,`(()=>{const end=performance.now()+100;let count=0;
                while(performance.now()<end){fixture.create();count++}return count})()`);
            await delay(70);
        }
        const info=await finish();
        assert.deepEqual(info.sources,[]);
        assert.ok(info.parts.length>=2,"missing rollover");
        const {counts,timing}=readRecording("probe",info,key=>files.get(key),{split:true});
        assert.ok(counts.get("example/Source.create")>0,"compiled creator not sampled");
        console.log(session===worker?"worker":"page","parts",info.parts.length,"samples",info.samples,
            "between recordings",timing.betweenUs,"us");
    }
    console.log("RUNTIME_EVENTS_PASS");
} finally {
    clearTimeout(deadline);
    ws?.close();
    chrome.kill();
    await exit;
    rmSync(dir,{force:true,recursive:true,maxRetries:4});
}
