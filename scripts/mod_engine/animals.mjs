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
        if (!entry || !id(entry.type) || Object.keys(entry).some(k=>!["type","egg","walk"].includes(k)) ||
                (entry.walk!==undefined && typeof entry.walk!=="boolean") ||
                (entry.egg !== undefined && !id(entry.egg))) throw Error("Invalid spawn case");
        return {type:entry.type,egg:entry.egg ?? entry.type+"_spawn_egg",...(entry.walk?{walk:true}:{})};
    });
}

// This observation runs in Chromium. Use the live render list and registry,
// without spawning, ticking or moving any entity in the runtime.
export function entityProbe(id,center,r=globalThis.__minecraftEngineSite.engine.runtime,group=false,pen=false) {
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
        if (!r.isInstanceOf(mob,entity+"LivingEntity")) continue;
        const pos=["getX","getY","getZ"].map(n=>call(mob,n,"()D"));
        // Pens have four clear blocks above the floor. A flying mob's
        // feet can be more than 2.5 blocks above the reference point.
        if (!pos.every((x,i)=>pen && i===1 ? x>=center[1]-1 && x<center[1]+3 : Math.abs(x-center[i])<2.5)) continue;
        const type=call(mob,"getType","()L"+entity+"EntityType;");
        const key=r.invokeStatic(entity+"EntityType","getKey","(L"+entity+"EntityType;)Lnet/minecraft/resources/Identifier;",[type]);
        if (String(call(key,"toString","()Ljava/lang/String;"))!==id) continue;
        const dispatcher=call(client,"getEntityRenderDispatcher","()L"+render+"EntityRenderDispatcher;");
        const renderer=call(dispatcher,"getRenderer","(L"+entity+"Entity;)L"+render+"EntityRenderer;",[mob]);
        const walk=r.getField(mob,entity+"LivingEntity","walkAnimation","L"+entity+"WalkAnimationState;");
        const text=call(mob,"getCustomName","()Lnet/minecraft/network/chat/Component;");
        const name=text && String(r.invokeInterface(text,"net/minecraft/network/chat/Component","getString","()Ljava/lang/String;",[]));
        const hit=r.getField(client,mc,"hitResult","Lnet/minecraft/world/phys/HitResult;");
        const target=hit && r.isInstanceOf(hit,"net/minecraft/world/phys/EntityHitResult") &&
            call(hit,"getEntity","()L"+entity+"Entity;");
        const uuid=String(call(mob,"getStringUUID","()Ljava/lang/String;"));
        found.push({id,uuid,position:pos,height:call(mob,"getBbHeight","()F"),
            ...(group ? {baby:!!call(mob,"isBaby","()Z")} : {}),
            ticks:r.getField(mob,entity+"Entity","tickCount","I"),walk:call(walk,"position","()F"),
            health:call(mob,"getHealth","()F"),invisible:!!call(mob,"isInvisible","()Z"),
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
            mob.entity!==previous.entity || mob.renderer!==previous.renderer))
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

// Neither ticking in place nor a teleport between samples proves movement.
// The two samples must be from the same entity in the same client session.
// Allow for interpolation by requiring twice the server distance before
// releasing the forward key. The server still has to observe the move.
export function walkSample(before,after) {
    return !!after && before.uuid===after.uuid && after.ticks>before.ticks &&
        Number.isFinite(after.walk) && after.walk>before.walk &&
        Math.hypot(after.position[0]-before.position[0],after.position[2]-before.position[2])>=0.25;
}

export async function walkWithAnimal(driver,entry,inspect,index) {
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
    await shot("animal-"+index+"-moved");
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
    return {active,floor,named,uuid};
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

export async function animalCases(driver,cases,report,waitTicking=false) {
    const {ask,chat,count,ev,press,shot,waitEv,worldMs}=driver;
    await preparePlatform(driver,report);
    const positions=penPositions(report.platform);
    const mesh=block=>waitEv(`((hit)=>hit.layers && hit)((${placementProbe})(${block.join(",")}))`,
        worldMs,"render section of pen floor");
    const snapshot=({type,center})=>"("+entityProbe+")("+JSON.stringify(type)+","+JSON.stringify(center)+",undefined,false,true)";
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
        for (let i=0;i<7;i++) {
            const animal=await ev(snapshot(entry));
            validateAnimal(animal,initial);
            const player=viewingPosition(entry.center,animal.position);
            const angles=lookAt(player,animal).map(value=>value.toFixed(3));
            const args=player.concat(angles);
            const view=`(${aligned})(EaglerMods.getState().player,${args.join(",")})`;
            if (!await ev(view)) {
                await chat("/tp @s "+args.join(" "));
                await waitEv(view,20000,"camera facing "+entry.type);
            }
            entry.view=player;
            // A hit result can still refer to the previous frame.
            await ev("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
            const hit=await ev(snapshot(entry));
            validateAnimal(hit,initial);
            if (hit.targeted) return hit;
        }
        throw Error("Could not target "+entry.type);
    };
    report.animals=[];
    for (const sample of cases) {
        const index=report.animals.length+1;
        const [x,y,z]=positions.next().value;
        const {type,egg}=sample;
        const center=[x+.5,y+1,z+1.5];
        const player=[x+.5,y,z+.5];
        const label="Visitor"+index;
        const entry={type,egg,center,player,label};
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
        const eggUsed=await equip(egg);
        await aim(driver,[x,y,z],0,60,block);
        entry.hit=await mesh(block);
        if (entry.hit.face!=="UP" || entry.hit.target?.join(",")!==block.join(","))
            throw Error("Missed rendered pen floor");
        await press("right",100);
        entry.spawn=await ask("entity @e["+region+"]",worldMs);
        if (!entry.spawn) throw Error("No server spawn for "+type);
        entry.eggCost=await eggUsed();
        const inspect=snapshot(entry);
        const first=entry.first=await waitEv(inspect,30000,"client entity "+type);
        validateAnimal(first);
        const next=entry.next=await waitEv(`(m=>m && m.ticks>=${first.ticks+8} && m)(${inspect})`,30000,"living entity ticks");
        validateAnimal(next,first);
        entry.aim=await aiming(entry,first);
        await shot("animal-"+index);
        const tagUsed=await equip("minecraft:name_tag","[minecraft:custom_name="+JSON.stringify(label)+"]");
        entry.tagTarget=await aiming(entry,first);
        await press("right",100);
        const named=entry.namedSelector="entity @e["+region+",name="+label+"]";
        if (!await ask(named,worldMs)) throw Error("Name tag did not apply to "+type);
        entry.tagCost=await tagUsed();
        entry.named=await waitEv(`(m=>m?.name===${JSON.stringify(label)} && m)(${inspect})`,30000,"synced name");
        validateAnimal(entry.named,first,label);
        await aiming(entry,first);
        await shot("animal-"+index+"-named");
        if (sample.walk) await walkWithAnimal(driver,entry,inspect,index);
    }
    const errors=[];
    for (const entry of report.animals) {
        const {floor,named,uuid}=entry.beforeSave=await checkPen(driver,entry,waitTicking);
        if (!floor || !named || !uuid) errors.push("Missing before saving "+entry.type);
    }
    await reopenWorld(driver,report);
    for (const [i,entry] of report.animals.entries()) {
        const {floor,named,uuid}=entry.afterSave=await checkPen(driver,entry,waitTicking);
        if (!floor || !named || !uuid) {
            errors.push("Missing after saving "+entry.type);
            await shot("animal-"+(i+1)+"-missing");
            continue;
        }
        const restored=entry.restored=await waitEv(snapshot(entry),worldMs,"reloaded animal");
        validateAnimal(restored,entry.first,entry.label);
        const [x,y,z]=entry.player.map(Math.floor);
        entry.restoredMesh=await mesh([x,y-1,z+1]);
        entry.restoredAim=await aiming(entry,entry.first);
        await shot("animal-"+(i+1)+"-restored");
    }
    if (errors.length) throw new FeatureFailure(errors.join(", "));
}
