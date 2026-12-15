import {test} from "node:test";
import assert from "node:assert/strict";
import {readEntities} from "./animals.mjs";
import {mealEvidence,mealPlan,heldMeal} from "./food.mjs";
import {inspectActions} from "./action_evidence.mjs";

const spec={container:"minecraft:bowl",output:"minecraft:suspicious_stew",
    stew:{effect:"example:rested",duration:120}};
const data={type:"example:visitor",meal:spec};

function saved() {
    const r={output:spec.output,remaining:0,foodBefore:9,foodAfter:15,
        beforeUse:{item:spec.output,gameTime:3,food:9,using:false,remaining:0},
        duringUse:{item:spec.output,gameTime:4,using:true,remaining:23},
        afterUse:{item:spec.container,gameTime:36,food:15,using:false,remaining:0}};
    for (const k of ["ready","filled","returned"]) {
        const {checks,counts,client}=mealPlan(spec,k);
        r[k]={checks,client:structuredClone(client),replies:counts.map(n=>"server [CHAT] Test "+(n?"passed. Count: "+n:"failed"))};
    }
    return r;
}

test("container and single serving use the exact effect and tick duration",()=>{
    assert.deepEqual(readEntities([data])[0].meal,spec);
    const filled=mealPlan(spec,"filled");
    assert.deepEqual(filled.counts,[1,1,0,1]);
    assert.equal(filled.checks[1],'items entity @s weapon.mainhand minecraft:suspicious_stew[minecraft:suspicious_stew_effects=[{id:"example:rested",duration:120}]]');
    const plain={container:"example:cup",output:"example:soup"};
    assert.deepEqual(mealPlan(plain,"filled").client,{id:plain.output,count:1});
    for (const meal of [null,{}, {...spec,extra:true},{...spec,container:spec.output},
            {...spec,output:"example:food 2"},{...spec,stew:null},
            ...[0,-1,1.5,2147483648].map(duration=>({...spec,stew:{...spec.stew,duration}})),
            {...spec,stew:{...spec.stew,effect:'foo:bar"]'}}]) {
        assert.throws(()=>readEntities([{type:data.type,meal}]),/animal meal/);
    }
});

test("resolve the effect and duration through the client's holder and registry key",()=>{
    const effect={identifier:{toString:()=>spec.stew.effect}};
    const stew={effects:[{effect:{unwrapKey:{get:effect}},duration:120}]};
    const stack={isEmpty:false,getItem:{toString:()=>spec.output},getCount:1,get:stew};
    const rt={
        invokeStatic(){return {};},getField(){return {getMainHandItem:stack};},
        getStatic(o,n){assert.equal(n,"SUSPICIOUS_STEW_EFFECTS");return "type";},
        invokeVirtual(o,n,d,args){if(n==="get" && o===stack) assert.deepEqual(args,["type"]);
            return n==="toString"?o.toString():o[n];},
        invokeInterface(o,c,n,d,args){return n==="size"?o.length:n==="get"?o[args[0]]:o[n];}
    };
    assert.deepEqual(heldMeal(rt),{id:spec.output,count:1,stew:spec.stew});
    stew.effects.push(stew.effects[0]);
    assert.throws(()=>heldMeal(rt),/single food effect/);
    stack.get=null;
    assert.deepEqual(heldMeal(rt),{id:spec.output,count:1});
});

test("reject duplicate food, a wrong hand, a stale effect or a missing use animation",()=>{
    assert.ok(mealEvidence(spec,saved()));
    for (const edit of [
        r=>r.filled.checks.splice(1,1),r=>r.ready.replies[3]="[CHAT] Test passed. Count: 1",
        r=>r.filled.replies[3]="[CHAT] Test passed. Count: 2",r=>r.filled.replies.reverse(),
        r=>r.ready.client.id=spec.output,r=>r.filled.client.count=2,r=>delete r.filled.client.stew,
        r=>r.filled.client.stew.duration++,r=>r.filled.client.stew.effect="example:wrong",
        r=>r.returned.replies.pop(),r=>r.returned.client.id=spec.output,
        r=>r.remaining=1,r=>delete r.duringUse,r=>r.duringUse.gameTime=36,
        r=>r.duringUse.gameTime=3,r=>r.duringUse.remaining=0,r=>r.afterUse.using=true,
        r=>r.duringUse.using=false,r=>r.beforeUse.item=spec.container,r=>r.afterUse.item="minecraft:air",
        r=>r.foodAfter=r.afterUse.food=r.foodBefore
    ]) {
        const r=saved();
        edit(r);
        assert.equal(mealEvidence(spec,r),false,String(edit));
    }
});

test("the meal must come from the restored animal and all four photos must remain",()=>{
    const [plan]=readEntities([data]);
    const mob={alive:true,health:10,entity:"Visitor",renderer:"Renderer",walk:0,targeted:true,ticks:23,
        id:plan.type,name:"Visitor1",uuid:"28fe1395-a5a4-40a3-bba1-4173cf7397f4"};
    const one={before:1,after:0},pen={named:true,uuid:true,floor:true};
    const row={...plan,label:mob.name,spawn:true,eggCost:one,tagCost:one,first:{...mob,ticks:4},next:mob,aim:mob,tagTarget:mob,
        named:mob,namedAim:mob,restored:mob,restoredAim:mob,mealTarget:{...mob},mealUse:saved(),beforeSave:pen,afterSave:pen};
    const group={animals:[row],world:"save",disconnected:true,reopened:true};
    const report={name:"demo",check:{entities:[plan],cameraArrivals:true},interactions:{entities:group}};
    const shots=["animal-1","animal-1-named","animal-1-restored","filled-animal-1","hungry-animal-1",
        "eating-animal-1","ate-animal-1"].map(s=>"demo-"+s+".jpg");
    const check=()=>inspectActions(report,shots).animals[0].gaps;
    assert.deepEqual(check(),[]);
    for (const [key,value] of [["targeted",false],["ticks",0],["name","Other"],["uuid","18fe1395-a5a4-40a3-bba1-4173cf7397f4"]]) {
        row.mealTarget={...mob,[key]:value};
        assert.ok(check().length,key);
    }
    row.mealTarget=mob;
    group.reopened=false;
    assert.ok(check().length);
    group.reopened=true;
    for (let i=0;i<4;i++) {
        const name=shots.pop();
        assert.ok(check().includes(name));
    }
});
