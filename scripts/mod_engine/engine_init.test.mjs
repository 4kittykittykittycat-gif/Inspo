import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const source=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const script=new vm.Script(source);
const root="fixture/Base",middle="fixture/Middle",name="fixture/Child";
const clinit="<clinit>()V";

function fixture({fail=false,legacy=false}={}) {
    const context=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
    context.window=context.self=context;
    script.runInContext(context);
    const table={allocs:[],strings:[root,middle,"flag","I","fixture/NativeDefault","work","()I"],classes:[
        [0,-1,1,0,[],[],[2,3,8,1]], [1,0,1,0,[],[],[]], [4,-1,0x601,0,[],[5,6,1,1],[]]
    ]};
    const r=context.EaglerJvmTranslator.createRuntime({engine:{table,keepStandIns:true,classBytes:()=>null,ported:{}}});
    const calls=[];
    const refs=[{owner:root},{owner:middle},{owner:"fixture/NativeDefault"}];
    const engine={
        x_thread:()=>({}),c_0:i=>refs[i],
        x_initializeClass({owner}) {
            calls.push(owner);
            if (fail) throw r.makeException("java/lang/LinkageError","bad initializer");
            // Recursive access by an initializing class must not start it again.
            r._ensureInitialized(r._resolveClassNoInit(owner));
        },
        t__I_0() { calls.push("read");return 42; }
    };
    if (legacy) delete engine.x_initializeClass;
    r._engine.attach(engine);
    const define=child=>{
        const c=r.defineClass({name:child,superName:middle,interfaces:[],accessFlags:1,
            fields:[],cp:[],methods:[{name:"<clinit>",descriptor:"()V",accessFlags:8,code:null}]},true);
        c.methods[clinit]=()=>calls.push(child);
    };
    define(name);
    define(name+"2");
    const find=(owner,init)=>r.invokeStatic("java/lang/Class","forName",
        "(Ljava/lang/String;ZLjava/lang/ClassLoader;)Ljava/lang/Class;",[owner.replaceAll("/","."),init?1:0,null]);
    return {r,calls,find};
}

test("class lookup is passive, then engine ancestors initialize once before translated subclasses",()=>{
    const {r,calls,find}=fixture();
    r._resolveClassNoInit(name);
    find(middle,false);
    find(name,false);
    assert.deepEqual(calls,[]);
    r.loadClass(name);
    r.loadClass(name);
    find(name+"2",true);
    assert.deepEqual(calls,[root,middle,name,name+"2"]);
});

test("active Class.forName initializes the engine even without static fields",()=>{
    const {calls,find}=fixture();
    find(middle,true);
    assert.deepEqual(calls,[root,middle]);
    find(root,true);
    find(name,true);
    assert.deepEqual(calls,[root,middle,name]);
});

test("failed parent initialization prevents the child and is not retried",()=>{
    const {r,calls}=fixture({fail:true});
    assert.throws(()=>r.loadClass(name),e=>e.__cls==="java/lang/LinkageError");
    for(const cn of [name,name+"2",middle,root])
        assert.throws(()=>r._ensureInitialized(r._resolveClassNoInit(cn)),e=>e.__cls==="java/lang/NoClassDefFoundError");
    assert.deepEqual(calls,[root]);
});

test("an older linked engine can use its inherited field reader",()=>{
    const {r,calls}=fixture({legacy:true});
    r.loadClass(name);
    assert.deepEqual(calls,["read",name]);
});

function defaults() {
    const {calls,r}=fixture();
    function define(child,interfaces,flag=1,isClass=false) {
        const methods=[{name:"<clinit>",descriptor:"()V",accessFlags:8,code:null}];
        if (!isClass) methods.push({name:"work",descriptor:"()I",accessFlags:flag,code:null});
        const c=r.defineClass({name:"fixture/"+child,superName:"java/lang/Object",interfaces:interfaces.map(x=>"fixture/"+x),
            accessFlags:isClass ? 1 : 0x601,fields:[],cp:[],methods},true);
        c.methods[clinit]=()=>calls.push(child);
    }
    define("Ancestor",[]);
    define("Left",["Ancestor"]);
    define("OnlyPrivate",["Left"],2);
    define("OnlyStatic",[],9);
    define("Right",["Ancestor","NativeDefault"]);
    define("Other",[],0x401);
    define("Bottom",["OnlyPrivate","Right","OnlyStatic","Other"],0,true);
    return {calls,r};
}

test("classes initialize default-bearing ancestors left to right, including engine interfaces",()=>{
    const {calls,r}=defaults();
    r.loadClass("fixture/Bottom");
    assert.deepEqual(calls,["Ancestor","Left","fixture/NativeDefault","Right","Bottom"]);
    r.loadClass("fixture/Right");
    assert.equal(calls.length,5);
});

test("active interface use initializes only that interface until a class needs its ancestors",()=>{
    const {calls,r}=defaults();
    r.loadClass("fixture/Right");
    assert.deepEqual(calls,["Right"]);
    r.loadClass("fixture/Bottom");
    assert.deepEqual(calls,["Right","Ancestor","Left","fixture/NativeDefault","Bottom"]);
});