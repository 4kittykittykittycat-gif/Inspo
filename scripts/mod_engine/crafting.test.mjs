import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readFileSync} from "node:fs";
import {hoverSlot} from "./screen_probe.mjs";
import {queryGroup,serverQueries} from "./feature_checks.mjs";
import {readRecipes,clickPlan,craftRecipes,waitForStack,gridProgress,readyGrid,supplyIngredients,fillGrid,validGridSteps} from "./crafting.mjs";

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

test("the live command helpers verify real recipe plans and never replay setup",async()=>{
    const batches=[],log=[];
    const transport=serverQueries({log,
        send:async commands=>{
            batches.push(commands);
            for (const command of commands) if (command.startsWith("/execute if "))
                log.push("[CHAT] Test "+(command.includes("container.*")?"failed":"passed. Count: 1"));
        },
        waitLog:async (pattern,remaining,what,start)=>start
    },5000);
    for (const count of [1,4,5,8,9]) {
        const recipe={table:count>4,output:"sample:result",grid:Array(count).fill("sample:ingredient")};
        const start=batches.length,report={};
        await supplyIngredients({...transport,count:async condition=>{
            const [line]=await transport.query(["items "+condition]);
            assert.equal(line,"[CHAT] Test failed");
            return 0;
        }},recipe,report);
        const sent=batches.slice(start);
        assert.equal(sent.length,count===9?2:1);
        assert.equal(sent.flat().filter(c=>c.startsWith("/item replace ")).length,count+Number(recipe.table));
        assert.equal(sent.flat().filter(c=>c.startsWith("/execute if ")).length,count+1);
        assert.equal(report.ingredientChecks.replies.length,count);
        assert.equal(report.before,0);
    }
    const before=batches.length,checks=Array(10).fill("block 2 3 4 minecraft:air");
    await assert.rejects(transport.prepareRecipe(["/item replace entity @s hotbar.1 with minecraft:air"],checks),/Invalid/);
    assert.equal(batches.length,before);
    assert.equal((await transport.query(checks)).length,10);
    assert.deepEqual(batches.slice(before).map(a=>a.length),[9,1]);
});

test("setup and every server count share one request except the tenth predicate",async()=>{
    const reply="[CHAT] Test passed. Count: 1";
    for (const n of [1,4,6,8,9]) {
        const responses=[],report={};
        const recipe={table:n>4,output:"sample:result",grid:Array(n).fill("sample:block"),place:n>4};
        const driver={
            prepareRecipe:async (commands,conditions)=>{
                assert.equal(commands.length,n+(n>4?2:0));
                assert.ok(commands.every(c=>/^\/item replace entity @s (inventory|hotbar)\.\d with (sample:block|minecraft:air)$/.test(c)));
                assert.equal(conditions.length,Math.min(9,n+1));
                assert.ok(commands.every(c=>!c.includes("sample:result")));
                assert.equal(new Set(conditions).size,conditions.length);
                return queryGroup({send:async checks=>{
                    responses.push(...Array(n).fill(reply));
                    if (n<9) responses.push("[CHAT] Test passed. Count: 3");
                    assert.deepEqual(checks,conditions.map(s=>"/execute if "+s));
                },log:responses,waitLog:async (re,ms,c,j)=>j},conditions,1000);
            },
            count:async condition=>{assert.equal(n,9);assert.equal(condition,"entity @s container.* sample:result");return 3;}
        };
        await supplyIngredients(driver,recipe,report);
        assert.equal(report.before,3);
        assert.equal(report.ingredientChecks.replies.length,n);
        assert.equal(report.beforeReply,n<9?"[CHAT] Test passed. Count: 3":undefined);
    }
    const r={output:"sample:r",grid:["sample:a"]};
    for (const bad of [[reply],[reply,"[CHAT] Test passed"],["[CHAT] Test failed",reply],[reply,reply,reply]])
        await assert.rejects(supplyIngredients({prepareRecipe:async()=>bad},r,{}),/initial output|ingredient/);
});

test("a guarded slot waits for both release and the prior transfer before the next motion",async()=>{
    for (const table of [false,true]) for (const fail of [-1,1,2]) {
        const grid=table ? ["a:b",null,"a:c",null,"a:b",null,"a:c",null,"a:d"] : [null,"a:b","a:c"];
        const slots=Array.from({length:(table?10:5)},(_,index)=>({index,point:[index,0],player:false,stack:null}));
        grid.forEach((id,j)=>{
            if (id) slots.push({index:slots.length,point:[slots.length,0],player:true,slot:(table?9:1)+j,stack:{id,count:1}});
        });
        const menu={slots,carried:null},moves=clickPlan(menu,grid,table),report={};
        let clicks=0,waits=0,cursor;
        const driver={
            waitEv:async (expr,ms,what)=>{
                waits++;
                const inspect=locked=>runInNewContext(expr,{menu,document:{pointerLockElement:locked}});
                if (expr.includes("pointerLockElement")) assert.equal(inspect(true),false);
                const ok=inspect(false);
                if(!ok) throw Error(what);
                return structuredClone(ok);
            },
            ev:async expr=>expr.endsWith("==="+cursor),
            move:async x=>{cursor=x;},
            click:async(x,y,slot,button,gate)=>{
                await hoverSlot(driver,x,y,slot,gate);
                assert.equal(cursor,slot);
                assert.equal(button,"left");
                ++clicks;
                if (fail===clicks) return;
                [menu.carried,slots[slot].stack]=[slots[slot].stack,menu.carried];
            }
        };
        const run=fillGrid(driver,moves,{grid,output:"a:out",table},report,"menu");
        if (fail>0) {
            await assert.rejects(run,/ingredient/);
            assert.equal(clicks,fail);
            assert.equal(cursor,fail===1?moves[0].from.index:moves[0].to.index);
        } else {
            await run;
            assert.equal(waits,2*moves.length+1);
            assert.equal(clicks,2*moves.length);
            const rows=report.gridSteps;
            assert.ok(validGridSteps(grid,rows,table));
            for(let i=0;i<rows.length;i++){
                const changed=structuredClone(rows);
                changed[i][2][0]=["a:stale",1];
                assert.ok(!validGridSteps(grid,changed,table));
                assert.ok(!validGridSteps(grid,rows.toSpliced(i,1),table));
            }
        }
    }
});

test("the locked town plan keeps every pickup and deposit, including repeated items and full grids",async()=>{
    const cases=readRecipes(JSON.parse(readFileSync(new URL("./cases/town.json",import.meta.url))));
    let ingredients=0,steps=0,requests=0;
    for (const recipe of cases) {
        const {table,grid}=recipe;
        const slots=Array.from({length:table?10:5},(_,index)=>({index,player:false,stack:null,point:[index,0]}));
        for(const [j,id] of grid.entries()) if(id) {
            slots.push({index:slots.length,point:[slots.length,0],slot:j+(table?9:1),player:true,stack:{id,count:1}});
            ingredients++;
        }
        const menu={carried:null,slots},plan=clickPlan(menu,grid,table),report={};
        const driver={
            waitEv:async expr=>{
                requests++;
                const result=runInNewContext(expr,{menu,document:{pointerLockElement:null}});
                assert.ok(result);
                return structuredClone(result);
            },
            move:async()=>{},ev:async()=>true,
            click:async(x,y,index,b,gate)=>{
                await hoverSlot(driver,x,y,index,gate);
                const v=slots[index];
                assert.ok((v.stack===null)!==(menu.carried===null));
                [v.stack,menu.carried]=[menu.carried,v.stack];
            },
            prepareRecipe:async (commands,conditions)=>{
                requests++;
                return conditions.map(c=>c.includes("container.*")?"[CHAT] Test failed":"[CHAT] Test passed. Count: 1");
            },
            count:async()=>{requests++;return 0;}
        };
        await supplyIngredients(driver,recipe,report);
        await fillGrid(driver,plan,recipe,report,"menu");
        steps+=report.gridSteps.length;
        assert.equal(menu.carried,null);
        assert.ok(gridProgress(menu,grid,table,plan.at(-1).to.index-1,false));
        assert.ok(validGridSteps(grid,report.gridSteps,table));
    }
    assert.equal(steps,ingredients*2);
    assert.equal(requests,steps+2*cases.length+cases.filter(c=>c.grid.filter(Boolean).length===9).length);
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
    const counts = [0,1];
    const empty=Array(4).fill(null),brick=["test:brick",1];
    const driver = {ev:async()=>snapshots.shift(), chat:async()=>{}, ask:async()=>true,
        prepareRecipe:async (commands,conditions)=>{
            assert.deepEqual(commands,["/item replace entity @s hotbar.1 with test:brick"]);
            assert.deepEqual(conditions,["items entity @s hotbar.1 test:brick",
                "items entity @s container.* "+inputs[observations.length-1].output]);
            return ["[CHAT] Test passed. Count: 1","[CHAT] Test failed"];
        },
        count:async()=>counts.shift(),key:async k=>keys.push(k), click:async(...p)=>{
            p[4]?.record([brick,empty,[null]]);
            clicks.push(p);
        },
        move:async()=>{},shot:async()=>{},waitEv:async(e,ms,what)=>what.startsWith("depositing")?
            [null,empty.with(0,brick),[null]]:true,sleep:async()=>t.mock.timers.tick(16000)};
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
