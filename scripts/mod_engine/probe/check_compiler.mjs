// Compare a local JDK 25 diagnostics consumer with the same bytecode and the
// actual API classes shipped in the generated Mixin archive.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";
import {gunzipSync} from "node:zlib";
import {reader} from "../check_class_pack.mjs";

const {values:{pack,translator}}=parseArgs({options:{pack:{type:"string"},translator:{type:"string"}}});
if (!pack) throw Error("Pass --pack path/to/mixin-classes.zip or a staged .wcp.gz");
const dir=mkdtempSync(join(tmpdir(),"compiler-probe-"));
try {
    const fixture=fileURLToPath(new URL("CompilerProbe.java",import.meta.url));
    execFileSync("javac",["--release","25","-proc:none","-d",dir,fixture]);
    const expected=execFileSync("java",["-cp",dir,"CompilerProbe"],{encoding:"utf8"}).trim();
    const ctx=vm.createContext({console,Uint8Array,TextEncoder,TextDecoder,URL,URLSearchParams,
        performance,setTimeout,clearTimeout,atob,btoa,crypto:globalThis.crypto});
    ctx.self=ctx.window=ctx;
    const source=name=>new URL("../../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+name+".js",import.meta.url);
    for(const path of [translator || source("translator"),source("bridge")])
        vm.runInContext(readFileSync(path,"utf8"),ctx,{filename:String(path)});
    const raw=new Uint8Array(readFileSync(pack));
    const bytes=raw[0]===31 && raw[1]===139 ? gunzipSync(raw) : raw;
    const classes=reader(translator).classDirectory(bytes);
    const api=ctx.EaglerJvmTranslator;
    const rt=api.getSharedRuntime();
    let count=0;
    for(const [path,meta] of classes.entries) {
        if (!path.startsWith("javax/") || !path.endsWith(".class")) continue;
        rt._registerLazyClass(path.slice(0,-6),{classPack:classes,meta,sourceJar:"mixin.jar"},"fixture");
        ++count;
    }
    for(const name of ["javax/tools/Diagnostic","javax/tools/Diagnostic$Kind","javax/annotation/processing/Messager"]) {
        assert.ok(classes.entries.has(name+".class"),"Missing executable API " + name);
        assert.ok(!classes.entries.has("jdk/"+name+".class"),"Duplicate signature " + name);
    }
    rt.defineClass(api.parseClass(new Uint8Array(readFileSync(join(dir,"CompilerProbe.class")))));
    assert.equal(rt.invokeStatic("CompilerProbe","probe","()Ljava/lang/String;",[]),expected);
    console.log("JDK diagnostics matched across",count,"packaged API classes");
} finally {
    rmSync(dir,{recursive:true,force:true});
}
