import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

// Exercise the translated instructions, including the branches around cancellation.
// Access the private binding only in the test context.
const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
const src=readFileSync(file,"utf8");
const start="function startWorkerMods(";
assert.ok(src.includes(start));
const script=new vm.Script(src.replace(start,"globalThis.launch=startWorkerMods;\n"+start));
const owner="net/minecraft/server/Main", key="main([Ljava/lang/String;)V";
const callback="org/spongepowered/asm/mixin/injection/callback/CallbackInfo";
const args="[Ljava/lang/String;";
const desc="(L"+callback+";)V",full="("+args+"L"+callback+";)V";
const settings="net/minecraft/server/dedicated/DedicatedServerSettings";

function fixture({cancel=false,fail=false}={}) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    ctx.self=ctx.window=ctx;
    script.runInContext(ctx);
    const engine={table:{allocs:[],strings:[],classes:[]},keepStandIns:true,classBytes:()=>null,ported:{}};
    const rt=ctx.EaglerJvmTranslator.createRuntime({engine});
    const seen=[];
    rt.registerNativeClass(callback,{superName:"java/lang/Object",methods:{
        "<init>(Ljava/lang/String;Z)V"(id,canCancel) {
            assert.equal(rt.asJsString(id),"main");
            this.canCancel=canCancel;
        },
        "isCancelled()Z"() { return this.cancelled ? 1 : 0; }
    }});
    const method=(name,descriptor,target=owner)=>({tag:10,name,descriptor,owner:target});
    const cp=[null,method("bootStrap","()V","net/minecraft/server/Bootstrap"),
        method("handler$first",desc),{tag:7,name:callback},{tag:8,value:"main"},
        method("<init>","(Ljava/lang/String;Z)V",callback),method("handler$second",full),
        method("isCancelled","()Z",callback),method("handler$last",full),{tag:7,name:settings},
        method("timer","()V","fixture/Desktop")];
    const bytes=Uint8Array.of(
        0xb8,0,1,                             // original bootstrap
        1,0xb8,0,2,                           // handler with an unused CallbackInfo
        0xb8,0,10,                            // original desktop code
        0xbb,0,3,0x59,0x13,0,4,4,0xb7,0,5,    // new CallbackInfo("main",true)
        0x3a,40,0x2a,0x19,40,0xb8,0,6,
        0x19,40,0xb6,0,7,0x99,0,4,0xb1,      // return if cancelled
        0x2a,1,0xb8,0,8,                      // final handler
        0xbb,0,9,0x57,0xb1);                  // desktop settings
    const code={bytes,maxStack:4,maxLocals:41,exceptionTable:[]};
    const methods=[{name:"main",descriptor:"("+args+")V",accessFlags:9,code},
        ...[2,6,8].map(i=>({...cp[i],accessFlags:10,code:null}))];
    const c=rt.defineClass({name:owner,superName:"java/lang/Object",interfaces:[],accessFlags:1,
        fields:[],cp,methods});
    c._fromMcPack=true;
    c.methods["handler$first"+desc]=ci=>{
        assert.equal(ci,null);
        seen.push("first");
        if (fail) throw Error("handler failure");
    };
    let passedArgs;
    c.methods["handler$second"+full]=(array,ci)=>{
        seen.push("second");
        assert.equal(array.length,0);
        assert.equal(ci.canCancel,1);
        ci.cancelled=cancel;
        passedArgs=array;
    };
    c.methods["handler$last"+full]=(array,ci)=>{
        assert.equal(array,passedArgs);
        assert.equal(ci,null);
        seen.push("last");
    };
    const mixins={targets:new Set([owner]),launcher:[key,key,"=1+2=1+16=3"]};
    return {rt,seen,c,cp,bytes,mixins,hooks:rt._engine.mixins,run:()=>ctx.launch(rt,mixins)};
}

function withServices({load=25,store=0x3a,factory="create",fail=false}={}) {
    const f=fixture(),{rt,c,cp,bytes,mixins,seen}=f;
    const services="net/minecraft/server/Services",type="L"+services+";";
    const desc="(L"+callback+";"+type+")V",name="handler$withLocal";
    cp.push({tag:10,owner:services,name:factory,
        descriptor:"(Lcom/mojang/authlib/services/MinecraftServicesDiscoveryService;Ljava/io/File;)"+type},
        {tag:10,owner,name,descriptor:desc});
    c.methodDefs[name+desc]={name,descriptor:desc,accessFlags:10,code:null};
    c.methods[name+desc]=(ci,value)=>{
        assert.equal(ci,null);
        if (fail) throw Error("service callback failure");
        seen.push(value);
    };
    c.methodDefs[key].code.bytes=Uint8Array.of(...bytes.slice(0,-1),
        0xb8,0,11,store,25,1,0x19,load,0xb8,0,12,0xb1);
    mixins.launcher[2]="=1+2=1+16=4+3=1";
    rt.registerNativeClass("fixture/Server",{superName:"java/lang/Object",methods:{
        ["services()"+type](){return this.current;}
    }});
    return {...f,deliver:current=>rt._workerServices({__cls:"fixture/Server",current})};
}

test("captured Services comes from each worker and remains unverified until the callback runs",()=>{
    const f=withServices();
    f.run();
    assert.deepEqual(f.seen,["first","second","last"]);
    assert.equal(f.hooks.left.length,0);
    const counts=()=>Object.values(f.hooks.bytecodeOnly);
    assert.deepEqual(counts(),[0]);
    assert.throws(()=>f.deliver(null),/Missing worker/);
    assert.deepEqual(counts(),[0]);
    for (const world of [1,2]) {
        const current={__cls:"net/minecraft/server/Services",world};
        f.deliver(current);
        assert.equal(f.seen.at(-1),current);
        assert.deepEqual(counts(),[world]);
    }
});

test("service captures reject unrelated factories, locals, primitive stores and failing callbacks",()=>{
    for (const options of [{load:24},{store:0x36},{factory:"other"}]) {
        const f=withServices(options);
        f.run();
        assert.equal(f.hooks.left.length,1);
        assert.equal(f.rt._workerServices,undefined);
    }
    const f=withServices({fail:true});
    f.run();
    assert.throws(()=>f.deliver({__cls:"net/minecraft/server/Services"}),/service callback failure/);
    assert.deepEqual(Object.values(f.hooks.bytecodeOnly),[0]);
});

test("worker executes the injected handlers in order without executing the desktop launcher",()=>{
    const f=fixture();
    f.run();
    assert.deepEqual(f.seen,["first","second","last"]);
    assert.equal(f.hooks.left.length,0);
    assert.equal(f.hooks.placed.length,2);
});

test("a cancelled callback stops the remaining handlers and fails startup",()=>{
    const f=fixture({cancel:true});
    assert.throws(f.run,/cancelled/);
    assert.deepEqual(f.seen,["first","second"]);
});

test("an exception from a launcher handler fails startup",()=>{
    const f=fixture({fail:true});
    assert.throws(f.run,/handler failure/);
    assert.deepEqual(f.seen,["first"]);
});

test("instructions outside the boundary and edits needing desktop locals stay visible",()=>{
    for (const change of [
        f=>{ f.bytes[4]=0xb6; },                       // not a static handler
        f=>{ f.cp[2].owner="fixture/Other"; },
        f=>{ f.cp[2].descriptor="(I)V"; },
        f=>{ f.mixins.launcher[2]="=1+3+16=3"; }    // includes a desktop instruction
    ]) {
        const f=fixture();
        change(f);
        f.run();
        assert.deepEqual(f.seen,["second","last"]);
        assert.equal(f.hooks.left.length,1);
    }
    const f=fixture();
    f.mixins.launcher[2]="=1+2=1-1+16=1+2";
    f.run();
    assert.equal(f.hooks.left.length,2);
    assert.deepEqual(f.seen,["first","second","last"]);
});

test("unsupported local reads and branches cannot escape the injected block",()=>{
    for (const change of [
        b=>{ b[23]=39; }, // aload of an unavailable desktop local
        b=>{ b[22]=0x15; }, // iload
        b=>{ b[b.indexOf(0x99)+2]=50; },
        b=>{ b[b.indexOf(0x99)+2]=2; }
    ]) {
        const f=fixture();
        change(f.bytes);
        f.run();
        assert.deepEqual(f.seen,["first"]);
        assert.equal(f.hooks.left.length,1);
    }
});

test("missing transforms, anchors or instruction counts fail explicitly",()=>{
    for (const change of [
        f=>{ f.mixins.launcher=null; },
        f=>{ f.c._fromMcPack=false; },
        f=>{ f.cp[1].name="missing"; },
        f=>{ f.cp[9].name="fixture/Other"; },
        f=>{ f.mixins.launcher[2]="=1+2=1+16=4"; },
        f=>{ f.mixins.launcher[2]="=1+2=1+16=3+"; }
    ]) {
        const f=fixture();
        change(f);
        assert.throws(f.run,/launcher|bootstrap/i);
        assert.deepEqual(f.seen,[]);
    }
    const f=fixture();
    f.mixins.targets.clear();
    f.run();
    assert.deepEqual(f.seen,[]);
});
