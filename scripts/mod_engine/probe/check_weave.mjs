// Transform a pack's targets using the staged Mixin runner before spending
// time on a live world. No entry in the gameplay ledger is written here.
import {readFileSync} from "node:fs";
import {join} from "node:path";
import {parseArgs} from "node:util";
import {cachedHash,digest,resolvePack,selectPacks} from "../batch_plan.mjs";
import {distribution} from "../evidence.mjs";
import {logEvidence} from "../loader_evidence.mjs";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,plan,pack,side}}=parseArgs({options:{
    site:{type:"string"},plan:{type:"string"},pack:{type:"string"},side:{type:"string"}
}});
if (!site || !plan || !pack || !["client","server"].includes(side))
    throw Error("Pass --site build/site --plan PLAN --pack NAME --side server|client");

const json=p=>JSON.parse(readFileSync(p));
const lock=json(new URL("../corpus-26.3.lock.json",import.meta.url));
const row=selectPacks(json(plan)).find(p=>p.name===pack);
if (!row) throw Error("Unknown pack "+pack);
const job=resolvePack(row,{lock,corpus:json("build/mod-corpus/corpus.json"),client:process.env.MC_JAR,
    prefix:"weave",hash:cachedHash(),url:"http://127.0.0.1/",settle:5});
const snapshot=distribution(site);
const archives=[];
function add(path,filename,sha256){
    const bytes=readFileSync(path);
    if (digest(bytes)!==sha256) throw Error("Archive changed "+filename);
    archives.push({filename,bytes});
}
for (const [filename,sha] of Object.entries(job.archives)) {
    const file=Object.values(lock.files).find(f=>f.filename===filename && f.sha256===sha);
    add(join("build/mod-corpus/jars",file.sha1+".jar"),filename,sha);
}
if (job.probe) add(row.options["world-probe"],job.probe.file,job.probe.sha256);
const lines=[],logger=Object.create(console);
for (const method of ["log","info","debug","warn","error"]) logger[method]=(...args)=>{
    lines.push(...args.map(String).join(" ").split("\n"));
    console[method](...args);
};
const start=performance.now();
try {
    const rt=await loadEngine(site,{side,archives,logger,assets:true});
    const loader=rt._modLoader, m=loader.mixins;
    if (!m) throw Error("Mixin runner missing");
    // Table classes have already gone through the normal eager path.
    // Exercise the same transformer for the remainder without running
    // their static initializers or attempting protected class lookups.
    const eager=m.applied,missing=[],unchanged=[],restricted=[];
    let deferred=0;
    for (const name of m.targets) {
        if (rt.isAuthProtectedClass(name)) { restricted.push(name); continue; }
        if (rt._engine.isTable(name)) continue;
        const raw=m.classBytes(name);
        if (!raw) { missing.push(name); continue; }
        if (m.transform(name,raw)===raw) unchanged.push(name);
        ++deferred;
    }
    const events=logEvidence(lines);
    const modErrors=loader.mods.flatMap(mod=>mod.errors.map(error=>mod.id+": "+String(error)));
    const problems={restricted,missing,unchanged,modErrors,early:[...m.early],dropped:m.dropped};
    for (const key of ["unresolvedMixins","dropped","loopFailures","hookFailures"])
        if (events[key].length) problems[key+"Log"]=events[key];
    const result={pack,side,site:snapshot.sha256,archives:job.archives,probe:job.probe,
        modules:loader.mods.length,targets:m.targets.size,eager,deferred,applied:m.applied,problems,
        elapsedMs:Math.round(performance.now()-start)};
    console.log(JSON.stringify(result));
    if (!m.targets.size || m.applied!==m.targets.size || Object.values(problems).some(values=>values.length))
        process.exitCode=1;
} catch (error) {
    console.error("Weave replay failed",error.__cls||error.name,error.detailMessage||error.message,error.stack);
    process.exitCode=1;
}
