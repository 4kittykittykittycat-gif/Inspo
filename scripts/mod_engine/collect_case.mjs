// Build a review packet from a completed live_check run. A clean packet
// is a candidate for review, never a functional verdict.
import {readdirSync,readFileSync,lstatSync} from "node:fs";
import {isDeepStrictEqual} from "node:util";
import {hashFile,evidencePath} from "./evidence.mjs";
import {logEvidence} from "./loader_evidence.mjs";
import {actionProblems} from "./action_evidence.mjs";
import {groupSamples,readRecording} from "./recording_evidence.mjs";

const stages = [
    ["startup","profile","profileStartup"],
    ["create","createProfile","profileCreate"],
    ["join","joinProfile","profileJoin"],
    ["server","serverProfile","profileServer"],
    ["interactions","interactionsProfile","profileInteractions"],
    ["serverPlay","serverPlayProfile","profileServerPlay"]
];
const read = path => JSON.parse(readFileSync(evidencePath(path)));
const problems = ["inactive","loaderFailures","unverified","unhooked","left","sitesWrong",
    "dropped","unresolvedMixins","entityFailures","serializationFailures","hookFailures",
    "workerCrashes","meshFailures","packFailures","shaderFailures","loopFailures"];

export function checkIdentity(report,expected) {
    const {name,build,slugs,url,archives,probe,settle} = expected;
    const c = report.check;
    if (!report.finished || report.name!==name || c?.build!==build || c.url!==url ||
            c.settle!==settle || !c.interact || !c.registryCheck || !c.canvas || !c.frames ||
            !isDeepStrictEqual(report.slugs,slugs) || !isDeepStrictEqual(report.archives,archives) ||
            !!c.inspectorPipe!==!!expected.args?.includes("--inspector-pipe") ||
            !!c.sharedSave!==!!expected.args?.includes("--share-save") ||
            !!c.portal!==!!expected.args?.includes("--portal") ||
            !!c.surveyDaylight!==!!expected.args?.includes("--survey-daylight") ||
            !!c.movement!==!!expected.args?.includes("--movement") ||
            !!c.vein!==!!expected.args?.includes("--vein") ||
            !!c.xpOrbs!==!!expected.args?.includes("--xp-orbs") ||
            !!c.keyTrials!==!!expected.args?.includes("--key-trials") ||
            !!c.workshop!==!!expected.args?.includes("--workshop") ||
            !!c.recovery!==!!expected.args?.includes("--recovery") ||
            !!c.statue!==!!expected.args?.includes("--statue") ||
            !!c.gallery!==!!expected.args?.includes("--gallery") ||
            !!c.shaping!==!!expected.args?.includes("--shaping") ||
            !!c.habitat!==!!expected.args?.includes("--habitat") ||
            !!c.pasture!==!!expected.args?.includes("--pasture") ||
            !!c.pairs?.length!==!!expected.args?.includes("--pairs") ||
            !!c.faceBlock!==!!expected.args?.includes("--face-storage") ||
            !!c.terminal!==!!expected.args?.includes("--terminal") ||
            !!c.stations?.length!==!!expected.args?.includes("--stations") ||
            !!c.recipes?.length!==!!expected.args?.includes("--recipes") ||
            !!c.tools?.length!==!!expected.args?.includes("--tools") ||
            !!c.entities?.length!==!!expected.args?.includes("--entities") ||
            !!c.market!==!!expected.args?.includes("--market") ||
            !!c.harvest!==!!expected.args?.includes("--harvest") ||
            !!c.slabs!==!!expected.args?.includes("--slabs") || !isDeepStrictEqual(c.probe,probe))
        throw Error("Run identity mismatch for "+build);
}

export function makePacket(expected,site,corpus,hashes) {
    const {name,build,out} = expected;
    const prefix = out+"/"+name;
    const report = read(prefix+".json");
    checkIdentity(report,expected);
    const files = {};
    for (const key of ["minecraft-web-jvm-translator.js","wasm-gc/classes263m.wasm"]) {
        const path = site.root+"/"+key;
        const digest = hashes.get(path);
        if (!digest) throw Error("Missing site asset "+key);
        files[path] = digest;
    }
    const buffer = Buffer.allocUnsafe(512*1024);
    const shots = [];
    for (const file of readdirSync(out).sort()) {
        if (!(file===name+".json" || file===name+".log" ||
                file.startsWith(name+"-") && /(?:\.jpg|-methods\.json|\.cpuprofile)$/.test(file))) continue;
        const path = evidencePath(out+"/"+file);
        if (!lstatSync(path).isFile()) throw Error("Non-regular artifact "+file);
        files[path] = hashFile(path,buffer);
        if (file.endsWith(".jpg")) shots.push(file);
    }
    if (!files[prefix+".log"]) throw Error("Missing log "+prefix);
    const evidence = logEvidence(readFileSync(prefix+".log","utf8").split("\n"));
    const flags = [];
    if (!report.ok || report.errors!==0 || report.error || report.worldErrors!==0) flags.push("runtime");
    if (!report.enteredWorld || report.site?.mode!=="engine" || !report.interactions?.returned ||
            !report.interactions?.received || report.interactions.failures?.length) flags.push("gameplay");
    if (!shots.length) flags.push("images");
    flags.push(...actionProblems(report,shots));
    if (report.server?.packFailureCallbacks!==undefined && report.server.packFailureCallbacks!==0)
        flags.push("server.packFailureCallbacks");
    if (!report.registryCheck?.matched || !report.finalRegistryCheck?.matched) flags.push("registries");
    for (const k of problems) if (report[k]?.length || evidence[k]?.length) flags.push(k);
    for (const k of ["unhooked","left","sitesWrong","failed"])
        if (report.server?.[k]?.length) flags.push("server."+k);
    const loaders = {};
    for (const side of ["client","server"]) {
        const all = report[side+"Loader"];
        if (!all?.length || all.some(m=>!m.archiveChecked || m.errors.length || m.missing.length))
            flags.push(side+" loader");
        loaders[side] = (all || []).filter(m=>!m.parent || m.errors.length || m.missing.length || m.gaps);
    }
    const profiles = {};
    for (const [key,property,enabled] of stages) {
        if (!report.check[enabled]) continue;
        const path = prefix+"-"+key, info = report[property];
        if (!info || !files[path+".cpuprofile"] || !files[path+"-methods.json"]) {
            flags.push(key+" profile");
            continue;
        }
        const split=!!report.check.splitServerProfile && (key==="server" || key==="serverPlay");
        const {counts,timing}=readRecording(path,info,read,{split,cost:true});
        profiles[key] = {samples:info.samples,methods:Object.fromEntries([...counts].sort((a,b)=>b[1]-a[1]))};
        if (info.sources) {
            const loader=key==="server" || key==="serverPlay" ? report.serverLoader : report.clientLoader;
            profiles[key].byModule=groupSamples(counts,info.sources,loader);
        }
        if (timing) profiles[key].hotspots = timing;
    }
    // Include the full structured interactions and warning list. Never treat
    // sampled code or a screenshot alone as a reviewed outcome.
    const packet = {build,corpus,site,files,check:report.check,targets:{}};
    const observations = {name,slugs:report.slugs,flags,elapsedMs:report.ms,phases:report.phases,
        error:report.error,profiles,loaders,registries:report.finalRegistryCheck?.registries,
        warnings:report.warnSamples,missingResources:evidence.missingResources,
        shots,interactions:report.interactions};
    return {packet,observations,report};
}

export function checkFiles(files,hashes) {
    const buffer = Buffer.allocUnsafe(512*1024);
    if (!files || !Object.keys(files).length) throw Error("Empty evidence manifest");
    for (const [path,digest] of Object.entries(files)) {
        if (!lstatSync(evidencePath(path)).isFile() || (hashes?.get(path) ?? hashFile(path,buffer))!==digest)
            throw Error("Evidence changed "+path);
    }
}
