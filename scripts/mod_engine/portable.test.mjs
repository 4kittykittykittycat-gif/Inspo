import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {portableChecks,portableEvidence,portableView,readPortable} from "./portable.mjs";
import {readWorkshop} from "./workshop.mjs";
import {tapSlot} from "./screen_probe.mjs";
import {queryGroup} from "./feature_checks.mjs";

const {portable:spec,grind}=readWorkshop(JSON.parse(readFileSync(new URL("./cases/artisan.json",import.meta.url))));
const cargo={id:spec.item,count:spec.count};
const lines=packed=>[1,1,1,packed?0:3,packed?0:3].map(n=>
    "12 [log] [INFO] minecraft - [System] [CHAT] Test "+(n?"passed. Count: "+n:"failed"));
function view(stage) {
    const inside=stage==="packed";
    return portableView({carried:stage==="held"?{...cargo}:null,slots:[
        {index:40,slot:4,player:true,stack:{id:spec.box,count:1,contents:inside?[{...cargo}]:[]}},
        {index:41,slot:5,player:true,stack:stage==="loose"?{...cargo}:null}
    ]});
}
const sample=()=>({initialScreen:"InventoryScreen",restoredScreen:"InventoryScreen",
    before:lines(false),after:lines(true),saved:lines(true),final:lines(false),
    loose:view("loose"),held:view("held"),packed:view("packed"),
    restored:view("packed"),withdrawn:view("held"),returned:view("loose")});

test("portable cargo must be disjoint from every other input and result",()=>{
    for (const diff of [{box:spec.item},{box:"minecraft:air"},{count:1},{count:65},{count:2.1},{key:1}])
        assert.throws(()=>readPortable({...spec,...diff}));
    for (const item of [grind.tool,"minecraft:enchanted_book","minecraft:book"])
        assert.throws(()=>readWorkshop({grind,portable:{...spec,item}}));
    assert.throws(()=>portableView({slots:[{slot:4,player:true}]}));
});

test("one secondary click dispatches one pair of mouse events and awaits both edges",async()=>{
    const inputs=[];
    await tapSlot(async (kind,event)=>inputs.push([kind,event]),32,88,"right");
    assert.deepEqual(inputs,["mousePressed","mouseReleased"].map((type,i)=>
        ["Input.dispatchMouseEvent",{type,x:32,y:88,button:"right",buttons:i?0:2,clickCount:1}]));
    await assert.rejects(tapSlot(()=>{},1,2,"invalid"));
    for (const bad of [0,1]) {
        let i=0;
        await assert.rejects(tapSlot(async()=>{if (i++===bad) throw Error("missing");},1,2,"right"));
        assert.equal(i,2);
    }
});

test("every storage check binds exact contents, cargo count and one box",async()=>{
    const conditions=portableChecks(spec,true);
    assert.match(conditions[1],/hotbar\.4 minecraft:shulker_box\[minecraft:container=\[\{"slot":0,"item":\{"id":"minecraft:amethyst_shard","count":3\}\}\]\]/);
    const log=[];
    const answers=await queryGroup({log,send:async list=>{
        assert.equal(list.length,5);
        log.push(...lines(true));
    },waitLog:async (re,ms,s,i)=>i},conditions,1000);
    assert.deepEqual(answers,lines(true));
    assert.ok(portableEvidence(spec,sample()));
    for (const k of ["before","after","saved","final"]) {
        for (let i=0;i<5;i++) {
            const row=sample();
            row[k][i]=lines(true)[0].replace("Count: 1","Count: 2");
            assert.ok(!portableEvidence(spec,row));
        }
    }
    for (const edit of [r=>delete r.held, r=>r.held.cursor.count=1, r=>r.packed.source.stack=cargo,
        r=>r.restoredScreen="ShulkerBoxScreen", r=>r.restored.box.stack.contents[0].count=2,
        r=>r.withdrawn.box.stack.contents.push(cargo), r=>r.returned.source.index=40,
        r=>r.returned.cursor=cargo,r=>r.packed.box.stack.contents.push(cargo)]) {
        const r=sample();edit(r);
        assert.ok(!portableEvidence(spec,r));
    }
});
