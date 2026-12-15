// Use the real smithing result slot. The item ID may stay the same, so
// check the selected custom data flag on the client and server separately.
import {isDeepStrictEqual as same} from "node:util";
import {validateQueries} from "./feature_checks.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {playerView} from "./handling.mjs";
import {preparePlatform} from "./menus.mjs";
import {aimAtShape,waitForClient} from "./workbench.mjs";
import {reopenWorld} from "./storage.mjs";

const parts=["head","chest","legs","feet"];
const station="minecraft:smithing_table";

export function readSmithing(spec) {
    const {base,addition,template,output,flag,slot,...rest}=spec || {};
    const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) && v!=="minecraft:air";
    const inputs=[base,addition,...(template===undefined?[]:[template])];
    if (Object.keys(rest).length || !parts.includes(slot) || !inputs.every(id) || !id(output) ||
        new Set(inputs).size!==inputs.length || output===addition || output===template ||
        (flag!==undefined && !id(flag)) || (base===output && !flag))
        throw Error("Expected distinct smithing inputs and a verifiable equipment change");
    // Include long negative coordinates before spending a world launch.
    for (const stage of stages) validateQueries(smithQueries(spec,[-29999984,-64,-29999984],stage).checks);
    return spec;
}

const ingredients=s=>[s.base,s.addition,s.template];
const item=(id,flag)=>id ? {id,count:1,...(flag?{flag:true}:{})} : null;

// Menu order is the three player inputs, output destination and then
// either the four smithing slots or the corresponding armor slot.
export function smithSteps(s,stage) {
    const result=item(s.output,s.flag);
    if (stage==="equip" || stage==="remove") {
        const initial=stage==="equip"?[result,null]:[null,result];
        return [
            {state:initial,cursor:null},
            {click:stage==="equip"?0:1,state:[null,null],cursor:result},
            {click:stage==="equip"?1:0,state:initial.slice().reverse(),cursor:null}
        ];
    }
    if (stage!=="forge") throw Error("Unknown smithing stage");
    const stacks=[...ingredients(s).map(id=>item(id)),null,null,null,null,null];
    const steps=[{state:stacks.slice(),cursor:null}];
    for (const [from,to] of [[2,4],[0,5],[1,6]]) {
        const cursor=stacks[from];
        if (!cursor) continue;
        stacks[from]=null;
        steps.push({click:from,state:stacks.slice(),cursor});
        stacks[to]=cursor;
        if (to===6) stacks[7]=result;
        steps.push({click:to,state:stacks.slice(),cursor:null});
    }
    stacks.fill(null);
    steps.push({click:7,state:stacks.slice(),cursor:result});
    stacks[3]=result;
    steps.push({click:3,state:stacks,cursor:null});
    return steps;
}

// These two functions also run in the browser. Record the actual
// coordinates and inventory slot mapping, not just the expected stacks.
export function smithView(menu,armor) {
    if (!menu) return null;
    const take=(number,player)=>{
        const found=menu.slots.filter(s=>s.player===player && (player?s.slot:s.index)===number);
        if (found.length!==1) throw Error("Missing or ambiguous smithing slot "+number);
        return found[0];
    };
    const slots=armor===null ? [27,28,29,30].map(n=>take(n,true)).concat([0,1,2,3].map(n=>take(n,false))) :
        [take(30,true),take(39-armor,true)];
    return {slots,cursor:menu.carried};
}

export function smithState(view,step) {
    const match=(a,b)=>b===null ? a===null : a?.id===b.id && a.count===1 && a.flag===b.flag;
    return view?.slots?.length===step.state.length && match(view.cursor,step.cursor) &&
        step.state.every((s,i)=>match(view.slots[i]?.stack,s));
}

function checkTrace(s,stage,trace) {
    const steps=smithSteps(s,stage),forge=stage==="forge",part=parts.indexOf(s.slot);
    const slots=forge ? [27,28,29,30] : [30,39-part];
    if (!Array.isArray(trace) || trace.length!==steps.length) return false;
    return trace.every((view,i)=>{
        if (!smithState(view,steps[i])) return false;
        const seen=new Set(),points=new Set();
        return view.slots.every(({slot,player,index,point},j)=>{
            const first=trace[0].slots[j];
            if (!Number.isSafeInteger(index) || index<0 || seen.has(index) || index!==first.index ||
                !Array.isArray(point) || point.length!==2 || !point.every(v=>Number.isInteger(v) && v>=0) ||
                !same(point,first.point) || points.has(point.join())) return false;
            seen.add(index);
            points.add(point.join());
            return j<slots.length ? player===true && slot===slots[j] && (forge || j===0 || index===5+part) :
                player===false && index===j-slots.length;
        });
    });
}

export function smithQueries(s,table,stage) {
    const checks=[],counts=[];
    const add=(q,n)=>{checks.push(q);counts.push(n);};
    const items=(slot,id,n)=>add("items entity @s "+slot+" "+id,n);
    const armor="armor."+s.slot,ready=stage==="initial",equipped=stage==="equipped" || stage==="restored";
    const flag=s.flag ? "[minecraft:custom_data~{"+JSON.stringify(s.flag)+":1b}]" : "";
    add("entity @s[gamemode=survival]",1);
    add("block "+table.join(" ")+" "+station,true);
    for (const [i,id] of ingredients(s).entries()) {
        items("inventory."+(18+i),ready && id ? id : "*",ready && id ? 1 : 0);
        if (id && id!==s.output) items("container.*",id,ready?1:0);
    }
    items("inventory.21",ready || equipped ? "*" : s.output+flag,ready || equipped ? 0 : 1);
    items(armor,equipped?s.output+flag:"*",equipped?1:0);
    items("container.*",s.output,ready ? +(s.output===s.base) : +!equipped);
    if (flag) items("container.*",s.output+flag,+(!ready && !equipped));
    return {checks,counts};
}

function checked(record,expected) {
    const {checks,counts}=expected;
    return same(record?.checks,checks) && record.replies?.length===counts.length && counts.every((n,i)=>
        typeof record.replies[i]==="string" && record.replies[i].endsWith("[CHAT] Test "+
            (!n ? "failed" : n===true ? "passed" : "passed. Count: "+n)));
}

const stages=["initial","crafted","equipped","restored","removed"];
export function smithingEvidence(spec,r) {
    try {
        const s=readSmithing(spec),[x,y,z]=r.platform,table=[x,y,z-1];
        return r.platform.length===3 && r.platform.every(Number.isSafeInteger) && same(r.hit?.target,table) &&
            r.screen==="SmithingScreen" && r.disconnected===true && r.reopened===true && !!r.world?.trim() &&
            ["forge","equip","remove"].every(stage=>checkTrace(s,stage,r[stage])) &&
            stages.every(stage=>checked(r[stage],smithQueries(s,table,stage))) &&
            r.view==="THIRD_PERSON_BACK" && r.restoredView===r.view && r.finalView==="FIRST_PERSON";
    } catch {return false;}
}

async function recordMoves(driver,s,r,stage) {
    const {click,waitEv,screen,key,shot,inWorld,sleep}=driver;
    const forge=stage==="forge",armor=forge ? null : parts.indexOf(s.slot);
    if (!forge) {
        await key("e","KeyE",69);
        await waitEv("("+screen+")==='InventoryScreen'",25000,"equipment inventory");
        await sleep(400);
    }
    const mode=s.flag ? "'customFlag',undefined,"+JSON.stringify(s.flag) : "'slots'";
    const read="("+smithView+")(("+screenProbe+")("+mode+"),"+armor+")";
    const trace=r[stage]=[],steps=smithSteps(s,stage);
    for (const [i,step] of steps.entries()) {
        if (i) {
            const slot=trace.at(-1).slots[step.click];
            await click(...slot.point,slot.index);
        }
        const test="((v)=>("+smithState+")(v,"+JSON.stringify(step)+") && v)("+read+")";
        trace.push(await waitEv(test,25000,"smithing "+stage+" "+i));
        if (forge && i===steps.length-3) {
            await driver.move(...trace.at(-1).slots[7].point);
            await sleep(550);
            await shot("smith-preview");
        }
        if (!forge && stage==="remove" && i===0) await shot("smith-inventory-restored");
    }
    await sleep(450);
    await shot("smith-"+stage);
    await key("Escape","Escape",27);
    await waitEv(inWorld,30000,"close "+stage);
}

async function photograph(driver,label) {
    const {chat,waitEv,key,sleep,shot}=driver;
    const view="("+playerView+")().view";
    const confirm=v=>waitEv("((v)=>v==="+JSON.stringify(v)+" && v)("+view+")",20000,v);
    await confirm("FIRST_PERSON");
    await chat("/tp @s ~ ~ ~ 0 0");
    await waitEv("Math.abs(EaglerMods.getState().player.pitch)<1",20000,"level equipment view");
    await key("F5","F5",116);
    const result=await confirm("THIRD_PERSON_BACK");
    await sleep(1250);
    await shot("smith-"+label);
    for (const v of ["THIRD_PERSON_FRONT","FIRST_PERSON"]) {
        await key("F5","F5",116);
        await confirm(v);
    }
    return result;
}

export async function runSmithing(driver,s,r) {
    const {chat,ask,query,key,waitEv,screen,press,shot}=driver;
    await preparePlatform(driver,r);
    const [x,y,z]=r.platform,table=[x,y,z-1];
    const verify=async stage=>{
        const plan=smithQueries(s,table,stage);
        const record=r[stage]={checks:plan.checks,replies:await query(plan.checks)};
        if (!checked(record,plan)) throw Error("Smithing accounting differs at "+stage);
    };
    await key("9","Digit9",57);
    if (await ask("items entity @s weapon.mainhand *")) throw Error("Need an empty hand for smithing");
    for (const [i,id] of ingredients(s).entries()) {
        if (!id) continue;
        const slot="inventory."+(18+i);
        if (await ask("items entity @s "+slot+" *")) throw Error("Smithing input slot is occupied");
        await chat("/item replace entity @s "+slot+" with "+id);
    }
    await chat("/setblock "+table.join(" ")+" "+station);
    await waitForClient(table,station,waitEv);
    await verify("initial");
    r.hit=await aimAtShape(driver,r.platform,table);
    await press("right",0);
    r.screen=await waitEv("((s)=>s==='SmithingScreen' && s)("+screen+")",25000,"smithing table");
    await recordMoves(driver,s,r,"forge");
    await verify("crafted");
    await recordMoves(driver,s,r,"equip");
    await verify("equipped");
    r.view=await photograph(driver,"worn");
    await reopenWorld({...driver,shot:k=>shot("smith-"+k)},r);
    await verify("restored");
    r.restoredView=await photograph(driver,"restored");
    await recordMoves(driver,s,r,"remove");
    await verify("removed");
    r.finalView=await driver.ev("("+playerView+")().view");
    if (!smithingEvidence(s,r)) throw Error("Incomplete smithing evidence");
}
