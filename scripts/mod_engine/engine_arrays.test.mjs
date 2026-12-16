import {strict as assert} from "node:assert";
import test from "node:test";
import vm from "node:vm";
import {readFileSync} from "node:fs";

// A minimal engine export table exercises the actual compiled collection stub,
// including the return through an Object[] and stores back to a shared array.
const context = vm.createContext({console,TextEncoder,TextDecoder,performance,setTimeout,clearTimeout,atob,btoa,URL});
context.window=context.self=context;
const file = new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);
vm.runInContext(readFileSync(file,"utf8"),context);
const owner="fixture/Collection",desc="([Ljava/lang/Object;)[Ljava/lang/Object;";
const table={allocs:[],strings:[owner,"toArray",desc],classes:[[0,0,0,0,[],[1,2,1,1],[]]]};
const r=context.EaglerJvmTranslator.createRuntime({engine:{table,keepStandIns:true}});
const base="fixture/Value",sub="fixture/Child";
r.registerNativeClass(base,{superName:"java/lang/Object"});
r.registerNativeClass(sub,{superName:base});
let calls=0;
r._engine.attach({
    x_thread:()=>({}),
    x_hasNext:cursor=>Number(cursor.length!==0), x_next:cursor=>cursor.shift(),
    x_jdkClass:type=>({type}),
    x_newObjects:({type},n)=>({type,slots:Array(n).fill(null)}),
    x_setL:(e,i,v)=>{e.slots[i]=v;},x_getL:(e,i)=>e.slots[i],
    t_L_L_0(index,self,destination) {
        ++calls;
        // A linked collection can only return the element type it sees.
        const array=r._newObjectArray(destination.type==="Ljava/lang/Object;" ?
            "java/lang/Object" : "fixture/Erased",self.length);
        self.forEach((v,i)=>{array[i]=v;});
        return array;
    }
});
const toArray=r._engine.own(owner,"toArray"+desc);
const call=(values,array)=>toArray(r,{__cls:"java/util/ArrayList",__e:values},array);
const one={__cls:base,__e:{}},two={__cls:sub,__e:{}};
test("new collection arrays retain the caller's component class and elements",()=>{
    const start=calls;
    const target=r._newObjectArray(base,0);
    const fresh=call([one,null,two],target);
    assert.equal(calls,start+1);
    assert.equal(fresh.__cls,"[L"+base+";");
    assert.notEqual(fresh,target);
    assert.deepEqual([...fresh],[one,null,two]);
    assert.equal(call([],target),target);
    const nested=call([fresh],r._newObjectArray(fresh.__cls,0));
    assert.equal(nested.__cls,"["+fresh.__cls);
    assert.equal(nested[0],fresh);
});
test("sufficient capacity reuses the shared array and only clears the first extra slot",()=>{
    const target=r._newObjectArray(base,4);
    target.fill(one);
    target.__e={slots:[one.__e,one.__e,one.__e,one.__e]};
    assert.equal(call([two,one],target),target);
    assert.deepEqual([...target],[two,one,null,one]);
    assert.deepEqual(target.__e.slots,[two.__e,one.__e,null,one.__e]);
    assert.equal(call([one,two,one,two],target),target);
    assert.deepEqual([...target],[one,two,one,two]);
});
test("array store checks preserve the successful prefix and reject incompatible elements",()=>{
    const target=r._newObjectArray(sub,3);
    assert.throws(()=>call([two,one,two],target),e=>e.__cls==="java/lang/ArrayStoreException");
    assert.deepEqual([...target],[two,null,null]);
});

test("engine list views consume their iterator and array factory once",()=>{
    let iterations=0,created=0;
    const list={__cls:"web/engine/List"};
    const factory={__cls:"fixture/Factory"};
    const methods=r.nativeClasses.get(list.__cls).methods;
    const invoke=r.invokeInterface;
    try {
        r.invokeInterface=function(o,c,n,d,args) {
            if (o===list && n==="iterator") {
                ++iterations;
                return {__e:[one,two]};
            }
            if (o===factory && n==="apply") {
                ++created;
                assert.equal(args[0],0);
                return r._newObjectArray(base,0);
            }
            return invoke.call(this,o,c,n,d,args);
        };
        const fresh=methods["toArray(Ljava/util/function/IntFunction;)[Ljava/lang/Object;"].__direct(r,list,factory);
        assert.equal(iterations,1);
        assert.equal(created,1);
        assert.equal(fresh.__cls,"[L"+base+";");
        assert.deepEqual([...fresh],[one,two]);
        assert.throws(()=>methods["toArray"+desc].__direct(r,list,null),e=>e.__cls==="java/lang/NullPointerException");
        assert.equal(iterations,1);
    } finally {
        r.invokeInterface=invoke;
    }
});
