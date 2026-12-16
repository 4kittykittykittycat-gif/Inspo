import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {readFileSync} from "node:fs";
const context=vm.createContext({console,TextEncoder,TextDecoder,URL,performance,setTimeout,clearTimeout,atob,btoa});
context.self=context.window=context;
// Keep the test fixture out of the browser API. The real bridge supplies
// the same storage that initializers access through Java reflection.
const files=part=>new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+part+".js",import.meta.url);
const script=readFileSync(files("translator"),"utf8");
vm.runInContext(script.replace("function createEngineLoader(rt){",
    "globalThis.engineLoader=createEngineLoader;function createEngineLoader(rt){")
    .replace("return{load,plan,lacksFabric,again,failed,start,invoke,instance,mods,",
        "return{setUpAdapters,installApi,load,plan,lacksFabric,again,failed,start,invoke,instance,mods,"),context);
vm.runInContext(readFileSync(files("bridge"),"utf8"),context);
const r=context.EaglerJvmTranslator.getSharedRuntime();
const l=context.engineLoader(r);
const mod={id:"fixture",ran:[],errors:[]};
l.byId.set(mod.id,mod);
l.installApi();
const api="net/fabricmc/loader/api/";
const loader=r.invokeStatic(api+"FabricLoader","getInstance","()L"+api+"FabricLoader;",[]);
const impl="net/fabricmc/loader/impl/";
const common="net/fabricmc/api/ModInitializer";
const client="net/fabricmc/api/ClientModInitializer";
const mainList="java/util/List",map="java/util/Map";
const list=k=>r.invokeInterface(loader.entrypointStorage.entryMap,map,"get","(Ljava/lang/Object;)Ljava/lang/Object;",[k]);
const provider={__cls:impl+"ModContainerImpl",_meta:{_id:mod.id}};
const create="create(L"+api+"ModContainer;Ljava/lang/String;Ljava/lang/Class;)Ljava/lang/Object;";
const getEntries="(Ljava/lang/String;Ljava/lang/Class;)Ljava/util/List;";
const storage=(name,desc,args)=>r.invokeVirtual(loader.entrypointStorage,name,desc,args);
function add(key,spec,adapter) {
    const type=impl+"entrypoint/EntrypointStorage$NewEntry";
    const entry=r.newInstance(type);
    r.invokeSpecial(entry,type,"<init>","(L"+impl+"ModContainerImpl;L"+api+"LanguageAdapter;Ljava/lang/String;)V",
        [provider,adapter,spec]);
    assert.equal(r.invokeInterface(list(key),mainList,"add","(Ljava/lang/Object;)Z",[entry]),1);
    return entry;
}
test("pre-launch additions follow manifest entries, run on the right side and share the queried instance",()=>{
    const seen=[];
    const register=(name,side,method)=>r.registerNativeClass("fixture/"+name,{
        superName:"java/lang/Object",interfaces:[side],methods:{
            "<init>()V"(){},
            [method+"()V"](){seen.push([name,this,r.currentModId]);}
        }
    });
    register("Declared",common,"onInitialize");
    register("Added",common,"onInitialize");
    register("Client",client,"onInitializeClient");
    r._registerModEntrypoints(mod,{main:["fixture.Declared"]});
    const adapter=r.getStatic(impl+"util/DefaultLanguageAdapter","INSTANCE","L"+impl+"util/DefaultLanguageAdapter;");
    add("main","fixture.Added",adapter);
    add("client","fixture.Client",adapter);
    add("server","fixture.Unknown",adapter);
    const found=r.invokeInterface(loader,api+"FabricLoader","getEntrypoints",
        "(Ljava/lang/String;Ljava/lang/Class;)Ljava/util/List;",["main",r.getClassObject(common)]);
    assert.equal(r.invokeInterface(found,mainList,"size","()I",[]),2);
    assert.equal(l.start(),3);
    assert.equal(l.start(),0);
    assert.deepEqual(mod.errors,[]);
    assert.deepEqual(mod.ran,["main:fixture.Declared","main:fixture.Added","client:fixture.Client"]);
    assert.deepEqual(seen.map(([name])=>name),["Declared","Added","Client"]);
    assert.ok(seen.every(v=>v[2]==="fixture"));
    assert.equal(r.invokeInterface(found,mainList,"get","(I)Ljava/lang/Object;",[1]),seen[1][1]);
});

test("storage additions use the selected adapter and cache by entry and requested type",()=>{
    const metadata=impl+"metadata/EntrypointMetadata";
    r.registerNativeClass("fixture/Metadata",{interfaces:[metadata],methods:{
        "getAdapter()Ljava/lang/String;"(){return "adapter";},
        "getValue()Ljava/lang/String;"(){return "fixture.Callback::run";}
    }});
    const calls=[];
    r.registerNativeClass("fixture/Adapter",{interfaces:[api+"LanguageAdapter"],methods:{
        [create](owner,name,type) {
            calls.push([owner,name,type._internalName]);
            return {__cls:"fixture/Added"};
        }
    }});
    const custom=r.newInstance("fixture/Adapter");
    const adapters=loader.adapterMap;
    const meta=r.newInstance("fixture/Metadata");
    const key="custom";
    const install=()=>storage("add","(L"+impl+"ModContainerImpl;Ljava/lang/String;L"+metadata+";Ljava/util/Map;)V",
        [provider,key,meta,adapters]);
    const has=()=>storage("hasEntrypoints","(Ljava/lang/String;)Z",[key]);
    assert.equal(has(),0);
    assert.throws(install,e=>e.__cls==="java/lang/Exception" && e.detailMessage.includes("adapter"));
    assert.equal(has(),0);
    r.invokeInterface(adapters,map,"put","(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;",["adapter",custom]);
    install();
    assert.equal(has(),1);
    assert.equal(calls.length,0);
    const entries=(k,type)=>r.invokeInterface(loader,api+"FabricLoader","getEntrypoints",getEntries,
        [k,r.getClassObject(type)]);
    const get=(l,i)=>r.invokeInterface(l,mainList,"get","(I)Ljava/lang/Object;",[i]);
    const first=get(entries(key,common),0);
    assert.equal(get(storage("getEntrypoints",getEntries,[key,r.getClassObject(common)]),0),first);
    const lazy=storage("getEntrypointContainers",getEntries,[key,r.getClassObject(common)]);
    assert.equal(r.invokeInterface(get(lazy,0),api+"entrypoint/EntrypointContainer","getEntrypoint","()Ljava/lang/Object;",[]),first);
    assert.deepEqual(calls,[[provider,"fixture.Callback::run",common]]);
    const obj=get(entries(key,"java/lang/Object"),0);
    assert.notEqual(obj,first);
    install();
    assert.notEqual(get(entries(key,common),1),first);
    assert.equal(calls.length,3);
});

test("failed registrations remain visible and never count as initialized",()=>{
    const broken="fixture/BadAdapter";
    r.registerNativeClass(broken,{interfaces:[api+"LanguageAdapter"],methods:{
        [create](){throw r.makeException(api+"LanguageAdapterException","deliberate failure");}
    }});
    add("preLaunch","fixture.Bad",r.newInstance(broken));
    const before=r.currentModId;
    assert.throws(()=>r.invokeInterface(loader,api+"FabricLoader","getEntrypoints",getEntries,
        ["preLaunch",r.getClassObject(common)]),e=>e.__cls===api+"EntrypointException" &&
        e.cause.__cls===api+"LanguageAdapterException");
    assert.equal(l.invoke("preLaunch",common,"onInitialize"),0);
    assert.equal(r.currentModId,before);
    assert.equal(mod.errors.length,1);
    assert.match(mod.errors[0],/fixture.Bad.*deliberate failure/);
    assert.ok(!mod.ran.some(x=>x.includes("Bad")));
});

test("declared language adapters run even for language names with a familiar prefix",()=>{
    const engine=context.engineLoader(r);
    const providerId="fixtureadapter",key="kotlin_fixture";
    const spec="example.Callback::init";
    const made=[];
    const name="fixture/RegisteredAdapter";
    r.registerNativeClass(name,{superName:"java/lang/Object",interfaces:[api+"LanguageAdapter"],methods:{
        "<init>()V"(){made.push(r.currentModId);},
        [create](owner,entry,type){
            made.push([entry,type._internalName]);
            return {__cls:"fixture/Registered",__interfaces:[type._internalName]};
        }
    }});
    const provider={id:providerId,json:{languageAdapters:{[key]:name.replaceAll("/",".")}},errors:[]};
    engine.mods.push(provider);
    engine.byId.set(providerId,provider);
    const saved=r.currentModId;
    engine.setUpAdapters();
    assert.equal(r.currentModId,saved);
    const entry={adapter:key,spec,modId:providerId};
    const first=engine.instance(entry,common);
    assert.equal(engine.instance(entry,common),first);
    assert.equal(first.__cls,"fixture/Registered");
    assert.deepEqual(made,[providerId,[spec,common]]);
    assert.deepEqual(provider.errors,[]);
    assert.throws(()=>engine.instance({...entry,adapter:key+"2",_made:null},common),
        e=>e.__cls===api+"LanguageAdapterException");
});

test("an unknown provider cannot append callbacks on behalf of another mod",()=>{
    const slot=add("server","fixture.Unknown",null);
    slot._mod={...provider,_meta:{_id:"uninstalled"}};
    assert.throws(()=>l.invoke("server",common,"onInitialize"),
        e=>e.__cls===api+"LanguageAdapterException" && e.detailMessage.includes("uninstalled"));
});
