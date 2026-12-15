import {strict as assert} from "node:assert";
import test from "node:test";
import {checkFeatures} from "./feature_checks.mjs";
import {groupedChecks,saveFloor,saveMembers,saveCrop} from "./shared_save.mjs";
import {reopenWorld} from "./storage.mjs";

function harness(fault="") {
    const events=[],shots=[],steps={},moves=[];
    const driver={
        async ev(expr) {
            if (expr.endsWith('("pause")')) return {disconnect:{active:true,point:[12,13]}};
            if (expr.endsWith('("worlds")')) return {size:fault==="duplicate"?2:1,first:"test world",
                point:[5,6],play:{active:true,point:[7,8]}};
            assert.equal(expr,"world");
            return true;
        },
        async ask(condition) {
            return !(fault==="position" && condition.startsWith("entity @s[x="));
        },
        async key(k) { assert.equal(k,"Escape"); events.push("quit"); },
        async click(){},
        async waitEv(expr,ms,what) {
            if (what==="reopened world") events.push("join");
        },
        async shot(k){shots.push(k);},
        async sleep(){},
        async chat(command){moves.push(command);},
        worldMs:30000,screen:"screen",inWorld:"world"
    };
    const task=name=>async d=>{
        events.push("before "+name);
        const entry=steps[name]={platform:[-2,d.saveFloor,-4]};
        if (name==="market") {
            if (fault==="skip") return;
            if (fault==="setup") throw Error("setup failed");
            if (fault==="platform") entry.platform[1]=0;
            if (fault==="wrong") return reopenWorld(d,{...entry});
        }
        await reopenWorld({...d,shot:()=>assert.fail("single-check save")},entry);
        if (name==="market" && fault==="twice") await reopenWorld(d,entry);
        if (name==="market" && fault==="verify") throw Error("restoration failed");
        assert.equal(entry.disconnected,true);
        assert.equal(entry.reopened,true);
        assert.equal(entry.world,"test world");
        events.push("after "+name);
    };
    const checks={before:()=>events.push("initial"),stations:task("stations"),market:task("market"),
        other:()=>events.push("independent"),faceStorage:task("faceStorage"),terminal:task("terminal"),
        entities:task("entities"),route:()=>events.push("last")};
    const members=saveMembers(checks);
    return {steps,driver,events,checks,members,shots,moves,
        run:()=>checkFeatures(driver,steps,groupedChecks(driver,steps,checks,members))};
}

test("five isolated platforms share one real save sequence and retain every verification step",async()=>{
    const f=harness();
    await f.run();
    const reversed=[...f.members].reverse();
    assert.deepEqual(f.events,["initial",...f.members.map(k=>"before "+k),"quit","join",
        ...reversed.map(k=>"after "+k),"independent","last"]);
    assert.deepEqual(f.shots,["shared-pause","shared-saved","shared-world-list","shared-reopened"]);
    assert.deepEqual(f.steps.sharedSave.prepared.map(p=>p.platform[1]),[220,230,240,250,260]);
    assert.deepEqual(f.moves,[250,240,230,220].map(y=>"/tp @s -1.5 "+y+" -3.5 0 0"));
    assert.deepEqual(f.steps.sharedSave.confirmed.map(r=>r.name),reversed);
    assert.ok(f.steps.sharedSave.reloadMs>=0);
});

test("a failed setup, save or independent read-back cannot confirm a shared batch",async()=>{
    for (const [fault,pattern] of [
        ["skip",/Missing save/],["setup",/setup failed/],["platform",/Invalid save/],
        ["wrong",/Invalid save/],["twice",/Invalid save/],["duplicate",/Expected one/],
        ["position",/Lost position/],["verify",/restoration failed/]
    ]) {
        const f=harness(fault);
        await assert.rejects(f.run(),pattern);
        assert.ok(f.steps.sharedSave.confirmed.length<f.members.length);
        assert.ok(!f.events.includes("last"));
    }
});

test("save plans need two compatible checks and an unchanged execution set",()=>{
    assert.throws(()=>saveMembers({market:true,visit:true,slabs:true,entities:0}),/at least two/);
    assert.deepEqual(saveMembers({stations:1,market:{}}),["market","stations"]);
    for (const i of [-1,7,.5,undefined]) assert.throws(()=>saveFloor(i));
    assert.equal(saveFloor(6),280);
    assert.equal(saveCrop([{reload:true},{}]),true);
    for(const plots of [undefined,[],[{}],[{reload:true},{reload:true}]]) assert.equal(saveCrop(plots),false);
    const f=harness();
    delete f.checks.stations;
    assert.throws(()=>groupedChecks(f.driver,f.steps,f.checks,f.members),/differ/);
});
