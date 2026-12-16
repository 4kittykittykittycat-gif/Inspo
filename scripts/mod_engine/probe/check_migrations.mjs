import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";
import {checkMigrations,readMigrations} from "./migrations.mjs";

function checkCollectors(rt) {
    const stream="java/util/stream/Stream",object="Ljava/lang/Object;";
    const pair="com/mojang/datafixers/util/Pair",set="it/unimi/dsi/fastutil/objects/ObjectOpenHashSet";
    const c="Ljava/util/stream/Collector;";
    function collect(owner,name,elem) {
        const collector=rt.invokeStatic(owner,name,"()"+c,[]);
        const source=rt.invokeStatic(stream,"of","("+object+")L"+stream+";",[elem]);
        return rt.invokeInterface(source,stream,"collect","("+c+")"+object,[collector]);
    }
    const entry=rt.invokeStatic(pair,"of","("+object+object+")L"+pair+";",["key","value"]);
    const map=collect(pair,"toMap",entry);
    assert.equal(rt.asJsString(rt.invokeInterface(map,"java/util/Map","get","("+object+")"+object,["key"])),"value");
    const values=collect(set,"toSet","entry");
    assert.equal(rt._getClassName(values),set);
    assert.ok(rt.invokeInterface(values,"java/util/Set","contains","("+object+")Z",["entry"]));
}

const {values:{site,translator}}=parseArgs({options:{site:{type:"string"},translator:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const rt=await loadEngine(site,{translator,assets:true});
try {
    const df="net/minecraft/util/datafix/DataFixers",sc="net/minecraft/SharedConstants";
    const target="addFixers(Lcom/mojang/datafixers/DataFixerBuilder;Lnet/minecraft/util/filefix/FileFixerUpper$Builder;)V";
    const engine=rt._engine;
    rt._resolveClassNoInit(df);
    // Exercise the same restoration path that runs after a Mixin changes the
    // removed helper. No mod is being tested in this standalone probe.
    engine.redirect(df,[target]);
    engine.restoreCallers();
    const calls=()=>engine.mixins.bytecodeOnly[df+"."+target];
    assert.equal(calls(),0);
    rt.putStatic(sc,"CHECK_DATA_FIXER_SCHEMA","Z",0);
    rt.invokeStatic(sc,"tryDetectVersion","()V",[]);
    rt.invokeStatic("net/minecraft/server/Bootstrap","bootStrap","()V",[]);
    const cases=readMigrations([
        {kind:"item",input:"minecraft:chain",expected:"minecraft:chain",from:4539,to:4540},
        {kind:"item",input:"minecraft:chain",expected:"minecraft:iron_chain",from:4540,to:4541},
        {kind:"structure",input:"minecraft:chain",expected:"minecraft:iron_chain",from:4540,to:4541},
        {kind:"structure",input:"minecraft:stone",expected:"minecraft:stone",from:5005,to:5006},
        {kind:"entity",entity:"minecraft:falling_block",field:"BlockState",
            input:"minecraft:lava",expected:"minecraft:lava",from:5005,to:5006},
        {kind:"item",input:"minecraft:scute",expected:"minecraft:turtle_scute",from:3799,to:3800}
    ]);
    const results=checkMigrations(cases,rt);
    const fixer=rt.invokeStatic(df,"getDataFixer","()Lcom/mojang/datafixers/DataFixer;",[]);
    const file=rt.invokeStatic(df,"getFileFixer","()Lnet/minecraft/util/filefix/FileFixerUpper;",[]);
    assert.ok(file?.__e);
    const schema=rt.invokeInterface(fixer,"com/mojang/datafixers/DataFixer","getSchema",
        "(I)Lcom/mojang/datafixers/schemas/Schema;",[14600]);
    assert.equal(rt.invokeVirtual(schema,"getVersionKey","()I",[]),14600);
    assert.equal(calls(),1);
    checkCollectors(rt);
    console.log("Initializer, collectors and data fixes passed",results);
} catch (error) {
    if (error?.__cls) throw Error(error.__cls+" "+(error.detailMessage || ""));
    throw error;
}
