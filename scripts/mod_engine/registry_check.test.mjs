import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {registryKeys,compareRegistries} from "./registry_check.mjs";

const keys = {ITEM:["minecraft:air","example:stone","example:moss"],
    BLOCK:["minecraft:air","example:moss"],ENTITY_TYPE:["minecraft:pig"]};

test("registry probe reads numeric order in a game context and checks the reverse mapping",()=>{
    const r={
        getStatic:(owner,key,desc)=>keys[key],
        invokeVirtual:(object,name,desc,args=[])=>{
            switch (name) {
                case "size": return object.length;
                case "byId": return object[args[0]];
                case "getKey": return args[0];
                case "getId": return object.indexOf(args[0]);
                case "toString": return object;
                default: throw Error(name);
            }
        }
    };
    const read=()=>runInNewContext("("+registryKeys+")(r)",{r});
    assert.deepEqual(JSON.parse(JSON.stringify(read())),keys);
    const report=compareRegistries(keys,read());
    assert.equal(report.matched,true);
    assert.equal(report.registries.ITEM.clientHash,report.registries.ITEM.serverHash);
    const invoke=r.invokeVirtual;
    r.invokeVirtual=(obj,key,...rest)=>key==="getId"?1:invoke(obj,key,...rest);
    assert.throws(read,/No reversible ITEM/);
});

test("reordered, missing and extra entries are observable even when sizes match",()=>{
    const other={ITEM:[keys.ITEM[0],keys.ITEM[2],keys.ITEM[1]],BLOCK:[keys.BLOCK[0]],
        ENTITY_TYPE:[...keys.ENTITY_TYPE,"example:deer"]};
    const {matched,registries:results}=compareRegistries(keys,other);
    assert.equal(matched,false);
    assert.equal(results.ITEM.mismatches,2);
    assert.notEqual(results.ITEM.clientHash,results.ITEM.serverHash);
    assert.deepEqual(results.ITEM.sample[0],{index:1,client:"example:stone",server:"example:moss"});
    assert.equal(results.BLOCK.sample[0].server,null);
    assert.equal(results.ENTITY_TYPE.sample[0].client,null);
    const many=Array.from({length:100},(_,i)=>"example:n"+i);
    const large=compareRegistries({...keys,ITEM:many},{...keys,ITEM:many.slice().reverse()});
    assert.equal(large.registries.ITEM.mismatches,100);
    assert.equal(large.registries.ITEM.sample.length,64);
    for (const ITEM of [null,[],["test"],["a:b","a:b"],["minecraft:air",null]])
        assert.throws(()=>compareRegistries(keys,{...keys,ITEM}),/invalid or duplicate/);
});
