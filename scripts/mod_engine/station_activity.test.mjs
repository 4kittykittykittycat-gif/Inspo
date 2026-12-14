import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readStations} from "./stations.mjs";
import {activityOutput,confirmPayout,validateGroup} from "./station_activity.mjs";

const entity="sample:visitor", feed="sample:food", gift="sample:reward";
const base={block:"sample:feeder",screen:"StationScreen",inputs:[{index:0,item:feed,count:3}]};
const breed={...base,activity:{kind:"breed",entity}};
const exchange={...base,inputs:[{index:0,item:feed}],activity:{
    kind:"exchange",entity,rewards:[{id:gift,min:1,max:4}]
}};
const reward={id:gift,count:3};
const menu={slots:[{index:0},{index:1,stack:reward},{index:2,player:true,stack:reward}]};
const output=runInNewContext("("+activityOutput+")");

test("station activities require a single exact input and distinct, bounded rewards",()=>{
    assert.equal(readStations([breed,exchange]).length,2);
    for (const bad of [
        {...base,activity:null}, {...exchange,activity:breed.activity}, {...breed,activity:exchange.activity},
        {...breed,activity:{...breed.activity,entity:"sample:test @e"}},
        {...breed,result:{index:1,item:gift}}, {...breed,inputs:[...breed.inputs,...breed.inputs]},
        ...[[],[null],[{id:gift,min:0,max:64}],[{id:gift,min:2,max:1}],[{id:gift,min:1,max:65}],
            [{id:feed,min:1,max:1}],Array(2).fill({id:gift,min:1,max:1})].map(rewards=>
                ({...exchange,activity:{...exchange.activity,rewards}}))
    ]) assert.throws(()=>readStations([bad]));
});

test("a reward must replace payment in another slot and agree with the server",async()=>{
    const results=output(menu,exchange);
    assert.equal(results[0].count,3);
    for (const slots of [
        [{index:0,stack:reward}],[{index:1,stack:reward,player:true}],
        [{index:1,stack:{id:gift,count:5}}],[{index:1,stack:{id:feed,count:1}}],
        [...menu.slots,{index:3,stack:reward}]
    ]) assert.equal(output({slots},exchange),null);
    assert.equal(output({...menu,carried:reward},exchange),null);
    const s={at:[1,2,3],visitors:{total:3,after:'{id:"sample:reward",count:3}'}};
    const count=async condition=>{
        assert.equal(condition,"block 1 2 3 container.* sample:reward");
        return 3;
    };
    await confirmPayout({count},s,results);
    await assert.rejects(confirmPayout({count:async()=>2},s,results));
    await assert.rejects(confirmPayout({count},{...s,visitors:{...s.visitors,after:"{}"}},results));
});

test("one feed remains and the group has two live adults and one distinct baby",()=>{
    assert.equal(output({slots:[{index:0,stack:{id:feed,count:1}}]},breed)[0].id,feed);
    for (let count of [0,2,3]) assert.equal(output({slots:[{index:0,stack:{id:feed,count}}]},breed),null);
    const group=[1,2,3].map(n=>({uuid:"e60e5e70-5990-470f-86b3-2efaa75935a"+n,baby:n===3,
        alive:true,health:2,walk:0,ticks:8,renderer:"test/Renderer",entity:"test/Animal"}));
    validateGroup(group,"breed");
    validateGroup([group[0]],"exchange");
    for (const bad of [group.slice(0,2),[group[0],group[0],group[2]],
            group.map(m=>({...m,baby:false})),group.map(m=>({...m,alive:false}))])
        assert.throws(()=>validateGroup(bad,"breed"));
});
