import {readFileSync} from "node:fs";
import test from "node:test";
import assert from "node:assert/strict";
import {readSmithing,smithView,smithState,smithSteps,smithQueries,smithingEvidence} from "./smithing.mjs";
import {querySeries} from "./feature_checks.mjs";
import {inspectActions} from "./action_evidence.mjs";

const spec=readSmithing(JSON.parse(readFileSync(new URL("./cases/glow.json",import.meta.url))));
const base={id:spec.base,count:1},ink={id:spec.addition,count:1},lit={...base,flag:true};
const reply=n=>"[CHAT] Test "+(n===true?"passed":n?"passed. Count: "+n:"failed");

test("run every smithing check through the browser query path, including the saved flag",async()=>{
    const netherite={base:"a:chest",addition:"a:ingot",template:"a:pattern",output:"a:upgraded",slot:"chest"};
    for (const trial of [spec,netherite]) for (const stage of ["initial","crafted","equipped","restored","removed"]) {
        const {checks,counts}=smithQueries(trial,[8,220,-9],stage);
        const sent=[],log=[];
        const results=await querySeries({log,send:async commands=>{
            assert.ok(commands.length<=9);
            const start=log.length;
            sent.push(...commands);
            log.push(...counts.slice(start,start+commands.length).map(reply));
        },waitLog:async (pattern,left,condition,index)=>index},checks,30000);
        assert.ok(checks.length>9);
        assert.deepEqual(sent,checks.map(c=>"/execute if "+c));
        assert.deepEqual(results,counts.map(reply));
    }
    assert.throws(()=>readSmithing({...spec,flag:"example:"+"a".repeat(220)}),/Invalid server query/);
});

test("require a distinct output or a precise flag, and safe item predicates",()=>{
    const {flag,...unchanged}=spec;
    const netherite={base:"a:chest",addition:"a:ingot",template:"a:pattern",output:"a:upgraded",slot:"chest"};
    assert.deepEqual(readSmithing(netherite),netherite);
    const steps=smithSteps(netherite,"forge");
    assert.deepEqual(steps.map(s=>s.click),[undefined,2,4,0,5,1,6,7,3]);
    assert.deepEqual(steps[6].state.slice(4).map(v=>v.id),["a:pattern","a:chest","a:ingot","a:upgraded"]);
    assert.ok(steps[7].state.every(s=>s===null));
    for (const bad of [unchanged,{...spec,flag:'"bad"'},{...spec,addition:spec.base},
        {...spec,template:"minecraft:air"},{...spec,slot:"offhand"},{...spec,extra:true}])
        assert.throws(()=>readSmithing(bad));
});

function record(state,cursor,forge=true) {
    const slots=state.map((stack,i)=>{
        const player=!forge || i<4;
        const index=forge ? player ? 22+i : i-4 : i===0 ? 30 : 6;
        return {player,slot:forge ? player ? 27+i : i-4 : i===0 ? 30 : 38,index,stack,point:[index+30,50]};
    });
    return smithView({slots:slots.reverse(),carried:cursor},forge?null:1);
}

function sample() {
    const raw=[base,ink,null,null,null,null,null,null];
    const blank=Array(8).fill(null);
    const forge=[
        record(raw,null),
        record([null,ink,...blank.slice(2)],base),
        record([null,ink,null,null,null,base,null,null],null),
        record([null,null,null,null,null,base,null,null],ink),
        record([null,null,null,null,null,base,ink,lit],null),
        record(blank,lit),
        record([null,null,null,lit,null,null,null,null],null)
    ];
    const equip=[record([lit,null],null,false),record([null,null],lit,false),record([null,lit],null,false)];
    const check=(stage,counts)=>({checks:smithQueries(spec,[10,220,-6],stage).checks,replies:counts.map(reply)});
    const crafted=[1,true,0,0,0,0,1,0,1,1],equipped=[1,true,0,0,0,0,0,1,0,0];
    return structuredClone({platform:[10,220,-5],hit:{target:[10,220,-6]},screen:"SmithingScreen",
        initial:check("initial",[1,true,1,1,1,0,0,0,1,0]),forge,equip,remove:equip.slice().reverse(),
        crafted:check("crafted",crafted),equipped:check("equipped",equipped),restored:check("restored",equipped),
        removed:check("removed",crafted),disconnected:true,reopened:true,world:"Test",
        view:"THIRD_PERSON_BACK",restoredView:"THIRD_PERSON_BACK",finalView:"FIRST_PERSON"});
}

test("observe every hand and slot transition, including the unchanged item ID",()=>{
    const run=sample();
    assert.ok(smithingEvidence(spec,run));
    assert.ok(run.restored.checks.includes('items entity @s armor.chest minecraft:elytra[minecraft:custom_data~{"elytratrims:glow":1b}]'));
    const read=Function("return ("+smithState+")")();
    assert.ok(read(run.forge[4],smithSteps(spec,"forge")[4]));
    assert.throws(()=>smithView({slots:[...run.forge[0].slots,run.forge[0].slots[1]]},null));
    for (const change of [
        r=>r.forge[0].slots[0].stack=lit,r=>r.forge[4].slots[7].stack=base,r=>r.forge[4].slots[5].stack=lit,
        r=>r.forge[5].slots[6].stack=ink,r=>r.forge[5].cursor=null,r=>r.forge.pop(),
        r=>r.forge[1].slots[1].point[0]++,r=>r.forge[2].slots[0].index=25,
        r=>r.equip[1].cursor=base,r=>r.remove[0].slots[1].stack=base,r=>r.remove[2].slots[0].stack.count++,
        r=>r.crafted.replies[4]=reply(1),r=>r.initial.replies[9]=reply(1),r=>r.removed.replies[8]=reply(2),
        r=>r.restored.checks[7]="items entity @s armor.chest *",r=>r.restored.replies[7]=reply(0),
        r=>r.reopened=false,r=>r.restoredView="FIRST_PERSON",r=>r.hit.target[0]++
    ]) {
        const r=sample();
        change(r);
        assert.equal(smithingEvidence(spec,r),false,String(change));
    }
});

test("audit each screenshot alongside the saved component",()=>{
    const smithing=sample(),report={name:"kit",check:{smithing:spec},interactions:{smithing}};
    const shots="preview forge equip worn pause saved world-list reopened restored inventory-restored remove"
        .split(" ").map(n=>"kit-smith-"+n+".jpg");
    const audit=()=>inspectActions(report,shots).smithing[0];
    assert.deepEqual(audit().gaps,[]);
    assert.equal(audit().images.length,11);
    const missing=shots.shift();
    assert.deepEqual(audit().gaps,[missing]);
    smithing.restored.replies[7]=reply(0);
    assert.equal(audit().gaps.length,2);
});

test("compare the same unmodified item from its input slot, then verify the decorated and restored views",()=>{
    const compare=readSmithing({...spec,compare:true});
    assert.throws(()=>readSmithing({...spec,compare:false}));
    assert.throws(()=>readSmithing({...spec,compare:true,output:"demo:other"}));
    const r=sample();
    r.try=structuredClone(r.equip);
    for (const step of r.try) {
        const input=step.slots[0];
        input.index=input.slot=27;
        for (const stack of [step.cursor,...step.slots.map(slot=>slot.stack)]) if (stack) delete stack.flag;
        assert.deepEqual(smithView({slots:step.slots,carried:step.cursor},1,true),step);
    }
    r.return=r.try.slice().reverse();
    r.controlView=r.view;
    r.control={checks:smithQueries(compare,[10,220,-6],"control").checks,
        replies:[1,true,0,1,1,0,0,1,0,0].map(reply)};
    assert.ok(r.control.checks.includes('items entity @s armor.chest minecraft:elytra[minecraft:custom_data~{"elytratrims:glow":1b}]'));
    r.returned=structuredClone(r.initial);
    const shots="preview try plain return forge equip worn pause saved world-list reopened restored inventory-restored remove"
        .split(" ").map(s=>"kit-smith-"+s+".jpg");
    const report={name:"kit",check:{smithing:compare},interactions:{smithing:r}};
    assert.equal(smithingEvidence(compare,r),true);
    assert.deepEqual(inspectActions(report,shots).smithing[0].gaps,[]);
    assert.deepEqual(inspectActions(report,shots.filter(s=>!s.includes("plain"))).smithing[0].gaps,["kit-smith-plain.jpg"]);
    for (const change of [s=>s.controlView="FIRST_PERSON",s=>s.control.replies[8]=reply(1),
        s=>s.try[1].cursor=lit,s=>s.try[0].slots[0].slot=30,s=>s.returned.replies[2]=reply(0),
        s=>s.return.pop(),s=>s.control.replies.pop()]) {
        const altered=structuredClone(r);
        change(altered);
        assert.equal(smithingEvidence(compare,altered),false,String(change));
    }
});
