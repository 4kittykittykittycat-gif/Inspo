// Diagnostic pack history. A failed pack does not establish which member
// failed. Neither a clean driver exit nor a method sample awards any credit.
import {existsSync,readFileSync,readdirSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {resumePack} from "./run_packs.mjs";
import {runtimeFailures} from "./compatibility.mjs";

const read=path=>JSON.parse(readFileSync(evidencePath(path)));
const hex=/^[a-f0-9]{64}$/;

function checkTargets(job,lock) {
    const targets=new Map(Object.values(lock.targets).map(t=>[t.slug,t]));
    const wanted={};
    if (!Array.isArray(job.slugs) || !job.slugs.length || job.slugs.length!==new Set(job.slugs).size)
        throw Error("Missing or repeated targets in "+job.build);
    for (const slug of job.slugs) {
        const target=targets.get(slug);
        if (!target?.versions?.length) throw Error("Unknown attempt target "+slug);
        for (const version of target.versions) {
            const {filename,sha256}=lock.files[version];
            if (Object.hasOwn(wanted,filename) && wanted[filename]!==sha256)
                throw Error("Conflicting archive "+filename);
            wanted[filename]=sha256;
        }
    }
    if (!isDeepStrictEqual(job.archives,wanted)) throw Error("Mismatched attempt archives for "+job.build);
}

// Validate the same completed bundle as --resume. The recorded test inputs
// are historical. Replaying against today's driver requires run_packs --resume.
export function readAttempt(out,{site,sites,corpus,lock}) {
    const packet=read(out+"/review-input.json");
    if (!hex.test(packet.site?.sha256)) throw Error("Missing attempt distribution in "+out);
    if (packet.site.sha256!==site.sha256 && packet.site.root!==site.root) return null;
    if (packet.site.sha256!==site.sha256 || packet.site.files!==site.files)
        throw Error("Attempt distribution changed in "+out);
    const snapshot=siteSnapshot(packet.site.root,sites);
    const {hashes}=snapshot;
    if (!isDeepStrictEqual(packet.site,snapshot.site)) {
        throw Error("Attempt distribution changed in "+out);
    }
    const {job,key}=read(out+"/batch-input.json");
    if (!hex.test(key) || job.out!==out || !/^[a-z0-9][a-z0-9._-]*$/.test(job.name) ||
            !/^[a-z0-9][a-z0-9._-]*$/.test(job.build) || !job.build.endsWith("-"+job.name) ||
            packet.build!==job.build || packet.corpus!==corpus || !isDeepStrictEqual(packet.targets,{}))
        throw Error("Invalid attempt identity for "+out);
    checkTargets(job,lock);
    for (const name of ["minecraft-web-jvm-translator.js","wasm-gc/classes263m.wasm"]) {
        const path=snapshot.site.root+"/"+name;
        if (!hashes.has(path) || packet.files[path]!==hashes.get(path))
            throw Error("Attempt missing site evidence for "+path);
    }
    const result=resumePack(job,key,{get:path=>hashes.get(path)??snapshot.checked.get(path)});
    const obs=read(out+"/observations.json");
    const path=out+"/"+job.name+".json", report=read(path);
    if (obs.name!==job.name || !isDeepStrictEqual(obs.slugs,job.slugs) || !isDeepStrictEqual(packet.check,report.check) ||
            !isDeepStrictEqual(obs.phases,report.phases) || result.ms!==report.ms ||
            !Number.isSafeInteger(result.ms) || result.ms<0)
        throw Error("Attempt observations differ for "+out);
    const shots=Object.keys(packet.files).filter(file=>file.startsWith(out+"/") && file.endsWith(".jpg"));
    if (!isDeepStrictEqual(shots.map(file=>file.slice(out.length+1)).sort(),obs.shots))
        throw Error("Attempt images differ for "+out);
    const profiles=Object.fromEntries(Object.entries(obs.profiles).map(([phase,info])=>{
        if (!packet.files[out+"/"+job.name+"-"+phase+".cpuprofile"] ||
            !packet.files[out+"/"+job.name+"-"+phase+"-methods.json"] ||
            !Number.isSafeInteger(info.samples) || info.samples<0)
            throw Error("Incomplete profile for "+out);
        return [phase,info.samples];
    }));
    const issues=runtimeFailures(report,path);
    const flags=[...new Set([...result.flags,...Object.keys(issues||{})])];
    return {build:job.build,pack:job.name,slugs:job.slugs,status:flags.length?"failed":"review",
        flags,issues,elapsedMs:result.ms,phases:report.phases,enteredWorld:!!report.enteredWorld,
        shots:shots.length,profiles,error:report.error?.slice(0,300),evidence:path};
}

export function attemptsForSite(context) {
    const result=[];
    for (const dir of readdirSync("build").sort()) {
        if (!dir.startsWith("pack-")) continue;
        const out="build/"+dir;
        if (!existsSync(out+"/batch-result.json")) continue;
        const attempt=readAttempt(out,context);
        if (attempt) {
            if (dir!=="pack-"+attempt.build) throw Error("Unexpected pack directory "+dir);
            result.push(attempt);
        }
    }
    return result;
}

export function includeAttempts(summary,attempts) {
    const rows=new Map(summary.results.map(row=>[row.slug,row]));
    const byRun=new Map();
    const failures=new Set(),pending=new Set();
    for (const attempt of attempts) {
        const {build,slugs,status}=attempt;
        if (byRun.has(build) || !["failed","review"].includes(status) ||
                !slugs.length || slugs.length!==new Set(slugs).size)
            throw Error("Invalid or duplicate attempt "+build);
        byRun.set(build,attempt);
        const outstanding=[];
        for (const slug of slugs) {
            const row=rows.get(slug);
            if (!row) throw Error("Unknown attempt target "+slug);
            if (status==="failed") failures.add(slug);
            else if (!row.runs.some(r=>r.build===build && r.review)) {
                pending.add(slug);
                outstanding.push(slug);
            }
        }
        attempt.unreviewed=outstanding;
    }
    for (const row of rows.values()) row.attempts=[];
    for (const {slugs,build} of attempts)
        for (const slug of slugs) rows.get(slug).attempts.push(build);
    // Counts overlap. A new failure is always visible even after a
    // successful review. No driver result writes a compatibility verdict.
    summary.attempts=attempts;
    summary.activity={packs:attempts.length,failedPacks:attempts.filter(a=>a.status==="failed").length,
        attemptedTargets:summary.results.filter(row=>row.attempts.length).length,
        inFailedPacks:failures.size,awaitingReview:pending.size,
        screenshots:attempts.reduce((n,a)=>n+a.shots,0),
        profiles:attempts.reduce((n,a)=>n+Object.keys(a.profiles).length,0)};
}
