// Keep loader checks, single-target live runs and reviewed feature evidence separate.
import {readFileSync, writeFileSync, existsSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {createHash} from "node:crypto";
import {auditFiles} from "./evidence.mjs";
import {checkMerged,checkModules} from "./runtime_proof.mjs";
import {profileStages,readRecording} from "./recording_evidence.mjs";
import {actionProblems} from "./action_evidence.mjs";
import {logEvidence} from "./loader_evidence.mjs";

const read = path => JSON.parse(readFileSync(path, "utf8"));
// Recheck old harness reports without rewriting their original verdict.
// Warning samples are truncated, so use the full log whenever available.
export function runtimeFailures(run, path) {
    const log = path.replace(/\.json$/, ".log");
    const evidence = logEvidence(log !== path && existsSync(log)
        ? readFileSync(log,"utf8").split("\n") : (run.warnSamples || []).map(([line]) => line));
    const failures = {};
    for (const key of ["entityFailures","serializationFailures","hookFailures","meshFailures","workerCrashes","packFailures",
            "dropped","unresolvedMixins","shaderFailures","loopFailures"]) {
        const count = Math.max(run[key]?.length || 0, evidence[key].length);
        if (count) failures[key] = count;
    }
    return Object.keys(failures).length ? failures : null;
}
const lock = readFileSync(new URL("corpus-26.3.lock.json", import.meta.url));
const corpus = createHash("sha256").update(lock).digest("hex");
const {targets, files} = JSON.parse(lock);

// Each build gets fresh verdicts and profile evidence. Identical site
// roots share a single hash snapshot only within this synchronous batch.
export function assessBatch(inputs,sites = new Map()) {
    return inputs.map(args=>assess(args,sites));
}

// Keep only the previous batch's derived method counts in this process.
// A new request always gets a fresh site snapshot and rehashes all evidence.
// The caller cannot supply counts, and verdicts and log checks are never saved.
export function assessmentSession() {
    let previous=new Map();
    return (inputs,sites=new Map())=>{
        const next=new Map();
        const results=inputs.map(args=>assess(args,sites,{previous,next}));
        previous=next;
        return results;
    };
}

function assess(args,sites,session) {
    if (args["verify-evidence"] && !args.reviews) throw Error("--verify-evidence requires --reviews");
    if ((args.live || args.reviews) && !args.build)
        throw Error("Supply --build for live runs or reviews");
    const rows = new Map();
    const stages = ["classLoading","clientInit","serverInit","worldEntry","gameplay","multiMod"];
    for (const [project, t] of Object.entries(targets)) {
        if (rows.has(t.slug)) throw Error("Duplicate target " + t.slug);
        rows.set(t.slug, {project, rank:t.rank, slug:t.slug, plan:"untested",
            ...Object.fromEntries(stages.map(k => [k,"untested"])), status:"untested"});
    }
    if (args.plans) {
        const seen = new Set();
        for (const plan of read(args.plans).results) {
            const row = rows.get(plan.slug);
            if (!row || row.rank !== plan.rank || seen.has(plan.slug) || typeof plan.plan !== "boolean")
                throw Error("Invalid plan for " + plan.slug);
            seen.add(plan.slug);
            row.plan = plan.plan ? "passed" : "failed";
            if (!plan.plan) {
                row.status = "failed";
                row.issues = plan.error || plan.issues;
            }
        }
    }
    if (args.live) for (const row of rows.values()) {
        const path = join(args.live, row.slug + ".json");
        if (!existsSync(path)) continue;
        const run = read(path);
        if (run.check?.build !== args.build || run.name !== row.slug ||
                run.slugs?.length !== 1 || run.slugs[0] !== row.slug)
            throw Error("Mismatched run " + path);
        if (!run.finished) continue;
        row.run = path;
        row.smoke = run.ok ? "passed" : "failed";
        const failures = runtimeFailures(run,path);
        if (failures) {
            row.rawSmoke = row.smoke;
            row.smoke = "failed";
            row.runtimeFailures = failures;
        }
        if (run.error) row.error = run.error;
        if (run.enteredWorld) row.worldEntry = "passed";
        const target = targets[row.project];
        const file = target.versions.map(v => files[v]).find(f => f.projectId === row.project);
        const report = run.reports?.[file?.filename];
        if (report?.[0] && report[1] === "active" && !run.dataOnly?.[file.filename])
            row.clientActive = true;
        const sides = [];
        for (const side of ["client","server"]) {
            const mod = run[side+"Loader"]?.find(m => !m.parent && m.file === file?.filename);
            if (!mod) continue;
            sides.push(mod);
            if (mod.errors.length || mod.missing.length) row[side+"Init"] = "failed";
            else if (mod.ran.length) row[side+"Init"] = "passed";
            else if (!Object.keys(mod.expected).length) row[side+"Init"] = "inapplicable";
        }
        if (sides.some(m => m.archiveChecked && m.defined > 0)) row.classLoading = "passed";
        // World entry alone says nothing about which entrypoints or features ran.
        if (row.plan !== "failed") row.status = row.smoke === "passed" && !stages.some(k => row[k] === "failed") ? "partial" : "failed";
    }
    // A review is a human decision. These checks only validate provenance and
    // reject claims which conflict with the corresponding live run.
    let profiles = new Map();
    const failures = new Map();
    function auditReview(reports,review,row,manifest) {
        const run = reports.get(review.evidence);
        const slug = row.slug;
        if (!run?.finished || run.check?.build !== args.build || !run.slugs?.includes(slug))
            throw Error("No matching completed run for " + slug);
        if (row.worldEntry === "passed" && !run.enteredWorld) throw Error("No world entry for " + slug);
        // A reviewed pack may include dozens of targets. Inspect its complete
        // log once and apply the same failure evidence to all of them.
        if (row.gameplay === "passed" && !failures.has(review.evidence)) {
            const root=review.evidence.slice(0,review.evidence.lastIndexOf("/")+1);
            const shots=Object.keys(manifest).filter(k=>k.startsWith(root) && k.endsWith(".jpg")).map(k=>k.slice(root.length));
            const gaps=actionProblems(run,shots);
            if (gaps.length) throw Error("Incomplete gameplay proof for "+review.evidence+": "+gaps.join(", "));
            failures.set(review.evidence,runtimeFailures(run,review.evidence));
        }
        if (row.gameplay === "passed" && (!run.ok || !run.check.interact || run.errors || run.error ||
                failures.get(review.evidence)))
            throw Error("Unclean run for " + slug);
        if (row.multiMod === "passed" && run.slugs.length < 2) throw Error("No pack for " + slug);
        const input = targets[row.project];
        if (run.archives) {
            for (const version of input.versions) {
                const {filename,sha256} = files[version];
                if (run.archives[filename] !== sha256) throw Error("Mismatched locked archive " + filename);
            }
        }
        const file = input.versions.map(v=>files[v]).find(f=>f.projectId === row.project);
        for (const [side,property,flag,field] of profileStages) {
            const methods=review[field], enabled=run.check[flag], info=run[property];
            if (methods===undefined) continue;
            const prefix = review.evidence.replace(/\.json$/,"") + "-"+side;
            const path = prefix + ".cpuprofile";
            const names = reports.get(prefix + "-methods.json");
            if (!run.archives || !enabled || !info || !Object.hasOwn(manifest,path) ||
                    !names || !Array.isArray(methods) || !methods.length || new Set(methods).size !== methods.length ||
                    methods.some(m=>typeof m!=="string" || !m.trim()))
                throw Error("Missing "+side+" profile evidence for " + slug);
            if (!profiles.has(path)) {
                const split=!!run.check.splitServerProfile && (side==="server" || side==="serverPlay");
                const readPart=file=>{
                    if (!Object.hasOwn(manifest,file) || !reports.has(file)) throw Error("Missing recording "+file);
                    return file.endsWith(".cpuprofile") ? JSON.parse(reports.get(file)) : reports.get(file);
                };
                const {counts}=readRecording(prefix,info,readPart,{split,error:"Profile metadata changed for "+slug});
                profiles.set(path,counts);
            }
            for (const method of methods)
                if (!profiles.get(path).has(method)) throw Error("Method absent from samples " + method);
        }
        if (review.modules && (!run.archives || !Array.isArray(review.modules)))
            throw Error("Nested module claims require locked archive digests and a module list");
        let loaded = false;
        if (review.merged !== undefined) {
            if (review.modules || row.classLoading !== "passed") throw Error("Conflicting class evidence");
            checkMerged(run,file?.filename,review.merged);
            loaded = true;
        }
        for (const side of ["client","server"]) {
            const loader = run[side+"Loader"];
            const mod = loader?.find(m=>!m.parent && m.file === file?.filename);
            if (mod?.archiveChecked && mod.defined > 0) loaded = true;
            const stage = row[side+"Init"];
            if (review.modules) {
                if (stage !== "passed") throw Error("Require nested entrypoint evidence on both sides");
                checkModules(mod,loader,review.modules);
                loaded = true;
                continue;
            }
            if (stage === "passed" && (!mod?.ran.length || mod.missing.length || mod.errors.length))
                throw Error("Unconfirmed " + side + " initialization for " + slug);
            if (stage === "inapplicable" && (mod ? Object.keys(mod.expected).length :
                    input[side+"Side"] === "required"))
                throw Error("Required " + side + " initialization for " + slug);
        }
        if (row.classLoading === "passed" && !loaded) throw Error("No owned class for " + slug);
        if (row.classLoading === "inapplicable") {
            const pack = run.dataOnly?.[file?.filename];
            if (loaded || !pack || !run.serverPacks?.includes(pack))
                throw Error("No active data-only pack for " + slug);
        }
    }

    if (args.reviews) {
        const reviews = typeof args.reviews==="string" ? read(args.reviews) : args.reviews;
        if (reviews.build !== args.build || reviews.corpus !== corpus)
            throw Error("Review build or corpus mismatch");
        // Bind counts to every trace, method map, split-part report, build
        // and site. Only use them after rehashing this entire manifest.
        const key=session && args["verify-evidence"] && reviews.site &&
            JSON.stringify([corpus,reviews.build,reviews.site,reviews.files]);
        const previous=key && session.previous.get(key);
        const reports=args["verify-evidence"] ? auditFiles(reviews,sites,previous || undefined) : null;
        if (key) {
            profiles=new Map(previous);
            session.next.set(key,profiles);
        }
        for (const [slug, review] of Object.entries(reviews.targets)) {
            const row = rows.get(slug);
            if (!row || !review.evidence?.trim() || !review.observation?.trim())
                throw Error("Missing target or evidence for " + slug);
            for (const [key, value] of Object.entries(review.stages)) {
                if (!stages.includes(key) || !["passed","failed","partial","blocked","inapplicable"].includes(value)
                        || (["gameplay","worldEntry"].includes(key) && value === "inapplicable"))
                    throw Error("Invalid stage for " + slug + ": " + key);
                if (row[key] === "failed" && value !== "failed")
                    throw Error("Review contradicts failed " + key + " for " + slug);
                row[key] = value;
            }
            if (reports) auditReview(reports,review,row,reviews.files);
            row.review = {evidence:review.evidence, observation:review.observation,audited:!!reports,
                modules:review.modules,merged:review.merged};
            for (const [,,,field] of profileStages)
                if (review[field]!==undefined) row.review[field]=review[field];
            const values = stages.map(k => row[k]);
            if (row.plan === "failed" || row.smoke === "failed" || values.includes("failed")) row.status = "failed";
            else if (values.includes("blocked")) row.status = "blocked";
            else if (row.plan === "passed" && row.gameplay === "passed" && row.worldEntry === "passed" &&
                     !values.includes("partial") && !values.slice(0,3).includes("untested")) row.status = "verified";
            else row.status = "partial";
        }
    }
    const results = [...rows.values()].sort((a,b) => a.rank-b.rank);
    const count = fn => results.filter(fn).length;
    const summary = {targets:rows.size, required:Math.ceil(rows.size * 0.99),
        plansPassed:count(r => r.plan === "passed"), ...Object.fromEntries(
            ["verified","partial","failed","blocked","untested"].map(s => [s,count(r => r.status === s)]))};
    return {corpus, build:args.build || null, summary, results};
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {values: args} = parseArgs({options: {
        ...Object.fromEntries(["plans","live","build","reviews","out"].map(key => [key,{type:"string"}])),
        "verify-evidence":{type:"boolean"}
    }});
    if (!args.out) throw Error("Supply --out");
    const [report] = assessBatch([args]);
    writeFileSync(args.out,JSON.stringify(report,null,2)+"\n");
    console.log(report.summary);
}
