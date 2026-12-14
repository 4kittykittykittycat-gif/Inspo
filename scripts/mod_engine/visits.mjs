import {sampleTerrain,travelTarget} from "./travel.mjs";
import {generatedWorld,locateResult} from "./world_evidence.mjs";

export function parseVisits(value) {
    if (!value) return [];
    return value.split(",").map(spec => {
        const parts = spec.match(/^(biome|structure)=(#?[a-z0-9_.-]+:[a-z0-9_./-]+)$/);
        if (!parts) throw Error("Expected biome=ID or structure=#TAG, got " + spec);
        return {kind:parts[1], query:parts[2]};
    });
}

export async function travelLoaded(driver, x,y,z,pitch) {
    const {chat,ask,sleep,waitEv,worldMs} = driver;
    const target = travelTarget(x,y,z);
    const end = Date.now()+worldMs;
    await chat(target.teleport(pitch));
    await waitEv(target.arrived,worldMs,"arrival in new terrain");
    // The teleport is acknowledged before the chunk reaches full status. Poll
    // within one deadline, even if the server is still generating its neighbors.
    while (Date.now() < end) {
        if (await ask(`loaded ${x} ${y} ${z}`, Math.max(1000,end-Date.now()))) return [x,y,z];
        await sleep(800);
    }
    throw Error("Server did not load the destination chunk");
}

export function nearbyStart(events, location, dimension) {
    return events.structures.find(s => s.dimension === dimension && s.structure === location.id &&
        ((s.x === (location.x >> 4) && s.z === (location.z >> 4)) ||
         (s.bounds[0] <= location.x && location.x <= s.bounds[3] &&
          s.bounds[2] <= location.z && location.z <= s.bounds[5])));
}

// Locate is a search, not proof of generation. Travel to the result, wait for
// real chunks, then compare the client biome or a generated structure start.
export async function visitWorld(driver, targets, results) {
    const {chat,ask,log,waitLog,sleep,ev,shot,key,worldMs} = driver;
    await chat("/gamemode spectator");
    for (const {kind,query} of targets) {
        const visit = {kind,query};
        results.push(visit);
        const mark = log.length;
        await chat("/locate " + kind + " " + query);
        const index = await waitLog(/\[CHAT\] (?:The nearest |Could not find |There is no |Can't find |Unknown |Invalid |Expected )/,
            worldMs, "locating " + query, mark);
        visit.response = log[index];
        const found = visit.location = locateResult(visit.response);
        if (!query.startsWith("#") && found.id !== query) throw Error("Unexpected locate result for " + query);
        const {x,z} = found;
        visit.loaded = await travelLoaded(driver,x,180,z,85);
        const end = Date.now() + 90000;
        let center, sample, structure;
        const dimension = await ev("EaglerMods.getState().dimension");
        visit.dimension = dimension;
        do {
            const events = generatedWorld(log);
            center = events.chunks.find(c => c.dimension === dimension && c.x === (x>>4) && c.z === (z>>4));
            if (kind === "structure") structure = nearbyStart(events,found,dimension);
            sample = await ev(`(${sampleTerrain})(${x},${z},16,undefined,${found.y ?? 80})`);
            if (sample.samples && !sample.pending && center && (kind === "biome" || structure)) break;
            await sleep(1000);
        } while (Date.now() < end);
        visit.center = center;
        visit.terrain = sample;
        if (!center || !sample.samples) throw Error("Missing generated terrain at " + query);
        if (kind === "biome") {
            const match = sample.observed.find(([id]) => id === found.id);
            if (!match) throw Error("Located biome missing from client samples at " + query);
            visit.confirmed = await ask("biome " + match[1].join(" ") + " " + found.id);
            if (!visit.confirmed) throw Error("Located biome differs on the server at " + query);
        } else {
            visit.start = structure;
            if (!structure) throw Error("No generated structure start matching " + found.id);
        }
        // Take an unobstructed view above the natural surface. Never place or
        // replace a block here. A start alone cannot establish visual fidelity.
        const height = Math.max(center.height, structure?.bounds[4] ?? center.height);
        const camera = travelTarget(x,height+28,z);
        await chat(camera.teleport(88));
        await sleep(3500);
        await key("F1","F1",112);
        await sleep(800);
        await shot("visit-" + results.length);
        await key("F1","F1",112);
        visit.surface = await ask(`block ${center.x*16+8} ${center.height} ${center.z*16+8} ${center.surface}`);
        if (!visit.surface) throw Error("Generated surface block differs at " + query);
    }
}
