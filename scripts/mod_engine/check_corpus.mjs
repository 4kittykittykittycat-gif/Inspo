// Plan the local corpus on both sides. With --live, also exercise each target in
// a fresh browser profile. A successful plan never counts as a live result.
import {readFileSync, mkdirSync, writeFileSync, existsSync} from "node:fs";
import {join, resolve} from "node:path";
import {spawn} from "node:child_process";
import {fileURLToPath} from "node:url";
import vm from "node:vm";

const args = process.argv.slice(2);
const opt = (key, fallback) => args.includes("--"+key) ? args[args.indexOf("--"+key)+1] : fallback;
const repo = fileURLToPath(new URL("../../", import.meta.url));
const corpus = join(repo, "build/mod-corpus");
const out = resolve(opt("out", "build/mod-engine-check"));
const live = args.includes("--live");
const play = args.includes("--play");
const interact = play || args.includes("--interact");
const gameplayFirst = args.includes("--gameplay-first");
const jobs = Number(opt("jobs", 1));
if (!Number.isSafeInteger(jobs) || jobs < 1) throw Error("Expected a positive number for --jobs");
if (interact && !live) throw Error("--interact requires --live");
const url = opt("url", "http://localhost:8264/");
const settle = opt("settle", "12");
const build = opt("build", "");
const stopFile = opt("stop-file", "");
if (live && args.includes("--resume") && !build) throw Error("Supply the same --build label to resume a live run");
const limit = Number(opt("limit", Infinity)), start = Number(opt("start", 1));
const all = Object.values(JSON.parse(readFileSync(join(corpus, "corpus.json"), "utf8")).targets);
const optimized = new Set(all.filter(t => t.categories?.includes("optimization")).map(t => t.slug));
const content = new Set(["game-mechanics","adventure","food","storage","technology","mobs","magic","transportation","equipment"]);
function priority(t) {
    if (!gameplayFirst) return 0;
    if (optimized.has(t.slug) || t.items?.some(j => optimized.has(j.slug))) return 5;
    const tags = t.categories || [];
    if (tags.includes("worldgen")) return 0;
    if (tags.some(c => content.has(c))) return 1;
    if (tags.includes("decoration")) return 2;
    return tags.includes("library") ? 3 : 4;
}
const targets = all.filter(t => t.rank >= start).sort((a,b) => priority(a)-priority(b) || a.rank-b.rank).slice(0,limit);
if (!targets.length) throw Error("No targets in the requested range");
mkdirSync(out, {recursive:true});
const context = vm.createContext({console, Uint8Array, TextEncoder, TextDecoder, URL, URLSearchParams,
    performance, setTimeout, clearTimeout, atob, btoa, crypto:globalThis.crypto});
context.window = context.self = context;
const translator = join(repo,"target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js");
vm.runInContext(readFileSync(translator, "utf8"), context, {filename:translator});
const {planEngineMods} = context.EaglerJvmTranslator;
const results = [];
for (const t of targets) {
    const row = {rank:t.rank, slug:t.slug, categories:t.categories, plan:false};
    try {
        if (!t.items?.length) throw Error("No local jars");
        const jars = t.items.map(it => {
            if (!/^[a-f0-9]{40}$/i.test(it.sha1)) throw Error("Invalid corpus hash");
            const data = readFileSync(join(corpus,"jars",it.sha1+".jar"));
            return {filename:it.filename, bytes:new Uint8Array(data.buffer, data.byteOffset, data.length)};
        });
        const client = planEngineMods(jars, {side:"client"});
        const server = planEngineMods(jars, {side:"server"});
        row.issues = [];
        for (let i = 0; i < jars.length; i++) {
            for (const [side,record] of [["client",client[i]],["server",server[i]]]) {
                if (record.status !== "active" && record.status !== "elsewhere")
                    row.issues.push({side, id:record.id, reason:record.reason, needs:record.needs});
            }
            if (client[i].status === "elsewhere" && server[i].status === "elsewhere")
                row.issues.push({id:client[i].id, reason:"No matching environment"});
        }
        row.plan = !row.issues.length;
    } catch(e) { row.error = String(e); }
    results.push(row);
}

async function runTarget(row) {
    if (!/^[\w.-]+$/.test(row.slug)) throw Error("Invalid slug");
    const file = join(out,row.slug+".json");
    const saved = () => {
        try { return existsSync(file) && JSON.parse(readFileSync(file,"utf8")); }
        catch { return null; }
    };
    const matches = r => r?.finished && r.name === row.slug && r.check?.url === url &&
        r.check.build === build && r.check.interact === interact && !!r.check.play === play && r.check.settle === Number(settle);
    let result = args.includes("--resume") && saved();
    if (!matches(result)) {
        const child = spawn(process.execPath, [fileURLToPath(new URL("live_check.mjs", import.meta.url)),
            "--url", url, "--repo", repo, "--build", build, "--settle", settle,
            "--slugs", row.slug, "--out", out, "--name", row.slug, ...(play ? ["--play"] : interact ? ["--interact"] : [])],
            {stdio:"inherit"});
        const status = await new Promise((resolve, reject) => {
            child.once("error", reject);
            child.once("close", (code, signal) => signal ? reject(Error(signal)) : resolve(code));
        });
        result = saved();
        if (!matches(result)) throw Error("No complete report for " + row.slug);
        if (status !== 0 && result.ok) throw Error("Browser process failed for " + row.slug);
    }
    row.entered = !!result.enteredWorld;
    row.live = !!(result.ok && row.entered && (!interact || result.interactions?.returned && result.interactions.received));
    if (!row.live) row.failure = result.error || "Compatibility checks failed";
}

function report() {
    const summary = {targets:results.length, plansAccepted:results.filter(r => r.plan).length,
        ...(live ? {build, interact, play, gameplayFirst, finished:results.filter(r => r.live !== undefined).length,
            entered:results.filter(r => r.entered).length} : {}),
        livePassed:live ? results.filter(r => r.live && r.plan).length : null};
    writeFileSync(join(out,"corpus-report.json"),JSON.stringify({summary,results},null,2));
    return summary;
}
if (live) {
    let next = 0;
    async function worker() {
        while (next < results.length) {
            if (stopFile && existsSync(stopFile)) return;
            const row = results[next++];
            await runTarget(row);
            report();
        }
    }
    if (new Set(results.map(r => r.slug)).size !== results.length) throw Error("Duplicate target slug");
    await Promise.all(Array.from({length:Math.min(jobs, results.length)}, worker));
}
console.log(JSON.stringify(report()));
if (results.some(r => !r.plan || (live && !r.live))) process.exitCode = 1;
