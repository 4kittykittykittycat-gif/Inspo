import {preparePlatform} from "./menus.mjs";
import {aim,waitForClient} from "./workbench.mjs";
import {reopenWorld} from "./storage.mjs";
import {blockData} from "./face_storage.mjs";

// Fixtures provide the initial objects only. Mounting, moving and
// dismounting use player input, with observations in both realms.
export function readHandling(data) {
    const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
    if (!Array.isArray(data) || !data.length) throw Error("Expected handling cases");
    for (const {block,vehicle,item,count,...extra} of data) {
        const seat=vehicle!==undefined;
        if (!id(block) || Object.keys(extra).length || (seat
            ? !id(vehicle) || item!==undefined || count!==undefined
            : !id(item) || item===block || !Number.isInteger(count) || count<1 || count>64))
            throw Error("Expected a seat and vehicle or a container and stack");
    }
    return data;
}

export function playerView(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",entity="net/minecraft/world/entity/";
    const game=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(game,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    const options=r.getField(game,mc,"options","Lnet/minecraft/client/Options;");
    const camera=r.invokeVirtual(options,"getCameraType","()Lnet/minecraft/client/CameraType;",[]);
    const view=String(r.invokeVirtual(camera,"name","()Ljava/lang/String;",[]));
    const obj=r.invokeVirtual(player,"getVehicle","()L"+entity+"Entity;",[]);
    if (!obj) return {view};
    const type=r.invokeVirtual(obj,"getType","()L"+entity+"EntityType;",[]);
    const key=r.invokeStatic(entity+"EntityType","getKey","(L"+entity+"EntityType;)Lnet/minecraft/resources/Identifier;",[type]);
    return {view,id:String(r.invokeVirtual(key,"toString","()Ljava/lang/String;",[])),
        uuid:String(r.invokeVirtual(obj,"getStringUUID","()Ljava/lang/String;",[])),
        at:["getX","getY","getZ"].map(n=>r.invokeVirtual(obj,n,"()D",[]))};
}

export function seated(mount,vehicle,[x,y,z]) {
    return mount?.id===vehicle && /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/.test(mount.uuid) &&
        Array.isArray(mount.at) && mount.at.length===3 && mount.at.every(Number.isFinite) &&
        Math.hypot(mount.at[0]-x-.5,mount.at[2]-z-.5)<.51 && Math.abs(mount.at[1]-y)<1;
}

const view="("+playerView+")()";
async function frontView({key,shot,waitEv,sleep},prefix) {
    await waitEv(view+'.view==="FIRST_PERSON"',10000,"first person");
    for (const name of ["THIRD_PERSON_BACK","THIRD_PERSON_FRONT","FIRST_PERSON"]) {
        await key("F5","F5",116);
        await waitEv(view+".view==="+JSON.stringify(name),20000,"switch to "+name);
        if (name==="THIRD_PERSON_FRONT") {
            await sleep(1200);
            await shot(prefix+"-front");
        }
    }
}

async function seat(driver,row,label) {
    const {ask,press,key,ev,waitEv,shot}=driver;
    const {source,vehicle}=row;
    const nearby="entity @e[type="+vehicle+",distance=..4]";
    if ((await ev(view)).id || await ask(nearby)) throw Error("Mount slot already occupied");
    row.hit=await aim(driver,row.platform,0,47,source);
    if (row.hit.face!=="UP") throw Error("Missed seat surface");
    await press("right",90);
    row.mounted=await waitEv("(m=>m.id && m)("+view+")",30000,"player mount");
    if (!seated(row.mounted,vehicle,source) || !await ask(nearby) || !await ask("entity "+row.mounted.uuid))
        throw Error("Server and client did not confirm the seat");
    await shot(label+"-seated");
    await frontView(driver,label);
    if ((await ev(view)).uuid!==row.mounted.uuid) throw Error("Lost seat during view change");
    await key("Shift","ShiftLeft",16);
    await waitEv("!"+view+".id",20000,"dismount");
    if (await ask("entity "+row.mounted.uuid) || await ask(nearby) ||
        !await ask("block "+source.join(" ")+" "+row.block)) throw Error("Seat did not reset");
    row.dismounted=true;
    await shot(label+"-dismounted");
}

export async function confirmContents(driver,at,spec) {
    const {block,item,count}=spec;
    const pos=at.join(" ");
    await waitForClient(at,block,driver.waitEv);
    if (!await driver.ask("block "+pos+" "+block) || !await driver.ask("entity @s[gamemode=survival]"))
        throw Error("Lost container or survival");
    const slot=await driver.count("block "+pos+" container.0 "+item);
    const total=await driver.count("block "+pos+" container.* "+item);
    const held=await driver.count("entity @s container.* "+item);
    if (slot!==count || total!==count || held) throw Error("Changed or duplicated container contents");
    return {slot,total,held,data:await blockData(driver,at)};
}

async function relocate(driver,row,label) {
    const {chat,ask,press,chord,waitEv,shot}=driver;
    const {platform,source,item,count}=row;
    const [x,y,z]=platform;
    const dest=row.destination=[x,y,z-1];
    const empty=async at=>{
        await waitForClient(at,"minecraft:air",waitEv);
        if (!await ask("block "+at.join(" ")+" minecraft:air")) throw Error("Occupied position "+at);
    };
    await empty(dest);
    await chat("/item replace block "+source.join(" ")+" container.0 with "+item+" "+count);
    row.before=await confirmContents(driver,source,row);
    await aim(driver,platform,0,38,source);
    await shot(label+"-before");
    await chord(["Shift"],async()=>{
        row.pickup=await aim(driver,platform,0,38,source);
        await press("right",90);
    });
    await empty(source);
    await empty(dest);
    await shot(label+"-carried");
    await frontView(driver,label);
    row.place=await aim(driver,platform,180,60,[x,y-1,z-1]);
    if (row.place.face!=="UP") throw Error("Missed new container position");
    await press("right",90);
    await empty(source);
    row.after=await confirmContents(driver,dest,row);
    await shot(label+"-placed");
    await reopenWorld(driver,row);
    await empty(source);
    row.restored=await confirmContents(driver,dest,row);
    await shot(label+"-restored");
}

export async function handlingCases(driver,specs,rows) {
    const {chat,ask,key,waitEv}=driver;
    for (const [i,spec] of specs.entries()) {
        const row={...spec};
        rows.push(row);
        await preparePlatform(driver,row);
        const [x,y,z]=row.platform;
        row.source=[x,y,z+1];
        const pos=row.source.join(" ");
        await key("9","Digit9",57);
        await waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",20000,"empty hotbar slot");
        for (const hand of ["mainhand","offhand"])
            if (await ask("items entity @s weapon."+hand+" *")) throw Error("Occupied "+hand);
        if (!await ask("block "+pos+" minecraft:air")) throw Error("Occupied source");
        await chat("/setblock "+pos+" "+spec.block);
        if (!await ask("block "+pos+" "+spec.block)) throw Error("Missing source");
        await waitForClient(row.source,spec.block,waitEv);
        await (spec.vehicle?seat:relocate)(driver,row,"object-"+(i+1));
        row.ok=true;
    }
}
