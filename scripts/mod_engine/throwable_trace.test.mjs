import {strict as assert} from "node:assert";
import test from "node:test";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const src=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
function fixture(locked=false) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    ctx.window=ctx.self=ctx;
    if (locked) vm.runInContext("Object.defineProperty(Error,'prepareStackTrace',{value:undefined,writable:false,configurable:false})",ctx);
    vm.runInContext(src,ctx);
    return {ctx,...exceptionFixture(ctx.EaglerJvmTranslator.createRuntime())};
}

function exceptionFixture(rt) {
    const exc="java/lang/IllegalArgumentException";
    const cp=[null,{tag:7,name:exc},{tag:10,owner:exc,name:"<init>",descriptor:"()V"},
        {tag:10,owner:"java/lang/Throwable",name:"fillInStackTrace",descriptor:"()Ljava/lang/Throwable;"}];
    const methods=[
        {name:"create",descriptor:"()Ljava/lang/IllegalArgumentException;",accessFlags:9,
            code:{bytes:new Uint8Array([0xbb,0,1,0x59,0xb7,0,2,0xb0]),maxStack:2,maxLocals:0,exceptionTable:[]}},
        {name:"refresh",descriptor:"(Ljava/lang/Throwable;)Ljava/lang/Throwable;",accessFlags:9,
            code:{bytes:new Uint8Array([0x2a,0xb6,0,3,0xb0]),maxStack:1,maxLocals:1,exceptionTable:[]}}
    ];
    const cls=rt.defineClass({name:"example/Source",cp,fields:[],methods,interfaces:[],accessFlags:1,superName:"java/lang/Object"});
    const [create,refresh]=methods.map(m=>rt.compileMethod(cls,m));
    const get=e=>rt.invokeVirtual(e,"getStackTrace","()[Ljava/lang/StackTraceElement;",[]);
    const set=(e,a)=>rt.invokeVirtual(e,"setStackTrace","([Ljava/lang/StackTraceElement;)V",[a]);
    return {create:()=>create(rt,[]),refresh:e=>refresh(rt,[e]),get,set};
}

for (const locked of [true,false]) test("throwable records construction frames across delayed reads, locked="+locked,()=>{
    const {ctx,get,set,create,refresh}=fixture(locked);
    const limit=vm.runInContext("Error.stackTraceLimit",ctx);
    vm.runInContext("Date.now=()=>10000",ctx);
    const many=Array.from({length:320},create);
    assert.equal(vm.runInContext("Error.stackTraceLimit",ctx),limit);
    const last=many.at(-1);
    for (const e of [many[0],last]) {
        const frames=get(e);
        assert.equal(frames[0]?._className,"example.Source");
        assert.equal(frames[0]._methodName,"create");
        assert.equal(vm.runInContext("Error.stackTraceLimit",ctx),limit);
        frames[0]=null;
        assert.equal(get(e)[0]._methodName,"create");
    }
    assert.equal(refresh(last),last);
    assert.equal(get(last)[0]._methodName,"refresh");
    set(many[5],get(last));
    assert.equal(get(many[5])[0]._methodName,"refresh");
    set(many[6],[]);
    assert.equal(get(many[6]).length,0);
    assert.equal(refresh(many[6]),many[6]);
    assert.equal(get(many[6])[0]._methodName,"refresh");
    assert.throws(()=>set(many[2],[null]));
    assert.equal(get(many[2])[0]._methodName,"create");
    assert.equal(vm.runInContext("Error.prepareStackTrace",ctx),undefined);
});
