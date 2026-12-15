import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readRecipes,clickPlan,craftRecipes,waitForStack,gridProgress,readyGrid} from "./crafting.mjs";

test("craft as soon as exact ingredients arrive and fail closed on occupied slots",async t=>{
    t.mock.timers.enable({apis:["Date"]});
    const stack={id:"a:b",count:1},input=[null,"a:b"];
    const state=value=>({slots:[...[0,1,2,3,4].map(index=>({index,player:false})),
        {index:10,player:true,slot:2,stack:value}]});
    const frames=[null,state(),state({...stack,count:2}),state(stack)];
    const pauses=[];
    const pause=async ms=>{pauses.push(ms);t.mock.timers.tick(ms);};
    const moves=await readyGrid(async()=>frames.shift(),pause,input,false);
    assert.deepEqual(pauses,[25,50,100]);
    assert.equal(moves[0].to.index,2);
    await readyGrid(async()=>state(stack),assert.fail,input,false);
    const dirty=state(stack);
    dirty.slots[0].stack=stack;
    await assert.rejects(readyGrid(async()=>dirty,assert.fail,input,false),/empty crafting grid/);
    await assert.rejects(readyGrid(async()=>({...state(stack),carried:stack}),assert.fail,input,false),/occupied/);
    await assert.rejects(readyGrid(async()=>state(),pause,input,false),/Timed out/);
});
import {openWorkbench,useCraftedBlock} from "./workbench.mjs";

test("crafting uses the actual hotbar and preserves shaped ingredient positions", () => {
    const example = {grid:["test:bean",null,"test:fruit"],output:"test:pie"};
    const [recipe] = readRecipes([example]);
    assert.equal(recipe.count,1);
    const slots = [0,1,2,3,4].map(index => ({index,point:[index,0],player:false}));
    slots.push({player:true,slot:3,point:[3,1],stack:{id:"test:fruit",count:1}},
        {player:true,slot:1,point:[1,1],stack:{id:"test:bean",count:1}});
    assert.deepEqual(clickPlan({slots},recipe.grid).map(m=>[m.from.point,m.to.point]),[[[1,1],[1,0]],[[3,1],[3,0]]]);
    slots[3].stack = {id:"test:extra",count:1};
    assert.throws(() => clickPlan({slots},recipe.grid),/empty/);
    for (const grid of [[null],[],["test:pie"],["test:bean 20"],[...example.grid,null,null]])
        assert.throws(() => readRecipes([{...example,grid}]));
});

test("a 3x3 station uses main inventory slots for all nine ingredients",()=>{
    const grid = Array(9).fill("test:material");
    const request = {grid,output:"test:tile",table:true,place:true};
    const [recipe] = readRecipes([request]);
    const slots = Array.from({length:10},(_,index)=>({player:false,index,point:[index,0]}));
    for (let i=0;i<9;i++) slots.push({player:true,slot:i+9,point:[i,1],stack:{id:grid[i],count:1}});
    const moves = clickPlan({slots},recipe.grid,true);
    assert.equal(moves.length,9);
    assert.deepEqual(moves.at(-1),{from:slots.at(-1),to:slots[9]});
    assert.throws(()=>clickPlan({slots},recipe.grid),/does not fit/);
    slots.at(-1).stack.count=2;
    assert.throws(()=>clickPlan({slots},recipe.grid,true),/Missing ingredient/);
    const toggle = {property:"open",before:"false",after:"true"};
    assert.deepEqual(readRecipes([{...request,toggle}])[0].toggle,toggle);
    for (const extra of [{table:false},{output:"test:material"},{eat:true},{toggle:{...toggle,after:"false"}},
        {place:false,toggle},{grid:[...grid,null]},{toggle:{...toggle,property:"open] "}}, {typo:true}])
        assert.throws(()=>readRecipes([{...request,...extra}]),/Invalid/);
});

test("crafted output can arrive across several frames but requires an empty cursor and exact slot",async t=>{
    t.mock.timers.enable({apis:["Date"]});
    const dest={index:37,slot:5,player:true};
    const recipe={output:"test:tile",count:3};
    const stack={id:recipe.output,count:3};
    const sleep=async()=>t.mock.timers.tick(2000);
    const steps=[{slots:[dest]},{slots:[dest],carried:stack},{slots:[{...dest,stack}]}];
    assert.deepEqual(await waitForStack(async()=>steps.shift(),sleep,dest,recipe),stack);
    assert.equal(steps.length,0);
    const read=state=>waitForStack(async()=>state,sleep,dest,recipe);
    await assert.rejects(read({slots:[{...dest,stack:{...stack,count:2}}]}),/Wrong crafted/);
    await assert.rejects(read({slots:[{...dest,stack,slot:6}]}),/destination changed/);
    await assert.rejects(read({slots:[dest],carried:{id:"test:other",count:3}}),/cursor/);
    await assert.rejects(read({slots:[dest]}),/did not arrive/);
});

test("ingredient clicks require the expected cursor, sources and every grid slot",()=>{
    const progress=runInNewContext("("+gridProgress+")");
    const stone={id:"minecraft:stone",count:1},grid=[stone.id,null,stone.id];
    for(const table of [true,false]){
        const first=table ? 9 : 1;
        const slots=Array.from({length:table?10:5},(_,index)=>({index,player:false}));
        const src={player:true,slot:first},last={player:true,slot:first+2,stack:stone};
        slots.push(src,last);
        const check=(n,held,cursor)=>progress({slots,carried:cursor},grid,table,n,held);
        assert.equal(check(0,true,stone),true);
        assert.equal(check(0,false),false);
        assert.equal(check(0,true,{...stone,count:2}),false);
        slots[1].stack=stone;
        assert.equal(check(0,false),true);
        assert.equal(check(2,true,stone),false);
        last.stack=null;
        assert.equal(check(2,true,stone),true);
        slots[3].stack=stone;
        assert.equal(check(2,false),true);
        assert.equal(check(2,false,stone),false);
        slots[2].stack=stone;
        assert.equal(check(2,false),false);
        slots[2].stack=null;
        slots[1].stack=null;
        assert.equal(check(2,false),false);
        last.stack={...stone,count:2};
        slots[3].stack=null;
        assert.equal(check(2,false),false);
    }
});

test("conflicting previews are never taken or credited, and later recipes still run",async t=>{
    t.mock.timers.enable({apis:["Date"]});
    const inputs = readRecipes(["test:slab","test:tile"].map(output=>({grid:["test:brick"],output})));
    const observations=[], clicks=[], keys=[];
    const snapshots=[];
    for (const recipe of inputs) {
        const slots = [0,1,2,3,4].map(index=>({index,point:[index,0],player:false}));
        slots.push({index:5,player:true,slot:1,point:[5,1],stack:{id:"test:brick",count:1}},
            {index:6,player:true,slot:9,point:[6,1]});
        snapshots.push({slots});
        const stack = {id:recipe.output==="test:slab" ? "other:slab" : recipe.output,count:1};
        snapshots.push({slots:[{...slots[0],stack},{...slots[1],stack:slots[5].stack},
            ...slots.slice(2,5),{...slots[5],stack:null},slots[6]]});
        if (stack.id===recipe.output) snapshots.push({slots:[{...slots[6],stack}]});
    }
    const counts = [0,0,0,1];
    const driver = {ev:async()=>snapshots.shift(), chat:async()=>{}, ask:async()=>true,
        sendCommands:async commands=>assert.deepEqual(commands,["/item replace entity @s hotbar.1 with test:brick"]),
        query:async conditions=>{
            assert.deepEqual(conditions,["items entity @s hotbar.1 test:brick"]);
            return ["[CHAT] Test passed. Count: 1"];
        },
        count:async()=>counts.shift(),key:async k=>keys.push(k), click:async(...p)=>clicks.push(p),
        move:async()=>{},shot:async()=>{},waitEv:async()=>true,sleep:async()=>t.mock.timers.tick(16000)};
    await assert.rejects(craftRecipes(driver,inputs,observations),/test:slab, got 1 other:slab/);
    assert.deepEqual(keys,["e","Escape","e","Escape"]);
    assert.equal(clicks.filter(([x])=>x===0).length,1);
    assert.equal(observations[0].after,0);
    assert.equal(observations[1].after,1);
});

test("crafted placement requires server consumption, changed state, and removal without granting a block",async()=>{
    const station = {position:[1,220,-1],test:[1,220,0],station:[1,220,-2]};
    const simulate = async (remaining=2,reject=()=>false,screen="CraftingScreen")=>{
        const commands=[],actions=[];
        const driver = {
            chat:async cmd=>commands.push(cmd),key:async()=>{},sleep:async()=>{},shot:async()=>{},
            ev:async expression=>expression.includes("selectionBoxes") ?
                {eye:[1.5,221.62,-.5],centers:actions.length===3 ? [[.1,.5,.5]] : [[.5,.5,.9]]} :
                {name:screen},
            press:async key=>actions.push(key),
            waitEv:async()=>true,ask:async test=>!reject(test)
        };
        const report = {output:"test:door",outputSlot:5,after:3,
            toggle:{property:"open",before:"false",after:"true"}};
        await openWorkbench(driver,station,report);
        await useCraftedBlock(driver,station,report,1,async()=>remaining);
        assert.deepEqual(actions,["right","right","right","right","left"]);
        assert.notEqual(report.changedHit.view.yaw,report.blockHit.view.yaw);
        assert.deepEqual(report.removalHit.view,report.blockHit.view);
        assert.equal(report.removed,true);
        assert.ok(commands.every(s=>/^\/(tp|gamemode) /.test(s)));
    };
    await simulate();
    await assert.rejects(simulate(3),/consume/);
    await assert.rejects(simulate(2,s=>s.includes("[open=true]")),/toggle/);
    await assert.rejects(simulate(2,undefined,"InventoryScreen"),/Unexpected table/);
    let removed=0;
    await assert.rejects(simulate(2,s=>s.endsWith("minecraft:air") && ++removed===2),/did not remove/);
});

test("pair captures require two placements from the crafted stack and one surviving neighbor",async()=>{
    const input={grid:["test:glass"],output:"test:pane",count:2,table:true,place:true,pair:true};
    for (const bad of [{count:1},{pair:1},{place:false},{toggle:{property:"open",before:"false",after:"true"}}])
        assert.throws(()=>readRecipes([{...input,...bad}]),/pair/);
    const station={position:[1,220,-1],test:[1,220,0]};
    const simulate=async (second=0,missing=false,height=.5)=>{
        const report={...readRecipes([input])[0],outputSlot:5,after:2};
        const actions=[],shots=[],commands=[],counts=[1,second];
        const driver={
            chat:async cmd=>commands.push(cmd),key:async()=>{},sleep:async()=>{},shot:async s=>shots.push(s),
            ev:async expression=>expression.includes("selectionBoxes") ?
                {eye:expression.endsWith("([2,220,0])") ? [2.25,221.62,-1.5] : [1.5,221.62,-.5],
                    centers:[[.5,height,.5]]} : true,
            press:async key=>actions.push(key),waitEv:async()=>true,
            ask:async test=>!(missing && actions.length===3 && test==="block 1 220 0 test:pane")
        };
        await useCraftedBlock(driver,station,report,3,async()=>counts.shift());
        assert.deepEqual(actions,["right","right","left","left"]);
        assert.deepEqual(shots,["built-3","pair-3","single-3","removed-3"]);
        assert.deepEqual(report.neighbor.at,[2,220,0]);
        const view=report.neighbor.hit.view;
        assert.deepEqual(view.center,[.5,height,.5]);
        assert.ok(Math.abs(view.pitch-Math.atan2(1.62-height,Math.hypot(.25,2))*180/Math.PI)<1e-6);
        assert.equal(report.neighbor.removed,true);
        assert.equal(report.removed,true);
        assert.ok(commands.every(s=>/^\/(tp|gamemode) /.test(s)));
    };
    await simulate();
    await simulate(0,false,1/32);
    await assert.rejects(simulate(1),/consume second/);
    await assert.rejects(simulate(0,true),/removing neighbor/);
});
