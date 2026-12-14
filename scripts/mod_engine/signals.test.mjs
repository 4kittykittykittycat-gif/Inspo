import {test} from "node:test";
import assert from "node:assert/strict";
import {readSignals,commandReply} from "./signals.mjs";

const off={set:"clock set dawn",reply:"Set dawn",prefix:"Dawn,",value:"0",lit:false};
const on={set:"clock set noon",reply:"Set noon",prefix:"Noon,",value:"12",lit:true,reopen:true};
const testCase={block:"test:sun",mode:{target:"1"},query:"clock get",steps:[off,on]};

test("only the initial mode is supplied, with a changing signal and lamp",()=>{
    const spec=readSignals(testCase);
    assert.equal(spec.initial,"test:sun[target=1]");
    assert.equal(spec.property,"power");
    assert.throws(()=>readSignals({...testCase,mode:{power:"12"}}));
    for (const change of [{value:"0"},{lit:false},{prefix:"Dawn,"},{value:12},{reopen:1},{test:true}])
        assert.throws(()=>readSignals({...testCase,steps:[off,{...on,...change}]}));
    for (const change of [{query:"clock get\nsetblock"},{steps:[on]},{mode:{x:"3,lit=true"}},{property:'a"b'}])
        assert.throws(()=>readSignals({...testCase,...change}));
});

test("a command requires its own fresh chat line and exact confirmation",async()=>{
    const log=["[CHAT] Set dawn"];
    const driver={log,chat:async text=>{
        assert.equal(text,"/clock set noon");
        log.push("event","[System] [CHAT] Set noon");
    },waitLog:async (re,ms,what,start)=>{
        assert.equal(start,log.length-2);
        return log.findIndex((v,i)=>i>=start&&re.test(v));
    }};
    assert.equal(await commandReply(driver,on.set,"Set noon",true),"Set noon");
    await assert.rejects(commandReply(driver,on.set,"Set dawn",true),/Unexpected/);
    await assert.rejects(commandReply(driver,on.set,"Set",true),/Unexpected/);
    assert.equal(await commandReply(driver,on.set,"Set ",false),"Set noon");
    await assert.rejects(commandReply(driver,on.set,"noon",false),/Unexpected/);
});
