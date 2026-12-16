import {test} from "node:test";
import {strict as assert} from "node:assert";
import {runInNewContext} from "node:vm";
import {recordCPU} from "./recording.mjs";
import {groupSamples,readRecording} from "./recording_evidence.mjs";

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
    const key="server-methods.json",names=files.get(key);
    files.set(key,{jvm__9:names.jvm__5});
    assert.throws(()=>readRecording("server",info,read),/Mismatched/);
    files.set(key,names);
    files.get("server.cpuprofile").samples=[];
    assert.throws(()=>readRecording("server",{...info,samples:0},read),/Mismatched/);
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

test("link a sampled class to its live archive without loading classes or using the current caller",async()=>{
    const record={parsed:{},_ownerModId:"child",_sourceJar:"lib.jar"};
    const definitions=new Map([["test/Lib",record],["test/Unused",record],
        ["test/Wrong",{...record,_sourceJar:"other.jar"}],["test/NoEntry",record]]);
    definitions.get=()=>assert.fail("class resolution");
    const mod={id:"child",file:"lib.jar",parent:"outer",
        dir:{entries:new Set(["test/Lib.class","test/Unused.class","test/Wrong.class"])}};
    const runtime={definedClasses:definitions,currentModId:"caller",_modLoader:{mods:[mod]}};
    const labels={jvm__1:"test/Lib.act",jvm__2:"test/Wrong.run",jvm__3:"test/NoEntry.use",jvm__4:null};
    const nodes=Object.keys(labels).map((functionName,i)=>({id:i+1,callFrame:{functionName}}));
    const request=async(method,args)=>{
        if (method==="Profiler.stop") return {profile:{nodes,samples:[1,2,1,3]}};
        if (method!=="Runtime.evaluate") return {};
        const value=runInNewContext(args.expression,{EaglerJvmTranslator:{compiledMethodName:id=>labels[id]},
            __minecraftEngineSite:{engine:{runtime}}});
        return {result:{value:JSON.parse(JSON.stringify(value))}};
    };
    const files=new Map();
    const finish=await recordCPU({request,intervalUs:2000,save:(key,data)=>files.set("p"+key,data),withSources:true});
    const info=await finish();
    assert.deepEqual(info.sources,[{id:"child",file:"lib.jar",classes:["test/Lib"]}]);
    const {counts}=readRecording("p",info,k=>files.get(k));
    const loader=[{...mod,archiveChecked:true}];
    assert.deepEqual(groupSamples(counts,info.sources,loader),[
        {id:"child",file:"lib.jar",parent:"outer",methods:[{method:"test/Lib.act",samples:2}]}]);
    for (const diff of [{archiveChecked:false},{file:"another.jar"},{id:"foreign"}])
        assert.deepEqual(groupSamples(counts,info.sources,[{...loader[0],...diff}]),[]);
    assert.deepEqual(groupSamples(counts,info.sources,[...loader,...loader]),[]);
});

test("separate merged name matches and omit ambiguous handlers, even in a mod class",()=>{
    const source={id:"a",file:"a.jar",classes:["x/Block"]};
    const counts=new Map([["x/Block.activate",3],["x/Block.hook",2],["x/Block.hidden",1]]);
    const a={id:"a",file:"a.jar",parent:null,archiveChecked:true};
    const b={id:"b",file:"b.jar",parent:null,archiveChecked:true,merged:[
        {target:"x/Block",method:"hook(I)V"},{target:"x/Block",method:"hidden()V"},{target:"x/Block",method:"hidden(I)V"}]};
    assert.deepEqual(groupSamples(counts,[source],[a,b]),[
        {id:"a",file:"a.jar",parent:null,methods:[{method:"x/Block.activate",samples:3}]},
        {id:"b",file:"b.jar",parent:null,methods:[{method:"x/Block.hook",samples:2,mergedName:true}]}]);
});
