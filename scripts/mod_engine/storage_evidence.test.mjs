import test from "node:test";
import assert from "node:assert/strict";
import {actionProblems} from "./action_evidence.mjs";
import {queryGroup} from "./feature_checks.mjs";
import {drawerItem,storageCounts,storageSnapshot} from "./face_storage.mjs";

const pass="[CHAT] Test passed",fail="[CHAT] Test failed",qty=n=>n ? pass+". Count: "+n:fail;
const h=(target,face="NORTH")=>({target,face,layers:true});
const reload={platform:[0,220,0],disconnected:true,reopened:true,world:"One"};
const saved=["pause","saved","world-list","reopened"];
const offer=(a,b)=>({cost:{id:"minecraft:"+a},result:{id:"minecraft:"+b}});
const emerald=offer("stick","emerald"),crystal=offer("prismarine_crystals","stick");

test("storage avoids both the price and proceeds of every possible turn of a merchant",()=>{
    assert.equal(drawerItem(),"minecraft:emerald");
    assert.equal(drawerItem({offers:[emerald]}),"minecraft:prismarine_crystals");
    assert.equal(drawerItem({offers:[emerald,crystal]}),"minecraft:raw_copper");
    assert.throws(()=>drawerItem({offers:[emerald,crystal,offer("stick","raw_copper")]}),/independent/);
});

test("one ordered inventory snapshot includes loaded blocks and all independent counts",async()=>{
    const log=[],calls=[];
    const expected=[qty(1),pass,pass,pass,qty(7),fail];
    const query=conditions=>queryGroup({log,send:async commands=>{
        calls.push(commands);
        log.push(...expected);
    },waitLog:async(pattern,timeout,condition,mark)=>log.findIndex((s,i)=>i>=mark&&pattern.test(s))},conditions,2000);
    const count=["block -1 221 2 container.* minecraft:amethyst_shard","entity @s container.* minecraft:amethyst_shard"];
    const result=await storageSnapshot({query},[[[0,221,1],"test:terminal"],[[0,221,2],"test:link"],
        [[-1,221,2],"minecraft:chest"]],count);
    assert.equal(calls.length,1);
    assert.equal(calls[0].length,6);
    assert.deepEqual(calls[0].slice(-2),count.map(s=>"/execute if items "+s));
    assert.deepEqual(result,{counts:[7,0],replies:expected});
    for(const change of [a=>a.pop(),a=>a.push(pass),a=>a[0]=qty(2),a=>a[3]=fail,
        a=>a[5]=pass,a=>a[5]=qty(3)+" extra",a=>a[5]="Test failed"]) {
        const copy=expected.slice();
        change(copy);
        assert.throws(()=>storageCounts(copy,3,2),undefined,String(change));
    }
    for(const slot of ["*x","1*","54","* run say unexpected"])
        await assert.rejects(query(["items block 0 0 0 container."+slot+" minecraft:stick"]),/Invalid/);
});

function tamper(check,interactions,shots,name,changes) {
    const gaps=(data,files=shots)=>actionProblems({name:"test",check,interactions:{[name]:data}},files);
    assert.deepEqual(gaps(interactions),[]);
    assert.deepEqual(gaps(interactions,shots.slice(1)),[name+" evidence"]);
    for(const change of changes) {
        const copy=structuredClone(interactions);
        change(copy);
        assert.deepEqual(gaps(copy),[name+" evidence"],String(change));
    }
}

test("require all three withdrawals, the restored prototype, server totals and exact face",()=>{
    const block="example:drawer",item=drawerItem(),at=[0,220,1];
    const entry=stored=>({hit:h(at),stored,carried:3-stored,
        nbt:stored?'{Drawers:[{Item:{id:"'+item+'", count:1}, Count:'+stored+'}]}':'{Drawers:[{}]}',
        replies:[qty(1),pass,qty(3-stored)]});
    const result={...reload,at,block,item,quantity:3,before:1,floor:h([0,219,1],"UP"),placed:true,target:h(at),
        deposit:entry(3),restored:entry(3),reloadedTarget:h(at),withdrawals:[2,1,0].map(entry)};
    const shots=["empty","stored","restored","withdrawn",...saved].map(k=>"test-face-"+k+".jpg");
    tamper({faceBlock:block,faceItem:item,storageReplies:true},result,shots,"faceStorage",[
        r=>r.withdrawals.pop(),r=>r.withdrawals[0].hit.face="SOUTH",r=>r.reloadedTarget.target=[1,220,1],
        r=>r.restored.carried=1,r=>r.deposit.nbt="{}",r=>r.withdrawals[2].nbt=r.deposit.nbt,
        r=>r.restored.replies[2]=qty(1),r=>delete r.restored.replies,r=>r.withdrawals[1].replies.reverse()
    ]);
});

test("a terminal needs the same link, identity and inventory on rejoin plus actual cursor transfers",()=>{
    const spec={screen:"StorageScreen",block:"test:terminal",connector:"test:link",cell:[5,4]};
    const item="minecraft:amethyst_shard",at=[0,220,1],link=[0,220,2];
    const inventory=n=>({inChest:n,inPlayer:7-n,replies:[qty(1),pass,pass,pass,qty(n),qty(7-n)]});
    const stack={id:item,count:7};
    const slot=held=>({player:true,point:[44,14],slot:10,index:1,stack:held?stack:null});
    const trial=taking=>({hit:h(at),menu:{name:spec.screen},cell:[10,8],slot:slot(!taking),after:slot(taking),
        carried:stack,inventory:inventory(taking?0:7)});
    const result={...reload,item,quantity:7,terminal:at,link,chest:[1,220,2],mount:h(link),initial:inventory(0),
        restored:inventory(7),deposit:trial(false),withdraw:trial(true)};
    const shots=[...saved,...["withdraw","deposit"].flatMap(t=>["network","open","transferred"].map(k=>t+"-"+k))]
        .map(k=>"test-terminal-"+k+".jpg");
    tamper({terminal:spec,storageReplies:true},result,shots,"terminal",[
        r=>r.link=[2,3,4],r=>r.deposit.carried={id:item,count:6},r=>r.withdraw.after.slot++,
        r=>r.withdraw.slot.stack=stack,r=>r.restored.replies[1]=fail,r=>r.withdraw.inventory.inChest++,
        r=>r.deposit.inventory.replies.pop(),r=>delete r.withdraw,r=>r.reopened=false
    ]);
});
