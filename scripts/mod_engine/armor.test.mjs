import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {inputSlot,waitSlotClick} from "./inventory_moves.mjs";
import {armorValue,confirmArmor,equipmentPlan,readArmor,wearing,sharedArmorInputs} from "./armor.mjs";

const item="example:cap";
const head={slot:"head",item};
const made={output:item,outputSlot:21,before:0,after:1,received:{id:item,count:1}};
const crafted={...head,crafted:true};

test("shared armor leaves the hotbar free, preserves crafted origins and refuses occupied slots",()=>{
    const empty="[CHAT] Test failed",occupied="[CHAT] Test passed. Count: 1";
    const slots=Array(9).fill(empty);
    slots[7]=occupied;
    assert.deepEqual(sharedArmorInputs([head,crafted,head],[made],slots),[35,21,33]);
    assert.throws(()=>sharedArmorInputs([head,crafted],[{...made,outputSlot:35}],slots),/separate armor/);
    assert.throws(()=>sharedArmorInputs([head],[],slots.slice(1)),/slot scan/);
    assert.throws(()=>sharedArmorInputs([head],[],slots.with(0,"[CHAT] not loaded")),/slot scan/);
    assert.throws(()=>sharedArmorInputs([head],[],slots.fill(occupied)),/separate armor/);
});
const piece={...head,source:21};
const menu=()=>({carried:null,slots:[
    {index:5,slot:39,player:true,stack:null},
    {index:21,slot:21,player:true,stack:{id:item,count:1}},
    {index:0,slot:0,player:false,stack:{id:item,count:1}}
]});

test("only distinct survival armor parts with real item names are accepted",()=>{
    assert.deepEqual(readArmor([head]),[{...head,crafted:false}]);
    for(const data of [[],[head,head],null,[null],[{slot:"feet",item:"air"}],
        [{slot:"body",item}],[{...head,crafted:1}],[{...head,item:"example:cap 1"}],
        [{...head,armor:10}]]) assert.throws(()=>readArmor(data));
});

test("the exact output of a successful craft is required when requested",()=>{
    assert.equal(inputSlot(head,[],0),1);
    assert.equal(inputSlot(crafted,[made],0),21);
    for(const bad of [[],[made,made],[{...made,after:0}],[{...made,error:"no recipe"}],
        [{...made,outputSlot:5}],[{...made,received:{id:item,count:2}}],[{...made,received:null}]])
        assert.throws(()=>inputSlot(crafted,bad,0));
});

test("equipment clicks use the actual player source and matching armor slot",()=>{
    const equipped=menu();
    const {from,dest}=equipmentPlan(equipped,head,21);
    assert.equal(from.slot,21);
    assert.equal(dest.slot,39);
    assert.equal(wearing(equipped,[piece]),false);
    dest.stack=from.stack;
    assert.equal(wearing(equipped,[piece]),false);
    from.stack=null;
    assert.equal(wearing(equipped,[piece]),true);
    assert.throws(()=>equipmentPlan(equipped,head,21));
    assert.throws(()=>equipmentPlan(menu(),{slot:"feet",item},21));
    assert.throws(()=>equipmentPlan(menu(),head,0));
    assert.throws(()=>equipmentPlan({...menu(),carried:{id:item,count:1}},head,21));
    for(const change of [{player:false},{slot:0},{index:0}]) {
        const invalid=menu();
        Object.assign(invalid.slots[0],change);
        assert.throws(()=>equipmentPlan(invalid,head,21));
    }
});

test("check the cursor and both ends of an equipment transfer",async()=>{
    const {from,dest}=equipmentPlan(menu(),head,21);
    const cursor={carried:from.stack,slots:[{...from,stack:null},dest]};
    const worn={carried:null,slots:[{...from,stack:null},{...dest,stack:from.stack}]};
    const steps=[menu(),cursor,cursor,worn];
    for (const pickup of [true,false])
        await waitSlotClick(async()=>steps.shift(),async()=>{},from,dest,pickup);
    assert.equal(steps.length,0);
    for (const wrong of [{...cursor,slots:[dest]},{...cursor,carried:{id:"example:other",count:1}},
            {...worn,slots:[worn.slots[0],{...dest,stack:{id:item,count:2}}]}])
        await assert.rejects(waitSlotClick(async()=>wrong,async()=>{},from,dest,true),/slots changed|Unexpected stack/);
});

test("the browser reads the player's actual armor value",()=>{
    const player={},client={player};
    const r={invokeStatic:()=>client,getField:(o,c,k)=>o[k],invokeVirtual:(o,name,desc)=>{
        assert.equal(o,player);
        assert.equal(name,"getArmorValue");
        assert.equal(desc,"()I");
        return 11;
    }};
    assert.equal(runInNewContext("("+armorValue+")(r)",{r}),11);
});

test("server confirmation checks each equipped piece and a fresh armor score",async()=>{
    const commands=[];
    const driver={chat:async c=>commands.push(c),ask:async c=>!!commands.push(c)};
    assert.equal(await confirmArmor(driver,[head],3),3);
    assert.deepEqual(commands,["items entity @s armor.head example:cap",
        "/scoreboard players reset @s astraArmor",
        "/execute store result score @s astraArmor run attribute @s minecraft:armor get",
        "score @s astraArmor matches 3"]);
    for(const expected of ["items","score"]) {
        const ask=async condition=>!condition.startsWith(expected);
        await assert.rejects(confirmArmor({...driver,ask},[head],3));
    }
    await assert.rejects(confirmArmor(driver,[head],NaN));
});
