// Run with the same JDK 25 used by the build. No class packs required.
import {execFileSync} from "node:child_process";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {fileURLToPath} from "node:url";
import assert from "node:assert/strict";
import {parseArgs} from "node:util";

const {values} = parseArgs({options:{classlib:{type:"string"}}});
const here = fileURLToPath(new URL(".", import.meta.url));
const root = resolve(here, "../../..");
const lib = resolve(values.classlib || resolve(root, "target_teavm_263/src/main/java/org/teavm/classlib"));
const out = resolve(root, "build/check-futures");
mkdirSync(out, {recursive: true});
const matrix = resolve(here, "CompletionMatrix.java");
const variant = resolve(out, "PortMatrix.java");
// Only the import and class names differ between the two compilations.
writeFileSync(variant, readFileSync(matrix, "utf8")
    .replace("import java.util.concurrent.CompletableFuture;",
        "import org.teavm.classlib.java.util.concurrent.TCompletableFuture;")
    .replace(/\bCompletableFuture\b/g, "TCompletableFuture")
    .replace(/\bCompletionMatrix\b/g, "PortMatrix"));
execFileSync("javac", ["--release", "25", "-proc:none", "-d", out,
    resolve(lib, "impl/Trampoline.java"),
    ...["TCompletionStage", "TCompletableFuture"].map(c => resolve(lib, "java/util/concurrent", c + ".java")),
    resolve(here, "FutureChainCheck.java"), matrix, variant], {stdio:"inherit"});
const run = clazz => execFileSync("java", ["-Xss256k", "-Xmx256m", "-cp", out, clazz],
    {encoding:"utf8"}).trim().split(/\r?\n/);
const expected = run("CompletionMatrix");
const actual = run("PortMatrix");
assert.equal(expected.length, 14 * 64);
assert.equal(actual.length, expected.length);
for (let i = 0; i < actual.length; i++) assert.equal(actual[i], expected[i], "case " + expected[i]);
console.log("Matched JDK 25 on", expected.length, "completion stages");
for (const line of run("FutureChainCheck")) console.log(line);
