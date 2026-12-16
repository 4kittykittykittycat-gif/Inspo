import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {penOrigin,penResistance,checkPen,entityProbe,lookAt,penComplete,penPositions,readEntities,validateAnimal,variantCondition,
    targetMovingAnimal,viewingPosition,walkSample,walkWithAnimal} from "./animals.mjs";

test("a protected pen requires an explicit survival observer and a verified effect transition",async()=>{
    const a={type:"example:hostile",resistance:true},b={type:"example:control"};
    assert.equal(readEntities([a])[0].resistance,true);
    assert.throws(()=>readEntities([a,b]));
    assert.throws(()=>readEntities([{...a,resistance:1}]));
    const state={floor:true,named:true,uuid:true};
    assert.equal(penComplete(state,a),false);
    assert.equal(penComplete({...state,resistance:true},a),true);
    assert.equal(penComplete(state,b),true);
    const sent=[],answers=[false,true,true,true,false,true];
    const driver={chat:async s=>sent.push(s),ask:async()=>answers.shift()};
    assert.ok(await penResistance(driver,true));
    assert.ok(await penResistance(driver,false));
    assert.deepEqual(sent,["/effect give @s minecraft:resistance infinite 4 true",
        "/effect clear @s minecraft:resistance"]);
    for (const bad of [[true],[false,false],[false,true,false],[]]) {
        await assert.rejects(penResistance({...driver,ask:async()=>bad.shift()},true),/resistance/);
    }
});

test("protected pens keep a knocked-back observer inside the monitored chunk",()=>{
    for (let x=-16;x<16;x++) for (let z=-16;z<16;z++) {
        const [a,b]=penOrigin(x,z);
        const positions=penPositions([a,220,b]);
        for (let i=0;i<4;i++) {
            const [px,,pz]=positions.next().value;
            for (const side of [px-3,px+3]) assert.equal(side>>4,x>>4);
            for (const side of [pz-2,pz+4]) assert.equal(side>>4,z>>4);
        }
    }
});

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
    assert.equal(readEntities([{type:"example:cub",walk:true}])[0].walk,true);
    assert.throws(()=>readEntities([{type:"example:cub",walk:1}]));
    for (const data of [[], null, [null], [{type:"example:a]"}], [{type:"a:b",egg:"a:b 2"}],
        [{type:"a:b",tag:"test"}]]) assert.throws(()=>readEntities(data));
});

test("registry variants require two identifiers and cannot inject item or entity data",()=>{
    const type="example:cub", variant={component:"example:cub/variant",id:"example:brown"};
    const [sample]=readEntities([{type,variant,water:true}]);
    assert.deepEqual(sample,{type,egg:"example:cub_spawn_egg",variant,water:true});
    for (const value of [null,{...variant,more:true},{id:variant.id},{...variant,component:"tag]"},
            {...variant,id:'example:cub"}'}])
        assert.throws(()=>readEntities([{type,variant:value}]),/variant/);
    assert.throws(()=>readEntities([{type,water:1}]));
    const first={...animal,variant:variant.id};
    assert.equal(variantCondition({first,variant}),'data entity '+first.uuid+' {variant:"example:brown"}');
    validateAnimal({...first},first);
    for (const change of [null,undefined,"example:tan"])
        assert.throws(()=>validateAnimal({...first,variant:change},first),/changed/);
    const saved={floor:true,named:true,uuid:true,water:true,variant:true};
    assert.ok(penComplete(saved,sample));
    for (const missing of Object.keys(saved)) for (const value of [false,undefined])
        assert.equal(penComplete({...saved,[missing]:value},sample),false);
});

test("turn towards an animal using game yaw and pitch",()=>{
    const mob={height:1.24,position:[-3.5,220,0.5]};
    const [yaw,pitch]=lookAt([-2.5,220,.5],mob);
    assert.equal(yaw,90);
    assert.ok(Math.abs(pitch-45)<0.001);
});

test("a mobile animal stays within survival reach even from the far pen corner",()=>{
    for (const center of [[21.5,221,75.5],[-31.5,221,-1.5]]) {
        for (const dx of [-2.4,-1.99,0,1.7,2.4]) for (const dz of [-2.4,-1.2,0,1.73,2.4]) {
            const target=[center[0]+dx,220,center[2]+dz];
            const [x,y,z]=viewingPosition(center,target);
            assert.ok(Math.abs(x-center[0])<=2 && Math.abs(z-center[2])<=2);
            assert.equal(y,220);
            assert.ok(Math.abs(Math.hypot(x-target[0],z-target[2])-2)<.001);
            assert.ok(Math.hypot(x-target[0],1.62,z-target[2])<3);
        }
    }
});

const animal={id:"example:cub",uuid:"00000000-0000-4000-b000-000000000000",entity:"sample/Cub",
    renderer:"sample/Fur",alive:true,health:20,invisible:false,name:"Visitor1",ticks:42,walk:1};

test("moving animals are targeted eye to eye in one browser trip at the same precision",async()=>{
    const player=[-4.5,220,-3], aimed={...animal,targeted:true};
    let frames=0,requests=0,commands=0;
    const position={x:-4.5,y:220,z:-3};
    const driver={
        ev:expr=>{
            const start=frames;
            const shot=++requests;
            return runInNewContext(expr,{
                performance:{now:()=>frames*10},
                requestAnimationFrame:done=>{++frames;done();},
                EaglerMods:{
                    sendChat:cmd=>{
                        ++commands;
                        assert.equal(cmd,"/execute anchored eyes run tp @s -4.5 220 -3 facing entity "+animal.uuid+" eyes");
                    },
                    // The player occupies the precise location for just one frame.
                    getState:()=>({player:frames===start+2 ? position : {...position,x:-4.42}})
                },
                inspect:()=> {
                    assert.ok(frames>=start+4);
                    return frames===start+(shot===1?6:15)?aimed:animal;
                }
            });
        }
    };
    assert.equal(await targetMovingAnimal(driver,player,animal,"inspect()"),aimed);
    assert.equal(frames,6);
    assert.equal(await targetMovingAnimal(driver,player,animal,"inspect()"),animal);
    assert.equal(frames,14);
    assert.equal(await targetMovingAnimal(driver,player,animal,"inspect()",18),aimed);
    assert.equal(frames,29);
    assert.equal(commands,3);
    assert.equal(requests,3);
    for (const n of [25,6.5]) await assert.rejects(targetMovingAnimal(driver,player,animal,"inspect()",n),/targeting window/);
    await assert.rejects(targetMovingAnimal({...driver,ev:()=>({mob:{...aimed,uuid:animal.uuid.replace("4","3")}})},
        player,animal,"inspect()"),/changed/);
    await assert.rejects(targetMovingAnimal(driver,player,{...animal,uuid:"@e"},"inspect()"),/Missing/);
    await assert.rejects(targetMovingAnimal(driver,[0,0,"~"],animal,"inspect()"),/location/);
    assert.equal(commands,3);
});

test("an out-of-tolerance camera and an old hit can never qualify",async()=>{
    let ms=0,inspections=0;
    await assert.rejects(targetMovingAnimal({ev:expr=>runInNewContext(expr,{
        performance:{now:()=>ms},EaglerMods:{sendChat(){},getState:()=>({player:{x:0,y:220,z:0.061}})},
        requestAnimationFrame:done=>{ms+=1000;done();},inspect:()=>{inspections++;return {...animal,targeted:true};}
    })},[0,220,0],animal,"inspect()"),/arrive beside moving animal, nearest 0.0610 after 3 camera/);
    assert.equal(ms,20000);
    assert.equal(inspections,0);
});

test("a displaced camera can retry only in reach at the same spot and must arrive before inspecting",async()=>{
    for (const offset of [.12,1.3]) {
        const commands=[],record={};
        let frames=0,hits=0;
        const run=targetMovingAnimal({ev:expr=>runInNewContext(expr,{
            performance:{now:()=>frames*500},
            EaglerMods:{
                sendChat:cmd=>commands.push(cmd),
                getState:()=>({player:{x:commands.length===2?0.04:offset,y:220,z:0}})
            },
            requestAnimationFrame:done=>{frames++;done();},
            inspect:()=>{hits++;return {...animal,targeted:true};}
        })},[0,220,0],animal,"inspect()",6,record);
        if (offset<.75) {
            assert.ok((await run).targeted);
            assert.equal(commands.length,2);
            assert.equal(commands[0],commands[1]);
            assert.equal(record.attempts,2);
            assert.deepEqual([...record.arrived],[.04,220,0]);
            assert.equal(frames,11);
            assert.equal(hits,1);
        } else {
            await assert.rejects(run,/nearest 1.3000 after 1 camera/);
            assert.equal(commands.length,1);
            assert.equal(hits,0);
            assert.equal(frames,40);
        }
    }
});

test("walk checks require displacement, animation progress and a server observation",async()=>{
    const before={...animal,position:[-2,220,-1]};
    const moved={...before,position:[-2,220,-.5],ticks:51,walk:2};
    assert.equal(walkSample(before,moved),true);
    assert.equal(walkSample(before,{...moved,position:[-2,220,-.849853515625]}),false);
    assert.equal(walkSample(before,{...moved,position:[-2,220,-.75]}),true);
    for (const difference of [{ticks:42},{walk:1},{walk:Infinity},{uuid:"other"},{position:[-2,221,-1]}])
        assert.equal(walkSample(before,{...moved,...difference}),false);
    const entry={named:before,type:before.id,player:[-2.5,220,-2.5],label:"Visitor1"};
    let forward=false;
    const driver={
        chord:async(keys,action)=>{
            assert.deepEqual(keys,["W"]);
            forward=true;
            try { await action(); } finally { forward=false; }
        },
        waitEv:async expr=>{
            assert.equal(forward,true);
            if (expr.includes("walkSample")) assert.equal(runInNewContext(expr,{animal:before}),false);
            return runInNewContext(expr,{animal:moved,
                EaglerMods:{getState:()=>({player:{x:-2.5,y:220,z:-2}})}});
        },
        ask:async condition=>{
            assert.equal(forward,false);
            assert.equal(condition,"entity @e[type=example:cub,name=Visitor1,x=-2,y=220,z=-1,distance=0.125..6]");
            return true;
        },
        ev:async()=>({...moved,ticks:54,targeted:true}),
        shot:async name=>assert.equal(name,"animal-1-moved")
    };
    const aim=async()=>({...moved,ticks:52,targeted:true});
    await walkWithAnimal(driver,entry,"animal",1,aim);
    assert.equal(entry.motion.confirmed,true);
    assert.equal(entry.motion.moved,moved);
    assert.equal(entry.motion.player[2],-2);
    for (const fault of [{targeted:false},{ticks:51},{position:before.position},{name:"Other"}])
        await assert.rejects(walkWithAnimal({...driver,ev:async()=>({...moved,ticks:54,targeted:true,...fault})},
            entry,"animal",1,aim));
    let i=0;
    await assert.rejects(walkWithAnimal({...driver,ask:async()=>i++===0},entry,"animal",1,aim),/after photograph/);
    driver.ask=async()=>false;
    await assert.rejects(walkWithAnimal(driver,entry,"animal",1,aim),/server/);
});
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
    const variant=()=>probe(animal.id,[1.5,221,1.5],r,false,true,"example:coat").variant;
    r.getStatic=()=>({getValue:null});
    assert.throws(variant,/Unregistered/);
    r.getStatic=()=>({getValue:{id:"example:coat"}});
    assert.equal(variant(),null);
    mob.get={getRegisteredName:"example:brown"};
    assert.equal(variant(),"example:brown");
    r.isInstanceOf=(_,type)=>!type.endsWith("/Holder");
    assert.throws(variant,/registry holder/);
    r.isInstanceOf=()=>true;
    assert.equal(read().targeted,true);
    client.hitResult=null;
    assert.equal(read().targeted,false);
    entries.push(mob);
    assert.throws(read,/Ambiguous spawn/);
    const pen=()=>probe(animal.id,[1.5,221,1.5],r,false,true);
    entries=[{...mob,getY:223.5,getX:3.7,getZ:-.75}];
    assert.equal(read(),null);
    validateAnimal(pen(),animal,animal.name);
    for (const pos of [{getY:224},{getY:219.99},{getX:4},{getZ:-1}]) {
        entries=[{...mob,...pos}];
        assert.equal(pen(),null);
    }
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
    const entry={player:[-1.5,220,5.5],first:animal,namedSelector:"entity @e[name=Visitor1]",water:true,
        variant:{component:"example:coat",id:"example:striped"}};
    const match='data entity '+animal.uuid+' {variant:"example:striped"}';
    for (const failed of [match,"entity "+animal.uuid,"block -2 220 6 minecraft:water",null]) {
        driver.ask=async condition=>{events.push(condition);return condition!==failed;};
        const checked=await checkPen(driver,entry,true);
        assert.deepEqual(events.slice(-3),["entity "+animal.uuid,match,"block -2 220 6 minecraft:water"]);
        assert.equal(penComplete(checked,entry),failed===null);
    }
});
