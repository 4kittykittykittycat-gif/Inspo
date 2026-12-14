// One row per locked target. A complete reviewed run is the unit of evidence.
// No stage can be filled in using another run's partial results.
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,readdirSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";

export function summarize(planning, runs) {
    const {corpus} = planning;
    const results = planning.results.map(({project,slug,rank,plan})=>({project,slug,rank,plan,runs:[]}));
    const rows = new Map(results.map(r=>[r.slug,r]));
    const builds = new Map();
    const payloads = new Map();
    const priority = ["untested","verified","partial","blocked","failed"];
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

if (process.argv[1] === fileURLToPath(import.meta.url)) {
    const {values:args} = parseArgs({options:{
        ...Object.fromEntries(["plans","reviews","out","live","build"].map(k=>[k,{type:"string"}])),
        "verify-evidence":{type:"boolean"}
    }});
    if (!args.out || !args.plans || (!!args.live !== !!args.build))
        throw Error("Supply --plans and --out. For a single-target sweep also supply --live and --build.");
    const dir = mkdtempSync(join(tmpdir(),"mod-campaign-"));
    const file = join(dir,"report.json");
    const measure = (...extra)=>{
        execFileSync(process.execPath,[fileURLToPath(new URL("compatibility.mjs",import.meta.url)),
            "--out",file,"--plans",args.plans,...extra],{stdio:["ignore","ignore","inherit"]});
        return JSON.parse(readFileSync(file));
    };
    try {
        const planning = measure();
        const runs = [];
        if (args.live) runs.push({source:args.live,report:measure("--live",args.live,"--build",args.build)});
        const reviews = args.reviews || "scripts/mod_engine/reviews";
        for (const name of readdirSync(reviews).filter(s=>s.endsWith(".json")).sort()) {
            const source = join(reviews,name);
            const {build,site} = JSON.parse(readFileSync(source));
            const report = measure("--build",build,"--reviews",source,...(args["verify-evidence"]?["--verify-evidence"]:[]));
            runs.push({source,site,report});
        }
        const summary = summarize(planning,runs);
        writeFileSync(args.out,JSON.stringify(summary,null,2)+"\n");
        console.log(summary.summary);
    } finally {
        rmSync(dir,{recursive:true,force:true});
    }
}
