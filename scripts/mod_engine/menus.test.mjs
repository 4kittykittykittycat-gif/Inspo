import test from "node:test";
import assert from "node:assert/strict";
import {readMenus,itemCondition,menuPoint,preparePlatform,waitForItemChange,runMenus,
    selectedComponents,matchingComponents,screenDeadline} from "./menus.mjs";
import {ServerReplyError} from "./feature_checks.mjs";
import {transferStack} from "./storage.mjs";

test("generation may delay the first component response, within one overall deadline",async()=>{
    let clock=0;
    const waits=[];
    const driver={worldMs:240000,sleep:async ms=>{clock+=ms;},ask:async (condition,ms)=>{
        assert.equal(condition,"check");
        waits.push(ms);
        clock+=95000;
        return waits.length===2;
    }};
    assert.equal(await waitForItemChange(driver,"check",()=>clock),true);
    assert.deepEqual(waits,[238500,142000]);
    driver.worldMs=97000;
    waits.length=0;
    assert.equal(await waitForItemChange(driver,"check",()=>clock),false);
    assert.deepEqual(waits,[95500]);
    driver.ask=async()=>{throw Error("no response");};
    await assert.rejects(waitForItemChange(driver,"check",()=>clock),/no response/);
});

test("a timed out server assertion cannot spill into the next menu",async()=>{
    const calls=[],record={};
    const driver={worldMs:5000,ev:async s=>s.includes("Math.floor")?[0,0]:true,
        waitEv:async()=>{},click:async()=>{},sleep:async()=>{},chat:async cmd=>calls.push(cmd),
        ask:async condition=>{
            if (condition.startsWith("items ")) throw new ServerReplyError("timeout");
            return true;
        }};
    const spec={item:"example:finder",screen:"Search",components:{"example:state":1}};
    await assert.rejects(runMenus(driver,{cases:[spec,spec]},record),ServerReplyError);
    assert.equal(record.cases.length,1);
    assert.equal(record.cases[0].error,"timeout");
    assert.equal(calls.filter(s=>s.startsWith("/item replace")).length,1);
});

test("platform must reach both sides before moving to survival",async () => {
    const calls = [],timeouts = {};
    const driver = {ev:async expr=>expr.includes("Math.floor") ? [-1,4] : true,
        chat:async cmd=>calls.push(cmd),ask:async (cmd,ms)=>{calls.push(cmd);timeouts[cmd]=ms;return true;},
        waitEv:async (expr,ms,description)=>calls.push(description),worldMs:5000,
        click:async()=>{},sleep:async()=>{}};
    const report = {};
    await preparePlatform(driver,report);
    assert.deepEqual(report.platform,[-1,220,4]);
    assert.ok(calls.indexOf("menu platform block on client") < calls.findIndex(s=>s.startsWith("/tp")));
    assert.equal(timeouts["entity @s[gamemode=creative]"],5000);
    assert.equal(timeouts["block -1 219 4 minecraft:smooth_stone"],5000);
    assert.ok(calls.indexOf("entity @s[gamemode=creative]") < calls.findIndex(s=>s.startsWith("/fill")));
    const at = calls.findIndex(s=>s.startsWith("entity @s[x="));
    assert.ok(at>=0 && at < calls.indexOf("/gamemode survival"));
    assert.ok(calls.indexOf("entity @s[gamemode=survival]") > calls.indexOf("/gamemode survival"));
    calls.length=0;
    await assert.rejects(preparePlatform({...driver,ask:async cmd=>!cmd.startsWith("entity")},{}),/Server/);
    assert.ok(!calls.some(s=>s.startsWith("/fill")));
    await assert.rejects(preparePlatform({...driver,ask:async cmd=>!cmd.startsWith("entity @s[x=")},{}),/Server/);
    assert.ok(!calls.includes("/gamemode survival"));
});

test("menu inputs are data, bounded coordinates and single actions",()=>{
    const item = "test:device";
    const c = {item,screen:"ExampleScreen"};
    const one = spec=>readMenus(JSON.stringify([{...c,...spec}]));
    const close=one({actions:[{click:[20,50]},{escape:true}]});
    assert.deepEqual(close.cases[0].actions.at(-1),{escape:true});
    for (const actions of [[{escape:false}],[{escape:true},{click:[1,1]}],[{escape:true,text:"bad"}]])
        assert.throws(()=>one({actions}));
    const valid = one({actions:[{minEntries:2},{text:"abc 12"},{entries:1},{click:[0,0]},{button:"Use"}]});
    assert.notEqual(valid.sha256,one({storage:true}).sha256);
    assert.throws(()=>readMenus("[]"));
    for (const bad of [{item:"id with spaces"},{screen:""},{screen:"[A-Z]"},
        {inventoryKey:"Control"},{storage:false},{storage:true,actions:[]},
        {actions:[{minEntries:"1"}]},{actions:[{entries:0}]},{actions:[{minEntries:-1}]},
        {storage:true,item:"minecraft:lapis_lazuli"},{unexpected:true},{actions:[{text:"\n"}]},
        {actions:[{text:"a",click:[0,0]}]}, {actions:[{click:[-1,5]}]}, {components:{}}])
        assert.throws(()=>one(bad));
    const button = {label:"Pick",active:true,point:[24,36]};
    const screen = {width:320,height:240,buttons:[button]};
    assert.deepEqual(menuPoint(screen,{click:[3,7]},[960,720]),[9,21]);
    assert.deepEqual(menuPoint(screen,{button:"Pick"}),[24,36]);
    assert.throws(()=>menuPoint(screen,{click:[320,1]},[960,720]));
    screen.buttons.push(button);
    assert.throws(()=>menuPoint(screen,{button:"Pick"}));
    assert.throws(()=>menuPoint(screen,{button:"Another"}));
});

test("component proofs require exact keys, values and the item in the selected slot",()=>{
    assert.equal(itemCondition("test:tool",{"test:id":"test:key","test:phase":2,"test:pos":null}),
        'items entity @s weapon.mainhand test:tool[test:id="test:key",test:phase=2,test:pos]');
    for (const value of ["a]", "a:b,c:d","[minecraft:test]",{},[],2.3])
        assert.throws(()=>itemCondition("test:tool",{"test:key":value}));
    assert.throws(()=>itemCondition("test:tool",{"name]":false}));
});

test("item screens share a bounded inventory deadline",()=>{
    assert.equal(screenDeadline(12000),12000);
    assert.equal(screenDeadline(900000),90000);
});

test("selected stack proof waits for the client to hold the correct component values",()=>{
    const item="test:tool", expected={"test:key":"test:place","test:active":true,"test:x":null,"test:state":2};
    const values={"test:key":{text:"test:place"},"test:active":true,"test:x":0,"test:state":{text:"1"}};
    const stack={isEmpty:false,getItem:{text:item}};
    const player={getMainHandItem:stack};
    const r={
        invokeStatic:(_owner,name,_desc,args)=>name==="parse" ? args[0] : {player},
        getField:(obj,_owner,key)=>obj[key],
        getStatic:()=>values,
        invokeVirtual:(obj,name,_desc,args)=>{
            if (name==="getValue") return Object.hasOwn(obj,args[0])?args[0]:null;
            if (name==="get") return values[args[0]];
            if (name==="toString") return obj.text;
            return obj[name];
        }
    };
    const read=()=>selectedComponents(Object.keys(expected),r);
    assert.equal(matchingComponents(read(),item,expected),false);
    values["test:state"].text="2";
    const synced=read();
    assert.equal(matchingComponents(synced,item,expected),synced);
    assert.equal(synced.components["test:x"],"0");
    assert.equal(matchingComponents(synced,"test:other",expected),false);
    values["test:x"]=null;
    assert.equal(matchingComponents(read(),item,expected),false);
    delete values["test:key"];
    assert.throws(read,/Unregistered/);
    stack.isEmpty=true;
    assert.equal(read(),null);
    assert.equal(matchingComponents(null,item,expected),false);
});

test("a pickup and deposit must update cursor and both slots",async()=>{
    const stack = {id:"test:token", count:3};
    const view = (from,carried,to)=>({title:"Pocket",carried,slots:[
        {index:5,player:true,point:[30,60],stack:from},
        {index:8,player:false,point:[120,140],stack:to}
    ]});
    const before = view(stack,null,null), mid = view(null,stack,null), after = view(null,null,stack);
    const clicks = [];
    const driver = views=>({ev:async()=>views.shift(), click:async(...point)=>clicks.push(point),
        sleep:async()=>{},shot:async()=>{},key:async()=>{},waitEv:async()=>true});
    assert.deepEqual(await transferStack(driver([before,mid,after]),stack.id,3,false),{title:"Pocket",from:5,to:8});
    assert.deepEqual(clicks,[[30,60,5],[120,140,8]]);
    for (const wrong of [before,view(stack,stack,null),view(null,stack,stack),{...mid,slots:[]}])
        await assert.rejects(transferStack(driver([before,wrong]),stack.id,3,false),/Cursor/);
    for (const wrong of [before,mid,view(stack,null,stack),view(null,stack,stack),view(null,null,{...stack,count:2})])
        await assert.rejects(transferStack(driver([before,mid,wrong]),stack.id,3,false),/Transfer/);
});
