import test from "node:test";
import assert from "node:assert/strict";
import {frameCapture} from "./frame_capture.mjs";

test("capture acknowledges the stream, skips stale frames and stops immediately",async()=>{
    const events = [];
    const capture = frameCapture(async (name,options)=>events.push([name,options?.sessionId]));
    for (let i=1; i<=2; ++i) {
        events.length=0;
        const promise = capture.capture();
        await assert.rejects(capture.capture(),/already/);
        const frame = (data,timestamp)=>capture.frame({data,metadata:{timestamp},sessionId:i});
        frame("stale",123);
        frame("same",123);
        frame("late",122);
        frame("new",124);
        assert.deepEqual(await promise,{data:"new"});
        frame("ignored",125);
        assert.deepEqual(events,[["Page.startScreencast",undefined],
            ...Array(4).fill(["Page.screencastFrameAck",i]),["Page.stopScreencast",undefined]]);
    }
});

test("a failed or stalled capture cannot leave a stream running",async()=>{
    const events = [];
    const record = async name=>events.push(name);
    await assert.rejects(frameCapture(record,5,0).capture(),/Timed out/);
    assert.deepEqual(events,["Page.startScreencast","Page.stopScreencast"]);
    const failed = frameCapture(async name=>{
        if (name === "Page.startScreencast") throw Error("start failed");
        events.push(name);
    });
    await assert.rejects(failed.capture(),/start failed/);
    assert.equal(events.length,3);
    assert.equal(events[2],"Page.stopScreencast");
});

test("a retry starts a fresh stream and still requires a newer frame",async()=>{
    let starts=0, stops=0;
    const capture = frameCapture(async name=>{
        if (name === "Page.startScreencast") {
            starts++;
            capture.frame({data:"first",metadata:{timestamp:starts},sessionId:starts});
            if (starts === 2) capture.frame({data:"current",metadata:{timestamp:3},sessionId:2});
        }
        if (name === "Page.stopScreencast") stops++;
    },5);
    assert.deepEqual(await capture.capture(),{data:"current"});
    assert.equal(starts,2);
    assert.equal(stops,2);
});

test("a static screen uses a fresh direct capture only after closing both streams",async()=>{
    const events = [];
    const capture = frameCapture(async name=>events.push(name),5,1,async()=>{
        events.push("direct");
        return {data:"new image"};
    });
    assert.deepEqual(await capture.capture(),{data:"new image"});
    assert.deepEqual(events,["Page.startScreencast","Page.stopScreencast",
        "Page.startScreencast","Page.stopScreencast","direct"]);
    await assert.rejects(frameCapture(async()=>{},5,0,async()=>{throw Error("direct failed");}).capture(),
        /direct failed/);
});

test("a timed out direct screenshot needs a repaint and two distinct fresh frames",async()=>{
    const events=[];
    let starts=0;
    const direct=async()=>{ events.push("direct"); throw Error("Timeout in Page.captureScreenshot"); };
    const repaint=async()=>{
        events.push("paint");
        await assert.rejects(capture.capture(),/already/);
        capture.frame({data:"old",metadata:{timestamp:4},sessionId:1});
    };
    const capture=frameCapture(async name=>{
        if (name!=="Page.startScreencast") return;
        events.push("stream");
        if (++starts===2) {
            capture.frame({data:"first",metadata:{timestamp:5},sessionId:2});
            capture.frame({data:"second",metadata:{timestamp:6},sessionId:2});
        }
    },5,0,direct,repaint);
    assert.deepEqual(await capture.capture(),{data:"second"});
    assert.deepEqual(events,["stream","direct","paint","stream"]);
    await assert.rejects(capture.capture(),/Timed out waiting for a new frame/);
});

test("a closed browser or broken repaint cannot be recovered as a screenshot",async()=>{
    const closed=async()=>{ throw Error("Chrome connection closed"); };
    const direct=async()=>{ throw Error("Timeout in Page.captureScreenshot"); };
    await assert.rejects(frameCapture(async()=>{},5,0,closed,()=>assert.fail()).capture(),/closed/);
    await assert.rejects(frameCapture(async()=>{},5,0,direct,closed).capture(),/closed/);
});
