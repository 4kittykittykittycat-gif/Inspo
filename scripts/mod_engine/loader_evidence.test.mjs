import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {eventEvidence, isDataOnly, loaderEvidence, logEvidence, stoppedSession} from "./loader_evidence.mjs";

test("only classless packs with data and no executable declarations can skip class evidence", () => {
    const check = runInNewContext("("+isDataOnly+")");
    const file = "data/example/structure/ship.nbt";
    const mod = (json, files=[file], errors=[]) => ({json, errors, dir:{entries:new Map(files.map(f=>[f,{}]))}});
    assert.equal(check(undefined),false);
    assert.equal(check(mod({})),true);
    assert.equal(check(mod({entrypoints:{},mixins:[],jars:[],languageAdapters:{}})),true);
    assert.equal(check(mod({},[file],["failed"])),false);
    assert.equal(check(mod({},["assets/t/icon.png","data/t/"])),false);
    for (const filename of ["x/Init.class","META-INF/jars/lib.jar","nested.JAR"]) {
        assert.equal(check(mod({},[file,filename])),false);
    }
    for (const json of [{entrypoints:[]},{entrypoints:{main:["a"]}},{mixins:"a.json"},{mixins:[{}]},
        {jars:[{}]},{accessWidener:"a.aw"},{languageAdapters:{a:"z"}},{initializer:"Init"},{initializers:["Init"]}])
        assert.equal(check(mod(json)),false);
});

test("Fabric listener evidence compares callback identity without dispatching or linking", () => {
    const root = "net/fabricmc/fabric/";
    const listener = () => ({__lambdaSite:{_lambdaMeta:{ownerName:"test/Handler"}},__jsCallable(){throw Error("called");}});
    const a = listener(), b = listener(), c = {__cls:"test/Subscriber"};
    const event = {__cls:root+"impl/base/event/StableArrayBackedEvent",handlers:[a,b],
        invokerObject:{t:{__cls:root+"api/example/FabricEvent$Loop$1",l:[b,a]}}};
    const single = {...event,handlers:[c],invokerObject:{t:c}};
    const other = {...event,invokerObject:null,invoker:c};
    const definedClasses = new Map([
        [root+"api/Events",{initState:2,staticFields:{LOADED:event,SINGLE:single,CUSTOM:other,NONE:null}}],
        [root+"api/Uninitialized",{initState:0,get staticFields(){throw Error("uninitialized");}}],
        ["test/Unrelated",{initState:2,get staticFields(){throw Error("unrelated");}}]
    ]);
    definedClasses.get = () => { throw Error("lazy lookup"); };
    const read = runInNewContext("("+eventEvidence+")");
    const snapshot = read({definedClasses});
    const row = name => snapshot[root+"api/Events."+name];
    assert.equal(Object.keys(snapshot).length,3);
    assert.deepEqual(Array.from(row("LOADED").registered),["test/Handler","test/Handler"]);
    assert.equal(row("LOADED").sameOrder,false);
    assert.equal(row("SINGLE").sameOrder,true);
    assert.equal(row("SINGLE").dispatch[0],"test/Subscriber");
    assert.equal(row("CUSTOM").sameOrder,undefined);
    event.invokerObject.t.l = event.handlers;
    assert.equal(read({definedClasses})[root+"api/Events.LOADED"].sameOrder,true);
});

test("loader evidence distinguishes registered classes, definitions and completed entrypoints", () => {
    const definedClasses = new Map([["Example",{parsed:{},_ownerModId:"one",_sourceJar:"one.jar"}],
        ["Library",{parsed:{},_ownerModId:"one",_sourceJar:"other.jar"}],
        ["Synthetic",{_ownerModId:"one"}],["Other",{parsed:{},_ownerModId:"two"}]]);
    definedClasses.get = () => { throw Error("must not trigger lazy linkage"); };
    const mod = {id:"one",file:"one.jar",classes:20,json:{entrypoints:{
        main:["A","B"],client:["C"],server:["D"],custom:["E"]}},ran:["main:A","client:C"],errors:[]};
    const rt = {_modLoader:{side:"client",mods:[mod]},definedClasses};
    const [client] = loaderEvidence(rt);
    rt._modEntrypoints = new Map([["custom",[
        {modId:"other",spec:"Ignored"},{modId:mod.id,spec:"E",_made:new Map([["ModType",{}]])}
    ]]]);
    assert.deepEqual(loaderEvidence(rt)[0].custom,[{key:"custom",spec:"E",resolved:true}]);
    assert.equal(loaderEvidence(rt)[0].ran.includes("custom:E"),false);
    rt._getModTelemetry = () => ({softStubs:new Set(["optional/Type"]),stubMethodCalls:2,topMissing:[{sig:"Example",count:2}]});
    assert.deepEqual(loaderEvidence(rt)[0].gaps,
        {stubMethodCalls:2,topMissing:[{sig:"Example",count:2}],referencedStubs:["optional/Type"]});
    assert.equal(client.defined,1);
    assert.equal(client.archiveChecked,true);
    assert.equal(client.registered,20);
    assert.deepEqual(client.missing,["main"]);
    assert.deepEqual(client.expected,{main:2,client:1});
    rt._modLoader.side="server";
    mod.ran=["main:A","main:B","server:D"];
    const [server] = runInNewContext(`(${loaderEvidence})(rt)`, {rt});
    assert.equal(server.missing.length,0);
    assert.equal(server.expected.server,1);
    assert.equal(server.expected.client,undefined);
});

test("merged handlers require live bytecode on a targeted class and matching archive bytes", () => {
    const read = runInNewContext("("+loaderEvidence+")");
    const bytes = new Uint8Array(60).subarray(5);
    const entry = {dataStart:10,dataEnd:35};
    const dir = {bytes,entries:new Map([["p/Hook.class",entry]])};
    const mod = {id:"m",file:"m.jar",json:{mixins:["m.json"]},classes:1,errors:[],ran:[],dir};
    const source = {modId:"m",sourceJar:mod.file,comp:bytes.subarray(10,35)};
    const type = "Lorg/spongepowered/asm/mixin/transformer/meta/MixinMerged;";
    const annotation = {type,visible:true,values:{sessionId:"session",mixin:"p.Hook"}};
    const code = {bytes:new Uint8Array([177])};
    const handler = {code,annotations:[annotation]};
    const cls = {parsed:{},methodDefs:{"injected()V":handler}};
    const definedClasses = new Map([["p/Target",cls],["p/Other",cls]]);
    definedClasses.get = () => { throw Error("lazy class lookup"); };
    const runtime = {definedClasses,_classResourceSlices:new Map([["p/Hook",source]]),
        _modLoader:{side:"client",mods:[mod],mixins:{targets:new Set(["p/Target"])}}};
    const [record] = read(runtime);
    assert.equal(record.defined,0);
    assert.deepEqual(JSON.parse(JSON.stringify(record.merged)),
        [{mixin:"p/Hook",target:"p/Target",method:"injected()V"}]);
    for (const diff of [{sourceJar:"foreign.jar"},{modId:"other"},{comp:bytes.subarray(9,34)},
            {comp:bytes.subarray(10,34)},{comp:bytes.slice(10,35)}]) {
        runtime._classResourceSlices.set("p/Hook",{...source,...diff});
        assert.equal(read(runtime)[0].merged,undefined);
    }
    runtime._classResourceSlices.set("p/Hook",source);
    for (const h of [{code},{...handler,code:null},{...handler,code:{bytes:[]}},...[
            {type:"other"},{visible:false},{values:{mixin:"p.Hook"}}
        ].map(diff=>({code,annotations:[{...annotation,...diff}]}))]) {
        cls.methodDefs["injected()V"] = h;
        assert.equal(read(runtime)[0].merged,undefined);
    }
});

test("a retry can only account for an earlier failed Mixin in its own realm and target", () => {
    const failure="[mod-loader] Mixin: Mixin apply for mod example failed ex.json:Foo -> example.Target: missing method";
    const retry="[mods] Mixins into example/Target fit Mojang's bodies, not the port's, for foo()V";
    const results = logEvidence([retry,failure,"{W} "+failure,"{W} "+retry,retry.replace("Target","Other")]);
    assert.deepEqual(results.unresolvedMixins,[failure]);
    assert.equal(results.mixinFailures.length,2);
    assert.equal(logEvidence([failure,retry]).unresolvedMixins.length,0);
});

test("local analysis exceptions survive a body retry and a zero dropped count",()=>{
    const errors=["[error] {W} [JVM] org.objectweb.asm.tree.analysis.AnalyzerException: Error at instruction 104",
        "[error] [JVM] Caused by: org/objectweb/asm/tree/analysis/AnalyzerException: invalid type"];
    const observed=logEvidence([...errors,"[mods] Mixins into x.Target fit Mojang's bodies, not the port's",
        "[mods] server started with 66 mod(s), mixins left out 0","[debug] registering AnalyzerException"]);
    assert.deepEqual(observed.dropped,[]);
    assert.deepEqual(observed.mixinFailures,errors);
    assert.deepEqual(observed.unresolvedMixins,errors);
});

test("a translated loop abort stops screen waits even if the port keeps presenting frames",()=>{
    const lines = [
        "7.0 [warning] [EaglerJvmTranslator] loop in test.A.read()V ran 60314 ms (5122 back-edges); aborted, later runs are capped",
        "7.2 [warning] {W} [mods] An error in JavaScript reached the game Error: JVM loop time budget exceeded in test.A.read()V",
        "7.4 [error] Caused by: java.lang.RuntimeException: JVM loop time budget exceeded in test.A.read()V"
    ];
    const harmless = "7.6 [info] [EaglerJvmTranslator] loop in test.A.read()V ran 10 ms (5122 back-edges)";
    assert.ok(lines.every(stoppedSession));
    assert.equal(stoppedSession(harmless),false);
    assert.deepEqual(logEvidence([...lines,harmless]).loopFailures,lines);
});

test("command and state waits stop on disconnects and retain ordinary save and reopen cycles",()=>{
    for (const line of [
        "[WARN] minecraft - Client disconnected with reason: Internal Exception",
        "frame 1362 screen=DisconnectedScreen overlay=- level=false",
        "[gone] Inspector.targetCrashed",
        "[error] world open failed"
    ]) assert.equal(stoppedSession(line),true);
    for (const line of [
        "worker saved and stopped; worker kept alive for the world list",
        "[gone] Target.detachedFromTarget",
        "frame 245 screen=SelectWorldScreen overlay=- level=false"
    ]) assert.equal(stoppedSession(line),false);
});

test("server warnings about missing mobs and startup callbacks survive a successful world open", () => {
    const failures = logEvidence([
        "158.2 [log] {W} [WARN] minecraft - Failed to create mob",
        "158.3 [log] [WARN] minecraft - Skipping entity with id example:lost",
        "[INFO] minecraft - [CHAT] Failed to create mob",
        "[warning] {W} [mods] A mod's hook into the start of the server did not run here: handler$abc",
        "[warning] {W} [mods] Hooks of mods into the start of the server are not in place",
        "[mods] server start hooks of mods: 1"
    ]);
    assert.equal(failures.entityFailures.length,2);
    assert.equal(failures.hookFailures.length,2);
});

test("player and chunk save failures cannot hide behind a successful reconnect", () => {
    const failures=[
        "232.7 [log] {W} [WARN] minecraft - Failed to save player data for Player1035",
        "[WARN] minecraft - Failed to load player data for Player1035",
        "[ERROR] 26.3-server - failed to save chunk [0, -1]"
    ];
    assert.deepEqual(logEvidence([...failures,
        "[INFO] minecraft - [CHAT] Failed to save player data",
        "[WARN] minecraft - Failed to load worldgen sound",
        "[INFO] minecraft - Saved the game"
    ]).serializationFailures,failures);
});

test("recovered worlds retain prewarm failures, data pack loss and crashes", () => {
    const events = logEvidence([
        "[mods] server 2000 ms: started with 42 mod(s), 0 config file(s), mixins left out 0",
        "[26.3-server] vanilla prewarm failed (missing tag); will load on demand",
        "[26.3-server] skipping incompatible auto-attached mod data pack(s) after registry error: [example]",
        "[26.3-server] isolating incompatible mod data pack(s) after registry error: [other]",
        "[gone] Target.detachedFromTarget",
        "[gone] Inspector.targetCrashed",
        "[INFO] minecraft - [STDOUT]: [26.3-web] mesh worker disabled by configuration",
        "[INFO] minecraft - [STDOUT]: [26.3-web] mesh worker disabled, snapshot failed: invalid index",
        "[WARN] minecraft - Missing texture references in model example:block/cable:",
        "[WARN] minecraft - [minecraft] Serialization errors:",
        "[log] {W}   Failed to decode value 'old' from field 'Items' at index 0",
        "[log] [INFO] minecraft - Serialization errors: 0",
        "[ERROR] minecraft - Shader compile error",
        "[INFO] minecraft - Lazy shader warmup complete: 3 compiled",
        "[mods] Mixins into Example fit Mojang's bodies, not the port's, for foo",
        "[mods] server 2000 ms: started with 42 mod(s), 0 config file(s), mixins left out 1"
    ]);
    assert.equal(events.packFailures.length,3);
    assert.equal(events.serializationFailures.length,2);
    for (const k of ["workerCrashes","meshFailures","dropped","missingResources","shaderFailures","shaderWarmup","retries"])
        assert.equal(events[k].length,1,k);
});
