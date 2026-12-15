import test from "node:test";
import assert from "node:assert/strict";
import {generatedWorld,surveyWorld,locateResult} from "./world_evidence.mjs";

test("incremental surveys recheck a changed prefix and keep earlier snapshots intact",()=>{
    const prefix="16.0 [log] {W} ";
    const key=" minecraft:overworld -36 -25 example:village ";
    const start=prefix+"WEBCRAFT_START"+key+"3 -674 62 -470 -469 141 -325";
    const piece=prefix+"WEBCRAFT_PIECE"+key+"test:house NONE -561 100 -387";
    const layout=prefix+"WEBCRAFT_LAYOUT"+key+"1 3 test:house=1";
    const chunk=prefix+"WEBCRAFT_CHUNK minecraft:overworld -36 -25 test:biome 100 minecraft:stone";
    const link=prefix+"WEBCRAFT_LINKS"+key+"test:house 3 1 1";
    const tick=prefix+"WEBCRAFT_TICKING minecraft:overworld -36 -25 123 FULL false true";
    const use=prefix+"WEBCRAFT_USE server minecraft:overworld 123 MAIN_HAND test:b 8 8 8 UP";
    const lines=[],views=[];
    for(const s of [piece,layout,chunk,link,start,tick,use,chunk.replace("stone","dirt"),
            layout,piece.replace("house","well"),tick+" invalid",start.replace("3 -674","1 -674")]) {
        lines.push(s);
        const expected=generatedWorld(lines),current=surveyWorld(lines);
        assert.deepEqual(current,expected);
        views.push([expected,current]);
        lines.push("plain text");
        assert.equal(surveyWorld(lines),current);
    }
    for (const [expected,snapshot] of views) assert.deepEqual(snapshot,expected);
    assert.throws(()=>{views[4][1].structures[0].templates[0].rotation="changed";},TypeError);
    lines[0]=lines[0].replace("{W} ","");
    assert.deepEqual(surveyWorld(lines),generatedWorld(lines));
    lines.splice(5);
    assert.deepEqual(surveyWorld(lines),generatedWorld(lines));
    lines.push(tick,null);
    assert.throws(()=>surveyWorld(lines));
    lines.pop();
    assert.deepEqual(surveyWorld(lines),generatedWorld(lines));
    assert.deepEqual(surveyWorld([]),generatedWorld([]));
});

test("village layout counts include unsampled pieces and never substitute for block evidence",()=>{
    const prefix="16.0 [log] {W} ";
    const key=" minecraft:overworld -36 -25 example:village ";
    const start=prefix+"WEBCRAFT_START"+key+"132 -674 62 -470 -469 141 -325";
    const piece=prefix+"WEBCRAFT_PIECE"+key+"test:house NONE -561 100 -387";
    const row=prefix+"WEBCRAFT_LAYOUT"+key;
    const good="131 132 test:house=121 test:lamp=10";
    const result=generatedWorld([start,piece,row+good]);
    assert.deepEqual(result.invalid,[]);
    const [village]=result.structures;
    assert.deepEqual(village.layout,{named:131,pieces:132,counts:{"test:house":121,"test:lamp":10}});
    assert.equal(village.templates.length,1);
    assert.equal(village.templates[0].template,"test:house");
    for (const bad of ["131 132 test:house=10","131 130 test:house=131","131 132 test:house=131 test:lamp=0",
            "131 132 test:lamp=131","1 20 test:house=1","2 132 test:house=1 test:house=1",
            "1 132 test:house=1=1","x 132 test:house=1","1 132 house=1","1 132 test:house=1.0"]) {
        const report=generatedWorld([start,piece,row+bad]);
        assert.equal(report.invalid.length,1,bad);
        assert.equal(report.structures[0].layout,undefined);
    }
    for (const events of [[row+good],[start,row+good],[start,piece,row+good,row+good]])
        assert.ok(generatedWorld(events).invalid.length);
    for(const spoof of ["[CHAT] "+row+good,row.replace("{W} ","")+good]) {
        const report=generatedWorld([start,piece,spoof]);
        assert.equal(report.structures[0].layout,undefined);
    }
});

test("chunk status is a time series separate from generation and server assertions",()=>{
    const prefix="22.8 [log] {W} WEBCRAFT_TICKING minecraft:overworld 0 -3 ";
    const output=generatedWorld([prefix+"80 MISSING false true",prefix+"160 FULL true true",
        prefix+"240 ENTITY_TICKING true false",prefix+"300 UNKNOWN true true",prefix+"x FULL true true",
        prefix+"320 FULL 1 true","[CHAT] WEBCRAFT_TICKING minecraft:overworld 0 -3 9 FULL true true"]);
    assert.equal(output.chunks.length,0);
    assert.equal(output.invalid.length,3);
    assert.deepEqual(output.ticking.map(({tick,status,entities,spectator})=>[tick,status,entities,spectator]),
        [[80,"MISSING",false,true],[160,"FULL",true,true],[240,"ENTITY_TICKING",true,false]]);
});

test("block-use events preserve direction and independent client and worker origins",()=>{
    const event="WEBCRAFT_USE client minecraft:overworld 234 MAIN_HAND example:brick -1078 219 33 UP";
    const client="144.5 [log] "+event;
    const server="144.7 [info] {W} [JVM] "+event.replace("client","server");
    const status="145.0 [log] {W} WEBCRAFT_TICKING minecraft:overworld -68 2 240 ENTITY_TICKING true false true";
    const result=generatedWorld([client,server,status,"[CHAT] "+event,client.replace("client","server"),
        server.replace("219","?"),client.replace("UP","null"),status.replace(/true$/,"1")]);
    assert.equal(result.invalid.length,4);
    assert.equal(result.ticking[0].clientLoaded,true);
    assert.deepEqual(result.uses.map(({side})=>side),["client","server"]);
    assert.deepEqual(result.uses[1],{side:"server",dimension:"minecraft:overworld",tick:234,
        hand:"MAIN_HAND",item:"example:brick",at:[-1078,219,33],face:"UP"});
});

test("only valid server generation events contribute chunks and structure starts", () => {
    const prefix = "22.8 [log] {W} [INFO] minecraft - [STDOUT]: ";
    const chunk = "WEBCRAFT_CHUNK minecraft:overworld -4 5 test:woods 78 test:leaves";
    const start = "WEBCRAFT_START minecraft:overworld -4 5 test:ruin 3 -58 62 80 -34 89 97";
    const result = generatedWorld([prefix + chunk,prefix + chunk,prefix + start,prefix + start,
        prefix + start.replace("3 -58","0 -58"), prefix + chunk.replace("78","oops"),
        prefix + start.replace("62","100"), prefix + "[CHAT] " + chunk,
        prefix.replace("{W} ","") + chunk.replace("woods","forest")]);
    assert.deepEqual(result.biomes,["test:woods"]);
    assert.equal(result.chunks.length,1);
    assert.equal(result.chunks[0].x,-4);
    assert.deepEqual(result.surfaces,["test:leaves"]);
    assert.equal(result.structures.length,1);
    assert.equal(result.structures[0].pieces,3);
    assert.equal(result.invalid.length,3);
    assert.equal(generatedWorld(["0.1 [log] {W} [JVM] " + chunk]).chunks.length,1);
    assert.equal(generatedWorld(["Registered test:ruin"]).structures.length,0);
});

test("locate retains signed coordinates and resolves a tag to the found key", () => {
    assert.deepEqual(locateResult("[CHAT] The nearest #test:forest (test:wood) is at [-32, 81, -49] (99 blocks away)"),
        {id:"test:wood",x:-32,y:81,z:-49});
    assert.deepEqual(locateResult("[CHAT] The nearest test:town is at [150, ~, -10] (99 blocks away)"),
        {id:"test:town",x:150,y:null,z:-10});
    assert.throws(() => locateResult("[CHAT] Could not find a structure of type test:town nearby"));
});

import {parseVisits, nearbyStart, travelLoaded, surfaceBlock, surfacePoints, visitWorld, clearView, viewPoints, floorViews,terrainSurvey} from "./visits.mjs";

const around=Array.from({length:9},(_,n)=>({key:[n%3-1,Math.floor(n/3)-1].join(","),loaded:true}));

test("the entire client terrain survey must arrive before the deadline",async()=>{
    const log=["0.1 [log] {W} WEBCRAFT_CHUNK test:world 0 0 test:hills 60 minecraft:grass_block"];
    const complete={samples:25,pending:0,chunks:around};
    const partial={samples:20,pending:5,chunks:around.with(2,{key:"1,-1",loaded:false})};
    let time=0;
    const driver={log,worldMs:120000,ev:async()=>time<94000?partial:complete,sleep:async ms=>time+=ms};
    const found={x:8,z:8,id:"test:hills"},visit={kind:"biome",query:found.id};
    const run=d=>terrainSurvey({...driver,...d},visit,found,"test:world",()=>time);
    assert.equal((await run({})).sample.samples,25);
    assert.deepEqual(visit.delivery[0].missing,["1,-1"]);
    assert.equal(visit.delivery[0].server,1);
    assert.equal(visit.delivery.at(-1).client,9);
    assert.equal(visit.delivery.at(-1).elapsed,94000);
    await assert.rejects(run({worldMs:3000,ev:async()=>partial}),/Incomplete generated/);
    await assert.rejects(run({ev:async()=>({...complete,samples:24})}),/survey response/);
    await assert.rejects(run({ev:async()=>({...complete,chunks:around.with(4,around[0])})}),/cache report/);
    await assert.rejects(run({worldMs:2000,ev:async()=>{time+=2001;return complete;}}),/Incomplete generated/);
});

test("a ceiling view needs a real floor and consecutive air including headroom",()=>{
    const open=Array(5).fill("minecraft:cave_air");
    const rock="test:rock";
    const column=[rock,...open,rock,"minecraft:air",...open,...open,"minecraft:bedrock"];
    assert.deepEqual(floorViews(-5,-12,26,column),[
        {id:rock,at:[-5,-6,26],feet:[-5,2,26],gap:11},
        {id:rock,at:[-5,-12,26],feet:[-5,-9,26],gap:5}
    ]);
    assert.deepEqual(floorViews(2,0,4,[rock,...open.slice(1),null,...open]),[]);
    assert.deepEqual(floorViews(2,0,4,["minecraft:void_air",...open]),[]);
});

test("an empty biome column is a failed observation, not a request below the build limit",async()=>{
    const results=[],checks=[];
    const driver={log:["0.1 [log] {W} WEBCRAFT_CHUNK test:void 0 0 test:edge -1 minecraft:air"],
        screen:"screen",inWorld:"active",
        worldMs:5000,waitEv:async()=>true,ev:async expr=>{
            if (expr.includes("function sampleTerrain")) return {samples:25,pending:0,chunks:around,observed:[["test:edge",[8,80,8]]]};
            if (expr.includes("function ceilingInfo")) return null;
            return "test:void";
        },
        chat:async cmd=>{
            if (cmd.startsWith("/locate ")) driver.log.push("[CHAT] The nearest test:edge is at [8, 80, 8]");
        },
        waitLog:async (re,ms,why,mark)=>driver.log.findIndex((line,i)=>i>=mark && re.test(line)),
        ask:async cmd=>{checks.push(cmd);return true;},shot:async()=>{}};
    await assert.rejects(visitWorld(driver,parseVisits("biome=test:edge,dimension=test:void"),results),
        /Insufficient world evidence/);
    assert.match(results[0].error,/No observed surface/);
    assert.equal(results[1].confirmed,true);
    assert.ok(!checks.some(q=>q.includes(" -1 ")));
});

test("a surface view checks adjacent sections across zero, biome and chunk boundaries",()=>{
    const events={chunks:[
        {dimension:"test:b",x:-1,z:0,height:64,surface:"minecraft:stone"},
        {dimension:"test:a",x:-1,z:-1,height:80,surface:"minecraft:oak_leaves"},
        {dimension:"test:a",x:0,z:-1,height:63,surface:"minecraft:water"},
        {dimension:"test:a",x:0,z:0,height:-65,surface:"minecraft:void_air"}
    ]};
    const view=viewPoints(events,[0,80,-1],"test:a");
    assert.deepEqual(view,[
        {cx:-1,cz:-1,at:[-8,80,-8],id:"minecraft:oak_leaves"},
        {cx:-1,cz:0,pending:true},
        {cx:0,cz:-1,at:[8,63,-8],id:"minecraft:water"},
        {cx:0,cz:0,empty:true}
    ]);
});

test("surface rendering uses the observed column including at negative chunk coordinates",()=>{
    assert.deepEqual(surfaceBlock({x:1,z:25,height:69}),[24,69,408]);
    assert.deepEqual(surfaceBlock({x:-1,z:-2,height:-32}),[-8,-32,-24]);
});

test("views require a clear column above a matched template block",()=>{
    const samples = [{id:"test:rock",at:[8,20,-2]},{id:"test:brick",at:[4,-24,-1]}];
    const air = Array(6).fill("minecraft:air");
    assert.deepEqual(clearView(samples,[[null,...air],air]),{id:"test:brick",at:[4,-24,-1],feet:[4,-19,-1],gap:6});
    assert.equal(clearView(samples,[["minecraft:oak_leaves",...air],air.slice(0,3)]),undefined);
});

test("connector counts must refer to a real piece and be internally consistent",()=>{
    const root = "1.0 [log] {W} WEBCRAFT_";
    const where = " test:world -1 2 test:fort ";
    const base = [root+"START"+where+"1 -16 12 32 0 23 47",root+"PIECE"+where+"test:keep NONE -16 12 32"];
    const generate = tail=>generatedWorld([...base,root+"LINKS"+where+tail]);
    assert.deepEqual(generate("test:keep 5 4 2").structures[0].connectors,
        {template:"test:keep",total:5,resolved:4,populated:2});
    for (const s of ["test:other 1 1 1","test:keep 1 2 2","test:keep 3 1 2","test:keep 1 1 -1","test:keep 1 1"])
        assert.equal(generate(s).invalid.length,1);
});

test("a dimension change waits for the client, a loaded chunk and the server",async () => {
    const checks = [], results = [];
    const driver = {log:[],chat:async()=>{},waitEv:async expr=>checks.push(expr),inWorld:"active",
        worldMs:5000,ev:async()=>"test:void",ask:async cmd=>{checks.push(cmd);return true;},
        shot:async name=>checks.push(name)};
    await visitWorld(driver,parseVisits("dimension=test:void"),results);
    assert.match(checks[0],/dimension==="test:void"/);
    assert.deepEqual(checks.slice(2),["loaded 8 120 8","active",
        "entity @s[x=8.5,y=120,z=8.5,distance=..0.25]","dimension test:void","dimension-1"]);
    assert.equal(results[0].confirmed,true);
    driver.ask = async condition=>!condition.startsWith("dimension ");
    await assert.rejects(visitWorld(driver,parseVisits("dimension=test:void"),[]),/Wrong server/);
    driver.ask=async condition=>!condition.startsWith("entity ");
    await assert.rejects(visitWorld(driver,parseVisits("dimension=test:void"),[]),/Wrong server position/);
});

test("a transition may resume one pause and needs a fresh load check",async()=>{
    const events=[],results=[];
    let paused=true;
    const driver={log:[],worldMs:5000,screen:"screen",inWorld:"active",
        waitEv:async expr=>events.push(expr),chat:async cmd=>events.push(cmd),
        ev:async expr=>expr==="screen" ? (paused?"PauseScreen":"") : "test:dim",
        key:async (name,code,n)=>{events.push([name,code,n]);paused=false;},
        ask:async cmd=>{events.push(cmd);return true;},shot:async label=>events.push(label)};
    await visitWorld(driver,parseVisits("dimension=test:dim"),results);
    assert.equal(results[0].resumed,true);
    assert.equal(events.filter(e=>typeof e==="string" && e.includes("tp @s")).length,1);
    assert.deepEqual(events.slice(4,9),["loaded 8 120 8",["Escape","Escape",27],"active","loaded 8 120 8","active"]);
    paused=true;
    driver.key=async()=>{};
    await assert.rejects(visitWorld(driver,parseVisits("dimension=test:dim"),[]),/Repeated pause/);
});

test("a negative search still fails the group after collecting later visits",async()=>{
    const results = [];
    const driver = {log:[],worldMs:5000,waitEv:async()=>true,ev:async()=>"test:void",
        chat:async cmd=>{
            if (cmd.startsWith("/locate ")) driver.log.push("[CHAT] Could not find a structure of type test:no nearby");
        },
        waitLog:async (re,ms,why,mark)=>driver.log.findIndex((line,i)=>i>=mark && re.test(line)),
        ask:async()=>true,shot:async()=>{}};
    await assert.rejects(visitWorld(driver,parseVisits("structure=test:no,dimension=test:void"),results),
        /Insufficient world evidence for test:no/);
    assert.equal(results[0].error,"No nearby test:no");
    assert.equal(results[0].loaded,undefined);
    assert.equal(results[1].confirmed,true);
    driver.chat=async()=>driver.log.push("[CHAT] Invalid structure id");
    await assert.rejects(visitWorld(driver,parseVisits("structure=test:no"),[]),/Locate did not find/);
});

test("surface samples come from the located biome in nearby chunks of the visited dimension", () => {
    const chunk = {dimension:"test:world",biome:"test:forest",surface:"test:leaf",x:-1,z:1,height:65};
    const events = {chunks:[chunk,{...chunk,x:3},{...chunk,biome:"test:desert"},
        {...chunk,dimension:"other:world"},{...chunk,surface:"minecraft:air"}]};
    assert.deepEqual(surfacePoints(events,{id:"test:forest",x:-3,z:0},"test:world"),
        [{at:[-8,65,24],id:"test:leaf"}]);
});
test("visits require a valid query, matching chunk or bounds, and matching dimension", () => {
    assert.deepEqual(parseVisits("structure=#test:towns,biome=test:trees"),
        [{kind:"structure",query:"#test:towns"},{kind:"biome",query:"test:trees"}]);
    assert.throws(() => parseVisits("structure=test:town run say hi"));
    const start = {dimension:"test:world",x:-8,z:3,bounds:[-142,64,32,-103,84,80],structure:"test:town"};
    const events = {structures:[start]};
    const loc = {x:-135,z:33,id:"test:town"};
    assert.equal(nearbyStart(events,loc,"test:world"),start);
    assert.equal(nearbyStart(events,loc,"minecraft:the_nether"),undefined);
    assert.equal(nearbyStart(events,{...loc,x:-300},"test:world"),undefined);
    assert.equal(nearbyStart(events,{...loc,id:"test:other"},"test:world"),undefined);
});

test("travel requires the integrated server to confirm the destination is loaded", async () => {
    const commands = [];
    let tries = 0;
    const driver = {chat:cmd=>commands.push(cmd),waitEv:async()=>true,worldMs:5000,sleep:async()=>{},
        ask:async cmd=>{commands.push(cmd);return ++tries === 3;}};
    assert.deepEqual(await travelLoaded(driver,-2,180,-3,88),[-2,180,-3]);
    assert.equal(commands[0],"/tp @s -1.5 180 -2.5 0 88");
    assert.deepEqual(commands.slice(1),Array(3).fill("loaded -2 180 -3"));
});

test("anchored structure searches still issue a fresh locate and reject a moved start",async()=>{
    const targets=parseVisits("structure=test:hut@-144:768");
    assert.deepEqual(targets,[{kind:"structure",query:"test:hut",origin:[-144,768]}]);
    for (const value of ["biome=test:hut@1:2","dimension=test:hut@1:2","structure=#test:hut@1:2",
        "structure=test:hut@1:2 run say hi","structure=test:hut@1:2.0","structure=test:hut@-30000000:8"])
        assert.throws(()=>parseVisits(value));
    const sent=[],visits=[];
    const driver={chat:async v=>sent.push(v),worldMs:5000,waitLog:async()=>0,
        log:["1 [log] [INFO] minecraft - [System] [CHAT] The nearest test:hut is at [-128, ~, 768] (16 blocks away)"]};
    await assert.rejects(visitWorld(driver,targets,visits),/different structure position/);
    assert.deepEqual(sent,["/gamemode spectator","/execute positioned -144 100 768 run locate structure test:hut"]);
    assert.equal(visits[0].location.x,-128);
});
