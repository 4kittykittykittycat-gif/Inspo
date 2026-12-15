import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {actionProblems} from "./action_evidence.mjs";
import {habitatChecks,habitatEvidence,readHabitat} from "./habitat.mjs";
import {queryGroup} from "./feature_checks.mjs";

const spec=readHabitat(JSON.parse(readFileSync(new URL("./cases/habitat.json",import.meta.url))));
const phases=["ready","born","blocked","control","restored"];
const shots=["adult","offspring","blocked","control","pause","saved","world-list","reopened","restored"]
    .map(s=>"test-habitat-"+s+".jpg");
const reply=yes=>"1.7 [log] [System] [CHAT] Test "+(yes?"passed. Count: 1":"failed");
const lines=(i,held)=>[true,true,i>=1,false,i>=3,held].map(reply);
function mob(k,i) {
    const n=["parent","child","control"].indexOf(k);
    return {id:spec[k],uuid:"00000000-0000-4000-8000-00000000000"+n,entity:"Living"+k,
        renderer:"Render"+k,health:7,walk:1,ticks:i===4?3:i*30+3,alive:true,invisible:false,
        baby:k==="child",height:k==="child"?1:2,targeted:k==="parent"&&i===0};
}
function make() {
    const r={world:"New World",disconnected:true,reopened:true,platform:[0,196,4]};
    for (const [i,k] of phases.entries()) {
        const egg=spec[i<=1?"parent":i===2?"blocked":"control"]+"_spawn_egg";
        const s=r[k]={egg,lines:lines(i,i===0),view:{parent:[mob("parent",i)],child:i?[mob("child",i)]:[],
            blocked:[],control:i>=3?[mob("control",i)]:[]}};
        if (i===2||i===3) {
            s.hit={target:[0,195,3],layers:true,face:"UP"};
            s.before=lines(1,true);
        }
        if (i===2) {s.started=43;s.immediate=lines(2,false);}
        if (i>=3) s.confirmed=Object.fromEntries(["parent","child","control"].map(k=>[k,s.view[k][0].uuid]));
    }
    return r;
}
function audit(r,files=shots) {
    return actionProblems({name:"test",check:{habitat:spec},interactions:{habitat:r}},files);
}
test("habitat plans cannot alias a parent, child, blocked mob or positive control",()=>{
    for (const bad of [{...spec,parent:spec.control},{...spec,blocked:spec.child},{...spec,child:"a:b 2"},
        {...spec,extra:1},{...spec,parent:undefined},{}]) assert.throws(()=>readHabitat(bad));
});
test("survival, four counts and egg quantity are independent checks in a single batch",async()=>{
    const log=[],calls=[],s=make().blocked;
    const conditions=habitatChecks(spec,s.egg);
    assert.equal(conditions[3],"entity @e[type=minecraft:slime,distance=..8]");
    assert.equal(conditions[5],"items entity @s weapon.mainhand minecraft:slime_spawn_egg");
    const replies=await queryGroup({log,send:async a=>{calls.push(a);log.push(...s.lines);},
        waitLog:async (re,ms,c,i)=>i},conditions,2000);
    assert.equal(calls.length,1);
    assert.deepEqual(calls[0],conditions.map(c=>"/execute if "+c));
    assert.deepEqual(replies,s.lines);
});
test("a missed click, suppressed control, replacement animal or late spawn cannot pass",()=>{
    assert.ok(habitatEvidence(spec,make()));
    assert.deepEqual(audit(make()),[]);
    const bad=(r,files)=>assert.deepEqual(audit(r,files),["habitat evidence"]);
    for (let i=0;i<shots.length;i++) bad(make(),shots.toSpliced(i,1));
    for (const k of phases) {
        for (let i=0;i<6;i++) {
            const r=make();r[k].lines[i]=reply(!r[k].lines[i].includes("passed"));bad(r);
        }
        const r=make();r[k].lines[0]=reply(true).replace("Count: 1","Count: 2");bad(r);
    }
    for (const edit of [r=>r.ready.view.parent[0].targeted=false,r=>r.born.view.child[0].baby=false,
        r=>r.born.view.child[0].height=2,r=>r.blocked.view.blocked.push(mob("child",2)),
        r=>r.born.view.child[0].uuid=r.born.view.parent[0].uuid,r=>delete r.blocked.before,
        r=>r.blocked.immediate[5]=reply(true),r=>r.blocked.started++,r=>r.control.hit.target[1]++,
        r=>r.control.hit.layers=false,r=>r.control.egg=r.blocked.egg,r=>r.control.view.control=[],
        r=>r.restored.view.control[0].uuid=mob("child",4).uuid,r=>r.control.confirmed.child="stale",
        r=>r.restored.view.child[0].renderer="other",r=>r.restored.view.child[0].health=0,
        r=>delete r.restored.confirmed.control,r=>delete r.reopened,r=>delete r.world]) {
        const r=make();edit(r);bad(r);
    }
});
