import test from "node:test";
import assert from "node:assert/strict";
import {orbPhases,orbQueries,orbReplies} from "./orbs.mjs";
import {checkFeatures,FeatureFailure,executeCondition,ServerReplyError,queryGroup,querySeries} from "./feature_checks.mjs";

test("a batch can read bounded selectors but cannot append another command",async()=>{
    for (const phase of orbPhases) {
        const selectors=orbQueries([-8.5,220,16.5],phase);
        const log=["[CHAT] Test passed. Count: 1"];
        const lines=await queryGroup({
            log,send:async commands=>{
                assert.deepEqual(commands,selectors.map(s=>"/execute if "+s));
                log.push(...commands.map((_,i)=>!i && selectors.length===2 ?
                    "[CHAT] Test failed" : "[CHAT] Test passed. Count: 1"));
            },
            waitLog:async (pattern,timeout,condition,mark)=>mark
        },selectors,5000);
        assert.ok(orbReplies(lines,phase));
    }
    for (const c of ["entity @e","entity @e[]","entity @s[x=1] run say unexpected",
        "entity @e[x=1]\n/say unexpected","entity @s[x=1] if entity @s[y=1]","entity @s["+"x".repeat(244)+"]"])
        await assert.rejects(queryGroup({},[c],100),/Invalid/);
});

test("pipelined server checks require a fresh reply for each command",async()=>{
    const pass="[CHAT] Test passed. Count: 1",fail="[CHAT] Test failed";
    const conditions=["block 0 1 2 minecraft:air","items entity @s hotbar.1 test:brick"];
    const log=[pass,pass];
    const request=async replies=>queryGroup({log,
        send:async commands=>{
            assert.deepEqual(commands,conditions.map(s=>"/execute if "+s));
            log.push("unrelated",...replies);
        },
        waitLog:async(re,ms,condition,mark)=>{
            assert.ok(ms>0 && ms<=5000);
            const i=log.findIndex((v,i)=>i>=mark && re.test(v));
            if (i<0) throw Error("missing "+condition);
            return i;
        }
    },conditions,5000);
    assert.deepEqual(await request([pass,"unrelated",fail]),[pass,fail]);
    assert.deepEqual(await request([pass,pass]),[pass,pass]);
    await assert.rejects(request([pass]),ServerReplyError);
    await assert.rejects(request([pass,"[CHAT] That position is not loaded"]),ServerReplyError);
    await assert.rejects(request([pass,pass,pass]),/Extra/);
    for(const invalid of [[],["/give @s test:id"],Array(10).fill(conditions[0])])
        await assert.rejects(queryGroup({},invalid,50),/Invalid/);
});

test("a series validates all reads up front and stops on a failed burst",async()=>{
    const checks=Array(12).fill("block 1 0 1 minecraft:chest");
    let sends=0;
    const log=[];
    const driver={log,send:async commands=>{
        sends++;
        assert.equal(commands.length,9);
        log.push(...commands.map(()=>"[CHAT] Test passed"),"[CHAT] Test failed");
    },waitLog:async (re,ms,condition,index)=>index};
    for (const invalid of [[],[...checks,"/give @s sample:id"],Array(19).fill(checks[0])])
        await assert.rejects(querySeries(driver,invalid,5000),/Invalid/);
    assert.equal(sends,0);
    await assert.rejects(querySeries(driver,checks,0),/deadline/);
    assert.equal(sends,0);
    await assert.rejects(querySeries(driver,checks,5000),/Extra server/);
    assert.equal(sends,1);
});

test("a syntax error cannot borrow a later condition result or spend the world timeout",async()=>{
    for (const line of ["[CHAT] Unknown item component 'example:key'","[CHAT] ...missing]<--[HERE]"]) {
        const log=[];
        const driver={
            log,chat:async()=>log.push(line,"[CHAT] Test passed"),
            send:async()=>log.push("[CHAT] Test passed",line,"[CHAT] Test passed"),
            waitLog:async(pattern,timeout,condition,mark)=>{
                const i=log.findIndex((s,j)=>j>=mark && pattern.test(s));
                if (i<0) throw Error("timeout");
                return i;
            }
        };
        await assert.rejects(executeCondition(driver,"items entity @s weapon.mainhand test:x",900000),
            e=>e instanceof ServerReplyError && e.message.includes(line));
        await assert.rejects(queryGroup(driver,["block 0 0 1 test:a","block 1 0 2 test:b"],900000),
            e=>e instanceof ServerReplyError && e.message.includes(line));
    }
});

test("an unanswered command stops subsequent assertions that share its reply format",async()=>{
    const log=["[CHAT] Test passed"],commands=[];
    const driver={log,chat:async c=>commands.push(c),waitLog:async (re,ms,condition,mark)=>{
        assert.equal(mark,1);
        assert.equal(ms,75000);
        assert.equal(condition,"loaded 0 0 0");
        assert.equal(re.test("[CHAT] Test failed"),true);
        throw Error("command timed out");
    }};
    const query=()=>executeCondition(driver,"loaded 0 0 0",75000);
    await assert.rejects(checkFeatures(driver,{}, {menus:query,next:query}),
        e=>e instanceof ServerReplyError && e.cause.message==="command timed out");
    assert.deepEqual(commands,["/execute if loaded 0 0 0"]);
    driver.waitLog=async()=>log.push("[CHAT] Test failed")-1;
    assert.equal(await query(),"[CHAT] Test failed");
    driver.waitLog=async re=>{
        const line="[CHAT] That position is out of this world!";
        assert.ok(re.test(line));
        return log.push(line)-1;
    };
    await assert.rejects(query(),e=>e instanceof ServerReplyError && /out of this world/.test(e.message));
});

test("completed assertions still fail the pack after independent observations",async()=>{
    const calls=[], steps={};
    const driver={inWorld:"playing",ev:async s=>s==="playing"};
    await assert.rejects(checkFeatures(driver,steps,{
        menus:()=>{throw new FeatureFailure("no result");},
        recipes:0,
        visits:async()=>{calls.push("visit"); throw new FeatureFailure("no village");},
        placement:async()=>calls.push("place")
    }),/menus no result, visits no village/);
    assert.deepEqual(calls,["visit","place"]);
    assert.deepEqual(steps.failures.map(f=>f.name),["menus","visits"]);
});

test("incomplete actions and disconnections abort remaining controls",async()=>{
    for (const error of [Error("timeout"),new FeatureFailure("missing")]) {
        let called=false;
        await assert.rejects(checkFeatures({ev:async()=>false},{},{
            first:()=>{throw error;},
            next:()=>called=true
        }),new RegExp(error.message));
        assert.equal(called,false);
    }
});
