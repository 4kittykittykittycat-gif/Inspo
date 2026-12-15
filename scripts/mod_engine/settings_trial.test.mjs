import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {actionProblems} from "./action_evidence.mjs";
import {readInputs} from "./key_trials.mjs";
import {readSettings,settingEvidence} from "./settings_trial.mjs";

const [zoom,menu]=readInputs(JSON.parse(readFileSync(new URL("cases/configure.json",import.meta.url))));
const spec=menu.settings;
function fixture() {
    const point=[180,150];
    const filtered={view:"list",ids:[spec.provider],query:spec.search,choose:point};
    const initial={...filtered,ids:[spec.provider,"other"],query:"",search:point};
    const selected={...filtered,selected:spec.provider,configure:point};
    const before={view:"settings",label:spec.option,pending:4,changed:false,enabled:true,slider:point,save:point,saveLabel:"Done"};
    const configuration={initial,filtered,selected,before,returned:{...selected},
        changed:{...before,pending:7,changed:true,save:point,saveLabel:"Save Changes"},saved:{...before,pending:7},reopened:{...before,pending:7},
        retest:{letter:"J",before:70,active:10,restored:70}};
    const keys=[zoom,menu].map(({assign,...rest})=>rest);
    const trials=[{...keys[0],letter:"J",before:70,active:17.5,restored:70,confirmed:true},
        {...keys[1],letter:"M",before:null,active:menu.screen,restored:null,confirmed:true,configuration}];
    const bindings=keys.map((t,i)=>({name:t.binding,code:"key.keyboard."+(i===0?"j":"m"),unbound:false}));
    const report={name:"x",check:{keyTrials:keys},interactions:{keyTrials:{trials,bindings,mappingCount:2}}};
    const files=["1","2","2-configured"].flatMap(i=>["before","active","restored"].map(x=>"x-input-"+i+"-"+x+".jpg"));
    for (const s of ["selection","before","changed","saved","reopened"]) files.push("x-option-2-"+s+".jpg");
    return {report,files,prior:trials[0],configuration};
}

test("settings capture needs an exact, bounded case and an independently serializable probe",()=>{
    assert.equal(typeof runInNewContext("("+readSettings+")"),"function");
    for (const patch of [{provider:""},{initial:0},{initial:3.5},{fraction:1},{fraction:-1},{extra:1},{option:null}])
        assert.throws(()=>readInputs([{...menu,settings:{...spec,...patch}}]));
    assert.throws(()=>readInputs([{...zoom,settings:spec}]));
});

test("Save Changes must finish and display the committed value before Done is clicked",()=>{
    for (const change of [o=>delete o.saved,o=>o.saved.changed=true,o=>o.saved.pending=4,
        o=>o.saved.save=null,o=>o.saved.saveLabel="Save Changes",o=>o.saved.enabled=false]) {
        const {prior,configuration,report,files}=fixture();
        change(configuration);
        assert.ok(!settingEvidence(spec,configuration,prior));
        assert.deepEqual(actionProblems(report,files),["keyTrials evidence"]);
    }
    const {report,files}=fixture();
    assert.deepEqual(actionProblems(report,files.filter(f=>!f.endsWith("-saved.jpg"))),["keyTrials evidence"]);
});

test("a saved change needs one selected provider, agreement after reopening and a changed camera",()=>{
    for (const mutate of [
        o=>o.filtered.ids.push("other"),o=>o.selected.selected="other",o=>o.returned.configure=null,
        o=>o.before.pending=2,o=>o.before.changed=true,o=>o.changed.changed=false,o=>o.changed.enabled=false,
        o=>o.reopened.pending=4,o=>o.reopened.label="other",o=>o.reopened.changed=true,
        o=>o.retest.letter="K",o=>o.retest.active=17.5,o=>o.retest.active="10",o=>o.retest.restored=68,
        (o,p)=>p.active=15,(o,p)=>p.confirmed=false
    ]) {
        const {prior,configuration,report,files}=fixture();
        assert.ok(settingEvidence(spec,configuration,prior));
        assert.deepEqual(actionProblems(report,files),[]);
        mutate(configuration,prior);
        assert.ok(!settingEvidence(spec,configuration,prior));
        assert.deepEqual(actionProblems(report,files),["keyTrials evidence"]);
    }
});

test("all three sets of camera captures and every configuration capture are mandatory",()=>{
    const {report,files}=fixture();
    for (const file of files)
        assert.deepEqual(actionProblems(report,files.filter(f=>f!==file)),["keyTrials evidence"],file);
});
