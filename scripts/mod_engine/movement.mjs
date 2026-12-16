import {climb} from "./ladder.mjs";
import {preparePlatform} from "./menus.mjs";
import {measureView,physicalKey,readBindings} from "./key_trials.mjs";
import {assignKey,confirmAssignment,firstFreeKey,validKeys} from "./key_options.mjs";
import {travelLoaded} from "./visits.mjs";
import {waitForClient} from "./workbench.mjs";

const fence="minecraft:oak_fence",rock="minecraft:stone",air="minecraft:air";

export function motionPlan(data) {
    if (!data || typeof data!=="object" || Array.isArray(data) || !Object.keys(data).length ||
        Object.entries(data).some(([key,value])=>key==="crawl" ?
            !value || typeof value.binding!=="string" || !/^[a-zA-Z0-9_.:/-]+$/.test(value.binding) ||
            !validKeys(value.assign) ||
            typeof value.pose!=="string" || !/^[A-Z][A-Z_]+$/.test(value.pose) || Object.keys(value).length!==3 :
            !["inventory","fence","ladder"].includes(key) || value!==true))
        throw Error("Invalid movement test");
    return data;
}

export function movementPose(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    if (!player) return null;
    const pose=r.invokeVirtual(player,"getPose","()Lnet/minecraft/world/entity/Pose;",[]);
    return String(r.invokeVirtual(pose,"name","()Ljava/lang/String;",[]));
}

export function atStop(p,[x,y,z],dz,low=false,inventory=false) {
    return !!p && p.ground===true && p.screen===(inventory?"InventoryScreen":null) &&
        Math.abs(p.x-x-.5)<.09 && Math.abs(p.y-y)<.05 && Math.abs(p.z-z-dz)<.09 &&
        (low?p.eye>.1 && p.eye<.65:p.eye>1.5 && p.eye<1.7);
}

export function stopCondition([x,y,z],dz) {
    return "entity @s[gamemode=survival,x="+(x+.5)+",y="+y+",z="+(z+dz)+",distance=..0.14]";
}

// A jump needs a real ascent,
// a measured peak and a landing. The fence trial also needs a crossing
// above the 1.5-block collision shape.
export function jumpPeak(path,[x,y,z],cross) {
    if (!Array.isArray(path) || path.length<4 || path.length>513) return;
    let peak=0,last=.35,cleared=false;
    for (const [i,p] of path.entries()) {
        if (!p || ![p.x,p.y,p.z].every(Number.isFinite) || Math.abs(p.x-x-.5)>.1 ||
            p.z-z<last-.08 || p.z-z>5.82 || p.y<y-.05 || p.y>y+2.5 || typeof p.ground!=="boolean") return;
        // Pre-tick recordings contain frame samples without a tick field.
        if (("tick" in p || "tick" in path[0]) && (!Number.isSafeInteger(p.tick) ||
            p.tick!==path[0].tick+i)) return;
        last=p.z-z;
        if (i===0 && (p.ground || p.y<=y+.1)) return;
        if (p.ground && p.y<y+.05 && i!==path.length-1) return;
        peak=Math.max(peak,p.y-y);
        if (p.y>=y+1.495 && last>=1.1 && last<=1.9) cleared=true;
    }
    const end=path.at(-1);
    if (!end.ground || Math.abs(end.y-y)>.05 || last<2.15) return;
    if (cross ? !cleared || peak<1.5 : peak<1.1 || peak>1.32) return;
    return peak;
}

// A slow frame can contain several entire client ticks. Subscribe before
// keydown and copy the live player values immediately (the object is reused).
export function traceJump(base) {
    const path=[];
    let started,ended,closed=false;
    const takeoff=new Promise(resolve=>{started=resolve;});
    const complete=new Promise(resolve=>{ended=resolve;});
    let timer=setTimeout(stop,10000);
    function stop() {
        if (closed) return;
        closed=true;
        clearTimeout(timer);
        unsubscribe();
        started(false);
        ended(path);
    }
    const unsubscribe=EaglerMods.onTick((state,tick)=>{
        const p=state.player;
        if (!p) return stop();
        if (!path.length) {
            if (p.onGround || p.y<=base+.1) return;
            started(true);
            clearTimeout(timer);
            timer=setTimeout(stop,16000);
        }
        path.push({tick,x:p.x,y:p.y,z:p.z,ground:p.onGround});
        if (path.length>=513 || p.onGround && Math.abs(p.y-base)<.05) stop();
    });
    return {takeoff,complete,stop};
}

export async function recordJump({ev,chord},base) {
    const slot='globalThis[Symbol.for("webcraft.probe.jump")]';
    await ev("void ("+slot+"=("+traceJump+")("+base+"))");
    try {
        await chord(["Space"],async()=>{
            if (!await ev(slot+".takeoff",12000)) throw Error("Missing jump takeoff");
        },false);
        return await ev(slot+".complete",18000);
    } finally {
        await ev(slot+"?.stop(); delete "+slot);
    }
}

export function movementStops(spec) {
    const stops=[];
    if (spec.inventory) stops.push(["inventory-open",.5,false,true],["inventory-moved",5.7,false,true],
        ["inventory-closed",5.7]);
    if (spec.fence) stops.push(["plain-start",.5],["plain-landed",5.7],["fence-start",.5],
        ["fence-blocked",1.075],["fence-landed",5.7]);
    if (spec.crawl) stops.push(["standing",1.7],["low",1.7,true],["tunnel",3.7,true],["upright",5.7]);
    return stops;
}

export async function exerciseMotion(driver,spec,report) {
    const {chord,chat,sendCommands,key,waitEv,ev,shot,sleep,ask}=driver;
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    const point=(dx,dy,dz)=>[x+dx,y+dy,z+dz].join(" ");
    const screen="("+measureView+")('screen')";
    const pose=spec.crawl ? "("+movementPose+")()" : "null";
    const current="(p=>p&&({x:p.x,y:p.y,z:p.z,ground:p.onGround,eye:p.eyeHeight,screen:"+screen+
        ",pose:"+pose+"}))(EaglerMods.getState().player)";
    const stops=report.stops=[];
    const expect=movementStops(spec);
    const ahead=async name=>{
        const entry={name};
        stops.push(entry);
        const [expected,dz,low=false,inventory=false]=expect[stops.length-1];
        if (name!==expected) throw Error("Movement trial out of order");
        const args=JSON.stringify([report.platform,dz,low,inventory]);
        const expr="(p=>("+atStop+")(p,..."+args+")&&p)("+current+")";
        await waitEv(expr,20000,"client stop "+name);
        entry.condition=stopCondition(report.platform,dz);
        entry.server=await ask(entry.condition);
        if (!entry.server) throw Error("Server did not reach "+name);
        await sleep(400);
        entry.player=await waitEv(expr,4000,"steady "+name);
        await shot("motion-"+name);
        return entry.player;
    };
    const block=async (dy,dz,id)=>{
        const at=[x,y+dy,z+dz];
        await waitForClient(at,id,waitEv);
        const condition="block "+at.join(" ")+" "+id;
        if (!await ask(condition)) throw Error("Movement obstacle differs on server");
        (report.blocks??=[]).push(condition);
    };
    await sendCommands([
        "/fill "+point(-2,-1,0)+" "+point(2,-1,7)+" minecraft:smooth_stone",
        "/fill "+point(-2,0,0)+" "+point(2,4,5)+" "+air,
        "/fill "+point(-2,0,6)+" "+point(2,2,6)+" "+rock
    ]);
    await block(0,6,rock);
    const start=()=>travelLoaded(driver,x,y,z,10);
    if (spec.inventory) {
        await start();
        await key("e","KeyE",69);
        await ahead("inventory-open");
        await chord(["W"],()=>ahead("inventory-moved"));
        await key("Escape","Escape",27);
        await ahead("inventory-closed");
    }
    if (spec.fence) {
        report.jumps=[];
        for (const cross of [false,true]) {
            const name=cross?"fence":"plain";
            if (cross) await chat("/setblock "+point(0,0,1)+" "+fence);
            await block(0,1,cross?fence:air);
            await start();
            await ahead(name+"-start");
            const j={cross};
            report.jumps.push(j);
            await chord(["W"],async()=>{
                if (cross) await ahead("fence-blocked");
                j.path=await recordJump(driver,y);
                j.peak=jumpPeak(j.path,report.platform,cross);
                if (!j.peak) throw Error("Missing "+name+" jump arc");
                await ahead(name+"-landed");
            },false);
            await block(0,1,cross?fence:air);
        }
    }
    if (spec.crawl) {
        const {binding,pose:requested}=spec.crawl;
        const bindingRead="("+readBindings+")()";
        await start();
        report.before=await ev(bindingRead);
        const assign=firstFreeKey(report.before,spec.crawl.assign);
        await assignKey(driver,binding,assign,"crawl",report.assignment={});
        report.after=await ev(bindingRead);
        if (!confirmAssignment(report.before,report.after,binding,assign) ||
            physicalKey(report.after,binding)!==assign) throw Error("Crawl binding did not take effect");
        await sendCommands(["/setblock "+point(0,0,1)+" "+air,
            "/fill "+point(-1,1,2)+" "+point(1,1,4)+" "+rock,
            "/setblock "+point(0,0,4)+" "+rock]);
        await block(0,1,air);
        await block(1,2,rock);
        await block(1,3,rock);
        await block(0,4,rock);
        const normal=await chordResult(driver,["W"],()=>ahead("standing"));
        if (normal.pose!=="STANDING") throw Error("Control did not stop upright");
        await chord([assign],async()=>{
            if ((await ahead("low")).pose!==requested) throw Error("Wrong crawl pose");
            const inside=await chordResult(driver,["W"],()=>ahead("tunnel"));
            if (inside.pose!==requested) throw Error("Lost pose inside passage");
        });
        // Remove only the temporary end stop. The low roof stays in place.
        await chat("/setblock "+point(0,0,4)+" "+air);
        await block(0,4,air);
        const end=await chordResult(driver,["W"],()=>ahead("upright"));
        if (end.pose!=="STANDING") throw Error("Crawl did not return to standing");
        await block(1,2,rock);
        await block(1,3,rock);
    }
    if (spec.ladder) await climb(driver,report.platform,report.ladder={});
    await block(0,6,rock);
}

async function chordResult(driver,keys,action) {
    let result;
    await driver.chord(keys,async()=>{result=await action();});
    return result;
}

export function obstacleChecks([x,y,z],spec) {
    const wall=[0,6,rock];
    const checks=[wall];
    if (spec.fence) for (const id of [air,fence]) checks.push([0,1,id],[0,1,id]);
    if (spec.crawl) checks.push([0,1,air],[1,2,rock],[1,3,rock],[0,4,rock],[0,4,air],[1,2,rock],[1,3,rock]);
    return [...checks,wall].map(([dy,dz,id])=>"block "+[x,y+dy,z+dz].join(" ")+" "+id);
}
