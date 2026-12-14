// Fabric's supported single-player handshake is a Boolean system property.
// Test public Java lookups with the production bridge installed and absent.
import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const file=name=>new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+name+".js",import.meta.url);
const translator=new vm.Script(readFileSync(file("translator"),"utf8"));
const bridge=new vm.Script(readFileSync(file("bridge"),"utf8"));

function environment(install) {
    const c=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,setTimeout,clearTimeout});
    c.self=c.window=c;
    translator.runInContext(c);
    if (install) bridge.runInContext(c);
    return c.EaglerJvmTranslator;
}

const checked=r=>r.invokeStatic("java/lang/Boolean","getBoolean","(Ljava/lang/String;)Z",["fabric.registry.debug"]);
const property=(r,k)=>r.invokeStatic("java/lang/System","getProperty","(Ljava/lang/String;)Ljava/lang/String;",[k]);
const table={allocs:[],strings:[],classes:[]};

for (const install of [true,false]) {
    test("independent client and server opt into the Fabric handshake, bridge="+install,()=>{
        const client=environment(install).engineMods({side:"client",table}).runtime;
        const server=environment(install).engineMods({side:"server",table}).runtime;
        for (const runtime of [client,server]) {
            assert.equal(checked(runtime),1);
            assert.equal(property(runtime,"fabric.registry.debug"),"true");
            assert.equal(property(runtime,"fabric.registry.debug.writeContentsAsCsv"),null);
        }
        client.invokeStatic("java/lang/System","clearProperty","(Ljava/lang/String;)Ljava/lang/String;",["fabric.registry.debug"]);
        assert.equal(checked(client),0);
        assert.equal(checked(server),1);
    });
}

test("standalone Java translation does not change Fabric properties",()=>{
    const runtime=environment(true).getSharedRuntime();
    assert.equal(checked(runtime),0);
    assert.equal(property(runtime,"fabric.registry.debug"),null);
});
