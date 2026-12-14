import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const path=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
const code=new vm.Script(readFileSync(path,"utf8"));
const owner="sample/Registry",reader="value()I",helper="build()I",init="<clinit>()V";

// Original bytecode reads a value computed by a class initializer. The
// browser accessor has its own body, which returns a distinguishable one.
function bytes(port,fail=false) {
    const short=n=>[n>>>8,n&255];
    const utf=s=>[1,...short(s.length),...Buffer.from(s)];
    const pool=[
        utf(owner),[7,0,1],utf("java/lang/Object"),[7,0,3],utf("state"),utf("I"),
        [12,0,5,0,6],[9,0,2,0,7],utf("value"),utf("()I"),utf("build"),
        [12,0,11,0,10],[10,0,2,0,12],utf("<clinit>"),utf("()V"),utf("Code")
    ];
    const method=(access,name,desc,ops)=>[0,access,0,name,0,desc,0,1,0,16,
        0,0,...short(12+ops.length),0,2,0,0,0,0,...short(ops.length),...ops,0,0,0,0];
    return Uint8Array.of(0xca,0xfe,0xba,0xbe,0,0,0,61,...short(pool.length+1),...pool.flat(),
        0,33,0,2,0,4,0,0,0,1,0,10,0,5,0,6,0,0,0,3,
        ...method(9,9,10,port?[4,0xac]:[0xb2,0,8,0xac]),
        ...method(10,11,10,fail?[4,3,0x6c,0xac]:[7,0xac]),
        ...method(8,14,15,[0xb8,0,13,0xb3,0,8,0xb1]),0,0);
}

function fixture({fail=false,readers=[reader],flags=3,trigger=helper}={}) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    ctx.self=ctx.window=ctx;
    code.runInContext(ctx);
    const table={allocs:[],strings:[owner,"java/lang/Object","value","()I"],
        classes:[[0,1,33,0,[],[2,3,9,flags],[]]]};
    const ported={[owner]:[[reader],[],{},0,[helper,init],[],[init,helper],readers]};
    const r=ctx.EaglerJvmTranslator.createRuntime({engine:{table,keepStandIns:true,ported,
        classBytes:()=>bytes(true,fail),officialBytes:()=>bytes(false,fail)}});
    const em=r._engine;
    const replaced=[];
    em.attach({x_thread:()=>({}),x_flag(){},x_replace:(id,on)=>replaced.push([id,on]),
        x_initializeClass(){},c_0:()=>({}),t__I_0:()=>1});
    const c=r._resolveClassNoInit(owner);
    if (trigger) em.redirect(owner,[trigger]);
    const count=()=>em.mixins.bytecodeOnly[owner+"."+trigger];
    const native=()=>em.imports.r__I(0,null);
    const js=()=>r.invokeStatic(owner,"value","()I",[]);
    return {em,c,count,replaced,js,native};
}

test("only transformed helpers and initializers activate removed static setup",()=>{
    const plain=fixture({trigger:null});
    plain.em.restoreCallers();
    assert.equal(plain.js(),1);
    assert.deepEqual(plain.replaced,[]);
    for (const trigger of [helper,init]) for (const first of ["native","js"]) {
        const t=fixture({trigger});
        t.em.restoreCallers();
        assert.equal(t.c.initState,0);
        assert.equal(t.count(),0);
        assert.deepEqual(t.replaced,[[0,1]]);
        assert.equal(t[first](),4);
        assert.equal(t.js(),4);
        assert.equal(t.native(),4);
        assert.equal(t.c.initState,2);
        assert.equal(t.count(),1);
    }
});

test("a failed initializer propagates and cannot be retried or counted",()=>{
    const t=fixture({fail:true});
    t.em.restoreCallers();
    assert.throws(t.js,e=>e.__cls==="java/lang/ExceptionInInitializerError" &&
        e.cause?.__cls==="java/lang/ArithmeticException");
    assert.throws(t.js,e=>e.__cls==="java/lang/NoClassDefFoundError");
    assert.equal(t.c.initState,3);
    assert.equal(t.count(),0);
});

test("missing, unhooked and conflicting readers cannot silently activate a new initializer",()=>{
    for (const settings of [{readers:[]},{readers:[reader,"absent()I"]},{flags:1},{flags:2}]) {
        const t=fixture(settings);
        assert.throws(()=>t.em.restoreCallers(),/Cannot restore initializer/);
        assert.deepEqual(t.replaced,[]);
        assert.equal(t.count(),0);
    }
    const t=fixture();
    t.em.redirect(owner,[reader]);
    assert.throws(()=>t.em.restoreCallers(),/Cannot restore initializer reader/);
});
