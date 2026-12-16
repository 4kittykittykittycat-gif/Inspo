// Turn ordinary blocks into variants with a crafted handheld tool. The
// menu, tool component and placed blocks have separate observations.
import {preparePlatform} from "./menus.mjs";
import {takeTool} from "./area_tools.mjs";
import {inputSlot} from "./inventory_moves.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {useCraftedBlock} from "./workbench.mjs";
import {reopenWorld} from "./storage.mjs";

const id=n=>typeof n==="string" && n!=="minecraft:air" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(n);
const vec=(v,n)=>Array.isArray(v) && v.length===n && [...v].every(Number.isSafeInteger);
const same=(a,b)=>vec(a,b.length) && b.every((n,i)=>a[i]===n);

export function readShaping(spec) {
    const {tool,input,component,screen,count,size,choices,...extra}=spec||{};
    if (Object.keys(extra).length || ![tool,input,component].every(id) ||
        typeof screen!=="string" || !/^[a-zA-Z][a-zA-Z0-9_$]*Screen$/.test(screen) ||
        !Number.isInteger(count) || count<2 || count>64 ||
        !vec(size,2) || !size.every(n=>n>=32 && n<=500) ||
        !Array.isArray(choices) || !choices.length || choices.length>8 ||
        !choices.every(c=>c && Object.keys(c).length===2 && id(c.output) &&
            vec(c.point,2) && c.point.every((n,i)=>n>0 && n<size[i])) ||
        new Set([tool,input,component,...choices.map(c=>c.output)]).size!==3+choices.length ||
        new Set(choices.map(c=>c.point.join())).size!==choices.length)
        throw Error("Expected distinct shaping inputs, choices and valid menu coordinates");
    return spec;
}

export function shapePoint(area,size,point) {
    if (!area || area.w!==size[0] || area.h!==size[1] || ![area.x,area.y].every(Number.isFinite) ||
        !Array.isArray(area.scale) || area.scale.length!==2 || !area.scale.every(n=>Number.isFinite(n)&&n>0))
        throw Error("Unexpected shaping menu bounds");
    return [area.x,area.y].map((v,i)=>Math.round((v+point[i])*area.scale[i]));
}

// Serialized in the page. The work slot is the only non-player slot.
// Track the original material's hotbar slot independently of its menu ID.
export function shapeView(menu) {
    const work=menu.slots.filter(s=>!s.player),source=menu.slots.filter(s=>s.player && s.slot===5);
    if (work.length!==1 || source.length!==1) throw Error("Ambiguous shaping slots");
    return {work:work[0],source:source[0],cursor:menu.carried,area:menu.area};
}
export function shapeState(r,item,count,where) {
    if (r?.work?.player!==false || r?.source?.player!==true || r.source.slot!==5 ||
        ![r.work.index,r.source.index].every(i=>Number.isSafeInteger(i)&&i>=0) ||
        r.work.index===r.source.index || !["cursor","work","source"].includes(where)) return false;
    const state={cursor:r.cursor,source:r.source.stack,work:r.work.stack};
    return Object.entries(state).every(([key,s])=>where===key ?
        s?.id===item && s.count===count : s===null);
}

export function shapeChecks(s,stage) {
    const result=s.choices.at(-1).output;
    const stores=stage==="stored";
    const tool=s.tool+"["+(stores?s.component+"="+JSON.stringify({id:result,count:s.count}):"!"+s.component)+"]";
    return ["entity @s[gamemode=survival]","items entity @s weapon.mainhand "+tool,
        "items entity @s container.* "+s.tool,"items entity @s container.* "+s.input,
        "items entity @s container.* "+result,"items entity @s hotbar.5 "+(stage==="initial"?s.input:result)];
}
export function shapeReplies(s,stage,lines) {
    const input=stage==="initial"?s.count:0,output=stage==="taken"?s.count:0;
    const counts=[1,1,1,input,output,input+output];
    return ["initial","stored","taken"].includes(stage) && Array.isArray(lines) &&
        lines.length===counts.length && counts.every((n,i)=>typeof lines[i]==="string" && (n?
            lines[i].endsWith("[CHAT] Test passed. Count: "+n):lines[i].endsWith("[CHAT] Test failed")));
}

export function shapingEvidence(s,r,recipes) {
    if (!r || !vec(r.platform,3) || !r.world?.trim?.() || r.disconnected!==true || r.reopened!==true ||
        r.tool?.item!==s.tool || r.screen!==s.screen || r.restoredScreen!==s.screen) return false;
    try {
        if (inputSlot({item:s.tool,crafted:true},recipes)!==r.tool.source) return false;
    } catch {return false;}
    const result=s.choices.at(-1).output,stack=(v,item,key)=>shapeState(v,item,s.count,key) &&
        v.work.index===r.ready.work.index && v.source.index===r.ready.source.index &&
        v.area?.w===s.size[0] && v.area.h===s.size[1];
    if (!stack(r.ready,s.input,"source") || !stack(r.held,s.input,"cursor") || !stack(r.loaded,s.input,"work") ||
        !stack(r.restored,result,"work") || !stack(r.withdrawn,result,"cursor") || !stack(r.returned,result,"source") ||
        !Array.isArray(r.states) || r.states.length!==s.choices.length ||
        !shapeReplies(s,"initial",r.initial) || !shapeReplies(s,"stored",r.stored) ||
        !shapeReplies(s,"stored",r.saved) || !shapeReplies(s,"taken",r.taken)) return false;
    let view=r.loaded;
    for (const [i,c] of s.choices.entries()) {
        const v=r.states[i];
        if (!stack(v,c.output,"work")) return false;
        try {
            if (!same(v.click,shapePoint(view.area,s.size,c.point))) return false;
        } catch {return false;}
        view=v;
    }
    const [x,y,z]=r.platform,p=r.placement,n=p?.neighbor;
    return p?.output===result && p.outputSlot===5 && p.pair===true && p.after===s.count &&
        p.afterUse===s.count-1 && n?.remaining===s.count-2 && p.placed===true && p.removed===true &&
        n.removed===true && p.floorHit?.face==="UP" && same(p.floorHit.target,[x,y-1,z+1]) &&
        same(p.blockHit?.target,[x,y,z+1]) && same(p.removalHit?.target,[x,y,z+1]) &&
        same(n.at,[x+1,y,z+1]) && same(n.floor?.target,[x+1,y-1,z+1]) && n.floor.face==="UP" &&
        same(n.hit?.target,n.at) && same(n.removalHit?.target,n.at);
}

export async function runShaping(driver,s,recipes,r) {
    const {key,ev,screen,ask,waitEv,click,press,query,shot,sleep,inWorld}=driver;
    const probe="("+screenProbe+")",read="("+shapeView+")("+probe+"('slots'))";
    const result=s.choices.at(-1).output;
    const verify=async (k,stage)=>{
        const lines=r[k]=await query(shapeChecks(s,stage));
        if (!shapeReplies(s,stage,lines)) throw Error("Unexpected tool or materials "+k);
    };
    const open=async key=>{
        await press("right",80);
        await waitEv("("+screen+")==="+JSON.stringify(s.screen),20000,"shaping menu");
        await sleep(350);
        r[key]=(await ev(probe+"('summary')")).name;
    };
    const close=async()=>{
        await key("Escape","Escape",27);
        await waitEv(inWorld,20000,"closed shaping tool");
    };
    const state=async (item,where)=>{
        try {
            return await waitEv("(v=>("+shapeState+")(v,"+JSON.stringify(item)+","+s.count+","+
                JSON.stringify(where)+") && v)("+read+")",20000,"shaping "+item+" at "+where);
        } catch(e) {
            r.unexpected=await ev(read);
            throw e;
        }
    };
    const tap=slot=>click(...slot.point,slot.index);
    await preparePlatform({...driver,saveFloor:216},r);
    r.tool={item:s.tool,source:inputSlot({item:s.tool,crafted:true},recipes)};
    await takeTool(driver,r.tool);
    if (await ask("items entity @s hotbar.5 *")) throw Error("Shaping source occupied");
    await driver.chat("/item replace entity @s hotbar.5 with "+s.input+" "+s.count);
    await verify("initial","initial");
    await open("screen");
    r.ready=await state(s.input,"source");
    await tap(r.ready.source);
    r.held=await state(s.input,"cursor");
    await tap(r.held.work);
    let v=r.loaded=await state(s.input,"work");
    await sleep(450);
    await shot("shape-loaded");
    r.states=[];
    for (const [i,c] of s.choices.entries()) {
        const point=shapePoint(v.area,s.size,c.point);
        await click(...point);
        v=await state(c.output,"work");
        r.states.push({...v,click:point});
        await shot("shape-choice-"+(i+1));
    }
    await close();
    await verify("stored","stored");
    await reopenWorld({...driver,shot:k=>shot("shape-"+k)},r);
    await key("7","Digit7",55);
    await waitEv("EaglerMods.getState().player.mainHand==="+JSON.stringify(s.tool),15000,"restored tool");
    await verify("saved","stored");
    await open("restoredScreen");
    r.restored=await state(result,"work");
    await shot("shape-restored");
    await tap(r.restored.work);
    r.withdrawn=await state(result,"cursor");
    await tap(r.withdrawn.source);
    r.returned=await state(result,"source");
    await shot("shape-taken");
    await close();
    await verify("taken","taken");
    const [x,y,z]=r.platform;
    r.placement={output:result,outputSlot:5,pair:true,after:s.count};
    await useCraftedBlock(driver,{position:r.platform,test:[x,y,z+1]},r.placement,"shape",
        ()=>driver.count("entity @s container.* "+result));
    if (!shapingEvidence(s,r,recipes)) throw Error("Incomplete shaping evidence");
}
