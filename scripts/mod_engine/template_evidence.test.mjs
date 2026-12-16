import {test} from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {mkdtempSync,writeFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {generatedWorld} from "./world_evidence.mjs";
import {parseVisits} from "./visits.mjs";
import {readTemplates,compareTemplates,enoughMatches,matchedBlocks,sampleOverlaps,samplesForPiece} from "./template_evidence.mjs";

const prefix = "12.1 [log] {W} [INFO] minecraft - [STDOUT]: WEBCRAFT_";
const coords = " test:biome -1 -2 test:ruin ";
const start = prefix + "START" + coords + "1 -25 60 -41 -7 82 -23";
const piece = prefix + "PIECE" + coords + "test:wall CLOCKWISE_90 -16 61 -32";
const record = generatedWorld([start,piece]).structures[0];

test("direct templates mirror before rotating about a nonzero pivot and keep the original Y",()=>{
    const template={samples:[{x:4,y:2,z:1,id:"test:tile"}]};
    for (const [mirror,rotation,at] of [
        ["NONE","NONE",[-12,63,-31]],
        ["FRONT_BACK","NONE",[-20,63,-31]],
        ["LEFT_RIGHT","CLOCKWISE_90",[-10,63,-27]],
        ["FRONT_BACK","COUNTERCLOCKWISE_90",[-16,63,-23]],
        ["FRONT_BACK","CLOCKWISE_180",[-8,63,-27]]
    ]) {
        const row=piece.replace("CLOCKWISE_90",rotation)+" "+mirror+" 2 7 3";
        const result=generatedWorld([start,row]);
        assert.deepEqual(result.invalid,[]);
        const structure=result.structures[0],direct=structure.templates[0];
        assert.deepEqual(direct,{template:"test:wall",rotation,origin:[-16,61,-32],mirror,pivot:[2,7,3]});
        assert.deepEqual(samplesForPiece(structure,direct,template),[{at,id:"test:tile"}]);
    }
    const {structures:[s]}=generatedWorld([start,piece+" FRONT_BACK 2 0 3"]);
    assert.deepEqual(samplesForPiece(s,s.templates[0],{samples:[{x:80,y:2,z:1,id:"test:tile"}]}),[]);
});

test("malformed direct transforms provide no candidate positions",()=>{
    for (const suffix of ["NONE","UNKNOWN 1 2 3","FRONT_BACK 1.5 2 3","LEFT_RIGHT 1 2",
            "NONE 9007199254740992 0 0","NONE 0 0 0 1","NONE no 1 1"]) {
        const result=generatedWorld([start,piece+" "+suffix]);
        assert.equal(result.invalid.length,1);
        assert.equal(result.structures[0].templates,undefined);
    }
});
const wall = record.templates[0];
const template = {archive:"test.jar",blocks:9,palettes:1,samples:[
    {id:"test:rock",x:2,y:1,z:4},{id:"test:rock",x:2,y:2,z:4},
    {id:"test:tile",x:2,y:3,z:4},{id:"test:grass",x:30,y:0,z:0}
]};

test("only attributed structure pieces with an exact valid transform are evidence", () => {
    assert.equal(generatedWorld([piece]).invalid.length,1);
    assert.equal(generatedWorld([piece,start,piece]).structures[0].templates.length,1);
    assert.deepEqual(wall,{template:"test:wall",rotation:"CLOCKWISE_90",origin:[-16,61,-32]});
    assert.equal(generatedWorld([start,piece.replace("CLOCKWISE_90","turn"),piece+" extra",
        piece.replace("-16","NaN"),piece.replace("test:wall","none")]).invalid.length,4);
    assert.equal(generatedWorld([start,piece.replace("{W} ","")]).structures[0].templates,undefined);
    assert.deepEqual(parseVisits("dimension=test:world"),[{kind:"dimension",query:"test:world"}]);
    assert.throws(()=>parseVisits("dimension=#test:world"));
});

test("all jigsaw rotations preserve the local pivot and filter out-of-bounds samples", () => {
    for (const [rotation,at] of Object.entries({NONE:[-14,62,-28],CLOCKWISE_90:[-20,62,-30],
            CLOCKWISE_180:[-18,62,-36],COUNTERCLOCKWISE_90:[-12,62,-34]})) {
        const samples = samplesForPiece(record,{...wall,rotation},template);
        assert.deepEqual(samples[0].at,at);
        assert.equal(samples.length,3);
    }
    assert.throws(()=>samplesForPiece(record,{...wall,rotation:"missing"},template));
});

test("a connector's final block follows the piece rotation and gets a server check",()=>{
    const samples=samplesForPiece(record,wall,{samples:[
        ...template.samples.slice(0,2),{...template.samples[0],y:3,fromJigsaw:true}
    ]});
    assert.deepEqual(samples[2],{at:[-20,64,-30],id:"test:rock",fromJigsaw:true});
    assert.deepEqual(matchedBlocks(samples,samples.map(s=>s.id)),[samples[2],samples[0],samples[1]]);
    assert.deepEqual(matchedBlocks(samples,["test:rock","test:rock","minecraft:air"]),samples.slice(0,2));
});

test("three common blocks cannot verify a large structure with another structure over it",()=>{
    const samples=Array.from({length:33},(_,i)=>({at:[2224+i,88,1081],id:"test:block"+(i%2)}));
    assert.equal(enoughMatches(samples,samples.slice(0,3)),false);
    assert.equal(enoughMatches(samples.slice(0,6),samples.slice(0,3)),false);
    assert.equal(enoughMatches(samples,samples.slice(0,17)),true);
    const start={dimension:"test:place",x:139,z:68,structure:"test:camp",bounds:[2200,76,1059,2270,104,1106]};
    const other={...start,x:140,z:70,structure:"test:keep",bounds:[2195,26,1075,2242,113,1122]};
    const structures=[start,other,{...other,dimension:"test:sky"},{...other,bounds:[0,0,0,1,1,1]}];
    const hits=sampleOverlaps(start,structures,samples);
    assert.equal(hits.length,1);
    assert.equal(hits[0].structure,"test:keep");
    assert.equal(hits[0].positions,19);
    assert.equal(samples.length,33);
});

test("template indexes are bound to the supplied archives by digest", t => {
    const root = mkdtempSync(join(tmpdir(),"webcraft-template-"));
    t.after(()=>rmSync(root,{recursive:true,force:true}));
    const input = join(root,"test.jar"), index = join(root,"index.json");
    writeFileSync(input,"sample");
    const archives = {"test.jar":createHash("sha256").update("sample").digest("hex")};
    const put = value => writeFileSync(index,JSON.stringify({archives,templates:{"test:wall":value}}));
    put(template);
    assert.equal(readTemplates(index,[input]).check.size,1);
    assert.throws(()=>readTemplates(index,[]),/archive mismatch/);
    put({...template,fallbackAir:2});
    assert.equal(readTemplates(index,[input]).check.fallbackAir,2);
    for (const fallbackAir of [null,-1,0.5,6,10]) {
        put({...template,fallbackAir});
        assert.throws(()=>readTemplates(index,[input]),/Invalid block/);
    }
    put({...template,archive:"other.jar"});
    assert.throws(()=>readTemplates(index,[input]),/Invalid block/);
    put({...template,samples:[{id:"test:block run say hi",x:1,y:2,z:3}]});
    assert.throws(()=>readTemplates(index,[input]),/Invalid block/);
    put({...template,samples:[{...template.samples[0],fromJigsaw:"false"}]});
    assert.throws(()=>readTemplates(index,[input]),/Invalid block/);
    const frame = {id:"minecraft:item_frame",x:3,y:1,z:4,item:"minecraft:clock"};
    put({...template,attachments:[frame]});
    assert.deepEqual(readTemplates(index,[input]).index.get("test:wall").attachments,[frame]);
    for (const change of [{x:3.4},{id:"test:e] run say hello"},{item:"air"}]) {
        put({...template,attachments:[{...frame,...change}]});
        assert.throws(()=>readTemplates(index,[input]),/Invalid block/);
    }
    put(template);
    writeFileSync(input,"another");
    assert.throws(()=>readTemplates(index,[input]),/archive mismatch/);
});

const yes="[CHAT] Test passed",no="[CHAT] Test failed";
function recordGroup(calls) {
    return async group=>{
        calls.push(...group);
        return group.map(()=>yes);
    };
}

test("pending pieces get another reading after neighboring chunks arrive",async()=>{
    const index=new Map([["test:wall",template]]);
    const both={...record,templates:[wall,{...wall,rotation:"NONE"}]};
    const output=[],commands=[],pending=[null,null,null],ready=["test:rock","test:rock","test:tile"];
    let polls=0;
    const driver={ev:async()=>++polls===1?[...pending,"test:air","test:air","test:air"]:ready,
        sleep:async()=>{},query:recordGroup(commands)};
    assert.deepEqual(await compareTemplates(driver,both,index,output),[-20,62,-30]);
    assert.equal(polls,2);
    assert.equal(commands.length,3);
    assert.equal(output[1].confirmed.length,0);
    const late={...driver,ev:async()=>[...pending,...ready],sleep:async()=>assert.fail("unexpected wait")};
    assert.deepEqual(await compareTemplates(late,both,index,[]),[-14,62,-28]);
    assert.equal(await compareTemplates({...driver,worldMs:0,ev:async()=>pending},record,index,[]),null);
    await assert.rejects(compareTemplates({...driver,ev:async()=>[]},record,index,[]),/Missing client/);
});

test("a single snapshot checks every contributing archive and keeps the primary focus", async () => {
    const index=new Map([["test:wall",template],["other:house",{...template,archive:"other.jar"}]]);
    const house={...wall,template:"other:house",rotation:"NONE"};
    const both={...record,templates:[wall,{...wall,origin:[-17,61,-32]},house,{...house,origin:[-18,61,-32]}]};
    const output=[],commands=[],ready=["test:rock","test:rock","test:tile"];
    const driver={ev:async()=>[...ready,...ready,...ready,null,null,null],query:recordGroup(commands)};
    assert.deepEqual(await compareTemplates(driver,both,index,output),[-20,62,-30]);
    assert.equal(commands.length,6);
    assert.deepEqual(output.map(c=>c.confirmed.length),[3,0,3,0]);
    assert.deepEqual(output.map(c=>c.clientMatches),[3,3,3,0]);
    assert.ok(output[2].serverCheck.conditions.includes("block -14 64 -28 test:tile"));
    let queried=0;
    const changed=[];
    await assert.rejects(compareTemplates({...driver,query:async()=>++queried===1?[yes,yes,yes]:[no,yes,yes],
        ask:async()=>false,sleep:async()=>{}},both,index,changed),/disagrees/);
    assert.equal(changed[2].mismatch.id,"test:rock");
});

test("client observations need independent server checks at distinct locations", async () => {
    const index = new Map([["test:wall",template]]);
    const calls = [], output = [];
    const driver = {ev:async()=>["test:rock","test:rock","test:tile"],query:recordGroup(calls)};
    assert.deepEqual(await compareTemplates(driver,record,index,output),[-20,62,-30]);
    assert.equal(output[0].confirmed.length,3);
    assert.equal(calls[1],"block -20 64 -30 test:tile");
    const one = output[0].samples[0];
    assert.equal(matchedBlocks([one,one],["test:rock","test:rock"]).length,1);
    assert.equal(await compareTemplates(driver,{...record,templates:[]},index,[]),null);
    assert.equal(await compareTemplates({...driver,ev:async()=>["test:rock","test:rock","test:air"]},record,index,[]),null);
    const lost=[];
    await assert.rejects(compareTemplates({...driver,sleep:async()=>{},query:async()=>[yes,no,yes],
        ask:async()=>false},record,index,lost),/disagrees/);
    assert.deepEqual(lost[0].serverCheck.replies,[yes,no,yes]);
    assert.equal(lost[0].confirmed.length,1);
    assert.equal(lost[0].mismatch.id,"test:tile");
    assert.equal(lost[0].mismatch.readings.length,3);
    const changed=[];
    let observations=0;
    await assert.rejects(compareTemplates({
        ev:async()=>++observations===1 ? driver.ev() : ["test:dirt"],
        query:async()=>[no,yes,yes],ask:async cmd=>cmd.endsWith("test:dirt")
    },record,index,changed),/disagrees/);
    assert.deepEqual(changed[0].mismatch.readings,[{client:"test:dirt",expected:false,agrees:true}]);
    for (const replies of [[yes,yes],[yes,yes,yes,no],[yes,yes+" Count: 1",yes]]) {
        const partial=[];
        await assert.rejects(compareTemplates({...driver,query:async()=>replies},record,index,partial),/invalid block/);
        assert.equal(partial[0].confirmed.length,0);
    }
    const connectors = {template:"test:wall",total:1,resolved:1,populated:1};
    const different = new Map([["test:wall",{...template,connectors:2,palettes:1}]]);
    await assert.rejects(compareTemplates(driver,{...record,connectors},different,[]),/connector count/);
});
