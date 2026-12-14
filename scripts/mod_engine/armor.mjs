import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";

// Survival InventoryMenu exposes the four armor slots in this order.
const parts=["head","chest","legs","feet"];
export function readArmor(data) {
    if (!Array.isArray(data) || !data.length || data.length>parts.length) throw Error("Expected 1 to 4 armor pieces");
    const seen=new Set();
    return data.map(({slot,item,crafted=false,...extra})=>{
        if (!parts.includes(slot) || seen.has(slot) || typeof crafted!=="boolean" ||
            typeof item!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(item) || Object.keys(extra).length)
            throw Error("Invalid armor case");
        seen.add(slot);
        return {slot,item,crafted};
    });
}

function destination(menu,slot) {
    const piece=parts.indexOf(slot);
    const dest=menu.slots.find(s=>s.index===5+piece && s.player && s.slot===39-piece);
    if (!dest || piece<0 || menu.carried) throw Error("Bad armor menu or occupied cursor");
    return dest;
}

export function equipmentPlan(menu,{slot,item},outputSlot) {
    const dest=destination(menu,slot);
    if (dest.stack) throw Error("Armor slot already occupied");
    const from=menu.slots.filter(s=>s.player && s.slot>=0 && s.slot<36 &&
        s.stack?.id===item && s.stack.count===1 && s.slot===outputSlot);
    if (from.length!==1) throw Error("Missing unique inventory input for "+item);
    return {from:from[0],dest};
}

export function wearing(menu,pieces) {
    return pieces.every(({slot,item,source})=>{
        const armor=destination(menu,slot).stack;
        const origin=menu.slots.find(s=>s.player && s.slot===source);
        return origin && !origin.stack && armor?.id===item && armor.count===1;
    });
}

// Confirm both clicks separately. On a busy client multiple CDP events can
// arrive during the same frame, or a packet can change the slot under us.
export async function waitArmorClick(read,sleep,from,dest,pickup) {
    const item=from.stack.id;
    const until=Date.now()+15000;
    do {
        await sleep(150);
        const {slots,carried}=await read();
        const input=slots.find(s=>s.index===from.index);
        const output=slots.find(s=>s.index===dest.index);
        if (!input?.player || input.slot!==from.slot || !output?.player || output.slot!==dest.slot)
            throw Error("Equipment slots changed");
        for (const stack of [input.stack,output.stack,carried])
            if (stack && (stack.id!==item || stack.count!==1)) throw Error("Unexpected stack moving "+item);
        if (!input.stack && (pickup ? carried && !output.stack : !carried && output.stack)) return;
    } while (Date.now()<until);
    throw Error("Timed out "+(pickup?"picking up ":"equipping ")+item);
}

export function armorValue(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    return r.invokeVirtual(player,"getArmorValue","()I",[]);
}

export function inputSlot(piece,recipes,index) {
    if (!piece.crafted) return index+1;
    const made=recipes.filter(r=>r.output===piece.item && !r.error &&
        r.received?.id===piece.item && r.received.count===1 && r.after===r.before+1 &&
        Number.isInteger(r.outputSlot) && r.outputSlot>=9 && r.outputSlot<36);
    if (made.length!==1) throw Error("No unique crafting result for "+piece.item);
    return made[0].outputSlot;
}

// Each server observation starts with an unset score. A failed /attribute
// must not reuse the value saved by a previous successful read.
export async function confirmArmor({chat,ask},pieces,value) {
    if (!Number.isInteger(value) || value<0) throw Error("Invalid client armor");
    for (const {slot,item} of pieces) {
        if (!await ask("items entity @s armor."+slot+" "+item)) throw Error("Server lost armor "+item);
    }
    await chat("/scoreboard players reset @s astraArmor");
    await chat("/execute store result score @s astraArmor run attribute @s minecraft:armor get");
    if (!await ask("score @s astraArmor matches "+value)) throw Error("Server armor differs from client "+value);
    return value;
}

export async function equipArmor(driver,armor,recipes,report) {
    const {ask,chat,click,ev,key,move,screen,shot,sleep,waitEv,inWorld}=driver;
    const value="("+armorValue+")()";
    const menu=()=>ev("("+screenProbe+")('slots')");
    const open=async()=>{
        await key("e","KeyE",69);
        await waitEv(`/InventoryScreen/.test(${screen} || "")`,30000,"equipment inventory");
        await sleep(400);
        return menu();
    };
    const close=async()=>{
        await key("Escape","Escape",27);
        await waitEv(inWorld,30000,"return from equipment");
    };
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival");
    await chat("/scoreboard objectives add astraArmor dummy");
    const pieces=report.pieces=[];
    let previous=report.initial=await confirmArmor(driver,pieces,await ev(value));
    await shot("armor-before");
    for (const [i,piece] of armor.entries()) {
        const {slot,item,crafted}=piece;
        const source=inputSlot(piece,recipes,i);
        const origin=source<9?"hotbar."+source:"inventory."+(source-9);
        if (!crafted) await chat("/item replace entity @s "+origin+" with "+item);
        if (!await ask("items entity @s "+origin+" "+item)) throw Error("No server input for "+item);
        const before=await open();
        const {from,dest}=equipmentPlan(before,piece,source);
        const entry={...piece,source};
        pieces.push(entry);
        await click(...from.point,from.index);
        await waitArmorClick(menu,sleep,from,dest,true);
        await click(...dest.point,dest.index);
        await waitArmorClick(menu,sleep,from,dest,false);
        if (!wearing(await menu(),pieces)) throw Error("Inventory transfer failed for "+slot);
        await move(...dest.point);
        await sleep(550);
        await shot("armor-"+slot);
        await close();
        if (await ask("items entity @s "+origin+" *")) throw Error("Server still has equipment input");
        const current=await waitEv(`(a=>a>${previous} && a)(${value})`,30000,"armor increase for "+item);
        entry.armor=await confirmArmor(driver,pieces,current);
        previous=current;
    }
    await shot("armor-equipped");
    await reopenWorld(driver,report);
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Lost survival");
    await waitEv(value+"==="+previous,30000,"restored armor");
    report.restored=await confirmArmor(driver,pieces,await ev(value));
    if (report.restored!==previous) throw Error("Armor changed on rejoin");
    if (!wearing(await open(),pieces)) throw Error("Lost equipped items on rejoin");
    await shot("armor-restored");
    await close();
    await shot("armor-hud");
}
