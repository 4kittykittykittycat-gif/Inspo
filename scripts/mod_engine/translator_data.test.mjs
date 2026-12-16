import test from "node:test";
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import vm from "node:vm";

// Observe the expanded tables in a disposable translator. The hashes below
// cover the logical entries of the previous uncompressed tables (4f4a4ea),
// independent of the string encoding and minifier.
const path = name=>new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+name+".js",import.meta.url);
const c=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,setTimeout,clearTimeout});
c.self=c.window=c;
let source=readFileSync(path("translator"),"utf8");
for (const [marker,probe] of [
    ["function decodeModifiedUtf8(bytes,offset,length){","globalThis.decode=decodeModifiedUtf8;"],
    ["const stdKeys=_OK(throwableCtors);","globalThis.exceptionRows=rows;"],
    ["const blkOf=(cp)=>","globalThis.blocks=ubMap;"]
]) {
    assert.equal(source.split(marker).length,2,marker);
    source=source.replace(marker,probe+"\n"+marker);
}
vm.runInContext(source,c);
vm.runInContext(readFileSync(path("bridge"),"utf8"),c);
const runtime=c.EaglerJvmTranslator.getSharedRuntime();
const hash=data=>createHash("sha256").update(JSON.stringify(data)).digest("hex");

test("every JDK exception retains its parent and constructor descriptors",()=>{
    const rows=c.exceptionRows;
    assert.equal(rows.length,405);
    const seen=new Set(["java/lang/Object"]);
    for(const [name,sup] of rows) {
        assert.ok(seen.has(sup),name+" extends "+sup);
        assert.ok(runtime.nativeClasses.has(name),name);
        assert.ok(!seen.has(name),name);
        seen.add(name);
    }
    assert.equal(hash(rows),"4d45f35a5ecbe23a6f233ca5d1b5e79a7079590de76a933df1fdcac9a310582e");
});

test("UnicodeBlock aliases and code point ranges resolve to the correct singleton fields",()=>{
    const block=runtime.nativeClasses.get("java/lang/Character$UnicodeBlock");
    const {forName,of}=block.staticMethods;
    const fields=block.staticFields;
    const aliases=Object.keys(c.blocks).sort().map(key=>{
        const resolved=forName(key);
        assert.equal(resolved,fields[c.blocks[key]._name],key);
        return [key,resolved._name];
    });
    assert.equal(aliases.length,782);
    assert.equal(Object.keys(fields).length,339);
    const starts=[];
    let prev;
    for(let cp=0;cp<=0x10ffff;cp++) {
        const value=of(cp);
        if(prev===value)continue;
        if(value!==null)assert.equal(value,fields[value._name]);
        starts.push([cp,value?._name]);
        prev=value;
    }
    assert.equal(hash([Object.keys(fields),aliases,starts]),"6fceb2d12d3cc21c33a07cd57136177764ac8b8461dfc193247c95ea9e2d00bb");
});

test("modified UTF-8 handles collisions, non-zero offsets and mutated backing buffers",()=>{
    const strings=["","Z","aa","xyz","same_prefix_a_suffix","same_prefix_b_suffix","same_prefix_a_suffix",
        ...[8,16,23,24,25,255,256,257,4096].map(n=>"B".repeat(n))];
    for(const s of strings) {
        const bytes=new TextEncoder().encode("["+s+"]");
        assert.equal(c.decode(bytes,1,s.length),s);
        bytes.fill(0);
        assert.equal(c.decode(new TextEncoder().encode(s),0,s.length),s);
    }
    // Includes modified NUL and the surrogate pair for U+1F600.
    const input=Uint8Array.of(0x61,0xc0,0x80,0xed,0xa0,0xbd,0xed,0xb8,0x80,0x62);
    assert.equal(c.decode(input,0,input.length),"a\0😀b");
    assert.equal(c.decode(input,3,3),"\ud83d");
});
