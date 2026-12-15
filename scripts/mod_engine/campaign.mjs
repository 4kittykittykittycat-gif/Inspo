// One row per locked target. A complete reviewed run is the unit of evidence.
// No stage can be filled in using another run's partial results.
import {assessBatch} from "./compatibility.mjs";
import {siteSnapshot} from "./evidence.mjs";
import {attemptsForSite,includeAttempts} from "./attempts.mjs";
import {readFileSync,readdirSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";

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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {values:args} = parseArgs({options:{
        ...Object.fromEntries(["plans","reviews","out","live","build","site"].map(k=>[k,{type:"string"}])),
        "verify-evidence":{type:"boolean"},attempts:{type:"boolean"}
    }});
    if (!args.out || !args.plans || (!!args.live !== !!args.build))
        throw Error("Supply --plans and --out. For a single-target sweep also supply --live and --build.");
    const {plans,live,build} = args;
    if (args.site && live) throw Error("Use a separate report for single-target screening");
    if (args.attempts && !args.site) throw Error("--attempts needs --site for raw revalidation");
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
    const [planning,...reports] = assessBatch(inputs,sites);
    const summary = summarize(planning,runs.map((run,i)=>({...run,report:reports[i]})));
    if (site) {
        summary.scope={site,otherReviews:records.length-selected.length,recheckedReviews:selected.length};
        for (const row of summary.results) row.verdict=siteVerdict(row);
        if (args.attempts) {
            const lock=JSON.parse(readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)));
            includeAttempts(summary,attemptsForSite({site,sites,lock,corpus:planning.corpus}));
            console.log(summary.activity);
        }
        if (!selected.length) {
            const failed=planning.results.filter(row=>row.plan==="failed").length;
            summary.distributions.push({digest:site.sha256,builds:[],verified:0,partial:0,
                failed,blocked:0,untested:planning.results.length-failed});
        }
    }
    writeFileSync(args.out,JSON.stringify(summary,null,2)+"\n");
    console.log(summary.summary);
}
