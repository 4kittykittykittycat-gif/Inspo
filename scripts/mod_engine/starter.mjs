import {screenProbe} from "./screen_probe.mjs";
import {eatFood} from "./crafting.mjs";
import {reopenWorld} from "./storage.mjs";

// Server equipment slots and the corresponding survival inventory menu indices.
const gear={"armor.head":5,"armor.chest":6,"armor.legs":7,"armor.feet":8,"weapon.offhand":45};
const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s) && s!=="minecraft:air";

export function readStarter(spec) {
    if (!spec || Object.keys(spec).length!==4 || !id(spec.food) ||
            !Number.isInteger(spec.quantity) || spec.quantity<2 || spec.quantity>64 ||
            !Number.isInteger(spec.slot) || spec.slot<0 || spec.slot>8 ||
            !spec.equipment || !Object.entries(spec.equipment).some(([k])=>Object.hasOwn(gear,k)) ||
            !Object.entries(spec.equipment).every(([k,v])=>id(v) &&
                (Object.hasOwn(gear,k) || /^hotbar\.[0-8]$/.test(k) && k!=="hotbar."+spec.slot)) ||
            new Set([spec.food,...Object.values(spec.equipment)]).size!==1+Object.keys(spec.equipment).length)
        throw Error("Invalid starting food or equipment");
    return spec;
}

function slots(spec,remaining) {
    const entries=Object.entries(spec.equipment).map(([slot,id])=>
        ({slot,id,count:1,index:gear[slot]??36+Number(slot.at(-1))}));
    return [{slot:"hotbar."+spec.slot,id:spec.food,count:remaining,index:36+spec.slot},...entries];
}

export function equipped(spec,state,remaining) {
    const menu=state?.inventory;
    if (!state?.survival || state.total!==remaining || state.screen!=="InventoryScreen" ||
            !Array.isArray(menu?.slots) || menu.carried!==null) return false;
    return slots(spec,remaining).every(({slot,id,count,index})=>{
        const matches=menu.slots.filter(s=>s.stack?.id===id);
        return state.server?.[slot]===count && matches.length===1 && matches[0].index===index &&
            matches[0].stack.count===count;
    });
}

export function starterEvidence(spec,r) {
    if (!spec || !r || !r.disconnected || !r.reopened || !r.world ||
            r.output!==spec.food || r.remaining!==spec.quantity-1 || !r.selected ||
            !equipped(spec,r.join,spec.quantity) || !equipped(spec,r.restored,r.remaining)) return false;
    const {beforeUse:a,afterUse:b}=r;
    return a?.item===spec.food && b?.item===spec.food && Number.isInteger(a.food) &&
        Number.isInteger(b.food) && a.food>=0 && a.food<=14 && b.food>a.food && b.food<=20 &&
        r.foodBefore===a.food && r.foodAfter===b.food;
}

export async function checkStarter(driver,spec,report) {
    const {ask,key,count,shot,screen,ev,sleep,waitEv,inWorld}=driver;
    const total=()=>count("entity @s container.* "+spec.food);
    const inspect=async(name,remaining)=>{
        const state=report[name]={server:{}};
        state.survival=await ask("entity @s[gamemode=survival]");
        state.total=await total();
        for (const {slot,id} of slots(spec,remaining))
            state.server[slot]=await count("entity @s "+slot+" "+id);
        await key("e","KeyE",69);
        state.screen=await waitEv("("+screen+")==='InventoryScreen'&&("+screen+")",30000,"starting gear");
        await sleep(500);
        state.inventory=await ev("("+screenProbe+")('slots')");
        await shot("starter-"+name);
        if (!equipped(spec,state,remaining)) throw Error("Unexpected starting inventory at "+name);
        await key("Escape","Escape",27);
        await waitEv(inWorld,20000,"closing starting inventory");
    };
    await inspect("join",spec.quantity);
    const keyName=String(spec.slot+1);
    await key(keyName,"Digit"+keyName,49+spec.slot);
    report.output=spec.food;
    await waitEv("EaglerMods.getState().player.selectedHotbarSlot==="+spec.slot,15000,"starting food");
    report.selected=await ask("items entity @s weapon.mainhand "+spec.food);
    if (!report.selected) throw Error("Missing starting food in hand");
    await eatFood(driver,report,"starter",total);
    if (report.remaining!==spec.quantity-1 || !(report.foodAfter>report.foodBefore))
        throw Error("Starting food not consumed");
    await reopenWorld({...driver,shot:s=>shot("starter-"+s)},report);
    await inspect("restored",spec.quantity-1);
    if (!starterEvidence(spec,report)) throw Error("Incomplete starting inventory evidence");
}
