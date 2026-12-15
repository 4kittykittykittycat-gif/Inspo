import {preparePlatform} from "./menus.mjs";
import {aim,alignCamera,waitForClient} from "./workbench.mjs";
import {cutEvent} from "./harvest.mjs";
import {reopenWorld} from "./storage.mjs";

const cart="minecraft:minecart",rider="minecraft:chicken";
const validId=id=>typeof id==="string" && /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(id);
const solid=p=>Array.isArray(p)&&p.length===3&&p.every(Number.isSafeInteger);
const at=(p,q)=>solid(p)&&solid(q)&&p.every((n,i)=>n===q[i]);

export function readPasture(data) {
    if (!data || !Object.keys(data).length || Object.entries(data).some(([k,v])=>
        !["passenger","herd"].includes(k) || v!==true)) throw Error("Invalid livestock trial");
    return data;
}

// Return only identity, position and ride state of the observed entities.
// This is serialized into the browser. Do not invoke an interaction here.
export function animalView(ids=[],r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",e="net/minecraft/world/entity/";
    const call=(o,n,d)=>r.invokeVirtual(o,n,d,[]);
    const game=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(game,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    const hit=r.getField(game,mc,"hitResult","Lnet/minecraft/world/phys/HitResult;");
    const id=o=>o ? String(call(o,"getStringUUID","()Ljava/lang/String;")) : null;
    const target=hit && r.isInstanceOf(hit,"net/minecraft/world/phys/EntityHitResult") ?
        call(hit,"getEntity","()L"+e+"Entity;") : null;
    const vehicle=o=>id(call(o,"getVehicle","()L"+e+"Entity;"));
    const view={player:id(player),mounted:vehicle(player),target:id(target),entities:[]};
    const level=r.getField(game,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const list=call(level,"entitiesForRendering","()Ljava/lang/Iterable;");
    const it=r.invokeInterface(list,"java/lang/Iterable","iterator","()Ljava/util/Iterator;",[]);
    const next=(n,d)=>r.invokeInterface(it,"java/util/Iterator",n,d,[]);
    while (next("hasNext","()Z")) {
        const o=next("next","()Ljava/lang/Object;");
        const type=call(o,"getType","()L"+e+"EntityType;");
        const key=r.invokeStatic(e+"EntityType","getKey","(L"+e+"EntityType;)Lnet/minecraft/resources/Identifier;",[type]);
        const kind=String(call(key,"toString","()Ljava/lang/String;"));
        if (!ids.includes(kind)) continue;
        const position=["getX","getY","getZ"].map(n=>call(o,n,"()D"));
        if (Math.abs(position[1]-call(player,"getY","()D"))>5) continue;
        const living=r.isInstanceOf(o,e+"LivingEntity");
        view.entities.push({kind,id:id(o),vehicle:vehicle(o),position,alive:!!call(o,"isAlive","()Z"),
            ...(living?{health:call(o,"getHealth","()F")}:{})});
    }
    return view;
}

const view=ids=>"("+animalView+")("+JSON.stringify(ids)+")";

async function setup(driver,row,y) {
    await preparePlatform({...driver,saveFloor:y},row);
    await driver.chat("/item replace entity @s hotbar.8 with minecraft:air");
    await driver.key("9","Digit9",57);
    await driver.waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",15000,"empty hand");
    row.survival=await driver.ask("entity @s[gamemode=survival]") &&
        !await driver.ask("items entity @s weapon.mainhand *") && !await driver.ask("items entity @s weapon.offhand *");
    if (!row.survival) throw Error("Expected survival and empty hands");
}

function samePassenger(v,row,riding) {
    const c=v?.entities?.find(o=>o.kind===cart),p=v?.entities?.find(o=>o.kind===rider);
    return v?.player===row.player && v.mounted===null && v.entities.length===2 &&
        !!c?.alive && c.id===row.cart && !!p?.alive && p.id===row.rider && p.health===4 &&
        p.vehicle===(riding?row.cart:null);
}

export function passengerEvidence(row) {
    if (!solid(row?.platform) || row.survival!==true || ![row.cart,row.player,row.rider].every(validId) ||
        new Set([row.cart,row.player,row.rider]).size!==3) return false;
    for (const [k,shift] of [["plain",false],["shift",true]]) {
        const p=row[k];
        if (p?.side!=="server" || p.type!=="POSE" || p.dimension!=="minecraft:overworld" ||
            p.hand!=="MAIN_HAND" || p.item!=="minecraft:air" ||
            p.shift!==shift || p.crouch!==shift || !at(p.at,row.platform) || !Number.isSafeInteger(p.tick)) return false;
    }
    if (row.plain.tick>=row.shift.tick) return false;
    for (const key of ["initial","control","released","restored"]) {
        const mounted=key==="initial" || key==="control";
        const s=row[key];
        if (!samePassenger(s?.view,row,mounted) || s.cart!==true || s.rider!==true || s.passenger!==mounted ||
                (mounted && s.view.target!==row.cart)) return false;
    }
    return row.disconnected===true && row.reopened===true && !!row.world;
}

async function passengers(driver,row) {
    const {waitEv,chat,ask,shot,chord,press,sleep,log,waitLog}=driver;
    // The restored passenger and its cart stay in the world. Keep them
    // clear of later spawn-egg targets on the standard floor at y=220.
    await setup(driver,row,188);
    const [x,y,z]=row.platform;
    const read=view([cart,rider]);
    await chat("/summon "+cart+" "+(x+.5)+" "+y+" "+(z+2.5)+' {Passengers:[{id:"'+rider+'",NoAI:1b}]}');
    await alignCamera(driver,row.platform,0,37.5);
    const ready=await waitEv("((r)=>r.entities.length===2 && r.entities.find(e=>e.kind==='"+
        cart+"' && e.id===r.target) && r)("+read+")",20000,"aiming at occupied cart");
    row.cart=ready.target;
    row.player=ready.player;
    row.rider=ready.entities.find(e=>e.kind===rider)?.id;
    if (![row.cart,row.player,row.rider].every(validId)) throw Error("Missing passenger identities");
    async function check(key,riding) {
        const s=row[key]={};
        const on="((r)=>r.entities.some(e=>e.id==='"+row.rider+"' && e.vehicle==="+
            JSON.stringify(riding?row.cart:null)+") && r)("+read+")";
        s.view=await waitEv(on,20000,"client ride state "+key);
        s.cart=await ask("entity "+row.cart);
        s.rider=await ask("entity "+row.rider);
        s.passenger=await ask("data entity "+row.cart+" Passengers[0]");
        if (!s.cart || !s.rider || s.passenger!==riding || !samePassenger(s.view,row,riding))
            throw Error("Passenger mismatch "+key);
        await shot("passenger-"+key);
    }
    async function use(key,shift) {
        const i=await waitLog(/WEBCRAFT_POSE /,30000,"pose before interaction",log.length);
        const p=row[key]=cutEvent(log[i]);
        if (p?.shift!==shift || p.crouch!==shift) throw Error("Unexpected interaction pose");
        await waitEv("("+read+").target==='"+row.cart+"'",10000,"target cart");
        await press("right",75);
        await sleep(700);
    }
    await check("initial",true);
    await use("plain",false);
    await check("control",true);
    await chord(["Shift"],()=>use("shift",true));
    await check("released",false);
    await reopenWorld({...driver,shot:key=>shot("passenger-"+key)},row);
    await check("restored",false);
    if (!passengerEvidence(row)) throw Error("Incomplete passenger trial");
}

// Match the exact signed 4-int encoding used for saved UUIDs. An attacker
// reference on an uninjured neighbor distinguishes alarm propagation from
// incidental movement after the player's hit.
export function attackConditions(uuid) {
    if (!validId(uuid)) throw Error("Invalid player UUID");
    const ints=uuid.replaceAll("-","").match(/.{8}/g).map(s=>parseInt(s,16)|0);
    const ref=(tag,field)=>"entity @e[tag="+tag+",nbt={"+field+":[I;"+ints.join(",")+"]}]";
    const hp=(tag,n)=>"entity @e[tag="+tag+",nbt={Health:"+n+".0f}]";
    return [ref("probe_first","last_hurt_by_mob"),ref("probe_first","last_hurt_by_player"),
        ref("probe_second","last_hurt_by_mob"),ref("probe_second","last_hurt_by_player"),
        ref("probe_guard","last_hurt_by_mob"),hp("probe_first",7),hp("probe_second",8),hp("probe_guard",10)];
}

const clean=[false,false,false,false,false,false,true,true];
const alarm=[true,true,true,false,false,true,true,true];

function matches(row,id,expected) {
    const conditions=attackConditions(id);
    return Array.isArray(row?.conditions) && row.conditions.length===conditions.length &&
        Array.isArray(row.replies) && row.replies.length===conditions.length &&
        conditions.every((c,i)=>c===row.conditions[i] && (expected[i] ?
            /\[CHAT\] Test passed\. Count: 1$/ : /\[CHAT\] Test failed$/).test(row.replies[i]));
}

export function herdEvidence(row) {
    if (row?.survival!==true || !solid(row.platform) || !validId(row.player) ||
        row.grass!==true || row.unbroken!==true || row.blockHits!==0 || row.plain!==true) return false;
    const [x,y,z]=row.platform;
    if (!at(row.aim?.target,[x,y,z+1]) || !matches(row.before,row.player,clean) ||
        !matches(row.after,row.player,alarm) || !validId(row.target) ||
        row.initial?.target!==row.target || row.initial?.player!==row.player ||
        row.final?.player!==row.player || row.initial.mounted!==null || row.final.mounted!==null) return false;
    const first=row.initial.entities,last=row.final.entities;
    if (first?.length!==3 || last?.length!==3 || new Set(first.map(m=>m.id)).size!==3 ||
        first.filter(m=>m.kind==="minecraft:sheep").length!==2 ||
        first.filter(m=>m.kind==="minecraft:cow").length!==1) return false;
    let moved=false;
    for (const m of first) {
        const n=last.find(o=>o.id===m.id),victim=m.id===row.target,sheep=m.kind==="minecraft:sheep";
        if (!n || !m.alive || !n.alive || !validId(m.id) || m.kind!==n.kind ||
            m.health!==(sheep?8:10) || n.health!==(victim?7:m.health) || victim&&!sheep ||
            ![m,n].every(e=>Array.isArray(e.position)&&e.position.length===3&&e.position.every(Number.isFinite))) return false;
        const [mx,my,mz]=m.position;
        if (Math.abs(my-y)>.1 || Math.hypot(mx-x-.5,mz-z-.5)>7 ||
            victim && (Math.abs(mx-x-.5)>.1 || mz-z<2.5 || mz-z>3.1)) return false;
        if (sheep && !victim) moved=Math.hypot(n.position[0]-mx,n.position[2]-mz)>.5;
    }
    return moved && first.some(m=>m.id===row.target);
}

async function herd(driver,row) {
    const {ask,chat,query,waitEv,ev,shot,log,press}=driver;
    await setup(driver,row,204);
    const [x,y,z]=row.platform;
    // A broad, dry pen leaves pathfinding room in all directions. One
    // stationary victim keeps the same ray through the plant for both
    // controls. Its AI and the navigation of the other animals stay on.
    const grass=[x,y,z+1];
    await chat("/fill "+[x-13,y-1,z-13,x+13,y-1,z+13].join(" ")+" minecraft:grass_block");
    await chat("/setblock "+grass.join(" ")+" minecraft:short_grass");
    row.grass=await ask("block "+grass.join(" ")+" minecraft:short_grass");
    if (!row.grass) throw Error("Missing grass before herd test");
    await waitForClient(grass,"minecraft:short_grass",waitEv);
    row.aim=await aim(driver,row.platform,0,36,grass);
    await shot("herd-grass");
    const read=view(["minecraft:sheep","minecraft:cow"]);
    await chat("/summon minecraft:sheep "+[x+.5,y,z+2.75].join(" ")+
        ' {Tags:["probe_first"],attributes:[{id:"minecraft:movement_speed",base:0.0}]}');
    await chat("/summon minecraft:sheep "+[x+3.5,y,z+2.5].join(" ")+' {Tags:["probe_second"]}');
    await chat("/summon minecraft:cow "+[x-2.5,y,z+2.5].join(" ")+' {Tags:["probe_guard"]}');
    const ready=await waitEv("((r)=>r.entities.length===3 && r.target && r)("+read+")",15000,"aim through grass");
    row.player=ready.player;
    row.target=ready.target;
    if (!validId(row.target) || !validId(row.player)) throw Error("Missing herd identities");
    row.plain=await ask("entity @e[tag=probe_first,nbt={Health:8.0f}]");
    const conditions=attackConditions(row.player);
    row.before={conditions,replies:await query(conditions)};
    if (!row.plain || !matches(row.before,row.player,clean)) throw Error("Missing undamaged herd control");
    await shot("herd-before");
    row.initial=await ev(read);
    if (row.initial.target!==row.target) throw Error("Herd target moved");
    const start=log.length;
    await press("left",70);
    await waitEv("("+read+").entities.some(m=>m.id==='"+row.target+"'&&m.health===7)",12000,"survival hit through grass");
    row.after={conditions,replies:await query(conditions)};
    row.unbroken=await ask("block "+grass.join(" ")+" minecraft:short_grass");
    await waitForClient(grass,"minecraft:short_grass",waitEv);
    const mate=row.initial.entities.find(m=>m.kind==="minecraft:sheep" && m.id!==row.target);
    row.final=await waitEv("((r)=>r.entities.some(m=>m.id==='"+mate.id+
        "' && Math.hypot(m.position[0]-("+mate.position[0]+"),m.position[2]-("+mate.position[2]+"))>.5) && r)("+
        read+")",12000,"uninjured animal moving");
    row.blockHits=log.slice(start).filter(s=>/WEBCRAFT_(?:BREAK|HIT) /.test(s)).length;
    await shot("herd-after");
    if (!herdEvidence(row)) throw Error("Missing hit or alarm propagation evidence");
}

export async function checkPasture(driver,plan,row) {
    if (plan.passenger) await passengers(driver,row.passenger={});
    if (plan.herd) await herd(driver,row.herd={});
}
