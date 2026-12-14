import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {travelTarget, sampleTerrain, placementProbe} from "./travel.mjs";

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

test("sampling never treats an absent client chunk as a biome", () => {
    const cache = {}, level = {};
    const seen = new Set();
    const rt = {
        invokeStatic: (_,method,desc,at) => method === "containing" ? at : {},
        getField: () => level,
        invokeVirtual(obj, method, desc, args) {
            switch (method) {
                case "getChunkSource": return cache;
                case "hasChunk":
                    assert.equal(obj,cache);
                    return seen.has(args.join(","));
                case "getBiome": return "minecraft:plains";
                case "get": case "identifier": case "toString": return obj;
                default: throw Error(method);
            }
        },
        invokeInterface: obj => obj
    };
    const sample = () => runInNewContext(`(${sampleTerrain})(0,0,0,rt)`,{rt});
    seen.add("0,0");
    assert.equal(sample().samples,0);
    assert.equal(sample().pending,1);
    for (const x of [-1,0]) for (const z of [-1,0]) seen.add([x,z].join(","));
    const result = sample();
    assert.equal(result.samples,1);
    assert.equal(result.observed[0][0],"minecraft:plains");
});

test("a miss is not a block hit, and an empty section is not rendered", () => {
    const hit = {getType:{name:"MISS"}, getBlockPos:{getX:-1,getY:219,getZ:18}};
    const mesh = {hasRenderableLayers:false};
    const renderer = {viewArea:{getRenderSectionAt:{getSectionMesh:mesh}}};
    const rt = {
        invokeStatic: () => ({}),
        getField: (obj,owner,key) => key === "hitResult" ? hit : renderer,
        isInstanceOf: () => true,
        invokeVirtual: (obj,method) => obj[method],
        invokeInterface: (obj,owner,method) => obj[method]
    };
    const inspect = () => runInNewContext(`(${placementProbe})(-1,219,18,rt)`,{rt});
    assert.equal(inspect().target,null);
    assert.equal(inspect().layers,false);
    hit.getType.name = "BLOCK";
    mesh.hasRenderableLayers = true;
    assert.deepEqual([...inspect().target],[-1,219,18]);
    assert.equal(inspect().layers,true);
});
