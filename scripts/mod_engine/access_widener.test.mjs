import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

const context=vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
context.window=context.self=context;
const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
vm.runInContext(readFileSync(file,"utf8"),context);
const rt=context.EaglerJvmTranslator.createRuntime({});

function definition(name) {
    return {name,superName:"java/lang/Object",accessFlags:0x14,interfaces:[],cp:[null],
        fields:[{name:"value",descriptor:"I",accessFlags:0x1a},{name:"hidden",descriptor:"J",accessFlags:2}],
        methods:[{name:"find",descriptor:"()I",accessFlags:0x12},
            {name:"find",descriptor:"(I)I",accessFlags:4},{name:"find",descriptor:"([Lfixture/Owner;)I",accessFlags:2}]};
}

function access(cls) {
    return [cls.accessFlags,...cls.fields.map(f=>f.accessFlags),...cls.methods.map(m=>m.accessFlags)];
}

const header="accessWidener v2 named\r\n";
const rules=name=>header+
    "transitive-extendable class "+name+"\n"+
    "mutable field "+name+" value I # keep static\n"+
    "accessible method "+name+" find (I)I\n"+
    "extendable method "+name+" find (I)I\n"+
    "accessible invalid "+name+"\n"+
    "accessible method "+name+" missing\n";

test("access rules reach both previously defined and subsequently defined classes",()=>{
    const early=definition("fixture/Early"),late=definition("fixture/Late");
    rt.defineClass(early);
    assert.equal(rt.loadAccessWidener(rules(early.name)+rules(late.name)),8);
    rt.defineClass(late);
    assert.deepEqual(access(early),[1,9,2,0x12,1,2]);
    assert.deepEqual(access(late),access(early));
    assert.equal(rt.loadAccessWidener("accessible method "+early.name+" find ()I"),1);
    assert.deepEqual(access(early),[1,9,2,1,1,2]);
    assert.deepEqual(access(late),[1,9,2,0x12,1,2]);
});

test("canonical class, field, overload and array component aliases are respected",()=>{
    rt.registerAlias("source/Owner","fixture/Owner");
    rt.registerMemberAlias("fixture/Owner","x","value","I");
    rt.registerMemberAlias("fixture/Owner","f","find","([Lsource/Owner;)I");
    assert.equal(rt.loadAccessWidener(header+"accessible field source/Owner x I\n"+
        "accessible method source/Owner f ([Lsource/Owner;)I"),2);
    const cls=definition("fixture/Owner");
    rt.defineClass(cls);
    assert.deepEqual(access(cls),[0x14,9,2,0x12,4,1]);
});

test("a later alias does not lose the original owner of a member rule",()=>{
    rt.loadAccessWidener("accessible method fixture/Raw find ()I");
    rt.registerAlias("fixture/Raw","fixture/Renamed");
    const raw=definition("fixture/Raw");
    rt._applyAccessWidener(raw);
    assert.deepEqual(access(raw),[0x14,0x1a,2,1,4,2]);
});

test("each rule file scans an already defined owner once and skips unrelated members",()=>{
    const owner=definition("fixture/Many");
    rt.defineClass(owner);
    const apply=rt._applyAccessWidener;
    let passes=0;
    rt._applyAccessWidener=function(c){if (c===owner) passes++; return apply.call(this,c);};
    try {
        assert.equal(rt.loadAccessWidener(rules(owner.name)),4);
        assert.equal(passes,1);
    } finally { rt._applyAccessWidener=apply; }
    const unrelated=definition("fixture/Other");
    const skipped=()=>{ throw Error("Unnecessary member walk"); };
    Object.defineProperty(unrelated,"methods",{get:skipped});
    Object.defineProperty(unrelated,"fields",{get:skipped});
    rt._applyAccessWidener(unrelated);
    assert.equal(unrelated.accessFlags,0x14);
});
