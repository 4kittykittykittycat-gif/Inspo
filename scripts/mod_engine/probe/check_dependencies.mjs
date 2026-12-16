// Compare real archive metadata with Fabric Loader in one JVM. This checks
// dependency semantics only. Gameplay reviews have separate requirements.
import {strict as assert} from "node:assert";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {delimiter,join} from "node:path";
import {parseArgs} from "node:util";
import vm from "node:vm";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,target,corpus}}=parseArgs({options:{
    site:{type:"string"},target:{type:"string",multiple:true},corpus:{type:"boolean"}
}});
const loader=process.env.FABRIC_LOADER_JAR;
if (!site || !!target===!!corpus || !loader)
    throw Error("Set FABRIC_LOADER_JAR and pass --site PATH with --corpus or --target SLUG [--target SLUG ...]");
const lock=JSON.parse(readFileSync("scripts/mod_engine/corpus-26.3.lock.json","utf8"));
const primary=[], versions=new Set();
if (corpus) primary.push(...Object.keys(lock.files));
else for (const slug of target) {
    const row=Object.values(lock.targets).find(t=>t.slug===slug);
    if (!row) throw Error("Unknown target "+slug);
    for (const v of row.versions) versions.add(v);
    primary.push(row.versions.find(v=>lock.files[v].slug===slug));
}
const path=v=>join("build/mod-corpus/jars",lock.files[v].sha1+".jar");
function archive(v) {
    const entry=lock.files[v], bytes=readFileSync(path(v));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),entry.sha256,entry.filename);
    return {filename:entry.filename,bytes};
}

function reference(dir) {
    execFileSync("javac",["-proc:none","-cp",loader,"-d",dir,"scripts/mod_engine/probe/DependencyProbe.java"]);
    const messages=execFileSync("java",["-Dfabric.log.file="+join(dir,"fabricloader.log"),"-cp",dir+delimiter+loader,
        "DependencyProbe",dir,...primary.map(path)],{encoding:"utf8"}).trim().split(/\r?\n/);
    const expected=[];
    for (const line of messages) {
        if (line.startsWith("DEPENDENCIES ")) expected.push(line.slice("DEPENDENCIES ".length));
        else console.warn(line);
    }
    assert.equal(expected.length,primary.length);
    return expected;
}

// Standalone metadata pass. Use the same descriptor parser as the loader,
// without running archive code or resolving a 500-mod pack. Expose the
// private parser only in the diagnostic VM, as in translation_scan.mjs.
function standalone(fixture,logger) {
    const ctx=vm.createContext({console:logger,TextDecoder,TextEncoder,performance,URL,URLSearchParams,Uint8Array,
        setTimeout,clearTimeout,setInterval,clearInterval,atob,btoa,crypto:globalThis.crypto});
    ctx.self=ctx.window=ctx;
    const source=readFileSync(join(site,"minecraft-web-jvm-translator.js"),"utf8");
    const marker="function parseModDescriptorFromZip(dir,errorsOut){";
    if (source.split(marker).length!==2) throw Error("Use the unminified staged translator");
    vm.runInContext(source.replace(marker,
        "globalThis.scan={scanZipDirectory,parseModDescriptorFromZip};\n"+marker),ctx);
    vm.runInContext(readFileSync(join(site,"minecraft-web-jvm-bridge.js"),"utf8"),ctx);
    const api=ctx.EaglerJvmTranslator,rt=api.getSharedRuntime();
    rt.defineClass(api.parseClass(fixture));
    return {rt,register(v){
        const {bytes,filename}=archive(v),errors=[];
        const mod=ctx.scan.parseModDescriptorFromZip(ctx.scan.scanZipDirectory(bytes),errors);
        assert.deepEqual(errors,[],filename);
        assert.ok(mod?.id,filename);
        // Each input is independent, including different versions of a mod.
        rt.mods.clear();
        rt.mods.set(mod.id,mod);
        rt._modsEpoch=(rt._modsEpoch|0)+1;
        return mod.id;
    }};
}

const dir=mkdtempSync(join("build","probe-metadata-"));
try {
    const archives=Array.from(versions,archive);
    const expected=reference(dir),fixture=readFileSync(join(dir,"DependencyProbe.class"));
    const warnings=[];
    const logger={...console,warn(...args){warnings.push(args.join(" "));console.warn(...args);}};
    const {rt,register}=corpus ? standalone(fixture,logger) :
        {rt:await loadEngine(site,{side:"client",archives,logger,fixtures:[fixture]})};
    let total=0;
    for (const [i,value] of expected.entries()) {
        const id=value.split("/")[0];
        if (register) assert.equal(register(primary[i]),id);
        const actual=rt.invokeStatic("DependencyProbe","loaded","(Ljava/lang/String;)Ljava/lang/String;",[id]);
        assert.equal(rt.asJsString(actual),value);
        total+=value.split("|").length-1;
    }
    assert.deepEqual(warnings.filter(w=>w.includes("ModDependency")),[]);
    console.log(corpus ? "Metadata" : "Loaded client",expected.length,"archives,",total,"dependency declarations matched");
} finally { rmSync(dir,{recursive:true,force:true}); }
