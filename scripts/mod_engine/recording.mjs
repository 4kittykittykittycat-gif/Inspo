// A long integrated-server profile can exceed the transport's response
// limit. Save each original CPUProfile, including its own node and sample
// IDs. Never stop/restart a profile in response to a failed export.
export const partKey=index=>index ? "-part-"+(index+1) : "";

// Serialized into the profiled VM. Only visit existing definitions. Calling
// definedClasses.get would resolve lazy entries and change the test itself.
export function profileSources(labels,runtime) {
    if (!runtime?._modLoader) return [];
    const wanted=new Set();
    for (const label of Object.values(labels)) {
        const dot=typeof label==="string" ? label.lastIndexOf(".") : -1;
        if (dot>0) wanted.add(label.slice(0,dot));
    }
    const mods=new Map(runtime._modLoader.mods.map(m=>[m.id,m]));
    const result=new Map();
    for (const [name,cls] of runtime.definedClasses) {
        if (!wanted.has(name) || !cls?.parsed) continue;
        const mod=mods.get(cls._ownerModId);
        if (!mod?.file || mod.file!==cls._sourceJar || !mod.dir?.entries.has(name+".class")) continue;
        if (!result.has(mod.id)) result.set(mod.id,{id:mod.id,file:mod.file,classes:[]});
        result.get(mod.id).classes.push(name);
    }
    return [...result.values()];
}

export async function recordCPU({request,intervalUs,partMs=0,save,withSources=false,schedule=setTimeout,cancel=clearTimeout}) {
    const parts=[], allTags=new Set();
    let pending, timer, failure, closing=false;
    await request("Profiler.enable");
    await request("Profiler.setSamplingInterval",{interval:intervalUs});
    await request("Profiler.start");
    function store(profile) {
        const ids=new Set();
        for(const {callFrame:{functionName:name}} of profile.nodes) {
            if (/^jvm__\d+$/.test(name)) {
                ids.add(name);
                allTags.add(name);
            }
        }
        const suffix=partKey(parts.length);
        save(suffix+".cpuprofile",profile);
        const {startTime,endTime}=profile;
        parts.push({suffix,ids,info:{startTime,endTime,samples:profile.samples.length,translatedMethods:ids.size}});
    }
    function arm() {
        if (!partMs || closing || failure) return;
        timer=schedule(()=>{
            // Preserve message order on this session. Restart as soon as
            // Chrome has stopped the previous recording, before disk IO.
            pending=Promise.all([request("Profiler.stop",{},240000),request("Profiler.start",{},240000)])
                .then(([{profile}])=>store(profile)).catch(error=>{failure=error;}).finally(arm);
        },partMs);
    }
    arm();
    return async function finish() {
        if (closing) throw Error("Recording already stopped");
        closing=true;
        if (timer!==undefined) cancel(timer);
        await pending;
        try {
            if (failure) throw failure;
            store((await request("Profiler.stop",{},240000)).profile);
        } finally {
            await request("Profiler.disable");
        }
        // IDs belong to exactly one VM. Resolve them in the same session.
        const labels=`Object.fromEntries(${JSON.stringify([...allTags])}.map(tag=>
            [tag,globalThis.EaglerJvmTranslator?.compiledMethodName?.(tag)]))`;
        const expression=withSources ?
            `(names=>({names,sources:(${profileSources})(names,globalThis.__minecraftEngineSite?.engine?.runtime)}))(${labels})` :
            labels;
        const lookup=await request("Runtime.evaluate",{returnByValue:true,expression});
        if (lookup.exceptionDetails) throw Error("Profile label lookup failed "+lookup.exceptionDetails.text);
        const names=withSources ? lookup.result.value.names : lookup.result.value;
        // A null label is an unmapped method. An absent label means
        // the lookup itself was incomplete and the run cannot be audited.
        for (const id of allTags) if (!Object.hasOwn(names,id) || names[id]===undefined)
            throw Error("Incomplete profile label lookup for "+id);
        let samples=0;
        for(const {suffix,ids,info} of parts) {
            save(suffix+"-methods.json",Object.fromEntries([...ids].map(id=>[id,names[id]])));
            samples+=info.samples;
        }
        const summary={intervalUs,samples,translatedMethods:allTags.size};
        if (withSources) summary.sources=lookup.result.value.sources;
        if (partMs) {
            summary.partMs=partMs;
            summary.parts=parts.map(({info})=>info);
        }
        return summary;
    };
}
