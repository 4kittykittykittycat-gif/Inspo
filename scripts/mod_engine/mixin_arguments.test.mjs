import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const src=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,URL,setTimeout,clearTimeout,atob,btoa});
ctx.self=ctx.window=ctx;
vm.runInContext(src.replace("function planClass(","globalThis.plan=planClass; function planClass("),ctx);

function fixture(isStatic) {
    const table={allocs:[],strings:[],classes:[]};
    const rt=ctx.EaglerJvmTranslator.createRuntime({engine:{table,keepStandIns:true,classBytes:()=>null,ported:{}}});
    const name="fixture/Host",type="fixture/Context";
    rt.registerNativeClass(type,{superName:"java/lang/Object"});
    const descriptor="(JL"+type+";)I",key="run"+descriptor;
    const cp=[null,{tag:10,owner:name,name:"handler$head",descriptor:"()V"}];
    const method=bytes=>({name:"run",descriptor,accessFlags:isStatic?9:1,
        code:{bytes:new Uint8Array(bytes),maxLocals:4,maxStack:4,exceptionTable:[]}});
    // The transformed Java body returns three. The linked body has a
    // distinguishable return to prove which path was taken on every call.
    const before={name,cp,methods:[method([6,0xac])]};
    const md=method([0xb8,0,1,6,0xac]);
    const after={name,cp:[...cp],methods:[md]};
    const plan=ctx.plan(before,after,[key,key,"+1=2"],()=>({returns:1,maker:null}));
    assert.equal(plan.split,1);
    assert.equal(plan.left.length,0);
    const entry="web$own$run";
    after.methods.push({...md,name:entry,code:null},
        {name:"handler$head",descriptor:"()V",accessFlags:9,code:null});
    const c=rt.defineClass({...after,superName:"java/lang/Object",interfaces:[],accessFlags:1,fields:[]});
    const calls=[];
    const self={__cls:name};
    c.methods["handler$head()V"]=()=>calls.push("head");
    c.methods[entry+descriptor]=function(j,o){
        if (!isStatic) assert.equal(this,self);
        assert.equal(j,9n);
        calls.push(o);
        return 7;
    };
    const fn=rt.compileMethod(c,md);
    const args=o=>isStatic?[9n,o]:[self,9n,o];
    return {calls,local:{__cls:type},engine:{__cls:type,__e:{}},peer:{__cls:type,__e:{},__ev:new Map()},
        run:o=>fn(rt,args(o)),direct:o=>fn.__direct(rt,...args(o))};
}

for (const isStatic of [true,false]) {
    test("split "+(isStatic?"static":"instance")+" methods choose a body before executing the first callback",()=>{
        const f=fixture(isStatic);
        assert.equal(f.run(f.local),3);
        assert.equal(f.direct(f.engine),7);
        assert.equal(f.run(f.peer),3);
        assert.equal(f.direct(null),7);
        assert.equal(f.run(f.engine),7);
        assert.equal(f.direct(f.local),3);
        assert.deepEqual(f.calls,["head","head",f.engine,"head","head",null,"head",f.engine,"head"]);
    });
}
