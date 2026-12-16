// Test the outcomes of survival egg clicks in an enclosed, shaded pen.
// Only the adult is a command fixture. All subsequent animals must arise
// from player input, keep their own UUIDs and survive reopening the world.
import {entityProbe,validateAnimal} from "./animals.mjs";
import {preparePlatform} from "./menus.mjs";
import {alignCamera,aim,selectInput,waitForClient} from "./workbench.mjs";
import {reopenWorld} from "./storage.mjs";

const phases=["ready","born","blocked","control","restored"];
const roles=["parent","child","blocked","control"];
const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) && v.length<=90;
export function readHabitat(spec) {
    if (!spec || Object.keys(spec).length!==roles.length || !roles.every(k=>id(spec[k])) ||
        new Set(roles.map(k=>spec[k])).size!==roles.length) throw Error("Expected four distinct mob types");
    return {...spec};
}

export function habitatChecks(spec,egg) {
    return ["entity @s[gamemode=survival]",...roles.map(k=>"entity @e[type="+spec[k]+",distance=..8]"),
        "items entity @s weapon.mainhand "+egg];
}

function replies(lines,born,control,held) {
    const pass=[true,true,born,false,control,held];
    return Array.isArray(lines) && lines.length===pass.length && pass.every((yes,i)=>
        typeof lines[i]==="string" && (yes?/\[CHAT\] Test passed\. Count: 1$/:/\[CHAT\] Test failed$/).test(lines[i]));
}

// One query per transition for total counts. UUID lookups are separate so
// a respawned entity of the correct type cannot substitute for the original.
function snapshot(spec,view,born,control,previous) {
    const seen=new Set();
    for (const k of roles) {
        const list=view?.[k],count=k==="parent" || k==="child"&&born || k==="control"&&control ? 1:0;
        if (!Array.isArray(list) || list.length!==count) return false;
        if (count) {
            const mob=list[0];
            try {validateAnimal(mob,previous?.[k]?.[0]);} catch {return false;}
            if (seen.has(mob.uuid) || mob.id!==spec[k] || mob.baby!==(k==="child") ||
                !Number.isFinite(mob.height) || mob.height<=0) return false;
            seen.add(mob.uuid);
        }
    }
    return !born || view.child[0].height<view.parent[0].height;
}

export function habitatEvidence(spec,r) {
    if (!Array.isArray(r?.platform) || r.platform.length!==3 || !Array.from(r.platform).every(Number.isSafeInteger) ||
        !r.world?.trim?.() || r.disconnected!==true || r.reopened!==true) return false;
    const [x,y,z]=r.platform;
    const floor=[x,y-1,z-1];
    let prev;
    for (const [i,key] of phases.entries()) {
        const s=r[key],born=i>=1,control=i>=3;
        const egg=spec[i<=1?"parent":i===2?"blocked":"control"]+"_spawn_egg";
        if (!s || s.egg!==egg || !replies(s.lines,born,control,i===0) || !snapshot(spec,s.view,born,control,prev))
            return false;
        const here=s.view.parent[0];
        if (i===0 && !here.targeted) return false;
        if (i>0 && i<4 && here.ticks<=prev.parent[0].ticks) return false;
        if (i===2 || i===3) {
            if (!replies(s.before,true,false,true) || s.hit?.face!=="UP" || !s.hit?.layers ||
                !Array.isArray(s.hit.target) || s.hit.target.length!==3 || !floor.every((n,j)=>s.hit.target[j]===n))
                return false;
        }
        if (i===2 && (!Number.isInteger(s.started) || s.started<prev.parent[0].ticks ||
            here.ticks<s.started+20 || !replies(s.immediate,true,false,false))) return false;
        if (i===3 && s.view.child[0].ticks<r.born.view.child[0].ticks+8) return false;
        if (i>=3) for (const k of ["parent","child","control"])
            if (s.confirmed?.[k]!==s.view[k][0].uuid) return false;
        prev=s.view;
    }
    return true;
}

export async function runHabitat(driver,spec,r) {
    const {ask,chat,ev,query,press,waitEv,shot}=driver;
    await preparePlatform({...driver,saveFloor:196},r);
    const [x,y,z]=r.platform,center=[x+.5,y+1,z+.5],rear=[x,y-1,z-1];
    const view="((read,ids,center)=>Object.fromEntries(Object.entries(ids).map(([k,id])=>"+
        "[k,read(id,center,undefined,true,true)])))("+entityProbe+","+JSON.stringify(spec)+","+JSON.stringify(center)+")";
    const sample=(cond,what)=>waitEv("((v)=>("+cond+")&&v)("+view+")",30000,what);
    const verify=async (s,key,born,control,held)=>{
        const lines=s[key]=await query(habitatChecks(spec,s.egg));
        if (!replies(lines,born,control,held)) throw Error("Unexpected habitat counts at "+s.egg+" "+key);
    };
    const confirm=async s=>{
        s.confirmed={};
        for (const k of ["parent","child","control"]) {
            const mob=s.view[k][0];
            validateAnimal(mob);
            if (!await ask("entity "+mob.uuid)) throw Error("Missing server entity "+k);
            s.confirmed[k]=mob.uuid;
        }
    };
    const supply=async (name,kind)=>{
        const s=r[name]={egg:spec[kind]+"_spawn_egg"};
        if (await ask("items entity @s hotbar.6 *")) throw Error("Occupied egg slot");
        await selectInput(driver,s.egg);
        return s;
    };
    await chat("/difficulty normal");
    await chat("/fill "+[x-3,y-1,z-3,x+3,y+3,z+3].join(" ")+" minecraft:glass hollow");
    await chat("/fill "+[x-2,y-1,z-2,x+2,y-1,z+2].join(" ")+" minecraft:smooth_stone");
    await chat("/fill "+[x-3,y+3,z-3,x+3,y+3,z+3].join(" ")+" minecraft:smooth_stone");
    await chat("/fill "+[x-2,y,z+1,x+2,y+2,z+1].join(" ")+" minecraft:glass");
    await chat("/setblock "+[x,y,z+1].join(" ")+" minecraft:oak_fence");
    const slot=[x,y+1,z+1];
    await chat("/setblock "+slot.join(" ")+" minecraft:air");
    await waitForClient([x,y,z+1],"minecraft:oak_fence",waitEv);
    if (await ask("entity @e[type="+spec.parent+",distance=..8]")) throw Error("Occupied adult pen");
    await chat("/summon "+spec.parent+" "+[x+.5,y,z+2.5].join(" ")+" {NoAI:1b,PersistenceRequired:1b}");
    const ready=await supply("ready","parent");
    await alignCamera(driver,r.platform,0,0);
    await verify(ready,"lines",false,false,true);
    ready.view=await sample("v.parent[0]?.targeted","target adult through gap");
    if (!snapshot(spec,ready.view,false,false)) throw Error("Unexpected initial residents");
    await shot("habitat-adult");
    await press("right",80);
    const born=r.born={egg:ready.egg};
    born.view=await sample("v.child.length===1","egg use on adult");
    await verify(born,"lines",true,false,false);
    await chat("/setblock "+slot.join(" ")+" minecraft:glass");
    await waitForClient(slot,"minecraft:glass",waitEv);
    await alignCamera(driver,r.platform,0,23);
    await shot("habitat-offspring");
    for (const k of ["blocked","control"]) {
        const s=await supply(k,k);
        await verify(s,"before",true,false,true);
        s.hit=await aim(driver,r.platform,180,60,rear);
        await press("right",80);
        if (k==="blocked") {
            await verify(s,"immediate",true,false,false);
            s.started=(await ev(view)).parent[0].ticks;
            s.view=await sample("v.parent[0]?.ticks>="+(s.started+20),"settled negative spawn check");
        } else {
            s.view=await sample("v.control.length===1","positive spawn control");
            await confirm(s);
        }
        await verify(s,"lines",true,k==="control",false);
        await shot("habitat-"+k);
    }
    await alignCamera(driver,r.platform,0,23);
    await reopenWorld({...driver,shot:s=>shot("habitat-"+s)},r);
    const restored=r.restored={egg:r.control.egg};
    restored.view=await sample("v.parent.length&&v.child.length&&v.control.length","restored residents");
    await verify(restored,"lines",true,true,false);
    await confirm(restored);
    await shot("habitat-restored");
    if (!habitatEvidence(spec,r)) throw Error("Incomplete habitat observations");
}
