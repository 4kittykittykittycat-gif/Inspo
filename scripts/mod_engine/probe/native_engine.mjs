// Load the same class files, call table, translator and Wasm GC module a web
// client receives. No main method, account, server or browser APIs required.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";
import {gunzipSync} from "node:zlib";

export async function loadEngine(site,{side="client",translator,assets=false}={}){
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,URL,URLSearchParams,performance,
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
    const classes=unpack("engine-classes.wcp");
    ctx.buffer=classes.buffer.slice(classes.byteOffset,classes.byteOffset+classes.byteLength);
    vm.runInContext("this.__minecraftMcClassPack = new Uint8Array(buffer)",ctx);
    delete ctx.buffer;
    const engine=ctx.EaglerJvmTranslator.engineMods({side,table:JSON.parse(unpack("engine-table.json"))});
    const tv=await ctx.TeaVM.wasmGC.load(readFileSync(join(wasm,"classes263m.wasm")),
        {nodejs:true,installImports:engine.imports});
    engine.attach(tv.instance.exports);
    return engine.runtime;
}
