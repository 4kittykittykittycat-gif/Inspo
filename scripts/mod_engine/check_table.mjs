// Check the translator's private method and field tables against JVM
// descriptors and the matching WebAssembly exports. No game code is run.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";

function kind(type) {
    if (type==="Ljava/lang/String;") return "S";
    if (type.startsWith("[") || type.startsWith("L")) return "L";
    return "ZBCSI".includes(type) ? "I" : type;
}

// Use a separate parser to catch changes in either slot numbering or type
// classification. Arrays take one object argument even for String[].
export function callShape(descriptor) {
    const fields=descriptor.match(/\[*(?:L[^;]+;|[ZBCSIJFD])|V/g);
    if (!fields?.length) throw Error("Invalid method descriptor "+descriptor);
    const ret=fields.pop();
    if ("("+fields.join("")+")"+ret!==descriptor || fields.includes("V"))
        throw Error("Invalid method descriptor "+descriptor);
    return fields.map(kind).join("")+"_"+kind(ret);
}

export function checkSlots(table,slots,exports) {
    assert.equal(table.chunk,256);
    const {strings,classes}=table;
    const {mShape,mSlot,shapeNames,fGet,fSet}=slots;
    const next=new Map(),required=new Set();
    function expect(shape,slot) {
        const n=next.get(shape)??0;
        assert.equal(slot,n,"Bad slot for "+shape+" at "+n);
        if (!(n%table.chunk)) required.add("t_"+shape+"_"+n/table.chunk);
        next.set(shape,n+1);
    }
    let method=0,field=0,callable=0,reads=0,writes=0;
    for (const row of classes) {
        const ms=row[5],fs=row[6];
        assert.equal(ms.length%4,0);
        assert.equal(fs.length%4,0);
        for (let i=0;i<ms.length;i+=4,method++) {
            if (!(ms[i+3]&1)) {
                assert.equal(mShape[method],-1);
                continue;
            }
            const desc=strings[ms[i+1]];
            const expected=callShape(desc);
            assert.equal(shapeNames[mShape[method]],expected,desc);
            expect(expected,mSlot[method]);
            callable++;
        }
        for (let i=0;i<fs.length;i+=4,field++) {
            const code=kind(strings[fs[i+1]]);
            if (fs[i+3]&1) { expect("_"+code,fGet[field]); reads++; }
            else assert.equal(fGet[field],-1);
            if (fs[i+3]&2) { expect(code+"_V",fSet[field]); writes++; }
            else assert.equal(fSet[field],-1);
        }
    }
    for (const a of [mShape,mSlot]) assert.equal(a.length,method);
    for (const a of [fGet,fSet]) assert.equal(a.length,field);
    const actual=new Set(exports.filter(e=>e.kind==="function" && e.name.startsWith("t_")).map(e=>e.name));
    assert.deepEqual(actual,required);
    return {classes:classes.length,methods:method,callable,fields:field,reads,writes,shapes:next.size,exports:required.size};
}

async function check() {
    const {values:args}=parseArgs({options:{engine:{type:"string"},translator:{type:"string"}}});
    const folder=args.engine || "build/mod-engine";
    const file=args.translator || "target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js";
    const source=readFileSync(file,"utf8"),text=readFileSync(join(folder,"engine-table.json"),"utf8");
    const table=JSON.parse(text);
    const code=readFileSync(join(folder,"classes263m.wasm"));
    const module=await WebAssembly.compile(code,{builtins:["js-string"]});
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,setTimeout,clearTimeout});
    ctx.self=ctx.window=ctx;
    const anchor="const keyMaps=new Array(nClasses);";
    assert.equal(source.split(anchor).length,2,"Use an unminified translator with its call table");
    vm.runInContext(source.replace(anchor,"globalThis.slots={mShape,mSlot,shapeNames,fGet,fSet};\n"+anchor),ctx);
    ctx.EaglerJvmTranslator.engineMods({table,side:"client"});
    const sha=raw=>createHash("sha256").update(raw).digest("hex");
    const counts=checkSlots(table,ctx.slots,WebAssembly.Module.exports(module));
    console.log(JSON.stringify({translator:sha(source),table:sha(text),wasm:sha(code),...counts}));
}

if (process.argv[1] && fileURLToPath(import.meta.url)===resolve(process.argv[1])) await check();
