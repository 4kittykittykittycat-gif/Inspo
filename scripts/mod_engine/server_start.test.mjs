import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

// Use the translator's real bytecode walker and binding code without exposing private functions in the browser.
const context = vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
context.window = context.self = context;
const file = new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
const start = "function serverStart(";
const src = readFileSync(file,"utf8");
assert.ok(src.includes(start));
vm.runInContext(src.replace(start,"globalThis.bindStartup=serverStart;\n"+start),context);

const worker = "net/minecraft/client/web/WebWorkerServer";
const owner = "net/minecraft/server/dedicated/DedicatedServer";
const key = "initServer()Z";
const callback = "org/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable";
const descriptor = "(L"+callback+";)V";
const before = "handler$before";
const after = "handler$after";

function fixture({body=true,first=descriptor,hook=()=>{},badResult=false,launcherOnly=false}={}) {
    const calls=[], warnings=[], unhooked=[];
    const cp = [null,{owner,name:before,descriptor:first},{owner,name:"loadLevel",descriptor:"()V"},
        {owner,name:after,descriptor}];
    const bytes = Uint8Array.of(0x2a,0x2b,0xb7,0,1,0x2a,0xb6,0,2,0x2a,0x2b,0xb7,0,3,0x04,0xac);
    const bindings={};
    const bind = kind => (cls,k,fn)=>{
        assert.equal(cls,worker);
        assert.equal(k,key);
        assert.equal(bindings[kind],undefined);
        bindings[kind]=fn;
    };
    const self = {};
    const rt = {
        _modLoader:launcherOnly?{mixins:{targets:new Set(["net/minecraft/server/Main"])}}:null,
        _engine:{
            own:(cls,k)=>{
                assert.equal(cls,worker);
                assert.equal(k,key);
                return body ? (r,target)=>{
                    assert.equal(r,rt);
                    assert.equal(self,target);
                    calls.push("world");
                    return 1;
                } : null;
            },
            replace:bind("native"),answer:bind("translated"),mixins:{unhooked}
        },
        _resolveClassNoInit(cls) {
            assert.equal(cls,owner);
            return {methodDefs:{[key]:{code:{bytes:launcherOnly?Uint8Array.of(4,0xac):bytes}}},cp};
        },
        newInstance(cls) { assert.equal(cls,callback); return {}; },
        invokeSpecial(target,cls,name,desc,args) {
            if (name==="<init>") {
                assert.equal(cls,callback);
                assert.equal(args[0],"initServer");
                target.value=args[2];
                return;
            }
            assert.equal(cls,owner);
            assert.equal(target,self);
            assert.equal(desc,descriptor);
            calls.push(name);
            hook(name,args[0]);
        },
        invokeVirtual(cir,name) {
            if (name==="isCancelled") return cir.cancelled;
            assert.equal(name,"getReturnValueZ");
            if (badResult) throw Error("invalid result");
            return cir.value;
        }
    };
    const count=context.bindStartup(rt,(message,error)=>warnings.push({message,error}));
    if (launcherOnly) rt._workerServices=target=>{
        assert.equal(target,self);
        calls.push("services");
    };
    return {calls,warnings,unhooked,count,bindings,invoke:route=>bindings[route](rt,self)};
}

for (const route of ["native","translated"]) {
    test(route+" startup delivers a late launcher capture before the world without initServer injections",()=>{
        const f=fixture({launcherOnly:true});
        assert.equal(f.count,0);
        assert.equal(f.invoke(route),1);
        assert.deepEqual(f.calls,["services","world"]);
        assert.deepEqual(f.warnings,[]);
    });
    test(route+" startup dispatches around the world body exactly once",()=>{
        const f=fixture({hook:(name,cir)=>{
            if (name===after) {
                assert.equal(cir.value,1);
                cir.value=0;
            }
        }});
        assert.equal(f.count,2);
        assert.equal(f.invoke(route),0);
        assert.deepEqual(f.calls,[before,"world",after]);
        assert.deepEqual(f.warnings,[]);
    });
    test(route+" cancellation returns the callback value without opening the world",()=>{
        const f=fixture({hook:(_,cir)=>{cir.cancelled=true;cir.value=1;}});
        assert.equal(f.invoke(route),1);
        assert.deepEqual(f.calls,[before]);
        assert.deepEqual(f.warnings,[]);
    });
}

test("all unsupported startup bindings are reported",()=>{
    const f=fixture({body:false});
    assert.equal(f.count,0);
    assert.equal(f.unhooked.length,2);
    assert.equal(f.warnings.length,2);
    assert.deepEqual(f.bindings,{});
    const partial=fixture({first:"(IL"+callback+";)V"});
    assert.equal(partial.count,1);
    assert.equal(partial.unhooked.length,1);
    assert.equal(partial.warnings.length,1);
    assert.equal(partial.invoke("translated"),1);
    assert.deepEqual(partial.calls,["world",after]);
});

test("report callback and result errors even if a world can still open",()=>{
    const f=fixture({badResult:true,hook:name=>{if (name===before) throw Error("bad callback");}});
    assert.equal(f.invoke("translated"),1);
    assert.deepEqual(f.calls,[before,"world",after]);
    assert.deepEqual(f.warnings.map(w=>w.error.message),["bad callback","invalid result"]);
});
