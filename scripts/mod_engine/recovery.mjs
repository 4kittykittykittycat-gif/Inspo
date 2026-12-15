import {cutEvent} from "./harvest.mjs";
import {preparePlatform,selectedComponents} from "./menus.mjs";
import {orbState} from "./orbs.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";
import {selectInput,waitForClient} from "./workbench.mjs";

const tool="minecraft:diamond_pickaxe",wear="minecraft:damage",ench="minecraft:enchantments";
const totem="minecraft:totem_of_undying";
const checks=["repair","inventoryTotem","voidReturn"];

export function readRecovery(data) {
    if (!data || !checks.some(k=>data[k]===true) || Object.entries(data).some(([k,v])=>
        k==="fallFlag" ? !data.voidReturn || typeof v!=="string" || !/^[A-Za-z_]\w{0,38}(?:\.[A-Za-z_]\w{0,38}){1,3}$/.test(v) :
        k==="startY" ? !data.voidReturn || !Number.isInteger(v) || v< -54 || v>220 :
            !checks.includes(k) || v!==true))
        throw Error("Expected survival recovery trials");
    return data;
}

// Only the server observer emits this line, at most every other tick.
export function extreme(line) {
    const m=line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_EXTREME (\d+) (-?\d+) (-?\d+) (-?\d+) (\d+(?:\.\d+)?) (true|false)$/);
    if (!m) return;
    const [tick,x,y,z,health]=m.slice(1,6).map(Number);
    if (![tick,x,y,z].every(Number.isSafeInteger) || !Number.isFinite(health) || (y>=-64&&y<=319&&health>2))
        throw Error("Invalid server observation");
    return {tick,x,y,z,health,ground:m[6]==="true"};
}

// A totem can trigger regeneration before the next periodic sample.
// Capture both damage events, including their order, amounts and health.
export function playerDamage(line) {
    const m=line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_PLAYER_DAMAGE (\d+) (-?\d+) (-?\d+) (-?\d+) (\d+(?:\.\d+)?) (true|false) (\d+(?:\.\d+)?) (\d+(?:\.\d+)?) (true|false)$/);
    if (!m) return;
    const [tick,x,y,z,health]=m.slice(1,6).map(Number);
    return {tick,x,y,z,health,ground:m[6]==="true",base:Number(m[7]),taken:Number(m[8]),blocked:m[9]==="true"};
}

function events(log,start) {
    return log.slice(start).map(extreme).filter(Boolean);
}

function playerHealth(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    return player && r.invokeVirtual(player,"getHealth","()F",[]);
}

function itemCheck(damage) {
    return "items entity @s weapon.mainhand "+tool+"["+wear+"="+damage+","+ench+'={"minecraft:mending":1}]';
}

export function mendState(row,damage,xp) {
    const c=row?.held?.components;
    return row?.held?.item===tool && c?.[wear]===String(damage) &&
        /minecraft:mending\b[^]*=>1/.test(c?.[ench]) && row.itemCheck===itemCheck(damage) &&
        row.serverItem===true && row.serverXp===true && row.bar?.xp===xp && row.bar.level===0 &&
        Math.abs(row.bar.progress-xp/7)<.00001;
}

async function wearState(driver,platform,damage,xp,row) {
    const {ask,ev,waitEv}=driver;
    row.itemCheck=itemCheck(damage);
    row.serverItem=await ask(row.itemCheck);
    row.serverXp=await ask("entity @s[gamemode=survival,nbt={XpLevel:0,XpTotal:"+xp+"}]");
    const held="("+selectedComponents+")("+JSON.stringify([wear,ench])+")";
    row.held=await ev(held);
    const bar="("+orbState+")(["+platform+"])";
    row.bar=await ev(bar);
    if (!row.serverItem || !row.serverXp) throw Error("Server wear or XP did not match "+damage+"/"+xp);
    // Inspect the client independently after inventory and XP packets arrive.
    if (!mendState(row,damage,xp)) {
        row.held=await waitEv('((v)=>v?.components?.["minecraft:damage"]==="'+damage+'"&&v)('+held+')',
            10000,"held tool wear "+damage);
        row.bar=await waitEv("((v)=>v?.xp==="+xp+"&&v)("+bar+")",10000,"experience after repair");
        if (!mendState(row,damage,xp)) throw Error("Client wear or experience mismatch");
    }
}

export function repairEvidence(r,at) {
    const pose=(p,low)=>p?.side==="server" && p.type==="POSE" && p.dimension==="minecraft:overworld" &&
        p.item===tool && p.shift===low && p.crouch===low && Array.isArray(p.at) && p.at.length===3 &&
        p.at.every((v,i)=>v===at[i]);
    return r?.empty===true && pose(r.plain,false) && pose(r.shift,true) && r.shift.tick>r.plain.tick &&
        mendState(r.before,10,5) && mendState(r.control,10,5) && mendState(r.after,6,3);
}

async function repairInHand(driver,at,row) {
    const {ask,chat,chord,press,waitLog,shot,sleep,log}=driver;
    row.empty=await ask("entity @s[gamemode=survival,nbt={XpLevel:0,XpTotal:0}]");
    if (!row.empty) throw Error("Expected zero starting experience");
    await chat("/experience add @s 5 points");
    await selectInput(driver,tool,'[minecraft:damage=10,minecraft:enchantments={"minecraft:mending":1}]');
    await wearState(driver,at,10,5,row.before={});
    const use=async (name,shift)=>{
        const first=log.length;
        const i=await waitLog(/WEBCRAFT_POSE /,30000,"pose before repair",first);
        const p=row[name]=cutEvent(log[i]);
        if (p?.shift!==shift || p.crouch!==shift || p.item!==tool) throw Error("Wrong repair pose");
        await press("right",80);
        await sleep(850);
    };
    await use("plain",false);
    await wearState(driver,at,10,5,row.control={});
    await shot("repair-control");
    await chord(["Shift"],()=>use("shift",true));
    await wearState(driver,at,6,3,row.after={});
    await shot("repair-used");
    if (!repairEvidence(row,at)) throw Error("Incomplete repair trial");
}

function ordered(samples) {
    return Array.isArray(samples) && samples.length>0 && samples.every((p,i)=>
        p && Number.isSafeInteger(p.tick) && p.tick>=0 && (!i || p.tick>samples[i-1].tick) &&
        [p.x,p.y,p.z].every(Number.isInteger) && Number.isFinite(p.health) && p.health>0 && p.health<=20 &&
        typeof p.ground==="boolean");
}

function near(p,[x,y,z]) {
    return !!p && p.x===x && p.z===z && p.y===y && p.ground===true;
}

export function totemEvidence(row,at) {
    const hit=(i,amount,health)=>{
        const p=row.samples[i];
        return near(p,at) && p.base===amount && p.taken===amount && p.blocked===false && p.health===health;
    };
    const pack=row?.inventory;
    const marked=pack?.slots?.filter(s=>s.stack?.id===totem);
    return row?.empty===true && row.inStorage===true && row.noHands===true &&
        pack?.carried===null && marked?.length===1 && marked[0].index===9 && marked[0].stack.count===1 &&
        row.unhurt===20 && row.wounded===14 && row.kept===true && row.noEffects===true &&
        ordered(row.samples) && row.samples.length===2 && hit(0,6,14) && hit(1,40,1) &&
        row.survived===true && row.remaining===0 && row.regeneration===true && row.absorption===true &&
        Number.isFinite(row.health) && row.health>=1 && row.health<14;
}

async function inventoryTotem(driver,at,row) {
    const {ask,chat,ev,key,log,waitEv,inWorld,screen,shot,count,sleep}=driver;
    const hp="("+playerHealth+")()";
    const storage="items entity @s inventory.0 "+totem;
    const total=()=>count("entity @s container.* "+totem);
    const effect=id=>ask('data entity @s active_effects[{id:"minecraft:'+id+'"}]');
    row.empty=!await total() && !await ask("items entity @s inventory.0 *");
    if (!row.empty) throw Error("Expected unused storage slot and no totems");
    await chat("/item replace entity @s inventory.0 with "+totem);
    row.inStorage=await ask(storage);
    row.noHands=!await ask("items entity @s weapon.mainhand "+totem) &&
        !await ask("items entity @s weapon.offhand "+totem);
    if (!row.inStorage || !row.noHands || await total()!==1) throw Error("Expected one stored totem");
    await key("e","KeyE",69);
    await waitEv("("+screen+")==='InventoryScreen'",30000,"storage check");
    await sleep(400);
    row.inventory=await ev("("+screenProbe+")('slots')");
    await shot("totem-stored");
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"return from storage check");
    row.unhurt=await ev(hp);
    if (row.unhurt!==20 || !await ask("entity @s[gamemode=survival,nbt={Health:20.0f}]"))
        throw Error("Expected full survival health");
    const mark=log.length;
    await chat("/damage @s 6 minecraft:magic");
    row.wounded=await waitEv("((v)=>v===14&&v)("+hp+")",15000,"nonlethal control");
    row.noEffects=!await effect("regeneration") && !await effect("absorption");
    row.kept=await ask(storage) && await ask("entity @s[gamemode=survival,nbt={Health:14.0f}]");
    if (!row.kept || !row.noEffects) throw Error("Unexpected effect or inventory change in control");
    await shot("totem-control");
    await sleep(1200);
    await chat("/damage @s 40 minecraft:generic");
    row.survived=await ask("entity @s[gamemode=survival]");
    row.remaining=await total();
    row.regeneration=await effect("regeneration");
    row.absorption=await effect("absorption");
    row.health=await waitEv("((v)=>v>0&&v<14&&v)("+hp+")",10000,"health after recovery");
    await sleep(500);
    await shot("totem-used");
    row.samples=log.slice(mark).map(playerDamage).filter(Boolean);
    if (!totemEvidence(row,at)) throw Error("Incomplete inventory totem evidence");
}

export function fallEvidence(row,at) {
    if (!Array.isArray(at)||at.length!==3||row?.underfoot!==true||row.replaced!==true||
            row.startHealth!==20||row.survived!==true||row.health!==1||
            !ordered(row.samples)||!Array.isArray(row.path)) return false;
    const [x,y,z]=at;
    const path=row.path;
    if (path.length<6||path.length>1024||!path.every(p=>p&&Number.isFinite(p.y)&&
        Math.abs(p.x-x-.5)<.1&&Math.abs(p.z-z-.5)<.1&&typeof p.ground==="boolean")) return false;
    const low=path.findIndex(p=>p.y< -64 && !p.ground);
    const high=path.findIndex(p=>p.y>319 && !p.ground);
    if (path.some((p,i)=>p.y< -128 || p.y>385 || (p.ground && i>0 && i<path.length-1) ||
            (i>0 && i!==high && p.y>path[i-1].y+.05))) return false;
    if (low<1 || high<=low || !path.slice(high+1).some(p=>p.y<319 && p.y>y+1 && !p.ground) ||
            !path[0].ground || Math.abs(path[0].y-y)>.05 ||
            !path.at(-1).ground || Math.abs(path.at(-1).y-y)>.05) return false;
    const below=row.samples.find(p=>p.x===x&&p.z===z&&p.y< -80&&!p.ground&&p.health===20);
    const above=row.samples.find(p=>p.x===x&&p.z===z&&p.y>319&&!p.ground&&p.health===20);
    const landed=row.samples.find(p=>near(p,at)&&p.health===1);
    return !!below && !!above && !!landed && below.tick<above.tick && above.tick<landed.tick;
}

export function flagEvidence(path,observation) {
    if (!path) return observation===undefined;
    const shots=observation?.replies;
    return observation?.path===path && observation.initial===false && observation.final===false &&
        Array.isArray(shots) && shots.length===2 && shots.every(s=>s==="1b");
}

export async function traceFall(y,flag) {
    const path=[],until=performance.now()+90000;
    let moved=false,requested=0;
    while (path.length<1024 && performance.now()<until) {
        const p=EaglerMods.getState().player;
        if (!p) break;
        const last=path.at(-1);
        if (!last || last.y!==p.y || last.ground!==p.onGround)
            path.push({x:p.x,y:p.y,z:p.z,ground:p.onGround});
        if (p.y<y-1) moved=true;
        // Only request the one configured field, without moving or touching
        // the player. Distinct data replies cannot consume condition replies.
        if (flag && moved && !p.onGround && ((requested===0 && p.y>319) ||
                (requested===1 && p.y<(319+y)/2 && p.y>y+1))) {
            EaglerMods.sendChat("/data get entity @s "+flag);
            requested++;
        }
        if (moved && p.onGround && Math.abs(p.y-y)<.05) break;
        await new Promise(resolve=>requestAnimationFrame(resolve));
    }
    return path;
}

async function returnFromVoid(driver,at,row,flag) {
    const {ev,ask,chat,shot,waitEv,log,sleep}=driver;
    const [x,y,z]=at;
    const hp="("+playerHealth+")()",floor=[x,y-1,z],block=floor.join(" ");
    const pos="entity @s[gamemode=survival,x="+(x+.5)+",y="+y+",z="+(z+.5)+",distance=..0.14";
    row.startHealth=await ev(hp);
    row.underfoot=await ask(pos+",nbt={Health:20.0f}]") && await ask("block "+block+" minecraft:smooth_stone") &&
        await ask("block "+x+" -64 "+z+" minecraft:bedrock");
    if (row.startHealth!==20 || !row.underfoot || await ask("items entity @s container.* "+totem))
        throw Error("Unexpected shaft, health or inventory");
    // Remove the column only in this disposable superflat world. No movement
    // command is issued between the standing control and the final landing.
    await chat("/fill "+x+" -64 "+z+" "+x+" "+(y-2)+" "+z+" minecraft:air");
    if (!await ask("block "+x+" -64 "+z+" minecraft:air")) throw Error("Shaft not open");
    await chat("/tp @s ~ ~ ~ 0 30");
    await waitEv("EaglerMods.getState().player.pitch>29",15000,"view before falling");
    await sleep(800);
    await shot("fall-start");
    let check;
    if (flag) {
        const nbt=flag.split(".").reduceRight((tail,k)=>"{"+k+":"+tail+"}","1b");
        check="entity @s[nbt="+nbt+"]";
        row.flag={path:flag,initial:await ask(check)};
        if (row.flag.initial) throw Error("Fall flag was already set");
    }
    const start=log.length;
    const trace=ev("("+traceFall+")("+y+","+JSON.stringify(flag)+")",95000).then(path=>({path}),error=>({error}));
    await chat("/setblock "+block+" minecraft:air");
    await waitEv("EaglerMods.getState().player.y<"+(y-5),20000,"falling through the opening");
    await chat("/setblock "+block+" minecraft:smooth_stone");
    row.replaced=await ask("block "+block+" minecraft:smooth_stone");
    await waitForClient(floor,"minecraft:smooth_stone",waitEv);
    const result=await trace;
    if (result.error) throw result.error;
    row.path=result.path;
    row.survived=await ask(pos+",nbt={Health:1.0f}]");
    row.health=await ev(hp);
    await sleep(700);
    await shot("fall-returned");
    row.samples=events(log,start);
    if (flag) {
        row.flag.final=await ask(check);
        row.flag.replies=log.slice(start).flatMap(s=>{
            const match=s.match(/\[CHAT\] [^\s]+ has the following entity data: (\d+b)$/);
            return match?[match[1]]:[];
        });
    }
    if (!fallEvidence(row,at)) throw Error("Missing below-world crossing, high return or survival landing");
    if (!flagEvidence(flag,row.flag)) throw Error("Missing server fall state transition");
}

export function recoveryEvidence(spec,r) {
    if (!r?.world || r.disconnected!==true || r.reopened!==true || !r.restored ||
            !Array.isArray(r.platform) || r.platform.length!==3 ||
            !r.platform.every(Number.isSafeInteger) || r.platform[1] !== (spec.startY ?? 220) ||
            r.restored.survival!==true ||
            checks.some(k=>Boolean(spec[k])!==Boolean(r[k]))) return false;
    return (!spec.repair || repairEvidence(r.repair,r.platform) && mendState(r.restored.tool,6,3)) &&
        (!spec.inventoryTotem || totemEvidence(r.inventoryTotem,r.platform) && r.restored.totems===0) &&
        (!spec.voidReturn || fallEvidence(r.voidReturn,r.platform) &&
            flagEvidence(spec.fallFlag,r.voidReturn.flag) && r.restored.onPlatform===true);
}

export async function testRecovery(driver,spec,r) {
    const {ask,chat,count,shot,waitEv,sleep}=driver;
    await preparePlatform({...driver,saveFloor:spec.startY ?? 220},r);
    const at=r.platform;
    if (spec.repair) await repairInHand(driver,at,r.repair={});
    await chat("/gamerule minecraft:natural_health_regeneration false");
    if (spec.inventoryTotem) await inventoryTotem(driver,at,r.inventoryTotem={});
    if (spec.voidReturn) {
        if (spec.inventoryTotem) {
            await chat("/effect clear @s");
            await chat("/effect give @s minecraft:instant_health 1 4 true");
            await waitEv("("+playerHealth+")()===20",10000,"healthy before falling");
            await sleep(800);
        }
        await returnFromVoid(driver,at,r.voidReturn={},spec.fallFlag);
    }
    await reopenWorld({...driver,shot:s=>shot("recovery-"+s)},r);
    const restored=r.restored={survival:await ask("entity @s[gamemode=survival]")};
    if (spec.repair) await wearState(driver,at,6,3,restored.tool={});
    if (spec.inventoryTotem) restored.totems=await count("entity @s container.* "+totem);
    if (spec.voidReturn) restored.onPlatform=await ask("entity @s[x="+(at[0]+.5)+",y="+at[1]+
        ",z="+(at[2]+.5)+",distance=..0.14,nbt={Health:1.0f}]");
    if (!recoveryEvidence(spec,r)) throw Error("Recovery state changed across rejoin");
    await chat("/gamerule minecraft:natural_health_regeneration true");
}
