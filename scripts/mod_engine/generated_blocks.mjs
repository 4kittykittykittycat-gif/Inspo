import {travelLoaded} from "./visits.mjs";
import {waitForClient} from "./workbench.mjs";
import {blockData} from "./face_storage.mjs";
import {FeatureFailure,queryGroup,ServerReplyError} from "./feature_checks.mjs";
import {reopenWorld} from "./storage.mjs";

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
        if (!record(spec) || Object.keys(spec).some(k=>!["at","block","fields","slots","absent","reopen"].includes(k)))
            throw Error("Invalid generated block check");
        const {at,block,fields={},slots=[],absent=[],reopen=false}=spec;
        if (!id(block) || !Array.isArray(at) || at.length!==3 || !at.every(Number.isSafeInteger) ||
            Math.abs(at[0])>29999984 || Math.abs(at[2])>29999984 || at[1]<-2032 || at[1]>2030 ||
            seen.has(at.join()) || !record(fields) || !Array.isArray(slots) || !(Object.keys(fields).length+slots.length))
            throw Error("Expected a unique position and block entity contents");
        seen.add(at.join());
        if (typeof reopen!=="boolean" || !Array.isArray(absent) || new Set(absent).size!==absent.length ||
            absent.length && (!id(fields.id) || absent.some(k=>typeof k!=="string" ||
                !/^[A-Za-z_][A-Za-z0-9_]{0,63}$/.test(k) ||
                Object.keys(fields).some(path=>path.split(".")[0]===k))))
            throw Error("An absent field needs a positive block entity ID check");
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

// Query only a loaded, server-confirmed container. Get its full NBT and
// each item count in one ordered burst. The full reply still has its own
// 30 second ceiling. All condition replies go through the usual audit.
export async function blockSlotSnapshot(driver,at,slots) {
    if (!Array.isArray(at) || at.length!==3 || !at.every(Number.isSafeInteger) ||
            !Array.isArray(slots) || slots.length<1 || slots.length>8 ||
            !slots.every(s=>Number.isInteger(s?.slot) && s.slot>=0 && s.slot<=53 && id(s.item)) ||
            new Set(slots.map(s=>s.slot)).size!==slots.length)
        throw Error("Invalid block snapshot");
    const {sendCommands,log,waitLog,waitReply}=driver;
    const start=Date.now(),mark=log.length,where=at.join(" ");
    const conditions=slots.map(s=>"items block "+where+" container."+s.slot+" "+s.item);
    const reply=/\[CHAT\] .*has the following block data: /;
    const header="[CHAT] "+at.join(", ")+" has the following block data: ";
    let data;
    const send=async commands=>{
        await sendCommands(["/data get block "+where,...commands]);
        const index=await waitLog(reply,30000,"block entity data at "+where,mark);
        const line=log[index];
        if (!Number.isInteger(index)||index<mark||!line?.includes(header)||
                log.slice(mark,index).some(s=>/\[CHAT\] Test (?:failed|passed)/.test(s)))
            throw Error("Incorrect block reply for "+where);
        data=line.slice(line.indexOf(header)+header.length);
        if (!data.startsWith("{") || !data.endsWith("}")) throw Error("Truncated block data at "+where);
    };
    const replies=await queryGroup({send,log,waitLog:waitReply},conditions,driver.worldMs);
    if (log.slice(mark).filter(s=>reply.test(s)).length!==1)
        throw new ServerReplyError("Ambiguous block data at "+where);
    const counts=replies.map(line=>{
        if (/\[CHAT\] Test failed$/.test(line)) return 0;
        const m=line.match(/\[CHAT\] Test passed\. Count: (\d+)$/);
        if (!m || !Number.isSafeInteger(Number(m[1]))) throw new ServerReplyError("Missing slot count at "+where);
        return Number(m[1]);
    });
    return {data,counts,group:{conditions,replies,ms:Date.now()-start}};
}

export async function checkGeneratedBlocks(driver,specs,results) {
    await driver.chat("/gamemode spectator");
    if (!await driver.ask("entity @s[gamemode=spectator]")) throw Error("Expected spectator mode");
    const missing=[];
    async function inspect({at,block,fields={},slots=[],absent=[]},row,shot) {
        Object.assign(row,{at,block,fields:{},slots:[]});
        const [x,y,z]=at;
        row.loaded=await travelLoaded(driver,x,y+1,z,90);
        const where=at.join(" ");
        const test="block "+where+" "+block;
        row.server=await driver.ask(test);
        if (!row.server) {
            missing.push(block+" at "+where);
            return;
        }
        await waitForClient(at,block,driver.waitEv,driver.worldMs);
        row.client=true;
        const snapshot=slots.length>0 && slots.length<=8 && driver.waitReply ?
            await blockSlotSnapshot(driver,at,slots) : null;
        if (snapshot) row.group=snapshot.group;
        row.data=snapshot ? snapshot.data : await blockData(driver,at);
        for (const [path,value] of Object.entries(fields)) {
            row.fields[path]=await driver.ask(test+fieldCondition(path,value));
            if (!row.fields[path]) missing.push(block+" "+path);
        }
        if (absent.length) {
            // A failed presence query also occurs for a missing block entity.
            // Confirm identity and a readable path in this same command family.
            const data="data block "+where+" ";
            row.readable=await driver.ask(data+"id");
            if (!row.fields.id || !row.readable) throw new FeatureFailure("Missing block entity at "+where);
            row.absent=Object.create(null);
            for (const key of absent) {
                row.absent[key]=!await driver.ask(data+key);
                if (!row.absent[key]) missing.push(block+" still contains "+key);
            }
        }
        for (const [i,{slot,item,count}] of slots.entries()) {
            const observed=snapshot ? snapshot.counts[i] : await driver.count("block "+where+" container."+slot+" "+item);
            row.slots.push({slot,item,count,observed});
            if (observed!==count) missing.push(block+" slot "+slot);
        }
        await driver.shot(shot);
    }
    for (const spec of specs) {
        const row={};
        results.push(row);
        await inspect(spec,row,"generated-"+results.length);
    }
    const reload=specs.findIndex(s=>s.reopen);
    if (reload!==-1 && !missing.length) {
        await reopenWorld(driver,results[reload].save={});
        for (const [i,spec] of specs.entries()) {
            if (spec.reopen) await inspect(spec,results[i].restored={},"generated-"+(i+1)+"-restored");
        }
    }
    if (missing.length) throw new FeatureFailure("Unexpected generated block data for "+missing.join(", "));
}
