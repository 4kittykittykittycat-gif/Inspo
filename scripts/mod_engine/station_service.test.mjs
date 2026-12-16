import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {readStations} from "./stations.mjs";
import {readService,serviceButton,serviceComponents,serviceOutput} from "./station_service.mjs";

const input={index:0,item:"example:boots",count:1,damage:80};
const repair={button:"Restore",levels:2};
const enchant={button:"Enchant",search:"Efficiency",add:"Level$Add",id:"example:haste"};
const service={repair,enchant};
const row={block:"example:service",screen:"Service",inputs:[input],service};

test("paid services require one item, a known price and an unambiguous action",()=>{
    assert.deepEqual(readStations([row])[0].service,service);
    assert.equal(readService({enchant},[{...input,damage:0}]).enchant,enchant);
    for (const spec of [null,{}, {repair:null},{enchant},{repair:{button:"Restore",levels:0}},
            {repair:{...repair,levels:40}},{repair,enchant:{...enchant,add:"Enchant"}},
            {repair,enchant:{...enchant,id:"x[]"}},{repair,enchant:{...enchant,search:"a\n"}},
            {repair,other:true}]) assert.throws(()=>readService(spec,[input]));
    assert.throws(()=>readService(service,[input,input]));
    assert.throws(()=>readService(service,[{...input,count:2}]));
    assert.throws(()=>readStations([{...row,result:{index:1,item:input.item}}]));
    assert.throws(()=>readStations([{...row,activity:{}}]));
});

test("match only active controls in the visible list",()=>{
    const select=runInNewContext("("+serviceButton+")");
    const b={active:true,name:enchant.add};
    assert.equal(select(null,enchant.add),null);
    assert.equal(select({buttons:[{...b,active:false}]},enchant.add),null);
    assert.equal(select({buttons:[{...b,name:"Other"},b]},enchant.add),b);
    assert.throws(()=>select({buttons:[b,b]},enchant.add),/Ambiguous/);
});

test("require the exact paid item, slot and components on both sides",()=>{
    const probe=runInNewContext("("+serviceOutput+")");
    const stack={id:input.item,count:1,damage:0,enchanted:true};
    const pos={index:input.index,player:false,stack};
    const menu={slots:[pos,{...pos,player:true}]};
    assert.equal(probe(menu,input,true)[0].index,0);
    assert.equal(probe(menu,input,false),null);
    assert.equal(probe({...menu,carried:stack},input,true),null);
    assert.equal(probe({slots:[pos,pos]},input,true),null);
    for (const change of [{damage:1},{count:2},{id:"example:other"}])
        assert.equal(probe({slots:[{...pos,stack:{...stack,...change}}]},input,true),null);
    assert.equal(probe({slots:[{...pos,index:1}]},input,true),null);
    assert.equal(serviceComponents({repair}),"[minecraft:damage=0]");
    assert.equal(serviceComponents(service),'[minecraft:damage=0,minecraft:enchantments={"example:haste":1}]');
});
