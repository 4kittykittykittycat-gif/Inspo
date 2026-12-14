import {preparePlatform} from "./menus.mjs";
import {aim,aimAtShape,selectInput,waitForClient} from "./workbench.mjs";
import {placementProbe} from "./travel.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

// A pair is placed far side first. The two fields refer to the first and
// second blocks respectively. Both must change when the connection is made.
export function readPairs(input) {
    if (!Array.isArray(input) || !input.length) throw Error("Expected block pairs");
    const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
    const prop=v=>typeof v==="string" && /^[a-z0-9_]+$/.test(v);
    return input.map((row,i)=>{
        const {item,block=item,diagonal,toggle}=row||{};
        if (!id(item) || !id(block) || Object.keys(row).some(k=>!["item","block","diagonal","toggle"].includes(k)) ||
            (diagonal===undefined)===(toggle===undefined) ||
            (diagonal!==undefined && (!Array.isArray(diagonal) || diagonal.length!==2 ||
                diagonal[0]===diagonal[1] || !diagonal.every(prop))) ||
            (toggle!==undefined && !prop(toggle))) throw Error("Invalid block pair "+(i+1));
        return diagonal ? {item,block,diagonal} : {item,block,toggle};
    });
}

export function pairLayout([x,y,z],{diagonal,toggle}) {
    const back=z+(diagonal?1:0);
    return [
        {at:[x+1,y,back+1],position:[x+1,y,back],property:diagonal?.[0]||toggle},
        {at:[x,y,z+1],position:[x,y,z],property:diagonal?.[1]||toggle}
    ];
}

// Serialized into the page. Use the level state, independently of the
// server predicates below. A missing property must never count as false.
export function clientProperty(at,key,value,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",bp="net/minecraft/core/BlockPos";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level=r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const pos=r.invokeStatic(bp,"containing","(DDD)L"+bp+";",at);
    const state=r.invokeVirtual(level,"getBlockState","(L"+bp+";)Lnet/minecraft/world/level/block/state/BlockState;",[pos]);
    const description=String(r.invokeVirtual(state,"toString","()Ljava/lang/String;",[]));
    const fields=/\[([^\]]+)\]$/.exec(description)?.[1].split(",") || [];
    return fields.includes(key+"="+value) && description;
}

async function checkPair(driver,entry,index) {
    const {chat,ask,count,waitEv,press,key,sleep,shot}=driver;
    const {block,item,diagonal,toggle}=entry;
    await preparePlatform(driver,entry);
    const [far,near]=entry.sites=pairLayout(entry.platform,entry);
    const blockIs=(site,id)=>ask("block "+site.at.join(" ")+" "+id);
    const missing=async site=>{
        if (!await blockIs(site,"minecraft:air")) throw Error("Occupied position "+site.at);
        await waitForClient(site.at,"minecraft:air",waitEv);
    };
    const verify=async (site,value)=>{
        if(!await blockIs(site,block+"["+site.property+"="+value+"]"))
            throw new FeatureFailure("Expected "+site.property+"="+value+" at "+site.at);
        await waitForClient(site.at,block,waitEv);
        return waitEv(`(${clientProperty})(${JSON.stringify(site.at)},"${site.property}",${value})`,
            20000,block+" "+site.property+"="+value);
    };
    const verifyPair=async value=>[await verify(far,value),await verify(near,value)];
    const remaining=()=>count("entity @s container.* "+item);
    const place=async (site,cost)=>{
        const [x,y,z]=site.at;
        site.floor=await aim(driver,site.position,0,60,[x,y-1,z]);
        await press("right",90);
        if(!await blockIs(site,block)) throw new FeatureFailure("Expected "+block+" at "+site.at);
        await waitForClient(site.at,block,waitEv);
        site.remaining=await remaining();
        if(site.remaining!==entry.before-cost) throw Error("Unexpected cost of "+item);
    };
    const frame=async label=>{
        await key("F1","F1",112);
        try {
            await sleep(1600);
            await shot("pair-"+index+"-"+label);
        } finally { await key("F1","F1",112); }
    };
    await missing(far);
    await missing(near);
    await selectInput(driver,item," 2");
    entry.before=await remaining();
    if(entry.before<2) throw Error("Missing pair stack");
    await place(far,1);
    entry.initial=await verify(far,false);
    await place(near,2);
    entry.joined=await verifyPair(!!diagonal);
    await selectInput(driver,"minecraft:stick");
    entry.target=await aimAtShape(driver,entry.platform,near.at);
    for(const site of entry.sites)
        await waitEv(`(${placementProbe})(${site.at.join(",")}).layers`,45000,"rendered pair");
    await frame("joined");
    if(toggle) {
        await press("right",100);
        entry.activated=await verifyPair(true);
        await frame("active");
        entry.newTarget=await aimAtShape(driver,entry.platform,near.at);
        await press("right",100);
        entry.reset=await verifyPair(false);
    }
    await chat("/gamemode creative");
    try {
        if(!await ask("entity @s[gamemode=creative]")) throw Error("Expected creative mode");
        entry.removal=await aimAtShape(driver,entry.platform,near.at);
        await press("left",120);
        await missing(near);
        entry.separated=await verify(far,false);
        await frame("separated");
        entry.last=await aimAtShape(driver,entry.platform,far.at);
        await press("left",120);
        await missing(far);
    } finally {
        await chat("/gamemode survival");
    }
    if(!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival mode");
    entry.removed=true;
}

export async function checkPairs(driver,pairs,results) {
    const failures=[];
    for(const pair of pairs) {
        const entry={...pair};
        results.push(entry);
        try {
            await checkPair(driver,entry,results.length);
        } catch(error) {
            if(!(error instanceof FeatureFailure) || !await driver.ev(driver.inWorld)) throw error;
            // The next case clears its own platform. Preserve the failure
            // and abort on any loss of input, connection or server reply.
            failures.push(entry.error=error.message);
        }
    }
    if(failures.length) throw new FeatureFailure(failures.join(", "));
}
