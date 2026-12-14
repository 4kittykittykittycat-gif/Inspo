import {travelLoaded} from "./visits.mjs";
import {waitForClient} from "./workbench.mjs";
import {blockData} from "./face_storage.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

const id=value=>typeof value==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
const positive=(n,max)=>Number.isSafeInteger(n) && n>0 && n<=max;
const record=o=>o && typeof o==="object" && !Array.isArray(o);

// Build a single typed predicate per field, so matching the same item
// somewhere else in this block entity cannot satisfy the check.
export function fieldCondition(path,value) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*(\.[A-Za-z_][A-Za-z0-9_]*){0,7}$/.test(path) || !id(value))
        throw Error("Expected a simple field path and registry ID");
    return JSON.stringify(path.split(".").reduceRight((v,k)=>({[k]:v}),value));
}

export function readGeneratedBlocks(input) {
    if (!Array.isArray(input) || !input.length) throw Error("Expected generated block checks");
    const seen=new Set();
    for (const spec of input) {
        if (!record(spec) || Object.keys(spec).some(k=>!["at","block","fields","slots"].includes(k)))
            throw Error("Invalid generated block check");
        const {at,block,fields={},slots=[]}=spec;
        if (!id(block) || !Array.isArray(at) || at.length!==3 || !at.every(Number.isSafeInteger) ||
            Math.abs(at[0])>29999984 || Math.abs(at[2])>29999984 || at[1]<-2032 || at[1]>2030 ||
            seen.has(at.join()) || !record(fields) || !Array.isArray(slots) || !(Object.keys(fields).length+slots.length))
            throw Error("Expected a unique position and block entity contents");
        seen.add(at.join());
        for (const [path,value] of Object.entries(fields)) {
            if (fieldCondition(path,value).length+at.join().length+block.length>220)
                throw Error("Block check exceeds command length");
        }
        const indices=new Set();
        for (const entry of slots) {
            if (!record(entry) || Object.keys(entry).length!==3 || !id(entry.item) ||
                !positive(entry.count,99) || !Number.isInteger(entry.slot) ||
                entry.slot<0 || entry.slot>53 || indices.has(entry.slot)) throw Error("Invalid container slot");
            indices.add(entry.slot);
        }
    }
    return input;
}

export async function checkGeneratedBlocks(driver,specs,results) {
    await driver.chat("/gamemode spectator");
    if (!await driver.ask("entity @s[gamemode=spectator]")) throw Error("Expected spectator mode");
    const missing=[];
    for (const {at,block,fields={},slots=[]} of specs) {
        const row={at,block,fields:{},slots:[]};
        results.push(row);
        const [x,y,z]=at;
        row.loaded=await travelLoaded(driver,x,y+1,z,90);
        const where=at.join(" ");
        const test="block "+where+" "+block;
        row.server=await driver.ask(test);
        if (!row.server) {
            missing.push(block+" at "+where);
            continue;
        }
        await waitForClient(at,block,driver.waitEv,driver.worldMs);
        row.client=true;
        row.data=await blockData(driver,at);
        for (const [path,value] of Object.entries(fields)) {
            row.fields[path]=await driver.ask(test+fieldCondition(path,value));
            if (!row.fields[path]) missing.push(block+" "+path);
        }
        for (const {slot,item,count} of slots) {
            const observed=await driver.count("block "+where+" container."+slot+" "+item);
            row.slots.push({slot,item,count,observed});
            if (observed!==count) missing.push(block+" slot "+slot);
        }
        await driver.shot("generated-"+results.length);
    }
    if (missing.length) throw new FeatureFailure("Unexpected generated block data for "+missing.join(", "));
}
