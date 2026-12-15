import {sampledMethods} from "./runtime_proof.mjs";
import {profileCost} from "./profile_cost.mjs";
import {partKey} from "./recording.mjs";

// Keep profile trees separate. Processor-local node IDs can overlap across
// ranges. Sum method hits only after walking every tree independently.
export function readRecording(prefix,info,read,{split=false,cost=false,error="Mismatched recording"}={}) {
    const invalid=()=>{throw Error(error+" "+prefix);};
    if (split!==Array.isArray(info.parts) || split && (!info.parts.length || !Number.isSafeInteger(info.partMs) ||
            info.partMs<=0 || !Number.isSafeInteger(info.intervalUs) || info.intervalUs<=0))
        invalid();
    const expected=split ? info.parts : [info];
    const counts=new Map(), labels=new Map(), costs=[];
    let samples=0, last, betweenUs=0;
    for(const [i,part] of expected.entries()) {
        const key=prefix+partKey(i);
        const trace=read(key+".cpuprofile"), names=read(key+"-methods.json");
        if (!trace || !names || !Array.isArray(trace.samples) || trace.samples.length!==part.samples ||
                Object.keys(names).length!==part.translatedMethods) invalid();
        if (split) {
            if (trace.startTime!==part.startTime || trace.endTime!==part.endTime ||
                    last!==undefined && trace.startTime<last) invalid();
            if (last!==undefined) betweenUs+=trace.startTime-last;
            last=trace.endTime;
            const ids=new Set(trace.nodes.map(n=>n.callFrame.functionName).filter(n=>/^jvm__\d+$/.test(n)));
            if(ids.size!==part.translatedMethods || [...ids].some(id=>!Object.hasOwn(names,id))) invalid();
        }
        for(const [id,name] of Object.entries(names)) {
            if (name!==null && (typeof name!=="string" || !name.trim())) invalid();
            if (labels.has(id) && labels.get(id)!==name) invalid();
            labels.set(id,name);
        }
        samples+=trace.samples.length;
        for (const [method,hits] of sampledMethods(trace,names)) counts.set(method,(counts.get(method)||0)+hits);
        if (split || cost && trace.timeDeltas) costs.push(profileCost(trace,names));
    }
    if (samples!==info.samples || labels.size!==info.translatedMethods || split && !samples) invalid();
    const timing=split ? {betweenUs,parts:costs} : costs[0];
    return {counts,timing};
}
