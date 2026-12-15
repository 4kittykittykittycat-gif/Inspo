import test from "node:test";
import assert from "node:assert/strict";
import {profileCost} from "./profile_cost.mjs";
import {sampledMethods} from "./runtime_proof.mjs";

const frame = (id,functionName,children=[],url="")=>({id,children,callFrame:{functionName,url,lineNumber:0}});
const names = {jvm__1:"app/Tag.read",jvm__2:"app/Tag.read"};
const nodes = [frame(1,"(root)",[2,5,6,7]),frame(2,"jvm__1",[3]),
    frame(3,"jvm__2",[4]),frame(4,"load",[],"https://example.com/private/a.js?key=secret#page"),
    frame(5,"parse",[],"http://localhost/some.wasm-123"),frame(6,"jvm__3"),frame(7,"(idle)")];
const trace = {nodes,startTime:100,endTime:1000,samples:[2,4,3,5,6,7,1],timeDeltas:[50,40,300,80,60,30,100]};

test("bracket intervals between samples and count recursive frames only once",()=>{
    const cost=profileCost(trace,names);
    assert.deepEqual(cost.self,[
        {frame:"JS load a.js:1",us:300},
        {frame:"JVM app/Tag.read",us:120},
        {frame:"V8 (idle)",us:100},
        {frame:"Wasm parse",us:60},
        {frame:"Unmapped jvm__3",us:30}]);
    assert.deepEqual(cost.inclusive.slice(0,2),[{frame:"V8 (root)",us:610},{frame:"JVM app/Tag.read",us:420}]);
    assert.equal(cost.coveredUs,610);
    assert.equal(cost.beforeUs,50);
    assert.equal(cost.afterUs,240);
    assert.deepEqual([...sampledMethods(trace,names)],[["app/Tag.read",3]]);
    assert.doesNotMatch(JSON.stringify(cost),/private|secret|example|localhost/);
    assert.deepEqual(profileCost(trace,names,2).self,cost.self.slice(0,2));
});

test("exclude gaps and avoid double billing reordered samples",()=>{
    const p={...trace,endTime:500_100,timeDeltas:[200_000,500,-30,90,100_001,100_000,0]};
    const c=profileCost(p,names);
    assert.equal(c.beforeUs,200_000);
    assert.equal(c.gaps,1);
    assert.equal(c.gapUs,100_001);
    assert.equal(c.coveredUs,100_560);
    assert.equal(c.reversals,1);
    assert.equal(c.beforeUs+c.coveredUs+c.afterUs+c.gapUs,c.durationUs);
    assert.deepEqual(c.self,[{frame:"Unmapped jvm__3",us:100_000},{frame:"JVM app/Tag.read",us:560}]);
    assert.deepEqual([...sampledMethods(p,names)],[["app/Tag.read",3]]);
});

test("do not extrapolate from an empty or one-sample trace",()=>{
    for (const [samples,timeDeltas] of [[[],[]],[[3],[10]]]) {
        const c=profileCost({...trace,samples,timeDeltas},names);
        assert.equal(c.coveredUs,0);
        assert.equal(c.beforeUs+c.afterUs,c.durationUs);
        assert.deepEqual(c.self,[]);
    }
});

test("reject broken timestamps, sample references and node graphs",()=>{
    for (const diff of [{timeDeltas:null},{timeDeltas:[]},{timeDeltas:[1,2,3,4,5,6,NaN]},
            {timeDeltas:[-2,3,4,5,6,7,8]},{startTime:900},{endTime:1},{endTime:1.5},
            {samples:[8,...trace.samples.slice(1)]},{nodes:[...nodes,nodes[1]]},
            {nodes:[...nodes,frame(8,"f",[1]),frame(9,"g",[1])]},
            {nodes:[...nodes,frame(8,"f",[8])]},{nodes:[...nodes,frame(8,null)]}])
        assert.throws(()=>profileCost({...trace,...diff},names));
    assert.throws(()=>profileCost(trace,names,0));
});
