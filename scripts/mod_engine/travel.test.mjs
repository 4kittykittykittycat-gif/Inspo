import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {travelTarget} from "./travel.mjs";

test("travel, arrival and placement reference the same block across zero", () => {
    for (const x of [-812,-1,0,807]) for (const z of [-919,-1,0,1000]) {
        const target = travelTarget(x,220,z);
        const [cx,y,cz] = target.teleport(60).split(" ").slice(2,5).map(Number);
        assert.deepEqual([Math.floor(cx),y,Math.floor(cz)], [x,220,z]);
        assert.equal(target.atBlock, `entity @s[x=${cx},y=220,z=${cz},distance=..0.25]`);
        const check = player => runInNewContext(target.arrived, {EaglerMods:{getState:() => ({player})}});
        assert.equal(check({x:cx,z:cz}),true);
        assert.equal(check({x:cx-768,z:cz-768}),false);
        assert.equal(check(null),false);
    }
    assert.throws(() => travelTarget(NaN,220,0));
});
