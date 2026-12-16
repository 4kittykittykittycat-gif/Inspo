import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {readRecipes} from "./crafting.mjs";
import {computerId,programEvidence,shellReady,terminalLines,waitTerminal} from "./computer.mjs";

const [spec]=JSON.parse(readFileSync(new URL("cases/computer.json",import.meta.url)));
const types=spec.computer;
const target=[8,220,9];

test("programming requires a single crafted and placed computer with known screen types",()=>{
    assert.deepEqual(readRecipes([spec])[0].computer,types);
    for (const bad of [{table:false},{count:2},{place:false},{pair:true},{computer:null},
            {computer:{...types,extra:"bad"}},{computer:{...types,terminal:"bad.class"}}])
        assert.throws(()=>readRecipes([{...spec,...bad}]));
});

test("terminal deadlines retain the failed command and last display without a fallback pass",async()=>{
    const text=["CraftOS 1.9","> label get","Error",">"];
    const report={};
    const driver={worldMs:900000,screen:"'ComputerScreen'",waitEv:async(expr,ms)=>{
        assert.match(expr,/label get/);
        assert.equal(ms,30000);
        throw Error("original timeout");
    },ev:async(expr,ms)=>{
        assert.equal(ms,5000);
        return {screen:"ComputerScreen",lines:text};
    }};
    await assert.rejects(waitTerminal(driver,"read()",report,"label get","label"),/original timeout/);
    assert.deepEqual(report.incomplete,{command:"label get",timeout:30000,screen:"ComputerScreen",lines:text});
    driver.waitEv=async(expr,ms)=>{assert.equal(ms,120000); throw Error("boot failed")};
    driver.ev=async()=>{throw Error("context lost")};
    await assert.rejects(waitTerminal(driver,"read()",report),/boot failed/);
    assert.equal(report.incomplete.readError,"context lost");
    driver.worldMs=4200;
    driver.waitEv=async(expr,ms)=>{assert.equal(ms,4200);return text};
    assert.equal(await waitTerminal(driver,"read()",{}),text);
});

test("read terminal text only from the specified screen",()=>{
    const calls=[];
    const context={invokeStatic:()=>0,getField:(_,owner,field)=>field,isInstanceOf:(obj,name)=>
        obj==="screen" && name===types.screen,invokeVirtual:(obj,name,desc,args)=>{
            calls.push(name);
            if(name==="screen")return name;
            if(name==="getHeight")return 2;
            if(name==="getLine")return ["CraftOS 1.9   ",">  "][args[0]];
            if(name==="toString")return obj;
            throw Error(name);
        }};
    const boot=terminalLines(types,context);
    assert.equal(shellReady(boot),true);
    assert.deepEqual(calls,["screen","getHeight","getLine","toString","getLine","toString"]);
    assert.equal(terminalLines({...types,screen:"other"},context),null);
    assert.ok(!shellReady(["Loading...",">"]));
});

test("require the command, its output, a fresh prompt, lamp changes and the same computer after save",()=>{
    const sample=(rows,lit=false)=>({lines:[...rows,">"],lit,hit:{target},
        client:"Block{minecraft:redstone_lamp}[lit="+lit+"]",server:true});
    const evidence={disconnected:true,reopened:true,world:"Test",boot:["CraftOS 1.9",">"],
        saved:{data:'{ComputerId: 0, Label: "webcraft"}',server:true},
        loaded:{data:'{Label: "webcraft", ComputerId: 0}',server:true},
        initial:sample(["> label set webcraft",'Computer label set to "webcraft"']),
        powered:sample(["> redstone set top true"],true),
        reset:sample(["> redstone set top false"]),
        rejoined:sample(["> label get",'Computer label is "webcraft"'])};
    assert.ok(programEvidence(evidence,target));
    assert.equal(computerId('{"ComputerId":1}'),1);
    for (const bad of ["{ComputerId:-1}","{ComputerId:2,ComputerId:3}","{NonComputerId:1}","{ComputerId:1.2}"])
        assert.equal(computerId(bad),null);
    for (const change of [r=>r.boot=[],r=>r.saved.server=false,r=>r.disconnected=false,
        r=>r.loaded.data="{ComputerId: 1}",r=>r.reset.lines=r.powered.lines,r=>r.powered.server=false,
        r=>r.powered.client=r.reset.client,r=>r.powered.hit.target=[8,221,9],
        r=>r.initial.lines.splice(1,1),r=>r.reset.lines.pop(),r=>r.rejoined.lines.splice(0,1)]) {
        const copy=structuredClone(evidence);
        change(copy);
        assert.ok(!programEvidence(copy,target));
    }
});
