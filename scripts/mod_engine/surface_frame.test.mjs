import test from "node:test";
import assert from "node:assert/strict";
import {flatRegions,captureSurface,skyRegions,measuredSurface} from "./surface_frame.mjs";
import {detailSources,pieceView,confirmDetail,edgeRotation,inspectEdge,cameraReadings,caveOverview,detailCandidates,detailRing,nearbyColumns,rankDetails,renderNeighborhood,
    selectDetails,prepareDaylight,raisedSightlines,roofOverview,surfaceCameras,hillsideCameras,cameraMargin,surveyCameras,waitForColumns} from "./visits.mjs";

const w=256,h=128;

test("only a blocked uphill sightline with an exposed center roof gets an elevated alternative",()=>{
    const focus=[-916,112,275],feet=[-919,118,270];
    const view={feet,checks:[feet,[-916,113,275]],ids:["minecraft:air","minecraft:oak_planks"],pitch:49,yaw:-31,clear:false};
    const roof={feet:[-916,128,275],checks:[[-916,123,275],[-916,124,275]],ids:["minecraft:oak_stairs","minecraft:air"],clear:false};
    const input=structuredClone([view,roof]),raised=raisedSightlines(focus,input,1);
    assert.deepEqual(raised,[{feet:[-919,129,270],checks:[[-919,129,270],[-916,124,275]],pitch:49,yaw:-31,roof:123}]);
    assert.deepEqual(input,[view,roof]);
    assert.equal(cameraReadings(raised,["minecraft:air","minecraft:oak_slab"])[0].clear,false);
    assert.deepEqual(raisedSightlines(focus,[{...view,clear:true},roof],1),[]);
    assert.deepEqual(raisedSightlines(focus,[view,roof],0),[]);
    for (const ids of [["minecraft:air","minecraft:air"],["minecraft:oak_slab",null],["minecraft:oak_slab","minecraft:oak_fence"]])
        assert.deepEqual(raisedSightlines(focus,[view,{...roof,ids}],1),[]);
});

test("optional daylight setup precedes surface photos and needs both client and server",async()=>{
    const log=["[CHAT] Set minecraft:overworld to 6000 tick(s)"],sent=[];
    const driver={ev:async()=>30300,log,chat:async c=>sent.push(c),
        waitLog:async (re,ms,what,i)=>{assert.equal(i,1);log.push(log[0]);assert.ok(re.test(log[i]));return i;},
        waitEv:async()=>6042};
    assert.deepEqual(await prepareDaylight(driver),{before:30300});
    assert.deepEqual(sent,[]);
    driver.ev=async()=>39200;
    assert.deepEqual(await prepareDaylight(driver),{before:39200,reply:log[0],after:6042});
    assert.deepEqual(sent,["/time set 6000"]);
    await assert.rejects(prepareDaylight({...driver,waitLog:async()=>0}),/not confirmed/);
    await assert.rejects(prepareDaylight({...driver,waitLog:async()=>1,waitEv:async()=>14600}),/not confirmed/);
    await assert.rejects(prepareDaylight({...driver,ev:async()=>NaN}),/Missing survey clock/);
});

test("a near roof extends the overhead survey without replacing its clearance checks",()=>{
    const p=[-1889,63,1997],neighbors=[63,63,62,63].map(y=>({at:[0,y,0]}));
    const floor={at:p,id:"minecraft:oak_planks"};
    const roof={at:[-1890,69,1998],id:"minecraft:green_concrete"};
    const sample={sufficient:true,serverCheck:true,confirmed:[floor],samples:[floor,roof],
        observed:[floor.id,roof.id]};
    const views=roofOverview(p,63,neighbors,[sample]);
    assert.equal(views.length,1);
    assert.deepEqual(views[0].feet,[-1889,85,1997]);
    assert.equal(views[0].pitch,90);
    assert.equal(views[0].roof,69);
    const survey=[...views,...surfaceCameras(p,63,neighbors)].map(cameraMargin);
    const ids=survey.flatMap(v=>v.checks.map(()=>"minecraft:air"));
    ids[0]="minecraft:stone";
    assert.equal(cameraReadings(survey,ids).find(v=>v.clear).pitch,76);
    for (const data of [[{...sample,sufficient:false}],[{...sample,serverCheck:false}],
        [{...sample,observed:[floor.id,"minecraft:air"]}],
        [{...sample,samples:[floor,{...roof,at:[-1879,69,1998]}]}],[],undefined])
        assert.deepEqual(roofOverview(p,63,neighbors,data),[]);
    for (const bad of [neighbors.slice(1),[{},...neighbors.slice(1)],[{at:[0,54,0]},...neighbors.slice(1)]])
        assert.deepEqual(roofOverview(p,63,bad,[sample]),[]);
});

test("both edges of a cliff survey face uphill for every compass direction",()=>{
    for (let degrees=0;degrees<360;degrees+=3) {
        const angle=degrees*Math.PI/180,columns=[];
        for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++)
            columns.push({cx:dx,cz:dz,at:[8+16*dx,
                Math.round(90+16*(Math.cos(angle)*dx+Math.sin(angle)*dz)),8+16*dz]});
        const options=hillsideCameras([8,90,8],90,columns);
        assert.equal(options.length,2);
        for (const {pitch,yaw,checks} of options) {
            assert.ok(pitch>35 && pitch+35<90);
            assert.ok(Math.sin(angle-yaw*Math.PI/180)>.98);
            assert.deepEqual(checks.at(-1),[8,91,8]);
        }
    }
});

test("the close biome survey keeps the confirmed crest centered and both edges uphill",()=>{
    for (let deg=0;deg<360;++deg) {
        const a=deg*Math.PI/180,columns=[];
        for (let dx=-1;dx<=1;dx++) for (let dz=-1;dz<=1;dz++)
            columns.push({cx:dx,cz:dz,at:[8+16*dx,
                Math.round(90+16*(Math.cos(a)*dx+Math.sin(a)*dz)),8+16*dz]});
        const focus=[8,90,8],original=hillsideCameras(focus,90,columns);
        const [view,...rest]=hillsideCameras(focus,90,columns,true);
        assert.deepEqual(rest.slice(-2),original);
        for (const v of rest.slice(0,-2)) {
            assert.ok(v.pitch>original[0].pitch && v.pitch+35<90);
            assert.ok(Math.sin(a-v.yaw*Math.PI/180)>.98);
            assert.deepEqual(v.checks.at(-1),[8,91,8]);
        }
        const {pitch,yaw,checks,feet:[x,y,z]}=view;
        assert.ok(pitch>35 && pitch+35<90 && Math.sin(a-yaw*Math.PI/180)>.98);
        const d=(y+.62-90)/Math.tan(pitch*Math.PI/180);
        assert.ok(d<5 && y<original[0].feet[1]);
        assert.ok(Math.abs(x-Math.sin(yaw*Math.PI/180)*d-8)<1e-8);
        assert.ok(Math.abs(z+Math.cos(yaw*Math.PI/180)*d-8)<1e-8);
        assert.deepEqual(checks.at(-1),[8,91,8]);
    }
});

test("a snowbank at the close margin still allows a steep centered view",()=>{
    const heights=[114,123,110,129,127,119,134,138,119];
    const columns=heights.map((height,i)=>({cx:142+Math.floor(i/3),cz:-80+i%3,at:[0,height,0]}));
    const options=hillsideCameras([2296,127,-1256],127,columns,true).map(cameraMargin);
    const readings=cameraReadings(options,options.flatMap(v=>v.checks.map(([x,y,z])=>
        x>=2296 && x<=2298 && y===128 && z===-1258 ? "minecraft:snow" : "minecraft:air")));
    assert.equal(readings[0].clear,false);
    const view=readings.find(v=>v.clear);
    assert.deepEqual(view.feet,[2292,133,-1253]);
    assert.ok(view.pitch>52 && view.pitch<55);
    assert.ok(view.checks.some(([x,y,z])=>x===2296 && y===128 && z===-1256));
});

test("a cliff view faces the observed block from downhill and requires an open sightline",()=>{
    const target=[2280,123,-1256],p=[95,102,95,114,123,110,129,127,119];
    const columns=p.map((y,i)=>({cx:141+Math.floor(i/3),cz:-80+i%3,at:[0,y,0]}));
    const options=hillsideCameras(target,123,columns);
    assert.equal(options.length,2);
    for(const {feet,pitch,yaw,checks} of options) {
        assert.ok(feet[0]<target[0] && feet[2]>target[2]);
        const a=yaw*Math.PI/180,d=(feet[1]+.62-target[1])/Math.tan(pitch*Math.PI/180);
        assert.ok(Math.abs(feet[0]-Math.sin(a)*d-target[0])<1e-8);
        assert.ok(Math.abs(feet[2]+Math.cos(a)*d-target[2])<1e-8);
        assert.ok(checks.every(p=>p[1]>target[1]));
        assert.deepEqual(checks.at(-1),[2280,124,-1256]);
    }
    const air=options.flatMap(o=>o.checks.map(()=>"minecraft:air"));
    assert.deepEqual(cameraReadings(options,air).map(o=>o.clear),[true,true]);
    const blocked=air.with(options[0].checks.length-1,"minecraft:stone").with(-1,null);
    assert.deepEqual(cameraReadings(options,blocked).map(o=>o.clear),[false,false]);
    assert.deepEqual(hillsideCameras(target,123,columns.slice(1)),[]);
    assert.deepEqual(hillsideCameras(target,124,columns),[]);
    assert.deepEqual(hillsideCameras(target,123,columns.map(c=>({...c,at:[0,122,0]}))),[]);
});

test("avoid an obstructed or unloaded camera without replacing a single block",()=>{
    const cameras=surfaceCameras([40,63,24],65);
    assert.deepEqual(cameras[0].feet,[40,81,15]);
    assert.equal(cameras[0].pitch,60);
    assert.deepEqual(cameras[0].checks[3],[40,80,16]);
    assert.ok(cameras[2].checks.every(c=>c[0]===40 && c[2]===24));
    const air=Array(36).fill("minecraft:air");
    assert.equal(cameraReadings(cameras,air).find(c=>c.clear).pitch,60);
    const hidden=air.with(3,"minecraft:stone").with(10,null);
    const views=cameraReadings(cameras,hidden);
    assert.equal(views[0].clear,false);
    assert.equal(views[1].clear,false);
    assert.deepEqual(views.find(c=>c.clear).feet,[40,89,24]);
    assert.equal(cameraReadings(cameras,Array(36).fill(null)).find(c=>c.clear),undefined);
    assert.throws(()=>cameraReadings(cameras,hidden.slice(1)),/Incomplete/);
});
test("reject a block beside the eye before capture and share samples between views",async()=>{
    const options=surfaceCameras([40,63,24],65);
    const views=[options[0],options[0],options[1]].map(cameraMargin);
    const trunk=[39,82,15],blocked=trunk.join();
    assert.ok(!options[0].checks.some(at=>at.join()===blocked));
    const sample=async block=>{
        let calls=0;
        const result=await surveyCameras({ev:async expr=>{
            calls++;
            const cells=JSON.parse(expr.slice(expr.lastIndexOf(")([")+2,-1));
            const ids=cells.map(c=>c.at.join());
            assert.equal(new Set(ids).size,ids.length);
            assert.ok(ids.length<views.flatMap(v=>v.checks).length);
            return ids.map(k=>k===blocked ? block : "minecraft:air");
        }},views);
        assert.equal(calls,1);
        assert.deepEqual(result[0],result[1]);
        return result.map(r=>r.clear);
    };
    assert.deepEqual(await sample("minecraft:air"),[true,true,true]);
    assert.deepEqual(await sample("minecraft:red_terracotta"),[false,false,true]);
    assert.deepEqual(await sample(null),[false,false,true]);
    await assert.rejects(surveyCameras({ev:async()=>[]},views),/Incomplete/);
});

function terrain(rectangles) {
    const frame=new Uint8Array(w*h*4);
    for (let i=0;i<frame.length;i+=4) {
        const x=(i/4)%w,y=(i/4-x)/w;
        const flat=rectangles.some(([a,b,c,d])=>x>=a && y>=b && x<c && y<d);
        frame[i]=flat ? 182+(x%2) : (x*13+y*11)%255;
        frame[i+1]=flat ? 203 : (x*17+y*3)%255;
        frame[i+2]=flat ? 237 : 45;
        frame[i+3]=255;
    }
    return frame;
}

test("separate missing regions do not wrap around the edge of a downward view",()=>{
    const regions=flatRegions(terrain([[0,8,32,40],[224,0,256,40]]),w,h);
    assert.equal(regions.largest,20);
    assert.equal(regions.total,36);
    assert.deepEqual(regions.bounds,[224,0,256,40]);
    assert.equal(flatRegions(terrain([]),w,h).largest,0);
    assert.throws(()=>flatRegions(terrain([]).slice(0,-4),w,h));
    assert.throws(()=>flatRegions([],0,0));
});

test("a flat image stays unresolved while retaining the initial and retry evidence",async()=>{
    let ms=0;
    const seen=[];
    const record={};
    const driver={worldMs:8500,shot:async name=>{seen.push(name);return "AA==";},
        ev:async expression=>{
            assert.match(expression,/createImageBitmap/);
            assert.match(expression,/AA==/);
            return {tiles:1000,sky:{largest:0},largest:10};
        },sleep:async n=>ms+=n};
    assert.equal(await captureSurface(driver,"visit-1",record,()=>ms),false);
    assert.deepEqual(seen,["visit-1","visit-1-retry-1","visit-1-retry-2"]);
    assert.deepEqual(record.frames.map(f=>f.elapsed),[0,2000,6000]);
    assert.equal(record.complete,false);
    await assert.rejects(captureSurface({...driver,shot:async()=>""},"visit-1",{}),/Missing/);
    await assert.rejects(captureSurface({...driver,ev:async()=>({})},"visit-1",{}),/Invalid/);
});

test("an edge survey turns toward a gap once, then requires the original pose on both sides",async()=>{
    const pose={feet:[-10,124,42],pitch:90,yaw:-80};
    const stats={width:1024,height:768,sky:{largest:150,bounds:[900,0,1024,140]}};
    const turn=edgeRotation(pose,stats);
    assert.ok(turn.yaw>pose.yaw && turn.yaw<pose.yaw+90 && turn.pitch<pose.pitch);
    assert.equal(edgeRotation(pose,{...stats,sky:{largest:255,bounds:[490,350,551,410]}}),undefined);
    assert.equal(edgeRotation(pose,{...stats,sky:{largest:255,bounds:[-1,8,18,19]}}),undefined);
    let elapsed=0;
    const commands=[],tests=[];
    const driver={chat:async c=>commands.push(c),sleep:async t=>elapsed+=t,
        ask:async c=>{tests.push(c);return true;},waitEv:async()=>true};
    const moved=await inspectEdge(driver,pose,stats,30000,()=>elapsed);
    assert.deepEqual(moved,{feet:pose.feet,turn,home:{yaw:-80,pitch:90}});
    assert.deepEqual(commands,["/tp @s ~ ~ ~ "+turn.yaw+" "+turn.pitch,"/tp @s ~ ~ ~ -80 90"]);
    assert.equal(tests.length,2);
    assert.equal(tests[0],tests[1]);
    assert.equal(await inspectEdge(driver,pose,stats,9000,()=>elapsed),undefined);
    assert.equal(commands.length,2);
    await assert.rejects(inspectEdge({...driver,ask:async()=>false},pose,stats,30000,()=>elapsed),/Server camera/);
});

test("a turn does not extend the deadline or substitute for either clear frame",async()=>{
    for (const cost of [3000,30001]) {
        const record={},sizes=[200,219,211,0,0];
        let elapsed=0,turns=0;
        const driver={worldMs:30000,shot:async()=>"JPEG",sleep:async ms=>elapsed+=ms,
            ev:async()=>({tiles:1000,largest:0,sky:{largest:sizes.shift()}})};
        const survey=async (frame,until)=>{
            ++turns;
            assert.equal(frame.sky.largest,219);
            assert.equal(until,30000);
            elapsed+=cost;
            return {feet:[0,100,0]};
        };
        const ok=await captureSurface(driver,"visit-2",record,()=>elapsed,survey);
        assert.equal(turns,1);
        assert.equal(record.turn.after,"visit-2-retry-1");
        assert.equal(ok,cost===3000);
        if (ok) {
            assert.deepEqual(record.frames.map(f=>f.clear),[false,false,false,true,true]);
            assert.deepEqual(record.frames.map(f=>f.elapsed),[0,2000,6000,14000,15200]);
        } else assert.equal(record.frames.length,2);
    }
});

test("canvas measurements stay bound to the saved JPEG and a fallback is measured separately",async()=>{
    const stats={tiles:100,largest:1,sky:{largest:0}};
    const calls=[];
    const driver={
        ev:async source=>{
            calls.push(source.length);
            if (source.includes("canvasFrame")) {
                assert.ok(source.includes("data:")||source.includes("{data,stats:"));
                assert.ok(source.includes("createImageBitmap"));
                assert.doesNotThrow(()=>new Function("return "+source));
                return {data:"AAAA",stats};
            }
            assert.match(source,/"BBBB"/);
            return {...stats,largest:14};
        },
        canvasShot:async (name,read)=>({data:await read(),canvas:true})
    };
    assert.deepEqual(await measuredSurface(driver,"visit"),stats);
    assert.equal(calls.length,1);
    const change=async (name,read)=>{await read();return {data:"BBBB",canvas:true};};
    await assert.rejects(measuredSurface({...driver,canvasShot:change},"visit"),/Mismatched/);
    const fallback=async (name,read)=>{await read();return {data:"BBBB"};};
    assert.equal((await measuredSurface({...driver,canvasShot:fallback},"detail")).largest,14);
    assert.equal(calls.length,4);
});

test("slow captures consume retry delay without counting a late confirmation",async()=>{
    for (const limit of [18000,17999]) {
        let ms=0;
        const queue=[10,10,0,0],record={};
        const driver={worldMs:limit,shot:async()=>{ms+=3600;return "JPEG";},sleep:async n=>ms+=n,
            ev:async()=>({tiles:1000,sky:{largest:0},largest:queue.shift()})};
        assert.equal(await captureSurface(driver,"visit",record,()=>ms),limit===18000);
        assert.deepEqual(record.frames.map(f=>f.elapsed),[3600,8400,13200,18000]);
    }
});

test("after a gap require two clear views and reject clear samples beyond the deadline",async()=>{
    let ms=0;
    const queue=[10,0,12,0,0];
    const driver={worldMs:30000,shot:async()=>"AA==",sleep:async n=>ms+=n,
        ev:async()=>({tiles:1000,sky:{largest:0},largest:queue.shift()})};
    const record={};
    assert.equal(await captureSurface(driver,"detail-2",record,()=>ms),true);
    assert.deepEqual(record.frames.map(f=>f.clear),[false,true,false,true,true]);
    assert.equal(await captureSurface({...driver,ev:async()=>{ms+=30001;return {tiles:100,sky:{largest:0},largest:0};}},
        "detail-2",{},()=>ms),false);
});

test("surveyed slopes and flat terrain use a fixed downward view before capture",()=>{
    const slope=[111,117,102,104].map(y=>({at:[0,y,0]}));
    const views=surfaceCameras([-497,111,-486],111,slope);
    assert.deepEqual(views[0].feet,[-497,123,-486]);
    assert.equal(views[0].pitch,90);
    assert.deepEqual(views[1].feet,[-497,127,-490]);
    assert.equal(views[1].pitch,76);
    assert.deepEqual(views.slice(3),surfaceCameras([-497,111,-486],111));
    assert.equal(surfaceCameras([-497,111,-486],111,slope.slice(0,-1))[0].pitch,60);
    assert.equal(surfaceCameras([0,64,0],64,[62,62,62,62].map(y=>({at:[0,y,0]})))[0].pitch,76);
    const blocked=Array(63).fill("minecraft:air").with(2,"minecraft:stone");
    assert.equal(cameraReadings(views,blocked).find(c=>c.clear).pitch,76);
    blocked[12]=null;
    assert.equal(cameraReadings(views,blocked).find(c=>c.clear).pitch,90);
});

test("a wall can change the close-up target only within an independently checked structure piece",async()=>{
    const first={at:[-280,65,343],id:"minecraft:spruce_planks"};
    const roof={at:[-283,76,344],id:"minecraft:brick_stairs"};
    const unrelated={at:[5,150,-8],id:"minecraft:gravel"};
    const samples=[first,roof,unrelated],observed=[first.id,roof.id,"minecraft:stone"];
    const c={samples,observed,sufficient:true,confirmed:[first],serverCheck:{conditions:["block -280 65 343 "+first.id]}};
    const comparisons=[c,{...c,serverCheck:null},{...c,sufficient:false},{...c,confirmed:[]}];
    const sources=detailSources(comparisons);
    assert.deepEqual(sources,[first,{...roof,additional:true}]);
    assert.deepEqual(detailSources([{...c,observed:[first.id,null,null]}]),[first]);
    assert.deepEqual(detailSources([{...c,serverCheck:null}]),[]);
    const many=Array.from({length:40},(_,i)=>({id:"minecraft:glass",at:[9,i,9]}));
    assert.equal(detailSources([{...c,samples:many,observed:many.map(v=>v.id)}]).length,25);
    const air="minecraft:air";
    const column=[first.id,...Array(4).fill(air),...Array(4).fill("minecraft:stone"),roof.id,...Array(8).fill(air)];
    const visit={comparisons};
    const calls=[column,[...Array(24+4*(4+24)).fill("minecraft:glass"),...Array(24+4*(8+24)).fill(air)]];
    const result=await pieceView({ev:async()=>calls.shift()},visit);
    assert.ok(result.additional);
    assert.deepEqual(result.at,roof.at);
    assert.equal(result.air,24);
    assert.equal(c.confirmed.length,1);
    await assert.rejects(pieceView({ev:async()=>column.with(0,air)},visit),/changed on client/);
    const check={ev:async()=>[roof.id],ask:async condition=>condition==="block -283 76 344 "+roof.id,
        waitEv:async expr=>assert.match(expr,/\.layers$/)};
    await assert.rejects(confirmDetail({...check,ask:async()=>false},result),/Server detail/);
    await assert.rejects(confirmDetail({...check,ev:async()=>[air]},result),/Client detail/);
    await assert.rejects(confirmDetail({...check,waitEv:async()=>{throw Error("no mesh");}},result),/no mesh/);
    await confirmDetail(check,result);
    assert.equal(result.serverBlock,"block -283 76 344 "+roof.id);
    assert.ok(result.layers);
});

test("a close-up can step sideways only when the entire second column is clear",()=>{
    const view={at:[-280,65,343],feet:[-280,68,343],id:"minecraft:spruce_planks",gap:4};
    const options=detailCandidates([view]);
    assert.equal(options.length,5);
    assert.deepEqual(options[1].tests.map(p=>p.at),[66,67,68,69].map(y=>[-281,y,343]));
    const readings=options.flatMap(o=>Array(24+(o.tests?.length||0)).fill("minecraft:air"));
    assert.equal(selectDetails(options,readings)[0].offset,undefined);
    for (let index=0;index<24;index+=8) readings[index+5]="minecraft:stone_bricks";
    const [best]=selectDetails(options,readings);
    assert.deepEqual(best.feet,[-281,68,343]);
    assert.deepEqual(best.at,view.at);
    for (const id of [null,"minecraft:glass","minecraft:stone"]) {
        const rejected=selectDetails(options,readings.with(24,id));
        assert.equal(rejected.length,4);
        assert.ok(!rejected.some(o=>o.feet[0]===-281));
    }
    assert.throws(()=>selectDetails(options,readings.slice(1)),/Incomplete/);
});

test("client cache and renderer distinguish unloaded, unknown and empty terrain",()=>{
    const dimension="test:overworld";
    const chunk=(x,surface="test:clay")=>({dimension,x,z:-1,height:90,surface});
    const points=nearbyColumns([chunk(-3),chunk(-2),chunk(-1),chunk(0,"minecraft:air"),
        {...chunk(1),dimension:"test:void"}],[-1,90,-1],dimension);
    assert.equal(points.length,25);
    const calls=[];
    const r={invokeStatic:()=>({}),getField:()=>({}),invokeVirtual:(_,k,desc,args)=>{
        if (k==="getChunkSource") return {};
        assert.equal(k,"hasChunk");
        return args[0]!==-3;
    }};
    const output=renderNeighborhood(points,(x,y,z,runtime)=>{
        assert.equal(runtime,r);
        calls.push([x,y,z]);
        return {layers:x===-8};
    },r).filter(c=>c.cz===-1);
    assert.deepEqual(calls,[[-24,90,-8],[-8,90,-8]]);
    assert.deepEqual(output.map(c=>c.layers),[null,false,true,null,null]);
    assert.equal(output[0].loaded,false);
    assert.equal(output[3].empty,true);
    assert.equal(output[4].pending,true);
});

test("a verified block with open sides wins over one inside the taller narrow shaft",()=>{
    const shaft={id:"test:floor",at:[-1,64,8],feet:[-1,71,8],gap:8};
    const room={id:"test:table",at:[-4,65,8],feet:[-4,69,8],gap:5};
    const edges=detailRing(shaft).map(s=>s.at);
    assert.deepEqual(edges[0],[-2,72,7]);
    assert.equal(new Set(edges.map(point=>point.join(","))).size,24);
    assert.ok(edges.every(([x,,z])=>x!==-1 || z!==8));
    const open=Array(24).fill("minecraft:air");
    const blocked=open.with(0,"minecraft:green_concrete").with(1,null);
    const [best,next]=rankDetails([shaft,room],[...blocked,...open]);
    assert.equal(best.id,room.id);
    assert.equal(next.air,22);
    assert.equal(rankDetails([room,shaft],[...open,...open])[0].id,shaft.id);
    assert.throws(()=>rankDetails([room],open.slice(1)),/Incomplete/);
});

test("a thin seam between textured columns can fit between every tile sample",async()=>{
    const f=terrain([[91,20,94,84]]);
    assert.equal(flatRegions(f,w,h).largest,0);
    assert.deepEqual(skyRegions(f,w,h),{largest:192,bounds:[91,20,94,84]});
    const split=terrain([[0,32,2,80],[w-2,32,w,80]]);
    assert.equal(skyRegions(split,w,h).largest,96);
    assert.equal(skyRegions(terrain([]),w,h).largest,0);
    const record={},queue=[192,128,0,127];
    let ms=0;
    const driver={worldMs:20000,shot:async()=>"AA==",sleep:async n=>ms+=n,
        ev:async()=>({tiles:1000,largest:0,sky:{largest:queue.shift()}})};
    assert.equal(await captureSurface(driver,"visit-1",record,()=>ms),true);
    assert.deepEqual(record.frames.map(f=>f.clear),[false,false,true,true]);
    await assert.rejects(captureSurface({...driver,ev:async()=>({tiles:1000,largest:0})},"other",{}),/Invalid/);
});

test("wait for neighboring chunks without requesting any or capturing partial frames",async()=>{
    const points=nearbyColumns([],[-1,81,16],"");
    let ms=0;
    const observations=[];
    const driver={worldMs:10000,sleep:async n=>{ms+=n;},ev:async expr=>{
        const cache={},client={},level={};
        const r={invokeStatic:()=>client,getField:()=>level,invokeVirtual:(o,m,d,args)=>{
            if(o===level && m==="getChunkSource") return cache;
            assert.equal(o,cache);
            assert.equal(m,"hasChunk");
            return args[0]!==-3 || ms>=1500;
        }};
        return eval(expr.replace(",null)",",null,r)"));
    }};
    await waitForColumns(driver,[-1,81,16],observations,()=>ms);
    assert.deepEqual(observations.map(o=>[o.elapsed,o.missing.length]),[[0,5],[500,5],[1500,0]]);
    assert.deepEqual(observations[0].missing[0],[-3,-1]);
    ms=0;
    const brief=[];
    await waitForColumns({...driver,worldMs:400},[-1,81,16],brief,()=>ms);
    assert.equal(brief.length,1);
    assert.equal(brief[0].missing.length,5);
    await assert.rejects(waitForColumns({...driver,ev:async()=>points},[-1,81,16],[]),/Incomplete/);
});


test("underground overview needs a visible matched block in a server-checked piece",async()=>{
    const stone="minecraft:stone",air="minecraft:cave_air";
    const samples=[-18,-12,-9].map(x=>({at:[x,-52,47],id:stone}));
    const piece={samples,observed:[stone,air,stone],confirmed:[samples[0]],sufficient:true,serverCheck:{count:6}};
    const columns=[...Array(4).fill(air),...Array(14).fill(stone),...Array(18).fill(air)];
    const survey=(blocks=columns,accepted=true)=>{
        const results=[blocks,Array(48).fill(air)];
        return {ev:()=>results.shift(),ask:cmd=>{
            assert.equal(cmd,"block -9 -52 47 minecraft:stone");
            return accepted;
        }};
    };
    const v=await caveOverview(survey(),[piece]);
    assert.deepEqual(v.at,[-9,-52,47]);
    assert.deepEqual(v.feet,[-9,-35,47]);
    assert.equal(v.air,24);
    assert.equal(v.confirmed,true);
    for (const bad of [{sufficient:false},{serverCheck:null},{confirmed:[]},{observed:[air,air,air]}])
        assert.equal(await caveOverview({},[{...piece,...bad}]),undefined);
    assert.equal(await caveOverview(survey(Array(36).fill(stone)),[piece]),undefined);
    await assert.rejects(caveOverview(survey([]),[piece]),/Incomplete/);
    await assert.rejects(caveOverview(survey(columns,false),[piece]),/changed on server/);
});
