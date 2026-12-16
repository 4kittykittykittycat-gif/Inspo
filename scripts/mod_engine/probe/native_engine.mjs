// Load the same class files, call table, translator and Wasm GC module a web
// client receives. No main method, account, server or browser APIs required.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";
import {gunzipSync} from "node:zlib";

export async function loadEngine(site,{side="client",translator,assets=false,fixtures=[],archives,logger=console}={}){
    const ctx=vm.createContext({console:logger,TextEncoder,TextDecoder,URL,URLSearchParams,performance,
        setTimeout,clearTimeout,setInterval,clearInterval,queueMicrotask,atob,btoa,crypto:globalThis.crypto});
    ctx.self=ctx.window=ctx;
    if (assets) {
        // Bootstrap reads the same bundled resources as the live client.
        ctx.__minecraftAssetsIndex=JSON.parse(gunzipSync(readFileSync(join(site,"assets_index.json.gz"))));
        ctx.__minecraftAssetsBinRaw=gunzipSync(readFileSync(join(site,"assets.bin.gz")));
    }
    const wasm=join(site,"wasm-gc");
    for(const path of [join(wasm,"classes263.wasm-runtime.js"),
            translator || join(site,"minecraft-web-jvm-translator.js"),join(site,"minecraft-web-jvm-bridge.js")])
        vm.runInContext(readFileSync(path,"utf8"),ctx,{filename:path});
    const unpack=name=>gunzipSync(readFileSync(join(site,"engine",name+".gz")));
    function local(bytes){
        ctx.buffer=bytes.buffer.slice(bytes.byteOffset,bytes.byteOffset+bytes.byteLength);
        try { return vm.runInContext("new Uint8Array(buffer)",ctx); }
        finally { delete ctx.buffer; }
    }
    ctx.__minecraftMcClassPack=local(unpack("engine-classes.wcp"));
    if (archives) ctx.__minecraftMixinPack=local(unpack("mixin-classes.wcp"));
    const jars=archives?.map(({filename,bytes})=>({filename,bytes:local(bytes)}));
    const engine=ctx.EaglerJvmTranslator.engineMods({side,jars,table:JSON.parse(unpack("engine-table.json"))});
    const tv=await ctx.TeaVM.wasmGC.load(readFileSync(join(wasm,"classes263m.wasm")),
        {nodejs:true,installImports:engine.imports});
    engine.attach(tv.instance.exports);
    if (archives) engine.load();
    for (const bytes of fixtures) engine.runtime.defineClass(ctx.EaglerJvmTranslator.parseClass(local(bytes)));
    return engine.runtime;
}
