import test from "node:test";
import assert from "node:assert/strict";
import {EventEmitter,once} from "node:events";
import {PassThrough} from "node:stream";
import {InspectorPipe,attachPage} from "./inspector_pipe.mjs";

function session(limit) {
    const child=new EventEmitter(),writer=new PassThrough(),reader=new PassThrough();
    child.stdio=[null,null,null,writer,reader];
    const pipe=new InspectorPipe(child,limit),messages=[],reasons=[];
    pipe.addEventListener("message",e=>messages.push(e.data));
    pipe.addEventListener("close",e=>reasons.push(e.reason));
    return {child,pipe,writer,reader,messages,reasons};
}

test("preserve UTF-8, literal escapes and ordering across arbitrary pipe reads",async()=>{
    const {reader,writer,pipe,messages}=session();
    const first=JSON.stringify({text:"🎮か\u0000"}),second=JSON.stringify({id:2});
    pipe.send(first);
    pipe.send(second);
    assert.equal(writer.read().toString(),first+"\0"+second+"\0");
    assert.throws(()=>pipe.send("a\0b"),/Invalid/);
    const input=Buffer.from(first+"\0"+second+"\0");
    for (const byte of input) reader.write(Buffer.of(byte));
    reader.write(input);
    assert.deepEqual(messages,[first,second,first,second]);
    const closed=once(pipe,"close");
    reader.end();
    await closed;
    assert.throws(()=>pipe.send("{}"),/closed/);
});

test("reject broken or oversized frames without publishing a partial message",async()=>{
    for (const [bytes,reason] of [
        ["abc",/Truncated/], ["\0",/Empty/], ["abcde\0",/Oversized/],
        [Buffer.of(0x80,0),/encoded data/i]
    ]) {
        const {pipe,reader,messages,reasons}=session(4);
        const closed=once(pipe,"close");
        reader.write("1234\0");
        for (const byte of Buffer.from(bytes)) reader.write(Buffer.of(byte));
        reader.end();
        await closed;
        assert.deepEqual(messages,["1234"]);
        assert.equal(reasons.length,1);
        assert.match(reasons[0],reason);
    }
});

test("writer and child failures close the connection once",()=>{
    for (const origin of ["child","reader","writer"]) {
        const obj=session();
        obj[origin].emit("error",Error("process stopped"));
        obj.reader.emit("error",Error("late error"));
        assert.deepEqual(obj.reasons,["process stopped"]);
        assert.throws(()=>obj.pipe.send("{}"),/process stopped/);
    }
});

test("attach to the first page even when the browser announces workers earlier",async()=>{
    let polls=0;
    const info=await attachPage(async(method,params)=>{
        if (method==="Target.getTargets") return {targetInfos:++polls===1 ? [{type:"worker"}] :
            [{type:"worker"},{type:"page",targetId:"a"},{type:"page",targetId:"b"}]};
        assert.equal(method,"Target.attachToTarget");
        assert.deepEqual(params,{targetId:"a",flatten:true});
        return {sessionId:"page"};
    });
    assert.equal(polls,2);
    assert.equal(info.sessionId,"page");
});
