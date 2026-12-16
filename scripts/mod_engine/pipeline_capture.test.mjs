import test from "node:test";
import assert from "node:assert/strict";
import {captureSources,captureField,registrations} from "./probe/capture_pipelines.mjs";

const pair={location:"demo:one",shaders:{VERTEX:"demo:core/thing",FRAGMENT:"minecraft:core/base"}};
const source="#version 330\r\n// 🌎\n";

test("capture keeps the original shader text, shares repeated stages and leaves base stages to the game",()=>{
    const entries=[];
    const result=captureSources([pair,{...pair,location:"demo:two"}],entry=>{
        if (entry.startsWith("assets/minecraft/")) return;
        entries.push(entry);
        return Buffer.from(source);
    });
    assert.deepEqual(entries,["assets/demo/shaders/core/thing.vsh"]);
    assert.deepEqual(result,{"demo:core/thing|VERTEX":source});
});

test("capture rejects missing or ambiguous stages and invalid resource paths",()=>{
    const bytes=()=>Buffer.from(source);
    assert.throws(()=>captureSources([],bytes),/No new/);
    assert.throws(()=>captureSources([pair,pair],bytes),/Duplicate/);
    assert.throws(()=>captureSources([pair],()=>undefined),/Missing shader/);
    assert.throws(()=>captureSources([pair],()=>Buffer.from(" \n")),/Empty shader/);
    assert.throws(()=>captureSources([pair],()=>Buffer.from([255])),/encoded data/);
    for (const shaders of [{VERTEX:"demo:v"}, {...pair.shaders,COMPUTE:"demo:c"},
        ...["a:b/../c","a:/foo","a:./bar","a:foo//bar","a:UP","foo",null].map(id=>({...pair.shaders,FRAGMENT:id}))]) {
        assert.throws(()=>captureSources([{...pair,shaders}],bytes),/Expected a shader pair|Unsupported stage/);
    }
});

test("require a static field declared on the given class with the pipeline descriptor",()=>{
    const owner="example/Holder$Inner",field="PIPELINE",symbol="example.Holder$Inner#PIPELINE";
    const desc="Lcom/mojang/renderpearl/api/pipeline/RenderPipeline;";
    const parse=(accessFlags=8,descriptor=desc,name=owner)=>()=>({name,fields:[{name:field,accessFlags,descriptor}]});
    const read=p=>p===owner+".class"?Buffer.alloc(1):null;
    assert.deepEqual(captureField(symbol,parse(),read),{owner,field});
    assert.throws(()=>captureField("../Holder#X",parse(),read),/fully qualified/);
    assert.throws(()=>captureField("example.Missing#X",parse(),read),/No class/);
    for (const invalid of [parse(0),parse(8,"I"),parse(8,desc,"example/Other")])
        assert.throws(()=>captureField(symbol,invalid,read),/Not a declared/);
});

test("require the requested registration, retain companion stages and reject collisions",()=>{
    const id=p=>p.location,base={location:"game:base"},companion={location:"demo:oit"};
    assert.deepEqual(registrations([base],[{...base},pair,companion],[{...pair}],id),[pair,companion]);
    assert.throws(()=>registrations([base],[base,pair],[base],id),/No new/);
    assert.throws(()=>registrations([base],[base,pair],[companion],id),/No new/);
    assert.throws(()=>registrations([base],[pair],[pair],id),/Lost/);
    assert.throws(()=>registrations([base],[base,pair,{...pair}],[pair],id),/Duplicate/);
});
