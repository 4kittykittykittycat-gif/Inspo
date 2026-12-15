// A pack is the unit of browser isolation. Independent jobs can share
// verified archive hashes, never a browser profile, game directory or save.
import {lstatSync} from "node:fs";
import {basename,join} from "node:path";
import {createHash} from "node:crypto";
import {hashFile} from "./evidence.mjs";

const switches = new Set(("play storage wheel xp-orbs profile-startup profile-create profile-join profile-interactions profile-server "+
    "profile-server-play split-server-profile inspector-pipe share-save event-listeners check-factories superflat experimental-world survey-daylight canopy display wait-ticking").split(" "));
const values = new Set("visit place-template dismiss-screen profile-us item face-storage workbench-conversion".split(" "));
const files = new Set(("world-probe migrations templates template-jar generated-blocks recipes uses pairs slabs signals handling "+
    "crops harvest entities armor tools statue gallery smithing shaping stonecutting stations habitat workshop market landscape route scenario menus terminal portal key-trials vein movement recovery pasture").split(" "));
const actions = new Set(("play storage xp-orbs migrations visit place-template generated-blocks recipes uses pairs slabs signals handling "+
    "crops harvest entities armor display statue gallery smithing shaping stonecutting stations habitat workshop market landscape route scenario menus face-storage terminal canopy portal key-trials vein movement recovery pasture").split(" "));
const safe = s=>typeof s==="string" && /^[a-z0-9][a-z0-9._-]{0,72}$/.test(s);
const object = v=>v && typeof v==="object" && !Array.isArray(v);
const only = (o,keys)=>object(o) && Object.keys(o).every(k=>keys.includes(k));
export const digest = v=>createHash("sha256").update(v).digest("hex");

// Durations affect placement only. A missing timing never drops a case.
// Use one frozen timing file on every host so partitions stay disjoint.
export function balancePacks(rows,index,count,timings) {
    if (timings===undefined) return rows.filter((_,i)=>i%count===index-1);
    if (!object(timings) || !Object.values(timings).every(ms=>Number.isSafeInteger(ms) && ms>0))
        throw Error("Expected positive integer pack durations in milliseconds");
    const observed=rows.flatMap(row=>Object.hasOwn(timings,row.name)?[timings[row.name]]:[]).sort((a,b)=>a-b);
    if (!observed.length) throw Error("Missing pack timings for this plan");
    const median=observed[observed.length>>1];
    const cost=row=>Object.hasOwn(timings,row.name)?timings[row.name]:median;
    const loads=Array(count).fill(0),selected=[];
    for (const row of [...rows].sort((a,b)=>cost(b)-cost(a))) {
        let slot=0;
        for (let i=1;i<count;i++) if (loads[i]<loads[slot]) slot=i;
        loads[slot]+=cost(row);
        if (slot===index-1) selected.push(row);
    }
    return selected;
}

export function selectPacks(plan,shard="1/1",timings) {
    if (!only(plan,["options","packs"]) || plan.options!==undefined && !object(plan.options) ||
            !Array.isArray(plan.packs) || !plan.packs.length) throw Error("Expected a nonempty pack list");
    if (!/^[1-9]\d*\/[1-9]\d*$/.test(shard)) throw Error("Use --shard INDEX/COUNT starting at one");
    const [i,n]=shard.split("/").map(Number);
    if (i>n || n>plan.packs.length) throw Error("Empty shard or bad index");
    const seen=new Set();
    const rows=plan.packs.map(row=>{
        if (!only(row,["name","slugs","options"]) || !safe(row.name) || seen.has(row.name) ||
                !Array.isArray(row.slugs) || !row.slugs.length || !row.slugs.every(safe) ||
                new Set(row.slugs).size!==row.slugs.length || row.options!==undefined && !object(row.options))
            throw Error("Bad pack, duplicate name or repeated slug "+row?.name);
        seen.add(row.name);
        const options={...plan.options,...row.options};
        if (!Object.keys(options).some(k=>actions.has(k) && options[k])) throw Error("Missing gameplay for "+row.name);
        for (const [key,value] of Object.entries(options)) {
            if (switches.has(key) && typeof value==="boolean") continue;
            if (key==="profile-us") {
                if (Number.isSafeInteger(value) && value>=1000 && value<=100000) continue;
            } else if ((values.has(key) || files.has(key)) && typeof value==="string" &&
                    value.trim() && !value.startsWith("-") && !value.includes("\0")) continue;
            throw Error("Invalid pack option "+key);
        }
        if (options["survey-daylight"] && !options.visit)
            throw Error("Survey daylight needs generation visits");
        if (options.superflat && (!options["world-probe"] || options.visit || options.landscape))
            throw Error("Superflat needs a world probe and a separate run from generation checks");
        return {...row,options};
    });
    return balancePacks(rows,i,n,timings);
}

// The lock is authoritative even if the downloaded corpus index changed.
// Check the exact order and digests of all dependencies before starting a browser.
export function resolvePack(row,{prefix,lock,corpus,url,settle,hash,client}) {
    if (!safe(prefix)) throw Error("Use a simple build prefix");
    const {name,slugs,options} = row;
    const build = prefix+"-"+name;
    const out = "build/pack-"+build;
    const archives = Object.create(null), inputs = {};
    for (const slug of slugs) {
        const pair = Object.entries(lock.targets).find(([,t])=>t.slug===slug);
        if (!pair) throw Error("Unknown locked target "+slug);
        const [id,t] = pair, local = corpus.targets[id];
        if (local?.slug!==slug || !t.versions.length || local.items?.length!==t.versions.length)
            throw Error("Different dependency list "+slug);
        for (const [i,version] of t.versions.entries()) {
            const f = lock.files[version], item = local.items[i];
            const file = f.filename;
            if (!item || item.filename!==file || item.sha1!==f.sha1 || item.sha256!==f.sha256 ||
                    /[\\/]/.test(file) || !file.endsWith(".jar") || !/^[0-9a-f]{40}$/.test(f.sha1))
                throw Error("Archive mismatch "+slug);
            if (Object.hasOwn(archives,file) && archives[file]!==f.sha256) throw Error("Conflicting archive "+file);
            if (hash(join("build/mod-corpus/jars",f.sha1+".jar"))!==f.sha256)
                throw Error("Invalid archive "+file);
            archives[file]=f.sha256;
        }
    }
    const args=["--url",url,"--out",out,"--build",build,"--name",name,"--slugs",slugs.join(","),
        "--settle",String(settle),"--registry-check","--frame-capture","--canvas-capture"];
    let probe;
    for (const [key,value] of Object.entries(options)) {
        if (value===false) continue;
        args.push("--"+key);
        if (value===true) continue;
        const path = key==="template-jar" && value==="@client" ? client : String(value);
        if (!path) throw Error("Set MC_JAR for @client");
        if (files.has(key)) {
            inputs[key]=hash(path);
            if (key==="world-probe") probe={file:basename(path),sha256:inputs[key]};
        }
        args.push(path);
    }
    return {name,slugs,build,out,url,archives:{...archives},probe,args,inputs,settle};
}

// One immutable set of local files per phase of this batch. Each child
// also checks the archive bytes it actually passes to Chromium.
export function cachedHash() {
    const cache=new Map();
    const buffer=Buffer.allocUnsafe(512*1024);
    return path=>{
        if (!cache.has(path)) {
            if (!lstatSync(path).isFile()) throw Error("Expected a regular file "+path);
            cache.set(path,hashFile(path,buffer));
        }
        return cache.get(path);
    };
}

export function checkSlots(jobs,startups) {
    if (!Number.isSafeInteger(jobs) || jobs<1) throw Error("Expected a positive number of jobs");
    if (!Number.isSafeInteger(startups) || startups<1 || startups>jobs)
        throw Error("Expected --startup-jobs between 1 and --jobs");
}

// Charging a slot until world entry keeps concurrent browser launches,
// class transforms and initial generation separate from lighter play.
// No time estimate or message from the game can complete a pack.
export async function schedule(rows,jobs,run,stopped=()=>false,startups=jobs) {
    checkSlots(jobs,startups);
    let next=0,free=startups;
    const waiting=[];
    const worker=async()=>{
        while (next<rows.length) {
            if (free) free--;
            else await new Promise(resume=>waiting.push(resume));
            let held=true;
            const release=()=>{
                if (!held) return;
                held=false;
                if (waiting.length) waiting.shift()();
                else free++;
            };
            try {
                // A slot may come back after the last launch or a stop.
                if (next>=rows.length || stopped()) return;
                await run(rows[next++],startups<jobs ? release : undefined);
            } finally {
                // Failed, interrupted and rechecked jobs need no IPC.
                release();
            }
        }
    };
    // Preserve other in-flight reports even on an infrastructure exception.
    const settled=await Promise.allSettled(Array.from({length:Math.min(jobs,rows.length)},worker));
    const failed=settled.find(r=>r.status==="rejected");
    if (failed) throw failed.reason;
    return next;
}

// These checks predict possible collisions between direct archives. Loader
// decisions, checksums and failures are still observed on the original pack.
export function versionConflicts(slugs,lock) {
    const targets=new Map(Object.values(lock.targets).map(t=>[t.slug,t]));
    const projects=new Map();
    for (const slug of slugs) {
        for (const id of targets.get(slug)?.versions || []) {
            const file=lock.files[id];
            if (!file?.projectId) continue; // resolvePack verifies the complete dependency graph.
            let files=projects.get(file.projectId);
            if (!files) projects.set(file.projectId,files=new Map());
            if (!files.has(file.filename)) files.set(file.filename,new Set());
            files.get(file.filename).add(slug);
        }
    }
    return Array.from(projects).filter(([,files])=>files.size>1).map(([project,files])=>({
        project,versions:Array.from(files,([file,requested])=>({file,requested:[...requested]}))
    }));
}
