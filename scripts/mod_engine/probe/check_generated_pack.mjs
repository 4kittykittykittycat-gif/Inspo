// Verify directory pack enumeration in the real game call path. This
// comparison runs no downloaded mod bytecode. Use a private working tree
// for the JVM and an in-memory filesystem for each translated session.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,resolve,delimiter} from "node:path";
import {parseArgs} from "node:util";
import {fileURLToPath} from "node:url";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,jar,libraries,jdk}}=parseArgs({options:{
    site:{type:"string"},jar:{type:"string"},libraries:{type:"string"},jdk:{type:"string"}}});
if (!site || !jar || !libraries || !jdk) throw Error("Pass --site SITE --jar CLIENT --libraries LIBRARY_DIR --jdk JDK25");
const source=fileURLToPath(new URL("./GeneratedPack.java",import.meta.url));
const java=resolve(jdk,"bin","java"),javac=resolve(jdk,"bin","javac");
const cp=[resolve(jar),resolve(libraries,"*")].join(delimiter);
const cwd=mkdtempSync(join(tmpdir(),"webcraft-pack-check-"));
try {
    execFileSync(javac,["-proc:none","--release","25","-cp",cp,"-d",cwd,source],{cwd});
    const expected=execFileSync(java,["-cp",cwd+delimiter+cp,"GeneratedPack"],{cwd,encoding:"utf8"}).trim();
    assert.match(expected,/sample:enchantment\/nested\/one\.json=data-one sample:enchantment\/two\.json=data-two/);
    assert.match(expected,/example:recipe\/item\.json=recipe/);
    assert.match(expected,/asset:sample:enchantment\/two\.json=asset/);
    assert.doesNotMatch(expected,/unrelated|neighbor/);
    const fixtures=[readFileSync(join(cwd,"GeneratedPack.class"))];
    for (const side of ["client","server"]) {
        const r=await loadEngine(site,{side,fixtures});
        const name="net/minecraft/server/packs/PathPackResources";
        assert.ok(r._engine.own(name,"getNamespaces(Lnet/minecraft/server/packs/PackType;)Ljava/util/Set;"));
        const actual=r.invokeStatic("GeneratedPack","inspect","()Ljava/lang/String;",[]);
        assert.equal(actual,expected,side+" directory pack differs from the game JAR");
        console.log(side,"generated resources match the native game");
    }
} finally {
    rmSync(cwd,{recursive:true,force:true});
}
