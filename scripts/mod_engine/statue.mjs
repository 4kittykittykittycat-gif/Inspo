// Edit a vanilla stand with a mod's real screen. Verify visible arms and
// ownership of one hand item on the client and integrated server.
import {isDeepStrictEqual as same} from "node:util";
import {entityProbe,validateAnimal} from "./animals.mjs";
import {cutEvent} from "./harvest.mjs";
import {preparePlatform} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,alignCamera,selectInput} from "./workbench.mjs";

const stand="minecraft:armor_stand";
export const statuePhases=["placed","changed","equipped","restored","taken","reset"];

export function readStatue(spec) {
    const name=s=>typeof s==="string" && /^[A-Za-z_$][\w$]{0,90}$/.test(s);
    if (!spec || Object.keys(spec).length!==7 || ![spec.start,spec.style,spec.widget].every(name) ||
        spec.start===spec.style || typeof spec.label!=="string" || !spec.label.trim() ||
        !Number.isInteger(spec.total) || spec.total<2 || spec.total>7 ||
        !Number.isInteger(spec.tab) || spec.tab<0 || spec.tab>=spec.total ||
        typeof spec.item!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(spec.item) || spec.item===stand)
        throw Error("Invalid statue case");
    return spec;
}

// Use the center of a tab in the 210 by 188 GUI. Tabs are 32 by 26
// with a one-unit gap. Scale independently on each axis like screenProbe.
export function styleTab(spec,screen) {
    const {width:w,height:h}=screen;
    if (![w,h].every(Number.isSafeInteger) || w<274 || h<188 || screen.name!==spec.start)
        throw Error("Unexpected initial editor");
    const x=Math.floor((w-210)/2)-16;
    const y=Math.floor((h-188)/2)+Math.floor((189-spec.total*27)/2)+27*spec.tab+13;
    return [Math.round(x*1024/w),Math.round(y*768/h)];
}

export function armsButton(spec,menu) {
    const buttons=menu.buttons.filter(b=>b.active===true && b.name===spec.widget && b.label===spec.label);
    const p=buttons[0]?.point;
    if (buttons.length!==1 || !Array.isArray(p) || p.length!==2 ||
        !p.every((v,i)=>Number.isSafeInteger(v) && v>0 && v<(i?768:1024)))
        throw Error("Missing or ambiguous arm control");
    return p;
}

function crouched(p,platform) {
    return p?.type==="POSE" && p.side==="server" && p.dimension==="minecraft:overworld" &&
        p.item==="minecraft:air" && p.shift===true && p.crouch===true && same(p.at,platform) &&
        Number.isSafeInteger(p.tick) && p.tick>0;
}

export function statueState(spec,platform,phase,entity,first) {
    validateAnimal(entity,first);
    const [x,y,z]=platform,arms=phase!=="placed" && phase!=="reset";
    const equipped=phase==="equipped" || phase==="restored";
    const returned=phase==="taken" || phase==="reset";
    if (!statuePhases.includes(phase) || entity.id!==stand || !entity.targeted || entity.arms!==arms ||
        !same(entity.hand,equipped?{id:spec.item,count:1}:null) ||
        !Array.isArray(entity.position) || entity.position.length!==3 ||
        ![x+.5,y,z+2.5].every((n,i)=>Math.abs(n-entity.position[i])<.08)) throw Error("Wrong stand state at "+phase);
    const checks=["entity @s[gamemode=survival]","entity @e[type="+stand+",distance=..4]",
        "data entity "+entity.uuid+" {ShowArms:"+(arms?"1b":"0b")+"}",
        "items entity "+entity.uuid+" weapon.mainhand "+(equipped?spec.item:"*"),
        "items entity @s container.* "+spec.item,"items entity @s container.* "+stand];
    return {checks,counts:[1,1,1,+equipped,+returned,0]};
}

function answered(expected,row) {
    return same(row.checks,expected.checks) && Array.isArray(row.replies) &&
        expected.counts.length===row.replies.length && expected.counts.every((n,i)=>
            row.replies[i]?.endsWith("[CHAT] Test "+(n?"passed. Count: "+n:"failed")));
}

export function statueEvidence(spec,r) {
    try {
        if (r.empty!==true || r.held!==true || r.returned!==true || r.paid!==true ||
            !r.world?.trim() || r.disconnected!==true || r.reopened!==true || r.handItem!==true ||
            !Array.isArray(r.platform) || r.platform.length!==3 || !r.platform.every(Number.isSafeInteger))
            return false;
        const [x,y,z]=r.platform;
        if (r.hit?.face!=="UP" || !same(r.hit.target,[x,y-1,z+2])) return false;
        for (const key of ["change","undo"]) {
            const m=r[key];
            if (!crouched(m.pose,r.platform) || m.style.name!==spec.style ||
                !same(m.clicked,armsButton(spec,m.controls)) ||
                m.style.width!==m.controls.width || m.style.height!==m.controls.height) return false;
            if (key==="change" || m.initial.name!==spec.style) {
                if (!same(m.tab,styleTab(spec,m.initial))) return false;
            } else if (m.tab || !same(m.initial,m.style)) return false;
        }
        return statuePhases.every(k=>answered(statueState(spec,r.platform,k,r[k].entity,r.placed.entity),r[k]));
    } catch { return false; }
}

export async function runStatue(driver,spec,r) {
    const {ev,waitEv,waitLog,query,ask,key,click,chord,shot,press,log,sleep,count}=driver;
    await preparePlatform({...driver,saveFloor:208},r);
    const [x,y,z]=r.platform,center=[x+.5,y,z+2.5];
    const probe="("+entityProbe+")("+JSON.stringify(stand)+","+JSON.stringify(center)+
        ",undefined,false,false,undefined,false,false,true)";
    const total=id=>count("entity @s container.* "+id);
    r.empty=!await ask("entity @e[type="+stand+",distance=..4]") && !await ev(probe) &&
        !await ask("items entity @s hotbar.6 *") && await total(stand)===0 && await total(spec.item)===0;
    if (!r.empty) throw Error("Statue trial needs an empty floor and unused inputs");
    await selectInput(driver,stand);
    r.held=await total(stand)===1;
    if (!r.held) throw Error("Expected one stand");
    r.hit=await aim(driver,r.platform,0,39,[x,y-1,z+2]);
    await press("right",80);
    await waitEv(probe,20000,"placed armor stand");
    r.paid=await total(stand)===0;
    if (!r.paid) throw Error("Expected stand consumption");
    const state=async phase=>{
        await alignCamera(driver,r.platform,0,16);
        const arms=phase!=="placed" && phase!=="reset",item=phase==="equipped" || phase==="restored";
        const v=r[phase]={};
        v.entity=await waitEv("((m)=>m?.targeted && m.arms==="+arms+" && !!m.hand==="+item+" && m)("+
            probe+")",25000,phase+" stand");
        const checks=statueState(spec,r.platform,phase,v.entity,r.placed.entity);
        v.checks=checks.checks;
        v.replies=await query(v.checks);
        if (!answered(checks,v)) throw Error("Server stand mismatch "+phase);
        await key("F1","F1",112);
        try {
            await sleep(550);
            await shot("statue-"+phase);
        } finally {await key("F1","F1",112);}
    };
    const summary="("+screenProbe+")('summary')";
    const edit=async name=>{
        const s=r[name]={};
        await chord(["Shift"],async()=>{
            const mark=log.length;
            const at=await waitLog(/WEBCRAFT_POSE minecraft:overworld \d+ minecraft:air -?\d+ -?\d+ -?\d+ true true$/,
                22000,"crouched empty hand",mark);
            s.pose=cutEvent(log[at]);
            if (!crouched(s.pose,r.platform)) throw Error("Stand requires an empty hand and crouch");
            await waitEv(probe+"?.targeted",12000,"stand under crouched cursor");
            await press("right",90);
            s.initial=await waitEv(summary,25000,"armor stand editor");
        });
        await waitEv("!document.pointerLockElement",15000,"editor focus");
        await shot("statue-"+name+"-open");
        if (name==="change" || s.initial.name!==spec.style) {
            s.tab=styleTab(spec,s.initial);
            await click(...s.tab);
        }
        s.style=await waitEv("((v)=>v?.name==="+JSON.stringify(spec.style)+" && v)("+summary+")",20000,"style screen");
        s.controls=await ev("("+screenProbe+")('widgets')");
        s.clicked=armsButton(spec,s.controls);
        await sleep(450);
        await shot("statue-"+name+"-style");
        await click(...s.clicked);
        await sleep(700);
        await shot("statue-"+name+"-toggled");
        await key("Escape","Escape",27);
        await waitEv(driver.inWorld,20000,"return from stand editor");
    };
    await state("placed");
    await edit("change");
    await state("changed");
    await selectInput(driver,spec.item);
    r.handItem=await total(spec.item)===1;
    if (!r.handItem) throw Error("Expected one display item");
    await press("right",90);
    await state("equipped");
    await reopenWorld({...driver,shot:n=>shot("statue-"+n)},r);
    await key("7","Digit7",55);
    if (await ask("items entity @s weapon.mainhand *")) throw Error("Expected empty hand after reload");
    await state("restored");
    await press("right",90);
    await state("taken");
    r.returned=await ask("items entity @s weapon.mainhand "+spec.item);
    if (!r.returned) throw Error("Hand item not recovered");
    await key("9","Digit9",57);
    if (await ask("items entity @s weapon.mainhand *")) throw Error("Expected empty hand for reset");
    await edit("undo");
    await state("reset");
    if (!statueEvidence(spec,r)) throw Error("Incomplete statue evidence");
}
