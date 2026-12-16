import {strict as assert} from "node:assert";
import test from "node:test";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import {exceptionFixture} from "./probe/throwable_fixture.mjs";

const src=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
function fixture(locked=false) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    ctx.window=ctx.self=ctx;
    if (locked) vm.runInContext("Object.defineProperty(Error,'prepareStackTrace',{value:undefined,writable:false,configurable:false})",ctx);
    vm.runInContext(src,ctx);
    return {ctx,...exceptionFixture(ctx.EaglerJvmTranslator.createRuntime())};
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
