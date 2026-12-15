import {test} from "node:test";
import {strict as assert} from "node:assert";
import {liveLog,liveBrief} from "./live_log.mjs";
import {executeCondition,queryGroup,trackReplies,ServerReplyError} from "./feature_checks.mjs";

const pass="[CHAT] Test passed. Count: 1",fail="[CHAT] Test failed";

test("indexed waits consume buffered and live lines in order, including simultaneous subscribers",async()=>{
    const {append,waitLog,log}=liveLog();
    append(pass);
    const first=waitLog(/Test/,2000,"buffered");
    const next=waitLog(/Test/,2000,"fresh",log.length);
    const last=waitLog(/failed/,2000,"last",log.length);
    append("unrelated worker log");
    append(pass);
    append(fail);
    assert.deepEqual(await Promise.all([first,next,last]),[0,2,3]);
});

test("a crash, disconnect or closed connection terminates waiting",async()=>{
    for (const message of ["[gone] Target.targetCrashed","Client disconnected with reason: error","WORKER DIED"]) {
        const {append,waitLog}=liveLog();
        const pending=waitLog(/Test/,2000,"pending");
        append(message);
        append(pass);
        for(const request of [pending,waitLog(/Test/,2000,"buffered")])
            await assert.rejects(request,error=>error.message===message);
    }
    const {close,waitLog}=liveLog();
    const pending=waitLog(/Test/,2000,"pending");
    close();
    await assert.rejects(pending,/Chrome connection closed/);
    await assert.rejects(waitLog(/Test/,2000,"later"),/Chrome connection closed/);
});

test("unrelated lines do not renew deadlines or leak handlers",async()=>{
    const {append,waitLog}=liveLog();
    const request=waitLog(/Test/,10,"a condition");
    for(let i=0;i<100;i++) append("unrelated");
    await assert.rejects(request,/timeout waiting for a condition/);
    append(pass);
    assert.equal(await waitLog(/Test/,2000,"next",100),100);
    await assert.rejects(waitLog(/Test/,2000,"invalid",102),/Invalid log mark/);
});

test("each condition reply belongs to exactly one read, even across CDP deliveries",async()=>{
    const {append,waitLog,log}=liveLog();
    const {waitReply,verify}=trackReplies(log,waitLog);
    const config={log,waitLog:waitReply,chat:()=>append(pass),send:()=>{
        append(pass);
        setImmediate(()=>{append("unrelated");append(fail);});
    }};
    assert.equal(await executeCondition(config,"loaded 1 1 1",1000),pass);
    const group=["block 1 1 1 minecraft:dirt","block 1 1 2 minecraft:stone"];
    assert.deepEqual(await queryGroup(config,group,1000),[pass,fail]);
    assert.equal(verify(),3);
    await assert.rejects(waitReply(/Test/,1000,"repeated",0),ServerReplyError);
    append(pass);
    assert.throws(verify,/Unclaimed/);
    assert.equal(await executeCondition(config,"loaded 2 2 2",1000),pass);
    assert.throws(verify,/Unclaimed/);
});

test("bound the live console report without discarding failures or changing evidence",()=>{
    const r={name:"test",slugs:["a","b"],finished:true,ok:false,errors:0,worldErrors:0,
        serializationFailures:["save unavailable"],inactive:["library.jar"],
        interactions:{recipes:[{output:"a:b",raw:"x".repeat(10000)}],portal:{uses:[{},{},{}]},
            failures:[{error:"first "+"x".repeat(250)},{error:"second"}]}};
    const original=structuredClone(r),brief=liveBrief(r);
    assert.deepEqual(brief.counts,{recipes:1,portalUses:3});
    assert.deepEqual(brief.issues,{inactive:1,serializationFailures:1});
    assert.equal(brief.failures,2);
    assert.ok(brief.first.startsWith("first ") && brief.first.length===200);
    assert.deepEqual(r,original);
    delete r.interactions;
    assert.equal(liveBrief(r).first,"library.jar");
    delete r.inactive;
    assert.equal(liveBrief(r).first,"save unavailable");
    assert.equal(liveBrief({name:"early"}).finished,false);
});
