// Distinct vanilla XP values cannot merge. Observe both the unique client
// entity and the saved per-value map, then require the full survival payout.
import {preparePlatform} from "./menus.mjs";
import {travelLoaded} from "./visits.mjs";
import {reopenWorld} from "./storage.mjs";
import {waitForClient} from "./workbench.mjs";

export const orbPhases=["empty","single","merged","restored","collected"];

export function orbState(center,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",base="net/minecraft/world/entity/";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    if (!level || !player) return null;
    const stat=(key,desc)=>r.getField(player,base+"player/Player",key,desc);
    const list=r.invokeVirtual(level,"entitiesForRendering","()Ljava/lang/Iterable;",[]);
    const it=r.invokeInterface(list,"java/lang/Iterable","iterator","()Ljava/util/Iterator;",[]);
    const step=(name,desc)=>r.invokeInterface(it,"java/util/Iterator",name,desc,[]);
    const orbs=[];
    while (step("hasNext","()Z")) {
        const entity=step("next","()Ljava/lang/Object;");
        if (!r.isInstanceOf(entity,base+"ExperienceOrb")) continue;
        const call=(key,d)=>r.invokeVirtual(entity,key,d,[]);
        const at=["getX","getY","getZ"].map(k=>call(k,"()D"));
        if (Math.hypot(...at.map((n,i)=>n-center[i]))>2) continue;
        orbs.push({at,id:String(call("getStringUUID","()Ljava/lang/String;")),value:call("getValue","()I")});
    }
    return {xp:stat("totalExperience","I"),level:stat("experienceLevel","I"),
        progress:stat("experienceProgress","F"),orbs};
}

export function matchesOrbs(state,phase,center,restoredId) {
    const value={empty:0,single:2,merged:5,restored:5,collected:0}[phase],xp=phase==="collected"?5:0;
    if (!state || value===undefined || state.xp!==xp || state.level!==0 ||
        !Number.isFinite(state.progress) || Math.abs(state.progress-xp/7)>1e-5 ||
        !Array.isArray(state.orbs) || state.orbs.length!==Number(value>0)) return false;
    if (!value) return true;
    const orb=state.orbs[0];
    return orb?.value===value && /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/.test(orb.id) &&
        (phase!=="restored" || restoredId===orb.id) && Array.isArray(orb.at) && orb.at.length===3 &&
        orb.at.every((x,i)=>Number.isFinite(x) && (i===1 ? x>=center[i]-.05 && x<center[i]+2 : Math.abs(x-center[i])<=.51));
}

export function orbQueries([x,y,z],phase) {
    const who="entity @e[type=minecraft:experience_orb,x="+x+",y="+y+",z="+z+",distance=..2";
    const collected=phase==="collected";
    const checks=[who+"]","entity @s[gamemode=survival,nbt={XpLevel:0,XpTotal:"+(collected?5:0)+"}]"];
    if (phase==="merged" || phase==="restored")
        checks.push(who+',nbt={Value:5s,clumpedMap:{"2":1,"3":1}}]');
    if (phase==="single") checks.push(who+",nbt={Value:2s}]");
    return checks;
}

export function orbReplies(replies,phase) {
    const absent=phase==="empty" || phase==="collected";
    return Array.isArray(replies) && replies.length===(absent?2:3) && replies.every((line,i)=>
        i===0 && absent ? /\[CHAT\] Test failed$/.test(line) : /\[CHAT\] Test passed\. Count: 1$/.test(line));
}

export async function collectOrbs(driver,report) {
    const {chat,waitEv,sleep,shot,query,worldMs}=driver;
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform,cell=z+10;
    const center=report.center=[x+.5,y,cell+.5];
    // Far enough from the player to avoid attraction. The glass shaft
    // holds both orbs together without editing their velocity or age.
    await chat("/fill "+[x-1,y-1,cell-1,x+1,y+2,cell+1].join(" ")+" minecraft:glass hollow");
    await waitForClient([x,y-1,cell],"minecraft:glass",waitEv);
    await travelLoaded(driver,x,y,z,8);
    const state="("+orbState+")("+JSON.stringify(center)+")";
    const capture=async phase=>{
        const entry=report[phase]={};
        const id=report.merged?.client?.orbs[0]?.id;
        const match="(v=>("+matchesOrbs+")(v,"+JSON.stringify(phase)+","+JSON.stringify(center)+","+
            JSON.stringify(id??null)+")&&v)("+state+")";
        await waitEv(match,Math.min(60000,worldMs),phase+" client XP state");
        entry.conditions=orbQueries(center,phase);
        entry.replies=await query(entry.conditions);
        if (!orbReplies(entry.replies,phase)) throw Error("Server XP differs at "+phase);
        await sleep(600);
        entry.client=await waitEv(match,15000,phase+" stable XP");
        await shot("orbs-"+phase);
    };
    await capture("empty");
    for (const [value,phase] of [[2,"single"],[3,"merged"]]) {
        await chat("/summon minecraft:experience_orb "+center.join(" ")+" {Value:"+value+"s}");
        await capture(phase);
    }
    await reopenWorld({...driver,shot:s=>shot("orbs-"+s)},report);
    await capture("restored");
    await travelLoaded(driver,x,y,cell,0);
    await capture("collected");
}
