import assert from "node:assert/strict";
import test from "node:test";
import {sampledMethods,checkMerged,checkModules} from "./runtime_proof.mjs";

test("merged proof binds exact descriptors to one reviewed archive and side",()=>{
    const row={mixin:"m/Screen",target:"app/Screen",method:"draw(I)V"};
    const claim={side:"client",...row};
    const file="m.jar";
    const mod={file,registered:1,defined:0,archiveChecked:true,missing:[],errors:[],merged:[row]};
    const check=(clientLoader,list=[claim])=>checkMerged({archives:{[file]:"sha"},clientLoader},file,list);
    check([mod]);
    for (const diff of [{file:"other.jar"},{registered:0},{archiveChecked:false},{missing:["main"]},
            {errors:["error"]},{gaps:{stubMethodCalls:1}},{parent:"other"},{merged:[]}])
        assert.throws(()=>check([{...mod,...diff}]));
    for (const diff of [{side:"worker"},{mixin:"other"},{target:"other"},{method:"draw()V"}])
        assert.throws(()=>check([mod],[{...claim,...diff}]));
    for (const invalid of [null,[],[null],[claim,claim]]) assert.throws(()=>check([mod],invalid));
    assert.throws(()=>check([mod,mod]));
});

test("sample counts include translated callers of native leaves but no unsampled entries",()=>{
    const node=(id,functionName,children)=>({id,callFrame:{functionName},children});
    const root=node(1,"(root)",[2,3]), java=node(2,"jvm__17",[4]);
    const nodes=[root,java,node(3,"jvm__4"),node(4,"native")];
    const profile={nodes,samples:[4,2,4]};
    const names={jvm__17:"pkg/Reader.parse",jvm__4:"pkg/Reader.finish",native:"wrong"};
    assert.deepEqual([...sampledMethods(profile,names)],[["pkg/Reader.parse",3]]);
    assert.throws(()=>sampledMethods({nodes,samples:[5]},names));
    assert.throws(()=>sampledMethods({nodes:[...nodes,node(5,"duplicate",[4])],samples:[]},names));
    assert.throws(()=>sampledMethods({nodes:[node(1,"a",[2]),node(2,"b",[1])],samples:[2]},names));
});

test("aggregates require verified ownership and all named modules to execute",()=>{
    const root={id:"bundle",file:"bundle.jar",parent:null,archiveChecked:true,registered:0,defined:0,
        expected:{},ran:[],errors:[],missing:[]};
    const child={...root,id:"part",file:"part.jar",parent:"bundle",registered:8,defined:3,
        expected:{main:1},ran:["main:Main"]};
    checkModules(root,[root,child],["part"]);
    for (const diff of [{defined:0},{archiveChecked:false},{missing:["client"]},{errors:["failed"]},
            {ran:[]},{ran:["other:X"]},{parent:"foreign"},{gaps:{stubMethodCalls:2}},
            {expected:{main:1,client:1}},{expected:{main:2}}])
        assert.throws(()=>checkModules(root,[root,{...child,...diff}],["part"]));
    for (const diff of [{defined:1},{registered:1},{parent:"another"},{expected:{main:1}},{archiveChecked:false}])
        assert.throws(()=>checkModules({...root,...diff},[root,child],["part"]));
    for (const ids of [[],["part","missing"],["part","part"]])
        assert.throws(()=>checkModules(root,[root,child],ids));
    assert.throws(()=>checkModules(root,[root,child,child],["part"]));
});
