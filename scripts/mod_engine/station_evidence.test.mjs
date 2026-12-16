import test from "node:test";
import assert from "node:assert/strict";
import {inspectActions,briefActions} from "./action_evidence.mjs";
import {stationReceipts} from "./station_evidence.mjs";

const material="example:coin",container="example:safe";
const stack={index:0,id:material,count:128,damage:0,max:64};
const spec={block:container,screen:"SafeScreen",inputs:[0,1].map(()=>({
    index:0,item:material,count:64,damage:0
}))};
const screen=()=>({info:{name:"SafeScreen"},hit:{target:[0,220,1]}});
const saved='{Items:[{id:"example:coin"}]}';
const entry=()=>({...structuredClone(spec),at:[0,220,1],
    floor:{target:[0,219,1],face:"UP"},mesh:{layers:true},open:screen(),reopen:screen(),
    loaded:[{...stack}],stored:saved,persisted:saved,restored:[{...stack}],empty:"{Items:[]}",
    transfers:[{index:0,item:material,damage:0,pickup:{left:0,carried:128},
        deposits:[{left:0,carried:64,amount:64,slot:13},{left:0,carried:0,amount:64,slot:14}]}],
    received:[13,14].map(slot=>({slot,amount:64,item:material,damage:0}))});
const shots=["loaded","closed","restored","taken"].map(k=>"proof-station-1-"+k+".jpg");
const packet=(s,images=shots)=>{
    const stations={platform:[0,220,0],entries:[s],world:"One",disconnected:true,reopened:true};
    return inspectActions({name:"proof",check:{stations:[spec]},interactions:{stations}},images);
};

test("verify both deposits and all server receipts for a stack larger than a player slot",()=>{
    const s=entry(),r=packet(s);
    assert.deepEqual(r.stations[0].gaps,[]);
    assert.deepEqual(r.stations[0].slots,[[13,64],[14,64]]);
    assert.equal(stationReceipts([stack],s.transfers,s.received),true);
    const second=structuredClone(s.transfers[0]);
    second.deposits.shift();
    second.pickup.carried=64;
    const first=structuredClone(second);
    first.pickup.left=64;
    first.deposits[0].left=64;
    first.deposits[0].slot=13;
    assert.equal(stationReceipts([stack],[first,second],s.received),true);
    assert.equal(stationReceipts([stack],[second,first],s.received),false);
    assert.equal(stationReceipts([{...stack,max:63}],s.transfers,s.received),false);
});

test("the compact station review keeps changed, stale, incomplete and duplicated evidence visible",()=>{
    const summarize=r=>briefActions({...r,attempt:{build:"test",status:"review",slugs:["test"],elapsedMs:1}});
    for (const fault of [s=>s.inputs[0].item="example:other",s=>s.floor.target[1]++,
        s=>s.mesh.layers=false,s=>s.reopen.hit.target[0]++,s=>s.open.info.name="Other",
        s=>s.loaded[0].count--,s=>s.restored[0].damage++,s=>delete s.restored,
        s=>s.persisted="{}",s=>s.empty=s.stored,s=>s.received.pop(),s=>s.transfers[0].pickup.left++,
        s=>s.transfers[0].deposits[0].amount--,s=>s.received[0].slot=14,
        s=>s.transfers[0].deposits[0].carried--,s=>s.transfers[0].deposits[0].left++,
        s=>s.transfers[0].deposits[0].slot=s.received[0].slot=14,
        s=>s.transfers[0].deposits[1].slot=s.received[1].slot=36]) {
        const s=entry();fault(s);
        const brief=summarize(packet(s));
        assert.ok(brief.gaps>0,String(fault));
        assert.equal(brief.firstGap.name,"stations");
    }
    assert.equal(summarize(packet(entry(),shots.slice(1))).firstGap.gap,shots[0]);
    assert.equal(summarize(packet(entry())).gaps,0);
});
