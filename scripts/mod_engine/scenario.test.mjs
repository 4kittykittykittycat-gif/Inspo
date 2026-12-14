import {test} from "node:test";
import assert from "node:assert/strict";
import {readScenario,serverTimes,clockDelta,measureClock,runScenario} from "./scenario.mjs";

test("scenarios use safe config names and require testable observations", () => {
    const read = spec => readScenario(JSON.stringify(spec));
    const scenario = {files:{"tweak.toml":"[clock]\nrate=0\n"},clockRate:0,
        worldToggle:{offset:[-4,0],before:"enable",after:"disable"},hotkeys:[{keys:["C","L"],screen:"MyScreen"}]};
    assert.equal(read(scenario).clockRate,0);
    assert.notEqual(read(scenario).sha256,read({...scenario,clockRate:1}).sha256);
    for (const name of ["../config.toml","mods/m.jar","/config/a.json","token.json","launcher_accounts.json","a.txt"])
        assert.throws(()=>read({files:{[name]:"1"},clockRate:1}));
    const toggle = dataFile => read({worldToggle:{...scenario.worldToggle,reload:true,dataFile}});
    assert.equal(toggle("favorites.dat").worldToggle.dataFile,"favorites.dat");
    for (const file of ["/root.dat","dir/file.dat","ms_token.dat","a.jar","launcher_accounts.dat","../a.dat"])
        assert.throws(()=>toggle(file));
    for (const spec of [{},{clockRate:-1},{clockRate:"2"},{clockRate:1,typo:true},
        {hotkeys:[{screen:"GUI",keys:["A"],edit:{file:"../private.json",point:[1,2],path:["setting"],expected:false}}]},
        {worldToggle:{offset:[1,2],before:"a",after:"b",reload:"false"}},
        {hotkeys:[{screen:"GUI",keys:["D","D"]}]},{worldToggle:{before:"same",after:"same",offset:[0,1]}}])
        assert.throws(()=>read(spec));
});

test("clock requires live server tick events and a continuous span", () => {
    const lines = ["[CHAT] WEBCRAFT_TIME 10 1","{W} WEBCRAFT_TIME 80 90",
        "1.3 [log] {W} WEBCRAFT_TIME 120 170", "1.4 [log] {W} WEBCRAFT_TIME 160 250"];
    assert.deepEqual(clockDelta(serverTimes(lines)),{first:[80,90],last:[160,250],rate:2});
    assert.throws(()=>clockDelta([[20,40],[30,60]]));
    assert.throws(()=>clockDelta([[80,90],[0,0],[180,190]]));
});

test("clock keeps corrections and requires a new continuous window after a prediction rolls back",async()=>{
    const sample = async (ticks,record) => {
        const log = [];
        let time = 0;
        return measureClock({log,sleep:async()=>{},ev:async()=>{
            time += 40;
            log.push("{W} WEBCRAFT_TIME " + time + " " + time*2);
            return ticks.shift();
        }},2,record);
    };
    const result = {};
    await sample([[21,42],[60,120],[50,100],[125,250],[150,300]],result);
    assert.deepEqual(result.corrections,[2]);
    assert.deepEqual(result.client,{first:[50,100],last:[150,300],rate:2});
    assert.equal(result.samples.length,5);
    await assert.rejects(sample([[15,30],[0,0]],{}),/reset/);
    await assert.rejects(sample([[15,30],false],{}),/Lost world/);
    await assert.rejects(sample([[15,30],[65,80],[115,130],[215,430]],{}),/rate 1 differs/);
});

test("a later hotkey pass cannot hide the first wrong menu", async () => {
    let screen = "Wrong";
    const result = {};
    const driver = {ev:async expr=>expr==="screen" ? screen : true,
        chord:async keys=>{ if (keys[0]==="B") screen="Menu"; },
        waitEv:async()=>{},sleep:async()=>{},shot:async()=>{},key:async()=>{},
        screen:"screen",inWorld:"world"};
    const hotkeys = ["A","B"].map(k=>({screen:"Menu",keys:[k]}));
    await assert.rejects(runScenario(driver,{hotkeys},result),/Wrong/);
    assert.deepEqual(result.hotkeys.map(r=>r.ok),[false,true]);
});

test("a lost favorite fails the scenario but independent configuration checks still run", async () => {
    let saved = false, reloaded = false;
    const tooltips = ["add","remove","add"];
    const result = {}, shots = [];
    const stub = async () => {};
    const driver = {screen:"screen",inWorld:"world",worldMs:5000,waitEv:stub,key:stub,chord:stub,move:stub,sleep:stub,
        shot:async name=>shots.push(name),click:async()=>{saved=true;},
        reloadProfile:async()=>{reloaded=true;},
        ev:async expr=>{
            if (expr==="world") return true;
            if (expr==="screen") return "Settings";
            if (expr.endsWith('("buttons")')) return {width:320,height:240};
            if (expr.endsWith('("pause")')) return {disconnect:{active:true,point:[1,2]}};
            if (expr.endsWith('("worlds")')) return {size:1,first:"World",point:[12,12],scale:[3,3],entry:[0,0],
                play:{point:[1,2],active:true}};
            if (expr.endsWith('("tooltips")')) return {tooltips:[tooltips.shift()]};
            if (expr.includes("EaglerJvmBridge.fs")) return null;
            if (expr.includes("storedConfigs")) return !saved;
            throw Error("Unexpected probe " + expr);
        }};
    const spec = {hotkeys:[{screen:"Settings",keys:["C"],
        edit:{point:[1,2],file:"example.json",path:["enabled"],expected:false}}],
        worldToggle:{offset:[-10,0],before:"add",after:"remove",reload:true,dataFile:"settings.dat"}};
    await assert.rejects(runScenario(driver,spec,result),/Missing or changed data file.*Missing restored tooltip/);
    assert.equal(reloaded,true);
    assert.equal(result.world.ok,false);
    assert.equal(result.world.reopened,true);
    assert.equal(result.hotkeys[0].ok,true);
    assert.equal(result.hotkeys[0].restored,false);
    assert.ok(shots.includes("restored-1"));
});
