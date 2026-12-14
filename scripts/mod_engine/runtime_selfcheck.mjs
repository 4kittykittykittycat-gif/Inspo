// Exercise the real shared runtime with both scripts installed, without a game or a mod jar.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import os from "node:os";
import path from "node:path";
import {execFileSync} from "node:child_process";

const ctx = vm.createContext({console, TextEncoder, TextDecoder, URL, URLSearchParams,
    performance, setTimeout, clearTimeout, atob, btoa, crypto: globalThis.crypto});
ctx.window = ctx.self = ctx;
for (const name of ["translator", "bridge"]) {
    const src = new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-" + name + ".js", import.meta.url);
    vm.runInContext(fs.readFileSync(src, "utf8"), ctx, {filename: src.pathname});
}
const rt = ctx.EaglerJvmTranslator.getSharedRuntime();
const call = (c, m, d, ...a) => rt.invokeStatic(c, m, d, a);
const virt = (o, m, d, ...a) => rt.invokeVirtual(o, m, d, a);
const ju = "java/util/", juc = ju + "concurrent/", runner = "java/lang/Runnable";
const exception = name => e => e.__cls === name;

// The server and the client publish their own resource indexes. A resource
// missing at startup must become readable once the corresponding pack arrives.
const data = new Map();
ctx.__webcraftVanillaFiles = {
    read(path) { return data.get(path); },
    list(prefix) { return [...data.keys()].filter(path => path.startsWith(prefix)).join("\n"); }
};
const game = rt.__bridgeCtx._gameFiles;
const lang = "assets/minecraft/lang/en_us.json";
assert.equal(rt.getResourceBytes(lang), null);
data.set(lang, new TextEncoder().encode('{"msg":"test"}'));
data.set("assets/minecraft/lang/sub/test.json", new Uint8Array(0));
assert.equal(new TextDecoder().decode(rt.getResourceBytes(lang)), '{"msg":"test"}');
assert.ok(game.isDir("assets/minecraft/lang"));
assert.deepEqual([...game.list("assets/minecraft/lang", false)].sort(), ["en_us.json", "sub"]);
assert.deepEqual([...game.list("assets/minecraft/lang", true)].sort(), ["en_us.json", "sub", "sub/test.json"]);
assert.equal(rt.getResourceBytes("port/classes.json"), null);
console.log("Game resource and directory checks passed");

// Optionally verify the generated pack with no client or server asset service.
if (process.argv.includes("--pack")) {
    const path = process.argv[process.argv.indexOf("--pack") + 1];
    const pack = fs.readFileSync(path);
    ctx.__webcraftVanillaFiles = null;
    ctx.packBuffer = pack.buffer.slice(pack.byteOffset, pack.byteOffset + pack.length);
    vm.runInContext("this.__minecraftMcClassPack = new Uint8Array(packBuffer)",ctx);
    const read = p => JSON.parse(new TextDecoder().decode(rt._gameResource(p)));
    assert.ok(read("version.json").id);
    assert.ok(Object.keys(read(lang)).length > 1);
    assert.ok(read("data/minecraft/worldgen/structure_set/ancient_cities.json").structures.length);
    assert.equal(rt._gameResource("port/classes.json"), null);
    assert.equal(rt._gameResource("port/readers.json"), null);
    console.log("Early class path metadata, data and language checks passed");
}

// An unusable second provider must not prevent access to the first one.
let instances = 0;
rt.registerNativeClass("test/First", {interfaces:[runner], methods:{"<init>()V"(){instances++;}, "run()V"(){}}});
rt._registerServiceProvider(runner, "test.First");
rt._registerServiceProvider(runner, "test.Missing");
rt.registerNativeClass("test/Unrelated", {methods:{"<init>()V"(){throw Error("must not be constructed");}}});
rt._registerServiceProvider(runner, "test.Unrelated");
const loader = call(ju+"ServiceLoader", "load", "(Ljava/lang/Class;)Ljava/util/ServiceLoader;", rt.getClassObject(runner));
const iterator = () => virt(loader, "iterator", "()Ljava/util/Iterator;");
const next = it => virt(it, "next", "()Ljava/lang/Object;");
const a = iterator();
assert.ok(virt(a, "hasNext", "()Z"));
assert.equal(instances, 0);
const first = virt(virt(loader, "findFirst", "()Ljava/util/Optional;"), "get", "()Ljava/lang/Object;");
assert.equal(next(a), first);
assert.equal(next(iterator()), first);
assert.equal(instances, 1);
assert.throws(() => next(a), exception(ju+"ServiceConfigurationError"));
assert.throws(() => next(a), e => exception(ju+"ServiceConfigurationError")(e) && exception("java/lang/ClassCastException")(e.cause));
assert.throws(() => next(a), exception(ju+"NoSuchElementException"));
virt(loader, "reload", "()V");
assert.throws(() => next(a), exception(ju+"ConcurrentModificationException"));
assert.notEqual(next(iterator()), first);
assert.equal(instances, 2);

const executor = call(juc+"Executors", "newSingleThreadScheduledExecutor", "()Ljava/util/concurrent/ScheduledExecutorService;");
const ms = rt.getStatic(juc+"TimeUnit", "MILLISECONDS");
let runs = 0;
const task = {__cls:runner, __jsCallable(){runs++;}, __samMethodMap:{"run()V"(){runs++;}}};
const schedule = delay => virt(executor, "schedule", "(Ljava/lang/Runnable;JLjava/util/concurrent/TimeUnit;)Ljava/util/concurrent/ScheduledFuture;", task, delay, ms);
const done = f => !!virt(f, "isDone", "()Z");
const cancel = f => !!virt(f, "cancel", "(Z)Z", 0);
const now = schedule(0n), later = schedule(60000n);
for (const future of [now, later]) {
    for (const iface of ["RunnableScheduledFuture", "ScheduledFuture", "Delayed", "Future", "RunnableFuture"]) {
        assert.ok(rt.isInstanceOf(future, juc+iface), iface+" on "+future.__cls);
    }
}
assert.equal(runs, 1);
assert.ok(done(now) && !done(later));
assert.ok(virt(later, "getDelay", "(Ljava/util/concurrent/TimeUnit;)J", ms) > 0n);
assert.ok(virt(later, "compareTo", "(Ljava/util/concurrent/Delayed;)I", now) > 0);
assert.ok(cancel(later) && !cancel(later) && !cancel(now));
assert.ok(done(later) && virt(later, "isCancelled", "()Z"));
assert.throws(() => virt(later, "get", "()Ljava/lang/Object;"), exception(juc+"CancellationException"));
const pending = schedule(60000n);
rt._runDueTasks(true);
assert.equal(runs, 2);
assert.ok(done(pending));
const repeat = period => virt(executor, "scheduleAtFixedRate", "(Ljava/lang/Runnable;JJLjava/util/concurrent/TimeUnit;)Ljava/util/concurrent/ScheduledFuture;", task, 0n, period, ms);
assert.throws(() => repeat(0n), exception("java/lang/IllegalArgumentException"));
const periodic = repeat(60000n);
assert.ok(virt(periodic, "isPeriodic", "()Z"));
rt._runDueTasks(false);
assert.equal(runs, 3);
assert.ok(!done(periodic) && cancel(periodic));
console.log("ServiceLoader and ScheduledExecutorService checks passed");

// Two different manifests on the class path. Resolve the one the entry came
// from, with a name that also exercises URL escaping and ZIP decompression.
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "jar-resource-"));
try {
    const name = "test data.txt", jar = "child lib.jar";
    fs.writeFileSync(path.join(dir, name), "contents");
    fs.writeFileSync(path.join(dir, "mf"), "Manifest-Version: 1.0\nImplementation-Version: 2.4\n\n");
    execFileSync("jar", ["cfm", jar, "mf", name], {cwd:dir});
    const bytes = vm.runInContext("new Uint8Array(" + JSON.stringify([...fs.readFileSync(path.join(dir, jar))]) + ")", ctx);
    const mod = {file:jar, dir:{bytes, entries:new Map([[name, {}]])}};
    const second = {file:"second.jar", dir:{bytes, entries:new Map([[name, {}]])}};
    rt._modLoader = {byId:new Map([["child", mod],["second",second]]), mods:[mod,second]};
    rt._registerResource("META-INF/MANIFEST.MF", new TextEncoder().encode("Implementation-Version: 1.1\n\n"), "");
    rt._registerResource(name, {modId:"child"}, "child");
    const url = virt(rt.getClassObject(runner), "getResource", "(Ljava/lang/String;)Ljava/net/URL;", "/"+name);
    const loader = call("java/lang/ClassLoader", "getSystemClassLoader", "()Ljava/lang/ClassLoader;");
    const urls = virt(loader,"getResources","(Ljava/lang/String;)Ljava/util/Enumeration;",name);
    const readURL = () => virt(virt(urls,"nextElement","()Ljava/lang/Object;"), "toString", "()Ljava/lang/String;");
    assert.equal(readURL(), virt(url,"toString","()Ljava/lang/String;"));
    assert.equal(readURL(),"jar:file:///mods/second.jar!/test%20data.txt");
    assert.throws(readURL, exception(ju+"NoSuchElementException"));
    const c = virt(url, "openConnection", "()Ljava/net/URLConnection;");
    assert.ok(rt.isInstanceOf(c, "java/net/JarURLConnection"));
    assert.equal(virt(c, "getEntryName", "()Ljava/lang/String;"), name);
    const jarURL = virt(c, "getJarFileURL", "()Ljava/net/URL;");
    assert.equal(virt(jarURL, "toString", "()Ljava/lang/String;"), "file:///mods/child%20lib.jar");
    const attrs = virt(c, "getMainAttributes", "()Ljava/util/jar/Attributes;");
    assert.equal(virt(attrs, "getValue", "(Ljava/lang/String;)Ljava/lang/String;", "Implementation-Version"), "2.4");
    const stream = virt(c, "getInputStream", "()Ljava/io/InputStream;");
    assert.equal(Buffer.from(virt(stream, "readAllBytes", "()[B")).toString(), "contents");
    assert.equal(virt(virt(c, "getJarEntry", "()Ljava/util/jar/JarEntry;"), "getName", "()Ljava/lang/String;"), name);
    const copy = rt.newInstance("java/net/URL");
    rt.invokeSpecial(copy,"java/net/URL","<init>","(Ljava/lang/String;)V",[virt(url, "toString", "()Ljava/lang/String;")]);
    const reopened = virt(copy, "openConnection", "()Ljava/net/URLConnection;");
    assert.ok(virt(reopened, "getManifest", "()Ljava/util/jar/Manifest;"));
    console.log("JarURLConnection owner, manifest and stream checks passed");

    // A provider in a nested jar can satisfy a root's required dependency
    // through an alias. Missing dependencies must still be reported.
    const fixture = (id, fields, embedded = []) => {
        fs.writeFileSync(path.join(dir,"fabric.mod.json"), JSON.stringify({
            schemaVersion:1, id, version:"1.0.0", ...fields
        }));
        const filename = id+".jar";
        execFileSync("jar",["cf",filename,"fabric.mod.json",...embedded],{cwd:dir});
        const raw = fs.readFileSync(path.join(dir,filename));
        ctx.fixtureBytes = raw.buffer.slice(raw.byteOffset,raw.byteOffset+raw.length);
        return {filename, bytes:vm.runInContext("new Uint8Array(fixtureBytes)",ctx)};
    };
    const provider = fixture("provider",{provides:["api_alias"]});
    const parent = fixture("parent",{jars:[{file:provider.filename}]},[provider.filename]);
    const consumer = fixture("consumer",{depends:{api_alias:"*"},environment:"client"});
    const plan = (jars,side="client") => ctx.EaglerJvmTranslator.planEngineMods(jars,{side});
    assert.equal(plan([consumer])[0].status,"inactive");
    assert.deepEqual([...plan([consumer])[0].needs],["api_alias"]);
    assert.equal(plan([consumer,parent])[0].status,"active");
    assert.equal(plan([parent,consumer],"server")[1].status,"elsewhere");
    console.log("Nested dependency, alias and environment checks passed");
} finally {
    for (const name of ["test data.txt","child lib.jar","mf","fabric.mod.json","provider.jar","parent.jar","consumer.jar"])
        fs.rmSync(path.join(dir,name), {force:true});
    fs.rmdirSync(dir);
}
