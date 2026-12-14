// Isolate variants in fresh processes, alternate their order and keep raw
// readings. Java supplies the reference outputs. Corpus code is parsed only.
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
    const cpu=process.cpuUsage(),start=performance.now();
    const result=work();
    const elapsed=performance.now()-start;
    const {user,system}=process.cpuUsage(cpu);
    metrics[key+"Ms"]=elapsed;
    metrics[key+"CpuMs"]=(user+system)/1000;
    return result;
}

function runSample(path,config) {
    const {reference,dir,count,archives,roundTrips,bridge} = config;
    const source = readFileSync(path);
    const text = source.toString("utf8");
    const bridgeText=readFileSync(bridge.file,"utf8");
    assert.equal(sha256(bridgeText),bridge.sha256);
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
    const metrics={};
    const base=snapshot();
    const measureHeap = name=>{
        const next=snapshot();
        for(const key of Object.keys(base)) metrics[name+"_"+key]=next[key]-base[key];
    };
    timed(metrics,"install",()=>vm.runInContext(text,ctx,{filename:path}));
    timed(metrics,"bridge",()=>vm.runInContext(bridgeText,ctx,{filename:bridge.file}));
    const api=ctx.EaglerJvmTranslator;
    const rt=timed(metrics,"runtime",()=>api.getSharedRuntime());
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
        const classes=[];
        timed(metrics,"inflate",()=>{
            for(const jars of corpus) {
                const {bytes}=jars.find(j=>j.primary);
                workload.archiveBytes+=bytes.length;
                for(const [name,b] of api.unzipJar(bytes))
                    if(name.endsWith(".class")) classes.push(b);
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
        // Keep the parsed graph alive through the measurement above.
        assert.equal(parsed.at(-1).name.length>0,true);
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
        rounds:{type:"string",default:"5"},count:{type:"string",default:"16384"},repeats:{type:"string",default:"96"}
    }});
    if(!args.out) throw Error("Supply --out build/translator-samples.json");
    const rounds=integer(args.rounds,1,50);
    const count=integer(args.count,32,1000000);
    const roundTrips=integer(args.repeats,1,1024);
    const archives=inputs(args.slugs?.split(",") || []);
    // The production JDK collection layer depends on the bridge's helpers.
    const file=resolve(args.bridge || join(root,"target_teavm_263/wasm-gc/minecraft-web-jvm-bridge.js"));
    const bridge={file,sha256:sha256(readFileSync(file))};
    const files = [args.against,args.translator || join(root,"target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js")]
        .filter(Boolean).map(path=>resolve(path));
    const variants = files.map(file=>({sizes:sizes(file),samples:[]}));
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
        assert.deepEqual(Object.keys(reference),["dispatch","callbacks","collections","insertions","allocations","buffers"]);
        const fixture=join(dir,"inputs.json");
        writeFileSync(fixture,JSON.stringify({reference,dir,count,archives,roundTrips,bridge}));
        let workload;
        for(let i=0;i<rounds;i++) {
            for(const variant of (i%2 ? [...variants].reverse() : variants)) {
                const data = execFileSync(process.execPath,["--expose-gc",here,"--sample",variant.sizes.file,fixture],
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
            jdk,rounds,count,roundTrips,probe:sha256(readFileSync(probe)),reference,workload,bridge,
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
    console.log(JSON.stringify(runSample(process.argv[3],JSON.parse(readFileSync(process.argv[4])))));
} else compare();
