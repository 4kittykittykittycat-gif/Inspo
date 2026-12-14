import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {registryKeys,compareRegistries} from "./registry_check.mjs";

const keys = {ITEM:["minecraft:air","example:stone","example:moss"],
    BLOCK:["minecraft:air","example:moss"],ENTITY_TYPE:["minecraft:pig"],
    BLOCK_STATE:["Block{minecraft:air}","Block{example:moss}[wet=false]","Block{example:moss}[wet=true]"]};

test("registry probe reads numeric order in a game context and checks the reverse mapping",()=>{
    const r={
        getStatic:(owner,key,desc)=>{
            if (key!=="BLOCK_STATE_REGISTRY") return keys[key];
            assert.equal(owner,"net/minecraft/world/level/block/Block");
            assert.equal(desc,"Lnet/minecraft/core/IdMapper;");
            return keys.BLOCK_STATE;
        },
        invokeVirtual:(object,name,desc,args=[])=>{
            switch (name) {
                case "size": return object.length;
                case "byId": return object[args[0]];
                case "getKey": assert.notEqual(object,keys.BLOCK_STATE); return args[0];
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
    const inspect=()=>runInNewContext("("+registryKeys+")(r,['example:moss'])",{r});
    const changed=[...keys.BLOCK,"other:example/moss"];
    const original=r.getStatic;
    r.getStatic=(owner,key,desc)=>key==="BLOCK"?changed:original(owner,key,desc);
    r.isInstanceOf=(v,type)=>v==="example:moss" && type==="net/minecraft/world/item/BlockItem";
    r.getField=(v,type,name,desc)=>{
        assert.equal(name,"block");
        assert.equal(desc,"Lnet/minecraft/world/level/block/Block;");
        return v;
    };
    const invoke=r.invokeVirtual;
    r.invokeVirtual=(obj,key,...rest)=>key==="getBlock"?changed[2]:invoke(obj,key,...rest);
    const client=inspect();
    assert.deepEqual(JSON.parse(JSON.stringify(client.bindings)),[{item:"example:moss",field:"example:moss",
        getter:"other:example/moss",related:changed.slice(1)}]);
    assert.ok(compareRegistries(client,inspect()).matched);
    r.getField=()=>changed[2];
    const comparison=compareRegistries(client,inspect());
    assert.equal(comparison.matched,false);
    assert.equal(comparison.registries.BLOCK.mismatches,0);
    assert.equal(comparison.bindings.server[0].field,changed[2]);
    r.getField=()=>"missing:block";
    assert.throws(inspect,/Unregistered block/);
    r.isInstanceOf=()=>false;
    assert.throws(inspect,/Expected BlockItem/);
    r.invokeVirtual=(obj,key,...rest)=>key==="getId"?1:invoke(obj,key,...rest);
    assert.throws(read,/No reversible ITEM/);
});

test("reordered, missing and extra entries are observable even when sizes match",()=>{
    const other={...keys,ITEM:[keys.ITEM[0],keys.ITEM[2],keys.ITEM[1]],BLOCK:[keys.BLOCK[0]],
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

test("the state table must also agree when the block IDs match",()=>{
    const [air,dry,wet]=keys.BLOCK_STATE;
    const result=compareRegistries(keys,{...keys,BLOCK_STATE:[air,wet,dry]});
    assert.equal(result.matched,false);
    assert.equal(result.registries.BLOCK.mismatches,0);
    assert.equal(result.registries.BLOCK_STATE.mismatches,2);
    assert.deepEqual(result.registries.BLOCK_STATE.sample[0],{index:1,client:dry,server:wet});
    for (const BLOCK_STATE of [undefined,[air,dry,dry],["[object Object]"]])
        assert.throws(()=>compareRegistries(keys,{...keys,BLOCK_STATE}),/invalid or duplicate BLOCK_STATE/);
});
