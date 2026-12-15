import {test} from "node:test";
import {strict as assert} from "node:assert";
import {recordCPU} from "./recording.mjs";
import {readRecording} from "./recording_evidence.mjs";

async function recorder({split=true,fail=false,labels}={}) {
    const files=new Map(), calls=[];
    let rotate, count=0, stop, release;
    const barrier=new Promise(r=>{release=r;});
    const request=async(method,params)=>{
        calls.push(method);
        if(method==="Runtime.evaluate") {
            assert.match(params.expression,/jvm__5/);
            return {result:{value:labels || {jvm__5:"demo/Steps.apply",jvm__9:"demo/Steps.again"}}};
        }
        if(method!=="Profiler.stop") return {};
        const index=count++;
        if(!index && split) await barrier;
        if(fail) throw Error("export failed");
        const startTime=index*110;
        const name=index?"jvm__9":"jvm__5";
        return {profile:{nodes:[
            {id:1,callFrame:{functionName:"jvm__5"},children:[2]},
            {id:2,callFrame:{functionName:name}}
        ],samples:[2,2,1],startTime,endTime:startTime+100,timeDeltas:[5,15,20]}};
    };
    stop=await recordCPU({request,intervalUs:1000,partMs:split?5000:0,
        save:(key,value)=>files.set("server"+key,value),
        schedule:fn=>{rotate=fn;return 1;},cancel:()=>{rotate=null;}});
    return {files,rotate,release,stop,calls};
}

test("an in-flight rollover completes once before the final range",async()=>{
    const {files,rotate,release,stop,calls}=await recorder();
    rotate();
    const final=stop();
    release();
    const info=await final;
    assert.deepEqual(calls,["Profiler.enable","Profiler.setSamplingInterval","Profiler.start","Profiler.stop",
        "Profiler.start","Profiler.stop","Profiler.disable","Runtime.evaluate"]);
    assert.equal(info.parts.length,2);
    assert.equal(info.samples,6);
    assert.equal(info.translatedMethods,2);
    const {counts,timing}=readRecording("server",info,path=>files.get(path),{split:true});
    assert.deepEqual(Object.fromEntries(counts),{"demo/Steps.apply":6,"demo/Steps.again":2});
    assert.equal(timing.betweenUs,10);
    assert.deepEqual(timing.parts.map(x=>x.durationUs),[100,100]);
    await assert.rejects(stop,/already stopped/);
});

test("unsegmented profiles preserve the original file names and result shape",async()=>{
    const {stop,files}=await recorder({split:false});
    const info=await stop();
    assert.deepEqual(info,{samples:3,translatedMethods:1,intervalUs:1000});
    assert.deepEqual([...files.keys()],["server.cpuprofile","server-methods.json"]);
    const read=path=>files.get(path);
    assert.equal(readRecording("server",info,read).counts.get("demo/Steps.apply"),3);
    assert.throws(()=>readRecording("server",info,read,{split:true}),/Mismatched/);
});

test("reject overlapping ranges, missing labels, changed times, samples or method identity",async()=>{
    const {stop,rotate,release,files}=await recorder();
    rotate();
    release();
    const info=await stop();
    const verify=(i,f=files)=>readRecording("server",i,k=>f.get(k),{split:true});
    assert.throws(()=>verify({...info,samples:5}),/Mismatched/);
    assert.throws(()=>verify({...info,intervalUs:0}),/Mismatched/);
    assert.throws(()=>verify({...info,parts:[]}),/Mismatched/);
    for (const key of files.keys()) {
        const missing=new Map(files);
        missing.delete(key);
        assert.throws(()=>verify(info,missing),/Mismatched/);
    }
    const altered=structuredClone(files);
    altered.get("server-part-2-methods.json").jvm__5="demo/Other.name";
    assert.throws(()=>verify(info,altered),/Mismatched/);
    info.parts[1].startTime=99;
    assert.throws(()=>verify(info),/Mismatched/);
    files.get("server-part-2.cpuprofile").startTime=99;
    assert.throws(()=>verify(info),/Mismatched/);
});

test("a failed intermediate export fails the recording",async()=>{
    const {stop,rotate,release,calls}=await recorder({fail:true});
    rotate();
    release();
    await assert.rejects(stop,/export failed/);
    assert.equal(calls.at(-1),"Profiler.disable");
});

test("missing method labels fail while explicit nulls provide no method evidence",async()=>{
    const empty=await recorder({split:false,labels:{}});
    await assert.rejects(empty.stop,/Incomplete profile label/);
    const {stop,files}=await recorder({split:false,labels:{jvm__5:null}});
    assert.equal(readRecording("server",await stop(),key=>files.get(key)).counts.size,0);
});
