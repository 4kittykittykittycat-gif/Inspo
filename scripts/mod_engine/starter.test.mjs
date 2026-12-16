import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readScenario} from "./scenario.mjs";
import {equipped,readStarter,starterEvidence} from "./starter.mjs";
import {merchantName,paymentSlot,readMarket} from "./market.mjs";
import {inspectActions} from "./action_evidence.mjs";

const source=readFileSync(new URL("./cases/starting-inventory.json",import.meta.url),"utf8");
const {starter}=readScenario(source);
const market=readMarket(JSON.parse(readFileSync(new URL("./cases/named-market.json",import.meta.url))));
const gear=starter.equipment;

test("starting items and equipment are distinct and limited to real slots",()=>{
    assert.equal(readStarter(starter),starter);
    for (const invalid of [{slot:0},{quantity:1},{quantity:65},{quantity:2.5},{slot:10},{slot:"2"},
        {equipment:[]},{equipment:{"armor.feet":starter.food}},{equipment:{...gear,bogus:"test:x"}},
        {food:"test:food *"},{food:"minecraft:air"},{kit:"something"}])
        assert.throws(()=>readScenario(JSON.stringify({starter:{...starter,...invalid}})));
    assert.throws(()=>readStarter(null));
});

const state=count=>({
    inventory:{carried:null,slots:[
        {index:37,stack:{id:starter.food,count}},{index:36,stack:{id:gear["hotbar.0"],count:1}},
        {index:8,stack:{id:gear["armor.feet"],count:1}},{index:45,stack:{id:gear["weapon.offhand"],count:1}}]},
    server:{"hotbar.1":count,"hotbar.0":1,"armor.feet":1,"weapon.offhand":1},
    total:count,screen:"InventoryScreen",survival:true
});
const trial=()=>({
    join:state(9),restored:state(8),selected:true,remaining:8,output:starter.food,foodBefore:13,foodAfter:18,
    beforeUse:{item:starter.food,food:13},afterUse:{item:starter.food,food:18},
    disconnected:true,world:"One",reopened:true
});

test("require one real consumption and the exact surviving kit on both sides",()=>{
    assert.ok(equipped(starter,state(9),9));
    assert.ok(starterEvidence(starter,trial()));
    for (const breakIt of [r=>r.join.server["armor.feet"]=0,r=>r.join.inventory.slots[1].index=38,
        r=>r.join.survival=false,r=>r.join.inventory.carried={},r=>r.selected=false,
        r=>r.restored.inventory.slots.push(r.restored.inventory.slots[1]),r=>r.join.total++,
        r=>r.restored.server["weapon.offhand"]=0,r=>r.restored=state(9),r=>r.restored.inventory.slots.pop(),
        r=>r.beforeUse.item="minecraft:apple",r=>r.afterUse.food=r.foodAfter=13,
        r=>r.remaining--,r=>r.disconnected=false,r=>r.reopened=false]) {
        const r=trial();
        breakIt(r);
        assert.equal(starterEvidence(starter,r),false);
    }
});

test("the initial give command cannot supply a kit item, and missing images leave gaps",()=>{
    const report={name:"proof",check:{starter},interactions:{item:"minecraft:stick",scenario:{starter:trial()}}};
    const shots=["starter-join","hungry-starter","ate-starter","starter-pause","starter-saved",
        "starter-world-list","starter-reopened","starter-restored"].map(s=>"proof-"+s+".jpg");
    assert.deepEqual(inspectActions(report,shots).starter[0].gaps,[]);
    assert.equal(inspectActions(report,shots.slice(1)).starter[0].gaps.length,1);
    for(const id of [starter.food,gear["armor.feet"],""]) {
        report.interactions.item=id;
        assert.equal(inspectActions(report,shots).starter[0].gaps.length,1);
    }
});

test("use an empty payment slot without overwriting starting food",async()=>{
    const requests=[];
    const slot=await paymentSlot(async s=>{requests.push(s);return s.includes(".1")});
    assert.equal(slot,"hotbar.2");
    assert.deepEqual(requests,["items entity @s hotbar.1 *","items entity @s hotbar.2 *"]);
    await assert.rejects(paymentSlot(async()=>true),/No empty/);
    await assert.rejects(paymentSlot(async()=>{throw Error("no reply")}),/no reply/);
});

test("only a server-confirmed name on the same rejoined merchant qualifies",()=>{
    assert.throws(()=>readMarket({...market,named:"yes"}));
    for (const name of ["","  ","a\nb","a".repeat(129),null]) assert.throws(()=>merchantName({name}));
    const mob={id:"minecraft:villager",uuid:"01234567-89ab-cdef-0123-456789abcdef",health:20,alive:true,
        renderer:"Renderer",entity:"Villager",walk:0,ticks:348,name:"Zoë Smith"};
    const selected={...market.offers[0],uses:0},named={mob,server:true,name:mob.name,
        selector:'entity @e[type=minecraft:villager,x=1.5,y=220,z=5.5,distance=..0.8,name="Zoë Smith"]'};
    const sale={remainingPayment:0,received:selected.result.count};
    const record={platform:[1,220,3],first:mob,selected,named,...sale,world:"One",reopened:true,disconnected:true,
        beforeSave:{matched:true},afterSave:{matched:true},rejoin:{...sale,professionAndXp:true,named:structuredClone(named)},
        restored:{rows:[{...selected,uses:1}],xp:selected.xp}};
    const inspect=r=>inspectActions({name:"test",check:{market},interactions:{market:r}},
        ["direct","open","preview","taken","restored"].map(s=>"test-market-"+s+".jpg")).namedTrade[0].gaps;
    assert.deepEqual(inspect(record),[]);
    for (const fault of [r=>r.named.server=false,r=>r.named.selector="",r=>r.rejoin.named.name="David",
        r=>r.rejoin.named.mob.uuid="11234567-89ab-cdef-0123-456789abcdef",r=>r.rejoin.named.mob.name=null,
        r=>r.rejoin.professionAndXp=false,r=>r.restored.rows[0].uses=0,r=>r.afterSave.matched=false]) {
        const r=structuredClone(record);
        fault(r);
        assert.ok(inspect(r).length);
    }
});
