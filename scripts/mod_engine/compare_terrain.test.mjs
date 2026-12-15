import {test} from "node:test";
import assert from "node:assert/strict";
import {compareWorlds,terrainReadings} from "./compare_terrain.mjs";

const seed="-9007199254740993";
const url="http://127.0.0.1:8264/?webgl&seed="+seed;
const prefix="5.6 [log] {W} WEBCRAFT_";
const sample=[
    "SERVER starting","SERVER started",
    "NOISE minecraft:overworld minecraft:overworld -64 384 63 "+seed,
    "DENSITY minecraft:overworld -504 63 -248 -0.01 0.4 0.1 -0.3",
    "DENSITY minecraft:overworld 8 63 8 0.1 3.1E-6 0.0 0.7",
    "DENSITY minecraft:overworld 520 63 264 0.2 -1.0 0.0 1.25",
    "SOURCE minecraft:worldgen/noise_settings/overworld.json vanilla",
    "SOURCE minecraft:worldgen/density_function/overworld/continents.json vanilla",
    "SOURCE minecraft:worldgen/density_function/overworld/erosion.json vanilla",
    "SOURCE minecraft:worldgen/density_function/overworld/final_density.json <missing>"
].map(s=>prefix+s);
const spawn=prefix+"CHUNK minecraft:overworld -1 1 minecraft:river 62 minecraft:water";
const rock=prefix+"CHUNK minecraft:overworld 1 0 minecraft:plains 64 minecraft:stone";

function pair() {
    const probe={file:"probe.jar",sha256:"d".repeat(64)};
    const control={conditions:"c".repeat(64),check:{url,probe},
        job:{build:"one",url,probe,slugs:["base"],archives:{"base.jar":"a"},inputs:{"world-probe":probe.sha256}},
        lines:[...sample,spawn,rock]};
    const variant=structuredClone(control);
    variant.job.slugs.push("more");
    variant.job.build="two";
    variant.job.archives["more.jar"]="b";
    return [control,variant];
}

test("compare only same-position server samples, including the seed after a reload",()=>{
    const [a,b]=pair();
    a.lines.push(...sample);
    b.lines[4]=b.lines[4].replace("3.1E-6","0.8");
    b.lines[8]=b.lines[8].replace("vanilla","test pack");
    b.lines[10]=spawn.replace("62","124").replace("river","windswept_hills").replace("water","stone");
    b.lines.push(rock.replace(" 1 0 "," 0 0 "),rock.replace("minecraft:overworld","minecraft:the_end"));
    const result=compareWorlds(a,b,"more");
    assert.equal(result.seed,seed);
    assert.equal(result.control.starts,2);
    assert.equal(result.common,2);
    assert.deepEqual(result.resources,["minecraft:worldgen/density_function/overworld/erosion.json"]);
    assert.deepEqual(result.density,[0]);
    assert.deepEqual(result.changed,{height:1,biome:1,surface:1});
    assert.equal(result.differences[0].before.height,62);
    assert.equal(result.differences[0].after.height,124);
    const unchanged=compareWorlds(...pair(),"more");
    assert.deepEqual(unchanged.differences,[]);
    assert.deepEqual(unchanged.density,[]);
});

test("reject different sites, options, drivers, archives, load order and ambiguous seeds",()=>{
    for (const edit of [
        b=>b.conditions="f".repeat(64), b=>delete b.conditions,
        b=>b.job.probe.sha256="a".repeat(64), b=>b.job.inputs.templates="abc",
        b=>b.check.superflat=true, b=>b.job.slugs.reverse(),
        b=>b.job.archives["base.jar"]="x", b=>b.job.archives["extra.jar"]="y",
        b=>b.job.url+="&opt", b=>b.check.visits=[],
        b=>b.lines.splice(-2)
    ]) {
        const [a,b]=pair();
        edit(b);
        assert.throws(()=>compareWorlds(a,b,"more"));
    }
    for (const suffix of ["","seed=foo","seed=9223372036854775808","seed=1&seed=1"]) {
        const [a,b]=pair();
        for (const item of [a,b]) item.job.url=item.check.url="http://localhost/?"+suffix;
        assert.throws(()=>compareWorlds(a,b,"more"),/seed/);
    }
});

test("reject duplicate, inconsistent, incomplete, client-only and malformed probe data",()=>{
    const parse=lines=>terrainReadings(lines,seed);
    for (const bad of [[],sample.slice(1),sample.slice(0,-1),[...sample,...sample.slice(0,-1)],
        [...sample,sample[6]],[...sample,sample[4]],[...sample,sample[2]],[...sample,spawn,spawn],
        [...sample,...sample.map(v=>v.replace("3.1E-6","3.2E-6"))],
        sample.map(v=>v.replace(seed,"-9007199254740992")),
        sample.map(v=>v.replace("3.1E-6","NaN")),sample.map(v=>v.replace("520","518")),
        sample.map(v=>v.replace("{W} ","")),[...sample,spawn.replace("62","not-a-number")]])
        assert.throws(()=>parse(bad));
    const lines=sample.map(v=>v.replace("{W} ","{W} [INFO] minecraft - [STDOUT]: "));
    assert.equal(parse([...lines,spawn.replace("{W} ","")]).chunks.size,0);
});
