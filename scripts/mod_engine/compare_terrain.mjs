// Compare an independently generated pair of worlds. A delta is evidence
// to inspect with visits and screenshots. It never awards a verdict.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {isDeepStrictEqual as equal,parseArgs} from "node:util";
import {readAttempt} from "./attempts.mjs";
import {digest} from "./batch_plan.mjs";
import {evidencePath,siteSnapshot} from "./evidence.mjs";
import {generatedWorld} from "./world_evidence.mjs";

const worker=/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_(SERVER|NOISE|DENSITY|SOURCE|CHUNK)\b(.*)$/;
const files=["noise_settings/overworld","density_function/overworld/continents",
    "density_function/overworld/erosion","density_function/overworld/final_density"]
    .map(path=>"minecraft:worldgen/"+path+".json");
const integer=/^-?(0|[1-9]\d*)$/;
const decimal=/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/;
const overworld="minecraft:overworld";
const position=row=>row.x+","+row.z;

// One full reading per server startup, including any reopen. Preserve the
// actual seed as a signed long throughout. A URL alone cannot establish it.
export function terrainReadings(lines,seed) {
    const starts=[],chunks=new Map();
    let current, starting=false;
    for (const line of lines) {
        const match=line.match(worker);
        if (!match) continue;
        const [,type,body]=match;
        const [first,...args]=body.trim().split(/\s+/);
        if (type==="CHUNK") {
            if (first!==overworld) continue;
            const event=generatedWorld([line]).chunks[0];
            if (!event || !args[0] || ![args[0],args[1],args[3]].every(x=>integer.test(x)) ||
                    chunks.has(position(event))) throw Error("Missing or repeated generated chunk "+line);
            chunks.set(position(event),event);
            continue;
        }
        if (type==="SERVER") {
            if (first==="started" && !args.length && starting) {
                starting=false;
                current={sources:{},density:{}};
                starts.push(current);
            } else if (first==="starting" && !args.length && !starting) {
                current=null;
                starting=true;
            }
            else throw Error("Invalid server event "+line);
            continue;
        }
        if (!current) throw Error("Reading outside a server session");
        if (type==="SOURCE") {
            if (!files.includes(first) || Object.hasOwn(current.sources,first) || !args.length)
                throw Error("Unexpected worldgen resource "+line);
            current.sources[first]=args.join(" ");
            continue;
        }
        if (first!==overworld) throw Error("Unexpected generator dimension "+first);
        if (type==="NOISE") {
            const [settings,minY,height,sea,worldSeed]=args;
            if (current.noise || args.length!==5 || !/^[\w.-]+:[\w./-]+$/.test(settings) ||
                    ![minY,height,sea].every(x=>integer.test(x) && Number.isSafeInteger(Number(x))) ||
                    Number(height)<=0 || worldSeed!==seed) throw Error("Invalid generator or seed "+line);
            current.noise={settings,minY:Number(minY),height:Number(height),sea:Number(sea),seed};
        } else {
            const [x,y,z,...values]=args;
            const index=(Number(x)-8)/512;
            if (!current.noise || ![x,y,z].every(v=>integer.test(v)) || ![-1,0,1].includes(index) ||
                    Number(y)!==current.noise.sea || Number(z)!==index*256+8 ||
                    Object.hasOwn(current.density,index) || values.length!==4 ||
                    !values.every(v=>decimal.test(v) && Number.isFinite(Number(v))))
                throw Error("Invalid density sample "+line);
            const [continents,erosion,ridges,depth]=values.map(Number);
            current.density[index]={x:Number(x),y:Number(y),z:Number(z),continents,erosion,ridges,depth};
        }
    }
    if (!current || starts.some(row=>!row.noise || Object.keys(row.sources).length!==files.length ||
            Object.keys(row.density).length!==3 || !equal(row,starts[0])))
        throw Error("Missing or inconsistent generator readings");
    return {generator:current,starts:starts.length,chunks};
}

export function compareWorlds(control,variant,target) {
    const a=control.job,b=variant.job;
    if (!/^[a-f0-9]{64}$/.test(control.conditions) || control.conditions!==variant.conditions ||
            !a.probe?.sha256 || !equal(a.probe,b.probe) || !equal(a.inputs,b.inputs) ||
            !equal(control.check,variant.check) || control.check.superflat ||
            a.url!==b.url || a.url!==control.check.url || !equal(a.probe,control.check.probe))
        throw Error("Mismatched test conditions or probe");
    const seeds=new URL(a.url).searchParams.getAll("seed");
    if (seeds.length!==1 || !integer.test(seeds[0]) || String(BigInt.asIntN(64,BigInt(seeds[0])))!==seeds[0])
        throw Error("Expected one explicit signed seed");
    const [seed]=seeds;
    const extra=Object.keys(b.archives).filter(jar=>!Object.hasOwn(a.archives,jar));
    if (!target || a.slugs.includes(target) || !equal([...a.slugs,target],b.slugs) || extra.length!==1 ||
            Object.keys(a.archives).some(file=>a.archives[file]!==b.archives[file]))
        throw Error("Expected one additional target and archive in the same load order");
    const before=terrainReadings(control.lines,seed),after=terrainReadings(variant.lines,seed);
    const keys=["height","surface","biome"];
    const changed={height:0,surface:0,biome:0},differences=[];
    let common=0;
    for (const [key,one] of before.chunks) {
        const two=after.chunks.get(key);
        if (!two) continue;
        common++;
        const fields=keys.filter(k=>one[k]!==two[k]);
        if (!fields.length) continue;
        for (const field of fields) changed[field]++;
        differences.push({x:one.x,z:one.z,fields,before:one,after:two});
    }
    if (!common) throw Error("No common generated overworld chunks");
    differences.sort((a,b)=>Math.abs(b.after.height-b.before.height)-Math.abs(a.after.height-a.before.height) ||
        a.x-b.x || a.z-b.z);
    const summary=(row,{generator,starts,chunks})=>({build:row.job.build,starts,generator,chunks:chunks.size});
    return {target,archive:extra[0],seed,control:summary(control,before),variant:summary(variant,after),
        resources:files.filter(file=>before.generator.sources[file]!==after.generator.sources[file]),
        density:[-1,0,1].filter(i=>!equal(before.generator.density[i],after.generator.density[i])),
        common,changed,differences};
}

export function compareAttempts(site,baseline,candidate,target) {
    const lockFile=readFileSync(new URL("corpus-26.3.lock.json",import.meta.url)),sites=new Map();
    const context={lock:JSON.parse(lockFile),corpus:digest(lockFile),sites,site:siteSnapshot(site,sites).site};
    function load(out) {
        const attempt=readAttempt(out,context);
        if (attempt?.status!=="review" || !attempt.enteredWorld) throw Error("Need a clean same-site attempt "+out);
        const read=file=>readFileSync(evidencePath(out+"/"+file),"utf8");
        const {job,conditions}=JSON.parse(read("batch-input.json"));
        const {build,...check}=JSON.parse(read("review-input.json")).check;
        if (build!==job.build) throw Error("Mismatched build");
        return {job,conditions,check,lines:read(job.name+".log").split(/\r?\n/)};
    }
    return {site:context.site.sha256,...compareWorlds(load(baseline),load(candidate),target)};
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
    const {values:{site,target},positionals}=parseArgs({options:{site:{type:"string"},target:{type:"string"}},
        allowPositionals:true});
    if (!site || !target || positionals.length!==2) throw Error("Use --site DIR --target SLUG CONTROL VARIANT");
    console.log(JSON.stringify(compareAttempts(site,...positionals,target),null,2));
}
