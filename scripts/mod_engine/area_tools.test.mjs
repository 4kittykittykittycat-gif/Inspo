import test from "node:test";
import {inspectActions} from "./action_evidence.mjs";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {selectMode,nextInputTick,checkPlane,plane,planeAgrees,readTools,toolMove} from "./area_tools.mjs";

test("a mode press spans one observed client tick before release and has two independent checks",async()=>{
    const action={item:"test:wand",cycle:{key:"v",field:"mode",steps:3}},events=[];
    let active,step=0;
    const driver={
        chord:async(keys,run,settle)=>{
            assert.deepEqual(keys,["V"]);
            assert.equal(settle,false);
            try {
                events.push("press");
                const tick=run();
                assert.equal(typeof active,"function");
                active({},++step);
                assert.equal(await tick,step);
            } finally { events.push("release"); }
        },
        ev:expr=>runInNewContext(expr,{setTimeout,clearTimeout,EaglerMods:{
            onTick(fn){ active=fn; return ()=>{active=null;events.push("tick");}; }
        }}),
        waitEv:async(expr,limit,label)=>{
            assert.equal(active,null);
            assert.equal(label,"client tool mode "+step);
            events.push("client");
            return {item:action.item,components:{"minecraft:custom_data":"{mode:"+step+"}"}};
        },
        sleep:async()=>{},
        ask:async query=>{
            events.push("server");
            return query==="items entity @s weapon.mainhand test:wand[minecraft:custom_data~{mode:"+step+"}]";
        }
    };
    await selectMode(driver,action);
    assert.equal(action.modes.length,3);
    assert.deepEqual(events,Array(3).fill(["press","tick","release","client","server"]).flat());
    step=0;
    await assert.rejects(selectMode({...driver,ask:async()=>false},action),/Server did not select/);
    assert.equal(step,1);
    assert.deepEqual(action.modes,[]);
});

test("a missing tick removes its observer and fails without a second key press",async()=>{
    let released=0;
    const observe=runInNewContext("("+nextInputTick+")()",{
        EaglerMods:{onTick(){return ()=>released++;}},
        setTimeout:fn=>{queueMicrotask(fn);}
    });
    await assert.rejects(observe,/No client tick/);
    assert.equal(released,1);
});

test("diagnostics preserve client and server disagreement and never forgive a late snapshot",async()=>{
    const cells=plane([1,2,3],3),ids=Array(9).fill("minecraft:air");
    const pass=Array(9).fill("[CHAT] Test passed");
    const record={},driver={
        waitEv:async()=>{throw Error("timeout waiting for nine matching blocks on client");},
        ev:async()=>ids,
        query:async conditions=>{
            assert.equal(conditions.length,9);
            assert.equal(conditions[0],"block 0 2 6 minecraft:air");
            return pass;
        },
    };
    await assert.rejects(checkPlane(driver,cells,ids,record),/timeout/);
    assert.deepEqual(record.blocks,ids);
    assert.deepEqual(record.replies,pass);
    const disagreement={};
    await assert.rejects(checkPlane({...driver,waitEv:async()=>ids,query:async()=>pass.with(1,"[CHAT] Test failed")},
        cells,ids,disagreement),/disagree/);
    assert.equal(disagreement.replies[1],"[CHAT] Test failed");
});

test("wall, approach and hit occupy distinct blocks in the same vertical plane",()=>{
    const pos=[-3,220,-4],wall=plane(pos,3),front=plane(pos,2);
    assert.deepEqual(wall[0],[-4,220,-1]);
    assert.deepEqual(wall[8],[-2,222,-1]);
    assert.deepEqual(wall[4],[-3,221,-1]);
    assert.deepEqual(front[4],[-3,221,-2]);
    assert.equal(new Set([...wall,...front].map(String)).size,18);
});

test("all nine client readings and all nine individual server replies must match",()=>{
    const expected=Array(9).fill("test:brick");
    const pass=Array(9).fill("3.2 [CHAT] Test passed");
    assert.ok(planeAgrees(expected,expected,pass));
    for (let i=0;i<9;i++) {
        assert.ok(!planeAgrees(expected.with(i,null),expected,pass));
        assert.ok(!planeAgrees(expected.with(i,"test:soil"),expected,pass));
        assert.ok(!planeAgrees(expected,expected,pass.with(i,"[CHAT] Test failed")));
    }
    assert.ok(!planeAgrees(expected,expected,pass.slice(1)));
});

test("only a unique crafted tool moves from inventory to the empty hotbar slot",()=>{
    const item="sample:tool",stack={id:item,count:1};
    const [tool]=readTools([{action:"mine",item}]);
    assert.equal(tool.crafted,true);
    const cycle={key:"v",field:"mode",steps:3};
    assert.deepEqual(readTools([{item,action:"extend",cycle}])[0].cycle,cycle);
    for (const bad of [null,{...cycle,key:"vv"},{...cycle,steps:1.5},{...cycle,field:"mode:3"}])
        assert.throws(()=>readTools([{item,action:"extend",cycle:bad}]));
    for (const test of [null,[],[{action:"mine",item:"tool"}],[{action:"extend",item,give:true}]])
        assert.throws(()=>readTools(test));
    const from={player:true,slot:18,stack},dest={player:true,slot:6};
    const slots=[from,dest];
    assert.deepEqual(toolMove({slots},18,item),{from,dest});
    for (const bad of [{slots,carried:stack},{slots:[from,{...dest,stack}]},
        {slots:[{...from,stack:{id:item,count:2}},dest]}])
        assert.throws(()=>toolMove(bad,18,item));
    assert.throws(()=>toolMove({slots},19,item));
});

test("the compact audit checks the control, both crafts and every wall observation",()=>{
    const tools=readTools([{item:"test:hammer",action:"mine"},
        {item:"test:wand",action:"extend",cycle:{key:"v",field:"mode",steps:3}}]);
    const platform=[3,220,-7],wall=plane(platform,3),front=plane(platform,2);
    const samples=(id,center=id)=>{
        const expected=Array(9).fill("minecraft:"+id);
        expected[4]="minecraft:"+center;
        return {expected,blocks:[...expected],replies:Array(9).fill("[CHAT] Test passed")};
    };
    const recipes=tools.map(({item},i)=>({output:item,received:{id:item,count:1},outputSlot:18+i,before:0,after:1}));
    const initial={hit:{target:wall[4],face:"NORTH"},wallBefore:samples("stone"),frontBefore:samples("air")};
    const results=[
        {...initial,item:"minecraft:diamond_pickaxe",action:"control",wallAfter:samples("stone","air")},
        {...initial,...tools[0],source:18,wallAfter:samples("air")},
        {...initial,...tools[1],source:19,before:12,after:3,wallBefore:samples("oak_planks"),
            wallAfter:samples("oak_planks"),frontAfter:samples("oak_planks"),modes:[1,2,3].map(mode=>({
                item:tools[1].item,components:{"minecraft:custom_data":"{mode:"+mode+"}"}}))}
    ];
    const images=[1,2,3].flatMap(i=>["before","after"].map(k=>"t-tool-"+i+"-"+k+".jpg"));
    const gaps=(rows=results,shots=images)=>inspectActions({name:"t",check:{tools},
        interactions:{recipes,tools:{platform,wall,front,results:rows}}},shots).tools.flatMap(r=>r.gaps);
    assert.deepEqual(gaps(),[]);
    assert.ok(gaps(results,images.slice(1)).length);
    for (const damage of [
        r=>r.shift(),r=>r.push(r[0]),r=>r[0].wallAfter=samples("air"),r=>r[1].source++,
        r=>r[1].hit.face="UP",r=>r[1].wallBefore.blocks.pop(),r=>r[1].wallAfter.replies[8]="[CHAT] Test failed",
        r=>r[2].frontBefore.clientTimeout="timeout",r=>r[2].frontAfter.expected[0]="minecraft:stone",
        r=>r[2].wallAfter.blocks[0]="minecraft:air",r=>r[2].modes.reverse(),r=>r[2].after++
    ]) {
        const copy=structuredClone(results);
        damage(copy);
        assert.ok(gaps(copy).length,String(damage));
    }
});
