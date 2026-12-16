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

test("one traversal keeps proof independent of gaps, sparse IDs and display labels",()=>{
    const counts=new Map([["app/Tag.read",3]]);
    const samples=[2,3,4,4,4];
    const record={...trace,endTime:1000100,samples,timeDeltas:[0,200001,1,-1,300000]};
    const cost=profileCost(record,names,12,counts);
    assert.equal(cost.coveredUs,1);
    assert.deepEqual([...counts],[["app/Tag.read",8]]);
    const remap=id=>id===1?0:id*1_000_000_000;
    const sparse={...record,nodes:record.nodes.map(n=>({...n,id:remap(n.id),children:n.children.map(remap)})),
        samples:samples.map(remap)};
    const hits=new Map();
    assert.deepEqual(profileCost(sparse,names,12,hits),cost);
    assert.deepEqual([...hits],[...sampledMethods(record,names)]);
    assert.deepEqual([...hits],[...sampledMethods(sparse,names)]);
    for (const id of ["2",null,1.5,-1]) {
        assert.throws(()=>profileCost({...record,samples:samples.with(1,id)},names,12,new Map()));
        assert.throws(()=>profileCost({...record,nodes:[...nodes,frame(id,"other")]},names,12,new Map()));
    }
});

test("same function on other lines, in other files and in later profiles stays distinct",()=>{
    const frames=[0,1,2,3].map((id)=>frame(id,"visit",[],id===3?"b.mjs":"a.js?token=ignore"));
    frames[1].callFrame.lineNumber=8;
    const record={nodes:frames,startTime:0,endTime:100,samples:[0,1,2,3,0],timeDeltas:[1,2,4,8,16]};
    assert.deepEqual(profileCost(record,{}).self,[
        {frame:"JS visit b.mjs:1",us:16},{frame:"JS visit a.js:1",us:10},{frame:"JS visit a.js:9",us:4}
    ]);
    const fresh=new Map();
    profileCost(trace,{...names,jvm__1:"other/New.handler"},12,fresh);
    assert.equal(fresh.get("other/New.handler"),3);
    assert.equal(fresh.get("app/Tag.read"),2);
});

test("shuffled profile forests agree with walking every recorded stack independently",()=>{
    let seed=1701;
    const random=n=>((seed=Math.imul(seed,1664525)+1013904223>>>0)>>>4)%n;
    for(let trial=0;trial<35;trial++){
        const count=50+random(150);
        const code=i=>trial%2?i:i*100003;
        const tree=[],parents=[],methods={};
        for(let i=0;i<count;i++){
            const node=frame(code(i),"jvm__"+random(12));
            tree.push(node);
            methods[node.callFrame.functionName]=random(5)?"m/"+random(5):null;
            if (i && random(8)) {
                const parent=parents[i]=random(i);
                tree[parent].children.push(node.id);
            }
        }
        const expected=new Map(),samples=[],timeDeltas=[];
        for (let i=0;i<400;i++) {
            const leaf=random(count);
            samples.push(tree[leaf].id);
            timeDeltas.push(random(4)?random(500):120001);
            const seen=new Set();
            for(let j=leaf;j!==undefined;j=parents[j]) {
                const name=methods[tree[j].callFrame.functionName];
                if(name)seen.add(name);
            }
            for(const name of seen)expected.set(name,(expected.get(name)||0)+1);
        }
        for(let j=tree.length-1;j>0;j--) {
            const k=random(j+1);
            [tree[j],tree[k]]=[tree[k],tree[j]];
        }
        const profile={nodes:tree,samples,timeDeltas,startTime:0,endTime:60_000_000};
        const counts=new Map();
        profileCost(profile,methods,12,counts);
        assert.deepEqual(counts,expected);
        assert.deepEqual(sampledMethods(profile,methods),expected);
    }
});
