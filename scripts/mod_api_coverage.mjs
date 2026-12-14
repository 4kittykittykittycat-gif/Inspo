#!/usr/bin/env node
// Static API coverage of the mod translator.
//
// Reads every class of every target in the mod corpus (nested jar-in-jar libraries included), keeps
// the members a target uses but does not define itself, and resolves each one against the runtime
// facades with the translator's own method lookup. Prints the unimplemented members ranked by how
// many targets need them. The harness run is the ground truth for behaviour; this shows which
// referenced APIs have no implementation at all, including ones the harness never reaches.
//
//   node scripts/mod_api_coverage.mjs [--corpus build/mod-corpus] [--out build/mod-api-coverage.json] [--top 80]
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(HERE, "..");
function arg(name, def) {
	const i = process.argv.indexOf(name);
	return i >= 0 && i + 1 < process.argv.length ? process.argv[i + 1] : def;
}
const CORPUS = path.resolve(REPO, arg("--corpus", "build/mod-corpus"));
const OUT = path.resolve(REPO, arg("--out", "build/mod-api-coverage.json"));
const TOP = Number(arg("--top", "80"));

// Namespaces the runtime is expected to provide. Anything else is another mod's API (optional
// compat code), which a missing dependency would explain, not a translator gap.
const PROVIDED = [
	"java/", "javax/", "jdk/", "sun/", "com/sun/",
	"net/minecraft/", "com/mojang/", "net/fabricmc/loader/", "net/fabricmc/api/",
	"org/slf4j/", "org/apache/logging/log4j/", "org/apache/commons/", "com/google/common/", "com/google/gson/",
	"it/unimi/dsi/fastutil/", "org/joml/", "io/netty/", "org/spongepowered/asm/", "com/llamalad7/mixinextras/",
	"kotlin/",
];
const isProvided = (n) => PROVIDED.some((p) => n.startsWith(p));

// ---- zip ----
function zipEntries(buf) {
	const out = [];
	let eocd = -1;
	for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
		if (buf.readUInt32LE(i) === 0x06054b50) { eocd = i; break; }
	}
	if (eocd < 0) return out;
	const n = buf.readUInt16LE(eocd + 10);
	let p = buf.readUInt32LE(eocd + 16);
	for (let k = 0; k < n && p + 46 <= buf.length; k++) {
		if (buf.readUInt32LE(p) !== 0x02014b50) break;
		const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
		const nlen = buf.readUInt16LE(p + 28), xlen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
		const loff = buf.readUInt32LE(p + 42);
		out.push({ name: buf.toString("utf8", p + 46, p + 46 + nlen), method, csize, loff });
		p += 46 + nlen + xlen + clen;
	}
	return out;
}
function zipRead(buf, e) {
	const lnl = buf.readUInt16LE(e.loff + 26), lxl = buf.readUInt16LE(e.loff + 28);
	const s = e.loff + 30 + lnl + lxl;
	const raw = buf.subarray(s, s + e.csize);
	return e.method === 0 ? raw : zlib.inflateRawSync(raw);
}

// ---- class files ----
// Instruction lengths for the fixed-size opcodes (0 marks the variable-length ones).
const OPLEN = new Uint8Array(256).fill(1);
for (const op of [0x10, 0x12, 0x15, 0x16, 0x17, 0x18, 0x19, 0x36, 0x37, 0x38, 0x39, 0x3a, 0xa9, 0xbc]) OPLEN[op] = 2;
for (const op of [0x11, 0x13, 0x14, 0x84, 0xb2, 0xb3, 0xb4, 0xb5, 0xb6, 0xb7, 0xb8, 0xbb, 0xbd, 0xc0, 0xc1, 0xc6, 0xc7]) OPLEN[op] = 3;
for (let op = 0x99; op <= 0xa8; op++) OPLEN[op] = 3;
OPLEN[0xc5] = 4;
for (const op of [0xb9, 0xba, 0xc8, 0xc9]) OPLEN[op] = 5;
OPLEN[0xaa] = 0; OPLEN[0xab] = 0; OPLEN[0xc4] = 0;
// Reference kinds: method handle kinds map onto the invoke they stand for.
const OPKIND = { 0xb2: "S", 0xb3: "S", 0xb4: "F", 0xb5: "F", 0xb6: "V", 0xb7: "P", 0xb8: "T", 0xb9: "I" };
const HANDLEKIND = { 1: "F", 2: "S", 3: "F", 4: "S", 5: "V", 6: "T", 7: "P", 8: "P", 9: "I" };

function parseClass(b) {
	if (b.length < 10 || b.readUInt32BE(0) !== 0xcafebabe) return null;
	const n = b.readUInt16BE(8);
	const tag = new Uint8Array(n), a = new Int32Array(n), c = new Int32Array(n);
	const utf = new Array(n);
	let p = 10;
	for (let i = 1; i < n; i++) {
		const t = b[p++];
		tag[i] = t;
		switch (t) {
			case 1: { const len = b.readUInt16BE(p); utf[i] = b.toString("utf8", p + 2, p + 2 + len); p += 2 + len; break; }
			case 3: case 4: p += 4; break;
			case 5: case 6: p += 8; i++; break;
			case 7: case 8: case 16: case 19: case 20: a[i] = b.readUInt16BE(p); p += 2; break;
			case 9: case 10: case 11: case 12: case 17: case 18: a[i] = b.readUInt16BE(p); c[i] = b.readUInt16BE(p + 2); p += 4; break;
			case 15: a[i] = b[p]; c[i] = b.readUInt16BE(p + 1); p += 3; break;
			default: return null;
		}
	}
	const member = (idx) => {
		const t = tag[idx];
		if (t !== 9 && t !== 10 && t !== 11) return null;
		const owner = utf[a[a[idx]]], nat = c[idx];
		const name = utf[a[nat]], desc = utf[c[nat]];
		return owner && name && desc && owner.charAt(0) !== "[" ? [owner, name, desc] : null;
	};
	const self = utf[a[b.readUInt16BE(p + 2)]];
	p += 6;
	const nIf = b.readUInt16BE(p); p += 2 + nIf * 2;
	const refs = [];
	const skipMembers = (withCode) => {
		const cnt = b.readUInt16BE(p); p += 2;
		for (let m = 0; m < cnt; m++) {
			p += 6;
			const ac = b.readUInt16BE(p); p += 2;
			for (let k = 0; k < ac; k++) {
				const an = utf[b.readUInt16BE(p)], len = b.readUInt32BE(p + 2);
				if (withCode && an === "Code") walkCode(p + 6);
				p += 6 + len;
			}
		}
	};
	const walkCode = (cp) => {
		const codeLen = b.readUInt32BE(cp + 4);
		const base = cp + 8;
		let pc = 0;
		while (pc < codeLen) {
			const op = b[base + pc];
			const kind = OPKIND[op];
			if (kind) {
				const r = member(b.readUInt16BE(base + pc + 1));
				if (r) refs.push(kind + "\u0001" + r.join("\u0001"));
			}
			let len = OPLEN[op];
			if (len === 0) {
				if (op === 0xc4) len = b[base + pc + 1] === 0x84 ? 6 : 4;
				else {
					const q = (pc + 4) & ~3;
					if (op === 0xaa) {
						const lo = b.readInt32BE(base + q + 4), hi = b.readInt32BE(base + q + 8);
						len = q - pc + 12 + (hi - lo + 1) * 4;
					} else {
						len = q - pc + 8 + b.readInt32BE(base + q + 4) * 8;
					}
				}
			}
			pc += len;
		}
	};
	skipMembers(false);
	skipMembers(true);
	// Method handles in the pool are lambda and method-reference targets, except the bootstrap
	// methods (string concat, records, switches, lambdas), which the translator runs natively.
	const bsm = new Set();
	const ac = b.readUInt16BE(p); p += 2;
	for (let k = 0; k < ac; k++) {
		const an = utf[b.readUInt16BE(p)], len = b.readUInt32BE(p + 2);
		if (an === "BootstrapMethods") {
			let q = p + 6;
			const nb = b.readUInt16BE(q); q += 2;
			for (let j = 0; j < nb; j++) {
				bsm.add(b.readUInt16BE(q));
				const na = b.readUInt16BE(q + 2);
				q += 4 + na * 2;
			}
		}
		p += 6 + len;
	}
	for (let i = 1; i < n; i++) {
		if (tag[i] !== 15 || bsm.has(i)) continue;
		const r = member(c[i]);
		if (r) refs.push(HANDLEKIND[a[i]] + "\u0001" + r.join("\u0001"));
	}
	return { self, refs };
}

function scanJar(buf, sink, depth, skipJar) {
	let ents;
	try { ents = zipEntries(buf); } catch { return; }
	for (const e of ents) {
		if (e.name.endsWith(".class") && !e.name.startsWith("META-INF/versions/")) {
			let cls;
			try { cls = parseClass(zipRead(buf, e)); } catch { cls = null; }
			if (!cls || !cls.self) continue;
			sink.defined.add(cls.self);
			if (!skipJar) for (const r of cls.refs) sink.refs.add(r);
		} else if (depth < 3 && e.name.endsWith(".jar")) {
			try { scanJar(zipRead(buf, e), sink, depth + 1, skipJar); } catch { /* unreadable nested jar */ }
		}
	}
}

// ---- runtime ----
const H = await import(pathToFileURL(path.join(REPO, "scripts", "mod_parity_harness.mjs")).href);
const sb = H.createClientSandbox();
const rt = sb.T.getSharedRuntime();
// For calls through an interface the receiver decides; these are the implementations mods get.
const IFACE_IMPLS = {
	"java/util/List": ["java/util/ArrayList", "java/util/LinkedList"],
	"java/util/Collection": ["java/util/ArrayList", "java/util/HashSet"],
	"java/lang/Iterable": ["java/util/ArrayList"],
	"java/util/Set": ["java/util/HashSet", "java/util/LinkedHashSet"],
	"java/util/SortedSet": ["java/util/TreeSet"], "java/util/NavigableSet": ["java/util/TreeSet"],
	"java/util/Map": ["java/util/HashMap", "java/util/LinkedHashMap"],
	"java/util/SortedMap": ["java/util/TreeMap"], "java/util/NavigableMap": ["java/util/TreeMap"],
	"java/util/concurrent/ConcurrentMap": ["java/util/concurrent/ConcurrentHashMap"],
	"java/util/Queue": ["java/util/ArrayDeque", "java/util/LinkedList"], "java/util/Deque": ["java/util/ArrayDeque"],
	"java/lang/CharSequence": ["java/lang/String", "java/lang/StringBuilder"],
	"java/util/concurrent/Future": ["java/util/concurrent/CompletableFuture"],
	"java/util/concurrent/CompletionStage": ["java/util/concurrent/CompletableFuture"],
	"java/util/concurrent/locks/Lock": ["java/util/concurrent/locks/ReentrantLock"],
};
const memo = new Map();
function resolveClass(owner) {
	if (memo.has(owner)) return memo.get(owner);
	let cls = null;
	try { cls = rt._resolveClassNoInit(owner); } catch { cls = null; }
	const ok = !!(cls && !cls.isStub);
	memo.set(owner, ok ? cls : null);
	return ok ? cls : null;
}
// A non-fallback facade replaces a class even when a mod jar ships it, so those members are
// checked against the facade.
function shadowedByFacade(owner) {
	const nc = rt.nativeClasses && rt.nativeClasses.get(owner);
	return !!(nc && !nc.fallbackOnly);
}
function findMethod(cls, owner, name, desc, virt) {
	let rName = name;
	try { rName = rt.resolveMemberAliasInHierarchy(owner, name, desc); } catch { /* keep name */ }
	try { return !!rt._lookupMethodHierarchy(cls, rName, desc, virt, null); } catch { return false; }
}
function resolveRef(kind, owner, name, desc) {
	const cls = resolveClass(owner);
	if (!cls) return "class";
	if (kind === "F") return "";
	if (kind === "S") {
		if (!cls.isNative) return "";
		try { if (rt._resolveStaticFieldOwner(owner, name, desc)) return ""; } catch { /* fall through */ }
		for (let c = cls, d = 0; c && d < 32; d++) {
			if (c.staticFields && Object.prototype.hasOwnProperty.call(c.staticFields, name)) return "";
			c = c.superName ? resolveClass(c.superName) : null;
		}
		return "sfield";
	}
	if (name === "<clinit>") return "";
	if (name === "<init>") {
		if (findMethod(cls, owner, name, desc, false)) return "";
		// A facade without that constructor builds the object without running one.
		return desc === "()V" || !cls.isNative ? "" : "ctor";
	}
	if (kind === "T") return findMethod(cls, owner, name, desc, false) || findMethod(cls, owner, name, desc, true) ? "" : "static";
	if (findMethod(cls, owner, name, desc, true) || findMethod(cls, owner, name, desc, false)) return "";
	const impls = IFACE_IMPLS[owner];
	if (impls) {
		for (const impl of impls) {
			const ic = resolveClass(impl);
			if (ic && findMethod(ic, impl, name, desc, true)) return "";
		}
		return "method";
	}
	// Other interface calls dispatch on the receiver, usually the mod's own lambda or class.
	if (cls.isInterface) return "";
	return "method";
}

// ---- scan ----
const corpus = JSON.parse(fs.readFileSync(path.join(CORPUS, "corpus.json"), "utf8"));
const targets = Object.values(corpus.targets).filter((t) => t && t.items && t.items.length);
// Fabric API's public surface is served by the bridge facades and its internals rarely run, so
// only what mods call into it is counted, not what Fabric API itself calls.
const isFabricApiJar = (it) => /^fabric-api/i.test(String(it.filename || "")) || it.modId === "fabric-api";
const jarCache = new Map();
function jarRefs(it) {
	if (jarCache.has(it.sha1)) return jarCache.get(it.sha1);
	const sink = { defined: new Set(), refs: new Set() };
	const f = path.join(CORPUS, "jars", it.sha1 + ".jar");
	if (fs.existsSync(f)) scanJar(fs.readFileSync(f), sink, 0, isFabricApiJar(it));
	jarCache.set(it.sha1, sink);
	return sink;
}
const IGNORE_OWNERS = new Set(["java/lang/Object"]);
const members = new Map();
const perTarget = [];
const t0 = Date.now();
for (const t of targets) {
	const defined = new Set();
	const refs = new Set();
	for (const it of t.items) {
		const s = jarRefs(it);
		for (const d of s.defined) defined.add(d);
		for (const r of s.refs) refs.add(r);
	}
	const miss = [];
	let counted = 0;
	for (const key of refs) {
		const [kind, owner, name, desc] = key.split("\u0001");
		if (IGNORE_OWNERS.has(owner) || !isProvided(owner)) continue;
		if (defined.has(owner) && !shadowedByFacade(owner)) continue;
		counted++;
		let m = members.get(key);
		if (!m) {
			m = { kind, owner, name, desc, why: resolveRef(kind, owner, name, desc), targets: 0, slugs: [] };
			members.set(key, m);
		}
		m.targets++;
		if (m.slugs.length < 6) m.slugs.push(t.slug);
		if (m.why) miss.push(m);
	}
	perTarget.push({ slug: t.slug, refs: counted, missing: miss.length, top: miss.slice(0, 12).map((m) => `${m.owner}.${m.name}${m.desc}`) });
}

const all = Array.from(members.values());
const missing = all.filter((m) => m.why).sort((x, y) => y.targets - x.targets);
const byNs = {};
for (const m of all) {
	const ns = m.owner.startsWith("java") || m.owner.startsWith("jdk/") || m.owner.startsWith("sun/") || m.owner.startsWith("com/sun/") ? "jdk"
		: m.owner.startsWith("net/minecraft/") || m.owner.startsWith("com/mojang/blaze3d") ? "minecraft"
		: m.owner.startsWith("com/mojang/") ? "mojang-libs"
		: m.owner.startsWith("net/fabricmc/") ? "fabric-loader"
		: m.owner.startsWith("kotlin/") ? "kotlin" : "libs";
	const b = byNs[ns] || (byNs[ns] = { members: 0, missing: 0 });
	b.members++;
	if (m.why) b.missing++;
}
const fullyCovered = perTarget.filter((p) => p.missing === 0).length;
fs.mkdirSync(path.dirname(OUT), { recursive: true });
fs.writeFileSync(OUT, JSON.stringify({ generated: new Date().toISOString(), targets: perTarget.length, fullyCovered, byNamespace: byNs, missing: missing.map((m) => ({ key: `${m.owner}.${m.name}${m.desc}`, kind: m.why, op: m.kind, targets: m.targets, slugs: m.slugs })), perTarget }, null, 1));

console.log(`scanned ${targets.length} targets, ${all.length} distinct provided members in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
for (const [ns, b] of Object.entries(byNs)) console.log(`  ${ns.padEnd(14)} ${b.members - b.missing}/${b.members} resolved (${((1 - b.missing / b.members) * 100).toFixed(2)}%)`);
console.log(`targets with every provided reference resolved: ${fullyCovered}/${perTarget.length}`);
console.log(`\ntop ${TOP} unresolved members by target count:`);
for (const m of missing.slice(0, TOP)) console.log(`${String(m.targets).padStart(4)}  ${m.why.padEnd(6)} ${m.owner}.${m.name}${m.desc}`.slice(0, 220));
console.log(`\nwrote ${path.relative(REPO, OUT)}`);
