// A long integrated-server profile can exceed the transport's response
// limit. Save each original CPUProfile, including its own node and sample
// IDs. Never stop/restart a profile in response to a failed export.
export const partKey=index=>index ? "-part-"+(index+1) : "";

export async function recordCPU({request,intervalUs,partMs=0,save,schedule=setTimeout,cancel=clearTimeout}) {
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
        const lookup=await request("Runtime.evaluate",{returnByValue:true,
            expression:`Object.fromEntries(${JSON.stringify([...allTags])}.map(tag=>
                [tag,globalThis.EaglerJvmTranslator?.compiledMethodName?.(tag)]))`});
        if (lookup.exceptionDetails) throw Error("Profile label lookup failed "+lookup.exceptionDetails.text);
        const names=lookup.result.value;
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
        if (partMs) {
            summary.partMs=partMs;
            summary.parts=parts.map(({info})=>info);
        }
        return summary;
    };
}
