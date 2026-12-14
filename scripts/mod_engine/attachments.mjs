import {reopenWorld} from "./storage.mjs";

// This read-only client probe follows the entity list used for rendering.
// A matching registry ID is insufficient without the exact attachment.
export function hangingEntity(id,at,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",entity="net/minecraft/world/entity/";
    const call=(o,n,d)=>r.invokeVirtual(o,n,d,[]);
    const app=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(app,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const list=call(level,"entitiesForRendering","()Ljava/lang/Iterable;");
    const it=r.invokeInterface(list,"java/lang/Iterable","iterator","()Ljava/util/Iterator;",[]);
    const next=(name,desc)=>r.invokeInterface(it,"java/util/Iterator",name,desc,[]);
    const found=[];
    while (next("hasNext","()Z")) {
        const e=next("next","()Ljava/lang/Object;");
        if (!r.isInstanceOf(e,entity+"decoration/BlockAttachedEntity")) continue;
        const pos=call(e,"getPos","()Lnet/minecraft/core/BlockPos;");
        const anchor=["getX","getY","getZ"].map(n=>call(pos,n,"()I"));
        if (!anchor.every((x,i)=>x===at[i])) continue;
        const type=call(e,"getType","()L"+entity+"EntityType;");
        const key=r.invokeStatic(entity+"EntityType","getKey","(L"+entity+"EntityType;)Lnet/minecraft/resources/Identifier;",[type]);
        const string=o=>String(call(o,"toString","()Ljava/lang/String;"));
        if (string(key)!==id) continue;
        const record={id,at:anchor,uuid:String(call(e,"getStringUUID","()Ljava/lang/String;")),
            center:["getX","getY","getZ"].map(n=>call(e,n,"()D")),
            direction:String(call(call(e,"getDirection","()Lnet/minecraft/core/Direction;"),"name","()Ljava/lang/String;"))};
        if (r.isInstanceOf(e,entity+"decoration/ItemFrame")) {
            const stack=call(e,"getItem","()Lnet/minecraft/world/item/ItemStack;");
            if (!call(stack,"isEmpty","()Z")) record.item=string(call(stack,"getItem","()Lnet/minecraft/world/item/Item;"));
        }
        found.push(record);
    }
    if (found.length>1) throw Error("Multiple attachments at "+at);
    return found[0] || null;
}

export function viewAttachment({center,direction}) {
    // The camera is at spectator eye height. Stand on the side toward
    // which the object faces, looking back at its center.
    const offsets={UP:[0,2.4,0,0,90],DOWN:[0,-2.4,0,0,-90],NORTH:[0,0,-2.4,0,0],
        SOUTH:[0,0,2.4,180,0],WEST:[-2.4,0,0,-90,0],EAST:[2.4,0,0,90,0]};
    if (!Object.hasOwn(offsets,direction) || !Array.isArray(center) || center.length!==3 || !center.every(Number.isFinite))
        throw Error("Unknown attachment view");
    const [dx,dy,dz,yaw,pitch]=offsets[direction];
    return [center[0]+dx,center[1]+dy-1.62,center[2]+dz,yaw,pitch].map(n=>+n.toFixed(3));
}

export function attachmentTargets({attachments},origin) {
    if (!attachments?.length || attachments.length>32) throw Error("Need a template with 1 to 32 attachments");
    const targets=attachments.map(({id,item,x,y,z})=>{
        const at=[x,y,z].map((v,i)=>v+origin[i]);
        const [cx,cy,cz]=at.map(v=>v+.5);
        return {id,item,at,selector:"entity @e[type="+id+",x="+cx+",y="+cy+",z="+cz+",distance=..1.5]"};
    });
    if (new Set(targets.map(t=>t.selector)).size!==targets.length)
        throw Error("Ambiguous attachments");
    return targets;
}

export async function placeTemplate(driver,key,template,report) {
    const {ask,chat,ev,shot,sleep,waitEv,worldMs}=driver;
    await chat("/gamemode spectator");
    if (!await ask("entity @s[gamemode=spectator]")) throw Error("No spectator access");
    const [x,z]=await ev("((p)=>[Math.floor(p.x),Math.floor(p.z)])(EaglerMods.getState().player)");
    report.template=key;
    report.archive=template.archive;
    const origin=report.origin=[x,220,z];
    const targets=report.entities=attachmentTargets(template,origin);
    for (const t of targets)
        if (await ask(t.selector)) throw Error("Already occupied at "+t.at);
    await chat("/place template "+key+" "+origin.join(" "));
    const inspect=async (t,phase,i)=>{
        t[phase+"Present"]=await ask(t.selector,worldMs);
        if (!t[phase+"Present"]) throw Error("No server entity at "+t.at);
        const probe="("+hangingEntity+")("+JSON.stringify(t.id)+","+JSON.stringify(t.at)+")";
        const observation=t[phase]=await waitEv("((e)=>e && e.item==="+JSON.stringify(t.item)+
            " && e)("+probe+")",60000,"client attachment with expected contents at "+t.at);
        if (phase==="restored" && (observation.uuid!==t.initial.uuid || observation.direction!==t.initial.direction))
            throw Error("Attachment identity or orientation changed at "+t.at);
        const angle=viewAttachment(observation);
        await chat("/tp @s "+angle.join(" "));
        const camera="((p)=>Math.hypot(p.x-("+angle[0]+"),p.y-("+angle[1]+"),p.z-("+angle[2]+"))<0.25"+
            " && Math.abs(p.pitch-("+angle[4]+"))<1)(EaglerMods.getState().player)";
        await waitEv(camera,30000,"viewing attachment");
        await sleep(1600);
        await shot("attachment-"+(i+1)+"-"+phase);
    };
    for (const [i,t] of targets.entries()) await inspect(t,"initial",i);
    await reopenWorld(driver,report);
    for (const [i,t] of targets.entries()) await inspect(t,"restored",i);
}
