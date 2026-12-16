// Diagnostic for a real pack's conditional launcher callback. Use an
// isolated runtime. No world or gameplay result is produced.
import {strict as assert} from "node:assert";
import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";
import {join} from "node:path";
import {createHash} from "node:crypto";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,target,storage}}=parseArgs({options:{site:{type:"string"},target:{type:"string"},storage:{type:"boolean"}}});
if (!site || !target) throw Error("Pass --site STAGED_SITE --target LOCKED_SLUG");
const lock=JSON.parse(readFileSync(new URL("../corpus-26.3.lock.json",import.meta.url)));
const goal=Object.values(lock.targets).find(t=>t.slug===target);
if (!goal) throw Error("Unknown target "+target);
const archives=goal.versions.map(version=>{
    const entry=lock.files[version];
    const bytes=readFileSync(join("build/mod-corpus/jars",entry.sha1+".jar"));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),entry.sha256);
    return {filename:entry.filename,bytes};
});
const rt=await loadEngine(site,{side:"server",archives,assets:true});
const engine=rt._engine,imports={};
engine.install(imports);
try {
    const shared="net/minecraft/SharedConstants";
    rt.putStatic(shared,"CHECK_DATA_FIXER_SCHEMA","Z",0);
    rt.invokeStatic(shared,"tryDetectVersion","()V",[]);
    rt.invokeStatic("net/minecraft/server/Bootstrap","bootStrap","()V",[]);
    // Same startup boundary, worker kind and receiver as WebServerMain.
    imports.webeng.start(1,null);
    const failed=rt._modLoader.mods.filter(m=>m.errors.length);
    assert.deepEqual(Array.from(failed,m=>m.id),[]);
    const hooks=engine.mixins,worker="net/minecraft/client/web/WebWorkerServer";
    assert.equal(hooks.left.length,0);
    if (storage) {
        const key="beforeWorldStorage()V",hit=worker+"."+key;
        const id=engine.keysOf(engine.classNo.get(worker)).get(key);
        assert.equal(engine.methodOf(id).bits & 2,2);
        assert.equal(hooks.bytecodeOnly[hit],0);
        for(let i=0;i<2;i++){
            imports.webeng.r__V(id,null);
            assert.equal(hooks.bytecodeOnly[hit],1);
        }
        assert.deepEqual(Array.from(rt._modLoader.mods.filter(m=>m.errors.length),m=>m.id),[]);
        console.log("The pre-storage launcher hook ran once for two worker opens");
    } else {
        assert.equal(hooks.packFailures,0);
        const id=engine.keysOf(engine.classNo.get(worker)).get("packLoadFailure(Ljava/lang/Exception;)Ljava/lang/Exception;");
        assert.equal(engine.methodOf(id).bits & 2,2);
        // Pass a Java exception through the linked import. It must come back
        // as the very same object, including when a nested cause is present.
        const failure=rt.makeException("java/lang/IllegalArgumentException","bad test input");
        const wrapped=rt.makeException("java/util/concurrent/ExecutionException","pack load");
        rt.invokeVirtual(wrapped,"initCause","(Ljava/lang/Throwable;)Ljava/lang/Throwable;",[failure]);
        const cause=()=>rt.invokeVirtual(wrapped,"getCause","()Ljava/lang/Throwable;",[]);
        assert.equal(cause(),failure);
        for (const e of [failure,wrapped]) {
            const returned=imports.webeng.r_L_L(id,null,e);
            assert.ok(returned);
            assert.equal(engine.wrapRef(returned),e);
        }
        assert.equal(cause(),failure);
        assert.equal(hooks.packFailures,2);
        for (const [key,count] of Object.entries(hooks.bytecodeOnly)) {
            if (key.startsWith(worker+".worldAccess(")) assert.equal(count,0);
        }
        console.log("Pack failure dispatch preserved both exceptions and the nested cause");
    }
} catch (error) {
    const tag=engine.exports["teavm.javaException"];
    const e=error instanceof WebAssembly.Exception && error.is(tag) ? engine.wrapRef(error.getArg(tag,0)) : error;
    if (e?.__cls) throw Error(e.__cls+" "+(e.detailMessage || ""));
    throw e;
}
