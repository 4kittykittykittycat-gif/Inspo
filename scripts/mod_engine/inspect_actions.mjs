// Review aid only. The packet is authoritative, and no observation here
// awards a verdict. Keep failed and incomplete steps in execution order.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as same,parseArgs} from "node:util";
import {digest} from "./batch_plan.mjs";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {readAttempt} from "./attempts.mjs";
import {inspectActions,briefActions,referenceSamples} from "./action_evidence.mjs";
export {inspectActions,briefActions,referenceSamples};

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
        return {out,attempt,missingResources:obs.missingResources,failures:report.interactions?.failures,
            runtime:report.errors || report.worldErrors || report.error ? {
                errors:report.errors,worldErrors:report.worldErrors,
                first:report.error || report.errorSamples?.[0]?.[0]
            } : undefined,
            samples:prior ? referenceSamples(attempt.slugs,obs.profiles,prior.targets) : undefined,
            ...inspectActions(report,obs.shots)};
    });
    console.log(JSON.stringify({site:snapshot.site,results:brief ? results.map(briefActions) : results},null,brief ? 0 : 2));
}
