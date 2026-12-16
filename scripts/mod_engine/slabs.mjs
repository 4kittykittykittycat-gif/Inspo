import {preparePlatform} from "./menus.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {clientProperty} from "./pairs.mjs";
import {placementProbe} from "./travel.mjs";

export function readSlabs(data) {
    const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
    if (!Array.isArray(data) || !data.length || data.some(r=>!id(r?.block) || !id(r.tool) ||
            r.block===r.tool || Object.keys(r).length!==2)) throw Error("Expected slab block and tool pairs");
    return data;
}

// Face the north side from two blocks away. The eye is 1.62 above the
// floor and the front face is half a block closer than the block centre.
export function slabTrial([x,y,z],upper) {
    const hitHeight=upper ? .75 : .25;
    const pitch=(dy,d)=>Math.atan2(dy,d)*180/Math.PI;
    return {at:[x,y,z+2],place:[pitch(1.62,2),pitch(1.12,2)],side:pitch(1.62-hitHeight,1.5),
        hitHeight,remove:upper?"top":"bottom",remain:upper?"bottom":"top"};
}

export function aimedAtHalf(hit,{at,hitHeight}) {
    return hit?.layers===true && hit.face==="NORTH" && hit.target?.length===3 && hit.location?.length===3 &&
        at.every((v,i)=>v===hit.target[i] && Number.isFinite(hit.location[i]) &&
            Math.abs(hit.location[i]-v-[.5,hitHeight,0][i])<.05);
}

// A drop can bounce off either face of the half left behind. The player
// visits floor positions in survival. Never move or replace a dropped item.
export function pickupRoute([x,y,z],height) {
    const points=[[x+.5,y+height,z+.5]];
    for (const d of [1,2]) {
        for (const dx of [-d,0,d]) for (const dz of [-d,0,d]) {
            if (dx || dz) points.push([x+.5+dx,y,z+.5+dz]);
        }
    }
    return points;
}

export async function collectSlab(driver,entry,height,n) {
    const {chat,ask,count,sleep}=driver;
    const path=[];
    entry.routes.push(path);
    const expected=n-1;
    for (const at of pickupRoute(entry.trial.at,height)) {
        const where=at.join(" ");
        await chat("/tp @s "+where+" 0 60");
        if (!await ask(`entity @s[gamemode=survival,x=${at[0]},y=${at[1]},z=${at[2]},distance=..0.3]`))
            throw Error("Slab pickup position not confirmed");
        await sleep(path.length ? 500 : 1100);
        const total=await count("entity @s container.* "+entry.block);
        path.push({at,total});
        if (total===n) {
            entry.pickups.push(total);
            return;
        }
        if (total!==expected) throw Error("Unexpected slab count "+total+" before collecting "+n);
    }
    throw Error("Missing slab after survival pickup route");
}

async function testSlab(driver,entry,prefix) {
    const {ask,waitEv,press,sleep,count,chat,shot}=driver;
    await preparePlatform(driver,entry);
    const {block,tool,platform}=entry;
    const trial=entry.trial=slabTrial(platform,entry.upper);
    const {at,remain}=trial,[x,y,z]=at,floor=[x,y-1,z];
    const property=type=>"("+clientProperty+")("+JSON.stringify(at)+",'type','"+type+"')";
    const stock=()=>count("entity @s container.* "+block);
    const check=async type=>{
        const id=type==="air"?"minecraft:air":block;
        if (!await ask("block "+at.join(" ")+ " "+id+(type==="air"?"":"[type="+type+"]")))
            throw Error("Server slab mismatch at "+at+" expected "+type);
        await waitForClient(at,id,waitEv);
        if (type==="air") return id;
        return waitEv(property(type),20000,"client slab "+type);
    };
    const proof=async label=>{
        await waitEv("("+placementProbe+")("+at.join(",")+").layers",45000,"rendered slab section");
        if (!await ask("entity @s[gamemode=survival]")) throw Error("Slab test requires survival");
        await sleep(650);
        await shot(prefix+"-"+label);
    };
    // Extend the landing area beyond the far edge of the normal test pad.
    await chat(`/fill ${x-3} ${y-1} ${z+2} ${x+3} ${y-1} ${z+3} minecraft:smooth_stone`);
    if (!await ask(`block ${x} ${y-1} ${z+2} minecraft:smooth_stone`)) throw Error("Missing pickup floor");
    const loose=`entity @e[type=minecraft:item,x=${x+.5},y=${y},z=${z+.5},distance=..5,nbt={Item:{id:"${block}"}}]`;
    if (await ask(loose)) throw Error("Loose slabs on the platform before placement");
    entry.initial=await check("air");
    await selectInput(driver,block," 2");
    entry.before=await stock();
    if (entry.before<2) throw Error("Missing slab pair");
    entry.placements=[];
    for (const [i,type] of ["bottom","double"].entries()) {
        const placed={type};
        entry.placements.push(placed);
        placed.hit=await aim(driver,platform,0,trial.place[i],i?at:floor);
        if (placed.hit.face!=="UP") throw Error("Expected upward slab placement");
        await press("right",90);
        placed.state=await check(type);
        placed.total=await stock();
        if (placed.total!==entry.before-1-i) throw Error("Slab placement cost mismatch");
    }
    await selectInput(driver,tool);
    const ray="("+placementProbe+")("+at.join(",")+",undefined,true)";
    const selectHalf=async plan=>{
        // After pickup the player is standing on the slab. Aim from the
        // platform again before checking the ray on the remaining half.
        await aim(driver,platform,0,plan.side,at);
        const aimed="(h=>("+aimedAtHalf+")(h,"+JSON.stringify(plan)+") && h)("+ray+")";
        return waitEv(aimed,20000,"selected slab half");
    };
    entry.hit=await selectHalf(trial);
    await proof("double");
    entry.finalHit=await selectHalf(trial);
    // Release on the first client change, including a transient air
    // prediction. Then check the authoritative result in both realms.
    await press("left",()=>waitEv("!("+property("double")+")",20000,"split double slab"));
    await sleep(1100);
    entry.remaining=await check(remain);
    await proof("single");
    entry.pickups=[];
    entry.routes=[];
    await collectSlab(driver,entry,remain==="top"?1:.5,entry.before-1);
    if (await ask(loose)) throw Error("Extra slab after first pickup");
    entry.confirmed=await check(remain);
    entry.last=await selectHalf(slabTrial(platform,!entry.upper));
    await press("left",()=>waitEv("!("+property(remain)+")",20000,"break remaining slab"));
    await sleep(1100);
    entry.removed=await check("air");
    await proof("removed");
    await collectSlab(driver,entry,0,entry.before);
    if (await ask(loose)) throw Error("Extra slab after second pickup");
}

export async function checkSlabs(driver,cases,entries) {
    for (const spec of cases) for (const upper of [true,false]) {
        const entry={...spec,upper};
        entries.push(entry);
        await testSlab(driver,entry,"slab-"+entries.length);
    }
}
