// A completed test group may report several failed assertions after returning
// to play. An exception mid-action means state is unknown. Stop immediately.
export class FeatureFailure extends Error {}

// All /execute if commands use the same English chat responses. When a
// response is outstanding, a later assertion cannot own the next response.
export class ServerReplyError extends Error {}

export async function executeCondition({chat,log,waitLog},condition,timeout) {
    const mark=log.length;
    try {
        await chat("/execute if " + condition);
        const index=await waitLog(/\[CHAT\] (?:Test (?:passed|failed)|That position is out of this world!|That position is not loaded)/,
            timeout,condition,mark);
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
