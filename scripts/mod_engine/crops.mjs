// Grow crops by hand. The only changes via command are the soil, the supplied
// inputs and the random tick rule in a disposable world.
import {preparePlatform} from "./menus.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,aimAtShape,selectInput,waitForClient} from "./workbench.mjs";

export function readCrops(input) {
    if (!Array.isArray(input) || input.length<1 || input.length>5)
        throw Error("Expected one to five crop plots");
    const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
    return input.map((plot,i)=>{
        const {soil,seed,block,produce,mature,fertilizer="minecraft:bone_meal",reload=false}=plot||{};
        if (![soil,seed,block,produce,fertilizer].every(id) || soil===block ||
                fertilizer===seed || fertilizer===produce || !Number.isSafeInteger(mature) ||
                mature<1 || mature>31 || typeof reload!=="boolean" ||
                Object.keys(plot).some(k=>!["soil","seed","block","produce","mature","fertilizer","reload"].includes(k)))
            throw Error("Invalid crop plot "+(i+1));
        return {soil,seed,block,produce,mature,fertilizer,reload};
    });
}

// The block ID is checked independently through the registry. Observe the
// displayed age from the client level, never write block state through Java.
export function clientAge(at,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",pos="net/minecraft/core/BlockPos";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const p=r.invokeStatic(pos,"containing","(DDD)L"+pos+";",at);
    const state=r.invokeVirtual(level,"getBlockState","(L"+pos+";)Lnet/minecraft/world/level/block/state/BlockState;",[p]);
    const name=String(r.invokeVirtual(state,"toString","()Ljava/lang/String;",[]));
    const match=name.match(/(?:\[|,)age=(\d+)(?:,|\])/);
    return match && {value:Number(match[1]),name};
}

export async function randomTicks({log,chat,waitLog,worldMs},value) {
    if (value!==undefined && !(Number.isSafeInteger(value) && value>=0)) throw Error("Invalid tick speed");
    const mark=log.length;
    await chat("/gamerule minecraft:random_tick_speed"+(value===undefined?"":" "+value));
    const pattern=/\[CHAT\] Game rule (?:minecraft:)?random_tick_speed is (currently|now) set to (\d+)$/;
    const line=log[await waitLog(pattern,worldMs,"random tick speed",mark)];
    const [,when,n]=line.match(pattern);
    if (value===undefined ? when!=="currently" : when!=="now" || Number(n)!==value)
        throw Error("Unexpected rule acknowledgement "+line);
    return Number(n);
}

export async function ageCheck(driver,at,block,age) {
    const predicate=block+"[age="+age+"]";
    if (!await driver.ask("block "+at.join(" ")+" "+predicate))
        throw Error("Server did not confirm "+predicate);
    await waitForClient(at,block,driver.waitEv);
    return driver.waitEv("((state)=>state?.value==="+age+" && state)(("+clientAge+")("+JSON.stringify(at)+"))",
        30000,"client growth stage "+predicate);
}

export async function growCrops(driver,plots,report) {
    const {ask,chat,count,press,shot,key,sleep,waitEv}=driver;
    await preparePlatform(driver,report);
    const previous=report.randomTicks=await randomTicks(driver);
    if (previous) await randomTicks(driver,0);
    const [x,y,z]=report.platform;
    const total=item=>count("entity @s container.* "+item);
    report.plots=[];
    for (const [i,plot] of plots.entries()) {
        const {soil,seed,block,produce,mature,fertilizer,reload}=plot;
        const px=x+i-Math.floor(plots.length/2);
        const stand=[px,y,z],ground=[px,y-1,z+1],at=[px,y,z+1];
        const prefix="crop-"+(i+1)+"-";
        const result={...plot,at,applications:[]};
        report.plots.push(result);
        if (!await ask("block "+at.join(" ")+" minecraft:air")) throw Error("Occupied crop plot");
        await chat("/setblock "+ground.join(" ")+" "+soil);
        if (!await ask("block "+ground.join(" ")+" "+soil)) throw Error("Wrong soil");
        await waitForClient(ground,soil,waitEv);
        await selectInput(driver,seed);
        result.seedsBefore=await total(seed);
        result.floor=await aim(driver,stand,0,60,ground);
        if (result.floor.face!=="UP") throw Error("Missed soil surface");
        await press("right",90);
        result.planted=await ageCheck(driver,at,block,0);
        result.seedsAfter=await total(seed);
        if (result.seedsAfter!==result.seedsBefore-1) throw Error("Planting did not use one seed");
        await sleep(1200);
        await shot(prefix+"planted");

        // A valid fertilizer can consume an input without advancing a stage.
        // Bound the attempts and require a real change before harvest.
        const supply=Math.min(64,Math.max(16,mature*2));
        await selectInput(driver,fertilizer," "+supply);
        const held=()=>count("entity @s weapon.mainhand "+fertilizer);
        if (await held()!==supply) throw Error("Fertilizer stack not delivered");
        for (let n=supply;n>0;--n) {
            const hit=await aimAtShape(driver,stand,at);
            await press("right",0);
            const left=await held();
            result.applications.push({hit,left});
            if (left!==n-1) throw Error("Wrong fertilizer cost");
            if (await ask("block "+at.join(" ")+" "+block+"[age="+mature+"]")) break;
        }
        result.ripe=await ageCheck(driver,at,block,mature);
        await sleep(1300);
        await shot(prefix+"ripe");
        if (reload) {
            if (driver.sharedSave) {
                await reopenWorld(driver,report);
                const {disconnected,reopened,world}=report;
                Object.assign(result,{disconnected,reopened,world,sharedSave:true});
            } else await reopenWorld({...driver,shot:name=>shot(prefix+name)},result);
            result.restored=await ageCheck(driver,at,block,mature);
            if (await randomTicks(driver)!==0) throw Error("Random growth enabled after rejoin");
        }
        await key("9","Digit9",57);
        await waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",20000,"empty harvest slot");
        if (await ask("items entity @s weapon.mainhand *")) throw Error("Harvest requires an empty hand");
        if (!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival harvest");
        result.before=await total(produce);
        result.harvestHit=await aimAtShape(driver,stand,at);
        if (!result.harvestHit.layers) throw Error("Missing render section at harvest");
        await press("right",90);
        result.replanted=await ageCheck(driver,at,block,0);
        await sleep(1250);
        await shot(prefix+"replanted");
        // Some drops come to rest just beyond the player's pickup radius.
        await chat("/tp @s "+(px+.5)+" "+y+" "+(z+1.5));
        const end=Date.now()+30000;
        do {
            result.after=await total(produce);
            if (result.after>result.before) break;
            await sleep(350);
        } while (Date.now()<end);
        if (result.after<=result.before) throw Error("No "+produce+" collected after harvest");
        result.final=await ageCheck(driver,at,block,0);
        await shot(prefix+"collected");
    }
    if (previous) await randomTicks(driver,previous);
}
