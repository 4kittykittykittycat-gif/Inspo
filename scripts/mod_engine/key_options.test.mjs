import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {assignKey,bindRow,confirmAssignment,firstFreeKey,scrollDelta} from "./key_options.mjs";
import {readInputs} from "./key_trials.mjs";
import {inspectActions} from "./action_evidence.mjs";

const binding="fixture.bright";
const spec={binding,kind:"gamma",toggle:true,assign:"J"};
const before=[{name:binding,code:"key.keyboard.g",unbound:false},
    {name:"other",code:"key.keyboard.g",unbound:false}];
const after=[{...before[0],code:"key.keyboard.j"},before[1]];

test("a rebind needs an unused physical letter and must leave every other key alone",()=>{
    assert.deepEqual(readInputs([spec]),[spec]);
    for(const assign of ["","z",1,"a.b","JJ"]) assert.throws(()=>readInputs([{...spec,assign}]));
    assert.ok(confirmAssignment(before,after,binding,"J"));
    assert.ok(!confirmAssignment(before,after,binding,"G"));
    assert.ok(!confirmAssignment(after,after,binding,"J"));
    assert.ok(!confirmAssignment(before,[after[0],{...after[1],unbound:true}],binding,"J"));
    assert.ok(!confirmAssignment(before,after.slice(1),binding,"J"));
});

test("only the first available letter from a frozen ordered list may be used",()=>{
    assert.equal(firstFreeKey(before,["G","J","K"]),"J");
    assert.equal(firstFreeKey(before,"J"),"J");
    assert.throws(()=>firstFreeKey(before,"G"),/occupied/);
    assert.throws(()=>firstFreeKey(after,["G","J"]),/occupied/);
    for (const assign of [[],["X","X"],["j","K"],[,"K"],["A",2],["Tab"],[["M"]]]) {
        assert.throws(()=>firstFreeKey(before,assign));
        assert.throws(()=>readInputs([{...spec,assign}]));
    }
});

test("scroll towards the real row and ignore obsolete button coordinates",()=>{
    const list={getHeight:120,getY:50,getRowTop:350},key={getName:binding};
    const button={getX:260,getWidth:70,getY:85,getHeight:20,visible:true,active:true};
    const rows=[{key,changeButton:button}],screen={width:400,height:300,keyBindsList:list};
    const r={invokeStatic:()=>({gui:{screen}}),getField:(o,c,k)=>o[k],
        invokeVirtual:(o,m)=>m==="children"?rows:o[m],
        invokeInterface:(o,c,m,d,a)=>m==="size"?o.length:o[a[0]],isInstanceOf:()=>true};
    const read=runInNewContext("("+bindRow+")",{innerWidth:800,innerHeight:600});
    const off=read(binding,r);
    assert.equal(off.point,null);
    assert.ok(scrollDelta(off.distance)>0);
    assert.ok(scrollDelta(-1)<0);
    assert.throws(()=>scrollDelta(0));
    list.getRowTop=85;
    assert.deepEqual(Array.from(read(binding,r).point),[590,190]);
    screen.selectedKey=key;
    assert.equal(read(binding,r).selected,binding);
    rows.push(rows[0]);
    assert.throws(()=>read(binding,r),/Duplicate/);
});

test("require physical selection and both screenshots for the assigned key",async()=>{
    const button=label=>({buttons:[{active:true,label,point:[1,1]}]});
    const replies=[button("Options..."),button("Controls..."),button("Key Binds..."),
        {point:null,scroll:[2,3],distance:90},{point:[5,6]}, {selected:binding},true,true,true,true,true];
    const inputs=[],images=[],rebind={bindings:after};
    await assignKey({key:async k=>inputs.push(k),click:async(x,y)=>inputs.push([x,y]),
        waitEv:async()=>replies.shift(),sleep:async()=>{},move:async()=>{},scroll:async(x,y,n)=>inputs.push([x,y,n]),
        shot:async name=>images.push("demo-"+name+".jpg")} ,binding,"J",1,rebind);
    assert.deepEqual(inputs,["Escape",[1,1],[1,1],[1,1],[2,3,500],[5,6],"j","Escape","Escape","Escape","Escape"]);
    const trial={...spec,rebind,letter:"J",before:0.5,active:10,restored:0.5,confirmed:true};
    const report={name:"demo",check:{keyTrials:[spec]},interactions:{
        keyTrials:{mappingCount:2,bindings:before,trials:[trial]}}};
    images.push(...["before","active","restored"].map(k=>"demo-input-1-"+k+".jpg"));
    const gaps=()=>inspectActions(report,images).keyTrials[0].gaps;
    assert.deepEqual(gaps(),[]);
    trial.assign=["G","J","K"];
    report.check.keyTrials=[{...spec,assign:[...trial.assign]}];
    assert.deepEqual(gaps(),[]);
    trial.assign=["K","J"];
    report.check.keyTrials[0].assign=[...trial.assign];
    assert.deepEqual(gaps(),["key assignment"]);
    trial.assign=report.check.keyTrials[0].assign="J";
    images.shift();
    rebind.selected.selected="other";
    assert.deepEqual(gaps(),["demo-binding-1-before.jpg","key assignment"]);
});
