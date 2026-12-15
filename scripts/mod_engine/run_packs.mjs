// Replay multiple coherent packs. Each invocation of live_check starts
// Chromium with a brand new user data directory. See GAMEPLAY.md.
import {closeSync,existsSync,lstatSync,mkdirSync,mkdtempSync,openSync,readFileSync,
    renameSync,rmSync,writeFileSync} from "node:fs";
import {spawn,execFileSync} from "node:child_process";
import {fileURLToPath} from "node:url";
import {join,dirname,relative} from "node:path";
import {parseArgs,isDeepStrictEqual} from "node:util";
import {distribution,evidencePath,hashFile} from "./evidence.mjs";
import {cachedHash,digest,resolvePack,schedule,selectPacks} from "./batch_plan.mjs";
import {makePacket,checkIdentity,checkFiles} from "./collect_case.mjs";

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
export function freezeDriver(destination) {
    const copied=new Map();
    function copy(path) {
        if (copied.has(path)) return;
        if (!path.startsWith(root+"/") || !path.endsWith(".mjs") || !lstatSync(path).isFile())
            throw Error("Unexpected browser driver import "+path);
        const source=readFileSync(path,"utf8");
        copied.set(path,digest(source));
        const output=join(destination,relative(root,path));
        mkdirSync(dirname(output),{recursive:true});
        writeFileSync(output,source,{flag:"wx"});
        for (const match of source.matchAll(/(?:^|\n)(?:import|export)\s+(?:[^;'"]*?\sfrom\s+)?["'](\.[^"']+)["']/g))
            copy(join(dirname(path),match[1]).split("\\").join("/"));
    }
    copy(root+"/live_check.mjs");
    return stable([...copied].sort());
}

export async function checkServer(url,site,hashes) {
    const origin=new URL(url);
    if (origin.protocol!=="http:" || !["127.0.0.1","localhost","[::1]"].includes(origin.hostname) ||
        origin.username || origin.password || origin.hash || !origin.pathname.endsWith("/"))
        throw Error("Serve a local site root over HTTP");
    for (const file of ["index.html","webcraft-version.json","minecraft-web-jvm-translator.js",
            "minecraft-web-jvm-bridge.js","wasm-gc/classes263m.wasm"]) {
        const response=await fetch(new URL(file,url),{redirect:"error",signal:AbortSignal.timeout(90000),
            headers:{"Accept-Encoding":"identity"}});
        if (response.status!==200 || digest(new Uint8Array(await response.arrayBuffer()))!==hashes.get(site.root+"/"+file))
            throw Error("Serving different site bytes for "+file);
    }
}

export function resumePack(job,key,hashes) {
    const path=evidencePath(job.out+"/batch-result.json");
    const saved=read(path);
    if (saved.key!==key || !["review","failed"].includes(saved.status) || saved.build!==job.build ||
            !Object.keys(saved.files||{}).length)
        throw Error("Changed batch inputs or missing results for "+job.build+". Use a fresh build label.");
    checkFiles(saved.files);
    const packet=read(evidencePath(job.out+"/review-input.json"));
    const base=job.out+"/"+job.name;
    if (packet.build!==job.build || !packet.files[base+".json"] || !packet.files[base+".log"])
        throw Error("Incomplete pack evidence "+job.build);
    checkFiles(packet.files,hashes);
    checkIdentity(read(base+".json"),job);
    return {...saved,reused:true};
}

async function play(job,directory) {
    const fd=openSync(job.out+"/driver.log","wx");
    const runner=join(directory,"live_check.mjs");
    try {
        return await new Promise((accept,fail)=>{
            const proc=spawn(process.execPath,[runner,...job.args],{stdio:["ignore",fd,fd]});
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
    store(job.out+"/batch-input.json",{job,key});
    const code=await run(job,directory);
    const {packet,observations}=makePacket(job,site,corpus,hashes);
    if (code!==0) observations.flags.push("driver");
    const status=observations.flags.length ? "failed" : "review";
    store(job.out+"/review-input.json",packet);
    store(job.out+"/observations.json",observations);
    const files={};
    for (const file of ["batch-input.json","observations.json","review-input.json","driver.log"]) {
        const path=job.out+"/"+file;
        files[path]=hashFile(path);
    }
    return {build:job.build,slugs:job.slugs,key,files,status,flags:observations.flags,ms:observations.elapsedMs};
}

async function main() {
    const {values:args}=parseArgs({options:{
        ...Object.fromEntries(["plan","site","url","prefix","jobs","shard","stop-file","settle"].map(k=>[k,{type:"string"}])),
        resume:{type:"boolean"},"plan-only":{type:"boolean"}
    }});
    const {plan,url,prefix,site:dir,shard,resume}=args;
    const jobs=Number(args.jobs || 1),settle=Number(args.settle || 5);
    if (!plan || !prefix || !dir || !url || !Number.isSafeInteger(settle) || settle<5)
        throw Error("Supply --plan --site --url --prefix. Settle for at least 5 seconds.");
    const rows=selectPacks(read(plan),shard);
    const lockPath=root+"/corpus-26.3.lock.json",indexPath="build/mod-corpus/corpus.json";
    const lock=read(lockPath),corpus=read(indexPath);
    const prepare=()=>{
        const hash=cachedHash();
        return rows.map(row=>resolvePack(row,{prefix,lock,corpus,url,settle,hash,client:process.env.MC_JAR}));
    };
    const packs=prepare();
    const hashes=new Map();
    const site=distribution(dir,hashes);
    await checkServer(url,site,hashes);
    const unique=new Set(packs.flatMap(p=>p.slugs));
    console.log(packs.length,"packs,",unique.size,"targets,",jobs,"slots, site",site.sha256);
    if (args["plan-only"]) return;
    const directory=mkdtempSync("build/pack-driver-");
    try {
        const browser=process.env.CHROME_PATH || (process.platform==="win32" ?
            "C:/Program Files/Google/Chrome/Application/chrome.exe" : "chromium");
        const version=execFileSync(browser,["--version"],{encoding:"utf8",timeout:20000}).trim();
        const env=Object.fromEntries(["CHROME_FLAGS","WORLD_MS","TITLE_MS","LIBGL_ALWAYS_SOFTWARE",
            "GALLIUM_DRIVER","LP_NUM_THREADS"].map(k=>[k,process.env[k]]));
        const inputs={site,driver:freezeDriver(directory),corpus:hashFile(lockPath),index:hashFile(indexPath),
            runtime:process.version,browser,version,env};
        const context={site,hashes,corpus:inputs.corpus,directory,resume};
        const results=[], start=Date.now();
        const stop=()=>!!args["stop-file"] && existsSync(args["stop-file"]);
        const done=await schedule(packs,jobs,async job=>{
            const key=stable({job,inputs});
            console.log("Starting",job.build,job.slugs.length,"targets");
            const result=await executePack(job,key,context);
            results.push(result);
            console.log(result.build,result.status,result.ms,"ms",result.reused?"rechecked":"new",result.flags.join(", "));
        },stop);
        // Publish the completion markers only after rechecking the batch.
        if (!isDeepStrictEqual(packs,prepare()) || hashFile(indexPath)!==inputs.index ||
                hashFile(lockPath)!==inputs.corpus || !isDeepStrictEqual(distribution(dir),site))
            throw Error("Batch inputs changed during play. Use a fresh build label.");
        await checkServer(url,site,hashes);
        for (const result of results) {
            if (result.reused) continue;
            const job=packs.find(p=>p.build===result.build);
            store(job.out+"/batch-result.json",result);
        }
        const elapsedMs=Date.now()-start;
        const summary={site,prefix,shard,jobs,elapsedMs,scheduled:packs.length,done,
            reviewed:0,failed:results.filter(r=>r.status==="failed").length,
            distinctTargets:new Set(results.flatMap(r=>r.slugs)).size,results};
        const output="build/batch-"+prefix+"-"+(shard||"1/1").replace("/","-")+".json";
        store(output,summary);
        console.log("Finished",done,"of",packs.length,"packs in",elapsedMs,"ms.",summary.failed,"failed.",output);
        if (summary.failed || done!==packs.length) process.exitCode=1;
    } finally { rmSync(directory,{recursive:true,force:true}); }
}

if (process.argv[1]===fileURLToPath(import.meta.url)) await main();
