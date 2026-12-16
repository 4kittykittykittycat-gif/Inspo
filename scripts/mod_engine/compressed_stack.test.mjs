// Recreate a release build's short local names without requiring the minifier.
// A Java frame can be supplied by interpreted bytecode alone.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
function runtime(plain=false) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,setTimeout,clearTimeout,atob,btoa,URL,performance});
    ctx.window=ctx.self=ctx;
    if (plain) vm.runInContext('Object.defineProperty(Error,"prepareStackTrace",{value:undefined,writable:false})',ctx);
    // Rename the declaration and call sites only. String and regexp literals
    // keep their text, just as in a minified release.
    const short=source.replace(/\bstepBgFiber(?=\()/g,"q")
        .replace("defineProperty(stepBgFiber,","defineProperty(q,");
    assert.ok(short.includes("function q(rt,fiber,"));
    vm.runInContext(short,ctx);
    return ctx.EaglerJvmTranslator.createRuntime();
}

for (const plain of [false,true]) test("background Java frames survive minification ("+
        (plain?"text stack":"call sites")+")",()=>{
    const rt=runtime(plain), frames=[];
    const gate="sample/Snapshot", owner="sample/Work";
    rt.registerNativeClass(gate,{superName:"java/lang/Object",staticMethods:{"capture()V"(){
        const ex=rt.makeException("java/lang/IllegalStateException","sample");
        const trace=rt.invokeVirtual(ex,"getStackTrace","()[Ljava/lang/StackTraceElement;",[]);
        for(const el of trace)frames.push([el._className,el._methodName]);
    }}});
    const cp=[null,{tag:10,owner:gate,name:"capture",descriptor:"()V"}];
    rt.defineClass({name:owner,superName:"java/lang/Object",interfaces:["java/lang/Runnable"],
        fields:[],accessFlags:1,cp,methods:[{name:"run",descriptor:"()V",accessFlags:1,
            code:{bytes:new Uint8Array([0xb8,0,1,0xb1]),maxStack:0,maxLocals:1,exceptionTable:[]}}]});
    rt._runBgRunnable(rt.newInstance(owner));
    for(let i=0;i<8&&rt._bgThreads.length;i++)rt.stepBackgroundThreads(10);
    assert.deepEqual(frames,[["sample.Work","run"]]);
});

test("abstract method lookup uses metadata, independent of the function name",()=>{
    const rt=runtime(),owner="sample/Deferred";
    rt.defineClass({name:owner,superName:"java/lang/Object",interfaces:[],fields:[],
        accessFlags:0x601,cp:[null],methods:[{name:"apply",descriptor:"()V",accessFlags:0x401}]});
    const cls=rt.loadClass(owner);
    const get=skip=>rt._getCompiledOrNativeMethod(cls,"apply","()V",null,null,skip);
    const hit=get(false);
    assert.equal(hit.isAbstract,true);
    Object.defineProperty(hit.fn,"name",{value:"x"});
    assert.equal(get(true),null);
    assert.equal(rt._hasConcreteMethodOnIface(owner,"apply","()V"),false);
    assert.throws(()=>hit.fn(),e=>e.__cls==="java/lang/AbstractMethodError");
});
