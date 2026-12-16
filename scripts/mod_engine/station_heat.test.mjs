import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readStations} from "./stations.mjs";
import {checkHeat,emptyInventory,heatQueries} from "./station_heat.mjs";
import {inspectActions} from "./action_evidence.mjs";
import {querySeries} from "./feature_checks.mjs";

const [raw]=JSON.parse(readFileSync(new URL("cases/cider.json",import.meta.url)));
const [spec]=readStations([raw]);

test("heat uses a distinct output slot and cannot mix with other activity",()=>{
    assert.equal(spec.inputs[0].count,2);
    const {heat,inputs}=spec;
    for (const extra of [
        {result:heat.output},{activity:{}},{service:{}},{heat:null},{heat:{...heat,source:"example:source 2"}},
        {inputs:[inputs[0],inputs[0]]},{inputs:[{...inputs[1],damage:4}]},
        ...[{item:inputs[1].item},{count:0},{index:0},{index:128},{extra:1}].map(p=>({
            heat:{...heat,output:{...heat.output,...p}}}))
    ]) assert.throws(()=>readStations([{...spec,...extra}]));
});

test("a vessel template is separate from a retained inventory stack",()=>{
    assert.ok(emptyInventory('{Container: {id: "test:bottle", count: 1}, Inventory: {Items: []}}'));
    assert.ok(emptyInventory("{Inventory:{},x:0}"));
    for (const nbt of ["{}",null,"{Inventory:{}, Inventory:{}}","{Inventory:{Items:[{}]}}",
        "{Inventory:{Items:[],more:1}}","{FakeInventory:{Items:[]}}"])
        assert.ok(!emptyInventory(nbt));
});

test("the cooking receipt covers cold storage, heat, consumption, pickup and server counts",async()=>{
    const loaded=spec.inputs.map(({index,item,count})=>({index,id:item,count,damage:0,max:64}));
    const {index,item,count}=spec.heat.output,slot=12,damage=0;
    const images=["loaded","closed","restored","taken","cooked"].map(n=>"proof-station-1-"+n+".jpg");
    const persisted=JSON.stringify({Inventory:{Items:loaded}});
    const open={info:{name:spec.screen},hit:{target:[0,220,1]}};
    const s={...structuredClone(spec),at:[0,220,1],floor:{target:[0,219,1],face:"UP"},mesh:{layers:true},
        open,reopen:open,processed:open,collect:open,stored:persisted,persisted,loaded,restored:structuredClone(loaded),
        payout:[{index,id:item,count,max:16,damage}],empty:"{Inventory:{Items:[]}}",
        transfers:[{index,item,damage,pickup:{left:0,carried:1},deposits:[{left:0,carried:0,amount:1,slot}]}],
        received:[{item,amount:1,slot,damage}]};
    for (const stage of ["loaded","restored","cooked","collected"]) {
        const {checks,counts}=heatQueries(s,stage),log=[];
        if (stage==="loaded") {
            assert.ok(checks.includes('block 0 220 1 farmersdelight:cooking_pot{Inventory:{Items:[{Slot:0b,id:"minecraft:apple",count:2}]}}'));
            assert.ok(checks.includes("data block 0 220 1 Inventory.Items[3]"));
        }
        const query=conditions=>querySeries({
            log,send:async commands=>{
                for (const c of commands) {
                    assert.equal(c,"/execute if "+checks[log.length]);
                    const n=counts[log.length];
                    log.push("[CHAT] Test "+(!n?"failed":n===true?"passed":"passed. Count: "+n));
                }
            },waitLog:async (pattern,left,condition,i)=>i
        },conditions,5000);
        await checkHeat({query},s,stage);
        assert.equal(log.length,checks.length);
    }
    const gaps=(sample,files=images)=>{
        const stations={entries:[sample],platform:[0,220,0],world:"One",reopened:true,disconnected:true};
        return inspectActions({name:"proof",check:{stations:[spec]},interactions:{stations}},files).stations[0].gaps;
    };
    assert.deepEqual(gaps(s),[]);
    assert.ok(gaps(s,images.slice(0,-1)).length);
    for (const mutate of [
        a=>a.restored[0].count--,a=>a.heating.loaded.replies.pop(),a=>a.heating.restored.checks.reverse(),
        a=>a.heating.cooked.replies[1]="[CHAT] Test failed",a=>a.heating.cooked.replies[4]="[CHAT] Test passed. Count: 1",
        a=>a.heating.collected.replies.pop(),a=>a.payout[0].index--,a=>a.empty="{Inventory:{Items:[{}]}}",
        a=>a.received[0].slot++,a=>delete a.collect
    ]) {
        const altered=structuredClone(s);
        mutate(altered);
        assert.ok(gaps(altered).length,String(mutate));
    }
});
