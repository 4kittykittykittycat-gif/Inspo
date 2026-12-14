import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {attachmentTargets,hangingEntity,viewAttachment} from "./attachments.mjs";

test("template entity offsets are local and empty or ambiguous cases fail",()=>{
    const frame={id:"minecraft:item_frame",x:2,y:3,z:4,item:"minecraft:compass"};
    const origin=[-16,220,-2];
    const [row]=attachmentTargets({attachments:[frame]},origin);
    assert.deepEqual(row.at,[-14,223,2]);
    assert.equal(row.item,"minecraft:compass");
    assert.equal(row.selector,"entity @e[type=minecraft:item_frame,x=-13.5,y=223.5,z=2.5,distance=..1.5]");
    assert.throws(()=>attachmentTargets({attachments:[frame,frame]},origin),/Ambiguous/);
    assert.throws(()=>attachmentTargets({},origin),/Need/);
});

test("viewing all six faces accounts for spectator eye height",()=>{
    const center=[0,0,0];
    for (const [direction,xyz] of Object.entries({UP:[0,.78,0],DOWN:[0,-4.02,0],
        WEST:[-2.4,-1.62,0],EAST:[2.4,-1.62,0],NORTH:[0,-1.62,-2.4],SOUTH:[0,-1.62,2.4]})) {
        assert.deepEqual(viewAttachment({center,direction}).slice(0,3),xyz);
    }
    assert.throws(()=>viewAttachment({center,direction:"OTHER"}));
});

test("the client probe requires the right entity type at the exact attachment and reads its real item",()=>{
    const frame={getPos:{getX:-14,getY:223,getZ:2},getType:"minecraft:item_frame",getDirection:{name:"UP"},
        getX:-13.5,getY:223.03,getZ:2.5,getStringUUID:"frame-1",getItem:{isEmpty:false,getItem:"minecraft:compass"}};
    const mobs=[frame];
    const r={
        invokeVirtual:(o,name)=>name==="toString"?o:o[name],
        invokeStatic:(c,name,d,args)=>name==="getKey"?args[0]:{},
        getField:()=>({entitiesForRendering:mobs}),
        invokeInterface:(o,c,n)=>n==="iterator"?[...o]:n==="hasNext"?o.length>0:o.shift(),
        isInstanceOf:()=>true
    };
    const read=(id="minecraft:item_frame",at=[-14,223,2])=>
        runInNewContext("("+hangingEntity+")(id,at,r)",{r,id,at});
    assert.equal(read().uuid,"frame-1");
    assert.equal(read().item,"minecraft:compass");
    assert.equal(read().direction,"UP");
    assert.equal(read(undefined,[-14,223,3]),null);
    assert.equal(read("minecraft:painting"),null);
    mobs.push(frame);
    assert.throws(()=>read(),/Multiple/);
});
