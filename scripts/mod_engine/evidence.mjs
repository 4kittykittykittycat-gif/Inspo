import {logEvidence} from "./loader_evidence.mjs";
import {createHash} from "node:crypto";
import {closeSync,existsSync,lstatSync,openSync,readdirSync,readFileSync,readSync} from "node:fs";
import {join,relative,sep} from "node:path";
import {isDeepStrictEqual} from "node:util";

export function evidencePath(path) {
    if (typeof path !== "string" || !/^build\/(?:[a-zA-Z0-9_-][a-zA-Z0-9._-]*\/)*[a-zA-Z0-9_-][a-zA-Z0-9._-]*$/.test(path))
        throw Error("Invalid evidence path " + path);
    let parent = ".";
    for (const part of path.split("/")) {
        parent = join(parent,part);
        if (lstatSync(parent).isSymbolicLink()) throw Error("Symbolic link in " + path);
    }
    return path;
}

export function hashFile(path,buffer=Buffer.allocUnsafe(512*1024)) {
    const fd = openSync(path,"r");
    const h = createHash("sha256");
    try {
        let n;
        while ((n=readSync(fd,buffer,0,buffer.length,null))>0) h.update(buffer.subarray(0,n));
        return h.digest("hex");
    } finally {
        closeSync(fd);
    }
}

// Hash the complete served tree, including the worker, engine classes, table,
// loader, assets, version and any compressed variants. Paths are relative so
// moving a byte-identical stage to a different directory preserves its digest.
export function distribution(root,hashes) {
    evidencePath(root);
    const names = [];
    function walk(dir) {
        for (const entry of readdirSync(dir,{withFileTypes:true})) {
            const path = join(dir,entry.name);
            if (entry.isDirectory()) walk(path);
            else if (entry.isFile()) names.push(relative(root,path).split(sep).join("/"));
            else throw Error("Non-regular entry in " + dir);
        }
    }
    walk(root);
    const h = createHash("sha256");
    const buffer = Buffer.allocUnsafe(512*1024);
    for (const name of names.sort()) {
        const path = join(root,name);
        const digest = hashFile(path,buffer);
        hashes?.set(root+"/"+name,digest);
        h.update(name).update("\0").update(digest).update("\n");
    }
    return {root,files:names.length,sha256:h.digest("hex")};
}

// Share only within one synchronous audit. Every new invocation starts
// with an empty map and reads all staged bytes again.
export function siteSnapshot(root,sites) {
    if (!sites.has(root)) {
        const hashes = new Map();
        sites.set(root,{site:distribution(root,hashes),hashes,checked:new Map()});
    }
    return sites.get(root);
}

export function auditFiles(review,sites=new Map(),counted) {
    const reports = new Map();
    if (!review.files || !Object.keys(review.files).length) throw Error("Missing evidence manifest");
    let cached,checked;
    if (review.site) {
        for (const name of ["minecraft-web-jvm-translator.js","wasm-gc/classes263m.wasm"]) {
            if (!Object.hasOwn(review.files,review.site.root+"/"+name)) throw Error("Missing staged artifact " + name);
        }
        const {root} = review.site;
        const snapshot = siteSnapshot(root,sites);
        if (!isDeepStrictEqual(review.site,snapshot.site)) throw Error("Staged distribution changed");
        cached = snapshot.hashes;
        checked = snapshot.checked;
    }
    const buffer = Buffer.allocUnsafe(512*1024);
    for (const [path,digest] of Object.entries(review.files)) {
        evidencePath(path);
        const json = path.endsWith(".json"), trace = path.endsWith(".cpuprofile");
        // Parse only bytes whose hash was just checked. The same staged
        // engine can appear in dozens of reviews in this synchronous batch.
        // A previously counted trace still needs its full SHA-256 check,
        // but identical bytes need no second in-memory copy or JSON tree.
        const stream=trace && counted?.has(path.replace(/-part-\d+\.cpuprofile$/, ".cpuprofile"));
        const data = json || trace && !stream ? readFileSync(path) : null;
        const actual = data ? createHash("sha256").update(data).digest("hex")
            : cached?.get(path) ?? hashFile(path,buffer);
        if (actual !== digest) throw Error("Evidence changed " + path);
        // A subsequent attempt inventory in this same audit may reference
        // the very same profile, JPEG or report. Never cache between runs.
        checked?.set(path,actual);
        if (json) {
            const record = JSON.parse(data);
            if (review.check && record.check && !isDeepStrictEqual(review.check,record.check))
                throw Error("Check settings changed " + path);
            reports.set(path,record);
        } else if (trace && !stream) reports.set(path,data);
    }
    return reports;
}

// Recheck old harness reports without rewriting their original verdict.
// Warning samples are truncated, so use the full log whenever available.
export function runtimeFailures(run, path) {
    const log = path.replace(/\.json$/, ".log");
    const evidence = logEvidence(log !== path && existsSync(log)
        ? readFileSync(log,"utf8").split("\n") : (run.warnSamples || []).map(([line]) => line));
    const failures = {};
    for (const key of ["entityFailures","serializationFailures","hookFailures","meshFailures","storageFailures","workerBootFailures","workerCrashes","packFailures",
            "dropped","unresolvedMixins","shaderFailures","loopFailures"]) {
        const count = Math.max(run[key]?.length || 0, evidence[key].length);
        if (count) failures[key] = count;
    }
    return Object.keys(failures).length ? failures : null;
}
