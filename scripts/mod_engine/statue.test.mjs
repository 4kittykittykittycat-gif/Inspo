import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {actionProblems,inspectActions} from "./action_evidence.mjs";
import {queryGroup} from "./feature_checks.mjs";
import {armsButton,readStatue,statueEvidence,statuePhases,statueState,styleTab} from "./statue.mjs";

const spec=readStatue(JSON.parse(readFileSync(new URL("./cases/statue.json",import.meta.url))));
const images=[...statuePhases,"pause","saved","world-list","reopened",
    ...["change","undo"].flatMap(k=>["open","style","toggled"].map(p=>k+"-"+p))].map(k=>"demo-statue-"+k+".jpg");

function sample() {
    const platform=[-3,208,5],initial={width:342,height:256,name:spec.start};
    const run={empty:true,held:true,paid:true,handItem:true,returned:true,platform,world:"Demo",
        hit:{face:"UP",target:[-3,207,7]},reopened:true,disconnected:true};
    for (const key of ["change","undo"]) {
        const style={...initial,name:spec.style};
        const pose={side:"server",type:"POSE",tick:405,item:"minecraft:air",at:[...platform],
            shift:true,crouch:true,dimension:"minecraft:overworld"};
        const controls={...style,buttons:[{label:spec.label,active:true,name:spec.widget,point:[450,265]}]};
        run[key]={initial:key==="change"?initial:style,style,controls,pose,
            ...(key==="change"?{tab:styleTab(spec,initial)}:{}),clicked:[450,265]};
    }
    for (const phase of statuePhases) {
        const entity={uuid:"00000000-1111-2222-3333-444444444444",id:"minecraft:armor_stand",
            health:20,alive:true,ticks:18,walk:0,entity:"ArmorStand",renderer:"ArmorStandRenderer",
            invisible:false,position:[-2.5,208,7.5],targeted:true,arms:phase!=="placed" && phase!=="reset",
            hand:phase==="equipped" || phase==="restored"?{id:spec.item,count:1}:null};
        const {checks,counts}=statueState(spec,platform,phase,entity,run.placed?.entity);
        const replies=counts.map(n=>"[CHAT] Test "+(n?"passed. Count: "+n:"failed"));
        run[phase]={checks,replies,entity};
    }
    return run;
}

test("select only an active and uniquely labelled style control at a visible point",()=>{
    for (const change of [{style:spec.start},{item:"@e"},{tab:-1},{tab:6},{total:8},{label:""}])
        assert.throws(()=>readStatue({...spec,...change}));
    const r=sample();
    assert.deepEqual(r.change.tab,[150,342]);
    assert.throws(()=>styleTab(spec,{width:300,height:200,name:"Other"}));
    const {controls}=r.change;
    assert.deepEqual(armsButton(spec,controls),[450,265]);
    controls.buttons.push({...controls.buttons[0]});
    assert.throws(()=>armsButton(spec,controls));
});

test("empty and used hands, persistent arms and reset use UUID-bound server queries",async()=>{
    const r=sample();
    assert.ok(statueEvidence(spec,r));
    assert.equal(r.placed.checks[2],"data entity "+r.placed.entity.uuid+" {ShowArms:0b}");
    assert.equal(r.restored.checks[3],"items entity "+r.placed.entity.uuid+" weapon.mainhand "+spec.item);
    for (const key of statuePhases) {
        const {checks,replies}=r[key],log=[];
        const send=async cmds=>{
            assert.deepEqual(cmds,checks.map(c=>"/execute if "+c));
            log.push(...replies);
        };
        assert.deepEqual(await queryGroup({send,log,waitLog:async (re,ms,c,start)=>start},checks,1000),replies);
    }
    await assert.rejects(queryGroup({},["data entity @e {ShowArms:1b}"],1000),/Invalid server/);
});

test("stand controls, item handoff and reload have independent negative controls",()=>{
    const report=statue=>({name:"demo",check:{statue:spec},interactions:{statue}});
    const audit=inspectActions(report(sample()),images).statue[0];
    assert.deepEqual(audit.gaps,[]);
    assert.equal(audit.images.length,16);
    assert.deepEqual(actionProblems(report(sample()),images.slice(1)),["statue evidence"]);
    for (const edit of [r=>r.empty=false,r=>r.disconnected=false,r=>r.hit.target[0]++,r=>r.change.tab[1]++,
        r=>r.change.pose.shift=false,r=>r.undo.pose.at[0]++,r=>r.undo.controls.buttons[0].active=false,
        r=>r.undo.clicked[0]++,r=>r.changed.entity.arms=false,r=>r.restored.entity.uuid=r.restored.entity.uuid.replace("0","f"),
        r=>r.restored.entity.hand.count=2,r=>r.restored.checks[2]=r.placed.checks[2],
        r=>r.equipped.replies[3]="[CHAT] Test failed",r=>r.taken.entity.targeted=false,
        r=>r.restored.entity.position[2]++,r=>r.taken.replies[4]="[CHAT] Test failed",r=>r.reset.entity.arms=true,
        r=>r.placed.entity.invisible=true,r=>r.handItem=false,r=>r.returned=false]) {
        const run=sample();
        edit(run);
        assert.deepEqual(actionProblems(report(run),images),["statue evidence"],String(edit));
    }
});
