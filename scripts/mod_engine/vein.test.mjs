import test from "node:test";
import assert from "node:assert/strict";
import {diamondRoute} from "./vein.mjs";
import {plane} from "./area_tools.mjs";
import {inspectActions} from "./action_evidence.mjs";
import {keyState,veinTool,veinTrials} from "./vein.mjs";

const spec={binding:"key.mine",enchantment:"sample:multi"};
const air="minecraft:air",ore="minecraft:diamond_ore",stone="minecraft:stone";
const layout=[ore,air,ore,ore,ore,ore,stone,air,stone];

test("mining requires two independent controls and a return to normal",()=>{
    assert.deepEqual(veinTrials(spec).map(t=>[t.held,t.enchanted,t.cost]),[
        [false,true,1],[true,false,1],[true,true,5],[false,true,1]]);
    assert.deepEqual(veinTrials({binding:"key.mine"}).map(t=>t.cost),[1,5,1]);
    assert.equal(veinTool(spec,veinTrials(spec)[2],true),
        'minecraft:diamond_pickaxe[minecraft:damage=5,minecraft:enchantments={"sample:multi":1}]');
    for (const invalid of [null,{},[],"x",{...spec,binding:""},{...spec,enchantment:"m:x]"},
        {...spec,cost:1},{...spec,enchantment:5}]) assert.throws(()=>veinTrials(invalid),/Invalid/);
});

test("key observation distinguishes release from a missing or duplicate binding",()=>{
    const keys=[{getName:"key.mine",isDown:true}];
    const r={invokeStatic:()=>({}),getField:(_o,_t,k)=>k==="keyMappings"?keys:{},
        invokeVirtual:(key,m)=>key[m]};
    assert.equal(keyState("key.mine",r),true);
    keys[0].isDown=false;
    assert.equal(keyState("key.mine",r),false);
    assert.equal(keyState("key.other",r),null);
    keys.push({...keys[0]});
    assert.equal(keyState("key.mine",r),null);
});

test("the pickup route spans scattered drops without entering the controls' ore",()=>{
    const route=cost=>diamondRoute([8,220,10],cost);
    assert.deepEqual(route(1)[0],[8,220,10]);
    for (const side of [7,9]) {
        assert.ok(route(5).some(([x,,z])=>x===side && z===10));
        assert.ok(!route(1).some(([x,,z])=>x===side && z===10));
    }
    for(const [x,y,z] of route(5)) assert.ok(Math.abs(x-8)<=1 && y===220 && z>=8 && z<=10);
});

function sample() {
    const platform=[10,220,7],cells=plane(platform,3);
    const bindings=[{name:spec.binding,code:"key.keyboard.v",unbound:false}];
    const wall=expected=>({expected:[...expected],blocks:[...expected],replies:Array(9).fill("[CHAT] Test passed")});
    const shots=[];
    let stock=0;
    const trials=veinTrials(spec).map((trial,i)=>{
        shots.push("trial-vein-"+(i+1)+"-before.jpg","trial-vein-"+(i+1)+"-after.jpg");
        const tool=used=>({server:true,tool:veinTool(spec,trial,used),client:{item:"minecraft:diamond_pickaxe",
            components:{"minecraft:damage":String(used?trial.cost:0),
                "minecraft:enchantments":trial.enchanted?"sample:multi":""}}});
        const before=stock;
        stock+=trial.cost;
        return {held:trial.held,enchanted:trial.enchanted,hits:1,pressed:trial.held,released:false,
            looseBefore:false,looseAfter:false,route:[{at:cells[1],total:stock,survival:true}],
            before,after:stock,survival:true,hit:{face:"NORTH",target:cells[4]},guardBefore:true,guardAfter:true,
            newTool:tool(false),usedTool:tool(true),initial:wall(layout),mined:wall(trial.expected)};
    });
    return [{platform,cells,guard:[13,221,10],bindings,letter:"V",initial:0,trials},shots];
}

test("audit rejects a missing control, input, crosshair, server check, cost, drop, guard or image",()=>{
    const audit=(vein,shots)=>inspectActions({name:"trial",check:{vein:spec},interactions:{vein}},shots).vein[0].gaps;
    assert.deepEqual(audit(...sample()),[]);
    for(const change of [(v,s)=>s.pop(),v=>v.trials.pop(),v=>v.trials[2].hits++,
        v=>v.trials[1].pressed=false,v=>v.trials[2].guardAfter=false,v=>v.trials[3].after++,
        v=>v.trials[0].hit.target=[1,2,3],v=>v.trials[2].newTool.server=false,
        v=>v.trials[2].usedTool.client.components["minecraft:damage"]="1",
        v=>v.trials[2].mined.blocks[0]=ore,v=>v.trials[2].mined.replies[8]="[CHAT] Test failed",
        v=>v.trials[0].looseAfter=true,v=>v.trials[1].looseBefore=true,v=>v.trials[2].route=[],
        v=>v.trials[2].route[0].total--,v=>v.trials[2].route[0].at=[1,2,3],v=>v.trials[1].route[0].survival=false,
        v=>v.trials[2].initial.clientTimeout="late",v=>v.bindings.push({...v.bindings[0]})]) {
        const [run,shots]=sample();
        change(run,shots);
        assert.ok(audit(run,shots).length,String(change));
    }
});
