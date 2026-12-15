import test from "node:test";
import assert from "node:assert/strict";
import {flatRegions,captureSurface} from "./surface_frame.mjs";
import {cameraReadings,surfaceCameras} from "./visits.mjs";

const w=256,h=128;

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
            return {tiles:1000,largest:10};
        },sleep:async n=>ms+=n};
    assert.equal(await captureSurface(driver,"visit-1",record,()=>ms),false);
    assert.deepEqual(seen,["visit-1","visit-1-retry-1","visit-1-retry-2"]);
    assert.deepEqual(record.frames.map(f=>f.elapsed),[0,2000,6000]);
    assert.equal(record.complete,false);
    await assert.rejects(captureSurface({...driver,shot:async()=>""},"visit-1",{}),/Missing/);
    await assert.rejects(captureSurface({...driver,ev:async()=>({})},"visit-1",{}),/Invalid/);
});

test("after a gap require two clear views and reject clear samples beyond the deadline",async()=>{
    let ms=0;
    const queue=[10,0,12,0,0];
    const driver={worldMs:30000,shot:async()=>"AA==",sleep:async n=>ms+=n,
        ev:async()=>({tiles:1000,largest:queue.shift()})};
    const record={};
    assert.equal(await captureSurface(driver,"detail-2",record,()=>ms),true);
    assert.deepEqual(record.frames.map(f=>f.clear),[false,true,false,true,true]);
    assert.equal(await captureSurface({...driver,ev:async()=>{ms+=30001;return {tiles:100,largest:0};}},
        "detail-2",{},()=>ms),false);
});
