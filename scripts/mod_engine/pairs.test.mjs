import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readPairs,pairLayout,clientProperty} from "./pairs.mjs";

test("neighbor tests require two opposite fields or one shared switch",()=>{
    const item="minecraft:oak_fence",block="sample:fences/oak_fence";
    const diagonal=["north_west","south_east"];
    const [corner,doors]=readPairs([{item,block,diagonal},{item:"minecraft:oak_door",toggle:"open"}]);
    assert.equal(corner.block,block);
    assert.equal(doors.item,doors.block);
    for (const invalid of [null,[],[null],{},[{item}],...[{item:"bad",diagonal},{item,diagonal,unknown:true},
            {item,diagonal:[]},{item,diagonal:["a","a"]},{item,diagonal:["a"]},{item,diagonal:[1,"b"]},
            {item,diagonal,toggle:"open"},{item,block:"@s",toggle:"open"},{item,toggle:"open=true"}].map(x=>[x])])
        assert.throws(()=>readPairs(invalid));
    assert.deepEqual(pairLayout([-16,60,15],corner),[
        {position:[-15,60,16],at:[-15,60,17],property:"north_west"},
        {position:[-16,60,15],at:[-16,60,16],property:"south_east"}]);
    assert.deepEqual(pairLayout([0,220,0],doors),[
        {position:[1,220,0],at:[1,220,1],property:"open"},
        {position:[0,220,0],at:[0,220,1],property:"open"}]);
});

test("client property checks distinguish absent, false, unrelated and stale flags",()=>{
    const read=vm.runInNewContext("("+clientProperty+")");
    const at=[-13,220,2],level={},client={},state={},pos={};
    let desc="Block{sample:fence}[north_west=false,waterlogged=true,south_east=true]";
    const rt={
        invokeStatic(_,name,signature,args){
            if(name==="getInstance") return client;
            assert.equal(name,"containing"); assert.deepEqual(args,at);
            return pos;
        },
        getField(o,_,key){assert.equal(o,client);assert.equal(key,"level");return level;},
        invokeVirtual(o,name,signature,args){
            if(name==="getBlockState"){assert.equal(o,level);assert.equal(args[0],pos);return state;}
            assert.equal(o,state);assert.equal(name,"toString");return desc;
        }
    };
    assert.equal(read(at,"east",true,rt),false);
    assert.equal(read(at,"north_east",false,rt),false);
    assert.equal(read(at,"north_west",false,rt),desc);
    assert.equal(read(at,"south_east",true,rt),desc);
    assert.equal(read(at,"south_east",false,rt),false);
    desc="Block{minecraft:air}";
    assert.equal(read(at,"north_west",false,rt),false);
});
