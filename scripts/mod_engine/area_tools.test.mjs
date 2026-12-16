import test from "node:test";
import {inspectActions} from "./action_evidence.mjs";
import assert from "node:assert/strict";
import {createContext,runInContext} from "node:vm";
import {selectMode,observedTap,checkPlane,plane,planeAgrees,readTools,toolMove} from "./area_tools.mjs";

function testPage() {
    const listeners=new Map(), callbacks=new Set();
    let timeout,clock=0;
    const context=createContext({
        performance:{now:()=>++clock},
        addEventListener(name,fn){ assert.ok(!listeners.has(name)); listeners.set(name,fn); },
        removeEventListener(name,fn){ assert.equal(listeners.get(name),fn);listeners.delete(name); },
        EaglerMods:{onTick(fn){ callbacks.add(fn); return ()=>callbacks.delete(fn); }},
        setTimeout(fn){timeout=fn;return 1;},clearTimeout(id){assert.equal(id,1);timeout=null;}
    });
    return {ev:expr=>runInContext(expr,context),timeout:()=>timeout(),
        key:(type,extra)=>listeners.get(type)({code:"KeyV",isTrusted:true,...extra}),
        tick:n=>{for (const fn of callbacks) fn({},n);},
        clean(){assert.equal(listeners.size+callbacks.size,0);assert.equal(timeout,null);assert.ok(!context.__webcraftTickPress);}
    };
}
test("arm before dispatch so even ticks ahead of the first protocol reply are observed",async()=>{
    const page=testPage(),events=[];
    const action={item:"test:wand",cycle:{key:"v",field:"mode",steps:3}};
    let step=0;
    const driver={
        ev:page.ev,
        chord:async(keys,run,settle)=>{
            assert.deepEqual(keys,["V"]);
            assert.equal(settle,false);
            page.tick(1);
            events.push("press");
            page.key("keydown");
            page.tick(++step+10);
            events.push("tick");
            await run();
            page.key("keyup");
            events.push("release");
            page.tick(20);
        },
        waitEv:async(expr,limit,label)=>{
            page.clean();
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
    assert.deepEqual(action.presses.map(t=>[t.first,t.last,t.ticks]),[[11,11,1],[12,12,1],[13,13,1]]);
    assert.deepEqual(events,Array(3).fill(["press","tick","release","client","server"]).flat());
    step=0;
    await assert.rejects(selectMode({...driver,ask:async()=>false},action),/Server did not select/);
    assert.equal(step,1);
    assert.deepEqual(action.modes,[]);
    assert.equal(action.presses.length,1);
});

test("missing, synthetic, repeated and unrelated keys do not count and leave no observers",async()=>{
    for (const e of [null,{isTrusted:false},{repeat:true},{code:"KeyO"}]) {
        const page=testPage();
        const entry={cycle:{key:"v",steps:1}};
        await assert.rejects(selectMode({ev:page.ev,chord:async(_,run)=>{
            if (e) page.key("keydown",e);
            page.tick(1);
            const check=run();
            page.timeout();
            await check;
        }},entry),/No client tick/);
        assert.deepEqual(entry.modes,[]);
        page.clean();
    }
});

test("several ticks within a single press are retained and transport failures release the observer",async()=>{
    const page=testPage();
    const entry={cycle:{key:"v",steps:1}};
    await assert.rejects(selectMode({ev:page.ev,chord:async(_,run)=>{
        page.key("keydown");
        for(let i=6;i<12;i++) page.tick(i);
        await run();
        page.key("keyup");
        throw Error("transport");
    }},entry),/transport/);
    const trace=entry.presses[0];
    assert.equal(trace.ticks,6);
    assert.equal(trace.first,6);
    assert.equal(trace.last,11);
    assert.ok(observedTap(trace,"KeyV"));
    assert.ok(!observedTap(trace,"KeyO"));
    for (const patch of [{ticks:0},{up:null},{down:5},{first:12},{last:0}])
        assert.ok(!observedTap({...trace,...patch},"KeyV"));
    page.clean();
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
    const gaps=(rows=results,shots=images,toolPresses=false)=>inspectActions({name:"t",check:{tools,toolPresses},
        interactions:{recipes,tools:{platform,wall,front,results:rows}}},shots).tools.flatMap(r=>r.gaps);
    assert.deepEqual(gaps(),[]);
    assert.ok(gaps(results,images.slice(1)).length);
    assert.ok(gaps(results,images,true).includes("observed key presses"));
    results[2].presses=[1,2,3].map(i=>({code:"KeyV",ticks:1,down:i*100,up:i*100+10,first:i,last:i}));
    assert.deepEqual(gaps(results,images,true),[]);
    for (const damage of [
        r=>r.shift(),r=>r.push(r[0]),r=>r[0].wallAfter=samples("air"),r=>r[1].source++,
        r=>r[1].hit.face="UP",r=>r[1].wallBefore.blocks.pop(),r=>r[1].wallAfter.replies[8]="[CHAT] Test failed",
        r=>r[2].frontBefore.clientTimeout="timeout",r=>r[2].frontAfter.expected[0]="minecraft:stone",
        r=>r[2].wallAfter.blocks[0]="minecraft:air",r=>r[2].modes.reverse(),r=>r[2].after++,
        r=>r[2].presses.pop(),r=>r[2].presses[1].ticks=0,r=>r[2].presses[1].code="KeyK"
    ]) {
        const copy=structuredClone(results);
        damage(copy);
        assert.ok(gaps(copy).length,String(damage));
    }
});
