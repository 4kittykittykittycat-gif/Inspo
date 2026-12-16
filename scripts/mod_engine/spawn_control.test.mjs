import test from "node:test";
import assert from "node:assert/strict";
import {compareSpawns,auditSpawnControl} from "./spawn_control.mjs";

const lines=[68,65,62].map((y,i)=>"40.1 [log] {W} WEBCRAFT_CHUNK minecraft:overworld "+i+" 7 minecraft:forest "+y+" minecraft:grass_block");
function pair() {
    const types=["minecraft:pig","minecraft:slime"];
    const entities=types.map(type=>({type,egg:type+"_spawn_egg"}));
    const animals=entities.map(({type,egg},i)=>({type,egg,hit:{face:"UP",layers:true},spawn:true,
        first:{uuid:"entity-"+i},restored:{uuid:"entity-"+i},eggCost:{before:1,after:0}}));
    const preset={dimension:"minecraft:overworld",height:-61,surface:"minecraft:grass_block"};
    const base=()=>({slugs:["example","other"],archives:{"example.jar":"e","other.jar":"o"}});
    const settings=()=>({probe:{sha256:"probe"},url:"http://localhost/?seed=1"});
    return [
        {...base(),superflat:{terrain:[0,1,2].map(x=>({...preset,x,z:0}))},check:{...settings(),build:"one",superflat:true,
            habitat:{control:types[0],blocked:types[1]}}},
        {...base(),interactions:{entities:{world:"World",disconnected:true,reopened:true,animals}},
            check:{...settings(),build:"two",entities,waitTicking:true}}
    ];
}
test("spawn control requires identical archives, probe and URL and genuinely different terrain",()=>{
    assert.doesNotThrow(()=>compareSpawns(...pair(),lines));
    for (const change of [
        (f,r)=>f.slugs=r.slugs=[],(f,r)=>f.archives=r.archives={},
        f=>f.superflat.terrain[0].x=1,f=>delete f.superflat.terrain[1].z,
        (f,r)=>r.slugs.reverse(),(f,r)=>r.archives["other.jar"]="new",(f,r)=>r.check.probe.sha256="other",
        (f,r)=>r.check.url+="2",(f,r)=>r.check.build=f.check.build,(f,r)=>r.check.superflat=true,
        f=>f.check.superflat=false,f=>f.superflat.terrain.pop(),f=>f.superflat.terrain[0].height++,
        (f,r)=>r.check.waitTicking=false,(f,r)=>r.check.entities[1].egg="other",
        (f,r)=>r.interactions.entities.reopened=false,(f,r)=>r.interactions.entities.disconnected=false
    ]) {
        const p=pair();
        change(...p);
        assert.throws(()=>compareSpawns(...p,lines),String(change));
    }
    for (const bad of [lines.slice(0,2),lines.map(l=>l.replace("{W} ","")),
        lines.map(l=>l.replace(/ 6[258] /," 64 ")),lines.map(l=>l.replace(/ [0-2] 7 /," 0 7 "))])
        assert.throws(()=>compareSpawns(...pair(),bad),/terrain/);
});
test("both matching eggs must be used and the same two mobs restored",()=>{
    for (const change of [
        a=>a.pop(),a=>a.push(a[0]),a=>a[0].hit.face="DOWN",a=>a[1].hit.layers=false,
        a=>a[1].egg="wrong",a=>a[1].eggCost.after=1,a=>a[0].spawn=false,
        a=>a[0].restored.uuid="replacement",a=>a[1].first.uuid=a[1].restored.uuid=a[0].first.uuid
    ]) {
        const [f,r]=pair();
        change(r.interactions.entities.animals);
        assert.throws(()=>compareSpawns(f,r,lines),/matched control/);
    }
});
test("reject unsafe control paths and malformed digests before opening evidence",()=>{
    const id={build:"pack",sha256:"1".repeat(64)};
    for (const bad of [{...id,build:"../pack"},{...id,sha256:"1"}])
        assert.throws(()=>auditSpawnControl(bad,{}, {site:{}}),/identity/);
});
