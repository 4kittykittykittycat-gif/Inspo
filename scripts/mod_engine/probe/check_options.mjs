// Check converter metadata AND execution through the staged engine.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {mkdtempSync,readFileSync,rmSync} from "node:fs";
import {tmpdir} from "node:os";
import {join,delimiter} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,libraries=process.env.GAME_LIBS}}=parseArgs({
    options:{site:{type:"string"},libraries:{type:"string"}}
});
if (!site || !libraries) throw Error("Pass --site STAGED_SITE and --libraries GAME_LIBS");
const dir=mkdtempSync(join(tmpdir(),"options-probe-"));
try {
    const fixture=fileURLToPath(new URL("OptionProbe.java",import.meta.url));
    const path=join(libraries,"*");
    execFileSync("javac",["--release","25","-proc:none","-cp",path,"-d",dir,fixture]);
    const expected=execFileSync("java",["-Duser.language=en","-cp",dir+delimiter+path,"OptionProbe"],
        {encoding:"utf8"}).trim();
    const rt=await loadEngine(site,{side:"server",fixtures:[readFileSync(join(dir,"OptionProbe.class"))]});
    for (const name of ["ValueConverter","util/PathConverter","OptionParser","AbstractOptionSpec","OptionSet"]) {
        const key="joptsimple/"+name;
        assert.ok(rt._engine.classBytes(key)?.length,"No verifier bytes for "+key);
        const cls=rt._resolveClassNoInit(key);
        assert.ok(cls._fromMcPack && !cls.isNative && !cls.isStub,"Expected packed class "+key);
    }
    for (const name of ["Exception","HelpFormatter"])
        assert.ok(rt.getResourceBytes("joptsimple/"+name+"Messages.properties")?.length);
    for (const name of ["port/classes.json","port/readers.json","jdk/names.wcn","joptsimple/../port/readers.json"])
        assert.ok(!rt.hasResource(name),"Exposed internal "+name);
    assert.equal(rt.invokeStatic("OptionProbe","probe","()Ljava/lang/String;",[]),expected);
    console.log("Option parsing and required-argument diagnostic match JDK 25");
} finally {
    rmSync(dir,{recursive:true,force:true});
}
