// A compiler census, independent of gameplay and dependency acceptance.
// Compile original method bodies in an isolated realm. Do not run a class
// initializer, apply a Mixin, resolve a call site or invoke a compiled body.
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";

const hash=bytes=>createHash("sha256").update(bytes).digest("hex");
const fields=["classes","parsed","bodies","compiled","bytes","emittedBytes","abstract","native","noCode","errors"];
const zero=()=>Object.fromEntries(fields.map(k=>[k,0]));
const add=(a,b)=>{for (const k of fields) a[k]+=b[k];};

export function emitter(source) {
    const ctx=vm.createContext({console,TextEncoder,TextDecoder,URL,URLSearchParams,
        performance,setTimeout,clearTimeout,atob,btoa,Uint8Array,crypto:globalThis.crypto});
    ctx.self=ctx.window=ctx;
    // Only expose private functions in this read-only diagnostic.
    const marker="function classDirectory(bytes){";
    if (source.split(marker).length!==2) throw Error("Use the unminified staged translator");
    vm.runInContext(source.replace(marker,
        "globalThis.scan={classDirectory,extractZipEntry,compileJvmMethod,get compiledFnMeta(){return compiledFnMeta;}};\n"+marker),ctx);
    const api=ctx.EaglerJvmTranslator;
    const rt=api.createRuntime({engine:{table:{classes:[],allocs:[],strings:[]},classBytes:()=>null,ported:{}}});
    return {...ctx.scan,parse:api.parseClass,compile:(cls,method)=>{
        const before=rt.compiledMethodCount;
        const fn=ctx.scan.compileJvmMethod(rt,cls,method);
        if (fn?.__isCompiled!==true || fn.__methodDef!==method || before+1!==rt.compiledMethodCount)
            throw Error("Missing compiled method");
    }};
}

export function inspectClass(api,bytes,file) {
    const counts=zero(),failures=[];
    counts.classes=1;
    const fail=(error,method)=>{
        counts.errors++;
        failures.push({file,method,reason:String(error.message||error).slice(0,260)});
    };
    try {
        const cls=api.parse(bytes);
        counts.parsed++;
        for (const method of cls.methods) {
            if (!method.code) {
                if (method.accessFlags&0x0400) counts.abstract++;
                else if (method.accessFlags&0x0100) counts.native++;
                else {
                    counts.noCode++;
                    fail(Error("Missing Code attribute"),method.name+method.descriptor);
                }
                continue;
            }
            counts.bodies++;
            counts.bytes+=method.code.bytes.length;
            try {
                api.compile(cls,method);
                counts.compiled++;
                counts.emittedBytes+=method.code.bytes.length;
            } catch (error) { fail(error,method.name+method.descriptor); }
        }
    } catch (error) { fail(error); }
    return {counts,failures};
}

export function scanJar(api,bytes,readNested) {
    const counts=zero(),failures=[],nested=[];
    const dir=api.classDirectory(bytes);
    for (const [file,entry] of dir.entries) {
        if (file.endsWith(".class")) {
            const result=inspectClass(api,api.extractZipEntry(dir,entry),file);
            add(counts,result.counts);
            for (const row of result.failures) if (failures.length<16) failures.push(row);
        } else if (file.startsWith("META-INF/jars/") && file.endsWith(".jar")) {
            const child=readNested(api.extractZipEntry(dir,entry));
            nested.push({file,sha256:child.sha256});
            for (const row of child.failures) if (failures.length<16) failures.push({...row,file:file+"!/"+row.file});
        }
    }
    // The compiler keeps names for active stack traces. No emitted function
    // lives past this pass, so those records can be released between JARs.
    api.compiledFnMeta.clear();
    return {counts,failures,nested};
}

export function summary(records) {
    const totals=zero();
    for (const r of records) add(totals,r);
    return {files:records.length,withBodies:records.filter(r=>r.bodies>0).length,
        cleanWithBodies:records.filter(r=>r.bodies>0 && !r.errors && r.bodies===r.compiled).length,
        noBodies:records.filter(r=>!r.bodies && !r.errors).length,
        withNative:records.filter(r=>r.native>0).length,withErrors:records.filter(r=>r.errors>0).length,...totals};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
    const {values:{translator,cache,out,root}}=parseArgs({options:{
        translator:{type:"string",default:"target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js"},
        root:{type:"string",default:"build/mod-corpus/jars"},
        cache:{type:"string",default:"build/translation-cache"},
        out:{type:"string",default:"build/translation-report.json"}}});
    const raw=readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)),lock=JSON.parse(raw);
    const source=readFileSync(translator,"utf8");
    const version={translator:hash(source),tool:hash(readFileSync(fileURLToPath(import.meta.url))),node:process.version};
    const folder=join(cache,hash(JSON.stringify(version)));
    mkdirSync(folder,{recursive:true});
    const publish=(path,data)=>{
        const temp=path+"."+process.pid+".tmp";
        writeFileSync(temp,JSON.stringify(data)+"\n");
        renameSync(temp,path);
    };
    const loaded=new Map();
    let api,compiled=0,hits=0;
    function visit(bytes,expected,depth=0) {
        const sha256=hash(bytes);
        if (expected!==undefined && expected!==sha256) throw Error("Locked JAR digest mismatch "+expected);
        if (depth>30) throw Error("Invalid nested archive depth");
        if (loaded.has(sha256)) return loaded.get(sha256);
        const file=join(folder,sha256+".json");
        let record;
        if (existsSync(file)) {
            const contents=JSON.parse(readFileSync(file));
            const {digest,...value}=contents;
            if (digest!==hash(JSON.stringify(value)) || value.sha256!==sha256) throw Error("Invalid cache "+file);
            record=value;
            hits++;
        } else {
            api??=emitter(source);
            const scanned=scanJar(api,bytes,child=>visit(child,undefined,depth+1));
            const total={...scanned.counts};
            for (const entry of scanned.nested) add(total,loaded.get(entry.sha256).total);
            record={sha256,...scanned,total};
            publish(file,{...record,digest:hash(JSON.stringify(record))});
            compiled++;
        }
        loaded.set(sha256,record);
        return record;
    }
    const files=Object.entries(lock.files).sort((a,b)=>a[0].localeCompare(b[0]));
    const archives={},rows=[],warnings=[];
    const start=Date.now();
    for (const [id,f] of files) {
        const bytes=readFileSync(join(root,f.sha1+".jar"));
        const item=archives[id]=visit(bytes,f.sha256);
        rows.push(item.total);
        if (item.total.errors) warnings.push({slug:f.slug,errors:item.total.errors,first:item.failures[0]});
        if (rows.length%25===0 || rows.length===1) console.log(JSON.stringify({
            done:rows.length,total:files.length,elapsedMs:Date.now()-start,compiled,hits,...summary(rows)}));
    }
    const targets=Object.values(lock.targets).map(t=>{
        const direct=t.versions.filter(v=>lock.files[v].slug===t.slug);
        if (direct.length!==1) throw Error("Ambiguous target "+t.slug);
        return {slug:t.slug,archive:direct[0],dependencies:t.versions,
            graphErrors:t.versions.reduce((n,v)=>n+archives[v].total.errors,0)};
    });
    const report={scope:"original class files, compiler only",version,corpus:hash(raw),all:summary(rows),
        direct:summary(targets.map(t=>archives[t.archive].counts)),
        bundled:summary(targets.map(t=>archives[t.archive].total)),
        graphErrors:targets.filter(t=>t.graphErrors).length,targets,archives,warnings};
    mkdirSync(dirname(out),{recursive:true});
    publish(out,report);
    console.log(JSON.stringify({done:rows.length,elapsedMs:Date.now()-start,compiled,hits,
        all:report.all,direct:report.direct,bundled:report.bundled,graphErrors:report.graphErrors,issues:warnings.slice(0,4)}));
    if (report.all.errors) process.exitCode=1;
}
