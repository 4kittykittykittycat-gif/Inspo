import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {screenProbe,openingState,transferSlots,experimentalWorldButton,hoverSlot,pressButton,tapSlot,withModifiers} from "./screen_probe.mjs";

test("both menu edges are queued once and either failed response stops the transaction",async()=>{
    for(const bad of [null,0,1]) {
        const messages=[],acks=[];
        const pending=tapSlot((method,event)=>new Promise((resolve,reject)=>{
            messages.push([method,event]);
            acks.push({resolve,reject});
        }),12,23);
        assert.deepEqual(messages,["mousePressed","mouseReleased"].map((type,i)=>
            ["Input.dispatchMouseEvent",{type,button:"left",buttons:1-i,x:12,y:23,clickCount:1}]));
        for(const i of [1,0]) if (i===bad) acks[i].reject(Error("input")); else acks[i].resolve();
        if (bad===null) await pending;
        else await assert.rejects(pending,/input/);
        assert.equal(messages.length,2);
    }
});

test("mouse and keyboard events preserve held modifiers, including both Shift keys",async()=>{
    const seen=[];
    const send=withModifiers(async (method,e)=>seen.push([e.type,e.modifiers||0]));
    const shift={key:"Shift",code:"ShiftLeft"},other={key:"Shift",code:"ShiftRight"};
    const key=(k,type="rawKeyDown")=>send("Input.dispatchKeyEvent",{type,...k});
    await key(shift);
    await send("Input.dispatchMouseEvent",{type:"mouseMoved"});
    await key({key:"w",code:"KeyW"});
    await pressButton({send,sleep:async()=>{}},"left",0);
    await key(other);
    await key(shift,"keyUp");
    await send("Input.dispatchMouseEvent",{type:"mouseWheel",modifiers:2});
    await send("Runtime.evaluate",{type:"query"});
    await key(other,"keyUp");
    await pressButton({send,sleep:async()=>{}},"right",0);
    assert.deepEqual(seen,[["rawKeyDown",8],["mouseMoved",8],["rawKeyDown",8],
        ["mousePressed",8],["mouseReleased",8],["rawKeyDown",8],["keyUp",8],
        ["mouseWheel",10],["query",0],["keyUp",0],["mousePressed",0],["mouseReleased",0]]);
});

test("a tap releases before the press acknowledgement and waits for both",async()=>{
    const events=[],down=Promise.withResolvers(),up=Promise.withResolvers();
    const done=pressButton({send:(method,{type,buttons})=>{
        assert.equal(method,"Input.dispatchMouseEvent");
        events.push([type,buttons]);
        return (buttons?down:up).promise;
    },sleep:ms=>events.push(ms)},"right",0);
    assert.deepEqual(events,[["mousePressed",2],["mouseReleased",0]]);
    up.resolve();
    await Promise.resolve();
    assert.equal(events.length,2);
    down.resolve();
    await done;
    assert.equal(events[2],800);
});

test("a hold spans the requested action and releases even after a failure",async()=>{
    const events=[];
    const driver={send:async (method,{buttons})=>events.push(buttons),sleep:ms=>events.push(ms)};
    await pressButton(driver,"left",240);
    await assert.rejects(pressButton(driver,"right",async()=>{
        events.push("checking");
        throw Error("missed");
    }),/missed/);
    assert.deepEqual(events,[1,240,0,800,2,"checking",0]);
});

test("release the pointer and correct a lost move before clicking a slot",async()=>{
    const events=[];
    const driver={sleep:async()=>{},move:async(...p)=>events.push(p),waitEv:async e=>events.push(e),
        ev:async e=>e.endsWith("===0") && events.length>=4};
    await hoverSlot(driver,100,120,0);
    assert.deepEqual(events,["!document.pointerLockElement",[100,120],[101,120],[100,120]]);
    let waits=0;
    await assert.rejects(hoverSlot({...driver,waitEv:async()=>{
        if (++waits>1) throw Error("timeout");
    }},100,120,3),/timeout/);
    await assert.rejects(hoverSlot(driver,100,120,-1),/Invalid menu slot/);
});

test("a live slot hit needs no timer or second move",async()=>{
    const events=[];
    const driver={sleep:()=>assert.fail("unnecessary delay"),move:async(...p)=>events.push(p),
        waitEv:async e=>events.push(e),ev:async e=>e.includes('("pointer")===7')};
    await hoverSlot(driver,11,19,7);
    assert.deepEqual(events,["!document.pointerLockElement",[11,19]]);
});

test("a screen that clears hover uses its native click hit test at the current pointer",()=>{
    const screen={},mouseHandler={},window={};
    const client={gui:{},mouseHandler};
    let hit={index:31};
    const r={
        invokeStatic:()=>client,
        getField:(o,_,name)=>o[name],
        isInstanceOf:o=>o===screen,
        invokeVirtual:(o,name,d,args)=>{
            if (name==="screen") return screen;
            if (name==="getWindow") return window;
            assert.equal(o,mouseHandler);
            assert.equal(args[0],window);
            return name==="getScaledXPos"?145.5:202.25;
        },
        invokeSpecial:(o,cls,name,d,args)=>{
            assert.equal(o,screen);
            assert.match(cls,/AbstractContainerScreen$/);
            assert.equal(name,"getHoveredSlot");
            assert.deepEqual([...args],[145.5,202.25]);
            return hit;
        }
    };
    const hover=runInNewContext("("+screenProbe+")");
    assert.equal(hover("hover",r),31);
    screen.hoveredSlot={index:8};
    assert.equal(hover("pointer",r),31);
    hit=null;
    assert.equal(hover("pointer",r),null);
    screen.hoveredSlot=null;
    assert.equal(hover("hover",r),null);
});

test("hover reads the actual menu index, including result slot zero",()=>{
    let screen=null;
    const r={
        invokeStatic:()=>({gui:{}}),
        getField:(o,_,name)=>o[name],
        isInstanceOf:(o,cls)=>o.container && cls.endsWith("/AbstractContainerScreen"),
        invokeVirtual:(o,name)=>{assert.equal(name,"screen");return screen;}
    };
    const hover=runInNewContext("("+screenProbe+")");
    assert.equal(hover("hover",r),null);
    screen={container:false,hoveredSlot:{index:31,slot:3}};
    assert.equal(hover("hover",r),null);
    screen.container=true;
    assert.equal(hover("hover",r),31);
    screen.hoveredSlot={index:0};
    assert.equal(hover("hover",r),0);
    screen.hoveredSlot=null;
    assert.equal(hover("hover",r),null);
});

test("controls distinguish an edit box and a button with the same label and await real list entries",()=>{
    const list={visible:true,kind:"AbstractSelectionList",children:[{},{}]};
    const input={visible:true,active:true,kind:"EditBox",message:"Search",x:120,y:10,width:100,height:20};
    const button={...input,kind:"AbstractButton",x:0,y:40};
    const screen={width:320,height:240,children:[list,input,button,{...button,visible:false}]};
    const r={
        invokeStatic:()=>({gui:{}}),
        isInstanceOf:(obj,cls)=>cls.endsWith("/AbstractWidget") || cls.endsWith("/"+obj.kind),
        getField:(obj,cls,name)=>obj[name],
        invokeInterface:(obj,cls,name,desc,args)=>{
            if (name==="get") return obj[args[0]];
            if (name==="size") return obj.length;
            if (name==="getString") return obj;
            throw Error(name);
        },
        invokeVirtual:(obj,name)=>{
            if (name==="screen") return screen;
            if (name==="getTitle") return "Test";
            if (name==="children") return obj.children;
            return obj[name[3].toLowerCase()+name.slice(4)];
        }
    };
    const data=runInNewContext(`(${screenProbe})("controls",r)`,{r,innerWidth:960,innerHeight:720});
    assert.deepEqual(JSON.parse(JSON.stringify(data.buttons)),[{active:true,label:"Search",point:[150,150]}]);
    assert.deepEqual(Array.from(data.lists),[2]);
    r._getClassName=obj=>"test/"+obj.kind;
    const offer={...button,kind:"MerchantScreen$TradeOfferButton",index:0};
    screen.children=[input,button,offer,{...offer,index:1,visible:false}];
    const widgets=runInNewContext(`(${screenProbe})("widgets",r)`,{r,innerWidth:960,innerHeight:720});
    assert.deepEqual(Array.from(widgets.buttons,b=>b.offerIndex),[undefined,undefined,0]);
});

test("world creation only proceeds at the experimental world warning", () => {
    for (const screen of ["ConfirmScreen","DisconnectedScreen"]) {
        assert.equal(openingState({screen}),screen);
        assert.equal(openingState({screenName:screen,player:{},inWorld:true}),screen);
    }
    for (const s of [null,{screen:"LevelLoadingScreen"},{inWorld:true,screen:"TitleScreen",player:{}},
        {player:{},inWorld:false},{inWorld:true}]) assert.ok(!openingState(s));
    assert.equal(openingState({player:{},inWorld:true}),true);
    const yes = {active:true,label:"Yes",point:[281,471]};
    const no = {active:true,label:"No",point:[743,471]};
    const info = {title:"Warning! These settings are using experimental features",buttons:[no,yes]};
    assert.deepEqual(experimentalWorldButton(info),yes.point);
    for (const bad of [null,{}, {...info,title:"Open link?"}, {...info,buttons:[yes]},
        {...info,buttons:[no,{...yes,active:false}]}, {...info,buttons:[yes,no,yes]}])
        assert.throws(()=>experimentalWorldButton(bad));
});

test("transfers use the real slot origin, ownership and current window size", () => {
    const inventory = {};
    const stack = {id:"minecraft:clay_ball",count:3};
    const contents = [{x:8, y:18, slot:0, container:{}, stack:null},
        {x:134, y:143, slot:7, container:inventory, stack}];
    const screen = {width:340, height:256, leftPos:82, topPos:45};
    const menu = {slots:contents};
    const client = {gui:{},player:{}};
    const r = {
        isInstanceOf:obj => obj === screen,
        invokeStatic:() => client,
        getField:(o,c,key) => o[key],
        invokeVirtual(obj,name,desc,args) {
            switch (name) {
                case "getTitle": return "Container";
                case "screen": return screen;
                case "getMenu": return menu;
                case "getInventory": return inventory;
                case "getSlot": return contents[args[0]];
                case "getContainerSlot": return obj.slot;
                case "getItem": return obj.id || obj.stack;
                case "isActive": return true;
                case "size": return obj.length;
                case "getCarried": return null;
                case "isEmpty": return !obj;
                case "toString": return obj;
                case "getCount": return obj.count;
                case "getDamageValue": return 21;
                case "getMaxStackSize": return 64;
                default: throw Error(name);
            }
        },
        invokeInterface:(o,c,name) => {assert.equal(name,"getString");return o;}
    };
    const probe = () => runInNewContext(`(${screenProbe})("slots",r)`, {r,innerWidth:1020,innerHeight:768});
    const result = probe();
    const {from,to} = transferSlots(result, stack.id);
    assert.deepEqual([...from.point], [672,588]);
    assert.deepEqual([...to.point], [294,213]);
    assert.equal(from.stack.count,3);
    assert.equal(from.stack.damage,undefined);
    const station=runInNewContext(`(${screenProbe})("station",r)`,{r,innerWidth:1020,innerHeight:768});
    assert.equal(transferSlots(station,stack.id).from.stack.damage,21);
    assert.equal(transferSlots(station,stack.id).from.stack.max,64);
    client.player.experienceLevel=26;
    r._getClassName=obj=>{assert.equal(obj,screen);return "example/RepairScreen";};
    const baseCall=r.invokeVirtual;
    const component={};
    const inner=[{id:"minecraft:amethyst_shard",count:3}];
    r.getStatic=(c,key)=>{assert.equal(key,"CONTAINER");return component;};
    r.invokeVirtual=(obj,name,desc,args)=>{
        if (name==="isEnchanted") return 1;
        if (name==="get") {
            assert.equal(obj,stack);
            assert.equal(args[0],component);
            return inner;
        }
        if (name==="nonEmptyItemCopyStream") return obj;
        return baseCall(obj,name,desc,args);
    };
    const service=runInNewContext(`(${screenProbe})("service",r)`,{r,innerWidth:1020,innerHeight:768});
    assert.equal(service.levels,26);
    assert.equal(service.name,"RepairScreen");
    assert.equal(service.slots[1].stack.enchanted,true);
    const baseInterface=r.invokeInterface;
    r.invokeInterface=(obj,c,name,desc,args)=>{
        if (c!=="java/util/stream/Stream") return baseInterface(obj,c,name);
        assert.equal(name,"toArray");
        assert.equal(desc,"()[Ljava/lang/Object;");
        return obj;
    };
    const read=()=>runInNewContext(`(${screenProbe})("contents",r,id)`,{r,id:stack.id,innerWidth:1020,innerHeight:768});
    assert.deepEqual(structuredClone(read().slots[1].stack.contents),inner);
    inner.length=0;
    assert.deepEqual(structuredClone(read().slots[1].stack.contents),[]);
    assert.throws(() => transferSlots(result, stack.id,true), /source/);
    assert.throws(() => transferSlots({...result, carried:stack}, stack.id), /Cursor/);
    contents[0].stack = stack;
    assert.throws(() => transferSlots(probe(), stack.id), /destination/);
    contents[1].stack = null;
    assert.equal(transferSlots(probe(), stack.id,true).to.slot,7);
});
