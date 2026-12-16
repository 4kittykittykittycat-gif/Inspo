import assert from "node:assert/strict";
import {test} from "node:test";
import {runInNewContext} from "node:vm";
import {extreme,playerDamage,readRecovery,recoveryEvidence,traceFall} from "./recovery.mjs";
import {inspectActions} from "./action_evidence.mjs";

const all={repair:true,inventoryTotem:true,voidReturn:true};
const platform=[-5,220,8];
const item="minecraft:diamond_pickaxe";
const C="minecraft:enchantments",D="minecraft:damage";
const hand=(d,xp)=>({
    held:{item,components:{[D]:String(d),[C]:"ItemEnchantments{{minecraft:mending=>1}}"}},
    itemCheck:"items entity @s weapon.mainhand "+item+'[minecraft:damage='+d+',minecraft:enchantments={"minecraft:mending":1}]',
    serverItem:true,serverXp:true,bar:{xp,level:0,progress:xp/7}
});
const pose=shift=>({side:"server",type:"POSE",tick:shift?80:60,dimension:"minecraft:overworld",item,
    shift,crouch:shift,at:[...platform]});
const point=(tick,y)=>({tick,x:-5,y,z:8,health:y===220?1:20,ground:y===220});
const trace=()=>[220,190,5,-70,-92,380,335,270,240,220].map(y=>({x:-4.5,y,z:8.5,ground:y===220}));
const make=()=>({
    world:"Recovery",platform:[...platform],reopened:true,disconnected:true,
    repair:{empty:true,plain:pose(false),shift:pose(true),before:hand(10,5),control:hand(10,5),after:hand(6,3)},
    inventoryTotem:{
        empty:true,inStorage:true,noHands:true,inventory:{carried:null,slots:[
            {index:9,stack:{id:"minecraft:totem_of_undying",count:1}}]},
        unhurt:20,wounded:14,kept:true,noEffects:true,samples:[
            {...point(110,220),base:6,taken:6,blocked:false,health:14},
            {...point(140,220),base:40,taken:40,blocked:false}],survived:true,remaining:0,
        regeneration:true,absorption:true,health:2},
    voidReturn:{underfoot:true,replaced:true,startHealth:20,survived:true,health:1,path:trace(),
        samples:[point(200,-90),point(204,378),point(270,220)]},
    restored:{survival:true,tool:hand(6,3),totems:0,onPlatform:true}
});

test("recovery plans require real actions and reject unknown flags",()=>{
    for (const key of Object.keys(all)) assert.deepEqual(readRecovery({[key]:true}),{[key]:true});
    for (const plan of [null,{},[],{repair:false},{repair:1},{...all,easy:true},{startY:-54},
        {repair:true,startY:-54},{...all,startY:221},{...all,startY:-55},{...all,startY:1.5}])
        assert.throws(()=>readRecovery(plan));
    const low=readRecovery({...all,startY:-54});
    assert.equal(recoveryEvidence(low,make()),false);
});

test("only the server observer can attest to a fall or near-death position",()=>{
    const log="413.1 [log] {W} WEBCRAFT_EXTREME 204 -5 378 8 20.0 false";
    assert.deepEqual(extreme(log),point(204,378));
    assert.deepEqual(extreme(log.replace("WEBCRAFT","[INFO] minecraft - [STDOUT]: WEBCRAFT")),point(204,378));
    for (const fake of [log.replace("{W} ",""),log.replace("{W}","{W} [CHAT]"),log+" extra"])
        assert.equal(extreme(fake),undefined);
    assert.throws(()=>extreme(log.replace("378","214")),/Invalid/);
});

test("require an actual server damage event and distinguish it from later regeneration",()=>{
    const line="546.2 [log] {W} WEBCRAFT_PLAYER_DAMAGE 140 -5 220 8 1.0 true 40.0 40.0 false";
    assert.deepEqual(playerDamage(line),make().inventoryTotem.samples[1]);
    assert.equal(playerDamage(line.replace("{W} ","")),undefined);
    assert.equal(playerDamage(line.replace("true","1")),undefined);
    assert.equal(playerDamage(line.replace("PLAYER_DAMAGE","EXTREME")),undefined);
    assert.equal(playerDamage(line+" untrusted"),undefined);
});

test("a continuous observer captures the below-world fall, high return and landing",async()=>{
    const samples=trace(),frames=[samples[0],...samples];
    let now=0;
    const path=await runInNewContext("("+traceFall+")(220)",{
        performance:{now:()=>now},requestAnimationFrame:cb=>cb(now+=50),
        EaglerMods:{getState:()=>{
            const {ground:onGround,...p}=frames.shift();
            return {player:{...p,onGround}};
        }}
    });
    assert.deepEqual(JSON.parse(JSON.stringify(path)),samples);
});

test("only a bounded server field may be queried, once at each return altitude",async()=>{
    const key="Example.Falling",plan={voidReturn:true,fallFlag:key};
    assert.deepEqual(readRecovery(plan),plan);
    for (const value of ["","X","X.unsafe.extra.fields.here","foo.bar run say test","x.y[0]",true,{}])
        assert.throws(()=>readRecovery({...plan,fallFlag:value}));
    assert.throws(()=>readRecovery({inventoryTotem:true,fallFlag:key}));
    const path=trace(),queries=[];
    let i=0;
    await runInNewContext("("+traceFall+")(220,"+JSON.stringify(key)+")",{
        performance:{now:()=>i*50},requestAnimationFrame:cb=>cb(++i),
        EaglerMods:{getState:()=>({player:{...path[i],onGround:path[i].ground}}),
            sendChat:s=>queries.push([path[i].y,s])}
    });
    assert.deepEqual(queries,[[380,"/data get entity @s Example.Falling"],[240,"/data get entity @s Example.Falling"]]);
    const r=make(),spec={...all,fallFlag:key};
    r.voidReturn.flag={path:key,initial:false,final:false,replies:["1b","1b"]};
    assert.equal(recoveryEvidence(spec,r),true);
    assert.equal(recoveryEvidence(all,r),false);
    for (const bad of [{initial:true},{final:true},{path:"Example.Other"},{replies:["1b"]},
        {replies:["1b","0b"]},{replies:["1b","1b","1b"]}]) {
        const copy=structuredClone(r);
        Object.assign(copy.voidReturn.flag,bad);
        assert.equal(recoveryEvidence(spec,copy),false);
    }
});

test("reject missing controls, overwritten held items, XP drift and free repairs",()=>{
    assert.equal(recoveryEvidence(all,make()),true);
    for (const fault of [r=>r.repair.empty=false,r=>r.repair.plain.shift=true,r=>r.repair.shift.tick=60,
        r=>r.repair.shift.crouch=false,r=>r.repair.shift.item="minecraft:stick",r=>r.repair.shift.at[1]++,
        r=>r.repair.before.bar.xp=4,r=>r.repair.control.held.components[D]="6",r=>r.repair.after.held.item="bad",
        r=>r.repair.after.held.components[C]="missing",r=>r.repair.after.itemCheck="bad",
        r=>r.repair.after.bar.progress=5/7,r=>r.repair.after.serverItem=false,r=>r.restored.tool.serverXp=false]) {
        const r=make();fault(r);
        assert.equal(recoveryEvidence(all,r),false);
    }
});

test("reject offhand totems, failed negative controls, respawns and missing recovery effects",()=>{
    for (const fault of [t=>t.noHands=false,t=>t.inventory.slots[0].index=45,t=>t.inventory.slots[0].stack.count++,
        t=>t.wounded=20,t=>t.kept=false,t=>t.noEffects=false,t=>t.samples=[],t=>t.samples[0].health=0,
        t=>t.samples[1].health=2,t=>t.samples[1].taken=8,t=>t.samples[0].blocked=true,t=>t.samples.pop(),
        t=>t.samples.reverse(),t=>t.samples[1].tick=110,t=>t.samples[0].x++,t=>t.samples[1].base=6,
        t=>t.survived=false,t=>t.remaining=1,t=>t.absorption=false,t=>t.regeneration=false,t=>t.health=20]) {
        const r=make();fault(r.inventoryTotem);
        assert.equal(recoveryEvidence(all,r),false);
    }
});

test("changing the launch height retains both world bounds and the return floor",()=>{
    const spec=readRecovery({voidReturn:true,startY:-54}),r=make();
    delete r.repair;
    delete r.inventoryTotem;
    r.platform[1]=-54;
    const f=r.voidReturn;
    f.samples[2].y=-54;
    f.path=[-54,-61,-76,-91,382,376,205,60,-24,-54].map(y=>({x:-4.5,y,z:8.5,ground:y===-54}));
    assert.equal(recoveryEvidence(spec,r),true);
    assert.equal(recoveryEvidence({voidReturn:true},r),false);
    f.path[3].y=-129;
    assert.equal(recoveryEvidence(spec,r),false);
    f.path[3].y=-91;
    f.samples[2].y=220;
    assert.equal(recoveryEvidence(spec,r),false);
});

test("require a continuous fall, server altitude change, supported landing and save",()=>{
    for (const fault of [f=>f.samples.reverse(),f=>f.samples.shift(),f=>f.samples[2].tick=204,
        f=>f.path[4].y=-20,f=>f.path[7].ground=true,f=>f.samples[0].x++,
        f=>f.samples[2].ground=false,f=>f.samples[2].health=0,f=>f.path.pop(),f=>f.path[0].ground=false,
        f=>f.path.splice(3,2),f=>f.path.splice(5,2),f=>f.path[3].x--,f=>f.replaced=false,
        f=>f.underfoot=false,f=>f.health=9]) {
        const r=make();fault(r.voidReturn);
        assert.equal(recoveryEvidence(all,r),false);
    }
    for (const fault of [r=>r.reopened=false,r=>r.restored.onPlatform=false,r=>r.restored.survival=false,
        r=>r.restored.totems=1,r=>delete r.voidReturn,r=>delete r.inventoryTotem,r=>delete r.repair]) {
        const r=make();fault(r);
        assert.equal(recoveryEvidence(all,r),false);
    }
    const report={name:"case",check:{recovery:all},interactions:{recovery:make()}};
    const shots=["repair-control","repair-used","totem-stored","totem-control","totem-used","fall-start",
        "fall-returned","recovery-pause","recovery-saved","recovery-world-list","recovery-reopened"]
        .map(s=>"case-"+s+".jpg");
    assert.deepEqual(inspectActions(report,shots).recovery[0].gaps,[]);
    assert.deepEqual(inspectActions(report,shots.slice(1)).recovery[0].gaps,[shots[0]]);
});
