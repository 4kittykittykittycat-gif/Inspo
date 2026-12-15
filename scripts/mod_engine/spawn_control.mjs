// A clean habitat report is still required in full. A second independent
// packet on the same site demonstrates that both egg types can spawn and
// persist outside the flat preset. Never borrow stages or profile samples.
import {readFileSync} from "node:fs";
import {isDeepStrictEqual as same} from "node:util";
import {readAttempt} from "./attempts.mjs";
import {actionProblems} from "./action_evidence.mjs";
import {evidencePath,hashFile} from "./evidence.mjs";

export function compareSpawns(flat,regular,lines) {
    const terrain=flat.superflat?.terrain;
    if (!flat.check.superflat || !Array.isArray(terrain) ||
        new Set(terrain.map(p=>p.x+" "+p.z)).size<3 ||
        !terrain.every(p=>Number.isInteger(p.x) && Number.isInteger(p.z) && p.dimension==="minecraft:overworld" &&
            p.height===-61 && p.surface==="minecraft:grass_block") ||
        regular.check.superflat || regular.superflat || flat.check.build===regular.check.build ||
        !flat.check.probe?.sha256 || !same(flat.check.probe,regular.check.probe) ||
        !flat.check.url || flat.check.url!==regular.check.url ||
        !flat.slugs?.length || !same(flat.slugs,regular.slugs) ||
        !Object.keys(flat.archives??{}).length || !same(flat.archives,regular.archives))
        throw Error("Incompatible spawn control");
    const columns=new Map();
    for (const line of lines) {
        const match=line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} WEBCRAFT_CHUNK minecraft:overworld (-?\d+ -?\d+) \S+ (-?\d+) \S+$/);
        if (match) columns.set(match[1],Number(match[2]));
    }
    if (columns.size<3 || new Set(columns.values()).size<2) throw Error("Missing varied control terrain");
    const {control,blocked}=flat.check.habitat,group=regular.interactions.entities;
    if (!control || !blocked || control===blocked || !regular.check.waitTicking ||
        !group.disconnected || !group.reopened || !group.world?.trim())
        throw Error("Missing spawn control reload");
    const ids=new Set();
    for (const type of [control,blocked]) {
        const expected=regular.check.entities.filter(e=>e.type===type);
        const rows=group.animals.filter(e=>e.type===type);
        const row=rows[0],egg=type+"_spawn_egg";
        if (expected.length!==1 || expected[0].egg!==egg || rows.length!==1 ||
            row.egg!==egg || row.hit?.face!=="UP" || !row.hit.layers || row.spawn!==true ||
            row.eggCost?.before!==1 || row.eggCost.after!==0 || !row.first?.uuid ||
            row.restored?.uuid!==row.first.uuid || ids.has(row.first.uuid))
            throw Error("Missing matched control for "+type);
        ids.add(row.first.uuid);
    }
}

export function auditSpawnControl(control,run,context) {
    const {build,sha256}=control;
    if (!context.site || typeof build!=="string" || !/^[a-z0-9][a-z0-9._-]*$/.test(build) ||
        typeof sha256!=="string" || !/^[a-f0-9]{64}$/.test(sha256))
        throw Error("Invalid spawn control identity");
    const out="build/pack-"+build;
    if (hashFile(evidencePath(out+"/batch-result.json"))!==sha256)
        throw Error("Spawn control manifest changed");
    const attempt=readAttempt(out,context);
    if (attempt?.status!=="review" || attempt.build!==build || attempt.flags.length)
        throw Error("Unclean spawn control");
    const read=file=>JSON.parse(readFileSync(evidencePath(file)));
    const report=read(attempt.evidence),packet=read(out+"/review-input.json");
    const shots=Object.keys(packet.files).filter(f=>f.startsWith(out+"/") && f.endsWith(".jpg")).map(f=>f.slice(out.length+1));
    if (!report.ok || !report.finished || !report.enteredWorld || report.error || report.errors ||
        report.worldErrors || report.check.build!==build || actionProblems(report,shots).length)
        throw Error("Incomplete spawn control");
    const log=readFileSync(evidencePath(attempt.evidence.replace(/\.json$/,".log")),"utf8");
    compareSpawns(run,report,log.split("\n"));
}
