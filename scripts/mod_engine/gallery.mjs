// Mount the actual variant stacks in survival. Use the entity component
// and bounding box on the client, and the saved variant on the server.
import {isDeepStrictEqual as same} from "node:util";
import {preparePlatform} from "./menus.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {placementProbe} from "./travel.mjs";
import {travelLoaded} from "./visits.mjs";
import {entityProbe} from "./animals.mjs";
import {reopenWorld} from "./storage.mjs";

const painting="minecraft:painting",component="minecraft:painting/variant";
const backing="minecraft:quartz_block";
const uuid=s=>typeof s==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(s);

export function readGallery(data) {
    if (!Array.isArray(data) || data.length<2 || data.length>4 || data.some(entry=>
        !entry || Object.keys(entry).length!==3 || typeof entry.variant!=="string" ||
        !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(entry.variant) || entry.variant.length>92 ||
        ![1,3].includes(entry.width) || ![1,3].includes(entry.height)) ||
        new Set(data.map(e=>e.variant)).size!==data.length) throw Error("Expected distinct odd-size paintings");
    return data;
}

export function galleryWall([x,y,z],index) {
    x+=index*5;
    return {stand:[x,y,z],wall:[x,y+1,z+3],center:[x+.5,y+1.5,z+3-1/32]};
}

export function panelPresent(spec,center,p,old) {
    if (p?.alive!==true || p.targeted!==true || p.invisible!==false || !p.renderer || !p.entity ||
            !uuid(p.uuid) || p.id!==painting || p.variant!==spec.variant ||
            !Number.isSafeInteger(p.ticks) || p.ticks<0) return false;
    const match=(v,expected)=>Array.isArray(v) && v.length===3 &&
        expected.every((n,i)=>Number.isFinite(v[i]) && Math.abs(n-v[i])<.01);
    return match(p.position,center) && match(p.size,[spec.width,spec.height,1/16]) &&
        (!old || p.uuid===old.uuid && p.renderer===old.renderer && p.entity===old.entity);
}

function variantStack(spec) {
    return "["+component+"="+JSON.stringify(spec.variant)+"]";
}

export function galleryChecks(spec,plot,phase,identity,n) {
    const {stand:[x,y,z],wall,center}=plot;
    const lifted=phase==="collected";
    const checks=["entity @s[gamemode=survival,x="+(x+.5)+",y="+y+",z="+(z+.5+(lifted?2:0))+",distance=..0.12]",
        "block "+wall.join(" ")+" "+backing,"entity @e[type="+painting+",x="+center[0]+
        ",y="+center[1]+",z="+center[2]+",distance=..0.25]","items entity @s container.* "+painting];
    if (phase==="ready") checks.push("items entity @s weapon.mainhand "+painting+variantStack(spec));
    else if (phase==="mounted" || phase==="restored") {
        if (!uuid(identity)) throw Error("Invalid painting identity");
        checks.push("data entity "+identity+' {variant:"'+spec.variant+'"}');
    } else if (!lifted) throw Error("Invalid gallery phase");
    const present=phase==="restored" || phase==="mounted";
    // Every panel is mounted before the save. After rejoining, each
    // restored photo follows collection of the previous n-1 panels.
    const held=lifted ? n : phase==="restored" ? n-1 : phase==="ready" ? 1 : 0;
    return {checks,counts:[1,true,present?1:0,held,...(lifted?[]:[1])]};
}

export function galleryReplies(plan,obs) {
    return same(plan.checks,obs?.checks) && Array.isArray(obs?.replies) &&
        obs.replies.length===plan.counts.length && plan.counts.every((n,i)=>{
            const expected=n===true?"Test passed":n?"Test passed. Count: "+n:"Test failed";
            return typeof obs.replies[i]==="string" && obs.replies[i].endsWith("[CHAT] "+expected);
        });
}

export function galleryEvidence(spec,r) {
    if (!r?.world?.trim?.() || r.disconnected!==true || r.reopened!==true || r.before!==0 ||
        !Array.isArray(r.platform) || r.platform.length!==3 || !r.platform.every(Number.isSafeInteger) ||
        !Array.isArray(r.panels) || r.panels.length!==spec.length) return false;
    const seen=new Set();
    for (const [i,art] of spec.entries()) {
        const p=r.panels[i],plot=galleryWall(r.platform,i);
        if (!same(p?.art,art) || !same(p.plot,plot) || p.empty!==true ||
            p.hit?.face!=="NORTH" || !same(p.hit.target,plot.wall) || p.hit.layers!==true ||
            !panelPresent(art,plot.center,p.mounted?.entity) ||
            !panelPresent(art,plot.center,p.restored?.entity,p.mounted.entity) ||
            p.gone!==true || p.recovered!==i+1) return false;
        const id=p.mounted.entity.uuid;
        if (seen.has(id)) return false;
        seen.add(id);
        for (const k of ["ready","mounted","restored","collected"])
            if (!galleryReplies(galleryChecks(art,plot,k,id,i+1),p[k])) return false;
    }
    return true;
}

export async function runGallery(driver,spec,r) {
    const {ev,waitEv,query,shot,key,sleep,sendCommands,press,count}=driver;
    await preparePlatform({...driver,saveFloor:204},r);
    const [x,y,z]=r.platform,end=x+5*(spec.length-1)+2;
    const inventory=()=>count("entity @s container.* "+painting);
    r.before=await inventory();
    if (r.before!==0 || await driver.ask("items entity @s hotbar.6 *"))
        throw Error("Gallery needs no previous paintings and an empty seventh slot");
    await sendCommands(["/fill "+[x-2,y-1,z-1,end,y-1,z+3,"minecraft:smooth_stone"].join(" "),
        "/fill "+[x-2,y,z,end,y+4,z+2,"minecraft:air"].join(" "),
        "/fill "+[x-2,y,z+3,end,y+4,z+3,backing].join(" ")]);
    const scan=p=>"("+entityProbe+")("+JSON.stringify(painting)+","+JSON.stringify(p.plot.center)+
        ",undefined,false,false,"+JSON.stringify(component)+",false,true)";
    const check=async (p,phase,n)=>{
        const row=p[phase]??={};
        const plan=galleryChecks(p.art,p.plot,phase,p.mounted?.entity?.uuid,n);
        row.checks=plan.checks;
        row.replies=await query(plan.checks);
        if (!galleryReplies(plan,row)) throw Error("Gallery server check "+phase+" "+n);
    };
    const photo=async (p,phase,n)=>{
        const entity=await waitEv("((p)=>p?.targeted && p)("+scan(p)+")",25000,"target painting "+n);
        const old=p.mounted?.entity;
        p[phase]={entity};
        if (!panelPresent(p.art,p.plot.center,entity,old)) throw Error("Unexpected painting "+n+" "+phase);
        await check(p,phase,n);
        await key("F1","F1",112);
        try {
            await sleep(700);
            await shot("gallery-"+phase+"-"+n);
        } finally {
            await key("F1","F1",112);
        }
    };
    r.panels=[];
    for (const [i,art] of spec.entries()) {
        const plot=galleryWall(r.platform,i),p={art,plot};
        r.panels.push(p);
        await travelLoaded(driver,...plot.stand,0);
        await waitForClient(plot.wall,backing,waitEv);
        await waitEv("("+placementProbe+")("+plot.wall.join(",")+").layers",45000,"rendered gallery wall");
        p.empty=!await ev(scan(p));
        if (!p.empty) throw Error("Painting already present");
        await selectInput(driver,painting,variantStack(art));
        await check(p,"ready",i+1);
        p.hit=await aim(driver,plot.stand,0,0,plot.wall);
        if (p.hit.face!=="NORTH" || !p.hit.layers) throw Error("Gallery support is not visible");
        await press("right",100);
        await photo(p,"mounted",i+1);
    }
    await reopenWorld({...driver,shot:name=>shot("gallery-"+name)},r);
    await key("9","Digit9",57);
    if (await driver.ask("items entity @s weapon.mainhand *")) throw Error("Expected empty hand");
    for (const [i,p] of r.panels.entries()) {
        const [a,b,c]=p.plot.stand;
        await travelLoaded(driver,a,b,c,0);
        await photo(p,"restored",i+1);
        await press("left",90);
        p.gone=await waitEv("!"+scan(p),20000,"removed painting");
        await travelLoaded(driver,a,b,c+2,0);
        await sleep(1200);
        p.recovered=await inventory();
        await check(p,"collected",i+1);
        await shot("gallery-collected-"+(i+1));
    }
    if (!galleryEvidence(spec,r)) throw Error("Incomplete painting evidence");
}
