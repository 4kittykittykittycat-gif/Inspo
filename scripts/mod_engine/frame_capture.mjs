// In headless Chromium the screenshot command can stall even while frames
// continue to arrive. Ask the compositor for a fresh frame without changing
// WebGL options, touching the game canvas or keeping a video stream running.
export function frameCapture(send,timeout=45000,retries=1,screenshot) {
    let accept = null;
    const frame = params => {
        const handle = accept;
        if (!handle) return;
        send("Page.screencastFrameAck",{sessionId:params.sessionId}).catch(handle.reject);
        handle.frame(params);
    };
    async function capture() {
        for (let i=0;;++i) {
            try {
                return await attempt();
            } catch (err) {
                // A newly joined world's first stream can stall while the
                // next stream delivers immediately. Never reuse a stale frame.
                if (err !== stalled) throw err;
                if (i >= retries) {
                    // A static screen may not issue a second compositor
                    // update. Request a fresh image after stopping the stream.
                    if (screenshot) return screenshot();
                    throw err;
                }
            }
        }
    }
    const stalled = Error("Timed out waiting for a new frame");
    async function attempt() {
        if (accept) throw Error("Frame request already running");
        let timer, previous;
        const ready = new Promise((resolve,reject)=>{
            accept = {reject,frame({data,metadata}) {
                if (!data || !Number.isFinite(metadata?.timestamp)) return;
                if (previous === undefined) previous = metadata.timestamp;
                // The first frame can have been queued before a click.
                else if (metadata.timestamp > previous) resolve({data});
            }};
            timer = setTimeout(()=>reject(stalled),timeout);
        });
        try {
            const [,result] = await Promise.all([
                send("Page.startScreencast",{format:"jpeg",quality:85,everyNthFrame:1}),ready]);
            return result;
        } finally {
            clearTimeout(timer);
            accept = null;
            await send("Page.stopScreencast");
        }
    }
    return {frame,capture};
}
