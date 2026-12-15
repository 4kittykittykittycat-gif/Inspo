import {preparePlatform} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";

// No mod-specific settings or assets. Use the same vanilla controls when
// comparing packs and keep the original client frames for visual review.
const slots=[
    {slot:1,id:"minecraft:diamond_pickaxe",damage:913},
    {slot:2,id:"minecraft:bread",count:3},
    {slot:3,id:"minecraft:shulker_box",contents:[
        {slot:0,id:"minecraft:lapis_lazuli",count:7},{slot:10,id:"minecraft:apple",count:3}]},
    {slot:4,id:"minecraft:enchanted_book",enchantment:"minecraft:unbreaking"},
    {slot:5,id:"minecraft:dragon_egg"}
];

export function displayInputs(){
    return slots.map(({slot,id,damage=0,count=1,enchantment,contents})=>{
        let suffix="";
        if(damage) suffix="[minecraft:damage="+damage+"]";
        if(enchantment) suffix='[minecraft:stored_enchantments={'+JSON.stringify(enchantment)+':2}]';
        if(contents) suffix="[minecraft:container="+JSON.stringify(contents.map(({slot,id,count})=>({slot,item:{id,count}})))+"]";
        return {slot,id,damage,count,selector:id+suffix};
    });
}

export function inspectHotbar(menu,inputs){
    if (!menu || menu.carried) throw Error("Expected an empty cursor in the player inventory");
    return inputs.map(({slot,id,count,damage})=>{
        const matches=menu.slots.filter(s=>s.player && s.slot===slot);
        const row=matches[0];
        if (matches.length!==1 || row.stack?.id!==id || row.stack.count!==count ||
                row.stack.damage!==damage || !Array.isArray(row.point) || row.point.length!==2 ||
                !row.point.every(Number.isFinite)) throw Error("Unexpected tooltip target "+id);
        return {slot,...row.stack,point:row.point};
    });
}

// Runs inside the page. Only read the client copy, including icon visibility.
export function readEffect(r=globalThis.__minecraftEngineSite.engine.runtime){
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    if(!player) throw Error("Missing effect recipient");
    const effect=r.getStatic("net/minecraft/world/effect/MobEffects","SPEED","Lnet/minecraft/core/Holder;");
    const active=r.invokeVirtual(player,"getEffect","(Lnet/minecraft/core/Holder;)Lnet/minecraft/world/effect/MobEffectInstance;",[effect]);
    if(!active) return null;
    const get=(name,desc)=>r.invokeVirtual(active,name,desc,[]);
    return {ticks:get("getDuration","()I"),amplifier:get("getAmplifier","()I"),icon:!!get("showIcon","()Z")};
}

export function visibleEffect(state,since=null){
    return state?.icon===true && state.amplifier===1 && Number.isInteger(state.ticks) &&
        state.ticks>0 && state.ticks<=2400 && (!since || state.ticks<=since.ticks-40) ? state : null;
}

export async function checkDisplay(driver,report){
    const {ask,chat,chord,count,ev,inWorld,key,move,screen,shot,sleep,waitEv}=driver;
    const inputs=report.inputs=displayInputs();
    const probe="("+readEffect+")()";
    const condition='entity @s[nbt={active_effects:[{id:"minecraft:speed"}]}]';
    const inventory="("+screenProbe+")('station')";
    const confirm=async()=>{
        for(const {slot,selector,count:expected} of inputs)
            if(await count("entity @s hotbar."+slot+" "+selector)!==expected)
                throw Error("Unexpected server stack for "+selector);
    };
    await preparePlatform(driver,report);
    if (await ask(condition) || await ev(probe)) throw Error("Existing speed effect");
    await shot("display-control");
    for(const {slot,selector,count} of inputs)
        await chat("/item replace entity @s hotbar."+slot+" with "+selector+" "+count);
    await confirm();
    await chat("/effect give @s minecraft:speed 120 1");
    if(!await ask(condition)) throw Error("Missing server speed effect");
    const effect=since=>waitEv("("+visibleEffect+")("+probe+","+JSON.stringify(since)+")",30000,"visible Speed II countdown");
    report.first=await effect(null);
    await shot("display-active");
    for(const {slot,id} of inputs) {
        const n=slot+1;
        await key(String(n),"Digit"+n,48+n);
        await waitEv("EaglerMods.getState().player.mainHand==="+JSON.stringify(id),20000,"selecting "+id);
        if (!await ask("items entity @s weapon.mainhand "+id)) throw Error("Wrong held item "+id);
        await shot("held-"+slot);
    }
    report.later=await effect(report.first);
    await shot("display-later");
    await key("e","KeyE",69);
    await waitEv("/InventoryScreen/.test("+screen+"||'')",20000,"tooltip inventory");
    await sleep(600);
    report.targets=inspectHotbar(await ev(inventory),inputs);
    for (const {slot,point} of report.targets){
        await move(...point);
        await sleep(900);
        await shot("tooltip-"+slot);
        await chord(["Shift"],async()=>{
            await sleep(700);
            await shot("shift-"+slot);
        });
    }
    const after=inspectHotbar(await ev(inventory),inputs);
    if(JSON.stringify(report.targets)!==JSON.stringify(after)) throw Error("Inventory changed during hover");
    await key("Escape","Escape",27);
    await waitEv(inWorld,20000,"returning from tooltips");
    await confirm();
    if(!await ask(condition)) throw Error("Speed expired before removal");
    // Item grants can queue recipe toasts over the first HUD captures.
    // Observe again after the tooltips, before the server clears the effect.
    report.final=await effect(report.later);
    await shot("display-before-clear");
    await chat("/effect clear @s minecraft:speed");
    if(await ask(condition)) throw Error("Server effect not cleared");
    await waitEv("("+probe+")===null",20000,"clearing Speed II");
    report.cleared=true;
    await shot("display-cleared");
}
