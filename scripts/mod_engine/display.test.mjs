import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {displayInputs,inspectHotbar,readEffect,visibleEffect} from "./display.mjs";

test("tooltip controls use distinct hotbar slots and specific component values",()=>{
    const inputs=displayInputs();
    assert.equal(new Set(inputs.map(i=>i.slot)).size,inputs.length);
    for(const {id,slot,selector} of inputs){
        assert.ok(slot>=1 && slot<=8);
        assert.ok(selector===id || (selector.startsWith(id+"[minecraft:") && selector.endsWith("]")));
    }
    const container=inputs.find(x=>x.id==="minecraft:shulker_box").selector;
    assert.deepEqual(JSON.parse(container.slice(container.indexOf("=")+1,-1)),[
        {slot:0,item:{id:"minecraft:lapis_lazuli",count:7}},{slot:10,item:{id:"minecraft:apple",count:3}}]);
    assert.equal(inputs[0].selector,"minecraft:diamond_pickaxe[minecraft:damage=913]");
});

test("a tooltip target must still be the exact stack, with no cursor ambiguity",()=>{
    const inputs=displayInputs();
    const slots=inputs.map(({id,count,damage,slot})=>({slot,stack:{id,count,damage},player:true,point:[30*slot,123]}));
    const menu={slots:[{...slots[0],player:false},...slots]};
    const targets=inspectHotbar(menu,inputs);
    assert.equal(targets[0].damage,913);
    assert.deepEqual(targets[2].point,[90,123]);
    assert.throws(()=>inspectHotbar({...menu,carried:slots[0].stack},inputs));
    assert.throws(()=>inspectHotbar({slots:slots.concat(slots[0])},inputs));
    for(const change of [{point:[NaN,20]},{point:null},{player:false},{slot:2},{stack:null},
            ...[{id:"minecraft:stick"},{count:2},{damage:900}].map(diff=>({stack:{...slots[0].stack,...diff}}))])
        assert.throws(()=>inspectHotbar({slots:[{...slots[0],...change},...slots.slice(1)]},inputs));
});

test("the browser checks a live Speed II icon and a falling duration",()=>{
    const active=runInNewContext("("+visibleEffect+")");
    const start={ticks:2400,amplifier:1,icon:true};
    assert.equal(active(start),start);
    assert.equal(active(null),null);
    for(const diff of [{ticks:2401},{amplifier:0},{icon:false},{ticks:0},{ticks:3.5},{ticks:2361}])
        assert.equal(active({...start,...diff},start),null);
    assert.equal(active({...start,ticks:2360},start).ticks,2360);
    const read=runInNewContext("("+readEffect+")");
    const effect={},player={},speed={};
    let instance=effect;
    const rt={invokeStatic:()=>({}),getField:()=>player,getStatic:(_,field)=>field==="SPEED"?speed:null,
        invokeVirtual:(target,name,_desc,args)=>{
            if(target===player){
                assert.equal(name,"getEffect");
                assert.equal(args[0],speed);
                return instance;
            }
            assert.equal(target,effect);
            return {getDuration:2400,getAmplifier:1,showIcon:1}[name];
        }};
    assert.deepEqual({...read(rt)},start);
    instance=null;
    assert.equal(read(rt),null);
});
