// Runs in the page. Read the displayed game only, at native resolution,
// without changing WebGL attributes. A discarded drawing buffer can be
// blank between frames. Fall back to the compositor in that case.
export async function canvasFrame() {
    const game=document.getElementById("game_frame");
    if (!game || document.visibilityState!=="visible" || game.width!==innerWidth ||
            game.height!==innerHeight) return null;
    const w=game.width,h=game.height;
    const copy=document.createElement("canvas");
    copy.width=w;
    copy.height=h;
    const ctx=copy.getContext("2d",{willReadFrequently:true});
    if (!ctx) return null;
    const next=()=>new Promise(resolve=>requestAnimationFrame(resolve));
    await next();
    for (let i=0;i<3;i++) {
        await next();
        if (game.width!==w || game.height!==h || document.elementFromPoint(w/2,h/2)!==game)
            return null;
        ctx.drawImage(game,0,0);
        const pixels=ctx.getImageData(0,Math.floor(h/2),w,1).data;
        for (let j=4;j<pixels.length;j+=4) {
            if (pixels[j]===pixels[0] && pixels[j+1]===pixels[1] && pixels[j+2]===pixels[2]) continue;
            const prefix="data:image/jpeg;base64,";
            const image=copy.toDataURL("image/jpeg",0.9);
            return image.startsWith(prefix) ? image.slice(prefix.length) : null;
        }
    }
    return null;
}

// A stalled canvas promise can only be replaced by two compositor frames
// produced after its deadline. Never use a cached image or a direct capture.
export async function displayedFrame(read,stream,screenshot,onStall) {
    if (read) {
        try {
            const data=await read();
            if (data) return {data,canvas:true};
        } catch (error) {
            if (error?.message!=="Timeout in Runtime.evaluate" || !stream) throw error;
            onStall();
            return stream.capture({since:Date.now()/1000});
        }
    }
    return stream ? stream.capture() : screenshot();
}

// In headless Chromium the screenshot command can stall even while frames
// continue to arrive. Ask the compositor for a fresh frame without changing
// WebGL options, touching the game canvas or keeping a video stream running.
export function frameCapture(send,timeout=45000,retries=1,screenshot,waitForRepaint) {
    let accept = null;
    let busy = false;
    const frame = params => {
        const handle = accept;
        if (!handle) return;
        send("Page.screencastFrameAck",{sessionId:params.sessionId}).catch(handle.reject);
        handle.frame(params);
    };
    async function capture({since}={}) {
        if (busy) throw Error("Frame request already running");
        busy = true;
        try {
            return await captureCurrent(since);
        } finally {
            busy = false;
        }
    }
    async function captureCurrent(since) {
        for (let i=0;;++i) {
            try {
                return await attempt(since);
            } catch (err) {
                // A newly joined world's first stream can stall while the
                // next stream delivers immediately. Never reuse a stale frame.
                if (err !== stalled) throw err;
                if (i >= retries) {
                    // A static screen may not issue a second compositor
                    // update. Request a fresh image after stopping the stream.
                    if (since!==undefined || !screenshot) throw err;
                    try {
                        return await screenshot();
                    } catch (direct) {
                        if (!waitForRepaint || direct.message!=="Timeout in Page.captureScreenshot") throw direct;
                        // After a long generation stall a fresh stream can
                        // resume before the original screenshot returns.
                        // Prove the page is painting and get two new frames.
                        await waitForRepaint();
                        return attempt();
                    }
                }
            }
        }
    }
    const stalled = Error("Timed out waiting for a new frame");
    async function attempt(since) {
        let timer, previous;
        const ready = new Promise((resolve,reject)=>{
            accept = {reject,frame({data,metadata}) {
                if (!data || !Number.isFinite(metadata?.timestamp)) return;
                if (since!==undefined && metadata.timestamp<=since) return;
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
