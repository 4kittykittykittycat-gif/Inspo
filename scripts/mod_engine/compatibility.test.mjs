import {test} from "node:test";
import assert from "node:assert/strict";
import {mkdtempSync, readFileSync, writeFileSync, rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {execFileSync} from "node:child_process";

test("accounting requires reviewed evidence even after a live pass", t => {
    const dir = mkdtempSync(join(tmpdir(), "compatibility-"));
    t.after(() => rmSync(dir, {recursive:true, force:true}));
    const save = (name, data) => {
        const path = join(dir,name);
        writeFileSync(path, JSON.stringify(data));
        return path;
    };
    const output = join(dir,"report.json");
    const run = (...args) => {
        execFileSync(process.execPath, [fileURLToPath(new URL("compatibility.mjs",import.meta.url)),
            "--out",output, "--build","test",...args], {stdio:"pipe"});
        return JSON.parse(readFileSync(output));
    };
    const {results,corpus,summary} = run();
    assert.equal(results.length,500);
    assert.equal(summary.required,495);
    assert.equal(summary.untested,500);
    const {slug,rank} = results[0];
    const plans = save("plans.json",{results:[{slug,rank,plan:true}]});
    const args = ["--plans",plans,"--live",dir];
    const live = {name:slug,slugs:[slug],check:{build:"test"},enteredWorld:true,ok:true,finished:true};
    save(slug+".json", live);
    assert.equal(run(...args).results[0].status,"partial");
    const stages = {classLoading:"passed",clientInit:"passed",serverInit:"passed",gameplay:"passed"};
    const review = {build:"test",corpus,targets:{[slug]:{stages,evidence:"fixture",observation:"fixture only"}}};
    const reviewed = () => run(...args,"--reviews",save("reviews.json",review));
    assert.equal(reviewed().summary.verified,1);
    stages.gameplay = "blocked";
    assert.equal(reviewed().summary.blocked,1);
    stages.gameplay = "passed";
    save(slug+".json",{...live,ok:false});
    assert.equal(reviewed().summary.verified,0);
    save(slug+".json",{...live,check:{build:"old"}});
    assert.throws(reviewed,/Mismatched run/);
});
