import test from "node:test";
import assert from "node:assert/strict";
import {inspectActions} from "./inspect_actions.mjs";

test("the input plan determines the order, outputs, costs, pairs and required images",()=>{
    const output="test:blocks",recipe={grid:[null,"test:a"],output,count:4,table:true,place:true,pair:true};
    const r={...recipe,before:3,after:7,afterUse:6,placed:true,removed:true,
        conversion:{expected:"test:bench",server:true},menu:{name:"CraftingScreen"},
        ingredientChecks:{conditions:["items entity @s inventory.1 test:a"],replies:["[CHAT] Test passed. Count: 1"]},
        preview:{id:output,count:4},received:{id:output,count:4},
        ingredients:[{index:2,id:"test:a",count:1}],floorHit:{target:[2,9,1],face:"UP"},
        blockHit:{target:[2,10,1]},removalHit:{target:[2,10,1]},
        neighbor:{at:[3,10,1],hit:{target:[3,10,1]},remaining:5,removed:true,removalHit:{target:[3,10,1]}}};
    const shots=["title","workbench-converted","recipe-1","crafted-1","built-1","pair-1","single-1","removed-1"]
        .map(s=>"demo-"+s+".jpg");
    const check={recipes:[recipe,recipe],workbenchConversion:"test:bench"};
    const inspect=(change,files=shots)=>inspectActions({name:"demo",check,interactions:{recipes:[{...r,...change}]}},files);
    const report=inspect();
    assert.deepEqual(report.otherImages,["demo-title.jpg"]);
    assert.deepEqual(report.recipes[0].inventory,[3,7,6,5]);
    assert.deepEqual(report.recipes[0].gaps,[]);
    assert.deepEqual(report.recipes[1].gaps,["not reached"]);
    for (const change of [{output:"test:other"},{menu:null},{conversion:{expected:"test:bench",server:false}},
        {after:8},{preview:{id:output,count:1}},{received:{}},{ingredients:[]},{ingredientChecks:{}},
        {floorHit:{target:[1,9,1],face:"UP"}},{afterUse:4},{neighbor:{...r.neighbor,remaining:6}},
        {neighbor:{...r.neighbor,removed:false}},{removalHit:null},{removed:false}])
        assert.ok(inspect(change).recipes[0].gaps.length);
    assert.deepEqual(inspect({},shots.slice(0,-1)).recipes[0].gaps,["demo-removed-1.jpg"]);
    const extra=inspectActions({name:"demo",check:{},interactions:{recipes:[r]}},shots);
    assert.deepEqual(extra.recipes[0].gaps,["unexpected observation"]);
    assert.equal(report.targets,undefined);
});

test("an incomplete or conflicting action remains visible with all other images",()=>{
    const food={grid:["a:dough"],output:"a:bread",count:1,eat:true};
    const use={...food,before:0,after:1,remaining:0,foodBefore:4,foodAfter:4};
    const report={name:"k",check:{recipes:[food]},interactions:{recipes:[use]}};
    const notes=inspectActions(report,["k-ate-1.jpg","k-ate-11.jpg","k-armor-1.jpg"]);
    assert.ok(notes.recipes[0].gaps.includes("consumption and hunger"));
    assert.deepEqual(notes.recipes[0].images,["k-ate-1.jpg"]);
    assert.deepEqual(notes.otherImages,["k-ate-11.jpg","k-armor-1.jpg"]);
});

test("animals require the same variant, motion, UUID and confirmed pen on reload",()=>{
    const variant={component:"a:color",id:"a:green"};
    const input={type:"a:mob",egg:"a:egg",variant,water:true};
    const first={uuid:"00000000-0000-4000-b000-000000000000",id:input.type,alive:true,health:10,
        renderer:"Render",entity:"Mob",walk:0,position:[1,0,0],ticks:20,variant:variant.id,targeted:true};
    const named={...first,name:"Visitor1",ticks:30};
    const saved={named:true,floor:true,uuid:true,variant:true,water:true,
        active:{entities:true,clientLoaded:true,spectator:false,status:"ENTITY_TICKING"}};
    const cost={before:2,after:1};
    const r={...input,label:named.name,first,next:{...first,ticks:28},aim:first,tagTarget:first,
        named,spawn:true,eggCost:cost,tagCost:cost,restored:named,restoredAim:named,serverVariant:true,
        beforeSave:saved,afterSave:saved,motion:{moved:{...named,ticks:42,walk:1,position:[1,0,1]},server:true}};
    const shots=["","-moved","-restored","-named"].map(s=>"test-animal-1"+s+".jpg");
    const check={entities:[{...input,walk:true}],waitTicking:true};
    const inspect=change=>inspectActions({name:"test",check,interactions:{entities:{animals:[{...r,...change}]}}},
        shots).animals[0].gaps;
    assert.deepEqual(inspect({}),[]);
    for (const change of [{label:"Visitor2"},{tagCost:{before:2,after:2}},{walk:false},{motion:undefined},
        {motion:{...r.motion,server:false}},{motion:{server:true,moved:{...r.motion.moved,position:[1,0,0]}}},
        {restored:{...named,variant:"a:red"}},{restored:{...named,uuid:first.uuid.replace("4","9")}},
        {afterSave:{...saved,active:null}},{beforeSave:{...saved,variant:false}},
        {serverVariant:false},{next:first},{named:undefined},{tagTarget:null}]) assert.ok(inspect(change).length);
});
