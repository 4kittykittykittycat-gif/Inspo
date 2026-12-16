import test from "node:test";
import assert from "node:assert/strict";
import {readRecipes} from "./crafting.mjs";
import {exhibitEvidence,exhibitPhases} from "./exhibit.mjs";

const exhibit={type:"sample:stand",item:"sample:cap",field:"Clothes"};
const plan={output:"sample:kit",grid:["minecraft:oak_log",null,"minecraft:oak_slab"],exhibit};
const recipe={...readRecipes([plan])[0],outputSlot:5,before:0,after:1};

function saved() {
    const record={
        platform:[-4,220,8],hit:{target:[-4,219,10]},absent:true,hand:true,afterPlacement:0,
        beforeEquip:1,world:"Test",disconnected:true,reopened:true,emptyHand:true,returned:true
    };
    for (const [i,k] of exhibitPhases.entries()) {
        const worn=k==="equipped" || k==="restored";
        record[k]={server:true,survival:true,saved:worn,inventory:k==="retrieved"?1:0,
            mob:{targeted:true,id:exhibit.type,position:[-3.5,220,10.5],entity:"sample/Display",
                uuid:"4d567d15-3bf2-4acc-a173-72e1e90c662b",renderer:"sample/Render",ticks:10*i,walk:0,
                alive:true,health:20,invisible:false,head:worn?{id:exhibit.item,count:1}:null}};
    }
    return record;
}

test("a display uses one unconsumed recipe output, one entity and one distinct wearable",()=>{
    assert.deepEqual(recipe.exhibit,exhibit);
    for (const change of [{count:2},{eat:true},{place:true,table:true},{exhibit:null},
        {exhibit:{...exhibit,item:plan.output}},{exhibit:{...exhibit,type:"sample:target run say no"}},
        {exhibit:{...exhibit,item:"wrong"}},{exhibit:{...exhibit,field:"field[0]"}},
        {exhibit:{...exhibit,extra:true}}]) assert.throws(()=>readRecipes([{...plan,...change}]));
});

test("a wearable moves to the same display across a save before returning to the player",()=>{
    assert.equal(exhibitEvidence(recipe,saved()),true);
    for (const k of exhibitPhases) {
        for (const corrupt of [s=>s.server=false,s=>s.survival=false,s=>s.mob.alive=false,s=>s.mob.targeted=false,
            s=>s.mob.position[2]++,s=>s.mob.renderer=null,s=>s.mob.uuid="6d567d15-3bf2-4acc-a173-72e1e90c662b",
            s=>s.saved=!s.saved,s=>s.inventory++,s=>s.mob.head=undefined,s=>s.mob.id="sample:wrong"]) {
            const record=saved();
            corrupt(record[k]);
            assert.equal(exhibitEvidence(recipe,record),false,k+" "+corrupt);
        }
    }
});

test("lost, duplicated, pre-existing and unreturned items cannot satisfy a display test",()=>{
    for (const change of [{before:1},{after:0},{outputSlot:4},{count:2}])
        assert.equal(exhibitEvidence({...recipe,...change},saved()),false);
    for (const corrupt of [s=>s.hand=false,s=>s.afterPlacement=1,s=>s.absent=false,s=>s.beforeEquip=2,
        s=>s.hit.target[0]++,s=>s.equipped.mob.head.count=2,s=>s.restored.mob.head.id="sample:other",
        s=>s.reopened=false,s=>s.world="",s=>s.disconnected=false,s=>s.emptyHand=false,s=>s.returned=false]) {
        const record=saved();
        corrupt(record);
        assert.equal(exhibitEvidence(recipe,record),false,String(corrupt));
    }
});
