// Review aid only. The packet is authoritative, and no observation here
// awards a verdict. Keep failed and incomplete steps in execution order.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as same,parseArgs} from "node:util";
import {digest} from "./batch_plan.mjs";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {checkMerged} from "./runtime_proof.mjs";
import {readAttempt} from "./attempts.mjs";
import {inspectActions,briefActions,referenceSamples} from "./action_evidence.mjs";
export {inspectActions,briefActions,referenceSamples};

// Generated handler IDs change with the set of Mixins. Suggest an exact
// name to look up in this recording. Never add it to the reference hits
// or infer a verdict. Do not use a different phase, archive or overload.
export function handlerHints(samples,lock,run,profiles) {
    const signature=name=>name.replace(/^(.*\.[A-Za-z][\w]*\$)[a-z]{3}[0-9]{3}\$/,"$1@");
    const owners=new Map(),indexes=new Map(),hints=[];
    for (const [project,row] of Object.entries(lock.targets)) {
        const own=row.versions.map(v=>lock.files[v]).filter(f=>f.projectId===project);
        if (own.length===1 && run.archives?.[own[0].filename]===own[0].sha256)
            owners.set(row.slug,own[0].filename);
    }
    function index(side) {
        if (indexes.has(side)) return indexes.get(side);
        const byName=new Map();
        for (const mod of run[side+"Loader"] || []) {
            for (const {target,method,mixin} of mod.merged || []) {
                const pos=method.indexOf("(");
                if (pos<=0) continue;
                const name=target+"."+method.slice(0,pos),key=signature(name);
                if (name===key) continue;
                // Even an overload on another owner is ambiguous in the
                // CPU profile, which has no descriptor.
                byName.set(key,byName.has(key) ? null :
                    {file:mod.file,name,merged:{side,mixin,target,method}});
            }
        }
        indexes.set(side,byName);
        return byName;
    }
    let firstUnresolved;
    for (const ref of samples.searches) {
        if (ref.samples) continue;
        const {slug,phase,method}=ref;
        const side=phase==="server" || phase==="serverPlay" ? "server" : "client";
        const key=signature(method),file=owners.get(slug);
        const candidate=file && key!==method && index(side).get(key);
        const recorded=profiles?.[phase]?.methods;
        if (candidate && candidate.file===file && candidate.name!==method &&
            recorded && Object.hasOwn(recorded,candidate.name) && Number.isSafeInteger(recorded[candidate.name]) &&
            recorded[candidate.name]>0) {
            checkMerged(run,file,[candidate.merged]);
            hints.push({slug,phase,method,current:candidate.name,samples:recorded[candidate.name],merged:candidate.merged});
        } else firstUnresolved??=ref;
    }
    return hints.length ? {hintCount:hints.length,firstUnresolved,hints} : {};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
    const {values:{site,brief,reference},positionals}=parseArgs({allowPositionals:true,options:{
        site:{type:"string"},brief:{type:"boolean"},reference:{type:"string"}}});
    if (!site || !positionals.length) throw Error("Pass --site build/site build/pack-PREFIX-NAME [...]");
    const sites=new Map(),snapshot=siteSnapshot(site,sites);
    const bytes=readFileSync(new URL("./corpus-26.3.lock.json",import.meta.url));
    const context={site:snapshot.site,sites,lock:JSON.parse(bytes),corpus:digest(bytes)};
    const read=p=>JSON.parse(readFileSync(evidencePath(p)));
    const prior=reference && JSON.parse(readFileSync(reference,"utf8"));
    if (prior && (prior.corpus!==context.corpus || !prior.targets || !Object.keys(prior.targets).length))
        throw Error("Use a reviewed packet from the same locked corpus");
    const results=positionals.map(out=>{
        const attempt=readAttempt(evidencePath(out),context);
        if (!attempt || out!=="build/pack-"+attempt.build) throw Error("Wrong distribution or run directory "+out);
        const report=read(attempt.evidence),obs=read(out+"/observations.json");
        if (!same(obs.interactions,report.interactions)) throw Error("Interaction evidence differs for "+out);
        const samples=prior && referenceSamples(attempt.slugs,obs.profiles,prior.targets);
        if (attempt.status==="review" && samples?.missing) Object.assign(samples,handlerHints(samples,context.lock,report,obs.profiles));
        return {out,attempt,missingResources:obs.missingResources,failures:report.interactions?.failures,
            runtime:report.errors || report.worldErrors || report.error ? {
                errors:report.errors,worldErrors:report.worldErrors,
                first:report.error || report.errorSamples?.[0]?.[0]
            } : undefined,
            samples,
            ...inspectActions(report,obs.shots)};
    });
    console.log(JSON.stringify({site:snapshot.site,results:brief ? results.map(briefActions) : results},null,brief ? 0 : 2));
}
