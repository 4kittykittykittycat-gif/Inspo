// Validate a staged class pack against prepare.py's local ZIP. The pack
// defines no new public API. Read its helpers inside an isolated Node realm.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";
import {gunzipSync} from "node:zlib";

const source=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js",import.meta.url);

export function reader(path=source) {
    const context=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,setTimeout,clearTimeout,Uint8Array});
    context.self=context.window=context;
    const script=readFileSync(path,"utf8");
    const place="function classDirectory(bytes){";
    assert.equal(script.split(place).length,2,"Use an unminified translator");
    vm.runInContext(script.replace(place,"globalThis.reader={classDirectory,extractZipEntry,materializeLazyBuffer};\n"+place),context);
    return context.reader;
}

export function verify(api,original,packed) {
    const previous=api.classDirectory(original);
    const next=api.classDirectory(packed);
    assert.ok(next.offsets && !previous.offsets);
    assert.equal(next.entries.size,previous.entries.size);
    const sha=createHash("sha256");
    const keys=next.entries.keys();
    let count=0,bytes=0;
    for (const [name,meta] of previous.entries){
        assert.equal(keys.next().value,name);
        const entry=next.entries.get(name);
        const input=api.extractZipEntry(previous,meta,false);
        const data=api.extractZipEntry(next,entry,false);
        assert.equal(Buffer.compare(input,data),0,"Byte mismatch in "+name);
        if (name.endsWith(".class")) {
            const lazy=api.materializeLazyBuffer({classPack:next,meta:entry});
            assert.equal(Buffer.compare(input,lazy),0,"Lazy class mismatch in "+name);
            count++;
        }
        sha.update(name+"\n"+data.length+"\n").update(data);
        bytes+=data.length;
    }
    return {entries:next.entries.size,classes:count,dictionary:next.offsets.length-1,bytes,sha256:sha.digest("hex")};
}

// The release minifier unquotes keys and can chain the assignment
// with a comma. Read only the literal (one nested sizes object).
export function stagedParts(page) {
    const match=page.match(/\bwindow\.__minecraftEngineParts\s*=\s*(\{(?:[^{}]|\{[^{}]*\})*\})(?=\s*[,;<])/);
    assert.ok(match,"Missing engine parts");
    return JSON.parse(match[1].replace(/([,{]\s*)([a-z]+)\s*:/g,'$1"$2":'));
}

function check() {
    const {values:o}=parseArgs({options:{engine:{type:"string"},site:{type:"string"},translator:{type:"string"}}});
    if (!o.site || !o.engine) throw Error("Pass --engine and --site");
    const api=reader(o.translator);
    const page=readFileSync(join(o.site,"index.html"),"utf8");
    const parts=stagedParts(page);
    const hash=bytes=>createHash("sha256").update(bytes).digest("hex").slice(0,12);
    const wasm=readFileSync(join(o.engine,"classes263m.wasm"));
    assert.ok(wasm.equals(readFileSync(join(o.site,"wasm-gc","classes263m.wasm"))),"staged engine mismatch");
    assert.equal(parts.wasm,"wasm-gc/classes263m.wasm?v="+hash(wasm));
    if (parts.sizes) {
        const table=gunzipSync(readFileSync(join(o.site,parts.table.split("?")[0])));
        assert.equal(parts.sizes.table,table.length,"decoded engine table size");
    }
    for(const key of ["translator","bridge"]) {
        const file="minecraft-web-jvm-"+key+".js";
        assert.equal(parts[key],file+"?v="+hash(readFileSync(join(o.site,file))));
    }
    for (const [key,name] of [["classes","engine-classes"],["mixins","mixin-classes"]]) {
        const file="engine/"+name+".wcp.gz";
        const raw=readFileSync(join(o.engine,name+".zip"));
        const gzip=readFileSync(join(o.site,file));
        assert.equal(parts[key],file+"?v="+hash(wasm)+"-"+hash(gzip));
        const packed=gunzipSync(gzip);
        if (parts.sizes) assert.equal(parts.sizes[key],packed.length,"decoded "+name+" size");
        console.log(JSON.stringify({name,download:gzip.length,expanded:packed.length,...verify(api,raw,packed)}));
    }
}
if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) check();
