// Diagnostics only. CDP samples wall time, including idle time. Charge the
// interval until the next sample to the last stack observed. Keep both ends
// and long intervals separate, since we don't know what ran in those gaps.
import {aggregateProfile} from "./runtime_proof.mjs";

const maxIntervalUs = 100_000;

function label({functionName:name,url="",lineNumber},names) {
    if (typeof name!=="string" || typeof url!=="string") throw Error("Invalid call frame");
    if (/^jvm__\d+$/.test(name)) {
        const method = Object.hasOwn(names,name) && names[name];
        return method ? "JVM "+method : "Unmapped "+name;
    }
    if (!url && /^\(.+\)$/.test(name)) return "V8 "+name;
    const source = url.split(/[?#]/,1)[0];
    if (source.startsWith("wasm:") || /\.wasm(?:-|$)/.test(source) || /^wasm-function\[/.test(name))
        return "Wasm "+(name||"(anonymous)");
    const file = source.match(/(?:^|\/)([\w.-]+\.m?js)$/)?.[1];
    const line = Number.isInteger(lineNumber) && lineNumber>=0 ? ":"+(lineNumber+1) : "";
    return "JS "+(name||"(anonymous)")+(file ? " "+file+line : "");
}

function top(counts,limit) {
    return [...counts].sort((a,b)=>b[1]-a[1]).slice(0,limit).map(([frame,us])=>({frame,us}));
}

export function profileCost(profile,names,limit=12) {
    const {samples,timeDeltas,startTime,endTime} = profile;
    const durationUs = endTime-startTime;
    if (!Array.isArray(samples) || !Array.isArray(timeDeltas) || timeDeltas.length!==samples.length ||
            !Number.isSafeInteger(startTime) || !Number.isSafeInteger(endTime) ||
            !Number.isSafeInteger(durationUs) || durationUs<0 || !Number.isSafeInteger(limit) || limit<=0)
        throw Error("Invalid profile timing");
    const weights = new Float64Array(samples.length);
    let clock=0, high=0, beforeUs=0, reversals=0, gaps=0, gapUs=0, coveredUs=0;
    for (let i=0; i<timeDeltas.length; i++) {
        const delta = timeDeltas[i];
        if (!Number.isSafeInteger(delta)) throw Error("Invalid sample delta");
        clock += delta;
        if (clock<0 || clock>durationUs) throw Error("Sample outside recording");
        // Chrome can emit samples out of order. Never count the overlap twice.
        if (delta<0) reversals++;
        const span = Math.max(0,clock-high);
        high += span;
        if (!i) beforeUs = span;
        else if (span>maxIntervalUs) {
            gaps++;
            gapUs += span;
        } else {
            coveredUs += span;
            weights[i-1] = span;
        }
    }
    const self = new Map();
    const inclusive = aggregateProfile(profile,frame=>label(frame,names),weights,self);
    return {durationUs,beforeUs,afterUs:durationUs-high,gaps,gapUs,reversals,coveredUs,
        self:top(self,limit),inclusive:top(inclusive,limit)};
}
