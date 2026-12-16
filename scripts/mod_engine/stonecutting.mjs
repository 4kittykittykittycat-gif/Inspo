// Exercise a chain of stonecutter transformations with the actual crafting
// output. The client reads the same visible choices as StonecutterScreen.
// Only pointer events select a recipe or move an item.
import {isDeepStrictEqual as same} from "node:util";
import {screenProbe} from "./screen_probe.mjs";
import {preparePlatform} from "./menus.mjs";
import {aimAtShape,useCraftedBlock,waitForClient} from "./workbench.mjs";
import {placementProbe} from "./travel.mjs";
import {reopenWorld} from "./storage.mjs";

const station="minecraft:stonecutter";
const id=v=>typeof v==="string" && v!=="minecraft:air" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const stack=(id,count)=>count ? {id,count} : null;

export function readCutting(s,recipes) {
    const {input,count,cuts,...extra}=s||{};
    if (!id(input) || !Number.isInteger(count) || count<1 || count>64 || Object.keys(extra).length ||
        !Array.isArray(cuts) || cuts.length<1 || cuts.length>4 ||
        !cuts.every(c=>id(c?.output) && Object.keys(c).length===2 &&
            Number.isInteger(c.count) && c.count>=1 && c.count<=64) ||
        new Set([input,...cuts.map(c=>c.output)]).size!==cuts.length+1)
        throw Error("Expected a stonecutter input and distinct counted outputs");
    const matching=recipes.filter(r=>r.output===input);
    if (matching.length!==1 || matching[0].count!==count || matching[0].eat ||
        matching[0].place || matching[0].exhibit) throw Error("Expected exactly one crafting source for "+input);
    return {input,count,cuts};
}

// Keep this in the test driver. Resolving a visible option is for choosing
// coordinates only. The selected result and inventory are checked separately.
export function cutPage(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",gui="net/minecraft/client/gui/";
    const menuType=gui+"screens/inventory/StonecutterScreen";
    const recipe="net/minecraft/world/item/crafting/SelectableRecipe";
    const display="net/minecraft/world/item/crafting/display/SlotDisplay";
    const context="Lnet/minecraft/util/context/ContextMap;";
    const call=(a,k,d,args=[])=>r.invokeVirtual(a,k,d,args);
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const view=r.getField(client,mc,"gui","L"+gui+"Gui;");
    const screen=call(view,"screen","()L"+gui+"screens/Screen;");
    if (!screen || !r.isInstanceOf(screen,menuType)) throw Error("Missing StonecutterScreen");
    const menu=call(screen,"getMenu","()Lnet/minecraft/world/inventory/AbstractContainerMenu;");
    const first=r.getField(screen,menuType,"startIndex","I");
    const length=call(menu,"getNumberOfVisibleRecipes","()I");
    const selected=call(menu,"getSelectedRecipeIndex","()I");
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const map=r.invokeStatic(display+"Context","fromLevel","(Lnet/minecraft/world/level/Level;)"+context,[level]);
    const set=call(menu,"getVisibleRecipes","()L"+recipe+"$SingleInputSet;");
    const entries=call(set,"entries","()Ljava/util/List;");
    const options=[];
    for (let i=first;i<Math.min(length,first+12);i++) {
        const entry=r.invokeInterface(entries,"java/util/List","get","(I)Ljava/lang/Object;",[i]);
        const choice=call(call(entry,"recipe","()L"+recipe+";"),"optionDisplay","()L"+display+";");
        const result=r.invokeInterface(choice,display,"resolveForFirstStack","("+context+")Lnet/minecraft/world/item/ItemStack;",[map]);
        const item=call(result,"getItem","()Lnet/minecraft/world/item/Item;");
        options.push({id:String(call(item,"toString","()Ljava/lang/String;")),count:call(result,"getCount","()I")});
    }
    return {first,length,selected,options};
}

export function cutChoice(page,area,expected) {
    const {first,length,selected,options}=page;
    if (!Number.isSafeInteger(length) || length<=0 || !Number.isInteger(first) || first<0 || first%4 ||
        first>=length || selected!==-1 || !Array.isArray(options) || options.length!==Math.min(12,length-first) ||
        !area || area.w!==176 || area.h!==166 || ![area.x,area.y].every(Number.isInteger) ||
        !Array.isArray(area.scale) || area.scale.length!==2 || !area.scale.every(n=>Number.isFinite(n) && n>0))
        throw Error("Invalid stonecutter page");
    const offset=options.findIndex(v=>same(v,expected));
    if (offset<0) return null;
    const x=area.x+52+16*(offset%4)+8,y=area.y+14+18*Math.floor(offset/4)+9;
    return {index:first+offset,point:[Math.round(x*area.scale[0]),Math.round(y*area.scale[1])]};
}

function sourceSlot(s,recipes) {
    const [made]=recipes.filter(v=>v.output===s.input);
    if (!made || made.error || made.before!==0 || made.after!==s.count ||
        !same(made.received,stack(s.input,s.count)) || !Number.isInteger(made.outputSlot) ||
        made.outputSlot<9 || made.outputSlot>=36) throw Error("No unique crafted input");
    return made.outputSlot;
}

function chain(s,source) {
    return s.cuts.map(({output,count},i)=>{
        const prior=s.cuts[i-1],from=prior ? 5-i : source,to=i===s.cuts.length-1 ? 5 : 4-i;
        const input=prior?.output??s.input,n=prior?.count??s.count;
        return {from,to,input,n,output,count};
    });
}

export function cutView(menu,from,to) {
    if (!menu) return null;
    const get=pred=>{
        const slots=menu.slots.filter(pred);
        if (slots.length!==1) throw Error("Ambiguous stonecutter slot");
        return slots[0];
    };
    const source=get(v=>v.player && v.slot===from),dest=get(v=>v.player && v.slot===to);
    const work=get(v=>!v.player && v.index===0),result=get(v=>!v.player && v.index===1);
    return {area:menu.area,source,dest,work,result,cursor:menu.carried};
}

// Trace each pickup and deposit, including reclaiming any unused input.
// A remaining input also keeps a fresh preview in the result slot.
export function cutSteps({input,n,output,count}) {
    const src=stack(input,n),left=stack(input,n-1),out=stack(output,count);
    return [
        ["ready",null,src,null,null,null,null],
        ["held","source",null,null,null,null,src],
        ["loaded","work",null,src,null,null,null],
        ["preview","choice",null,src,out,null,null],
        ["taken","result",null,left,left && out,null,out],
        ["stored","dest",null,left,left && out,out,null],
        ...(left ? [["reclaimed","work",null,null,null,out,left],["returned","source",left,null,null,out,null]] : [])
    ];
}

export function cutState(view,step) {
    if (!view) return false;
    const actual=[view.source.stack,view.work.stack,view.result.stack,view.dest.stack,view.cursor];
    return actual.every((v,i)=>{
        const want=step[i+2];
        return want ? v?.id===want.id && v.count===want.count : v===null;
    });
}

function totals(s,n,placed=false) {
    const counts=[s.count,...s.cuts.map(({count},i)=>i<n ? count : 0)];
    for (let i=0;i<n;i++) --counts[i];
    if (placed) --counts[counts.length-1];
    return counts;
}

export function cutReplies(s,n,lines,placed=false) {
    const counts=[1,1,...totals(s,n,placed)];
    return Array.isArray(lines) && lines.length===counts.length && counts.every((v,i)=>typeof lines[i]==="string" &&
        lines[i].endsWith(v ? "[CHAT] Test passed. Count: "+v : "[CHAT] Test failed"));
}

function choices(pages,area,output) {
    if (!pages?.length || pages[0].first!==0) throw Error("Missing first stonecutter page");
    let result;
    for (const [i,page] of pages.entries()) {
        const prior=pages[i-1];
        if (result || prior && (page.length!==prior.length || page.first<=prior.first ||
            page.first>prior.first+12 || !same(prior.options.slice(page.first-prior.first),
                page.options.slice(0,prior.first+12-page.first))))
            throw Error("Inconsistent stonecutter pages");
        result=cutChoice(page,area,output);
    }
    return result;
}

export function cuttingEvidence(spec,r,recipes) {
    try {
        const s=readCutting(spec,recipes),series=chain(s,sourceSlot(s,recipes));
        if (r.steps?.length!==series.length || !r.disconnected || !r.reopened || !r.world?.trim() ||
            !Array.isArray(r.platform) || r.platform.length!==3 || !r.platform.every(Number.isSafeInteger) ||
            !cutReplies(s,0,r.initial)) return false;
        const [x,y,z]=r.platform,block=[x,y,z+1],table=[x,y,z-1];
        for (const [i,part] of series.entries()) {
            const t=r.steps[i];
            if (t.screen!=="StonecutterScreen" || !same(t.hit?.target,table) || !cutReplies(s,i+1,t.after)) return false;
            for (const step of cutSteps(part)) {
                const v=t[step[0]];
                if (!cutState(v,step) || !same(v.area,t.ready.area) || v.source.slot!==part.from ||
                    v.dest.slot!==part.to || v.work.index!==0 || v.result.index!==1 ||
                    v.source.player!==true || v.dest.player!==true || v.work.player!==false || v.result.player!==false ||
                    new Set([v.source.index,v.dest.index,0,1]).size!==4) return false;
                for (const key of ["source","dest","work","result"]) {
                    const slot=v[key],prior=t.ready[key];
                    if (!Number.isInteger(slot.index) || slot.index<0 || slot.index!==prior.index ||
                        !Array.isArray(slot.point) || slot.point.length!==2 || !slot.point.every(Number.isSafeInteger) ||
                        !same(slot.point,prior.point)) return false;
                }
            }
            const wanted=stack(part.output,part.count),pick=choices(t.pages,t.loaded.area,wanted);
            if (!pick || !same(pick,t.choice) || !same(t.selected,{...t.pages.at(-1),selected:pick.index})) return false;
        }
        const p=r.placement,last=series.at(-1);
        return p?.output===last.output && p.outputSlot===last.to && p.after===last.count &&
            p.afterUse===last.count-1 && p.placed===true && p.removed===true &&
            p.floorHit?.face==="UP" && same(p.floorHit.target,[x,y-1,z+1]) &&
            same(p.blockHit?.target,block) && same(p.removalHit?.target,block) &&
            cutReplies(s,series.length,r.beforeSave,true) && cutReplies(s,series.length,r.afterSave,true) &&
            same(r.restored?.target,block) && r.restoredMesh?.layers===true;
    } catch {return false;}
}

async function selectChoice(driver,t,expected) {
    const {ev,scroll,click,waitEv}=driver;
    const read="("+cutPage+")()",area=t.loaded.area;
    t.pages=[await ev(read)];
    for (let tries=0;tries<40;tries++) {
        const choice=choices(t.pages,area,expected);
        if (choice) {
            t.choice=choice;
            await click(...choice.point);
            t.selected=await waitEv("((p)=>p.selected==="+choice.index+" && p)("+read+")",20000,
                "selected stonecutter option "+choice.index);
            return;
        }
        const p=t.pages.at(-1);
        if (p.first+12>=p.length) break;
        await scroll(Math.round((area.x+80)*area.scale[0]),Math.round((area.y+42)*area.scale[1]),100);
        t.pages.push(await waitEv("((p)=>p.first>"+p.first+" && p)("+read+")",10000,"next stonecutter row"));
    }
    throw Error("Missing stonecutter choice "+expected.id);
}

export async function runCutting(driver,s,recipes,r) {
    const {ask,chat,click,key,press,query,screen,shot,waitEv,inWorld}=driver;
    const series=chain(s,sourceSlot(s,recipes));
    await preparePlatform(driver,r);
    const [x,y,z]=r.platform,table=[x,y,z-1],test=[x,y,z+1],output=series.at(-1).output;
    const verify=async (n,placed=false)=>{
        const current=placed ? test.join(" ")+" "+output : table.join(" ")+" "+station;
        const lines=await query(["entity @s[gamemode=survival]","block "+current,
            ...[s.input,...s.cuts.map(c=>c.output)].map(id=>"items entity @s container.* "+id)]);
        if (!cutReplies(s,n,lines,placed)) throw Error("Incorrect stonecutter accounting after "+n+" cuts");
        return lines;
    };
    await chat("/setblock "+table.join(" ")+" "+station);
    await waitForClient(table,station,waitEv);
    await key("9","Digit9",57);
    if (await ask("items entity @s weapon.mainhand *")) throw Error("Need an empty hand for cutting");
    r.initial=await verify(0);
    r.steps=[];
    for (const [i,part] of series.entries()) {
        const t={};
        r.steps.push(t);
        t.hit=await aimAtShape(driver,r.platform,table);
        await press("right",0);
        t.screen=await waitEv("((v)=>v==='StonecutterScreen' && v)("+screen+")",20000,"stonecutter");
        const read="("+cutView+")(("+screenProbe+")('slots'),"+part.from+","+part.to+")";
        let previous;
        for (const step of cutSteps(part)) {
            const [name,action]=step;
            if (action==="choice") await selectChoice(driver,t,stack(part.output,part.count));
            else if (action) {
                const slot=previous[action];
                await click(...slot.point,slot.index);
            }
            const state="((v)=>("+cutState+")(v,"+JSON.stringify(step)+") && v)("+read+")";
            previous=t[name]=await waitEv(state,20000,"stonecutter "+name+" "+part.output);
            if (name==="preview") {
                await driver.move(...previous.result.point);
                await waitEv("("+screenProbe+")('pointer')===1",15000,"stonecutter result hover");
                await shot("cut-preview-"+(i+1));
            }
        }
        await shot("cut-inventory-"+(i+1));
        await key("Escape","Escape",27);
        await waitEv(inWorld,20000,"closed stonecutter");
        t.after=await verify(i+1);
    }
    r.placement={output,outputSlot:series.at(-1).to,after:series.at(-1).count};
    const afterPlace=async ()=>{
        r.beforeSave=await verify(series.length,true);
        await reopenWorld({...driver,shot:k=>shot("cut-"+k)},r);
        r.afterSave=await verify(series.length,true);
        await waitForClient(test,output,waitEv);
        r.restored=await aimAtShape(driver,r.platform,test);
        r.restoredMesh=await waitEv("((v)=>v.layers && v)(("+placementProbe+")("+test.join(",")+"))",
            45000,"restored stonecut geometry");
        await driver.sleep(1800);
        await shot("cut-restored");
    };
    await useCraftedBlock(driver,{position:r.platform,test,afterPlace},r.placement,"cut",
        ()=>driver.count("entity @s container.* "+output));
    if (!cuttingEvidence(s,r,recipes)) throw Error("Incomplete stonecutting evidence");
}
