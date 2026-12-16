#!/usr/bin/env node
// Differential JDK parity check for the in-browser mod translator.
//
// Compiles scripts/jdk_parity/src with a real javac, runs parity.Suite on the real JVM to get the
// expected output, then loads the same classes as a Fabric mod through
// minecraft-web-jvm-translator.js + minecraft-web-jvm-bridge.js in a Node sandbox and diffs the
// two outputs line by line. Any difference is a translator parity bug.
//
//   node scripts/jdk_parity_selfcheck.mjs [--jdk /path/to/jdk-25] [--release 21] [--only NumberSuite,TimeSuite] [--keep] [--fiber | --both]
// --both builds the test classes and runs the JVM once. The two mod executions
// have separate runtimes, class packs, entry points, storage and timers.
//
// The sandbox gets the class pack (build/mc-classes.zip, or --mc-pack <zip or wcp.gz>; --no-mc-pack for none),
// as the page does, so library classes the pack carries (Gson) run from their real bytecode.
// Use --strict with a current engine pack to fail on documented legacy deviations too.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import vm from "node:vm";
import zlib from "node:zlib";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { indexResults } from "./jdk_parity/results.mjs";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
const WASM_GC = process.env.MOD_HARNESS_JS_DIR ? path.resolve(process.env.MOD_HARNESS_JS_DIR) : path.join(REPO, "target_teavm_263", "wasm-gc");

function arg(name, def) {
	const i = process.argv.indexOf(name);
	return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const EXE = process.platform === "win32" ? ".exe" : "";
const JDK = arg("--jdk", process.env.JAVA_HOME || path.join(os.homedir(), "Tools", "jdk-25"));
const RELEASE = arg("--release", "21");
const javac = path.join(JDK, "bin", "javac" + EXE);
const java = path.join(JDK, "bin", "java" + EXE);

// Guava 33.6 (the version the game ships) turns on the Guava half of the suite.
function findGuava() {
	const explicit = arg("--guava", process.env.GUAVA_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "com.google.guava", "guava", "33.6.0-jre");
	if (!fs.existsSync(base)) return null;
	for (const h of fs.readdirSync(base)) {
		const j = path.join(base, h, "guava-33.6.0-jre.jar");
		if (fs.existsSync(j)) return j;
	}
	return null;
}

// Guava's futures (and so its caches) need failureaccess, which ships beside Guava in the game.
function findFailureAccess() {
	const explicit = arg("--failureaccess", process.env.FAILUREACCESS_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "com.google.guava", "failureaccess");
	if (!fs.existsSync(base)) return null;
	const vers = fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
	for (const v of vers) for (const h of fs.readdirSync(path.join(base, v))) {
		const j = path.join(base, v, h, `failureaccess-${v}.jar`);
		if (fs.existsSync(j)) return j;
	}
	return null;
}

// log4j-api 2.26.0 (the version the game ships) turns on the log4j half: messages and factories.
function findLog4jApi() {
	const explicit = arg("--log4j-api", process.env.LOG4J_API_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "org.apache.logging.log4j", "log4j-api", "2.26.0");
	if (!fs.existsSync(base)) return null;
	for (const h of fs.readdirSync(base)) {
		const j = path.join(base, h, "log4j-api-2.26.0.jar");
		if (fs.existsSync(j)) return j;
	}
	return null;
}

// fabric-loader (any cached version) turns on the Fabric Loader half: versions, predicates, kinds.
function findFabricLoader() {
	const explicit = arg("--fabric-loader", process.env.FABRIC_LOADER_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "net.fabricmc", "fabric-loader");
	if (!fs.existsSync(base)) return null;
	const vers = fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
	for (const v of vers) {
		for (const h of fs.readdirSync(path.join(base, v))) {
			const j = path.join(base, v, h, `fabric-loader-${v}.jar`);
			if (fs.existsSync(j)) return j;
		}
	}
	return null;
}

// fastutil 8.5.18 (the version the game ships) turns on the fastutil half: the collections mods use
// and the interfaces and abstract classes they implement.
function findFastutil() {
	const explicit = arg("--fastutil", process.env.FASTUTIL_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const j = path.join(os.homedir(), "AppData", "Roaming", ".minecraft", "libraries", "it", "unimi", "dsi", "fastutil", "8.5.18", "fastutil-8.5.18.jar");
	if (fs.existsSync(j)) return j;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "it.unimi.dsi", "fastutil", "8.5.18");
	if (!fs.existsSync(base)) return null;
	for (const h of fs.readdirSync(base)) {
		const g = path.join(base, h, "fastutil-8.5.18.jar");
		if (fs.existsSync(g)) return g;
	}
	return null;
}

// Gson 2.14.0 (the version the game ships) turns on the Gson half: streams, adapters, annotations.
function findGson() {
	const explicit = arg("--gson", process.env.GSON_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const base = path.join(os.homedir(), ".gradle", "caches", "modules-2", "files-2.1", "com.google.code.gson", "gson", "2.14.0");
	if (fs.existsSync(base)) {
		for (const h of fs.readdirSync(base)) {
			const j = path.join(base, h, "gson-2.14.0.jar");
			if (fs.existsSync(j)) return j;
		}
	}
	const launcher = path.join(os.homedir(), "AppData", "Roaming", ".minecraft", "libraries", "com", "google", "code", "gson", "gson", "2.14.0", "gson-2.14.0.jar");
	return fs.existsSync(launcher) ? launcher : null;
}

// The 26.3 client jar turns on the vanilla JSON half (GsonHelper, StrictJsonParser, LenientJsonParser).
// On the JVM those classes come from the jar; inside the translator they come from the class pack.
function findMcJar() {
	const explicit = arg("--mc-jar", process.env.MC_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const launcher = path.join(os.homedir(), "AppData", "Roaming", ".minecraft", "versions", "26.3", "26.3.jar");
	return fs.existsSync(launcher) ? launcher : null;
}

// GsonHelper names values with commons-lang3 (StringUtils.abbreviateMiddle); the JVM half needs the jar the game ships.
function findCommonsLang3() {
	const explicit = arg("--commons-lang3", process.env.COMMONS_LANG3_JAR || "");
	if (explicit) return fs.existsSync(explicit) ? explicit : null;
	const launcher = path.join(os.homedir(), "AppData", "Roaming", ".minecraft", "libraries", "org", "apache", "commons", "commons-lang3", "3.20.0", "commons-lang3-3.20.0.jar");
	return fs.existsSync(launcher) ? launcher : null;
}

function walk(dir, ext, out = []) {
	for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
		const p = path.join(dir, e.name);
		if (e.isDirectory()) walk(p, ext, out);
		else if (p.endsWith(ext)) out.push(p);
	}
	return out;
}

// Minimal stored (uncompressed) zip writer.
function writeZip(files) {
	const parts = [];
	const central = [];
	let offset = 0;
	for (const [name, data] of files) {
		const nb = Buffer.from(name, "utf8");
		const crc = zlib.crc32(data) >>> 0;
		const lh = Buffer.alloc(30);
		lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0, 6); lh.writeUInt16LE(0, 8);
		lh.writeUInt32LE(0, 10); lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(data.length, 18); lh.writeUInt32LE(data.length, 22);
		lh.writeUInt16LE(nb.length, 26); lh.writeUInt16LE(0, 28);
		parts.push(lh, nb, data);
		const ch = Buffer.alloc(46);
		ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(20, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0, 8); ch.writeUInt16LE(0, 10);
		ch.writeUInt32LE(0, 12); ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(data.length, 20); ch.writeUInt32LE(data.length, 24);
		ch.writeUInt16LE(nb.length, 28); ch.writeUInt16LE(0, 30); ch.writeUInt16LE(0, 32); ch.writeUInt16LE(0, 34); ch.writeUInt16LE(0, 36);
		ch.writeUInt32LE(0, 38); ch.writeUInt32LE(offset, 42);
		central.push(ch, nb);
		offset += 30 + nb.length + data.length;
	}
	const cd = Buffer.concat(central);
	const end = Buffer.alloc(22);
	end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
	end.writeUInt32LE(cd.length, 12); end.writeUInt32LE(offset, 16);
	return Buffer.concat([...parts, cd, end]);
}

function mcPackBytes() {
	if (process.argv.includes("--no-mc-pack")) return null;
	const explicit = arg("--mc-pack", process.env.JDK_PARITY_MC_PACK);
	if (process.argv.includes("--mc-pack") && (!explicit || explicit.startsWith("--"))) throw Error("Expected a class pack path");
	const p = path.resolve(explicit || path.join(REPO, "build", "mc-classes.zip"));
	if (!explicit && !fs.existsSync(p)) return null;
	return new Uint8Array(fs.readFileSync(p));
}

function sandbox(lines, pack) {
	const push = (...a) => lines.push(a.map(String).join(" "));
	const timers = [];
	const g = {
		console: { log: push, info: push, warn: push, error: push, debug() {} },
		performance: { now: () => performance.now() },
		TextEncoder, TextDecoder, URL, URLSearchParams, Uint8Array, Int8Array, Uint8ClampedArray, Uint16Array, Int16Array,
		Uint32Array, Int32Array, Float32Array, Float64Array, BigInt64Array, BigUint64Array, ArrayBuffer, SharedArrayBuffer,
		DataView, Promise, Map, Set, WeakMap, WeakSet, WeakRef, Date, Math, JSON, Error, TypeError, RangeError, SyntaxError,
		ReferenceError, EvalError, URIError, RegExp, Number, String, Boolean, Array, Object, Symbol, Reflect, Proxy, BigInt,
		Atomics, parseInt, parseFloat, isNaN, isFinite, encodeURIComponent, decodeURIComponent, escape, unescape,
		queueMicrotask, structuredClone, crypto: globalThis.crypto,
		atob: (s) => Buffer.from(s, "base64").toString("binary"),
		btoa: (s) => Buffer.from(s, "binary").toString("base64"),
		setTimeout: (fn) => { timers.push(fn); return timers.length; },
		setInterval: () => 0, clearTimeout() {}, clearInterval() {},
		requestAnimationFrame: () => 0, cancelAnimationFrame() {},
		__minecraftMcClassPack: pack?.slice(),
	};
	const store = () => { const m = new Map(); return { getItem: (k) => (m.has(k) ? m.get(k) : null), setItem: (k, v) => m.set(k, String(v)), removeItem: (k) => m.delete(k), clear: () => m.clear(), key: (i) => [...m.keys()][i] || null, get length() { return m.size; } }; };
	g.localStorage = store();
	g.sessionStorage = store();
	g.navigator = { userAgent: "node", language: "en-US", hardwareConcurrency: 4 };
	g.location = { href: "http://localhost/", origin: "http://localhost", protocol: "http:", host: "localhost", hostname: "localhost", search: "" };
	g.document = { createElement: () => ({ style: {}, getContext: () => null, appendChild() {}, addEventListener() {} }), body: { appendChild() {} }, addEventListener() {}, getElementById: () => null, querySelector: () => null };
	g.addEventListener = () => {}; g.removeEventListener = () => {};
	g.window = g; g.self = g; g.globalThis = g;
	const ctx = vm.createContext(g);
	ctx.__timers = timers;
	return ctx;
}

function main() {
	const both = process.argv.includes("--both"), fiber = process.argv.includes("--fiber");
	if (both && fiber) throw Error("Select --both or --fiber");
	const work = fs.mkdtempSync(path.join(os.tmpdir(), "jdkparity-"));
	try {
		return prepare(work, both, fiber);
	} finally {
		if (!process.argv.includes("--keep")) fs.rmSync(work, { recursive: true, force: true });
	}
}

function prepare(work, both, fiber) {
	const stubCls = path.join(work, "stub");
	const cls = path.join(work, "classes");
	fs.mkdirSync(stubCls); fs.mkdirSync(cls);
	const stubDir = path.join(HERE, "jdk_parity", "stub");
	const stubSrc = walk(stubDir, ".java");
	const guava = findGuava();
	const failureAccess = guava ? findFailureAccess() : null;
	const guavaCp = guava ? [guava, ...(failureAccess ? [failureAccess] : [])] : [];
	let src = walk(path.join(HERE, "jdk_parity", "src"), ".java");
	if (guava) src.push(...walk(path.join(HERE, "jdk_parity", "src_guava"), ".java"));
	else console.log("guava 33.6.0-jre jar not found: Guava checks skipped (pass --guava <jar>)");
	const log4j = findLog4jApi();
	if (log4j) src.push(...walk(path.join(HERE, "jdk_parity", "src_log4j"), ".java"));
	else console.log("log4j-api 2.26.0 jar not found: log4j checks skipped (pass --log4j-api <jar>)");
	const loader = findFabricLoader();
	if (loader) src.push(...walk(path.join(HERE, "jdk_parity", "src_fabric"), ".java"));
	else console.log("fabric-loader jar not found: Fabric Loader checks skipped (pass --fabric-loader <jar>)");
	const gson = findGson();
	if (gson) src.push(...walk(path.join(HERE, "jdk_parity", "src_gson"), ".java"));
	else console.log("gson 2.14.0 jar not found: Gson checks skipped (pass --gson <jar>)");
	const fastutil = findFastutil();
	if (fastutil) src.push(...walk(path.join(HERE, "jdk_parity", "src_fastutil"), ".java"));
	else console.log("fastutil 8.5.18 jar not found: fastutil checks skipped (pass --fastutil <jar>)");
	const lang3 = findCommonsLang3();
	const mcJar = gson && loader && lang3 ? findMcJar() : null;
	if (mcJar) src.push(...walk(path.join(HERE, "jdk_parity", "src_vanilla"), ".java"));
	else console.log("26.3 client jar (or gson, fabric-loader, commons-lang3) not found: vanilla JSON checks skipped (pass --mc-jar <jar>)");
	const libCp = [...guavaCp, ...(log4j ? [log4j] : []), ...(loader ? [loader] : []), ...(gson ? [gson] : []), ...(fastutil ? [fastutil] : []), ...(mcJar ? [mcJar, lang3] : [])];
	const onlyAt = process.argv.indexOf("--only");
	const only = onlyAt >= 0 ? process.argv[onlyAt + 1].split(",") : null;
	const mains = ["parity.Suite", "parity.TimeSuite", "parity.NumberSuite", "parity.BigDecimalSuite", "parity.LangSuite", "parity.IoSuite", "parity.ImageSuite", "parity.UriSuite", "parity.CharsetSuite", "parity.BufferSuite", "parity.FutureSuite", "parity.HandleSuite", "parity.ConditionSuite", "parity.UpdaterSuite", "parity.DispatchSuite", ...(guava ? ["parity.GuavaSuite"] : []), ...(log4j ? ["parity.Log4jSuite"] : []), ...(loader ? ["parity.FabricSuite"] : []), ...(gson ? ["parity.GsonSuite"] : []), ...(fastutil ? ["parity.FastutilSuite"] : []), ...(mcJar ? ["parity.VanillaJsonSuite"] : [])]
		.filter((m) => !only || only.includes(m.slice("parity.".length)));
	if (!mains.length || (only && only.some(m => !mains.includes("parity." + m))))
		throw Error("No tests or unavailable --only suite");
	const entries = mains.map((m) => m.replace(/Suite$/, "Entry"));
	// A focused run only needs its entrypoints and suites. Keep all shared
	// fixture sources and leave the full run unchanged.
	if (only) {
		const selected = new Set([...mains, ...entries]);
		src = src.filter(file => !/(?:Suite|Entry)\.java$/.test(file) ||
			selected.has("parity." + path.basename(file, ".java")));
	}
	// --fiber: every suite runs inside one java.lang.Thread, so the translator executes it with its
	// background-thread interpreter instead of the compiled main-thread path; the JVM output is the same.
	if (both || fiber) {
		const genDir = path.join(work, "gen", "parity");
		fs.mkdirSync(genDir, { recursive: true });
		const calls = entries.map((e) => `\t\t\ttry { new ${e}().onInitialize(); } catch (Throwable ex) { System.out.println("PARITY|fiber.crash.${e}!" + ex); }`).join("\n");
		const javaSrc = `package parity;\n\n/** Runs every selected suite inside one background thread (jdk_parity_selfcheck --fiber). */\npublic final class FiberEntry implements net.fabricmc.api.ModInitializer {\n\t@Override\n\tpublic void onInitialize() {\n\t\tThread th = new Thread(() -> {\n${calls}\n\t\t\tSystem.out.println("PARITY-FIBER-DONE");\n\t\t}, "parity-fiber");\n\t\tth.start();\n\t}\n}\n`;
		const genFile = path.join(genDir, "FiberEntry.java");
		fs.writeFileSync(genFile, javaSrc);
		src.push(genFile);
	}
	// Compile the fixture and its compile-only API in one invocation. Only
	// javac gets the cheaper HotSpot compilation tier. Every JVM serving as
	// a reference below still runs separately with its normal compiler.
	const releaseInfo = path.join(JDK, "release");
	const fast = fs.existsSync(releaseInfo) && /^JVM_VARIANT="hotspot"$/im.test(fs.readFileSync(releaseInfo, "utf8"));
	execFileSync(javac, [...(fast ? ["-J-XX:TieredStopAtLevel=1"] : []), "--release", RELEASE, "-encoding", "UTF-8",
		"-cp", [stubCls, ...libCp].join(path.delimiter), "-d", cls, ...stubSrc, ...src], { stdio: "inherit" });
	// Neither the reference class path nor the translated JAR may use stubs.
	for (const file of stubSrc) {
		const rel = path.relative(stubDir, file);
		const from = path.join(cls, path.dirname(rel)), to = path.join(stubCls, path.dirname(rel));
		const name = path.basename(rel, ".java");
		fs.mkdirSync(to, { recursive: true });
		fs.renameSync(path.join(from, name + ".class"), path.join(to, name + ".class"));
		for (const inner of fs.readdirSync(from)) {
			if (inner.startsWith(name + "$") && inner.endsWith(".class")) fs.renameSync(path.join(from, inner), path.join(to, inner));
		}
	}

	const runCp = [cls, ...libCp].join(path.delimiter);
	const expected = [];
	for (const main of mains) {
		const before = expected.length;
		expected.push(...execFileSync(java, ["-Dfile.encoding=UTF-8", "-Dstdout.encoding=UTF-8", "-cp", runCp, main], { encoding: "utf8", cwd: work })
			.replace(/\r\n/g, "\n").split("\n").filter((l) => l.length));
		if (expected.length === before) throw Error("No JVM output from " + main);
	}

	const files = walk(cls, ".class").map((p) => [path.relative(cls, p).split(path.sep).join("/"), fs.readFileSync(p)]);
	const scripts = ["minecraft-web-jvm-translator.js", "minecraft-web-jvm-bridge.js"].map(f =>
		new vm.Script(fs.readFileSync(path.join(WASM_GC, f), "utf8"), { filename: f }));
	const pack = mcPackBytes();
	let ok = true;
	for (const mode of both ? [false, true] : [fiber]) {
		if (both) console.log("Running " + (mode ? "fiber" : "direct") + " parity");
		if (!compare(files, entries, scripts, pack, expected, mode)) ok = false;
	}
	return ok;
}

function compare(classes, entries, scripts, pack, expected, fiber) {
	const files = classes.filter(([name]) => fiber || !/^parity\/FiberEntry(?:\$.*)?\.class$/.test(name));
	files.push(["fabric.mod.json", Buffer.from(JSON.stringify({ schemaVersion: 1, id: "jdkparity", version: "1.0.0", name: "jdkparity", environment: "*", entrypoints: { main: fiber ? ["parity.FiberEntry"] : entries } }))]);
	const jar = writeZip(files);

	const lines = [];
	const ctx = sandbox(lines, pack);
	for (const script of scripts) script.runInContext(ctx);
	const T = ctx.EaglerJvmTranslator;
	if (!T) throw new Error("translator did not install EaglerJvmTranslator");
	ctx.__jar = new Uint8Array(jar);
	const t0 = performance.now();
	let complete = true;
	try {
		vm.runInContext(`EaglerJvmTranslator.loadJarBatch([{filename:"jdkparity.jar",bytes:__jar,opts:{id:"jdkparity",name:"jdkparity",version:"1.0.0",filename:"jdkparity.jar"}}],{side:"client"})`, ctx, { timeout: 120000 });
	} catch (e) {
		if (!e || e.code !== "ERR_SCRIPT_EXECUTION_TIMEOUT") throw e;
		complete = false;
		// a check that never returns: report where it stopped and diff what ran (the rest show as missing)
		const got = lines.filter((l) => l.includes("PARITY|"));
		console.log("translator run timed out after 120 s; last result line: " + (got.length ? got[got.length - 1].slice(got[got.length - 1].indexOf("PARITY|") + 7) : "(none)"));
	}
	for (let i = 0; i < 50 && ctx.__timers.length; i++) { const fn = ctx.__timers.shift(); try { fn(); } catch (_e) {} }
	if (fiber) {
		const capMs = Number(arg("--fiber-cap", "1200000"));
		const startLines = lines.filter((l) => l.includes("PARITY|")).length;
		let steps = 0;
		while (!lines.some((l) => l.includes("PARITY-FIBER-DONE")) && performance.now() - t0 < capMs) {
			const left = vm.runInContext("EaglerJvmTranslator.stepBackgroundThreads(200)", ctx, { timeout: 120000 });
			steps++;
			if (left === 0 && !vm.runInContext("(EaglerJvmTranslator.getSharedRuntime()._bgThreads||[]).some(function(f){return f&&!f.done;})", ctx)) break;
		}
		console.log(`fiber: ${startLines} result line(s) before the first step, ${steps} step(s)`);
		if (!lines.some((l) => l.includes("PARITY-FIBER-DONE"))) {
			complete = false;
			console.log("fiber run did not finish (" + Math.round(performance.now() - t0) + " ms)");
		}
	}
	const ms = Math.round(performance.now() - t0);
	const actual = lines.filter((l) => l.includes("PARITY|")).map((l) => l.slice(l.indexOf("PARITY|") + 7));
	const report = vm.runInContext(`JSON.stringify(EaglerJvmTranslator.getModReport("jdkparity.jar")||null)`, ctx);
	const rep = report ? JSON.parse(report) : null;

	// Known differences from the JVM. Unexpected output still fails the check.
	const DEVIATIONS = new Map(process.argv.includes("--strict") ? [] : [
		["ch.name", { why: "Legacy class packs lack the JDK character name table. Use --strict --mc-pack with the current engine classes", tran: /^ch\.name!java\.lang\.IllegalArgumentException: Unrecognized character name :LATIN SMALL LETTER A$/ }],
	]);
	let bad = 0;
	let deviations = 0;
	const max = Math.max(expected.length, actual.length);
	const exp = indexResults(expected);
	const act = indexResults(actual);
	for (const [k, e] of exp) {
		const a = act.get(k);
		if (a !== e) {
			const dev = DEVIATIONS.get(k);
			if (dev && (a === undefined ? dev.allowMissing === true : dev.tran.test(a))) {
				deviations++;
				console.log(`DEVIATION ${k} (${dev.why})\n   jvm: ${e}\n  tran: ${a === undefined ? "<no exception>" : a}`);
				continue;
			}
			bad++;
			console.log(`MISMATCH ${k}\n   jvm: ${e}\n  tran: ${a === undefined ? "<missing>" : a}`);
		}
	}
	for (const [k, a] of act) if (!exp.has(k)) { bad++; console.log(`EXTRA ${k}\n  tran: ${a}`); }
	if (!actual.length) {
		console.log("translator produced no output; last log lines:");
		for (const l of lines.slice(-30)) console.log("  " + l.slice(0, 300));
	}
	if (rep && Array.isArray(rep.errors) && rep.errors.length) {
		console.log("translator errors:");
		for (const e of rep.errors.slice(0, 20)) console.log("  " + String(e).slice(0, 400));
	}
	if (rep && Array.isArray(rep.topMissing) && rep.topMissing.length) {
		console.log("stubbed members hit:");
		for (const m of rep.topMissing.slice(0, 40)) console.log("  " + (m.sig || m[0]) + " x" + (m.count || m[1]));
	}
	console.log(`JDK_PARITY: ${exp.size - bad - deviations}/${exp.size} checks match, ${deviations} documented deviation(s), ${bad} mismatch(es) (${max} lines, translator ${ms} ms)`);
	return complete && !bad && !!rep && !rep.errors?.length;
}

process.exit(main() ? 0 : 1);
