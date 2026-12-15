import {FeatureFailure} from "./feature_checks.mjs";
import {clientBlocks} from "./template_evidence.mjs";
import {sampleTerrain,placementProbe,travelTarget} from "./travel.mjs";
import {captureSurface} from "./surface_frame.mjs";
import {travelLoaded,waitForColumns} from "./visits.mjs";
import {generatedWorld} from "./world_evidence.mjs";

const id = value => typeof value === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
const object = value => !!value && typeof value === "object" && !Array.isArray(value);

export function readLandscape(spec) {
    if (!object(spec) || Object.keys(spec).some(k=>!["chunk","radius","biome","blocks","spread","dimension","inspect"].includes(k)))
        throw Error("Unknown landscape setting");
    const {chunk,radius=1,biome,blocks,spread={},dimension,inspect} = spec;
    if (dimension!==undefined && !id(dimension)) throw Error("Expected dimension identifier");
    if (inspect!==undefined && (!dimension || !object(inspect) || Object.keys(inspect).length!==2 ||
        typeof inspect.command!=="string" || !/^[a-z0-9_][a-z0-9_.-]{0,47} debug$/.test(inspect.command) ||
        !object(inspect.fields) || !Object.keys(inspect.fields).length ||
        Object.entries(inspect.fields).some(([k,v])=>!/^\w[\w]*(?:\(\))?$/.test(k) ||
            typeof v!=="string" || !/^(?:[a-zA-Z0-9_./:-]+|[a-z0-9_.-]+:\*)$/.test(v))))
        throw Error("Expected a debug command with worker fields");
    if (!Array.isArray(chunk) || chunk.length !== 2 || chunk.some(v=>!Number.isSafeInteger(v) || Math.abs(v)>1874995)
            || !Number.isInteger(radius) || radius<0 || radius>2 || !id(biome))
        throw Error("Expected terrain chunk [x,z], search radius 0..2 and biome");
    if (!Array.isArray(blocks) || !blocks.length || blocks.length>16 || !blocks.every(id) || new Set(blocks).size!==blocks.length)
        throw Error("Expected distinct surface block identifiers");
    if (!object(spread) || Object.entries(spread).some(([key,p])=>!id(key) || !Array.isArray(p) || p.length!==2 ||
            !p.every(Number.isSafeInteger) || p[0]<=p[1] || p[1]<0))
        throw Error("Expected structure set to [spacing,separation] mapping");
    return {chunk,radius,biome,blocks,spread,...(dimension?{dimension}:{}),...(inspect?{inspect}:{})};
}

export function observedSpreads(lines,expected) {
    const result = {};
    for (const line of lines) {
        const m = line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_SPREAD (\S+) (\d+) (\d+)$/);
        if (!m || !Object.hasOwn(expected,m[1])) continue;
        const [,key,a,b] = m;
        if (result[key] && (result[key][0]!==+a || result[key][1]!==+b))
            throw Error("Conflicting server spacing for " + key);
        result[key]=[+a,+b];
    }
    return result;
}

// Runs in the browser. Never fetch a column from an unloaded chunk. Level
// reports the first free height, while the server probe reads the chunk.
export function clientSurface(cx,cz,read,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc = "net/minecraft/client/Minecraft", type = "net/minecraft/world/level/levelgen/Heightmap$Types";
    const client = r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const level = r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const cache = r.invokeVirtual(level,"getChunkSource","()Lnet/minecraft/client/multiplayer/ClientChunkCache;",[]);
    if (!r.invokeVirtual(cache,"hasChunk","(II)Z",[cx,cz])) return null;
    const map = r.getStatic(type,"WORLD_SURFACE","L"+type+";");
    const samples = [];
    for (let x=cx*16;x<cx*16+16;x++) for (let z=cz*16;z<cz*16+16;z++) {
        const y = r.invokeVirtual(level,"getHeight","(L"+type+";II)I",[map,x,z]);
        samples.push({at:[x,y-1,z]});
    }
    const values = read(samples,r);
    return values.map((id,i)=>({id,at:samples[i].at}));
}

// Debug commands may print on the worker instead of replying to the chat.
// Never accept a local echo, earlier output or conflicting observations.
export function workerFields(lines,wanted) {
    const result={};
    for (const line of lines) {
        const m=line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?([a-zA-Z][a-zA-Z0-9_]*(?:\(\))?) = (.+)$/);
        if (!m || !Object.hasOwn(wanted,m[1])) continue;
        if (Object.hasOwn(result,m[1]) && result[m[1]]!==m[2])
            throw Error("Conflicting server field "+m[1]);
        result[m[1]]=m[2];
    }
    return result;
}

export function matchFields(fields,wanted) {
    return Object.entries(wanted).every(([key,value])=>
        value.endsWith(":*") ? id(fields[key]) && fields[key].startsWith(value.slice(0,-1)) : fields[key]===value);
}

async function landmark(driver,result,spec,x,z) {
    const {ask,chat,log,sleep,worldMs}=driver;
    if (!await ask(travelTarget(x,135,z).atBlock)) throw Error("Wrong server position at landmark");
    if (!spec.inspect) return;
    const mark=log.length;
    const {command,fields}=spec.inspect;
    await chat("/"+command);
    const until=Date.now()+Math.min(30000,worldMs);
    do {
        result.fields=workerFields(log.slice(mark),fields);
        if (Object.keys(result.fields).length===Object.keys(fields).length) break;
        await sleep(400);
    } while (Date.now()<until);
    if (!matchFields(result.fields,fields)) throw new FeatureFailure("Unconfirmed landmark fields");
}

async function landscapeShot(driver,at,name,record) {
    // Stay clear of the game HUD and reject holes in both the overview
    // and the close-up. Renderer state alone is not visual evidence.
    await waitForColumns(driver,at,record.columns=[]);
    if (record.columns.at(-1)?.missing.length) throw new FeatureFailure("Missing columns near "+name);
    await driver.waitEv(`(${placementProbe})(${at.join(",")}).layers`,30000,"visible "+name);
    record.layers=true;
    await driver.key("F1","F1",112);
    try {
        await driver.sleep(700);
        await captureSurface(driver,name,record.capture={});
        if (!record.capture.complete) throw new FeatureFailure("Incomplete image "+name);
    } finally {
        await driver.key("F1","F1",112);
    }
}

export async function checkLandscape(driver,spec,result) {
    const {ev,chat,ask,log,sleep,shot} = driver;
    const {chunk:[cx,cz],radius,biome,blocks,spread} = spec;
    const failures = [];
    result.spread = observedSpreads(log,spread);
    for (const [key,[a,b]] of Object.entries(spread)) {
        const actual = result.spread[key];
        if (!actual || actual[0]!==a || actual[1]!==b) failures.push("structure spacing " + key);
    }
    await chat("/gamemode spectator");
    const x = cx*16+8, z = cz*16+8;
    const dimension=spec.dimension??"minecraft:overworld";
    if (spec.dimension) {
        await chat("/execute in "+dimension+" run tp @s "+(x+.5)+" 135 "+(z+.5)+" 0 80");
        await driver.waitEv("EaglerMods.getState().dimension==="+JSON.stringify(dimension),
            driver.worldMs,"entering landscape "+dimension);
        result.dimension=await ev("EaglerMods.getState().dimension");
        result.loaded=await travelLoaded(driver,x,135,z,80,{transition:result});
        await driver.waitEv(driver.inWorld,driver.worldMs,"active landscape");
    } else result.loaded = await travelLoaded(driver,x,135,z,80);
    if (!await ask("dimension "+dimension) || (spec.dimension && result.dimension!==dimension))
        throw Error("Wrong landscape dimension");
    const end = Date.now()+90000;
    do {
        result.generated = generatedWorld(log).chunks.find(c=>c.dimension===dimension && c.x===cx && c.z===cz);
        result.client = await ev(`(${sampleTerrain})(${x},${z},0)`);
        if (result.generated && result.client.samples) break;
        await sleep(600);
    } while (Date.now()<end);
    result.confirmed = await ask(`biome ${x} 80 ${z} ${biome}`);
    if (!result.confirmed || result.generated?.biome!==biome || result.client.observed[0]?.[0]!==biome)
        failures.push("center biome " + biome);
    if (spec.dimension) {
        if (!result.generated) throw new FeatureFailure("No generated landscape");
        await landscapeShot(driver,[x,result.generated.height,z],"landscape",result.overview={});
        try {
            await landmark(driver,result,spec,x,z);
        } catch (e) {
            // Still collect the independent roof and biome evidence on
            // a style mismatch. Never mask protocol or execution errors.
            if (!(e instanceof FeatureFailure)) throw e;
            failures.push(e.message);
        }
    } else await shot("landscape");
    const hits = result.hits = [];
    const scans = result.scans = [];
    const remaining = new Set(blocks);
    // Inspect complete columns at increasing distances. A neighbor can be a
    // different biome, so verify the exact feature position independently.
    for (let d=0;d<=radius && remaining.size;d++) {
        for (let i=-d;i<=d && remaining.size;i++) for (let j=-d;j<=d && remaining.size;j++) {
            if (Math.max(Math.abs(i),Math.abs(j))!==d) continue;
            const samples = await ev(`(${clientSurface})(${cx+i},${cz+j},${clientBlocks})`);
            const scan = {x:cx+i,z:cz+j,columns:samples?.length || 0};
            scans.push(scan);
            if (!samples) continue;
            scan.counts = {};
            for (const {id,at} of samples) {
                if (id) scan.counts[id]=(scan.counts[id] || 0)+1;
                if (!remaining.has(id)) continue;
                const client = await ev(`(${sampleTerrain})(${at[0]},${at[2]},0,undefined,${at[1]})`);
                if (client.observed[0]?.[0]!==biome) continue;
                const position = at.join(" ");
                const hit = {id,at,client,biome:await ask("biome "+position+" "+biome),
                    block:await ask("block "+position+" "+id)};
                hits.push(hit);
                if (!hit.biome || !hit.block) failures.push("server mismatch for "+id);
                remaining.delete(id);
            }
        }
    }
    if (remaining.size) failures.push("missing "+[...remaining].join(", "));
    for (const [i,{at:[x,y,z]}] of hits.entries()) {
        await travelLoaded(driver,x,y+6,z,88);
        await sleep(1550);
        if (spec.dimension) await landscapeShot(driver,[x,y,z],"landscape-"+(i+1),hits[i].view={});
        else await shot("landscape-"+(i+1));
    }
    if (failures.length) throw new FeatureFailure(failures.join(", "));
}
