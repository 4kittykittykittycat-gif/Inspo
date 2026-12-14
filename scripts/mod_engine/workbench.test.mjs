import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {selectionBoxes,aimAngles,aimAtShape,selectInput} from "./workbench.mjs";

const at=[6,220,73], eye=[6.5,221.62,72.5];
const steps=[[.5,.21,.25],[.5,.72,.78]];
const close=(a,b)=>assert.ok(Math.abs(a-b)<1e-6,`${a} differs from ${b}`);

test("an old nonempty stack cannot confirm the new input",async()=>{
    const item="example:gate",components='[minecraft:custom_name="Oak"]';
    const driver={
        chat:async cmd=>assert.equal(cmd,"/item replace entity @s hotbar.6 with "+item+components),
        key:async key=>assert.equal(key,"7"),
        waitEv:async expression=>{
            const check=(selectedHotbarSlot,mainHand)=>runInNewContext(expression,{
                EaglerMods:{getState:()=>({player:{selectedHotbarSlot,mainHand}})}
            });
            assert.equal(check(6,"minecraft:amethyst_shard"),false);
            assert.equal(check(0,item),false);
            return check(6,item);
        },
        ask:async condition=>condition==="items entity @s weapon.mainhand "+item
    };
    assert.equal(await selectInput(driver,item,components),item);
    driver.ask=async()=>false;
    await assert.rejects(selectInput(driver,item,components),/Server hand mismatch/);
});

test("a ray through an actual tread, a post, an open door or a rear wall hits its center",()=>{
    for (const [pos,centers] of [[at,steps],[at,[[.5,.5,.5]]],[at,[[.09,.5,.5]]],
            [at,[[.91,.5,.5]]],[[6,220,71],[[.5,.5,.1]]]]) {
        const {center,distance,yaw,pitch}=aimAngles(pos,{centers,eye});
        assert.ok(centers.includes(center));
        const x=yaw*Math.PI/180,y=pitch*Math.PI/180;
        const ray=[-Math.sin(x)*Math.cos(y),-Math.sin(y),Math.cos(x)*Math.cos(y)];
        for (let i=0;i<3;i++) close(eye[i]+distance*ray[i],pos[i]+center[i]);
    }
});

test("a missing, malformed or outside shape cannot provide a click target",()=>{
    for (const centers of [null,[],[[.5,.5]],[[.5,1.2,.5]],[[0,NaN,0]],[[0,Infinity,0]]])
        assert.throws(()=>aimAngles(at,{centers,eye}));
    assert.throws(()=>aimAngles(at,{centers:steps,eye:[]}));
    assert.deepEqual(aimAngles(at,{centers:[[.5,1.3,.5],steps[0]],eye}).center,steps[0]);
});

test("an outline is read at the requested position and a successful aim still requires a real hit",async()=>{
    const client={player:{getEyePosition:()=>eye},level:{
        getBlockState:p=>{
            assert.deepEqual(Array.from(p),at);
            return {getShape:(level,q)=>{
                assert.equal(p,q);
                assert.equal(level,client.level);
                return {toAabbs:()=>steps.map(point=>({getCenter:()=>point}))};
            }};
        }
    }};
    const r={
        invokeStatic:(_,name,desc,args)=>name==="getInstance" ? client : args,
        getField:(o,_,name)=>o[name],
        invokeVirtual:(o,name,desc,args)=>["x","y","z"].includes(name) ? o["xyz".indexOf(name)] : o[name](...args),
        invokeInterface:(list,_,name,desc,args)=>name==="size" ? list.length : list[args[0]]
    };
    const scope={__minecraftEngineSite:{engine:{runtime:r}}};
    const ev=source=>runInNewContext(source,scope);
    const geometry=ev("("+selectionBoxes+")([6,220,73])");
    assert.deepEqual(JSON.parse(JSON.stringify(geometry)),{eye,centers:steps});
    const commands=[];
    const driver={ev,chat:text=>commands.push(text),waitEv:async (expression,ms,what)=>{
        assert.match(expression,/6,220,73/);
        assert.match(what,/crosshair/);
        throw Error("crosshair missed");
    }};
    await assert.rejects(aimAtShape(driver,[6,220,72],at),/crosshair missed/);
    assert.equal(commands.length,1);
    assert.match(commands[0],/^\/tp @s 6\.5 220 72\.5 /);
});
