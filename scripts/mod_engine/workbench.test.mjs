import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {selectionBoxes,aimAngles,aimAtShape,selectInput,aim,aligned,waitForClient,prepareWorkbench,useCraftedBlock} from "./workbench.mjs";

test("waiting for generated pen floors keeps the client block assertion and a finite deadline",async()=>{
    for (const timeout of [undefined,60000]) {
        let checked=false;
        await waitForClient([16,219,73],"minecraft:smooth_stone",async(expr,ms)=>{
            assert.match(expr,/\[16,219,73\]/);
            assert.match(expr,/===\"minecraft:smooth_stone\"$/);
            assert.equal(ms,timeout ?? 30000);
            checked=true;
        },timeout);
        assert.ok(checked);
    }
});

const at=[6,220,73], eye=[6.5,221.62,72.5];

test("a workbench needs rendered floor sections on both sides of chunk boundaries",async()=>{
    const commands=[];
    const driver={ev:async s=>s.includes("Math.floor") ? [15,-1] : true,
        chat:async s=>commands.push(s),ask:async()=>true,sleep:async()=>{},click:async()=>{},worldMs:900000,
        waitEv:async(s,ms,what)=>{
            if (what!=="workbench floor meshes") return;
            assert.equal(ms,120000);
            assert.match(s,/^\[\[15,219,-2\],\[15,219,-1\],\[15,219,0\],\[16,219,0\]\]\.every/);
            assert.match(s,/hasRenderableLayers/);
            throw Error("missing mesh");
        }};
    const report={};
    await assert.rejects(prepareWorkbench(driver,report),/missing mesh/);
    assert.ok(!commands.some(s=>s.startsWith("/setblock")));
    assert.equal(report.floorReady,undefined);
    driver.waitEv=async()=>{};
    const station=await prepareWorkbench(driver,report);
    assert.deepEqual(station.station,[15,220,-2]);
    assert.equal(report.floorReady.floor.length,4);
});
test("an explicit table conversion needs a real empty-hand click and two matching observations",async()=>{
    const actions=[];
    const driver={ev:async s=>s.includes("Math.floor")?[15,-1]:true,chat:async s=>actions.push(s),
        ask:async s=>{actions.push(s);return !s.includes("mainhand");},
        key:async k=>actions.push("key "+k),press:async b=>actions.push("press "+b),
        shot:async s=>actions.push(s),sleep:async()=>{},click:async()=>{},
        worldMs:900000,inWorld:"in world",workbenchConversion:"example:bench",
        waitEv:async(s,ms,what)=>{actions.push(what);return {target:[15,220,-2]};}};
    const report={};
    await prepareWorkbench(driver,report);
    assert.deepEqual(actions.slice(-6),["items entity @s weapon.mainhand *","press right",
        "client block example:bench","block 15 220 -2 example:bench",
        "workbench converted without opening a screen","workbench-converted"]);
    assert.equal(report.conversion.server,true);
    assert.ok(!actions.some(s=>s.startsWith("/setblock") && s.includes("example:bench")));
    const ask=driver.ask;
    await assert.rejects(prepareWorkbench({...driver,ask:s=>s.endsWith("example:bench")?false:ask(s)},{}),
        /Server did not confirm/);
    await assert.rejects(prepareWorkbench({...driver,ask:async()=>true},{}),/empty hand/);
});

test("a placed block needs two distinct taps and a confirmed return to its initial state",async()=>{
    const output="example:gate",station={position:[6,220,72],test:at};
    async function run(refuseClose=false) {
        let block="minecraft:air",open=false;
        const inputs=[],checks=[];
        const driver={
            chat:async()=>{},key:async()=>{},sleep:async()=>{},shot:async()=>{},
            waitEv:async()=>({target:at}),ev:async s=>s.includes("function selectionBoxes")?
                {eye,centers:[[.5,.5,.5]]}:true,
            ask:async s=>{
                if (!s.startsWith("block ")) return true;
                const id=s.split(" ").at(-1);
                if (!id.includes("[")) return id===block;
                checks.push(id);
                return id===block+"[open="+open+"]";
            },
            press:async (button,hold)=>{
                if (button==="left") { block="minecraft:air"; return; }
                inputs.push([button,hold]);
                if (block==="minecraft:air") block=output;
                else if (!refuseClose || !open) open=!open;
            }
        };
        const report={output,after:3,outputSlot:0,toggle:{property:"open",before:"false",after:"true"}};
        await useCraftedBlock(driver,station,report,1,async()=>2);
        assert.deepEqual(inputs,[["right",0],["right",0],["right",0]]);
        assert.deepEqual(checks,[false,true,false].map(v=>output+"[open="+v+"]"));
        assert.ok(report.placed && report.changed && report.reset && report.removed);
    }
    await run();
    await assert.rejects(run(true),/did not return to starting state/);
});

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

test("a second use with the same outline checks the hit without starting another teleport",async()=>{
    const p={x:6.5,y:220,z:72.5,yaw:-179.999,pitch:40};
    const target=[6.5,220,72.5,180,40];
    assert.ok(aligned(p,...target));
    for(const diff of [{x:6},{y:221},{z:73},{yaw:0},{pitch:39}])
        assert.ok(!aligned({...p,...diff},...target));
    const hit={target:at};
    const driver={
        chat:()=>assert.fail("redundant teleport"),
        ev:src=>runInNewContext(src,{EaglerMods:{getState:()=>({player:p})}}),
        waitEv:(_,ms,what)=>{assert.match(what,/crosshair/);return hit;}
    };
    assert.equal(await aim(driver,[6,220,72],180,40,at),hit);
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
    const scope={__minecraftEngineSite:{engine:{runtime:r}},EaglerMods:{getState:()=>({player:null})}};
    const ev=source=>runInNewContext(source,scope);
    const geometry=ev("("+selectionBoxes+")([6,220,73])");
    assert.deepEqual(JSON.parse(JSON.stringify(geometry)),{eye,centers:steps});
    const commands=[];
    const driver={ev,chat:text=>commands.push(text),ask:async condition=>{
        assert.equal(condition,"entity @s[x=6.5,y=220,z=72.5,distance=..0.25]");
        return true;
    },waitEv:async (expression,ms,what)=>{
        if (what==="camera alignment") return true;
        assert.match(expression,/6,220,73/);
        assert.match(what,/crosshair/);
        throw Error("crosshair missed");
    }};
    await assert.rejects(aimAtShape(driver,[6,220,72],at),/crosshair missed/);
    assert.equal(commands.length,1);
    assert.match(commands[0],/^\/tp @s 6\.5 220 72\.5 /);
});
