// The mod list's rules against a pretend Modrinth: node mods.test.mjs <folder with the built page scripts>
import fs from "node:fs";
import vm from "node:vm";
import zlib from "node:zlib";
import crypto from "node:crypto";
import assert from "node:assert/strict";

const file = process.argv[2] + "/minecraft-web-modrinth.js";
const sha = (b, a = "sha1") => crypto.createHash(a).update(b).digest("hex");
function zip(entries) {
	const local = [], central = []; let off = 0;
	for (const [name, data] of Object.entries(entries)) {
		const raw = Buffer.from(data), crc = zlib.crc32(raw), n = Buffer.from(name), l = Buffer.alloc(30), c = Buffer.alloc(46);
		l.writeUInt32LE(0x04034b50, 0); l.writeUInt16LE(20, 4); l.writeUInt32LE(crc, 14); l.writeUInt32LE(raw.length, 18); l.writeUInt32LE(raw.length, 22); l.writeUInt16LE(n.length, 26);
		c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt32LE(crc, 16); c.writeUInt32LE(raw.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(n.length, 28); c.writeUInt32LE(off, 42);
		local.push(l, n, raw); central.push(c, n); off += 30 + n.length + raw.length;
	}
	const cd = Buffer.concat(central), e = Buffer.alloc(22), k = Object.keys(entries).length;
	e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(k, 8); e.writeUInt16LE(k, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
	return Buffer.concat([...local, cd, e]);
}
const jar = (id, more = {}, files = {}) => zip({ "fabric.mod.json": JSON.stringify({ schemaVersion: 1, id, version: "1", ...more }), ...files });
const mods = {};
function mod(id, slug, bytes, { deps = [], versions = ["26.3"], loaders = ["fabric"], old } = {}) {
	const make = (v, b) => ({ id: v, project_id: id, name: v, version_number: v, version_type: "release", date_published: "2026-12-0" + v.length, game_versions: versions, loaders, dependencies: deps.map(p => ({ project_id: p, dependency_type: "required" })),
		files: [{ primary: true, url: "https://cdn.modrinth.com/data/" + id + "/" + v + ".jar", filename: slug + "-" + v + ".jar", size: b.length, hashes: { sha1: sha(b), sha512: sha(b, "sha512") } }], bytes: b });
	mods[id] = { slug, title: slug.toUpperCase(), versions, loaders, files: [make(id + "new", bytes), ...(old ? [make(id + "o", old)] : [])] };
}
const goodOld = jar("good", {}, { "a.txt": "tested" });
mod("GOOD0001", "good", jar("good", {}, { "a.txt": "newer" }), { old: goodOld });
mod("PLAIN001", "plain", jar("plain"));
mod("AANobbMI", "sodium", jar("sodium"));
mod("NEEDSOD1", "needs-sodium", jar("needssodium"), { deps: ["AANobbMI"] });
mod("SODINJAR", "secret-sodium", jar("secretsodium", { depends: { sodium: "*" } }));
mod("NATIVE01", "native", jar("native", {}, { "lib/thing.dll": "MZ" }));
mod("NATIVE02", "native-inside", jar("nativeinside", {}, { "META-INF/jars/x.jar": zip({ "x.so": "ELF" }) }));
mod("NEEDNAT1", "needs-native", jar("needsnative"), { deps: ["NATIVE01"] });
mod("NEEDPLN1", "needs-plain", jar("needsplain"), { deps: ["PLAIN001"] });
mod("OLDMOD01", "old", jar("old"), { versions: ["1.12.2"] });
mod("FAILED01", "failed", jar("failed"));
mod("FORGE001", "rift", jar("rift"), { loaders: ["rift"] });

const status = { build: "7", mods: {
	GOOD0001: { slug: "good", files: [{ sha1: sha(goodOld), file: "good-GOOD0001o.jar", version: "GOOD0001o", result: "works" }] },
	FAILED01: { slug: "failed", files: [{ sha1: mods.FAILED01.files[0].files[0].hashes.sha1, file: "failed.jar", version: "x", result: "fails", reason: "Crashes when a world opens" }] } } };
let source = fs.readFileSync(file, "utf8");
const from = source.indexOf("var EO_STATUS = "), to = source.indexOf("\n", from);
source = source.slice(0, from) + "var EO_STATUS = " + JSON.stringify(status) + ";" + source.slice(to);
const requests = [], store = new Map();
const json = o => new Response(JSON.stringify(o), { headers: { "content-type": "application/json" } });
const strip = v => { const { bytes, ...rest } = v; return rest; };
async function fetchFake(u) {
	u = new URL(String(u.url || u)); requests.push(u.pathname + u.search);
	const p = u.pathname.split("/");
	if (u.hostname === "cdn.modrinth.com") { const f = Object.values(mods).flatMap(m => m.files).find(v => v.files[0].url === u.href); return new Response(f.bytes); }
	const find = k => Object.entries(mods).find(([id, m]) => id === k || m.slug === k);
	if (p[2] === "version") { return json(strip(Object.values(mods).flatMap(m => m.files).find(v => v.id === p[3]))); }
	const project = ([id, m]) => ({ id, slug: m.slug, title: m.title, project_type: "mod", loaders: m.loaders, game_versions: m.versions, versions: m.files.map(f => f.id), categories: [] });
	if (p[2] === "projects") { return json(JSON.parse(u.searchParams.get("ids")).map(find).filter(Boolean).map(project)); }
	if (p[2] === "project" && p[4] === "version") { return json(find(p[3])[1].files.map(strip)); }
	if (p[2] === "project") { const f = find(p[3]); return f ? json(project(f)) : new Response("", { status: 404 }); }
	if (p[2] === "search") {
		const only = JSON.parse(u.searchParams.get("facets")).flat().filter(f => f.startsWith("project_id:")).map(f => f.slice(11));
		const hits = Object.entries(mods).filter(([id]) => !only.length || only.includes(id)).map(([id, m]) => ({ project_id: id, slug: m.slug, title: m.title, project_type: "mod", categories: m.loaders, versions: m.versions, downloads: 1 }));
		return json({ hits, offset: 0, limit: 20, total_hits: hits.length });
	}
	return new Response("", { status: 404 });
}
const ctx = vm.createContext({ console, URL, TextEncoder, TextDecoder, Uint8Array, Response, Headers, Request, AbortController, setTimeout, clearTimeout, queueMicrotask, performance, crypto: globalThis.crypto, DecompressionStream, Blob, ReadableStream,
	fetch: fetchFake, atob, btoa, location: { href: "https://game.test/", hostname: "game.test", protocol: "https:", search: "" }, navigator: { userAgent: "test", onLine: true },
	localStorage: { getItem: k => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)), removeItem: k => store.delete(k) } });
ctx.window = ctx.self = ctx.globalThis = ctx; ctx.document = { createElement: () => ({}) };
vm.runInContext(source, ctx);
const M = ctx.MinecraftWebModrinth;
let n = 0;
const ok = name => { n++; console.log("ok  ", name); };
const state = (id, v = "", s = "") => M.eoState(id, mods[id].slug, v, s);
const plan = (id, more = {}) => M.resolveInstallPlan({ projectId: id, slug: mods[id].slug, title: mods[id].title, projectType: "mod", loader: "fabric", ...more });
const refused = async (p, re) => assert.rejects(p, e => re.test(e.message) || assert.fail("wrong reason: " + e.message));

const all = await M.search({ query: "", projectType: "mod", loader: "compatible", mcVersion: "any" });
assert.equal(all.hits.length, Object.keys(mods).length); assert.match(state("AANobbMI"), /^no\|/); ok("a mod that can't run is in the list, dark");
assert.equal(state("GOOD0001"), "works|"); ok("a tested mod works");
assert.equal(state("PLAIN001"), "untested|Might not work"); ok("an unknown one is not tested");
assert.equal(state("OLDMOD01"), "no|No file for Minecraft 26.3"); assert.equal(state("FORGE001"), "no|Not made for Fabric"); ok("no file for this version or loader");
assert.equal(state("FAILED01"), "no|Crashes when a world opens"); ok("a mod that failed our test says why");
assert.equal(requests.filter(r => r.includes(".jar")).length, 0); ok("no file was downloaded for the list");
const works = await M.search({ query: "", projectType: "mod", loader: "compatible", mcVersion: "works" });
assert.deepEqual(Array.from(works.hits, h => h.id), ["GOOD0001"]); ok("the Works filter shows only tested mods");

const p = await plan("GOOD0001"); assert.equal(p.items.at(-1).versionId, "GOOD0001o"); ok("adding a tested mod takes exactly the tested file");
await refused(plan("GOOD0001", { versionId: "GOOD0001new" }).then(() => { throw new Error("allowed: untested file"); }), /allowed/); ok("another file of it stays possible, as not tested");
assert.equal(state("GOOD0001", "GOOD0001new", mods.GOOD0001.files[0].files[0].hashes.sha1).split("|")[0], "untested");
await refused(plan("AANobbMI"), /browser|renderer/); await refused(plan("AANobbMI", { versionId: "AANobbMInew" }), /browser|renderer/); ok("Sodium is refused, also from Details");
await refused(plan("NEEDSOD1"), /Needs SODIUM/); ok("a mod that needs Sodium is refused");
await refused(plan("SODINJAR"), /[Ss]odium/); ok("also when only the file says so");
await refused(plan("NATIVE01"), /Windows/); await refused(plan("NATIVE02"), /Windows/); ok("files for Windows, Mac or Linux are refused, also deeper inside");
await refused(plan("NEEDNAT1"), /Needs NATIVE/); ok("and as a needed mod of another mod");
await refused(plan("FAILED01"), /Crashes/); await refused(plan("FAILED01", { versionId: "FAILED01new" }), /Crashes/); await refused(plan("OLDMOD01"), /26\.3/); ok("a failed mod and an old one are refused");
assert.equal((await plan("NEEDPLN1")).items.length, 2); ok("a mod with a fine needed mod can be added");

const drop = (id, name) => M.eoFileProblem(new Int8Array(mods[id].files[0].bytes), name || "x.jar");
assert.match(drop("AANobbMI"), /./); assert.match(drop("NATIVE01"), /Windows/); assert.match(drop("SODINJAR"), /sodium/); assert.match(drop("FAILED01"), /Crashes/); assert.equal(drop("PLAIN001"), ""); ok("the same for a file dragged in");
await refused(M.resolveMissingJarDependencies([{ filename: "mine.jar", bytes: jar("mine", { depends: { native: "*" } }) }], {}), /NATIVE|native/); ok("and for what a dragged file needs");

M.eoCheck("NATIVE01", "native", "NATIVE", ""); assert.equal(state("NATIVE01").split("|")[0], "checking"); ok("the button waits while a mod is checked");
for (let i = 0; i < 100 && state("NATIVE01").startsWith("checking"); i++) { await new Promise(r => setTimeout(r, 20)); }
assert.match(state("NATIVE01"), /^no\|Has parts/); ok("and stays dark when the check fails");
store.set("eaglercraftonline.mods", JSON.stringify({ files: { "plain-PLAIN001new.jar": { why: "It stopped the game on this computer" }, "good-GOOD0001o.jar": { why: "It stopped the game on this computer" } } }));
await refused(plan("PLAIN001"), /stopped the game/); assert.notEqual(state("GOOD0001"), "works|"); ok("a mod that crashed here is refused here");
console.log(n + " passed");
