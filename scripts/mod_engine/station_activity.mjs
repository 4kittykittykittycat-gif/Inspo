import {entityProbe,validateAnimal} from "./animals.mjs";
import {blockData} from "./face_storage.mjs";
import {aim} from "./workbench.mjs";

const id=value=>typeof value==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);

// The expected cost is fixed before play. Feeding uses one item per adult.
// Exchanges have a single payment and a list of distinct permitted drops.
export function readActivity({kind,entity,rewards,...rest},inputs) {
    const [input]=inputs;
    if (!id(entity) || Object.keys(rest).length || inputs.length!==1 || input.damage)
        throw Error("Expected a living entity and one station input");
    if (kind==="breed") {
        if (rewards!==undefined || input.count!==3) throw Error("Feed two adults and leave one item");
        return {kind,entity};
    }
    if (kind!=="exchange" || input.count!==1 || !Array.isArray(rewards) || !rewards.length ||
            new Set(rewards.map(r=>r?.id)).size!==rewards.length ||
            !rewards.every(r=>r && id(r.id) && r.id!==input.item && Number.isInteger(r.min) &&
                Number.isInteger(r.max) && r.min>=1 && r.min<=r.max && r.max<=64 && Object.keys(r).length===3))
        throw Error("Invalid station payment or rewards");
    return {kind,entity,rewards};
}

// Only accept the exact remainder or a single allowed payout. Ignore the
// player inventory here. It is counted independently by the server.
export function activityOutput(menu,spec) {
    if (!menu || menu.carried) return null;
    const [input]=spec.inputs;
    const slots=menu.slots.filter(s=>!s.player && s.stack);
    if (slots.length!==1) return null;
    const [{index,stack}]=slots;
    if (spec.activity.kind==="breed") {
        if (index!==input.index || stack.id!==input.item || stack.count!==1) return null;
    } else if (index===input.index || !spec.activity.rewards.some(r=>r.id===stack.id &&
            Number.isInteger(stack.count) && stack.count>=r.min && stack.count<=r.max)) return null;
    return [{index,...stack}];
}

export function validateGroup(mobs,kind) {
    const breeding=kind==="breed";
    if (mobs.length!==(breeding?3:1) || new Set(mobs.map(m=>m.uuid)).size!==mobs.length ||
            mobs.filter(m=>m.baby).length!==(breeding?1:0)) throw Error("Unexpected station visitors");
    for (const mob of mobs) validateAnimal(mob);
}

// The player already supplied and reloaded the station. Introduce the
// visitors in an empty, enclosed cell immediately behind it. Only normal
// game ticks can consume the stored item, breed an animal or pay out loot.
export async function runActivity(driver,platform,s,prefix) {
    const {chat,ask,count,ev,waitEv,shot,sleep}=driver;
    const [x,y,z]=platform,dx=s.at[0]-x,dz=s.at[2]-z;
    const {kind,entity}=s.activity,breeding=kind==="breed";
    const at=(d,u,v)=>[x+d*dx+u*dz,y+v,z+d*dz-u*dx];
    const [cx,,cz]=at(2,0,0),center=[cx+0.5,y,cz+0.5];
    const report=s.visitors={center};
    const probe="("+entityProbe+")("+JSON.stringify(entity)+","+JSON.stringify(center)+",undefined,true)";
    const region="@e[type="+entity+",x="+center[0]+",y="+y+",z="+center[2]+",distance=..2.5]";
    const stored=what=>count("block "+s.at.join(" ")+" container.* "+what);
    const [{item,count:initial}]=s.inputs;
    if (await ask("entity "+region) || (await ev(probe)).length) throw Error("Occupied station pen");
    report.initial=await stored(item);
    if (report.initial!==initial || await stored("*")!==initial) throw Error("Missing station payment");
    if (!breeding) {
        await chat("/difficulty normal");
        await chat("/item replace entity @s armor.head with minecraft:golden_helmet");
        if (!await ask("items entity @s armor.head minecraft:golden_helmet")) throw Error("Missing headgear");
    }
    const wall=(a,b)=>chat("/fill "+a.join(" ")+" "+b.join(" ")+" minecraft:glass");
    for (const side of [-1,1]) await wall(at(1,side,0),at(3,side,2));
    await wall(at(3,0,0),at(3,0,2));
    await wall(at(1,0,2),at(2,0,2));
    // A low feeding block doubles as a step. Without a front pane the
    // adults can climb it and push the player away from the container.
    if (breeding) await wall(at(1,0,1),at(1,0,1));
    if (!await ask("block "+[cx,y-1,cz].join(" ")+" minecraft:smooth_stone") ||
            !await ask("block "+[cx,y,cz].join(" ")+" minecraft:air"))
        throw Error("Station pen needs a clear floor");
    const yaw=Math.atan2(-dx,dz)*180/Math.PI;
    report.view=await aim(driver,platform,yaw,6,at(breeding?1:3,0,1));
    const data=breeding?"{PersistenceRequired:1b}":"{PersistenceRequired:1b,IsImmuneToZombification:1b}";
    for (let i=0;i<(breeding?2:1);i++) await chat("/summon "+entity+" "+center.join(" ")+" "+data);
    report.arrived=await waitEv("((g)=>g.length>="+(breeding?2:1)+" && g)("+probe+")",30000,"station visitors");
    if (!await ask("entity "+region)) throw Error("No visitors at the station");
    await shot(prefix+"-visitors");
    const deadline=Date.now()+180000;
    const remaining=breeding?1:0;
    do {
        await sleep(1700);
        report.remaining=await stored(item);
        report.total=await stored("*");
        report.group=await ev(probe);
        if (report.remaining===remaining && report.total>0 &&
                (!breeding || report.group.length===3)) break;
    } while (Date.now()<deadline);
    report.after=await blockData(driver,s.at);
    if (report.remaining!==remaining || report.total<=0) throw Error("Unexpected station consumption");
    validateGroup(report.group,kind);
    for (const mob of report.group) {
        if (mob.id!==entity || !await ask("entity "+mob.uuid)) throw Error("Missing visitor on server");
    }
    if (!report.arrived.every(m=>report.group.some(g=>g.uuid===m.uuid))) throw Error("Station visitors changed");
    await shot(prefix+"-processed");
}

export async function confirmPayout(driver,s,output) {
    const [stack]=output;
    const actual=await driver.count("block "+s.at.join(" ")+" container.* "+stack.id);
    if (actual!==stack.count || actual!==s.visitors.total ||
            !s.visitors.after.includes(JSON.stringify(stack.id)))
        throw Error("Server station contents disagree with the payout");
}
