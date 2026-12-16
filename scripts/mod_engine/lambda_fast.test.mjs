import {strict as assert} from "node:assert";
import test from "node:test";
import {readFileSync} from "node:fs";
import vm from "node:vm";

const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
const source=readFileSync(file,"utf8");
const owner="sample/Callbacks",receiver="L"+owner+";";
const gate="sample/Entry",sam="sample/Call";

function fixture(pooled) {
    // Observe private pool depth only in this disposable VM. Exercise both
    // compiler backends with exactly the same instructions and bootstrap.
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    ctx.self=ctx.window=ctx;
    const code=source.replace("const _CH={","const _CH=globalThis.pool={");
    vm.runInContext(pooled ? code.replace("const SCALAR_STACK_LIMIT=80;","const SCALAR_STACK_LIMIT=1;") : code,ctx);
    const rt=ctx.EaglerJvmTranslator.createRuntime();
    const pool=ctx.pool,state={thrown:null,depth:[]};
    rt.registerNativeClass(gate,{superName:"java/lang/Object",staticMethods:{"check()V"(){
        state.depth.push(pool.sd);
        if (state.thrown) throw state.thrown;
    }}});
    const cp=[null,{tag:10,owner:gate,name:"check",descriptor:"()V"}];
    const methods=[];
    for(const stat of [true,false]) for(let n=0;n<=19;n++) {
        // check(); return fold(args, 1, (s,v) -> 2*s + v);
        const bytes=[0xb8,0,1,4];
        for(let i=0;i<n;i++) bytes.push(5,0x68,0x15,i+(stat?0:1),0x60);
        bytes.push(0xac);
        methods.push({name:stat?"staticCall":"bound",accessFlags:stat?9:1,
            descriptor:"("+"I".repeat(n)+")I",code:{bytes:Uint8Array.from(bytes),
                maxLocals:n+(stat?0:1),maxStack:2,exceptionTable:[]}});
    }
    const cls=rt.defineClass({name:owner,superName:"java/lang/Object",interfaces:[],fields:[],accessFlags:1,cp,methods});
    rt.loadClass(owner);
    const recv=rt.newInstance(owner);
    function bind(kind,captured,arity) {
        const stat=kind===6;
        const all=Array.from({length:captured+arity},(_,i)=>i+3);
        const desc=all.map(()=>"I");
        if(!stat) {all[0]=recv;desc[0]=receiver;}
        const impl={referenceKind:kind,owner,name:stat?"staticCall":"bound",
            descriptor:"("+desc.slice(stat?0:1).join("")+")I"};
        const type={descriptor:"("+desc.slice(captured).join("")+")I"};
        const bootstrap={methodRef:{name:"metafactory",owner:"java/lang/invoke/LambdaMetafactory"},args:[type,impl,type]};
        const site={cls:{name:owner,bootstrapMethods:[bootstrap]},
            indy:{name:"call",bootstrapMethodAttrIndex:0},parsedDesc:{params:desc.slice(0,captured),ret:"L"+sam+";"}};
        const proxy=rt._invokeDynamic(site,all.slice(0,captured));
        const args=all.slice(captured);
        const expected=all.slice(stat?0:1).reduce((s,x)=>2*s+x,1);
        return {call:proxy.__jsCallable,site,args,expected,captures:all.slice(0,captured)};
    }
    return {rt,pool,state,bind};
}

for(const pooled of [false,true]) test("lambda fast calls preserve argument order, throwable identity and caller state ("+
        (pooled?"pooled":"scalar")+")",()=>{
    const {rt,pool,state,bind}=fixture(pooled);
    const witness={};
    const seen=new Set();
    const thrown=rt.makeException("java/lang/IllegalArgumentException","intact");
    pool.SP[2][0]=witness;
    pool.sd=3;
    for(const kind of [6,7,5,9]) {
        for(let cap=kind===7?1:0;cap<=18;cap++) for(const n of new Set([0,1,2,3,18-cap])) {
            if(cap+n>18)continue;
            if(!cap&&!n&&kind!==6) continue;
            const {call,site,args,expected}=bind(kind,cap,n);
            const id=[kind,cap,n].join("/");
            assert.equal(call.name,"lambdaBound",id);
            seen.add(id);
            for(const error of [null,thrown,null,thrown,null]) {
                state.thrown=error;
                if(error) assert.throws(()=>call(...args),e=>e===error,id);
                else assert.equal(call(...args),expected,id);
                assert.equal(state.depth.pop(),pooled?4:3,id);
                assert.equal(pool.sd,3,id);
                assert.equal(pool.SP[2][0],witness,id);
                const plan=site._lambdaPlan;
                assert.ok(kind===5||kind===9?plan.vInv:plan.inv,id);
            }
        }
    }
    assert.equal(seen.size,333);
});

test("calls above the positional limit fall back and missing receivers preserve the Java exception",()=>{
    const {rt,bind}=fixture(false);
    for(const kind of [6,7,5,9]) {
        const {call,site,args,expected}=bind(kind,9,10);
        assert.equal(call(...args),expected);
        assert.equal(call.name,"lambdaAdapt");
        if(kind===6)continue;
        const bound=bind(kind,3,1);
        const proxy=rt._invokeDynamic(bound.site,[null,...bound.captures.slice(1)]);
        assert.throws(()=>proxy.__jsCallable(...bound.args),e=>e.__cls==="java/lang/NullPointerException");
    }
});

for (const pooled of [false,true]) test("compiled capture sites reuse the plan and invalidate aliases ("+
        (pooled?"pooled":"scalar")+")",()=>{
    const {rt}=fixture(pooled);
    const sample="sample/Bind";
    const cp=[null],methods=[],bootstrapMethods=[];
    for(const n of [1,2,3,4,5,6,8,17,18,19]) {
        const params="I".repeat(n);
        const descriptor="("+params+")L"+sam+";";
        const type={descriptor:"()I"};
        const impl={referenceKind:6,owner,name:"overloaded",descriptor:"("+params+")I"};
        rt.registerMemberAlias(owner,impl.name,"staticCall",impl.descriptor);
        const bootstrap={methodRef:{name:"metafactory",owner:"java/lang/invoke/LambdaMetafactory"},args:[type,impl,type]};
        const bootstrapMethodAttrIndex=bootstrapMethods.push(bootstrap)-1;
        const idx=cp.push({tag:18,name:"call",descriptor,bootstrapMethodAttrIndex})-1;
        const bytes=[];
        for(let arg=0;arg<n;arg++)bytes.push(0x15,arg);
        bytes.push(0xba,0,idx,0,0,0xb0);
        methods.push({name:"build",descriptor,accessFlags:9,code:{
            bytes:Uint8Array.from(bytes),maxLocals:n,maxStack:n,exceptionTable:[]}});
    }
    rt.defineClass({name:sample,superName:"java/lang/Object",interfaces:[],fields:[],accessFlags:1,cp,methods,bootstrapMethods});
    rt.loadClass(sample);
    let plans=0;
    const original=rt._invokeDynamic;
    rt._invokeDynamic=function(...args){plans++;return original.apply(this,args);};
    for(const {descriptor,code} of methods) {
        const n=code.maxLocals,proxies=[];
        const start=plans;
        for(let i=0;i<4;i++) {
            const args=Array.from({length:n},(_,k)=>k+i+1);
            const lambda=rt.invokeStatic(sample,"build",descriptor,args);
            proxies.push([lambda,args.reduce((sum,v)=>sum*2+v,1)]);
        }
        for(const [lambda,expected] of proxies) assert.equal(lambda.__jsCallable(),expected);
        assert.equal(plans-start,n>18?4:1,descriptor);
        rt.registerMemberAlias(owner,"overloaded","missing","("+"I".repeat(n)+")I");
        assert.throws(()=>proxies[0][0].__jsCallable(),e=>e.__cls==="java/lang/NoSuchMethodError");
        rt.registerMemberAlias(owner,"overloaded","staticCall","("+"I".repeat(n)+")I");
        assert.equal(proxies[0][0].__jsCallable(),proxies[0][1]);
    }
});
