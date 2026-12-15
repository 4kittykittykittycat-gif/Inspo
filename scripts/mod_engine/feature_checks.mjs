import {isDeepStrictEqual as same} from "node:util";

// A completed test group may report several failed assertions after returning
// to play. An exception mid-action means state is unknown. Stop immediately.
export class FeatureFailure extends Error {}

// All /execute if commands use the same English chat responses. When a
// response is outstanding, a later assertion cannot own the next response.
export class ServerReplyError extends Error {}

// A server parser error has no following test result. Surface it immediately
// so a later success can never stand in for the command that failed.
const conditionReply=/\[CHAT\] (?:Test (?:passed|failed)|That position is out of this world!|That position is not loaded|Unknown item component '|.*<--\[HERE\]$)/;

// Replies can cross multiple CDP deliveries, even after the last request
// completed. Audit all reply positions through browser close. Duplicate
// strings are common, so the evidence is the position, never just the text.
export function trackReplies(log,waitLog) {
    const positions=[];
    async function waitReply(...args) {
        const index=await waitLog(...args);
        if (!Number.isInteger(index) || index<0 || index<=(positions.at(-1)??-1) || !conditionReply.test(log[index]))
            throw new ServerReplyError("Reused or invalid server reply");
        positions.push(index);
        return index;
    }
    function verify() {
        let used=0;
        for (let i=0;i<log.length;i++) {
            if (!conditionReply.test(log[i])) continue;
            if (positions[used++]!==i) throw new ServerReplyError("Unclaimed server condition reply at log line "+(i+1));
        }
        if (used!==positions.length) throw new ServerReplyError("Missing server condition reply");
        return used;
    }
    return {waitReply,verify};
}

// Keep every ordinary /execute if reply. A burst is valid only for
// independent reads with no other commands or game input in flight.
export function queryResults(record,expected) {
    const {checks,counts}=expected;
    return same(record?.checks,checks) && record.replies?.length===counts.length && counts.every((n,i)=>
        typeof record.replies[i]==="string" && record.replies[i].endsWith("[CHAT] Test "+
            (!n ? "failed" : n===true ? "passed" : "passed. Count: "+n)));
}

export function validateQueries(conditions,limit=18) {
    if (!Array.isArray(conditions) || !conditions.length || conditions.length>limit ||
            !conditions.every(c=>typeof c==="string" && c.length<=244 && (
                /^(block|items entity @s) [^\r\n]+$/.test(c) ||
                /^data entity [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12} \{ShowArms:[01]b\}$/.test(c) ||
                /^items entity [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12} weapon\.mainhand (?:\*|[a-z0-9_.-]+:[a-z0-9_./-]+)$/.test(c) ||
                /^data entity [a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12} \{variant:"[a-z0-9_.-]+:[a-z0-9_./-]+"\}$/.test(c) ||
                /^data block -?\d+ -?\d+ -?\d+ Inventory\.Items\[[0-5]\]$/.test(c) ||
                /^items block -?\d+ -?\d+ -?\d+ container\.(?:\*|[0-9]|[1-4]\d|5[0-3]) [a-z0-9_.-]+:[a-z0-9_./-]+$/.test(c) ||
                /^entity @e\[tag=[a-z0-9_]+,nbt=\{last_hurt_by_(?:player|mob):\[I;-?\d+(?:,-?\d+){3}\]\}\]$/.test(c) ||
                /^entity @[es]\[[\w.+,:={}"-]+\]$/.test(c))))
        throw Error("Invalid server query group");
}

// The recipe setup mutates the inventory. Keep it in a single request
// with its verification so a second burst can never replay those writes.
export function serverQueries(driver,timeout) {
    return {
        query:conditions=>querySeries(driver,conditions,timeout),
        prepareRecipe:(setup,conditions)=>queryGroup({
            ...driver,send:checks=>driver.send([...setup,...checks])
        },conditions,timeout)
    };
}

// A single observation can need more than one burst. Validate every query
// before sending the first one and share a single deadline across bursts.
export async function querySeries(driver,conditions,timeout) {
    if (conditions?.length<=9) return queryGroup(driver,conditions,timeout);
    validateQueries(conditions);
    const deadline=Date.now()+timeout;
    const lines=[];
    for (let i=0;i<conditions.length;i+=9) {
        const remaining=deadline-Date.now();
        if (remaining<=0) throw new ServerReplyError("Server query series deadline expired");
        lines.push(...await queryGroup(driver,conditions.slice(i,i+9),remaining));
    }
    return lines;
}

export async function queryGroup({send,log,waitLog},conditions,timeout) {
    validateQueries(conditions,9);
    const until=Date.now()+timeout;
    let mark=log.length;
    const lines=[];
    try {
        await send(conditions.map(c=>"/execute if "+c));
        for (const condition of conditions) {
            const remaining=until-Date.now();
            if (remaining<=0) throw Error("Server query group deadline expired");
            const index=await waitLog(conditionReply,remaining,condition,mark);
            const line=log[index];
            if (index<mark || !/\[CHAT\] Test (?:passed|failed)/.test(line))
                throw Error("Missing server condition reply "+condition+(line?" — "+line:""));
            lines.push(line);
            mark=index+1;
        }
        if (log.slice(mark).some(line=>conditionReply.test(line))) throw Error("Extra server condition reply");
    } catch (cause) {
        throw new ServerReplyError(cause.message,{cause});
    }
    return lines;
}

export async function executeCondition({chat,log,waitLog},condition,timeout) {
    const mark=log.length;
    try {
        await chat("/execute if " + condition);
        const index=await waitLog(conditionReply,timeout,condition,mark);
        if (!/\[CHAT\] Test (?:passed|failed)/.test(log[index])) throw Error(condition+" — "+log[index]);
        return log[index];
    } catch (cause) {
        throw new ServerReplyError(cause.message,{cause});
    }
}

export async function checkFeatures(driver, steps, tests) {
    const failures = [];
    for (const [name, run] of Object.entries(tests)) {
        if (!run) continue;
        try {
            await run();
        } catch (e) {
            if (!(e instanceof FeatureFailure)) throw e;
            failures.push({name,error:e.message});
            steps.failures = failures;
            if (!await driver.ev(driver.inWorld)) break;
        }
    }
    if (failures.length)
        throw new FeatureFailure(failures.map(f=>f.name + " " + f.error).join(", "));
}
