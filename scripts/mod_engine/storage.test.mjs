import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {screenProbe} from "./screen_probe.mjs";
import {wheelSlots,wheelTransfer} from "./storage.mjs";

const item = "test:gem";
function menu(stored) {
    return {slots:[
        {index:0,player:false,stack:stored ? {id:item,count:stored} : null},
        {index:5,player:true,stack:{id:item,count:3-stored},point:[120,340]},
        {index:6,player:true,stack:{id:"test:second",count:1}}
    ]};
}

test("wheel evidence requires one split stack across inventories with an empty cursor",()=>{
    assert.deepEqual(wheelSlots(menu(1),item,5,3,1),{player:5,container:0,carried:2,stored:1});
    for (const bad of [menu(0),menu(2),{...menu(1),carried:{id:item,count:1}},null])
        assert.equal(wheelSlots(bad,item,5,3,1),null);
    const same = menu(1);
    same.slots[0].player = true;
    assert.equal(wheelSlots(same,item,5,3,1),null);
    const extra = menu(1);
    extra.slots[2].stack.id = item;
    assert.equal(wheelSlots(extra,item,5,3,1),null);
    assert.equal(wheelSlots(menu(0),item,6,3,0),null);
});

test("one wheel step each way targets the player's stack and closes the screen for server checks",async()=>{
    let stored = 0;
    const events = [];
    const driver = {
        ev:()=>menu(stored), inWorld:"world",
        wheel:(x,y,d)=>{ events.push([x,y,d]);stored+=d/100; },
        waitEv:expr=>expr==="world" ? true :
            vm.runInNewContext(expr.replace(`(${screenProbe})("slots")`,"current"),{current:menu(stored)}),
        shot:name=>events.push(name), key:k=>events.push(k)
    };
    assert.equal((await wheelTransfer(driver,item,3,false)).stored,1);
    assert.equal((await wheelTransfer(driver,item,3,true)).stored,0);
    assert.deepEqual(events,[[120,340,100],"wheel-deposited","Escape",[120,340,-100],"wheel-withdrawn","Escape"]);
    await assert.rejects(wheelTransfer(driver,item,3,true),/Unexpected inventory/);
});
