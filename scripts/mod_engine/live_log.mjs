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
