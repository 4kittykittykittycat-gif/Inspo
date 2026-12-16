import assert from "node:assert/strict";
import test from "node:test";
import {readPasture,passengerEvidence,herdEvidence,attackConditions} from "./pasture.mjs";
import {inspectActions} from "./action_evidence.mjs";
import {queryGroup} from "./feature_checks.mjs";

const uuid=i=>"ffffffff-0000-0000-1111-ffff0000000"+i;
const player=uuid(1),cart=uuid(2),rider=uuid(3);
const pose=shift=>({side:"server",type:"POSE",tick:shift?100:80,item:"minecraft:air",
    shift,crouch:shift,dimension:"minecraft:overworld",hand:"MAIN_HAND",at:[0,220,1]});
const state=passenger=>({cart:true,rider:true,passenger,view:{player,target:cart,mounted:null,entities:[
    {id:cart,kind:"minecraft:minecart",alive:true},
    {id:rider,kind:"minecraft:chicken",health:4,alive:true,vehicle:passenger?cart:null}]}});
const ride=()=>({platform:[0,220,1],survival:true,cart,rider,player,plain:pose(false),shift:pose(true),
    initial:state(true),control:state(true),released:state(false),restored:state(false),
    disconnected:true,world:"New World",reopened:true});
const result=ok=>"[CHAT] Test "+(ok?"passed. Count: 1":"failed");
const group=expected=>({conditions:attackConditions(player),replies:expected.map(result)});
const scene=moved=>({mounted:null,target:uuid(4),player,entities:[
    {id:uuid(4),kind:"minecraft:sheep",position:[.5,204,3.75],health:moved?7:8,alive:true},
    {id:uuid(5),kind:"minecraft:sheep",position:[moved?5:3,204,3],health:8,alive:true},
    {id:uuid(6),kind:"minecraft:cow",position:[-3,204,3],health:10,alive:true}]});
const alarm=()=>({platform:[0,204,1],survival:true,player,grass:true,unbroken:true,plain:true,blockHits:0,
    aim:{target:[0,204,2]},target:uuid(4),initial:scene(false),final:scene(true),
    before:group([0,0,0,0,0,0,1,1]),after:group([1,1,1,0,0,1,1,1])});

test("a crouched cart interaction releases the original rider and persists",()=>{
    assert.equal(passengerEvidence(ride()),true);
    for (const fail of [r=>r.rider=cart,r=>r.plain.shift=true,r=>r.shift.tick=70,r=>r.initial.view.target=null,
        r=>r.shift.at[0]++,r=>r.released.passenger=true,r=>r.control.view.mounted=cart,
        r=>r.control.view.entities[1].vehicle=null,r=>r.released.view.entities.pop(),
        r=>r.restored.view.entities[1].id=uuid(7),r=>r.restored.cart=false,r=>r.reopened=false]) {
        const r=ride();fail(r);assert.equal(passengerEvidence(r),false);
    }
});

test("alarm propagation needs an intact plant, one direct hit, matching indirect attacker and movement",()=>{
    assert.equal(herdEvidence(alarm()),true);
    for (const fail of [r=>r.aim.target[2]++,r=>r.blockHits++,r=>r.unbroken=false,r=>r.initial.entities[0].position[2]-=1,
        r=>r.target=uuid(5),r=>r.initial.entities[1].health--,r=>r.final.entities[1].health--,
        r=>r.final.entities[1].position[0]=3,r=>r.final.entities[0].id=uuid(3),
        r=>r.before.replies[2]=result(1),r=>r.after.replies[2]=result(0),r=>r.after.replies[3]=result(1),
        r=>r.after.replies[4]=result(1),r=>r.after.conditions[2]=r.after.conditions[0],
        r=>r.after.replies[2]="[CHAT] Test passed. Count: 2",r=>r.after.replies.pop()]) {
        const r=alarm();fail(r);assert.equal(herdEvidence(r),false);
    }
});

test("only bounded UUID predicates can use a typed array in an attack query",async()=>{
    assert.throws(()=>attackConditions(player+"x"));
    const conditions=attackConditions(player);
    assert.equal(conditions[2],"entity @e[tag=probe_second,nbt={last_hurt_by_mob:[I;-1,0,286392319,1]}]");
    const log=[];
    const d={log,send:async cmds=>{assert.equal(cmds.length,8);log.push(...cmds.map(()=>result(1)));},
        waitLog:async (re,t,s,from)=>from};
    assert.equal((await queryGroup(d,conditions,1000)).length,8);
    for (const c of [conditions[0]+" run say hello",conditions[2].replace("I;","L;"),
        conditions[0].replace("I;","I;1,"),conditions[3].replace("player","other")])
        await assert.rejects(()=>queryGroup(d,[c],1000),/Invalid server query/);
});

test("a compact pasture review demands every screenshot and both declared trials",()=>{
    const spec=readPasture({passenger:true,herd:true});
    for (const bad of [{},[],null,{herd:false},{test:true}]) assert.throws(()=>readPasture(bad));
    const report={name:"p",check:{pasture:spec},interactions:{pasture:{passenger:ride(),herd:alarm()}}};
    const shots=["initial","control","released","pause","saved","world-list","reopened","restored"]
        .map(k=>"p-passenger-"+k+".jpg").concat(["grass","before","after"].map(k=>"p-herd-"+k+".jpg"));
    const gaps=()=>inspectActions(report,shots).pasture[0].gaps;
    assert.deepEqual(gaps(),[]);
    shots.pop();assert.deepEqual(gaps(),["p-herd-after.jpg"]);
    delete report.interactions.pasture.herd;
    assert.ok(gaps().length>1);
});
