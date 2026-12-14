import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {canopyColumn,canopyPlot,matchColumn} from "./canopy.mjs";

test("snow plot excludes the platform and samples only the interior of the roof",()=>{
    const {columns,from,to}=canopyPlot([-20,220,-2]);
    assert.deepEqual(from,[-16,220,-7]);
    assert.deepEqual(to,[-5,220,4]);
    assert.equal(new Set(columns.map(p=>p.join(","))).size,100);
    for (const [x,y,z] of columns) {
        assert.ok(x>from[0] && x<to[0] && z>from[2] && z<to[2]);
        const points=canopyColumn([x,y,z]);
        assert.deepEqual(points.map(p=>p.at),[219,220,221,222,223,224].map(h=>[x,h,z]));
    }
});

test("require a transition from air to snow under a continuous leaf ceiling",()=>{
    const check=runInNewContext("("+matchColumn+")");
    const air="minecraft:air",snow="minecraft:snow";
    const before=["minecraft:grass_block",air,air,air,air,"minecraft:oak_leaves"];
    const after=before.with(1,snow);
    assert.ok(check(before,air));
    assert.ok(check(after,snow));
    assert.ok(!check(after,air) && !check(before,snow));
    for (let i=0;i<after.length;i++) assert.ok(!check(after.with(i,null),snow));
    assert.ok(!check(after.with(5,air),snow));
    assert.ok(!check(after.with(4,snow),snow));
    assert.ok(!check([...before,snow],snow));
});
