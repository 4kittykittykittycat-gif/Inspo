import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {screenProbe} from "./screen_probe.mjs";
import {checkSuperflat,selectSuperflat} from "./superflat.mjs";

function driver(options) {
    const events=[];
    return {
        events,
        async click(x,y) { events.push([x,y]); },
        async shot(name) { events.push(name); },
        async waitEv(expr) {
            const labels=options.shift();
            const buttons=labels.map(label=>({label,active:true,point:[70,22]}));
            return runInNewContext(expr.replace("("+screenProbe+")('buttons')","view"),
                {view:{buttons:[{label:"Create New World"},...buttons]}});
        }
    };
}

const normal="World Type: Default",extra="World Type: Test",flat="World Type: Superflat";
test("choose the requested preset by label through the World tab",async()=>{
    const d=driver([[normal],[extra],[flat]]), report={};
    await selectSuperflat(d,report);
    assert.deepEqual(report.presets,[normal,extra,flat]);
    assert.deepEqual(d.events,[[512,40],[70,22],[70,22],"superflat"]);
});

test("a duplicate selector and a preset cycle fail without creating a world",async()=>{
    const d=driver([[normal,flat]]);
    await assert.rejects(selectSuperflat(d,{}),/unique/);
    assert.deepEqual(d.events,[[512,40]]);
    const e=driver([[normal],[extra],[normal]]);
    await assert.rejects(selectSuperflat(e,{}),/No Superflat/);
});

test("require distinct terrain from the server at the actual Superflat height",()=>{
    const event=x=>"3.1 [log] {W} WEBCRAFT_CHUNK minecraft:overworld "+x+" 1 minecraft:plains -61 minecraft:grass_block";
    const good=[0,1,2].map(event);
    assert.equal(checkSuperflat(good).length,3);
    for (const altered of [good[0],event(2).replace("{W} ",""),event(2).replace("-61","64"),
            event(2).replace("overworld","the_nether"),event(2).replace("grass_block","air")])
        assert.throws(()=>checkSuperflat([good[0],good[1],altered]),/terrain/);
});
