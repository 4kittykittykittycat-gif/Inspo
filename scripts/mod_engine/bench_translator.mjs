// Isolate variants in fresh processes, alternate their order and keep raw
// readings. Java supplies the reference outputs. Corpus code is never run.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";
import * as zlib from "node:zlib";

const here = fileURLToPath(import.meta.url);
const root = fileURLToPath(new URL("../../",import.meta.url));
const sha256 = b=>createHash("sha256").update(b).digest("hex");
const integer = (s,min,max)=>{
    const n=Number(s);
    if (!Number.isSafeInteger(n) || n<min || n>max) throw Error("Out of range " + s);
    return n;
};

function inputs(slugs) {
    if (!slugs.length) return [];
    const index = JSON.parse(readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)));
    const bySlug = new Map(Object.entries(index.targets).map(([id,t])=>[t.slug,{id,...t}]));
    return slugs.map(slug=>{
        const t = bySlug.get(slug);
        if (!t) throw Error("Unknown locked target " + slug);
        const jars = t.versions.map(version=>{
            const file = index.files[version];
            const path = join(root,"build/mod-corpus/jars",file.sha1+".jar");
            assert.equal(sha256(readFileSync(path)),file.sha256);
            return {path,sha256:file.sha256,filename:file.filename,primary:file.projectId===t.id};
        });
        assert.equal(jars.filter(j=>j.primary).length,1);
        return {slug,jars};
    });
}

function sizes(file) {
    const bytes = readFileSync(file);
    const params = {[zlib.constants.BROTLI_PARAM_QUALITY]:4,[zlib.constants.BROTLI_PARAM_LGWIN]:24};
    return {file,sha256:sha256(bytes),bytes:bytes.length,
        gzip9:zlib.gzipSync(bytes,{level:9}).length,
        brotli4:zlib.brotliCompressSync(bytes,{params}).length,
        zstd19:zlib.zstdCompressSync?.(bytes,{params:{[zlib.constants.ZSTD_c_compressionLevel]:19}}).length};
}

function snapshot() {
    // Buffers backing temporary views may stay in V8's external memory
    // accounting through the first collection.
    globalThis.gc();
    globalThis.gc();
    const {heapUsed,arrayBuffers,external,rss} = process.memoryUsage();
    return {heapUsed,arrayBuffers,external,rss};
}

function timed(metrics,key,work) {
    const cpu=process.cpuUsage(),thread=process.threadCpuUsage?.(),start=performance.now();
    const result=work();
    const elapsed=performance.now()-start;
    if (thread) {
        const {user,system}=process.threadCpuUsage(thread);
        metrics[key+"ThreadMs"]=(user+system)/1000;
    }
    const {user,system}=process.cpuUsage(cpu);
    metrics[key+"Ms"]=elapsed;
    metrics[key+"CpuMs"]=(user+system)/1000;
    return result;
}

// During class definition the runtime invalidates member lookups in batches.
// Compare the table descriptors to independently expanded class references
// across those changes, then repeat once all references have been seen.
function checkDescriptors(rt,table,metrics) {
    const descriptors=[];
    for (const row of table.classes) {
        for (let i=1;i<row[5].length;i+=4) descriptors.push(table.strings[row[5][i]]);
    }
    const unique=[...new Set(descriptors)];
    const expected=new Map(unique.map(d=>[d,d.replace(/L([^;]+);/g,(_,name)=>
        "L"+rt.resolveClassName(name)+";")]));
    const check=d=>{
        if (rt.canonicalizeDescriptor(d)!==expected.get(d)) throw Error("Descriptor mismatch "+d);
    };
    timed(metrics,"descriptorBatches",()=>{
        for (let i=0;i<descriptors.length;i++) {
            if (i%2500===0) rt._invalidateCaches(false);
            check(descriptors[i]);
        }
    });
    timed(metrics,"descriptorRepeat",()=>{
        for (let pass=0;pass<8;pass++) for (const d of unique) check(d);
    });
    return unique.length;
}

// Match the access widener pass on the original declarations. Include both
// the named game classes and all classes from the selected primary archives.
// Neither class initialization nor execution of corpus code is necessary.
function checkAccess(rt,api,parsed,wideners,metrics) {
    const names=new Set();
    for (const text of wideners) {
        for (const line of text.split(/\r?\n/)) {
            const [,kind,owner]=line.split("#",1)[0].trim().split(/\s+/);
            if (owner && ["class","field","method"].includes(kind)) names.add(owner);
        }
    }
    const targets=[];
    for (const name of names) {
        const bytes=rt._resolveResourceRaw(name+".class",true);
        if (bytes) targets.push(api.parseClass(bytes));
    }
    if (!targets.length) throw Error("Choose at least one mod that widens game classes");
    const declarations=targets.concat(parsed);
    const flags=()=>declarations.flatMap(c=>[c.accessFlags,...c.fields.map(f=>f.accessFlags),...c.methods.map(m=>m.accessFlags)]);
    const before=flags();
    const loaded=timed(metrics,"accessRules",()=>wideners.reduce((n,text)=>n+rt.loadAccessWidener(text),0));
    timed(metrics,"applyAccess",()=>{
        for (const decl of declarations) rt._applyAccessWidener(decl);
    });
    for (const suffix of ["Ms","CpuMs"])
        metrics["totalAccess"+suffix]=metrics["accessRules"+suffix]+metrics["applyAccess"+suffix];
    const after=flags();
    const changed=after.reduce((n,x,i)=>n+Number(x!==before[i]),0);
    assert.ok(loaded && changed,"No effective access widener rules");
    return {files:wideners.length,loaded,gameClasses:targets.length,changed,flags:sha256(JSON.stringify(after))};
}

// Sample evenly across the primary archives. A declaration view lets us
// compile without defining duplicate classes from unrelated mod loaders or
// running static initializers. Keep every function live for the heap sample.
function compileSample(rt,parsed,limit,metrics,measureHeap,checkContext) {
    const methods=[];
    for(const c of parsed) {
        const cls={name:c.name,parsed:c,cp:c.cp,bootstrapMethods:c.bootstrapMethods || [],
            isInterface:(c.accessFlags&0x200)!==0,isNative:false};
        for(const m of c.methods) if (m.code) methods.push({cls,m});
    }
    const n=Math.min(methods.length,limit);
    assert.ok(n,"Expected methods with bytecode");
    const cases=Array.from({length:n},(_,i)=>methods[Math.floor(i*methods.length/n)]);
    const digest=createHash("sha256");
    let bytes=0,handlers=0;
    for(const {cls,m} of cases) {
        digest.update(JSON.stringify([cls.name,m.name,m.descriptor])).update(m.code.bytes);
        bytes+=m.code.bytes.length;
        handlers+=m.code.exceptionTable?.length || 0;
    }
    const result={available:methods.length,sampled:n,bytes,handlers,sha256:digest.digest("hex")};
    const compile=()=>cases.map(({cls,m})=>rt.compileMethod(cls,m));
    if (checkContext) {
        // This untimed mode compares closure parameters and hoisted constants
        // as well as the code inside direct and array-argument wrappers.
        const hash=createHash("sha256");
        let factories=0;
        checkContext.Function=new Proxy(vm.runInContext("Function",checkContext),{
            construct(target,args) {
                hash.update(JSON.stringify(args));
                ++factories;
                return Reflect.construct(target,args);
            }
        });
        try { assert.ok(compile().every(fn=>typeof fn==="function")); }
        finally { delete checkContext.Function; }
        assert.ok(factories,"No JavaScript factories emitted");
        return {...result,factories,generated:hash.digest("hex")};
    }
    measureHeap("beforeCompile");
    const functions=timed(metrics,"compile",compile);
    measureHeap("compiled");
    assert.ok(functions.every(fn=>typeof fn==="function"));
    for (const key of ["heapUsed","arrayBuffers","external","rss"])
        metrics["compile_"+key]=metrics["compiled_"+key]-metrics["beforeCompile_"+key];
    return result;
}

function runSample(path,config,host) {
    const {reference,dir,count,archives,roundTrips,bridge} = config;
    const source = readFileSync(path);
    const text = source.toString("utf8");
    const bridgeText=readFileSync(bridge.file,"utf8");
    assert.equal(sha256(bridgeText),bridge.sha256);
    const tableText=config.table && readFileSync(config.table.path,"utf8");
    if (config.table) assert.equal(sha256(tableText),config.table.sha256);
    const fixtures = readdirSync(dir).filter(k=>k.endsWith(".class")).sort()
        .map(k=>new Uint8Array(readFileSync(join(dir,k))));
    const corpus = archives.map(({jars})=>jars.map(j=>{
        const bytes=new Uint8Array(readFileSync(j.path));
        assert.equal(sha256(bytes),j.sha256);
        return {...j,bytes};
    }));
    const ctx = vm.createContext({console,Uint8Array,TextEncoder,TextDecoder,URL,URLSearchParams,
        performance,setTimeout,clearTimeout,atob,btoa,crypto:globalThis.crypto});
    ctx.self=ctx.window=ctx;
    if (host) {
        const js=readFileSync(host.file);
        assert.equal(sha256(js),host.sha256);
        vm.runInContext(js.toString("utf8"),ctx,{filename:host.file});
        assert.equal(typeof ctx.__webcraftAuthGuard?.isProtectedMember,"function");
    }
    const metrics={};
    const base=snapshot();
    const measureHeap = name=>{
        const next=snapshot();
        for(const key of Object.keys(base)) metrics[name+"_"+key]=next[key]-base[key];
    };
    timed(metrics,"install",()=>vm.runInContext(text,ctx,{filename:path}));
    timed(metrics,"bridge",()=>vm.runInContext(bridgeText,ctx,{filename:bridge.file}));
    const api=ctx.EaglerJvmTranslator;
    const table=config.table && timed(metrics,"decodeTable",()=>JSON.parse(tableText));
    const rt=timed(metrics,"runtime",()=>table ? api.engineMods({table,side:"client"}).runtime : api.getSharedRuntime());
    if (table) assert.ok(rt._engine && table.classes.length && table.strings.length);
    measureHeap("startup");
    timed(metrics,"classes",()=>{
        for(const bytes of fixtures) rt.defineClass(api.parseClass(bytes));
    });
    const invoke=(key,expected)=>{
        const result=rt.invokeStatic("TranslatorProbe",key,"(I)I",[count]);
        assert.equal(result,expected,"Java mismatch for " + key);
    };
    const cases=Object.entries(reference);
    timed(metrics,"cold",()=>{for(const args of cases) invoke(...args);});
    for(let i=0;i<3;i++) for(const args of cases) invoke(...args);
    for(const [key,expected] of cases) {
        timed(metrics,key,()=>{for(let i=0;i<roundTrips;i++) invoke(key,expected);});
    }
    measureHeap("workload");
    const workload = {classes:0,methods:0,archiveBytes:0};
    if (table) {
        const methods=table.classes.reduce((n,row)=>n+row[5].length/4,0);
        workload.table={classes:table.classes.length,methods,strings:table.strings.length};
    }
    if (corpus.length) {
        timed(metrics,"plan",()=>{
            for (const jars of corpus) {
                for (const side of ["client","server"]) {
                    const result=api.planEngineMods(jars,{side});
                    assert.equal(result.length,jars.length);
                    for (const status of result) assert.ok(["active","elsewhere"].includes(status.status));
                }
            }
        });
        const classes=[],wideners=[];
        timed(metrics,"inflate",()=>{
            for(const jars of corpus) {
                const {bytes}=jars.find(j=>j.primary);
                workload.archiveBytes+=bytes.length;
                const files=api.unzipJar(bytes);
                for(const [name,b] of files)
                    if(name.endsWith(".class")) classes.push(b);
                if (config.pack && files.has("fabric.mod.json")) {
                    const metadata=JSON.parse(new TextDecoder().decode(files.get("fabric.mod.json")));
                    for (const name of [metadata.accessWidener].flat()) {
                        if (typeof name!=="string") continue;
                        const text=files.get(name.trim().replace(/^\/+/,""));
                        assert.ok(text,"Missing "+name);
                        wideners.push(new TextDecoder().decode(text));
                    }
                }
            }
        });
        workload.classes=classes.length;
        if(!classes.length) throw Error("At least one archive with Java classes is required for the corpus benchmark");
        const parsed=timed(metrics,"parse",()=>classes.map(b=>api.parseClass(b)));
        for(const c of parsed) {
            assert.ok(c.name && Array.isArray(c.methods));
            workload.methods+=c.methods.length;
        }
        measureHeap("parsed");
        if (config.pack) {
            const bytes=readFileSync(config.pack.path);
            assert.equal(sha256(bytes),config.pack.sha256);
            ctx.__minecraftMcClassPack=new Uint8Array(bytes);
            workload.access=checkAccess(rt,api,parsed,wideners,metrics);
            measureHeap("access");
        }
        if (config.compile)
            workload.compile=compileSample(rt,parsed,config.compile,metrics,measureHeap,config.checkCodegen && ctx);
        // Keep the parsed graph alive through the measurement above.
        assert.equal(parsed.at(-1).name.length>0,true);
    }
    if (table) {
        workload.table.descriptors=checkDescriptors(rt,table,metrics);
        measureHeap("afterDescriptors");
    }
    if (rt._loopBudgetTrips?.length) throw Error("Loop watchdog interrupted the workload");
    return {sha256:sha256(source),metrics,workload};
}

function median(values) {
    const sorted = [...values].sort((a,b)=>a-b);
    const i=sorted.length>>1;
    return (sorted[i]+sorted[sorted.length-1-i])/2;
}

function summarize(samples) {
    return Object.fromEntries(Object.keys(samples[0].metrics).map(k=>{
        const values = samples.map(sample=>sample.metrics[k]);
        return [k,Math.round(median(values)*1000)/1000];
    }));
}

function compare() {
    const {values:args} = parseArgs({options:{
        out:{type:"string"},translator:{type:"string"},against:{type:"string"},slugs:{type:"string"},bridge:{type:"string"},
        pack:{type:"string"},table:{type:"string"},host:{type:"string"},"against-host":{type:"string"},
        rounds:{type:"string",default:"5"},count:{type:"string",default:"16384"},repeats:{type:"string",default:"96"},
        compile:{type:"string",default:"0"},"check-codegen":{type:"boolean",default:false}
    }});
    if(!args.out) throw Error("Supply --out build/translator-samples.json");
    const rounds=integer(args.rounds,1,50);
    const count=integer(args.count,32,1000000);
    const roundTrips=integer(args.repeats,1,1024);
    const archives=inputs(args.slugs?.split(",") || []);
    const compile=integer(args.compile,0,100000);
    const checkCodegen=args["check-codegen"];
    if (checkCodegen && !(compile && args.against)) throw Error("--check-codegen requires --compile and --against");
    if (compile && !archives.length) throw Error("--compile requires --slugs");
    if (args.pack && !archives.length) throw Error("--pack requires --slugs");
    const pack=args.pack && {path:resolve(args.pack),sha256:sha256(readFileSync(args.pack))};
    const table=args.table && {path:resolve(args.table),sha256:sha256(readFileSync(args.table))};
    // The production JDK collection layer depends on the bridge's helpers.
    const file=resolve(args.bridge || join(root,"target_teavm_263/wasm-gc/minecraft-web-jvm-bridge.js"));
    const bridge={file,sha256:sha256(readFileSync(file))};
    const files = [args.against,args.translator || join(root,"target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js")]
        .filter(Boolean).map(path=>resolve(path));
    if (args["against-host"] && !(args.host && args.against))
        throw Error("--against-host requires --against and --host");
    const variants = files.map((file,i)=>{
        const host = (i===0 && args["against-host"]) || args.host;
        return {sizes:sizes(file),host:host && sizes(resolve(host)),samples:[]};
    });
    const dir = mkdtempSync(join(tmpdir(),"translator-benchmark-"));
    try {
        const probe = fileURLToPath(new URL("probe/TranslatorProbe.java",import.meta.url));
        const jdk = execFileSync("javac",["-version"],{encoding:"utf8"}).trim();
        execFileSync("javac",["--release","25","-g:none","-proc:none","-d",dir,probe]);
        const output = execFileSync("java",["-cp",dir,"TranslatorProbe",String(count)],{encoding:"utf8"});
        const reference = Object.fromEntries(output.trim().split(/\r?\n/).map(line=>{
            const [name,value]=line.split(" ");
            assert.ok(name && Number.isInteger(Number(value)));
            return [name,Number(value)];
        }));
        assert.deepEqual(Object.keys(reference),["dispatch","callbacks","collections","insertions","allocations","buffers","atomics","fields","recordKeys","formatting"]);
        const fixture=join(dir,"inputs.json");
        writeFileSync(fixture,JSON.stringify({reference,dir,count,archives,roundTrips,bridge,pack,table,compile,checkCodegen}));
        let workload;
        for(let i=0;i<rounds;i++) {
            for(const variant of (i%2 ? [...variants].reverse() : variants)) {
                const data = execFileSync(process.execPath,["--expose-gc",here,"--sample",variant.sizes.file,fixture,
                    JSON.stringify(variant.host || null)],
                    {encoding:"utf8",stdio:["ignore","pipe","inherit"]});
                const sample=JSON.parse(data);
                assert.equal(sample.sha256,variant.sizes.sha256);
                workload ||= sample.workload;
                assert.deepEqual(sample.workload,workload);
                variant.samples.push(sample);
                console.error("Finished",i+1,"of",rounds,variant.sizes.file);
            }
        }
        const settings={node:process.versions.node,v8:process.versions.v8,platform:process.platform,arch:process.arch,
            jdk,rounds,count,roundTrips,compile,checkCodegen,probe:sha256(readFileSync(probe)),reference,workload,bridge,pack,table,
            archives:archives.map(({slug,jars})=>({slug,sha256:jars.map(j=>j.sha256)}))};
        for(const variant of variants) {
            variant.median=summarize(variant.samples);
            console.log(variant.sizes,variant.median);
        }
        writeFileSync(args.out,JSON.stringify({settings,variants},null,2)+"\n");
    } finally {
        rmSync(dir,{recursive:true,force:true});
    }
}

if(process.argv[2]==="--sample") {
    console.log(JSON.stringify(runSample(process.argv[3],JSON.parse(readFileSync(process.argv[4])),JSON.parse(process.argv[5]))));
} else compare();
