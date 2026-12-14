import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {entityProbe,lookAt,readEntities,validateAnimal} from "./animals.mjs";

test("spawn cases use only resource identifiers",()=>{
    assert.deepEqual(readEntities([{type:"example:cub"}]),[{type:"example:cub",egg:"example:cub_spawn_egg"}]);
    assert.equal(readEntities([{type:"example:cub",egg:"example:nest"}])[0].egg,"example:nest");
    for (const data of [[], null, [null], [{type:"example:a]"}], [{type:"a:b",egg:"a:b 2"}],
        [{type:"a:b",tag:"test"}]]) assert.throws(()=>readEntities(data));
});

test("turn towards an animal using game yaw and pitch",()=>{
    const mob={height:1.24,position:[-3.5,220,0.5]};
    const [yaw,pitch]=lookAt([-2.5,220,.5],mob);
    assert.equal(yaw,90);
    assert.ok(Math.abs(pitch-45)<0.001);
});

const animal={id:"example:cub",uuid:"00000000-0000-4000-b000-000000000000",entity:"sample/Cub",
    renderer:"sample/Fur",alive:true,health:20,invisible:false,name:"Visitor1",ticks:42,walk:1};
test("animal validation rejects substitutions, missing renderers and lost names after reopening",()=>{
    validateAnimal({...animal,ticks:2},animal,"Visitor1");
    for (const change of [{uuid:""}, {uuid:animal.uuid.replace("4","9")}, {id:"example:other"},
        {entity:"other"}, {renderer:null}, {renderer:"other"}, {alive:false}, {health:0},
        {invisible:true}, {name:"Visitor2"}, {walk:NaN}, {ticks:null}]) {
        assert.throws(()=>validateAnimal({...animal,...change},animal,"Visitor1"));
    }
});

test("the client probe distinguishes other mobs, empty pens, crosshair hits and duplicates",()=>{
    let entries=[];
    const mob={getType:animal.id,getStringUUID:animal.uuid,getX:1.5,getY:220,getZ:1.5,
        getCustomName:{getString:animal.name},tickCount:42,getHealth:20,getBbHeight:1.2,
        isInvisible:0,isAlive:1,walkAnimation:{position:1},cls:animal.entity};
    const client={level:{entitiesForRendering:{}},getEntityRenderDispatcher:{getRenderer:{cls:animal.renderer}},
        hitResult:{getEntity:mob}};
    const r={
        invokeStatic:(_,n,d,a)=>n==="getInstance"?client:{toString:a[0]},
        getField:(v,c,n)=>v[n],
        invokeVirtual:(v,n)=>v[n],
        invokeInterface(v,c,n) {
            if (n==="iterator") return [...entries];
            if (n==="hasNext") return !!v.length;
            if (n==="next") return v.shift();
            return v[n];
        },
        isInstanceOf:()=>true,_getClassName:v=>v.cls
    };
    const probe=runInNewContext("("+entityProbe+")",{});
    const read=()=>probe(animal.id,[1.5,221,1.5],r);
    entries=[{...mob,getX:20},{...mob,getType:"example:other"}];
    assert.equal(read(),null);
    entries.push(mob);
    validateAnimal(read(),animal,animal.name);
    assert.equal(read().targeted,true);
    client.hitResult=null;
    assert.equal(read().targeted,false);
    entries.push(mob);
    assert.throws(read,/Ambiguous spawn/);
});
