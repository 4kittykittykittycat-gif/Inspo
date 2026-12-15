import {createHash} from "node:crypto";
import {basename} from "node:path";
import {readFileSync} from "node:fs";
import {ServerReplyError} from "./feature_checks.mjs";

const hash = data => createHash("sha256").update(data).digest("hex");
const id = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
const point = value => Number.isSafeInteger(value) && Math.abs(value) < 30000000;

export function readTemplates(file, jars) {
    const data = readFileSync(file);
    const {archives,templates} = JSON.parse(data);
    if (!templates || !archives || !Object.keys(templates).length) throw Error("Empty template index");
    for (const [name,sha256] of Object.entries(archives)) {
        const files = jars.filter(jar => basename(jar) === name);
        if (files.length !== 1 || hash(readFileSync(files[0])) !== sha256)
            throw Error("Template archive mismatch for " + name);
    }
    const index = new Map();
    let missing = 0;
    for (const [key,template] of Object.entries(templates)) {
        const {archive,blocks,palettes,samples,connectors,attachments=[],fallbackAir=0} = template;
        if (!id.test(key) || !Object.hasOwn(archives,archive) || !Number.isSafeInteger(blocks) || blocks < 0 ||
            !Number.isSafeInteger(fallbackAir) || fallbackAir < 0 || fallbackAir > blocks ||
            !Number.isSafeInteger(palettes) || palettes < 1 || !Array.isArray(samples) || samples.length > Math.min(blocks-fallbackAir,64) ||
            (connectors !== undefined && !(Number.isSafeInteger(connectors) && connectors >= 0 && connectors <= blocks-fallbackAir)) ||
            !Array.isArray(attachments) || attachments.some(s => !id.test(s.id) || ![s.x,s.y,s.z].every(point) ||
                (s.item !== undefined && !id.test(s.item))) ||
            samples.some(s => !id.test(s.id) || ![s.x,s.y,s.z].every(point) ||
                (s.fromJigsaw !== undefined && s.fromJigsaw !== true)))
            throw Error("Invalid block samples for " + key);
        missing += fallbackAir;
        index.set(key,template);
    }
    return {index,check:{archives,sha256:hash(data),size:index.size,fallbackAir:missing || undefined}};
}

// StructureTemplate transforms integer block positions by mirroring first,
// then rotating around the recorded pivot. Jigsaws rotate about zero.
// Discard positions outside the bounds without searching for an offset.
export function samplesForPiece(start, piece, template) {
    const [x0,y0,z0] = piece.origin;
    const [px,,pz] = piece.pivot ?? [0,0,0];
    const result = [];
    for (const sample of template.samples) {
        const {y,id,fromJigsaw} = sample;
        const x = (piece.mirror === "FRONT_BACK" ? -sample.x : sample.x) - px;
        const z = (piece.mirror === "LEFT_RIGHT" ? -sample.z : sample.z) - pz;
        let dx, dz;
        switch (piece.rotation) {
            case "NONE": dx=x; dz=z; break;
            case "CLOCKWISE_90": dx=-z; dz=x; break;
            case "CLOCKWISE_180": dx=-x; dz=-z; break;
            case "COUNTERCLOCKWISE_90": dx=z; dz=-x; break;
            default: throw Error("Invalid structure rotation");
        }
        const at = [x0+px+dx,y0+y,z0+pz+dz];
        if (at.every((v,i)=>point(v) && v>=start.bounds[i] && v<=start.bounds[i+3]))
            result.push(fromJigsaw ? {at,id,fromJigsaw} : {at,id});
    }
    return result;
}

// Runs in the browser. Read the actual client level only once its chunks arrived.
export function clientBlocks(samples, r = globalThis.__minecraftEngineSite.engine.runtime) {
    const mc = "net/minecraft/client/Minecraft";
    const client = r.invokeStatic(mc, "getInstance", "()L" + mc + ";", []);
    const level = r.getField(client,mc,"level","Lnet/minecraft/client/multiplayer/ClientLevel;");
    const cache = r.invokeVirtual(level,"getChunkSource","()Lnet/minecraft/client/multiplayer/ClientChunkCache;",[]);
    const registry = r.getStatic("net/minecraft/core/registries/BuiltInRegistries","BLOCK","Lnet/minecraft/core/DefaultedRegistry;");
    const chunks = new Map();
    return samples.map(({at}) => {
        const chunk = [at[0] >> 4, at[2] >> 4];
        const k = chunk.join(",");
        if (!chunks.has(k)) chunks.set(k, !!r.invokeVirtual(cache,"hasChunk","(II)Z",chunk));
        if (!chunks.get(k)) return null;
        const pos = r.invokeStatic("net/minecraft/core/BlockPos","containing","(DDD)Lnet/minecraft/core/BlockPos;",at);
        const state = r.invokeVirtual(level,"getBlockState",
            "(Lnet/minecraft/core/BlockPos;)Lnet/minecraft/world/level/block/state/BlockState;",[pos]);
        const block = r.invokeVirtual(state,"getBlock","()Lnet/minecraft/world/level/block/Block;",[]);
        const key = r.invokeInterface(registry,"net/minecraft/core/Registry","getKey",
            "(Ljava/lang/Object;)Lnet/minecraft/resources/Identifier;",[block]);
        return String(r.invokeVirtual(key,"toString","()Ljava/lang/String;",[]));
    });
}

export function matchedBlocks(samples, observed) {
    const seen = new Set();
    const distinct = new Set();
    const first = [], more = [];
    // Include a resolved connector in the limited server checks even
    // when the same block also appears in the ordinary palette.
    const entries = [...samples.entries()];
    if (samples.some(s=>s.fromJigsaw))
        entries.sort((a,b)=>Number(!!b[1].fromJigsaw)-Number(!!a[1].fromJigsaw));
    for (const [i,sample] of entries) {
        if (sample.id !== observed[i] || seen.has(sample.at.join(","))) continue;
        seen.add(sample.at.join(","));
        if (distinct.has(sample.id)) more.push(sample);
        else first.push(sample);
        distinct.add(sample.id);
    }
    return [...first,...more];
}

// A small number of terrain matches in a large piece can be coincidental.
// Require a majority of the original samples, including pending positions.
export function enoughMatches(samples,matches) {
    return matches.length>=3 && matches.length*2>samples.length &&
        new Set(matches.map(m=>m.id)).size>=2;
}

// Bounds include padding and air. Record possible intersections as review
// context only. Never remove a sample or excuse a mismatch because of one.
export function sampleOverlaps(start,structures,samples) {
    const hits=[];
    for (const {dimension,x,z,structure,bounds} of structures) {
        if (dimension!==start.dimension || (x===start.x && z===start.z && structure===start.structure)) continue;
        const positions=samples.filter(({at})=>at.every((n,i)=>n>=bounds[i] && n<=bounds[i+3])).length;
        if (positions) hits.push({x,z,structure,bounds,positions});
    }
    return hits;
}

// Natural updates and delayed chunk packets can both change a sampled cell.
// Preserve every discrepancy and fail the run even if the sides later agree.
export class BlockMismatch extends Error {}

export async function compareTemplates(driver, start, index, comparisons) {
    const {ev,sleep,worldMs=180000} = driver;
    const pending = [];
    for (const piece of start.templates || []) {
        const template = index.get(piece.template);
        if (!template) continue;
        const samples = samplesForPiece(start,piece,template);
        const comparison = {...piece, archive:template.archive, palettes:template.palettes,
            templateBlocks:template.blocks, samples, confirmed:[]};
        if (template.fallbackAir) comparison.fallbackAir=template.fallbackAir;
        comparisons.push(comparison);
        if (start.connectors?.template === piece.template && template.connectors !== undefined) {
            comparison.connectors = {...start.connectors,archiveCount:template.connectors};
            if (template.palettes === 1 && template.connectors !== start.connectors.total)
                throw Error("Jigsaw connector count differs for " + piece.template);
        }
        if (samples.length) pending.push(comparison);
    }
    // Chunk packets need not arrive in piece order. Poll every pending piece
    // under one deadline. A null reading means unavailable, never air.
    const deadline = Date.now() + Math.min(worldMs,180000);
    while (pending.length) {
        const batch = pending.splice(0);
        const all = batch.flatMap(c=>c.samples);
        const blocks = await ev("(" + clientBlocks + ")(" + JSON.stringify(all) + ")");
        if (blocks.length !== all.length) throw Error("Missing client block readings");
        let offset = 0, focus = null;
        const checked = new Set();
        for (const comparison of batch) {
            const {samples} = comparison;
            const observed = comparison.observed = blocks.slice(offset,offset+samples.length);
            offset += samples.length;
            const matches = matchedBlocks(samples,observed);
            comparison.clientMatches = matches.length;
            const enough = comparison.sufficient = enoughMatches(samples,matches);
            // Keep the original focus. The same client snapshot can also
            // prove an injected piece from another archive. Apply the same
            // thresholds and server checks once per additional archive.
            if (focus && (!enough || checked.has(comparison.archive))) continue;
            if (!enough && observed.includes(null) && Date.now()<deadline) {
                pending.push(comparison);
                continue;
            }
            await confirmBlocks(driver,comparison,matches);
            if (enough) {
                checked.add(comparison.archive);
                focus ??= comparison.confirmed[0].at;
            }
        }
        if (focus) return focus;
        if (pending.length) await sleep(1000);
    }
    return null;
}

// Bound command volume. Review identities, processors, visual output and
// multi-palette cases separately before giving compatibility credit.
async function confirmBlocks({ask,ev,sleep,query},comparison,matches) {
    if (!matches.length) return;
    // All conditions describe one client snapshot. Drain every reply
    // before sending a diagnostic or moving on to the next piece.
    const samples=matches.slice(0,6);
    const conditions=samples.map(sample=>"block "+sample.at.join(" ")+" "+sample.id);
    const start=Date.now();
    const replies=await query(conditions);
    comparison.serverCheck={conditions,replies,elapsed:Date.now()-start};
    if (replies.length!==samples.length || replies.some(line=>!/\[CHAT\] Test (?:passed|failed)$/.test(line)))
        throw new ServerReplyError("Incomplete or invalid block replies");
    for (const [n,sample] of samples.entries()) {
        const condition = "block " + sample.at.join(" ") + " ";
        if (!replies[n].endsWith("Test passed")) {
            const history = comparison.mismatch = {...sample, readings:[]};
            for (let i=0;i<3;i++) {
                if (i) await sleep(1000);
                const [client] = await ev("(" + clientBlocks + ")(" + JSON.stringify([sample]) + ")");
                const expected = await ask(condition + sample.id);
                const agrees = client === sample.id ? expected :
                    (id.test(client) ? await ask(condition + client) : false);
                history.readings.push({client,expected,agrees});
                if (agrees) break;
            }
            throw new BlockMismatch("Server disagrees with client block at " + sample.at.join(","));
        }
        comparison.confirmed.push(sample);
    }
}
