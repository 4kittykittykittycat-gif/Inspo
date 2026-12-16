import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {actionProblems} from "./action_evidence.mjs";
import {queryGroup} from "./feature_checks.mjs";
import {grindChecks,grindReplies,grindingView,readWorkshop,workshopEvidence} from "./workshop.mjs";

const spec=readWorkshop(JSON.parse(readFileSync(new URL("./cases/workshop.json",import.meta.url))));
const {grind:g}=spec;
const at=[4,212,-2];
const base="12.2 [log] [INFO] minecraft - [System] [CHAT] Test ";
const pass=base+"passed. Count: 1";
const answers=paid=>Array.from({length:7},(_,i)=>i===0 ? base+"passed" : i===(paid?5:6) ? base+"failed" : pass);
const shots=["grind-control","grind-transfer","grind-paid","workshop-pause","workshop-saved",
    "workshop-world-list","workshop-reopened"].map(k=>"test-"+k+".jpg");
const held=()=>({item:"minecraft:enchanted_book",components:{"minecraft:stored_enchantments":"{minecraft:unbreaking=1}"}});
const tool=enchanted=>({id:g.tool,count:1,damage:g.damage,enchanted});
const book={id:"minecraft:book",count:1,damage:0,enchanted:false},output={...book,id:held().item};
function make() {
    const steps=[
        [null,null,null,tool(true),book],
        [tool(true),null,tool(false),null,book],
        [tool(true),book,output,null,null],
        [tool(false),null,null,null,output],
        [null,null,null,tool(false),output]
    ].map((a,i)=>grindingView({carried:null,levels:i>=3?20:30,
        slots:a.map((stack,k)=>({index:k<3?k:k+33,player:k>=3,slot:k<3?k:k+3,stack:structuredClone(stack)}))}));
    return {platform:[4,212,-3],world:"New World",disconnected:true,reopened:true,grind:{at,hit:{target:at},
        screen:"GrindstoneScreen",steps,before:answers(false),after:answers(true),held:held()},
        restored:{lines:answers(true),held:held()}};
}
test("grindstone cases require exact components, nonzero damage and a payable cost",()=>{
    for (const bad of [{damage:0},{enchantment:""},{tool:output.id},{tool:book.id},{cost:31},{cost:-1},{extra:3}])
        assert.throws(()=>readWorkshop({grind:{...g,...bad}}));
    assert.throws(()=>readWorkshop({...spec,more:{}}));
    assert.throws(()=>grindingView({slots:[]}));
    assert.equal(grindChecks(g,at,true)[3],'items entity @s hotbar.7 minecraft:enchanted_book[minecraft:stored_enchantments={"minecraft:unbreaking":1}]');
    assert.match(grindChecks(g,at,true)[2],/damage=17,minecraft:enchantments=\{\}/);
});
test("seven independent server predicates travel together and fail closed",async()=>{
    for (const paid of [false,true]) {
        const log=[],calls=[];
        const send=async list=>{calls.push(list);log.push(...answers(paid));};
        const rows=await queryGroup({log,send,waitLog:async(re,ms,what,i)=>i},grindChecks(g,at,paid),5000);
        assert.equal(calls.length,1);
        assert.equal(calls[0].length,7);
        assert.ok(grindReplies(rows,paid));
        assert.ok(!grindReplies(rows,!paid));
        for (let i=0;i<rows.length;i++) {
            assert.ok(!grindReplies(rows.toSpliced(i,1),paid));
            assert.ok(!grindReplies(rows.with(i,pass.replace("Count: 1","Count: 2")),paid));
        }
    }
});
test("audit the control, each slot, payment, tool preservation, book and rejoin independently",()=>{
    const audit=(v,files=shots)=>actionProblems({name:"test",check:{workshop:spec},interactions:{workshop:v}},files);
    assert.ok(workshopEvidence(spec,make()));
    assert.deepEqual(audit(make()),[]);
    for (let i=0;i<shots.length;i++) assert.deepEqual(audit(make(),shots.toSpliced(i,1)),["workshop evidence"]);
    for (const edit of [
        v=>delete v.grind.before,v=>v.grind.after.pop(),v=>delete v.grind.hit,v=>v.reopened=false,
        v=>v.grind.steps[1].out.stack=output,v=>v.grind.steps[2].bottom.stack=null,
        v=>v.grind.steps[2].top.stack.enchanted=false,v=>v.grind.steps[3].levels=21,
        v=>v.grind.steps[3].top.stack.enchanted=true,v=>v.grind.steps[4].tool.stack.damage=0,
        v=>v.grind.steps[4].book.stack.count=2,v=>v.grind.steps[4].tool.slot=7,
        v=>delete v.world,v=>v.world="  ",v=>v.grind.at=["4",212,-2],v=>delete v.grind.steps[2],
        v=>delete v.grind.after[1],v=>v.grind.held.components["minecraft:stored_enchantments"]="{minecraft:unbreaking_extra=1}",
        v=>delete v.restored.lines,v=>v.restored.held.components["minecraft:stored_enchantments"]="other"
    ]) {
        const v=make();
        edit(v);
        assert.deepEqual(audit(v),["workshop evidence"]);
    }
    for (let i=0;i<5;i++) {
        const v=make();
        v.grind.steps[i].carried=book;
        assert.deepEqual(audit(v),["workshop evidence"]);
    }
});
