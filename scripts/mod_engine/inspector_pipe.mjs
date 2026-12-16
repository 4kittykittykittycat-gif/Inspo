// Chromium's debugging pipe reads NUL-delimited UTF-8 requests on fd 3
// and writes replies on fd 4. A single profile can exceed the WebSocket
// payload limit. Keep whole frames and reject invalid or truncated data.
import {constants} from "node:buffer";
import {setTimeout as delay} from "node:timers/promises";

export const pipeStdio=["ignore","ignore","ignore","pipe","pipe"];

export class InspectorPipe extends EventTarget {
    #writer;
    #reader;
    #closed=false;
    constructor(child,limit=constants.MAX_STRING_LENGTH) {
        super();
        const [, , ,writer,reader]=child.stdio;
        if (!writer || !reader || !Number.isSafeInteger(limit) || limit<1 || limit>constants.MAX_STRING_LENGTH)
            throw Error("Invalid Chromium pipes or frame limit");
        this.#writer=writer;
        this.#reader=reader;
        const decoder=new TextDecoder("utf-8",{fatal:true});
        let parts=[],size=0;
        const close=error=>{
            if (this.#closed) return;
            this.#closed=true;
            this.reason=error?.message || (size?"Truncated inspector frame":"Inspector pipe closed");
            parts=[];
            writer.destroy();
            reader.destroy();
            this.dispatchEvent(Object.assign(new Event("close"),{reason:this.reason}));
        };
        for (const stream of [reader,writer]) stream.on("error",close);
        child.once("error",close);
        reader.once("end",()=>close());
        reader.once("close",()=>close());
        reader.on("data",chunk=>{
            for (let i=0;i<chunk.length && !this.#closed;) {
                const end=chunk.indexOf(0,i);
                const bytes=chunk.subarray(i,end<0?chunk.length:end);
                size+=bytes.length;
                if (size>limit) return close(Error("Oversized inspector frame"));
                if (bytes.length) parts.push(bytes);
                if (end<0) break;
                if (!size) return close(Error("Empty inspector frame"));
                let data;
                try { data=decoder.decode(parts.length===1 ? parts[0] : Buffer.concat(parts,size)); }
                catch (error) { return close(error); }
                parts=[];
                size=0;
                i=end+1;
                this.dispatchEvent(new MessageEvent("message",{data}));
            }
        });
    }
    get readyState() { return this.#closed?3:1; }
    send(text) {
        if (this.#closed) throw Error(this.reason);
        if (typeof text!=="string" || !text.length || text.includes("\0")) throw Error("Invalid inspector request");
        this.#writer.write(text+"\0","utf8");
    }
    close() {
        this.#writer.end();
        this.#reader.destroy();
    }
}

// A pipe is ready before Chrome finishes creating its initial tab.
export async function attachPage(request) {
    for (let i=0;i<100;i++) {
        const target=(await request("Target.getTargets")).targetInfos.find(t=>t.type==="page");
        if (target) return request("Target.attachToTarget",{targetId:target.targetId,flatten:true});
        await delay(100);
    }
    throw Error("No initial Chromium page");
}
