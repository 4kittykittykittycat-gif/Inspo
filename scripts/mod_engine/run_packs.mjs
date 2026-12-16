// Replay multiple coherent packs. Each invocation of live_check starts
// Chromium with a brand new user data directory. See GAMEPLAY.md.
import {closeSync,existsSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,
    renameSync,rmSync,writeFileSync} from "node:fs";
import {spawn,execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {get} from "node:http";
import {fileURLToPath} from "node:url";
import {join,dirname,relative} from "node:path";
import {parseArgs,isDeepStrictEqual} from "node:util";
import {distribution,evidencePath,hashFile} from "./evidence.mjs";
import {cachedHash,digest,resolvePack,schedule,checkSlots,selectPacks,versionConflicts} from "./batch_plan.mjs";
import {makePacket,checkIdentity,checkFiles} from "./collect_case.mjs";
import {liveBrief} from "./live_log.mjs";

const root="scripts/mod_engine";
const read=path=>JSON.parse(readFileSync(path));
const store=(path,data)=>{
    const temporary=path+"."+process.pid+".part";
    writeFileSync(temporary,JSON.stringify(data,null,2)+"\n",{flag:"wx"});
    renameSync(temporary,path);
};
const stable=value=>digest(JSON.stringify(value));

// Freeze the driver and its local modules. A later edit to another
// scenario must not silently alter a job waiting in the queue.
export function freezeDriver(destination,verify=false) {
    const copied=new Map();
    function copy(path) {
        if (copied.has(path)) return;
        if (!path.startsWith(root+"/") || !path.endsWith(".mjs") || !lstatSync(path).isFile())
            throw Error("Unexpected browser driver import "+path);
        const output=join(destination,relative(root,path));
        const source=readFileSync(verify?evidencePath(output):path,"utf8");
        copied.set(path,digest(source));
        if (!verify) {
            mkdirSync(dirname(output),{recursive:true});
            writeFileSync(output,source,{flag:"wx"});
        }
        for (const match of source.matchAll(/(?:^|\n)(?:import|export)\s+(?:[^;'"]*?\sfrom\s+)?["'](\.[^"']+)["']/g))
            copy(join(dirname(path),match[1]).split("\\").join("/"));
    }
    copy(root+"/live_check.mjs");
    return stable([...copied].sort());
}

// Use the actual driver parsers, including cross-option rules and source
// archive checks. Keep prepared JARs out of the final run directory.
export function validateInputs(job) {
    const temp=mkdtempSync("build/validate-");
    try {
        const raw=execFileSync(process.execPath,[root+"/live_check.mjs","--validate-inputs","--out",temp,...job.args],
            {encoding:"utf8",stdio:["ignore","pipe","pipe"],maxBuffer:4*1024*1024});
        const result=JSON.parse(raw);
        if (result.name!==job.name || !isDeepStrictEqual(result.archives,job.archives) ||
                !isDeepStrictEqual(result.probe,job.probe))
            throw Error("Driver inputs differ for "+job.name);
    } finally { rmSync(temp,{recursive:true,force:true}); }
}

export async function checkServer(url,site,hashes) {
    const origin=new URL(url);
    if (origin.protocol!=="http:" || !["127.0.0.1","localhost","[::1]"].includes(origin.hostname) ||
        origin.username || origin.password || origin.hash || !origin.pathname.endsWith("/"))
        throw Error("Serve a local site root over HTTP");
    const files=["index.html","webcraft-version.json","minecraft-web-jvm-translator.js",
        "minecraft-web-jvm-bridge.js","wasm-gc/classes263m.wasm"];
    // Stream all five resources from the local server. Keep only the
    // current chunks, including on the full post-run recheck.
    const results=await Promise.allSettled(files.map(file=>new Promise((resolve,reject)=>{
        // http.get never follows a redirect. Hash the delivered bytes
        // directly, without converting the engine into an ArrayBuffer.
        const options={headers:{"Accept-Encoding":"identity"},signal:AbortSignal.timeout(90000)};
        get(new URL(file,origin),options,response=>{
            const hash=createHash("sha256");
            response.on("error",reject);
            response.on("data",chunk=>hash.update(chunk));
            response.on("end",()=>{
                if (!response.complete || response.statusCode!==200 ||
                        hash.digest("hex")!==hashes.get(site.root+"/"+file))
                    reject(Error("Serving different site bytes for "+file));
                else resolve();
            });
        }).on("error",reject);
    })));
    for (const result of results) if (result.status==="rejected") throw result.reason;
}

export function resumePack(job,key,hashes) {
    const path=evidencePath(job.out+"/batch-result.json");
    const saved=read(path);
    if (saved.key!==key || !["review","failed"].includes(saved.status) || saved.build!==job.build ||
            !isDeepStrictEqual(saved.slugs,job.slugs) ||
            !["batch-input.json","observations.json","review-input.json","driver.log"].every(file=>saved.files?.[job.out+"/"+file]))
        throw Error("Changed batch inputs or missing results for "+job.build+". Use a fresh build label.");
    checkFiles(saved.files);
    const plan=read(evidencePath(job.out+"/batch-input.json"));
    // Older packets only carried the job-specific key. New packets also
    // have a hash of the shared inputs so two *different* jobs can be
    // compared without persisting browser flags or other environment data.
    const {conditions}=plan;
    if ((conditions!==undefined && !/^[a-f0-9]{64}$/.test(conditions)) ||
            stable(plan)!==stable({job,key,conditions}))
        throw Error("Mismatched plan for "+job.build);
    const observations=read(evidencePath(job.out+"/observations.json"));
    if (!Array.isArray(observations.flags) || !isDeepStrictEqual(observations.flags,saved.flags) ||
            saved.status!==(observations.flags.length?"failed":"review") || observations.elapsedMs!==saved.ms)
        throw Error("Mismatched completion for "+job.build);
    const packet=read(evidencePath(job.out+"/review-input.json"));
    const base=job.out+"/"+job.name;
    if (packet.build!==job.build || !packet.files[base+".json"] || !packet.files[base+".log"])
        throw Error("Incomplete pack evidence "+job.build);
    checkFiles(packet.files,hashes);
    const report=read(base+".json");
    checkIdentity(report,job);
    return {...saved,reused:true,first:failureHint(saved.status,report)};
}

// Only print a short hint after the evidence checks. Never trust a
// previous console summary on resume or use it to decide a verdict.
function failureHint(status,report) {
    if (status!=="failed") return;
    const {first}=liveBrief(report);
    return first?.replace(/[\p{C}\s]+/gu," ").trim().slice(0,132) || undefined;
}

// An interrupted pack has no completion marker. Preserve it verbatim for
// diagnostics and run it in a fresh directory. Never turn a corrupt marker
// into a silent retry, even if other jobs from that batch are complete.
export function selectRun(job,previous) {
    if (!previous || !existsSync(previous.out)) return job;
    evidencePath(previous.out);
    return existsSync(previous.out+"/batch-result.json") ? previous : job;
}

export async function play(job,directory,entered) {
    const fd=openSync(job.out+"/driver.log","wx");
    const runner=join(directory,"live_check.mjs");
    try {
        return await new Promise((accept,fail)=>{
            const stdio=["ignore",fd,fd];
            if (entered) stdio.push("ipc");
            const proc=spawn(process.execPath,[runner,"--brief",...job.args],{stdio});
            if (entered) proc.on("message",message=>{
                if (message==="world:"+job.build) entered();
            });
            proc.once("error",fail);
            proc.once("close",(code,signal)=>signal ? fail(Error("Browser exited with "+signal)) : accept(code));
        });
    } finally { closeSync(fd); }
}

export async function executePack(job,key,context,run=play) {
    const {site,hashes,corpus,directory,resume} = context;
    if (existsSync(job.out)) {
        if (!resume) throw Error("Existing run "+job.out+". Use --resume only for identical inputs.");
        return resumePack(job,key,hashes);
    }
    mkdirSync(job.out);
    store(job.out+"/batch-input.json",{job,key,conditions:context.conditions});
    const code=await run(job,directory,context.entered);
    const {packet,observations,report}=makePacket(job,site,corpus,hashes);
    if (code!==0) observations.flags.push("driver");
    const status=observations.flags.length ? "failed" : "review";
    store(job.out+"/review-input.json",packet);
    store(job.out+"/observations.json",observations);
    const files={};
    for (const file of ["batch-input.json","observations.json","review-input.json","driver.log"]) {
        const path=job.out+"/"+file;
        files[path]=hashFile(path);
    }
    const result={build:job.build,slugs:job.slugs,key,files,status,flags:observations.flags,ms:observations.elapsedMs};
    // A worker may be interrupted while other packs are still playing.
    // Validate this job before atomically publishing its own marker.
    await context.verify(job);
    store(job.out+"/batch-result.json",result);
    return {...result,first:failureHint(status,report)};
}

async function main() {
    const {values:args}=parseArgs({options:{
        ...Object.fromEntries(["plan","site","url","prefix","jobs","startup-jobs","shard","stop-file","settle","reuse-from"].map(k=>[k,{type:"string"}])),
        resume:{type:"boolean"},"plan-only":{type:"boolean"},timings:{type:"string"}
    }});
    const {plan,url,prefix,site:dir,shard,resume}=args;
    const jobs=Number(args.jobs ?? 1),settle=Number(args.settle || 5);
    const startups=Number(args["startup-jobs"] ?? jobs);
    checkSlots(jobs,startups);
    if (!plan || !prefix || !dir || !url || !Number.isSafeInteger(settle) || settle<5)
        throw Error("Supply --plan --site --url --prefix. Settle for at least 5 seconds.");
    const history=args.timings?read(args.timings):undefined;
    const rows=selectPacks(read(plan),shard,history?.timings ?? history);
    const lockPath=root+"/corpus-26.3.lock.json",indexPath="build/mod-corpus/corpus.json";
    const lock=read(lockPath),corpus=read(indexPath);
    const prior=args["reuse-from"];
    if (prior===prefix) throw Error("Use a fresh prefix with --reuse-from");
    const prepare=(row,prefix,hash)=>resolvePack(row,{prefix,lock,corpus,url,settle,hash,client:process.env.MC_JAR});
    const hash=cachedHash(),source=new Map();
    const packs=rows.map(row=>{
        const job=prepare(row,prefix,hash), previous=prior && prepare(row,prior,hash);
        const conflicts=versionConflicts(job.slugs,lock);
        if (conflicts.length) console.warn("Multiple locked versions in "+job.build+": "+JSON.stringify(conflicts));
        const chosen=selectRun(job,previous);
        source.set(chosen,{row,label:chosen===job?prefix:prior});
        return chosen;
    });
    const hashes=new Map();
    if (new Set(packs.map(job=>job.out)).size!==packs.length)
        throw Error("Overlapping pack labels. Choose a different prefix.");
    const site=distribution(dir,hashes);
    await checkServer(url,site,hashes);
    const unique=new Set(packs.flatMap(p=>p.slugs));
    console.log(packs.length,"packs,",unique.size,"targets,",jobs,"slots,",startups,"simultaneous starts, site",site.sha256);
    if (args["plan-only"]) {
        for (const job of packs) {
            validateInputs(job);
            console.log(job.name,job.slugs.length,job.build,"inputs checked");
        }
        return;
    }
    const directory=mkdtempSync("build/pack-driver-");
    try {
        const browser=process.env.CHROME_PATH || (process.platform==="win32" ?
            "C:/Program Files/Google/Chrome/Application/chrome.exe" : "chromium");
        const version=execFileSync(browser,["--version"],{encoding:"utf8",timeout:20000}).trim();
        const env=Object.fromEntries(["CHROME_FLAGS","WORLD_MS","TITLE_MS","LIBGL_ALWAYS_SOFTWARE",
            "GALLIUM_DRIVER","LP_NUM_THREADS"].map(k=>[k,process.env[k]]));
        const inputs={site,...(startups<jobs?{jobs,startups}:{}),driver:freezeDriver(directory),corpus:hashFile(lockPath),index:hashFile(indexPath),
            runtime:process.version,browser,version,env};
        async function verify(selected) {
            const hash=cachedHash();
            for (const job of selected) {
                const {row,label}=source.get(job);
                if (!isDeepStrictEqual(prepare(row,label,hash),job)) throw Error("Changed inputs for "+job.build);
            }
            if (hash(indexPath)!==inputs.index || hash(lockPath)!==inputs.corpus ||
                    freezeDriver(directory,true)!==inputs.driver || !isDeepStrictEqual(distribution(dir),site))
                throw Error("Batch inputs changed during play. Use a fresh build label.");
            await checkServer(url,site,hashes);
        }
        const context={site,hashes,corpus:inputs.corpus,directory,resume,conditions:stable(inputs),verify:job=>verify([job])};
        const results=[], start=Date.now();
        const stop=()=>!!args["stop-file"] && existsSync(args["stop-file"]);
        const done=await schedule(packs,jobs,async (job,entered)=>{
            const key=stable({job,inputs});
            console.log("Starting",job.build,job.slugs.length,"targets");
            const result=source.get(job).label===prior ? resumePack(job,key,hashes) : await executePack(job,key,{...context,entered});
            results.push(result);
            console.log(result.build,result.status,result.ms,"ms",result.reused?"rechecked":"new",
                [result.flags.join(", "),result.first].filter(Boolean).join(" | "));
        },stop,startups);
        await verify(packs);
        const elapsedMs=Date.now()-start;
        const summary={site,prefix,shard,jobs,startups,elapsedMs,scheduled:packs.length,done,
            timings:Object.fromEntries(results.filter(r=>Number.isSafeInteger(r.ms)&&r.ms>0).map(r=>[packs.find(p=>p.build===r.build).name,r.ms])),
            reviewed:0,failed:results.filter(r=>r.status==="failed").length,
            distinctTargets:new Set(results.flatMap(r=>r.slugs)).size,results};
        const output="build/batch-"+prefix+"-"+(shard||"1/1").replace("/","-")+".json";
        store(output,summary);
        console.log("Finished",done,"of",packs.length,"packs in",elapsedMs,"ms.",summary.failed,"failed.",output);
        if (summary.failed || done!==packs.length) process.exitCode=1;
    } finally { rmSync(directory,{recursive:true,force:true}); }
}

if (process.argv[1]===fileURLToPath(import.meta.url)) await main();
