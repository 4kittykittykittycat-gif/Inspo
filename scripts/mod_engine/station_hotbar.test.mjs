import test from "node:test";
import assert from "node:assert/strict";
import {readStations} from "./stations.mjs";
import {emptyRepair,hotbarEvidence,hotbarQueries} from "./station_hotbar.mjs";

const block="test:bench",variant="test:worn",screen="RepairScreen";
const hotbar={slot:1,cost:1,variant};
const plan={block,screen,inputs:[{index:0,item:"test:tool",damage:180},{index:1,item:"test:iron"}],
    result:{index:2,item:"test:tool",repair:true,hotbar}};
const tool={id:"test:tool",damage:180,count:1,max:1},material={id:"test:iron",damage:0,count:1,max:64};
const output={...tool,damage:118},source={index:2,...output};
const reply=n=>"1.0 [log] [CHAT] Test "+(n===true?"passed":n?"passed. Count: "+n:"failed");
function sample(next=block) {
    const station=readStations([plan])[0],at=[10,250,5];
    const menu=paid=>({name:screen,levels:25-(+paid),carried:null,slots:[
        ...[tool,material,output].map((stack,index)=>({player:false,index,point:[index+10,30],stack:paid?null:stack})),
        ...Array.from({length:36},(_,slot)=>({player:true,index:slot+3,slot,
            stack:slot===0?{id:"test:other",count:4}:slot===1 && paid?output:null}))
    ]});
    const r={...station,at,restored:[{index:0,...tool},{index:1,...material},source]};
    const proof=paid=>{
        const {checks}=hotbarQueries(r,25,118,paid?next:block,paid);
        return {checks,replies:[1,true,+paid,+paid,0].map(reply)};
    };
    r.hotbar={before:menu(false),after:menu(true),point:[12,30],action:"close",pickup:output,hovered:2,block:next,
        initial:proof(false),confirm:proof(true),recheck:{info:{name:screen},hit:{target:at}}};
    return r;
}

test("a repair must leave a single explicit empty server list",()=>{
    assert.ok(emptyRepair("{Items: [], components: {}}"));
    assert.ok(emptyRepair("{id: \"example:tool\", Items:[ ]}"));
    for (const value of ["{Items:[{}]}","{OtherItems: []}","{Items: [], Items: []}","{}",undefined])
        assert.equal(emptyRepair(value),false);
});

test("a repair pickup requires a single repair and an explicit cost and destination",()=>{
    const read=(fields={},result={})=>readStations([{...plan,result:{...plan.result,hotbar:{...hotbar,...fields},...result}}]);
    assert.deepEqual(read()[0].result.hotbar,hotbar);
    assert.equal(read({slot:8})[0].result.hotbar.slot,8);
    for (const change of [{slot:9},{slot:-1},{slot:0.5},{cost:0},{cost:31},{variant:block},{variant:"test:no space"},{free:true}])
        assert.throws(()=>read(change));
    for (const change of [{count:2},{repair:false},{hotbar:null}]) assert.throws(()=>read({},change));
});

test("checked hotbar repair survives station replacement without accepting a different destination",()=>{
    for (const next of [block,variant]) {
        const r=sample(next);
        assert.equal(hotbarEvidence(r,source),true);
        r.hotbar.action="closed";
        r.hotbar.pickup=null;
        assert.equal(hotbarEvidence(r,source),true);
        assert.deepEqual(r.hotbar.confirm.checks,["entity @s[gamemode=survival,level=24]",
            "block 10 250 5 "+next,"items entity @s hotbar.1 test:tool[minecraft:damage=118]",
            "items entity @s container.* test:tool","items entity @s container.* test:iron"]);
    }
});

test("the whole transaction fails on a wrong client state, input, cost, target or server receipt",()=>{
    for (const change of [
        h=>h.before.carried=tool,h=>h.after.carried=output,h=>h.before.slots[9].stack=material,
        h=>h.after.slots[4].stack=null,h=>h.after.slots[4].stack={...output,damage:117},
        h=>h.after.slots[3].stack=null,h=>h.after.slots[9].stack=output,h=>h.after.slots[1].stack=material,
        h=>h.after.slots.pop(),h=>h.after.slots[4].slot=0,h=>h.after.slots.shift(),
        h=>h.before.slots[2].point=[1,2],h=>h.action="click",h=>h.pickup=tool,h=>h.action="closed",h=>h.hovered=1,h=>h.after.levels=25,
        h=>h.recheck.info.name="OtherScreen",h=>h.recheck.hit.target=[1,2,3],h=>h.block="test:unrelated",
        h=>h.initial.replies[2]=reply(1),h=>h.initial.checks.reverse(),h=>h.confirm.replies[0]=reply(0),
        h=>h.confirm.replies[2]=reply(2),h=>h.confirm.replies[3]=reply(0),h=>h.confirm.replies[4]=reply(1)
    ]) {
        const r=structuredClone(sample());
        change(r.hotbar);
        assert.equal(hotbarEvidence(r,source),false,String(change));
    }
});
