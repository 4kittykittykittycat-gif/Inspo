import {collectMeal,readMeal} from "./food.mjs";
import {preparePlatform} from "./menus.mjs";
import {aim,aligned,selectInput,waitForClient} from "./workbench.mjs";
import {reopenWorld} from "./storage.mjs";
import {travelLoaded} from "./visits.mjs";
import {placementProbe} from "./travel.mjs";
import {waitForTicking} from "./placement.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

export function readEntities(data) {
    const id = value => typeof value === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
    if (!Array.isArray(data) || !data.length) throw Error("Expected spawn cases");
    return data.map(entry=>{
        if (!entry || !id(entry.type) || Object.keys(entry).some(k=>!["type","egg","walk","water","variant","resistance","meal"].includes(k)) ||
                (entry.walk!==undefined && typeof entry.walk!=="boolean") ||
                (entry.resistance!==undefined && typeof entry.resistance!=="boolean") ||
                !!entry.resistance!==!!data[0].resistance ||
                (entry.water!==undefined && typeof entry.water!=="boolean") ||
                (entry.egg !== undefined && !id(entry.egg))) throw Error("Invalid spawn case");
        const variant=entry.variant;
        if (variant!==undefined && (!id(variant?.component) || !id(variant.id) ||
                Object.keys(variant).length!==2)) throw Error("Invalid registry variant");
        return {type:entry.type,egg:entry.egg ?? entry.type+"_spawn_egg",...(entry.walk?{walk:true}:{}),
            ...(entry.water?{water:true}:{}),...(entry.resistance?{resistance:true}:{}),...(variant?{variant}:{}),
            ...(entry.meal===undefined?{}:{meal:readMeal(entry.meal)})};
    });
}

// This observation runs in Chromium. Use the live render list and registry,
// without spawning, ticking or moving any entity in the runtime.
export function entityProbe(id,center,r=globalThis.__minecraftEngineSite.engine.runtime,group=false,pen=false,component,readHead=false,hanging=false,stand=false) {
    const mc="net/minecraft/client/Minecraft", entity="net/minecraft/world/entity/";
    const render="net/minecraft/client/renderer/entity/";
    const call=(o,n,d,a=[])=>r.invokeVirtual(o,n,d,a);
    const it=(o,n,d)=>r.invokeInterface(o,"java/util/Iterator",n,d,[]);
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const list=call(level,"entitiesForRendering","()Ljava/lang/Iterable;");
    const iterator=r.invokeInterface(list,"java/lang/Iterable","iterator","()Ljava/util/Iterator;",[]);
    const found=[];
    while (it(iterator,"hasNext","()Z")) {
        const mob=it(iterator,"next","()Ljava/lang/Object;");
        if (!r.isInstanceOf(mob,entity+(hanging?"decoration/HangingEntity":"LivingEntity"))) continue;
        const pos=["getX","getY","getZ"].map(n=>call(mob,n,"()D"));
        // Pens have four clear blocks above the floor. A flying mob's
        // feet can be more than 2.5 blocks above the reference point.
        if (!pos.every((x,i)=>pen && i===1 ? x>=center[1]-1 && x<center[1]+3 : Math.abs(x-center[i])<2.5)) continue;
        const type=call(mob,"getType","()L"+entity+"EntityType;");
        const key=r.invokeStatic(entity+"EntityType","getKey","(L"+entity+"EntityType;)Lnet/minecraft/resources/Identifier;",[type]);
        if (String(call(key,"toString","()Ljava/lang/String;"))!==id) continue;
        const dispatcher=call(client,"getEntityRenderDispatcher","()L"+render+"EntityRenderDispatcher;");
        const renderer=call(dispatcher,"getRenderer","(L"+entity+"Entity;)L"+render+"EntityRenderer;",[mob]);
        const walk=!hanging && r.getField(mob,entity+"LivingEntity","walkAnimation","L"+entity+"WalkAnimationState;");
        const box=hanging && call(mob,"getBoundingBox","()Lnet/minecraft/world/phys/AABB;");
        const text=call(mob,"getCustomName","()Lnet/minecraft/network/chat/Component;");
        const name=text && String(r.invokeInterface(text,"net/minecraft/network/chat/Component","getString","()Ljava/lang/String;",[]));
        const hit=r.getField(client,mc,"hitResult","Lnet/minecraft/world/phys/HitResult;");
        const target=hit && r.isInstanceOf(hit,"net/minecraft/world/phys/EntityHitResult") &&
            call(hit,"getEntity","()L"+entity+"Entity;");
        const uuid=String(call(mob,"getStringUUID","()Ljava/lang/String;"));
        let variant;
        if (component) {
            const resource="net/minecraft/resources/Identifier";
            const types=r.getStatic("net/minecraft/core/registries/BuiltInRegistries","DATA_COMPONENT_TYPE",
                "Lnet/minecraft/core/Registry;");
            const key=r.invokeStatic(resource,"parse","(Ljava/lang/String;)L"+resource+";",[component]);
            const type=call(types,"getValue","(L"+resource+";)Ljava/lang/Object;",[key]);
            if (!type) throw Error("Unregistered entity component "+component);
            const value=call(mob,"get","(Lnet/minecraft/core/component/DataComponentType;)Ljava/lang/Object;",[type]);
            if (value && !r.isInstanceOf(value,"net/minecraft/core/Holder"))
                throw Error("Expected a registry holder for "+component);
            variant=value ? String(r.invokeInterface(value,"net/minecraft/core/Holder","getRegisteredName",
                "()Ljava/lang/String;",[])) : null;
        }
        let equipment=null;
        if (readHead || stand) {
            const slot=entity+"EquipmentSlot";
            const stack=call(mob,"getItemBySlot","(L"+slot+";)Lnet/minecraft/world/item/ItemStack;",
                [r.getStatic(slot,stand?"MAINHAND":"HEAD","L"+slot+";")]);
            if (!call(stack,"isEmpty","()Z")) {
                const item=call(stack,"getItem","()Lnet/minecraft/world/item/Item;");
                equipment={id:String(call(item,"toString","()Ljava/lang/String;")),count:call(stack,"getCount","()I")};
            }
        }
        found.push({id,uuid,position:pos,height:call(mob,"getBbHeight","()F"),
            ...(readHead?{head:equipment}:{}),
            ...(stand?{arms:!!call(mob,"showArms","()Z"),hand:equipment}:{}),
            ...(component?{variant}:{}),
            ...(group ? {baby:!!call(mob,"isBaby","()Z")} : {}),
            ticks:r.getField(mob,entity+"Entity","tickCount","I"),
            ...(hanging?{size:["X","Y","Z"].map(axis=>call(box,"get"+axis+"size","()D"))}:
                {walk:call(walk,"position","()F"),health:call(mob,"getHealth","()F")}),
            invisible:!!call(mob,"isInvisible","()Z"),
            alive:!!call(mob,"isAlive","()Z"),name,entity:r._getClassName(mob),
            renderer:renderer && r._getClassName(renderer),
            targeted:!!target && uuid===String(call(target,"getStringUUID","()Ljava/lang/String;"))});
    }
    if (group) return found;
    if (found.length>1) throw Error("Ambiguous spawn in pen for "+id);
    return found[0] || null;
}

export function validateAnimal(mob,previous,name) {
    if (!mob?.alive || !(mob.health>0) || !mob.entity || !mob.renderer || mob.invisible ||
        !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i.test(mob.uuid) ||
        !Number.isFinite(mob.walk) || !Number.isInteger(mob.ticks))
        throw Error("Missing live entity or renderer");
    if (previous && (mob.uuid!==previous.uuid || mob.id!==previous.id ||
            mob.entity!==previous.entity || mob.renderer!==previous.renderer || mob.variant!==previous.variant))
        throw Error("Spawned animal changed");
    if (name && mob.name!==name) throw Error("Animal lost its name");
}

// Aim at the center of the bounding box. Confirm the actual hit result
// after the turn since the animal can keep moving.
export function lookAt(player,animal) {
    const [x,y,z]=animal.position;
    const dx=x-player[0],dy=y+animal.height/2-(player[1]+1.62),dz=z-player[2];
    const degrees=180/Math.PI;
    return [Math.atan2(-dx,dz)*degrees, -Math.atan2(dy,Math.hypot(dx,dz))*degrees];
}

// An animal at a corner can be outside survival reach from the egg
// position. Stand two blocks away on the line through the pen centre.
// Both the camera and the player collision box stay inside the walls.
export function viewingPosition(center,position) {
    const [x,y,z]=center;
    const dx=position[0]-x,dz=position[2]-z;
    const distance=Math.hypot(dx,dz);
    if (!distance) return [x,y-1,z-2];
    const scale=1-2/distance;
    return [x+dx*scale,y-1,z+dz*scale].map(v=>Number(v.toFixed(4)));
}

// Send the command and start observing in the same CDP request. A mob in
// water can push the player off an arrival position between two round trips.
// Keep the original position tolerance, then sample only subsequent frames.
export async function observeMovingTarget(player,id,inspect,frames) {
    const [x,y,z]=player;
    const start=performance.now(),deadline=start+20000;
    const command="/execute anchored eyes run tp @s "+player.join(" ")+" facing entity "+id+" eyes";
    let arrived;
    let next=start+4000,nearest=Infinity,attempts=1;
    EaglerMods.sendChat(command);
    for (;;) {
        const now=performance.now();
        if (now>=deadline) throw Error("timeout waiting for arrive beside moving animal, nearest "+
            nearest.toFixed(4)+" after "+attempts+" camera command(s)");
        const p=EaglerMods.getState().player;
        if (p) {
            const distance=Math.hypot(p.x-x,p.y-y,p.z-z);
            nearest=Math.min(nearest,distance);
            if (distance<.06) {
                arrived=[p.x,p.y,p.z];
                break;
            }
            // A swimmer can push the player between server acknowledgement
            // and the next frame. Only re-position a nearby player. Do not
            // move the mob, accept a near miss or extend the deadline.
            if (distance<=.75 && attempts<3 && now>=next) {
                EaglerMods.sendChat(command);
                attempts++;
                next=now+4000;
            }
        }
        await new Promise(done=>requestAnimationFrame(done));
    }
    for (let frame=0;frame<frames;frame++) {
        await new Promise(done=>requestAnimationFrame(done));
        if (frame===0) continue;
        const mob=inspect();
        if (mob?.targeted || frame===frames-1) return {mob,arrived,attempts};
    }
}

// The server aims from eye to eye by UUID. Never move the animal itself.
export async function targetMovingAnimal(driver,player,animal,inspect,frames=6,record) {
    if (!Number.isInteger(frames) || frames<6 || frames>24) throw Error("Invalid targeting window");
    if (!Array.isArray(player) || player.length!==3 || !player.every(Number.isFinite))
        throw Error("Invalid player location");
    validateAnimal(animal);
    const {mob,arrived,attempts}=await driver.ev("("+observeMovingTarget+")("+JSON.stringify(player)+","+
        JSON.stringify(animal.uuid)+",()=>("+inspect+"),"+frames+")");
    validateAnimal(mob,animal);
    if (!Array.isArray(arrived) || arrived.length!==3 || !arrived.every(Number.isFinite) ||
        !(Math.hypot(...player.map((v,i)=>v-arrived[i]))<.06) ||
        !Number.isInteger(attempts) || attempts<1 || attempts>3) throw Error("Missing exact camera arrival");
    if (record) Object.assign(record,{arrived,attempts});
    return mob;
}

// Neither ticking in place nor a teleport between samples proves movement.
// The two samples must be from the same entity in the same client session.
// Allow for interpolation by requiring twice the server distance before
// releasing the forward key. The server still has to observe the move.
export function walkSample(before,after) {
    return !!after && before.uuid===after.uuid && after.ticks>before.ticks &&
        Number.isFinite(after.walk) && after.walk>before.walk &&
        Math.hypot(after.position[0]-before.position[0],after.position[2]-before.position[2])>=0.25;
}

export function walkPortrait(entry) {
    const {named,label,motion}=entry;
    let previous=motion.moved;
    for (const frame of [motion.sight,motion.after]) {
        validateAnimal(frame,named,label);
        if (frame.targeted!==true || frame.ticks<previous.ticks || !walkSample(named,frame))
            throw Error("Lost moving animal during photograph");
        previous=frame;
    }
}

export async function walkWithAnimal(driver,entry,inspect,index,aiming) {
    const {chord,waitEv,ask,worldMs,shot}=driver;
    const [x,,z]=entry.view || entry.player, before=entry.named;
    const motion=entry.motion={};
    // From the two-block camera position one step can stop short of
    // contact. Hold forward until both entities have actually moved.
    const walked=`(m=>(${walkSample})(${JSON.stringify(before)},m) && m)(${inspect})`;
    await chord(["W"],async()=>{
        motion.player=await waitEv(`(p=>Math.hypot(p.x-(${x}),p.z-(${z}))>=0.25 && [p.x,p.y,p.z])
            (EaglerMods.getState().player)`,15000,"walking into pen");
        motion.moved=await waitEv(walked,30000,"animal movement and walk cycle");
    });
    validateAnimal(motion.moved,before,entry.label);
    const [a,b,c]=before.position;
    const selector=`entity @e[type=${entry.type},name=${entry.label},x=${a},y=${b},z=${c},distance=0.125..6]`;
    motion.server=await ask(selector,worldMs);
    if (!motion.server) throw Error("Missing moving animal on server");
    // Walking forward can put the camera inside the subject. Do not
    // substitute a new motion event. Reacquire the same displaced animal
    // and bracket the image with live hit tests and a second server check.
    motion.sight=await aiming(entry,before);
    await shot("animal-"+index+"-moved");
    motion.after=await driver.ev(inspect);
    walkPortrait(entry);
    motion.confirmed=await ask(selector,worldMs);
    if (!motion.confirmed) throw Error("Moving animal absent after photograph");
}

// A player can finish the test several chunks away from the first pen.
// Visit each one before checking server selectors. Record the floor and
// exact UUID separately to distinguish lost terrain from missing animals.
export async function checkPen(driver,entry,waitTicking) {
    const [x,y,z]=entry.player.map(Math.floor);
    await travelLoaded(driver,x,y,z,15);
    const active=waitTicking ? await waitForTicking(driver,x,z,driver.log.length) : undefined;
    const floor=await driver.ask(`block ${x} ${y-1} ${z+1} minecraft:smooth_stone`,driver.worldMs);
    const named=await driver.ask(entry.namedSelector,driver.worldMs);
    const uuid=await driver.ask("entity "+entry.first.uuid,driver.worldMs);
    const extra={};
    if (entry.resistance) extra.resistance=await driver.ask(protection,driver.worldMs);
    if (entry.variant) extra.variant=await driver.ask(variantCondition(entry),driver.worldMs);
    if (entry.water) extra.water=await driver.ask(`block ${x} ${y} ${z+1} minecraft:water`,driver.worldMs);
    return {active,floor,named,uuid,...extra};
}

// The server serializes the registry key under VariantUtils.TAG_VARIANT.
// Check it against the UUID, independently of the client's synced holder.
export function variantCondition(entry) {
    return "data entity "+entry.first.uuid+" {variant:"+JSON.stringify(entry.variant.id)+"}";
}

export function penComplete(check,entry) {
    return check.floor===true && check.named===true && check.uuid===true &&
        (!entry.variant || check.variant===true) && (!entry.water || check.water===true) &&
        (!entry.resistance || check.resistance===true);
}

// A hit can push the observer to the opposite wall between /tp and
// the next ticking report. Keep all four initial enclosures (including
// the asymmetric front and back walls) within the observed chunk.
export function penOrigin(x,z) {
    return [(x&~15)+((x&15)<8?4:11), (z&~15)+((z&15)<7?3:10)];
}

// Keep the pens close enough to remain loaded. Walk outwards in a square
// spiral, heading towards the centre of the spawn chunk on each axis first.
export function* penPositions([x,y,z]) {
    const sx=(x&15)<8?7:-7, sz=(z&15)<8?7:-7;
    let dx=sx,dz=sz;
    yield [x,y,z];
    for (let side=1;;side++) {
        for (let i=0;i<side;i++) { x+=dx; yield [x,y,z]; }
        for (let i=0;i<side;i++) { z+=dz; yield [x,y,z]; }
        dx=-dx;
        dz=-dz;
    }
}

const protection='entity @s[nbt={active_effects:[{id:"minecraft:resistance"}]}]';
export async function penResistance({chat,ask,worldMs},enabled) {
    if (await ask(protection,worldMs)!==!enabled) throw Error("Unexpected initial player resistance");
    await chat(enabled ? "/effect give @s minecraft:resistance infinite 4 true" :
        "/effect clear @s minecraft:resistance");
    if (await ask(protection,worldMs)!==enabled || !await ask("entity @s[gamemode=survival]",worldMs))
        throw Error("Unconfirmed player resistance change in survival");
    return true;
}

export async function animalCases(driver,cases,report,waitTicking=false) {
    const {ask,chat,count,ev,press,shot,waitEv,worldMs}=driver;
    await preparePlatform(driver,report,cases[0].resistance?penOrigin:undefined);
    // Hostile spawn tests can outlast an unarmored player on a slow
    // renderer. Protection applies only to the observer, never to a mob.
    if (cases[0].resistance) report.protected=await penResistance(driver,true);
    const positions=penPositions(report.platform);
    const mesh=block=>waitEv(`((hit)=>hit.layers && hit)((${placementProbe})(${block.join(",")}))`,
        worldMs,"render section of pen floor");
    const snapshot=({type,center,variant})=>"("+entityProbe+")("+JSON.stringify(type)+","+JSON.stringify(center)+
        ",undefined,false,true,"+JSON.stringify(variant?.component)+")";
    const equip=async (id,components="")=>{
        await selectInput(driver,id,components);
        const quantity=()=>count("entity @s container.* "+id);
        const before=await quantity();
        if (before<1) throw Error("Missing "+id);
        return async ()=>{
            const after=await quantity();
            if (before-after!==1) throw Error("Wrong survival cost for "+id);
            return {before,after};
        };
    };
    const aiming=async (entry,initial)=>{
        const deadline=Date.now()+Math.min(worldMs,60000);
        let frames=6;
        for (let i=0;i<24;i++) {
            const animal=await ev(snapshot(entry));
            validateAnimal(animal,initial);
            const player=viewingPosition(entry.center,animal.position);
            entry.view=player;
            // An animal that moved between the sampled position and the
            // turn needs tracking on dry land as well. Keep the centred
            // portrait on the first attempt with a stationary subject.
            if (entry.water || i>0) {
                const camera={};
                const hit=await targetMovingAnimal(driver,player,animal,snapshot(entry),frames,camera);
                (entry[entry.water?"swimmerViews":"trackingViews"]??=[]).push({player,frames,...camera,from:animal.position,to:hit.position,
                    ticks:hit.ticks,uuid:hit.uuid,targeted:hit.targeted});
                if (hit.targeted) return hit;
                // A startled animal can cross the whole pen during the
                // camera round trip. Hold the view through its next turn
                // instead of continuously chasing its previous position.
                if (Date.now()>=deadline) break;
                const [x,,z]=animal.position;
                frames=Math.hypot(hit.position[0]-x,hit.position[2]-z)>1 ? 18 : 6;
                continue;
            }
            const angles=lookAt(player,animal).map(value=>value.toFixed(3));
            const args=player.concat(angles);
            const view=`(${aligned})(EaglerMods.getState().player,${args.join(",")})`;
            if (!await ev(view)) {
                await chat("/tp @s "+args.join(" "));
                await waitEv(view,20000,"camera facing "+entry.type);
            }
            // A hit result can still refer to the previous frame.
            await ev("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
            const hit=await ev(snapshot(entry));
            validateAnimal(hit,initial);
            if (hit.targeted) return hit;
        }
        throw Error("Could not target "+entry.type);
    };
    const portrait=async (entry,label)=>{
        if (entry.variant) await driver.key("F1","F1",112);
        try {
            const mob=await aiming(entry,entry.first);
            await shot(label);
            return mob;
        } finally {
            if (entry.variant) await driver.key("F1","F1",112);
        }
    };
    report.animals=[];
    for (const sample of cases) {
        const index=report.animals.length+1;
        const [x,y,z]=positions.next().value;
        const {type,egg}=sample;
        const center=[x+.5,y+1,z+1.5];
        const player=[x+.5,y,z+.5];
        const label="Visitor"+index;
        const entry={...sample,center,player,label};
        report.animals.push(entry);
        const region=`type=${type},x=${x-2},y=${y},z=${z-1},dx=4,dy=3,dz=4`;
        const block=[x,y-1,z+1];
        await chat(`/fill ${x-3} ${y-1} ${z-2} ${x+3} ${y+4} ${z+4} minecraft:glass hollow`);
        await chat(`/fill ${x-2} ${y-1} ${z-1} ${x+2} ${y-1} ${z+3} minecraft:smooth_stone`);
        if (!await ask("block "+block.join(" ")+" minecraft:smooth_stone",worldMs)) throw Error("Missing pen");
        // Neighbouring chunks can still be arriving during construction.
        await waitForClient(block,"minecraft:smooth_stone",waitEv,worldMs);
        if (!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival");
        if (await ask("entity @e["+region+"]")) throw Error("Pen already occupied");
        const variant=entry.variant;
        const components=variant ? "["+variant.component+"="+JSON.stringify(variant.id)+"]" : "";
        const eggUsed=await equip(egg,components);
        if (variant && !await ask("items entity @s weapon.mainhand "+egg+components))
            throw Error("Missing spawn egg variant "+variant.id);
        await aim(driver,[x,y,z],0,60,block);
        entry.hit=await mesh(block);
        if (entry.hit.face!=="UP" || entry.hit.target?.join(",")!==block.join(","))
            throw Error("Missed rendered pen floor");
        await press("right",100);
        entry.spawn=await ask("entity @e["+region+"]",worldMs);
        if (!entry.spawn) throw Error("No server spawn for "+type);
        entry.eggCost=await eggUsed();
        if (entry.water) {
            // Flood the pen only after the real egg use and survival cost
            // check, leaving the player's head and name-tag click above water.
            await chat(`/fill ${x-2} ${y} ${z-1} ${x+2} ${y} ${z+3} minecraft:water replace minecraft:air`);
            await waitForClient([x,y,z+1],"minecraft:water",waitEv,worldMs);
        }
        const inspect=snapshot(entry);
        const initial=variant ? `(m=>m && m.variant===${JSON.stringify(variant.id)} && m)(${inspect})` : inspect;
        const first=entry.first=await waitEv(initial,30000,"client entity "+type+(variant?" "+variant.id:""));
        validateAnimal(first);
        if (variant && !(entry.serverVariant=await ask(variantCondition(entry),worldMs)))
            throw Error("Wrong server spawn variant "+variant.id);
        const next=entry.next=await waitEv(`(m=>m && m.ticks>=${first.ticks+8} && m)(${inspect})`,30000,"living entity ticks");
        validateAnimal(next,first);
        entry.aim=await portrait(entry,"animal-"+index);
        const tagUsed=await equip("minecraft:name_tag","[minecraft:custom_name="+JSON.stringify(label)+"]");
        entry.tagTarget=await aiming(entry,first);
        await press("right",100);
        const named=entry.namedSelector="entity @e["+region+",name="+label+"]";
        if (!await ask(named,worldMs)) throw Error("Name tag did not apply to "+type);
        entry.tagCost=await tagUsed();
        entry.named=await waitEv(`(m=>m?.name===${JSON.stringify(label)} && m)(${inspect})`,30000,"synced name");
        validateAnimal(entry.named,first,label);
        entry.namedAim=await aiming(entry,first);
        validateAnimal(entry.namedAim,first,label);
        await shot("animal-"+index+"-named");
        if (sample.walk) await walkWithAnimal(driver,entry,inspect,index,aiming);
    }
    const errors=[];
    for (const entry of report.animals) {
        entry.beforeSave=await checkPen(driver,entry,waitTicking);
        if (!penComplete(entry.beforeSave,entry)) errors.push("Missing before saving "+entry.type);
    }
    await reopenWorld(driver,report);
    for (const [i,entry] of report.animals.entries()) {
        entry.afterSave=await checkPen(driver,entry,waitTicking);
        if (!penComplete(entry.afterSave,entry)) {
            errors.push("Missing after saving "+entry.type);
            await shot("animal-"+(i+1)+"-missing");
            continue;
        }
        const inspect=snapshot(entry);
        const ready=entry.variant ? `(m=>m && m.variant===${JSON.stringify(entry.variant.id)} && m)(${inspect})` : inspect;
        const restored=entry.restored=await waitEv(ready,worldMs,"reloaded animal");
        validateAnimal(restored,entry.first,entry.label);
        const [x,y,z]=entry.player.map(Math.floor);
        entry.restoredMesh=await mesh([x,y-1,z+1]);
        entry.restoredAim=await portrait(entry,"animal-"+(i+1)+"-restored");
        validateAnimal(entry.restoredAim,entry.first,entry.label);
        if (entry.meal) await collectMeal(driver,entry.meal,async()=>{
            entry.mealTarget=await aiming(entry,entry.restored);
            validateAnimal(entry.mealTarget,entry.first,entry.label);
            if (!entry.mealTarget.targeted) throw Error("Meal requires direct aim at the reloaded animal");
        },"animal-"+(i+1),entry.mealUse={});
    }
    if (report.protected) {
        // Return to the outside of the glass pen before clearing the effect.
        const [x,y,z]=report.platform;
        await travelLoaded(driver,x,y+5,z,0);
        if (!await ask("block "+[x,y+4,z].join(" ")+" minecraft:glass",worldMs)) throw Error("Missing pen roof");
        report.cleared=await penResistance(driver,false);
    }
    if (errors.length) throw new FeatureFailure(errors.join(", "));
}
