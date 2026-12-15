import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readRecipes} from "./crafting.mjs";
import {cutChoice,cutPage,cutReplies,cutState,cutSteps,cutView,cuttingEvidence,readCutting} from "./stonecutting.mjs";
import {inspectActions} from "./action_evidence.mjs";

const read=name=>JSON.parse(readFileSync(new URL("./cases/"+name+".json",import.meta.url),"utf8"));

test("a chain begins with one counted, unspent crafting result and has no circular outputs",()=>{
    const recipes=readRecipes(read("furniture-grid")),spec=read("furniture-cut");
    assert.deepEqual(readCutting(spec,recipes),spec);
    const [a,b]=spec.cuts;
    for (const cuts of [[],[a,a],[a,{...b,output:spec.input}],[{...a,count:0}],[{...a,unknown:1}],[null]])
        assert.throws(()=>readCutting({...spec,cuts},recipes));
    for (const bad of [[],recipes.concat(recipes),[{...recipes[0],count:1}],[{...recipes[0],place:true}]])
        assert.throws(()=>readCutting(spec,bad));
});

const area={x:20,y:30,w:176,h:166,scale:[2,3]};
const a={id:"demo:source",count:8},b={id:"demo:pattern",count:1},c={id:"demo:finished",count:2};
const page={first:4,length:16,selected:-1,options:[...Array(11).fill(a),b]};

test("stonecutter coordinates use the actual page offset, displayed count and both scales",()=>{
    assert.deepEqual(cutChoice(page,area,b),{index:15,point:[256,267]});
    assert.equal(cutChoice(page,area,{...b,count:2}),null);
    for (const change of [{first:1},{selected:4},{length:15},{options:page.options.slice(1)}])
        assert.throws(()=>cutChoice({...page,...change},area,b));
    assert.throws(()=>cutChoice(page,{...area,w:167},b));
});

test("visible choices come from the live level and one page of display stacks",()=>{
    const menu={getVisibleRecipes:{entries:Array.from({length:17},(_,i)=>({recipe:{optionDisplay:{
        resolveForFirstStack:{getItem:{toString:"example:choice_"+i},getCount:i+1}
    }}}))},getSelectedRecipeIndex:-1,getNumberOfVisibleRecipes:17};
    const screen={getMenu:menu,startIndex:4},level={},map={},client={gui:{screen},level};
    const r={isInstanceOf:o=>o===screen,getField:(o,t,k)=>o[k],
        invokeStatic:(t,k,d,args)=>{
            if(k==="getInstance") return client;
            assert.equal(k,"fromLevel");
            assert.equal(args[0],level);
            return map;
        },
        invokeVirtual:(o,k)=>o[k],
        invokeInterface:(o,t,k,d,args)=>{
            if(k==="get") return o[args[0]];
            assert.equal(k,"resolveForFirstStack");
            assert.equal(args[0],map);
            return o[k];
        }};
    const view=cutPage(r);
    assert.equal(view.options.length,12);
    assert.deepEqual(view.options[0],{id:"example:choice_4",count:5});
    assert.deepEqual(view.options[11],{id:"example:choice_15",count:16});
    screen.startIndex=12;
    assert.equal(cutPage(r).options.length,5);
    client.gui.screen=null;
    assert.throws(()=>cutPage(r));
});

const replies=(...values)=>values.map(n=>n ? "[CHAT] Test passed. Count: "+n : "[CHAT] Test failed");
const spec={input:a.id,count:a.count,cuts:[b,c].map(({id,count})=>({output:id,count}))};
const grid={output:a.id,count:8,grid:["demo:material"]};
const recipes=[{...grid,outputSlot:20,received:a,preview:a,before:0,after:8,
    ingredients:[{index:1,id:"demo:material",count:1}],
    ingredientChecks:{conditions:["items entity @s hotbar.1 demo:material"],replies:replies(1)}}];

function step(from,to,input,result,after) {
    const slot=(index,pos,stack)=>({player:index>1,slot:pos,index,point:[index,10],stack});
    const choices={first:0,length:1,selected:-1,options:[result]};
    const ready={area,slots:[slot(0,0,null),slot(1,1,null),slot(11,from,input),slot(25,to,null)],carried:null};
    const trace={screen:"StonecutterScreen",hit:{target:[0,200,-1]},after,
        pages:[choices],choice:{index:0,point:[160,159]},selected:{...choices,selected:0}};
    for (const stage of cutSteps({input:input.id,n:input.count,output:result.id,count:result.count})) {
        const [name,,src,work,out,dest,cursor]=stage;
        const view=cutView({...ready,carried:cursor,slots:[slot(0,0,work),slot(1,1,out),slot(11,from,src),
            slot(25,to,dest)]},from,to);
        assert.equal(cutState(view,stage),true);
        trace[name]=view;
    }
    return trace;
}

function run() {
    const target=[0,200,1];
    return {platform:[0,200,0],world:"Test",disconnected:true,reopened:true,
        initial:replies(1,1,8,0,0),steps:[step(20,4,a,b,replies(1,1,7,1,0)),step(4,5,b,c,replies(1,1,7,0,2))],
        beforeSave:replies(1,1,7,0,1),afterSave:replies(1,1,7,0,1),restored:{target},restoredMesh:{layers:true},
        placement:{output:c.id,outputSlot:5,after:2,afterUse:1,placed:true,removed:true,
            floorHit:{target:[0,199,1],face:"UP"},blockHit:{target},removalHit:{target}}};
}

test("conservation across cuts, pickup, placement and reload is exact",()=>{
    assert.ok(cuttingEvidence(spec,run(),recipes));
    assert.ok(cutReplies(spec,1,replies(1,1,7,1,0)));
    assert.ok(!cutReplies(spec,1,replies(1,1,7,1,0,0)));
    for (const change of [
        t=>t.steps[0].choice.point[0]++,t=>t.steps[1].selected.selected++,
        t=>t.steps[1].pages[0].first++,t=>t.steps[0].after.pop(),
        t=>t.steps[0].preview.result.stack=null,t=>t.steps[1].loaded.source.slot++,
        t=>t.steps[1].taken.cursor=null,t=>t.steps[0].returned.source.stack=null,
        t=>t.steps[0].ready.dest.stack=b,t=>t.steps[1].stored.work.stack=b,
        t=>t.steps[1].held.dest.index=0,t=>t.steps[1].taken.result.point[0]++,
        t=>t.initial=replies(1,1,8,0,1),t=>t.steps.pop(),t=>t.placement.afterUse++,
        t=>t.beforeSave=replies(1,1,7,0,2),t=>t.reopened=false,t=>t.afterSave.pop(),
        t=>t.restoredMesh.layers=false,t=>t.restored.target=[0,201,1],t=>t.placement.removed=false
    ]) {
        const t=structuredClone(run());
        change(t);
        assert.equal(cuttingEvidence(spec,t,recipes),false,String(change));
    }
});

test("action review requires stonecutter evidence and every saved image",()=>{
    const report={name:"demo",check:{stonecutting:spec,recipes:[grid]},
        interactions:{recipes,stonecutting:run()}};
    const images=["cut-preview-1","cut-inventory-1","cut-preview-2","cut-inventory-2","built-cut",
        "cut-pause","cut-saved","cut-world-list","cut-reopened","cut-restored","removed-cut","recipe-1","crafted-1"].map(k=>"demo-"+k+".jpg");
    const gaps=shots=>inspectActions(report,shots).stonecutting[0].gaps;
    assert.deepEqual(inspectActions(report,images).recipes[0].gaps,[]);
    assert.deepEqual(gaps(images),[]);
    assert.ok(gaps(images.slice(1)).length);
    delete report.interactions.stonecutting;
    assert.ok(gaps(images).length);
});
