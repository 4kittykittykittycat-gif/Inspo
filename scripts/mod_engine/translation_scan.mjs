// A compiler census, independent of gameplay and dependency acceptance.
// Compile original method bodies in an isolated realm. Do not run a class
// initializer, apply a Mixin, resolve a call site or invoke a compiled body.
import {readFileSync,writeFileSync,mkdirSync,existsSync,renameSync} from "node:fs";
import {createHash} from "node:crypto";
import {join,dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";
import {isMainThread,Worker,parentPort,workerData} from "node:worker_threads";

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

// Compile just this archive. Keep a marker for each nested entry so that
// the first 16 failures still follow ZIP order when child results arrive.
function scanLocal(api,bytes) {
    const counts=zero(),failures=[],nested=[];
    const dir=api.classDirectory(bytes);
    for (const [file,entry] of dir.entries) {
        if (file.endsWith(".class")) {
            const result=inspectClass(api,api.extractZipEntry(dir,entry),file);
            add(counts,result.counts);
            for (const row of result.failures) if (failures.length<16) failures.push(row);
        } else if (file.startsWith("META-INF/jars/") && file.endsWith(".jar")) {
            nested.push({file,before:failures.length,bytes:api.extractZipEntry(dir,entry)});
        }
    }
    // The compiler keeps names for active stack traces. No emitted function
    // lives past this pass, so those records can be released between JARs.
    api.compiledFnMeta.clear();
    return {counts,failures,nested};
}

function combine(local,children) {
    const failures=[];
    let offset=0;
    function takeDirect(end) {
        while (offset<end && failures.length<16) failures.push(local.failures[offset++]);
    }
    const nested=local.nested.map(({file,before},i)=>{
        takeDirect(before);
        for (const row of children[i].failures) {
            if (failures.length===16) break;
            failures.push({...row,file:file+"!/"+row.file});
        }
        return {file,sha256:children[i].sha256};
    });
    takeDirect(local.failures.length);
    return {counts:local.counts,failures,nested};
}

export function scanJar(api,bytes,readNested) {
    const local=scanLocal(api,bytes);
    return combine(local,local.nested.map(child=>readNested(child.bytes)));
}

// One request at a time per worker. Only the parent follows nested archives,
// checks hashes, shares in-flight results, and publishes cache records.
function compiler(source) {
    const worker=new Worker(new URL(import.meta.url),{
        workerData:{source},resourceLimits:{stackSizeMb:8}
    });
    let pending,failed;
    worker.on("message",result=>{
        pending.resolve(result);
        pending=null;
    });
    worker.on("error",fail);
    worker.on("exit",code=>fail(Error("Compiler worker exited with code "+code)));
    function fail(error) {
        failed??=error;
        pending?.reject(failed);
        pending=null;
    }
    return {
        scan(bytes) {
            if (failed) throw failed;
            if (pending) throw Error("Compiler already busy");
            return new Promise((resolve,reject)=>{
                pending={resolve,reject};
                worker.postMessage(bytes);
            });
        },
        close:()=>worker.terminate()
    };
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
    if (!isMainThread) {
        const api=emitter(workerData.source);
        parentPort.on("message",bytes=>parentPort.postMessage(scanLocal(api,bytes)));
    } else await main();
}

async function main() {
    const {values:{translator,cache,out,root,jobs:count}}=parseArgs({options:{
        jobs:{type:"string",default:"1"},
        translator:{type:"string",default:"target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js"},
        root:{type:"string",default:"build/mod-corpus/jars"},
        cache:{type:"string",default:"build/translation-cache"},
        out:{type:"string",default:"build/translation-report.json"}}});
    const jobs=Number(count);
    if (!Number.isSafeInteger(jobs) || jobs<1 || jobs>32) throw Error("--jobs must be an integer from 1 to 32");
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
    let compiled=0,hits=0,next=0,cancelled=false;
    async function inspect(bytes,sha256,depth,scan) {
        const file=join(folder,sha256+".json");
        if (existsSync(file)) {
            const {digest,...record}=JSON.parse(readFileSync(file));
            if (digest!==hash(JSON.stringify(record)) || record.sha256!==sha256) throw Error("Invalid cache "+file);
            hits++;
            return record;
        }
        const local=await scan(bytes);
        const total={...local.counts},children=[];
        for (const child of local.nested) {
            const record=await visit(child.bytes,undefined,depth+1,scan);
            children.push(record);
            add(total,record.total);
        }
        const record={sha256,...combine(local,children),total};
        publish(file,{...record,digest:hash(JSON.stringify(record))});
        compiled++;
        return record;
    }
    function visit(bytes,expected,depth,scan) {
        const sha256=hash(bytes);
        if (expected!==undefined && expected!==sha256) throw Error("Locked JAR digest mismatch "+expected);
        if (depth>30) throw Error("Invalid nested archive depth");
        if (!loaded.has(sha256)) loaded.set(sha256,inspect(bytes,sha256,depth,scan));
        return loaded.get(sha256);
    }
    const files=Object.entries(lock.files).sort((a,b)=>a[0].localeCompare(b[0]));
    const archives={},rows=[],warnings=[],completed=new Map();
    const start=Date.now();
    async function lane() {
        let api,worker;
        // Warm-cache runs need neither an emitter nor a worker.
        function scan(bytes) {
            if (jobs===1) return scanLocal(api??=emitter(source),bytes);
            worker??=compiler(source);
            return worker.scan(bytes);
        }
        try {
            while (!cancelled && next<files.length) {
                const [id,f]=files[next++];
                const bytes=readFileSync(join(root,f.sha1+".jar"));
                const item=await visit(bytes,f.sha256,0,scan);
                completed.set(id,item);
                rows.push(item.total);
                if (rows.length%25===0 || rows.length===1) console.log(JSON.stringify({
                    done:rows.length,total:files.length,elapsedMs:Date.now()-start,compiled,hits,...summary(rows)}));
            }
        } catch (error) {
            cancelled=true;
            throw error;
        } finally {
            await worker?.close();
        }
    }
    await Promise.all(Array.from({length:Math.min(jobs,files.length)},lane));
    // Report order never depends on worker completion or cache hits.
    for (const [id,f] of files) {
        const item=archives[id]=completed.get(id);
        if (item.total.errors) warnings.push({slug:f.slug,errors:item.total.errors,first:item.failures[0]});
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
