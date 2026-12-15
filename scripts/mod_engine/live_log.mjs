import {stoppedSession} from "./loader_evidence.mjs";

// Console messages can arrive while a CDP command is still pending. Replay
// from the caller's mark before subscribing, then examine each new line once.
export function liveLog() {
    const log=[], waiting=new Set();
    let closed;
    function append(line) {
        const index=log.push(line)-1;
        for(const notify of waiting) notify(index);
    }
    function close(error) {
        closed=error || Error("Chrome connection closed");
        for(const notify of waiting) notify(-1);
    }
    function waitLog(re,ms,what,from=0) {
        return new Promise((resolve,reject)=>{
            if(!Number.isSafeInteger(from) || from<0 || from>log.length) throw Error("Invalid log mark");
            let timer;
            function finish(index,error) {
                waiting.delete(notify);
                clearTimeout(timer);
                if(error) reject(error);
                else resolve(index);
                return true;
            }
            function notify(index) {
                if(index<0) return finish(index,closed);
                const line=log[index];
                if(stoppedSession(line)) return finish(index,Error(line.slice(0,400)));
                if(re.test(line)) return finish(index);
            }
            for(let i=from;i<log.length;i++) if(notify(i)) return;
            if(closed) return notify(-1);
            waiting.add(notify);
            timer=setTimeout(()=>finish(-1,Error("timeout waiting for "+what)),ms);
        });
    }
    return {log,append,waitLog,close};
}

// The raw log, full JSON and CPU captures remain the review inputs.
// Bound the console output even for large packs and long stack traces.
export function liveBrief(result) {
    const a=result.interactions,counts={},issues={};
    for (const name of ["recipes","menus","pairs","slabs","visits","stations","armor","crops","attachments",
        "uses","tools","signals","handling","generatedBlocks"]) {
        if (Array.isArray(a?.[name])) counts[name]=a[name].length;
    }
    for (const [name,items] of Object.entries({animals:a?.entities?.animals,portalUses:a?.portal?.uses,
        motionStops:a?.movement?.stops,veinTrials:a?.vein?.trials,keyTrials:a?.keyTrials?.trials,treeTrials:a?.harvest?.tree?.trials}))
        if (Array.isArray(items)) counts[name]=items.length;
    const failures=a?.failures,step=failures?.[0];
    let first=result.error || step?.error || result.errorSamples?.[0]?.[0];
    for (const name of ["inactive","loaderFailures","dropped","unhooked","unverified","left","sitesWrong",
        "serializationFailures","entityFailures","storageFailures","workerBootFailures","workerCrashes","meshFailures","packFailures","loopFailures",
        "unresolvedMixins","shaderFailures","hookFailures"]) {
        const events=result[name];
        if (!events?.length) continue;
        issues[name]=events.length;
        first||=typeof events[0]==="string" ? events[0] : name;
    }
    return {name:result.name,finished:result.finished===true,ok:result.ok===true,
        targets:result.slugs?.length,ms:result.ms,phases:result.phases,errors:result.errors,
        worldErrors:result.worldErrors,failures:failures?.length??0,issues,counts,
        ...(first ? {first:String(first).slice(0,200)} : {})};
}
