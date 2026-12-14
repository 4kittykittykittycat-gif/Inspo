import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const ctx=vm.createContext({console,TextEncoder,TextDecoder,URL,performance,setTimeout,clearTimeout,atob,btoa});
ctx.self=ctx.window=ctx;
for (const part of ["translator","bridge"]) {
    const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+part+".js",import.meta.url);
    vm.runInContext(readFileSync(file,"utf8"),ctx);
}
const r=ctx.EaglerJvmTranslator.getSharedRuntime();
function make(type,desc="()V",...args) {
    const obj=r.newInstance(type);
    r.invokeSpecial(obj,type,"<init>",desc,args);
    return obj;
}
const invoke=(obj,name,desc,...args)=>r.invokeVirtual(obj,name,desc,args);
const gson=make("com/google/gson/Gson");
const value="🌿\n漢字\u0000\"";
const json=JSON.stringify(value);
const append=(w,v=value)=>invoke(gson,"toJson","(Ljava/lang/Object;Ljava/lang/Appendable;)V",v,w);
const text=w=>invoke(w,"toString","()Ljava/lang/String;");
const close=w=>invoke(w,"close","()V");

test("Gson writes strings, trees, nulls and typed values to character destinations",()=>{
    const tree=r.invokeStatic("com/google/gson/JsonParser","parseString",
        "(Ljava/lang/String;)Lcom/google/gson/JsonElement;",['{"n":2}']);
    const type=r.invokeVirtual(value,"getClass","()Ljava/lang/Class;",[]);
    for(const name of ["java/io/StringWriter","java/io/CharArrayWriter","java/lang/StringBuilder","java/lang/StringBuffer"]) {
        const w=make(name);
        append(w);
        append(w,null);
        invoke(gson,"toJson","(Lcom/google/gson/JsonElement;Ljava/lang/Appendable;)V",tree,w);
        invoke(gson,"toJson","(Ljava/lang/Object;Ljava/lang/reflect/Type;Ljava/lang/Appendable;)V",value,type,w);
        assert.equal(text(w),json+'null{"n":2}'+json,name);
    }
    assert.equal(invoke(gson,"toJson","(Ljava/lang/Object;Ljava/lang/reflect/Type;)Ljava/lang/String;",value,type),json);
    assert.throws(()=>append(null),e=>e.__cls==="java/lang/NullPointerException");
});

test("Gson leaves a buffered UTF-8 file open for the caller",()=>{
    const path="gson-regression.json";
    const file=make("java/io/FileWriter","(Ljava/lang/String;)V",path);
    const w=make("java/io/BufferedWriter","(Ljava/io/Writer;)V",file);
    const read=()=>new TextDecoder().decode(r.__bridgeCtx._io.readFile(path));
    append(w);
    assert.equal(read(),"");
    invoke(w,"flush","()V");
    assert.equal(read(),json);
    append(w);
    close(w);
    assert.equal(read(),json+json);
    assert.throws(()=>append(w),e=>e.__cls==="com/google/gson/JsonIOException" &&
        r.isInstanceOf(e,"com/google/gson/JsonParseException") &&
        invoke(e,"getCause","()Ljava/lang/Throwable;").__cls==="java/io/IOException");
    assert.equal(read(),json+json);
});

test("Gson preserves append overloads and wraps only IOExceptions",()=>{
    const name="fixture/Append";
    let error;
    r.registerNativeClass(name,{superName:"java/lang/Object",interfaces:["java/lang/Appendable"],methods:{
        "append(C)Ljava/lang/Appendable;"(){throw Error("wrong overload");},
        "append(Ljava/lang/CharSequence;)Ljava/lang/Appendable;"(s){
            if(error) throw error;
            this.received=s;
            return this;
        }
    }});
    const a=r.newInstance(name,[]);
    append(a);
    assert.equal(a.received,json);
    error=r.makeException("java/io/FileNotFoundException","gone");
    assert.throws(()=>append(a),e=>e.__cls==="com/google/gson/JsonIOException" &&
        invoke(e,"getCause","()Ljava/lang/Throwable;")===error);
    error=r.makeException("java/lang/IllegalStateException","state");
    assert.throws(()=>append(a),e=>e===error);
});
