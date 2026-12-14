import {test} from "node:test";
import assert from "node:assert/strict";
import {readScenario,serverTimes,clockDelta,runScenario} from "./scenario.mjs";

test("scenarios use safe config names and require testable observations", () => {
    const read = spec => readScenario(JSON.stringify(spec));
    const scenario = {files:{"tweak.toml":"[clock]\nrate=0\n"},clockRate:0,
        worldToggle:{offset:[-4,0],before:"enable",after:"disable"},hotkeys:[{keys:["C","L"],screen:"MyScreen"}]};
    assert.equal(read(scenario).clockRate,0);
    assert.notEqual(read(scenario).sha256,read({...scenario,clockRate:1}).sha256);
    for (const name of ["../config.toml","mods/m.jar","/config/a.json","token.json","launcher_accounts.json","a.txt"])
        assert.throws(()=>read({files:{[name]:"1"},clockRate:1}));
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
