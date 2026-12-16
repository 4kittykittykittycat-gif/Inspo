// Compare a level gaze and a downward gaze on exactly the same ladder.
// Record client ticks, not render frames or wall time. Each endpoint is
// independently checked on the integrated server while in survival.
import {travelLoaded} from "./visits.mjs";
import {checkPlane,planeAgrees} from "./area_tools.mjs";
import {isDeepStrictEqual as same} from "node:util";

export function ladderPlan([x,y,z]) {
    const cells=[-1,0,5,11,17,23,24].map(h=>[x,y+h,z]).concat([[x,y,z+1],[x,y+23,z+1]]);
    const ids=["minecraft:smooth_stone",...Array(5).fill("minecraft:ladder"),
        "minecraft:glass","minecraft:stone","minecraft:stone"];
    return {cells,ids,states:ids.map(id=>id==="minecraft:ladder"?id+"[facing=north]":id)};
}

export function ladderStop([x,y,z],high) {
    return "entity @s[gamemode=survival,x="+(x+.5)+",y="+(high?y+22.2:y)+
        ",z="+(z+.5)+",distance=.."+(high?"0.35":"0.12")+"]";
}

// This runs inside the tab. The player object is updated in place.
export function traceLadder(up,base) {
    const path=[];
    let finish,closed=false;
    const complete=new Promise(resolve=>{finish=resolve;});
    const timer=setTimeout(stop,60000);
    const unsubscribe=EaglerMods.onTick((state,tick)=>{
        const p=state.player;
        if (!p) return stop();
        const h=p.y-base;
        if (!path.length && (up?h<=.01:h>=22.12)) return;
        path.push({tick,x:p.x,y:p.y,z:p.z,pitch:p.pitch,ground:p.onGround});
        if (path.length>=400 || (up?h>=22.1:p.onGround && Math.abs(h)<.05)) stop();
    });
    function stop() {
        if (closed) return;
        closed=true;
        clearTimeout(timer);
        unsubscribe();
        finish(path);
    }
    return {complete,stop};
}

// Exclude the initial contact and the cap from speed measurements.
// Reject paths that skip a tick, leave the ladder or change the gaze.
export function ladderRates(path,[x,y,z],pitch,up) {
    if (!Array.isArray(path) || path.length<30 || path.length>400) return;
    let last=up?0:22.2;
    for (let i=0;i<path.length;i++) {
        const p=path[i];
        if (!Number.isSafeInteger(p?.tick) || p.tick<0 || i && p.tick!==path[i-1].tick+1 ||
            ![p.x,p.y,p.z,p.pitch].every(Number.isFinite) || Math.abs(p.x-x-.5)>.08 ||
            Math.abs(p.z-z-.5)>.08 || Math.abs(p.pitch-pitch)>.1 || typeof p.ground!=="boolean") return;
        const h=p.y-y,delta=up?h-last:last-h;
        if (h<-.03 || h>22.23 || delta<-.025 || delta>.65 || (p.ground && (up || i!==path.length-1))) return;
        last=h;
    }
    if (up ? last<22.1 : last>.03 || !path.at(-1).ground) return;
    const span=(lo,hi)=>{
        const a=path.filter(p=>p.y-y>=lo && p.y-y<=hi);
        if (a.length<6) return 0;
        return Math.abs(a.at(-1).y-a[0].y)/(a.length-1);
    };
    const low=span(1,7),high=span(15,21);
    if (!low || !high) return;
    return {low,high,ticks:path.length};
}

export function climbingEvidence(at,r) {
    const plan=ladderPlan(at);
    if (!same(r?.cells,plan.cells) || !Array.isArray(r.trials) || r.trials.length!==2) return false;
    for (const check of [r.before,r.after])
        if (check?.clientTimeout || !same(check?.states,plan.states) || !same(check?.expected,plan.ids) ||
                !planeAgrees(check.blocks,plan.ids,check.replies)) return false;
    for (const [i,pitch] of [0,89].entries()) {
        const trial=r.trials[i];
        if (trial?.pitch!==pitch || trial.key!=="W" || !Array.isArray(trial.stops) || trial.stops.length!==3 ||
                ![false,true,false].every((high,j)=>trial.stops[j]?.command===ladderStop(at,high) &&
                    trial.stops[j].reply?.endsWith("[CHAT] Test passed. Count: 1"))) return false;
        const up=ladderRates(trial.ascent,at,pitch,true),down=ladderRates(trial.descent,at,pitch,false);
        if (!up || !down || !same(up,trial.up) || !same(down,trial.down) ||
                up.high<.22 || up.high<up.low*1.25) return false;
        if (i===0) {
            if (![down.low,down.high].every(speed=>speed>.14 && speed<.16)) return false;
        } else if (down.high<.3 || down.low<down.high*1.1 || down.ticks*2>=r.trials[0].down.ticks) return false;
    }
    return true;
}

export async function climb(driver,at,r) {
    const {ev,sendCommands,shot,waitEv,query,chord}=driver;
    const [x,y,z]=at,plan=ladderPlan(at);
    r.cells=plan.cells;
    const pos=(h,dz=0)=>[x,y+h,z+dz].join(" ");
    await sendCommands(["/fill "+pos(0,1)+" "+pos(23,1)+" minecraft:stone",
        "/fill "+pos(0)+" "+pos(23)+" minecraft:ladder[facing=north]",
        "/setblock "+pos(24)+" minecraft:glass"]);
    const check=o=>checkPlane(driver,plan.cells,plan.ids,o,plan.states);
    await check(r.before={});
    await travelLoaded(driver,x,y,z-2,-50);
    await shot("ladder-lane");
    const slot='globalThis[Symbol.for("webcraft.probe.ladder")]';
    const arm=up=>ev("void ("+slot+"=("+traceLadder+")("+up+","+y+"))");
    const path=()=>ev(slot+".complete",65000);
    r.trials=[];
    for (const pitch of [0,89]) {
        const t={pitch,key:"W",stops:[]};
        r.trials.push(t);
        const verify=async high=>{
            const command=ladderStop(at,high),[reply]=await query([command]);
            t.stops.push({command,reply});
            if (!reply.endsWith("[CHAT] Test passed. Count: 1")) throw Error("Server ladder stop mismatch");
        };
        await travelLoaded(driver,x,y,z,pitch);
        await waitEv("((p,x,y,z,r)=>p.onGround && Math.hypot(p.x-x,p.y-y,p.z-z)<.09 && "+
            "Math.abs(p.pitch-r)<.1)(EaglerMods.getState().player,"+[x+.5,y,z+.5,pitch].join(",")+")",
            15000,"ready at ladder");
        await verify(false);
        try {
            await arm(true);
            await chord(["W"],async()=>{
                t.ascent=await path();
                t.up=ladderRates(t.ascent,at,pitch,true);
                if (!t.up) throw Error("Invalid ascent at pitch "+pitch);
                await verify(true);
                await shot("ladder-top-"+pitch);
                await arm(false);
            },false);
            t.descent=await path();
            t.down=ladderRates(t.descent,at,pitch,false);
            if (!t.down) throw Error("Invalid descent at pitch "+pitch);
            await verify(false);
            await shot("ladder-ground-"+pitch);
        } finally {
            await ev(slot+"?.stop(); delete "+slot);
        }
    }
    await check(r.after={});
    if (!climbingEvidence(at,r)) throw Error("Expected sustained climbing acceleration and faster descent looking down");
}
