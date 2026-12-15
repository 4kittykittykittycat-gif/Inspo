// A completed test group may report several failed assertions after returning
// to play. An exception mid-action means state is unknown. Stop immediately.
export class FeatureFailure extends Error {}

// All /execute if commands use the same English chat responses. When a
// response is outstanding, a later assertion cannot own the next response.
export class ServerReplyError extends Error {}

const conditionReply=/\[CHAT\] (?:Test (?:passed|failed)|That position is out of this world!|That position is not loaded)/;

// Keep every ordinary /execute if reply. A burst is valid only for
// independent reads with no other commands or game input in flight.
export async function queryGroup({send,log,waitLog},conditions,timeout) {
    if (!Array.isArray(conditions) || !conditions.length || conditions.length>9 ||
            !conditions.every(c=>typeof c==="string" && /^(block|items entity @s) [^\r\n]+$/.test(c) && c.length<=244))
        throw Error("Invalid server query group");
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
                throw Error("Missing server condition reply "+condition);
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
