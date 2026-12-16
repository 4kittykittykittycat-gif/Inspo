import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {screenProbe} from "./screen_probe.mjs";
import {prepareStorage,wheelSlots,wheelTransfer} from "./storage.mjs";

test("cabinet controls do not collide with a previous terminal withdrawal",async()=>{
    const owned=new Map([["minecraft:amethyst_shard",7]]);
    const commands=[];
    const driver={
        count:async query=>owned.get(query.split(" ").at(-1)) || 0,
        chat:async command=>{
            const [,id,n]=/with (\S+)(?: (\d+))?$/.exec(command);
            owned.set(id,Number(n||1));
            commands.push(command);
        }
    };
    assert.deepEqual(await prepareStorage(driver),
        {item:"minecraft:lapis_lazuli",quantity:3,control:"minecraft:flint"});
    assert.equal(owned.get("minecraft:amethyst_shard"),7);
    assert.deepEqual(commands,["/item replace entity @s hotbar.7 with minecraft:lapis_lazuli 3",
        "/item replace entity @s hotbar.6 with minecraft:flint"]);
    await assert.rejects(prepareStorage({...driver,count:async()=>1}),/unused/);
    assert.equal(commands.length,2);
    await assert.rejects(prepareStorage({...driver,count:async()=>0}),/initial storage counts/);
});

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
        ev:expr=>expr.includes('("slots")')?menu(stored):expr.endsWith("===5"), inWorld:"world",
        move:(x,y)=>events.push([x,y]),sleep:async()=>{},
        wheel:(x,y,d)=>{ events.push([x,y,d]);stored+=d/100; },
        waitEv:expr=>expr==="world" || expr==="!document.pointerLockElement" ? true :
            vm.runInNewContext(expr.replace(`(${screenProbe})("slots")`,"current"),{current:menu(stored)}),
        shot:name=>events.push(name), key:k=>events.push(k)
    };
    const deposit=await wheelTransfer(driver,item,3,false);
    assert.equal(deposit.hovered,5);
    assert.equal(deposit.stored,1);
    assert.equal((await wheelTransfer(driver,item,3,true)).stored,0);
    assert.deepEqual(events,[[120,340],[120,340,100],"wheel-deposited","Escape",
        [120,340],[120,340,-100],"wheel-withdrawn","Escape"]);
    await assert.rejects(wheelTransfer(driver,item,3,true),/Unexpected inventory/);
});

test("when the mouse misses the item, only pointer movements are retried",async()=>{
    let moves=0,wheels=0;
    await assert.rejects(wheelTransfer({
        ev:expr=>expr.includes('("slots")')?menu(0):false,
        sleep:async()=>{},move:()=>moves++,wheel:()=>wheels++,
        waitEv:expr=>{if(expr!=="!document.pointerLockElement") throw Error("No hover");}
    },item,3,false),/No hover/);
    assert.ok(moves>1);
    assert.equal(wheels,0);
});
