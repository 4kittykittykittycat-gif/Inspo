import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readStations,stationContents,stationInWorld,stationMove} from "./stations.mjs";

const item="example:crystal";
const input={index:0,item,count:64};
const chest={block:"example:box",screen:"BoxScreen",inputs:[input,input]};
const tool={index:0,item:"example:tool",damage:98};
const result={index:2,item:"example:tool",repair:true};
const bench={...chest,inputs:[tool,{index:1,item}],result};

test("a placement item can resolve to a different registered block",()=>{
    for (const spec of [chest,bench]) {
        assert.equal(readStations([spec])[0].item,undefined);
        const [other]=readStations([{...spec,item:"minecraft:anvil"}]);
        assert.equal(other.item,"minecraft:anvil");
        assert.equal(other.block,spec.block);
        for (const invalid of ["example:block 5","example","",null])
            assert.throws(()=>readStations([{...spec,item:invalid}]));
    }
});

test("station slots and damage values are unambiguous, bounded inputs",()=>{
    assert.equal(readStations([chest])[0].inputs[1].damage,0);
    assert.equal(readStations([bench])[0].result.count,1);
    for (const spec of [[],[null],[chest,chest,chest,chest,chest],[{...chest,inputs:[]}],
        [{...chest,screen:"Box;"}],[{...chest,block:"example:box 1"}],[{...chest,result}],
        [{...chest,inputs:[input,tool]}],[{...bench,result:{...result,index:0}}]]) {
        assert.throws(()=>readStations(spec));
    }
    for (const bad of [{item:"a:b "},{count:65},{count:0},{damage:1},{count:1,damage:-1},
        {index:1.5},{index:-1},{note:"test"}])
        assert.throws(()=>readStations([{...chest,inputs:[{...input,...bad}]}]));
});

const contents=runInNewContext("("+stationContents+")");
const station=(index,id,count,damage=0)=>({index,player:false,stack:{id,count,damage},point:[index,5]});
const player={player:true,slot:11,stack:null,point:[34,71]};

test("one storage slot can hold more than one input stack, with no ghost slots",()=>{
    const [{inputs}]=readStations([chest]);
    const full=station(0,item,128);
    const menu={carried:null,slots:[player,full]};
    assert.equal(contents(menu,inputs)[0].count,128);
    assert.equal(contents(menu,inputs,null,true),null);
    assert.equal(contents({slots:[player]},inputs,null,true).length,0);
    assert.equal(contents({...menu,carried:full.stack},inputs),null);
    assert.equal(contents({slots:[station(0,item,64),station(1,item,64)]},inputs),null);
    assert.equal(contents({slots:[station(0,item,64)]},inputs),null);
    assert.equal(contents({slots:[full,{...player,stack:full.stack}]},inputs).length,1);
    assert.equal(contents({slots:[{...player,stack:full.stack}]},inputs),null);
    assert.equal(stationInWorld('{id:"example:box",Items:[{id:"example:crystal"}]}',inputs),true);
    assert.equal(stationInWorld('{id:"example:box",Items:[{id:"example:crystal_ore"}]}',inputs),false);
});

test("an empty repair menu has neither inputs nor a preview before and after use",()=>{
    const [{inputs,result:preview}]=readStations([bench]);
    const slots=[player,...[0,1,2].map(index=>({index,player:false,stack:null}))];
    const read=menu=>contents(menu,inputs,preview,true);
    assert.equal(read({slots}).length,0);
    assert.equal(contents({slots},inputs,preview),null);
    for (const slot of [station(0,tool.item,1,98),station(1,item,1),station(2,tool.item,1,0)]) {
        assert.equal(read({slots:[player,slot]}),null);
        assert.equal(read({slots,carried:slot.stack}),null);
    }
});

test("a repair preview must reduce the original damage and consume no input early",()=>{
    const [{inputs,result:preview}]=readStations([bench]);
    const read=(original,current)=>contents({slots:[player,station(0,tool.item,1,original),
        station(1,item,1),station(2,tool.item,1,current)]},inputs,preview);
    assert.equal(read(98,2)[2].damage,2);
    for (const damage of [98,100,-1,NaN,0.5,null,"0"]) assert.equal(read(98,damage),null);
    assert.equal(read(90,0),null);
});

test("click plans distinguish a menu index from a player inventory slot",()=>{
    const full=station(0,item,128);
    const menu={slots:[player,full]};
    assert.deepEqual(stationMove(menu,input,11,true),{from:full.point,to:player.point});
    assert.throws(()=>stationMove(menu,input,11,false));
    const source={...player,stack:{id:item,count:64}};
    const occupied={slots:[source,full]};
    assert.deepEqual(stationMove(occupied,input,11),{from:player.point,to:full.point});
    assert.throws(()=>stationMove(occupied,input,11,true));
    assert.throws(()=>stationMove(occupied,input,0));
    assert.throws(()=>stationMove({...occupied,carried:full.stack},input,11));
});
