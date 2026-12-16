// Called via CDP in a live server worker only after a test has failed.
// Keep names and instruction positions, never task bodies, arguments,
// exception text, locals, world data or the contents of wait queues.
export function workerThreads() {
    const site=globalThis.__minecraftEngineSite;
    const rt=site?.engine?.runtime;
    if (site?.side!=="server" || !Array.isArray(rt?._bgThreads)) return null;
    const name=value=>typeof value==="string" ? value.slice(0,160) : null;
    const threads=rt._bgThreads;
    return {
        count:threads.length,
        dispatch:typeof rt.__stepEngineThreads==="function",
        scheduled:rt.__bridgeCtx?._scheduledTasks?.length ?? 0,
        errors:rt._bgLoggedErrors?.size ?? 0,
        threads:threads.slice(0,12).map(f=>({
            id:Number.isSafeInteger(f.id) ? f.id : null,
            state:name(f.state),
            depth:f.frames.length,
            stack:f.frames.slice(-5).map(frame=>({
                owner:name(frame.cls?.name),
                method:name(frame.method?.name),
                index:Number.isInteger(frame.idx)?frame.idx:null
            }))
        }))
    };
}

export async function sampleWorkerThreads(raw,session) {
    const r=await raw("Runtime.evaluate",{returnByValue:true,
        expression:"("+workerThreads+")()"},session,3000);
    if (r.exceptionDetails || !r.result?.value) throw Error("Server thread state unavailable");
    return r.result.value;
}
