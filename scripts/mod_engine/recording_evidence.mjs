import {sampledMethods} from "./runtime_proof.mjs";
import {profileCost} from "./profile_cost.mjs";
import {partKey} from "./recording.mjs";

// Recording suffix, report property, enabling flag and the corresponding
// method evidence field. No phase may borrow samples from another.
export const profileStages = [
    ["startup","profile","profileStartup","startupMethods"],
    ["create","createProfile","profileCreate","createMethods"],
    ["join","joinProfile","profileJoin","methods"],
    ["server","serverProfile","profileServer","serverMethods"],
    ["interactions","interactionsProfile","profileInteractions","interactionMethods"],
    ["serverPlay","serverPlayProfile","profileServerPlay","serverPlayMethods"]
];

// Navigation aid only. Entry on a sampled call stack does not verify a
// feature. V8 labels lack descriptors, so keep Mixin name matches separate
// from the defining class and never guess between multiple merged handlers.
export function groupSamples(counts,sources,loader) {
    const mods=new Map(), byClass=new Map(), handlers=new Map(), groups=new Map();
    const unique=(map,key,value)=>map.set(key,map.has(key) ? null : value);
    for (const mod of loader || []) unique(mods,mod.id,mod);
    for (const source of sources) {
        const mod=mods.get(source.id);
        if (!mod?.archiveChecked || source.file!==mod.file) continue;
        for (const name of source.classes) unique(byClass,name,mod);
    }
    for (const mod of mods.values()) {
        if (!mod?.archiveChecked) continue;
        for (const {target,method} of mod.merged || []) {
            const end=method.indexOf("(");
            if (end>0) unique(handlers,target+"."+method.slice(0,end),mod);
        }
    }
    for (const [method,samples] of counts) {
        const merged=handlers.has(method);
        const mod=merged ? handlers.get(method) : byClass.get(method.slice(0,method.lastIndexOf(".")));
        if (!mod) continue;
        if (!groups.has(mod.id)) groups.set(mod.id,{id:mod.id,file:mod.file,parent:mod.parent,methods:[]});
        groups.get(mod.id).methods.push({method,samples,...(merged ? {mergedName:true} : {})});
    }
    for (const g of groups.values()) g.methods.sort((a,b)=>b.samples-a.samples);
    return [...groups.values()].sort((a,b)=>b.methods[0].samples-a.methods[0].samples);
}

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
        }
        // Continuous recordings must account for the exact translated IDs
        // too. A stale label file can have the right number of keys.
        const ids=new Set();
        for (const {callFrame} of trace.nodes) {
            const id=callFrame.functionName;
            if (/^jvm__\d+$/.test(id)) ids.add(id);
        }
        if (ids.size!==part.translatedMethods) invalid();
        for(const [id,name] of Object.entries(names)) {
            if (!ids.has(id) || name!==null && (typeof name!=="string" || !name.trim())) invalid();
            if (labels.has(id) && labels.get(id)!==name) invalid();
            labels.set(id,name);
        }
        samples+=trace.samples.length;
        if (split || cost && trace.timeDeltas) costs.push(profileCost(trace,names,12,counts));
        else for (const [method,hits] of sampledMethods(trace,names))
            counts.set(method,(counts.get(method)||0)+hits);
    }
    if (samples!==info.samples || labels.size!==info.translatedMethods || !samples) invalid();
    const timing=split ? {betweenUs,parts:costs} : costs[0];
    return {counts,timing};
}
