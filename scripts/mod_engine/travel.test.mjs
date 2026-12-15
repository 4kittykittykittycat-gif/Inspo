import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {travelTarget, sampleTerrain, placementProbe} from "./travel.mjs";
import {waitForTicking} from "./placement.mjs";

test("remote input waits for a fresh active player chunk on the correct side and dimension",async ()=>{
    const prefix="10.1 [log] {W} WEBCRAFT_TICKING minecraft:overworld -68 -118 ";
    const valid=prefix+"1200 ENTITY_TICKING true false true";
    const log=[valid,valid.replace("overworld","the_end"),valid.replace("-68","-67"),
        valid.replace("ENTITY_TICKING","FULL"),valid.replace("true false true","true true true"),
        valid.replace("true false true","false false true"),valid.replace("true false true","true false false"),
        valid.replace("1200","1400")];
    const driver={log,ev:async()=>"minecraft:overworld",worldMs:5000,
        waitLog:async(re,ms,label,i)=>{
            if (!log[i]) throw Error("No emitted status");
            assert.ok(re.test(log[i]));
            return i;
        }};
    const outcome=await waitForTicking(driver,-1078,-1888,1);
    assert.equal(outcome.tick,1400);
    await assert.rejects(waitForTicking(driver,-1078,-1888,log.length),/No emitted status/);
});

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
    assert.equal(sample().chunks.length,4);
    assert.deepEqual(Array.from(sample().chunks.filter(c=>c.loaded),c=>c.key),["0,0"]);
    for (const x of [-1,0]) for (const z of [-1,0]) seen.add([x,z].join(","));
    const result = sample();
    assert.equal(result.samples,1);
    assert.equal(result.observed[0][0],"minecraft:plains");
});

test("a miss is not a block hit, and an empty section is not rendered", () => {
    const hit = {getType:{name:"MISS"}, getBlockPos:{getX:-1,getY:219,getZ:18},getDirection:{name:"UP"}};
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
    const precise = () => runInNewContext(`(${placementProbe})(-1,219,18,rt,true)`,{rt});
    assert.equal(inspect().target,null);
    assert.equal(precise().location,undefined);
    assert.equal(inspect().face,null);
    assert.equal(inspect().layers,false);
    hit.getType.name = "BLOCK";
    mesh.hasRenderableLayers = true;
    assert.deepEqual([...inspect().target],[-1,219,18]);
    assert.equal(inspect().face,"UP");
    assert.equal(inspect().layers,true);
    hit.getLocation={x:-.5,y:219.5,z:18.4};
    assert.deepEqual([...precise().location],[-.5,219.5,18.4]);
    assert.equal(inspect().location,undefined);
});
