import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");

// Exercise harmless fixture fields. The host may change its answer between
// two accesses, including the read and write of the same atomic operation.
function fieldFixture() {
    const events=[];
    let decide=()=>false;
    const guard={
        isProtectedMember(type,field) { events.push([type,field]);return decide(type,field); },
        isProtectedClass(type) { events.push([type]);return false; }
    };
    const env=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,
        setTimeout,clearTimeout,__webcraftAuthGuard:guard});
    env.self=env.window=env;
    vm.runInContext(source,env);
    const rt=env.EaglerJvmTranslator.createRuntime({});
    const define=(name,superName,interfaces,accessFlags=1,fields=[])=>rt.defineClass({
        name,superName,interfaces,accessFlags,fields,methods:[],cp:[]
    },true);
    const owner="fixture/State", type="fixture/Completion", view="fixture/View";
    define(view,"java/lang/Object",[],0x601);
    define(owner,"java/lang/Object",[],1,[{name:"count",descriptor:"I",accessFlags:0x41}]);
    define(type,owner,[view]);
    const obj=rt.newInstance(type);
    const h={__cls:"java/lang/invoke/VarHandle",_name:"count",_owner:owner,_isStatic:false,_type:"I"};
    const m=rt.nativeClasses.get(h.__cls).methods;
    events.length=0;
    return {events,rt,owner,type,view,change:fn=>{decide=fn;},
        swap:value=>m.getAndSet.call(h,obj,value),
        read:()=>rt.getField(obj,owner,"count","I")};
}

test("canonical class names and descriptors reach the host using the same internal spelling",()=>{
    const {rt,events,owner}=fieldFixture();
    for (const name of ["fixture/State","fixture.State"," [[Lfixture.State; ","Lfixture/State;"]) {
        events.length=0;
        assert.equal(rt.isAuthProtectedMember(name,"count"),false);
        assert.deepEqual(events,[[owner,"count"],[owner]]);
    }
});

test("atomic field updates still check the receiver hierarchy for each read and write",()=>{
    const {events,owner,type,view,swap,read,change}=fieldFixture();
    for(let i=0;i<12;i++) assert.equal(swap(i+1),i);
    for(const cn of [owner,type,view]) {
        const matches=events.filter(([name,field])=>cn===name && field==="count");
        assert.ok(matches.length>=24,cn);
    }
    let calls=0;
    change((cn,field)=>cn===view && field==="count" && ++calls===2);
    assert.throws(()=>swap(55),err=>err.__cls==="java/lang/SecurityException");
    assert.equal(read(),12);
    change(()=>false);
    assert.equal(swap(58),12);
    assert.equal(read(),58);
});
