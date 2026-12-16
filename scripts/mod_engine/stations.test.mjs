import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readStations,stationContents,stationInWorld,stationMove,stationProgress,withdrawStation} from "./stations.mjs";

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
    assert.deepEqual(stationMove(menu,input,11,true),{from:full,to:player});
    assert.throws(()=>stationMove(menu,input,11,false));
    const source={...player,stack:{id:item,count:64}};
    const occupied={slots:[source,full]};
    assert.deepEqual(stationMove(occupied,input,11),{from:source,to:full});
    assert.throws(()=>stationMove(occupied,input,11,true));
    assert.throws(()=>stationMove(occupied,input,0));
    assert.throws(()=>stationMove({...occupied,carried:full.stack},input,11));
});

test("pickup and deposit conserve counts and do not exceed player stack limits",()=>{
    const progress=runInNewContext("("+stationProgress+")");
    const source={index:0,id:item,count:128,damage:0};
    const stack=count=>count===0?null:{id:item,count,damage:0,max:64};
    const menu=(left,held,n)=>({slots:[{index:0,stack:stack(left)},{...player,stack:stack(n)}],carried:stack(held)});
    assert.equal(progress(menu(0,128,0),source,128).carried,128);
    assert.equal(progress(menu(64,64,0),source,128).left,64);
    for (const values of [[0,0,0],[0,64,0],[64,128,0]]) assert.equal(progress(menu(...values),source,128),null);
    const right=menu(0,64,64);
    assert.equal(progress(right,source,0,128,11).amount,64);
    for (const values of [[0,0,128],[0,65,63.5],[1,64,64],[0,0,64],[0,65,64],[0,128,0]])
        assert.equal(progress(menu(...values),source,0,128,11),null);
    assert.equal(progress(right,source,0,128,12),null);
    for (const change of [{id:"other:item"},{damage:5},{max:16},{count:-1}]){
        const wrong=menu(0,64,64);
        Object.assign(wrong.slots[1].stack,change);
        assert.equal(progress(wrong,source,0,128,11),null);
    }
});

test("withdrawals handle a single large cursor and capped pickups without extra clicks",async()=>{
    for (const limit of [64,128]){
        const source=station(0,item,128);
        const expected={index:0,...source.stack};
        const menu={slots:[source,{...player,index:54},{...player,index:55,slot:12}],carried:null};
        const report=[],events=[];
        const driver={
            ev:async()=>menu,
            waitEv:async expr=>{
                const v=runInNewContext(expr,{menu});
                assert.ok(v);
                return v;
            },
            click:async(x,y,index)=>{
                events.push(index);
                const slot=menu.slots.find(s=>s.index===index);
                const a=slot.player?menu.carried:slot.stack;
                const n=Math.min(a.count,slot.player?64:limit);
                const moved={...a,count:n,max:64};
                const left=n===a.count?null:{...a,count:a.count-n};
                slot.stack=slot.player?moved:left;
                menu.carried=slot.player?left:moved;
            }
        };
        await withdrawStation(driver,"menu",expected,report);
        assert.deepEqual(events,limit===64?[0,54,0,55]:[0,54,55]);
        assert.deepEqual(report.flatMap(t=>t.deposits.map(d=>[d.slot,d.amount])),[[11,64],[12,64]]);
        assert.equal(source.stack,null);
        assert.equal(menu.carried,null);
    }
});
