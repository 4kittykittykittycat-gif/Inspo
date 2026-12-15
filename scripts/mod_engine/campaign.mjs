// One row per locked target. A complete reviewed run is the unit of evidence.
// No stage can be filled in using another run's partial results.
import {assessBatch,assessmentSession} from "./compatibility.mjs";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {attemptsForSite,includeAttempts,readAttempt} from "./attempts.mjs";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as same,parseArgs} from "node:util";

const priority = ["untested","verified","partial","blocked","failed"];

export function summarize(planning, runs) {
    const {corpus} = planning;
    const results = planning.results.map(({project,slug,rank,plan})=>({project,slug,rank,plan,runs:[]}));
    const rows = new Map(results.map(r=>[r.slug,r]));
    const builds = new Map();
    const payloads = new Map();
    for (const {report,site,source} of runs) {
        const {build} = report;
        if (report.corpus !== corpus || !build || builds.has(build))
            throw Error("Mismatched corpus or duplicate build " + build);
        if (site !== undefined && !/^[a-f0-9]{64}$/.test(site?.sha256)) throw Error("Invalid site digest for " + build);
        const digest = site?.sha256;
        const key = digest || "run:" + build;
        if (!payloads.has(key)) payloads.set(key,{digest,builds:[],status:new Map()});
        const payload = payloads.get(key);
        payload.builds.push(build);
        builds.set(build,{build,source,site,summary:report.summary});
        for (const {slug,rank,plan,project,...evidence} of report.results) {
            const row = rows.get(slug);
            if (!row || row.rank !== rank || row.plan !== plan || row.project !== project || !priority.includes(evidence.status))
                throw Error("Mismatched target " + slug);
            if (!evidence.review && !evidence.smoke) continue;
            row.runs.push({build,...evidence});
            // The most conservative verdict wins for the same target on
            // identical bytes. Keep every underlying observation for review.
            const previous = payload.status.get(slug) || "untested";
            if (priority.indexOf(evidence.status) > priority.indexOf(previous))
                payload.status.set(slug,evidence.status);
        }
    }
    const required = Math.ceil(rows.size*0.99);
    const distributions = [...payloads.values()].map(({digest,builds,status})=>{
        const totals = Object.fromEntries(priority.map(k=>[k,0]));
        for (const row of results) totals[row.plan==="failed"?"failed":status.get(row.slug)||"untested"]++;
        return {digest,builds,...totals};
    });
    const bestVerified = Math.max(0,...distributions.map(p=>p.verified));
    return {corpus,summary:{targets:rows.size,required,plansPassed:results.filter(r=>r.plan==="passed").length,
        targetsWithRuns:results.filter(r=>r.runs.length).length,
        targetsWithReviews:results.filter(r=>r.runs.some(e=>e.review)).length,
        bestVerified,remaining:Math.max(0,required-bestVerified)},
        distributions,builds:[...builds.values()],results};
}

// Historic reviews often outlive local artifacts. Scope raw revalidation
// to one site without cherry-picking which of its reviews to include.
export function selectReviews(records,site) {
    if (!site) return records;
    if (!/^[0-9a-f]{64}$/.test(site.sha256) || !site.files) throw Error("Invalid staged distribution");
    return records.filter(({review})=>{
        if (review.site!==undefined && !/^[0-9a-f]{64}$/.test(review.site?.sha256))
            throw Error("Invalid site digest for "+review.build);
        const same=review.site?.sha256===site.sha256;
        if (!same && (review.site?.root===site.root ||
                Object.keys(review.files||{}).some(file=>file.startsWith(site.root+"/"))))
            throw Error("Staged distribution changed for "+review.build);
        return same;
    });
}

// The per-target stage columns all come from the same conservative run.
// Retain the other runs and observations as well, even on a disagreement.
export function siteVerdict(row) {
    const source=row.runs.reduce((prev,next)=>!prev ||
        priority.indexOf(next.status)>priority.indexOf(prev.status) ? next : prev,null);
    const stages=["classLoading","clientInit","serverInit","worldEntry","gameplay","multiMod"];
    return {status:row.plan==="failed"?"failed":source?.status??"untested",build:source?.build??null,
        ...Object.fromEntries(stages.map(stage=>[stage,source?.[stage]??"untested"]))};
}

// A pack can contribute partial verdicts. Each requested report must
// account for every scheduled target and the exact unedited source packet.
export function checkedPack(report,review,attempt,packet) {
    const {build}=report;
    if (!attempt || attempt.build!==build || attempt.status!=="review" || attempt.flags.length)
        throw Error("Missing or unsuccessful attempt "+build);
    if (review?.build!==build || !same({...review,targets:{}},packet))
        throw Error("Source packet differs for "+build);
    const rows=report.results.filter(r=>r.review);
    const expected=[...attempt.slugs].sort();
    if (!expected.length || !review.targets || !same(expected,Object.keys(review.targets).sort()) ||
            !same(expected,rows.map(r=>r.slug).sort()) ||
            !rows.every(r=>r.review.audited===true && r.review.evidence===attempt.evidence))
        throw Error("Incomplete or unrelated reviews for "+build);
    return report;
}

export function reviewSelection(requested,reports) {
    const seen=new Set();
    return requested.map(build=>{
        if (!/^[a-z0-9][a-z0-9._-]*$/.test(build) || seen.has(build))
            throw Error("Invalid or duplicate requested pack "+build);
        seen.add(build);
        const i=reports.findIndex(r=>r.build===build);
        if (i<0) throw Error("No review for requested pack on this site "+build);
        return i;
    });
}

// The ES module cache outlives an audit in session mode. Compare the
// corpus and the actual bytes of the sibling modules. Matching mtimes
// or file sizes cannot tell us whether a handler changed under our feet.
export function sessionGuard(root=fileURLToPath(new URL(".",import.meta.url))) {
    const sources=()=>readdirSync(root).filter(name=>name==="corpus-26.3.lock.json" ||
        name.endsWith(".mjs") && !name.endsWith(".test.mjs"));
    const initial=new Map(sources().map(name=>[name,readFileSync(join(root,name))]));
    return ()=>{
        const names=sources();
        if (names.length!==initial.size ||
                names.some(name=>!initial.get(name)?.equals(readFileSync(join(root,name)))))
            throw Error("Corpus or audit modules changed. Restart the audit.");
    };
}

export function auditLine(summary,packs) {
    const {bestVerified,targets,remaining}=summary;
    return bestVerified+"/"+targets+" verified, "+remaining+" needed"+
        packs.map(({build,summary:s})=>" | "+build+" "+s.verified+" verified"+
            ["partial","failed","blocked"].filter(k=>s[k]).map(k=>" "+s[k]+" "+k).join("")).join("");
}

function runCampaign(args,assess,guard=()=>{}) {
    const packs=[];
    if (!args.out || !args.plans || (!!args.live !== !!args.build))
        throw Error("Supply --plans and --out. For a single-target sweep also supply --live and --build.");
    const {plans,live,build} = args;
    if (args.site && live) throw Error("Use a separate report for single-target screening");
    if (args.attempts && !args.site) throw Error("--attempts needs --site for raw revalidation");
    const requested=args["check-pack"] || [],dest=args["reports-dir"];
    if (requested.length && !args.site) throw Error("--check-pack needs --site for raw revalidation");
    if (dest!==undefined && (!dest || !requested.length)) throw Error("--reports-dir needs --check-pack");
    const sites=new Map();
    const site=args.site ? siteSnapshot(args.site,sites).site : undefined;
    const inputs = [{plans}], runs = [];
    if (live) {
        inputs.push({plans,live,build});
        runs.push({source:live});
    }
    const reviews = args.reviews || "scripts/mod_engine/reviews";
    const records=readdirSync(reviews).filter(s=>s.endsWith(".json")).sort().map(name=>{
        const source = join(reviews,name);
        const review = JSON.parse(readFileSync(source));
        return {review,source};
    });
    const selected=selectReviews(records,site);
    for (const {review,source} of selected) {
        inputs.push({plans,build:review.build,reviews:review,"verify-evidence":!!site || args["verify-evidence"]});
        runs.push({source,site:review.site});
    }
    const [planning,...reports] = assess(inputs,sites);
    const summary = summarize(planning,runs.map((run,i)=>({...run,report:reports[i]})));
    if (site) {
        summary.scope={site,otherReviews:records.length-selected.length,recheckedReviews:selected.length};
        for (const row of summary.results) row.verdict=siteVerdict(row);
        if (args.attempts || requested.length) {
            const lock=JSON.parse(readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)));
            const context={site,sites,lock,corpus:planning.corpus};
            if (args.attempts) {
                includeAttempts(summary,attemptsForSite(context));
                if (!args.brief) console.log(summary.activity);
            }
            const checked=reviewSelection(requested,reports).map(i=>{
                const report=reports[i],out="build/pack-"+report.build;
                const attempt=args.attempts ? summary.attempts.find(a=>a.build===report.build) :
                    readAttempt(out,context);
                const packet=JSON.parse(readFileSync(evidencePath(out+"/review-input.json")));
                return checkedPack(report,selected[i].review,attempt,packet);
            });
            guard();
            for (const report of checked) {
                const {verified,partial,failed,blocked}=report.summary;
                if (dest) writeFileSync(join(dest,"compatibility-"+report.build+".json"),
                    JSON.stringify(report,null,2)+"\n");
                packs.push(report);
                if (!args.brief) console.log(report.build,verified+" verified",partial+" partial",failed+" failed",blocked+" blocked");
            }
        }
        if (!selected.length) {
            const failed=planning.results.filter(row=>row.plan==="failed").length;
            summary.distributions.push({digest:site.sha256,builds:[],verified:0,partial:0,
                failed,blocked:0,untested:planning.results.length-failed});
        }
    }
    if (!packs.length) guard();
    writeFileSync(args.out,JSON.stringify(summary,null,2)+"\n");
    if (args.brief) return auditLine(summary.summary,packs);
    console.log(summary.summary);
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {values:args} = parseArgs({options:{
        ...Object.fromEntries(["plans","reviews","out","live","build","site"].map(k=>[k,{type:"string"}])),
        "verify-evidence":{type:"boolean"},attempts:{type:"boolean"},
        session:{type:"boolean"},brief:{type:"boolean"},"check-pack":{type:"string",multiple:true},"reports-dir":{type:"string"}
    }});
    if (!args.session) {
        const line=runCampaign(args,assessBatch);
        if (line) console.log(line);
    }
    else {
        if (!args.site || !args.plans || !args.out || args.live || args.build || args["check-pack"])
            throw Error("Use --session with --site, --plans and --out. Supply pack names on stdin.");
        const {createInterface}=await import("node:readline");
        const guard=sessionGuard();
        const assess=assessmentSession();
        const lines=createInterface({input:process.stdin,crlfDelay:Infinity});
        for await (const line of lines) {
            const requested=JSON.parse(line);
            if (!Array.isArray(requested) || requested.some(v=>typeof v!=="string"))
                throw Error("Expected a JSON array of build names");
            guard();
            const start=performance.now(),cpu=process.cpuUsage();
            const result=runCampaign({...args,"check-pack":requested},assess,guard);
            const used=process.cpuUsage(cpu);
            if (result) console.log(result+" | "+Math.round(performance.now()-start)+" ms");
            else console.log("Audit completed in",Math.round(performance.now()-start),"ms using",
                Math.round((used.user+used.system)/1000),"ms of CPU time");
        }
    }
}
