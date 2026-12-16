// Replay diagnostics from immutable live evidence without rerunning Chromium.
// Print one JSON object per recording so large batches can be streamed.
import {readFileSync} from "node:fs";
import {dirname} from "node:path";
import {fileURLToPath} from "node:url";
import {auditFiles,evidencePath} from "./evidence.mjs";
import {profileCost} from "./profile_cost.mjs";

export function* costReport(paths) {
    const sites = new Map();
    for (const path of paths) {
        const packet = JSON.parse(readFileSync(evidencePath(path)));
        if (!packet.site || !packet.build || !path.endsWith("/review-input.json"))
            throw Error("Expected a review packet");
        const artifacts = auditFiles(packet,sites);
        for (const [file,data] of artifacts) {
            if (!file.endsWith(".cpuprofile")) continue;
            const key = file.slice(0,-".cpuprofile".length);
            const names = artifacts.get(key+"-methods.json");
            if (!names || dirname(file)!==dirname(path)) throw Error("Unpaired recording "+file);
            const profile = JSON.parse(data);
            yield {build:packet.build,site:packet.site.sha256,file,samples:profile.samples.length,
                ...profileCost(profile,names)};
        }
    }
}

if (process.argv[1]===fileURLToPath(import.meta.url)) {
    if (process.argv.length<3) throw Error("Supply one or more paths to review-input.json");
    for (const row of costReport(process.argv.slice(2))) console.log(JSON.stringify(row));
}
