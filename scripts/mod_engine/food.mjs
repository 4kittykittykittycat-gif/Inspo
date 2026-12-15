import {isDeepStrictEqual as same} from "node:util";
import {selectInput} from "./workbench.mjs";

// Start in survival, facing away from usable blocks. The first click after
// closing the inventory can be consumed by the browser grabbing the pointer.
// A fixed wall-clock delay may also be shorter than a full eating animation.
export async function eatFood(driver,report,sequence,total) {
    const {chat,waitEv,click,ev,sleep,shot,press} = driver;
    const hunger = "EaglerMods.getState().player.food";
    const held = `(() => {
        const {gameTime,player:p} = EaglerMods.getState();
        return {gameTime,item:p.mainHand,food:p.food,remaining:p.useItemRemainingTicks,
            using:p.isUsingItem,nutrition:p.mainHandFood?.nutrition,saturation:p.saturation};
    })()`;
    await chat("/tp @s ~ ~ ~ 0 -90");
    await waitEv("EaglerMods.getState().player.pitch < -85",15000,"looking up");
    await click(512,384);
    await sleep(350);
    await chat("/effect give @s minecraft:hunger 12 255 true");
    await waitEv(hunger + " <= 14",20000,"hunger before eating");
    await chat("/effect clear @s minecraft:hunger");
    await sleep(700);
    report.beforeUse = await ev(held);
    report.foodBefore = report.beforeUse.food;
    await shot("hungry-" + sequence);
    await press("right",async () => {
        const end = Date.now()+30000;
        do {
            await sleep(250);
            const current = await ev(held);
            if (current.using && !report.duringUse) {
                report.duringUse = current;
                await shot("eating-" + sequence);
            }
            if (current.food > report.foodBefore || current.item !== report.output) break;
        } while (Date.now()<end);
    });
    report.remaining = await total();
    report.afterUse = await ev(held);
    report.foodAfter = report.afterUse.food;
    await shot("ate-" + sequence);
}

// Test the container, item components and actual food use independently.
// No result item is granted or placed in the world by the test.
export function readMeal(spec) {
    const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
    if (!spec || !id(spec.container) || !id(spec.output) || spec.container===spec.output ||
        Object.keys(spec).some(k=>!["container","output","stew"].includes(k)) ||
        (spec.stew!==undefined && (!id(spec.stew?.effect) || !Number.isSafeInteger(spec.stew.duration) ||
            spec.stew.duration<1 || spec.stew.duration>2147483647 || Object.keys(spec.stew).length!==2)))
        throw Error("Invalid animal meal");
    return spec;
}

// Runs inside the browser after the held slot updates. Read the actual
// effect holders rather than parsing localized names from a tooltip.
export function heldMeal(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    if (!player) return null;
    const call=(o,name,desc,args=[])=>r.invokeVirtual(o,name,desc,args);
    const text=o=>String(call(o,"toString","()Ljava/lang/String;"));
    const stack=call(player,"getMainHandItem","()Lnet/minecraft/world/item/ItemStack;");
    if (call(stack,"isEmpty","()Z")) return null;
    const id=text(call(stack,"getItem","()Lnet/minecraft/world/item/Item;"));
    const count=call(stack,"getCount","()I");
    const type=r.getStatic("net/minecraft/core/component/DataComponents","SUSPICIOUS_STEW_EFFECTS",
        "Lnet/minecraft/core/component/DataComponentType;");
    const stew=call(stack,"get","(Lnet/minecraft/core/component/DataComponentType;)Ljava/lang/Object;",[type]);
    if (!stew) return {id,count};
    const list=call(stew,"effects","()Ljava/util/List;");
    const size=r.invokeInterface(list,"java/util/List","size","()I",[]);
    if (size!==1) throw Error("Expected a single food effect, got "+size);
    const record=r.invokeInterface(list,"java/util/List","get","(I)Ljava/lang/Object;",[0]);
    const holder=call(record,"effect","()Lnet/minecraft/core/Holder;");
    const opt=r.invokeInterface(holder,"net/minecraft/core/Holder","unwrapKey","()Ljava/util/Optional;",[]);
    const key=call(opt,"get","()Ljava/lang/Object;");
    const effect=text(call(key,"identifier","()Lnet/minecraft/resources/Identifier;"));
    return {id,count,stew:{effect,duration:call(record,"duration","()I")}};
}

export function mealPlan(spec,phase) {
    const {container,output,stew}=readMeal(spec);
    const filled=phase==="filled";
    if (!filled && phase!=="ready" && phase!=="returned") throw Error("Unknown meal stage");
    const effects=stew?'[minecraft:suspicious_stew_effects=[{id:"'+stew.effect+'",duration:'+stew.duration+'}]]':"";
    const hand=filled ? output+effects : container;
    return {
        checks:["entity @s[gamemode=survival]","items entity @s weapon.mainhand "+hand,
            "items entity @s container.* "+container,"items entity @s container.* "+output],
        counts:[1,1,+!filled,+filled],
        client:{id:filled?output:container,count:1,...(filled && stew?{stew}:{})}
    };
}

function matchesMeal(row,plan) {
    return same(row?.checks,plan.checks) && same(row?.client,plan.client) &&
        Array.isArray(row?.replies) && row.replies.length===plan.counts.length &&
        plan.counts.every((n,i)=>typeof row.replies[i]==="string" &&
            row.replies[i].endsWith(n?"[CHAT] Test passed. Count: 1":"[CHAT] Test failed"));
}

const mealStages=["ready","filled","returned"];

export function mealEvidence(spec,r) {
    try {
        if (!r || !mealStages.every(k=>matchesMeal(r[k],mealPlan(spec,k)))) return false;
        const {beforeUse:a,duringUse:b,afterUse:c}=r;
        return r.output===spec.output && r.remaining===0 &&
            a.item===spec.output && b.item===spec.output && c.item===spec.container &&
            a.using===false && a.remaining===0 && b.using===true &&
            Number.isInteger(b.remaining) && b.remaining>0 && c.using===false && c.remaining===0 &&
            [a,b,c].every(sample=>Number.isSafeInteger(sample.gameTime)) &&
            a.gameTime<b.gameTime && b.gameTime<c.gameTime &&
            Number.isInteger(a.food) && Number.isInteger(c.food) &&
            a.food>=0 && a.food<=14 && c.food>a.food && c.food<=20 &&
            r.foodBefore===a.food && r.foodAfter===c.food;
    } catch { return false; }
}

export async function collectMeal(driver,spec,aim,sequence,r) {
    const {query,waitEv,press,count,shot}=driver;
    const observe=async phase=>{
        const plan=mealPlan(spec,phase);
        const state=r[phase]={checks:plan.checks,replies:await query(plan.checks)};
        state.client=await waitEv("((m)=>m?.id==="+JSON.stringify(plan.client.id)+" && m)(("+heldMeal+")())",
            20000,"held item after "+phase);
        if (!matchesMeal(state,plan)) throw Error("Animal meal mismatch at "+phase);
    };
    await selectInput(driver,spec.container);
    await observe("ready");
    await aim();
    await press("right",90);
    await observe("filled");
    await shot("filled-"+sequence);
    r.output=spec.output;
    await eatFood(driver,r,sequence,()=>count("entity @s container.* "+spec.output));
    await observe("returned");
    if (!mealEvidence(spec,r)) throw Error("Incomplete animal meal");
}
