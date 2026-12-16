import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {canvasFrame,displayedFrame,frameCapture} from "./frame_capture.mjs";

test("canvas readback needs a fresh, nonblank full viewport with no overlay at the center",async()=>{
    let frame=0,paint=3;
    const game={width:1024,height:768};
    const context={
        drawImage(source,x,y) {
            assert.equal(source,game);
            assert.equal(x+y,0);
            assert.ok(frame>=2);
        },
        getImageData:()=>({data:[0,0,0,255,0,frame>=paint?100:0,0,255]})
    };
    const copy={getContext:k=>k==="2d"?context:null,
        toDataURL:()=>"data:image/jpeg;base64,frame"+frame};
    const document={
        getElementById:id=>id==="game_frame"?game:null,
        createElement:t=>t==="canvas"?copy:null,
        visibilityState:"visible",
        elementFromPoint:()=>game
    };
    const capture=()=>runInNewContext("("+canvasFrame+")()",{
        document,innerWidth:1024,innerHeight:768,requestAnimationFrame:fn=>fn(++frame)
    });
    assert.equal(await capture(),"frame3");
    assert.equal(await capture(),"frame5");
    paint=Infinity;
    assert.equal(await capture(),null);
    assert.equal(frame,9);
    paint=0;
    game.width=640;
    assert.equal(await capture(),null);
    game.width=1024;
    document.elementFromPoint=()=>null;
    assert.equal(await capture(),null);
    assert.equal(frame,11);
});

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

test("a canvas timeout needs two newer compositor frames after the timeout",async()=>{
    let stalls=0,stopped=0;
    const expired=Date.now()/1000-1;
    const stream=frameCapture(async name=>{
        if (name==="Page.stopScreencast") ++stopped;
        if (name!=="Page.startScreencast") return;
        const frame=(data,timestamp)=>stream.frame({data,metadata:{timestamp},sessionId:1});
        frame("previous",expired-1);
        frame("queued",expired);
        frame("fresh",expired+2);
        frame("duplicate",expired+2);
        frame("confirmed",expired+3);
    });
    const read=async()=>{throw Error("Timeout in Runtime.evaluate");};
    assert.deepEqual(await displayedFrame(read,stream,assert.fail,()=>++stalls),{data:"confirmed"});
    assert.equal(stalls,1);
    assert.equal(stopped,1);
});

test("a stalled canvas cannot use an old frame, a single update or a direct screenshot",async()=>{
    let stops=0;
    const stream=frameCapture(async name=>{
        if (name==="Page.stopScreencast") ++stops;
        if (name!=="Page.startScreencast") return;
        for (const timestamp of [1,2,Date.now()/1000+1]) stream.frame({metadata:{timestamp},data:"stale"});
    },10,1,assert.fail);
    const stalled=async()=>{throw Error("Timeout in Runtime.evaluate");};
    await assert.rejects(displayedFrame(stalled,stream,assert.fail,()=>{}),/Timed out waiting/);
    assert.equal(stops,2);
    await assert.rejects(displayedFrame(stalled,null,assert.fail,assert.fail),/Runtime.evaluate/);
    await assert.rejects(displayedFrame(async()=>{throw Error("Chrome connection closed");},
        stream,assert.fail,assert.fail),/connection closed/);
});

test("normal canvas and screenshot selection retain their evidence source",async()=>{
    const shot=async()=>({data:"direct"});
    assert.deepEqual(await displayedFrame(async()=>"canvas",null,assert.fail,assert.fail),{data:"canvas",canvas:true});
    assert.deepEqual(await displayedFrame(async()=>null,null,shot,assert.fail),{data:"direct"});
    assert.deepEqual(await displayedFrame(false,{capture:async()=>({data:"stream"})},assert.fail,assert.fail),{data:"stream"});
});
