// A completed test group may report several failed assertions after returning
// to play. An exception mid-action means state is unknown. Stop immediately.
export class FeatureFailure extends Error {}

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
