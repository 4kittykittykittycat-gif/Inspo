import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

// Run both conversion paths in the real translator with just the time exports.
const context=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
context.window=context.self=context;
const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
vm.runInContext(readFileSync(file,"utf8"),context);
const table={classes:[],strings:[],allocs:[]};
const standalone=context.EaglerJvmTranslator.createRuntime({engine:{table,keepStandIns:true}});
context.__minecraftEngineMode={table,keepStandIns:true};
const bridge=new URL("minecraft-web-jvm-bridge.js",file);
vm.runInContext(readFileSync(bridge,"utf8"),context);
const shared=context.EaglerJvmTranslator.getSharedRuntime();
assert.ok(shared.__bridgeInstalled);
for (const r of [standalone,shared]) r._engine.attach({
    x_thread:()=>({}),
    x_time:(kind,seconds,nanos)=>({kind,seconds,nanos}),
    x_timeSeconds:e=>e.seconds,
    x_timeNanos:e=>e.nanos
});

function roundTrip(r,kind,seconds,nanos) {
    const engine=r._engine;
    const duration=kind===-38;
    const name=duration?"java/time/Duration":"java/time/Instant";
    const create=duration?"ofSeconds":"ofEpochSecond";
    const get=duration?"getSeconds":"getEpochSecond";
    const input=r.invokeStatic(name,create,"(JJ)L"+name+";",[seconds,BigInt(nanos)]);
    const e=engine.toE(input);
    assert.deepEqual(e,{kind,seconds,nanos});
    assert.equal(engine.imports.other(kind,e),input);
    // A separate object from the engine cannot use the identity cache.
    const fresh={...e};
    const output=engine.imports.own(kind,fresh);
    assert.equal(r.invokeVirtual(output,get,"()J",[]),seconds);
    assert.equal(r.invokeVirtual(output,"getNano","()I",[]),nanos);
    assert.equal(engine.toE(output),fresh);
    assert.equal(engine.imports.other(kind,fresh),output);
    if (duration && seconds===-1n && nanos===999000000)
        assert.equal(r.invokeVirtual(output,"toString","()Ljava/lang/String;",[]),"PT-0.001S");
}

test("an engine duration keeps negative fractional seconds and both long boundaries",()=>{
    for (const [s,n] of [[-1n,999000000],[-1n,999999999],[0n,0],[0n,1],[23n,123456789],
            [-(1n<<63n),0],[(1n<<63n)-1n,999999999]])
        for (const r of [standalone,shared]) roundTrip(r,-38,s,n);
});

test("engine instants retain nanoseconds across the epoch and beyond the JS date range",()=>{
    for (const [s,n] of [[-1n,999999999],[0n,0],[0n,123],[9999999999999999n,987654321],
            [-31557014167219200n,0],[31556889864403199n,999999999]])
        for (const r of [standalone,shared]) roundTrip(r,-39,s,n);
});
