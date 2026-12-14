import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {checkPen,entityProbe,lookAt,penPositions,readEntities,validateAnimal} from "./animals.mjs";

test("distinct seven-block pens fill the spawn chunk first and stay near the player",()=>{
    for (const origin of [[9,220,72],[-1,220,-17],[0,220,0],[-24,220,39]]) {
        const positions=penPositions(origin), used=new Set();
        for (let i=0;i<49;i++) {
            const [x,y,z]=positions.next().value;
            assert.equal(y,origin[1]);
            if (i<4) assert.deepEqual([x>>4,z>>4],[origin[0]>>4,origin[2]>>4]);
            assert.ok(Math.max(Math.abs(x-origin[0]),Math.abs(z-origin[2]))<=7*Math.ceil((Math.sqrt(i+1)-1)/2));
            for (let a=x-3;a<=x+3;a++) for (let b=z-2;b<=z+4;b++) {
                assert.ok(!used.has(a+","+b));
                used.add(a+","+b);
            }
        }
    }
});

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

test("pen checks wait for active chunks and retain evidence of a lost animal",async()=>{
    const events=[];
    const driver={
        worldMs:5000,log:[],ev:async()=>"minecraft:overworld",
        chat:async cmd=>events.push(cmd),waitEv:async()=>events.push("arrived"),
        waitLog:async(re,ms,label,start)=>{
            events.push("active");
            return driver.log.push("1.0 [log] {W} WEBCRAFT_TICKING minecraft:overworld -1 0 320 ENTITY_TICKING true false true")-1;
        },
        ask:async condition=>{
            events.push(condition);
            return !condition.startsWith("entity ");
        }
    };
    const result=await checkPen(driver,{player:[-1.5,220,5.5],first:animal,namedSelector:"entity @e[name=Visitor1]"},true);
    assert.deepEqual(events,["/tp @s -1.5 220 5.5 0 15","arrived","loaded -2 220 5","active",
        "block -2 219 6 minecraft:smooth_stone","entity @e[name=Visitor1]","entity "+animal.uuid]);
    assert.equal(result.active.x,-1);
    assert.equal(result.floor,true);
    assert.equal(result.named,false);
    assert.equal(result.uuid,false);
});
