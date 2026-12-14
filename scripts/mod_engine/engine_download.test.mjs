import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import vm from "node:vm";
import {gzipSync} from "node:zlib";

const src=readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url),"utf8");
const env=vm.createContext({Response,ReadableStream,TextDecoder,Uint8Array,DecompressionStream,URL,
    TextEncoder,console,performance,atob,btoa,setTimeout,clearTimeout});
env.self=env.window=env;
const marker="function engineGunzip(u){";
assert.equal(src.split(marker).length,2);
vm.runInContext(src.replace(marker,"globalThis.readPart=enginePart;\n"+marker),env);

function chunks(pieces) {
    return new ReadableStream({start(c) {
        for (const p of pieces) c.enqueue(p);
        c.close();
    }});
}
const bytes=Buffer.from("abcdef".repeat(80000));
const zipped=gzipSync(bytes);
test("a split gzip magic, empty chunks and an already decoded response return identical bytes",async()=>{
    for (const data of [bytes,zipped]) {
        const pieces=[data.subarray(0,0),data.subarray(0,1),data.subarray(1,2),data.subarray(2,37),data.subarray(37)];
        env.fetch=async()=>({
            ok:true,body:chunks(pieces),arrayBuffer(){assert.fail("buffered the compressed response");}
        });
        assert.equal(Buffer.compare(await env.readPart("local",false,bytes.length),bytes),0);
    }
});

test("streaming checks expanded length, transport and gzip integrity",async()=>{
    for (const data of [bytes,zipped]) {
        env.fetch=async()=>new Response(chunks([data]));
        await assert.rejects(env.readPart("local",false,bytes.length-1),/Oversized/);
        await assert.rejects(env.readPart("local",false,bytes.length+1),/Truncated/);
    }
    for (const data of [zipped.subarray(0,-5),Buffer.alloc(0),Buffer.from([31])]) {
        env.fetch=async()=>new Response(chunks([data]));
        await assert.rejects(env.readPart("local",false,bytes.length));
    }
    env.fetch=async()=>new Response(new ReadableStream({start(c){c.error(new Error("transport error"));}}));
    await assert.rejects(env.readPart("local",false,bytes.length),/transport error/);
    env.fetch=async()=>new Response(null,{status:404});
    await assert.rejects(env.readPart("local",false,bytes.length),/HTTP 404/);
});

test("old pages and the new streamed JSON reader both handle a multi-byte character",async()=>{
    const json=Buffer.from('{"name":"ε☔"}');
    for (const data of [json,gzipSync(json)]) {
        env.fetch=async()=>new Response(chunks([...data].map(b=>Uint8Array.of(b))));
        for (const size of [undefined,json.length])
            assert.equal((await env.readPart("local",true,size)).name,"ε☔");
    }
});
