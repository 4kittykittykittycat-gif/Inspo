#!/usr/bin/env node
// Static link audit for the mod translator.
//
// Every class, method and field a corpus mod references outside its own jar is resolved through the
// translator runtime the way a call site resolves it (member aliases, hierarchy and interface lookup,
// the static-field owner walk). A reference that lands on nothing, on a stub class or on a tracked stub
// invoker is a link gap: on a real JVM it links, here it returns a default value. Facades win over jar
// classes, so a facaded owner is audited even when a dependency jar in the corpus defines it.
//
//   node scripts/mod_link_audit.mjs [--corpus build/mod-corpus] [--out build/link-audit] [--top 60]
//
// Writes <out>/summary.txt (ranked gaps) and <out>/gaps.json (every gap with the mods that hit it).
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";
import { createClientSandbox, runIn } from "./mod_parity_harness.mjs";

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
	const i = args.indexOf(name);
	return i >= 0 && i + 1 < args.length ? args[i + 1] : def;
};
const CORPUS = path.resolve(REPO, opt("--corpus", "build/mod-corpus"));
const OUT = path.resolve(REPO, opt("--out", "build/link-audit"));
const TOP = Number(opt("--top", "60")) | 0;

// Classes the platform (JDK, Minecraft, its libraries, the loader) provides. A mod never brings these,
// so a reference to one must resolve in the runtime even if some corpus jar happens to shade a copy.
const PLATFORM = [
	"java/", "javax/", "jdk/", "sun/", "com/sun/",
	"com/google/common/", "com/google/gson/", "com/google/thirdparty/",
	"it/unimi/dsi/fastutil/", "org/apache/commons/", "org/apache/logging/log4j/", "org/slf4j/",
	"io/netty/", "org/joml/", "org/lwjgl/", "net/minecraft/", "com/mojang/",
	"net/fabricmc/loader/", "net/fabricmc/api/", "org/spongepowered/asm/", "org/objectweb/asm/",
	"com/llamalad7/mixinextras/",
];
const isPlatform = (n) => PLATFORM.some((p) => n.startsWith(p));

// ---------------------------------------------------------------- zip and class-file reading
function readZip(u8) {
	const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
	let eocd = -1;
	for (let i = u8.length - 22; i >= Math.max(0, u8.length - 70000); i--) {
		if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
	}
	if (eocd < 0) throw new Error("no end of central directory");
	let cdOff = dv.getUint32(eocd + 16, true);
	let n = dv.getUint16(eocd + 10, true);
	if ((cdOff === 0xffffffff || n === 0xffff) && eocd >= 20 && dv.getUint32(eocd - 20, true) === 0x07064b50) {
		const z64 = Number(dv.getBigUint64(eocd - 12, true));
		n = Number(dv.getBigUint64(z64 + 32, true));
		cdOff = Number(dv.getBigUint64(z64 + 48, true));
	}
	const entries = [];
	let p = cdOff;
	for (let i = 0; i < n && p + 46 <= u8.length; i++) {
		const method = dv.getUint16(p + 10, true);
		let csize = dv.getUint32(p + 20, true);
		const nlen = dv.getUint16(p + 28, true), elen = dv.getUint16(p + 30, true), clen = dv.getUint16(p + 32, true);
		let lho = dv.getUint32(p + 42, true);
		const name = Buffer.from(u8.subarray(p + 46, p + 46 + nlen)).toString("utf8");
		if (csize === 0xffffffff || lho === 0xffffffff) {
			let q = p + 46 + nlen;
			const end = q + elen;
			while (q + 4 <= end) {
				const id = dv.getUint16(q, true), sz = dv.getUint16(q + 2, true);
				if (id === 1) {
					let r = q + 4;
					if (dv.getUint32(p + 24, true) === 0xffffffff) r += 8;
					if (csize === 0xffffffff) { csize = Number(dv.getBigUint64(r, true)); r += 8; }
					if (lho === 0xffffffff) lho = Number(dv.getBigUint64(r, true));
				}
				q += 4 + sz;
			}
		}
		entries.push({ name, method, csize, lho });
		p += 46 + nlen + elen + clen;
	}
	return {
		entries,
		read(e) {
			const l = e.lho;
			const nl = dv.getUint16(l + 26, true), el = dv.getUint16(l + 28, true);
			const data = u8.subarray(l + 30 + nl + el, l + 30 + nl + el + e.csize);
			return e.method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
		},
	};
}

function stripArray(n) {
	let s = n;
	while (s.charCodeAt(0) === 91) s = s.slice(1);
	if (s.charCodeAt(0) === 76 && s.endsWith(";")) s = s.slice(1, -1);
	return s.length > 1 ? s : null;
}

// Instruction lengths for the opcodes the walker steps over (switches and wide are handled inline).
const OP_LEN = new Uint8Array(256).fill(1);
OP_LEN[0x10] = 2; OP_LEN[0x11] = 3; OP_LEN[0x12] = 2; OP_LEN[0x13] = 3; OP_LEN[0x14] = 3;
for (let k = 0x15; k <= 0x19; k++) OP_LEN[k] = 2;
for (let k = 0x36; k <= 0x3a; k++) OP_LEN[k] = 2;
OP_LEN[0x84] = 3;
for (let k = 0x99; k <= 0xa8; k++) OP_LEN[k] = 3;
OP_LEN[0xa9] = 2;
for (let k = 0xb2; k <= 0xb8; k++) OP_LEN[k] = 3;
OP_LEN[0xb9] = 5; OP_LEN[0xba] = 5; OP_LEN[0xbb] = 3; OP_LEN[0xbc] = 2; OP_LEN[0xbd] = 3;
OP_LEN[0xc0] = 3; OP_LEN[0xc1] = 3; OP_LEN[0xc5] = 4; OP_LEN[0xc6] = 3; OP_LEN[0xc7] = 3; OP_LEN[0xc8] = 5; OP_LEN[0xc9] = 5;
// invokedynamic bootstraps the translator implements itself
const STD_BSM = new Set(["java/lang/invoke/LambdaMetafactory", "java/lang/invoke/StringConcatFactory", "java/lang/runtime/ObjectMethods", "java/lang/runtime/SwitchBootstraps", "java/lang/invoke/ConstantBootstraps"]);
// method-handle reference kinds -> link kind
const MH_KIND = [null, "F", "S", "F", "S", "v", "s", "p", "p", "i"];

// Link kinds: X super/interface, N new, K checkcast/instanceof/ldc class, A array element class,
// s invokestatic, v invokevirtual, i invokeinterface, p invokespecial, S static field, F instance field,
// B a bootstrap method the translator does not implement itself.
function scanClass(buf) {
	if (buf.length < 10 || buf.readUInt32BE(0) !== 0xcafebabe) return null;
	const count = buf.readUInt16BE(8);
	const tag = new Uint8Array(count), a = new Int32Array(count), b = new Int32Array(count);
	const utf = new Array(count);
	let o = 10;
	for (let i = 1; i < count; i++) {
		const t = buf[o++];
		tag[i] = t;
		switch (t) {
			case 1: { const len = buf.readUInt16BE(o); o += 2; utf[i] = buf.toString("utf8", o, o + len); o += len; break; }
			case 7: case 8: case 16: case 19: case 20: a[i] = buf.readUInt16BE(o); o += 2; break;
			case 3: case 4: o += 4; break;
			case 5: case 6: o += 8; i++; break;
			case 9: case 10: case 11: case 12: case 17: case 18: a[i] = buf.readUInt16BE(o); b[i] = buf.readUInt16BE(o + 2); o += 4; break;
			case 15: a[i] = buf[o]; b[i] = buf.readUInt16BE(o + 1); o += 3; break;
			default: return null;
		}
	}
	let p = o + 2;
	const thisIdx = buf.readUInt16BE(p); p += 2;
	const superIdx = buf.readUInt16BE(p); p += 2;
	const clsName = (idx) => (tag[idx] === 7 ? stripArray(utf[a[idx]] || "") : null);
	const name = clsName(thisIdx);
	const refs = new Set();
	const addCls = (k, idx) => { const n = clsName(idx); if (n && n !== name) refs.add(k + " " + n); };
	const memberOf = (idx) => {
		if (tag[idx] !== 9 && tag[idx] !== 10 && tag[idx] !== 11) return null;
		const owner = clsName(a[idx]), nt = b[idx];
		if (!owner || tag[nt] !== 12) return null;
		return [owner, utf[a[nt]], utf[b[nt]]];
	};
	const addMember = (k, idx) => { const m = memberOf(idx); if (m && m[0] !== name) refs.add(k + " " + m[0] + " " + m[1] + " " + m[2]); };
	const addHandle = (idx) => { if (tag[idx] === 15 && MH_KIND[a[idx]]) addMember(MH_KIND[a[idx]], b[idx]); };
	const ldcConst = (idx) => { if (tag[idx] === 7) addCls("K", idx); else if (tag[idx] === 15) addHandle(idx); };
	const walkCode = (c0, len) => {
		let pc = 0;
		while (pc < len) {
			const at = c0 + pc, op = buf[at];
			switch (op) {
				case 0xb2: case 0xb3: addMember("S", buf.readUInt16BE(at + 1)); break;
				case 0xb4: case 0xb5: addMember("F", buf.readUInt16BE(at + 1)); break;
				case 0xb6: addMember("v", buf.readUInt16BE(at + 1)); break;
				case 0xb7: addMember("p", buf.readUInt16BE(at + 1)); break;
				case 0xb8: addMember("s", buf.readUInt16BE(at + 1)); break;
				case 0xb9: addMember("i", buf.readUInt16BE(at + 1)); break;
				case 0xbb: addCls("N", buf.readUInt16BE(at + 1)); break;
				case 0xbd: case 0xc5: addCls("A", buf.readUInt16BE(at + 1)); break;
				case 0xc0: case 0xc1: addCls("K", buf.readUInt16BE(at + 1)); break;
				case 0x12: ldcConst(buf[at + 1]); break;
				case 0x13: ldcConst(buf.readUInt16BE(at + 1)); break;
				case 0xaa: { const q = (pc + 4) & ~3; const lo = buf.readInt32BE(c0 + q + 4), hi = buf.readInt32BE(c0 + q + 8); pc = q + 12 + (hi - lo + 1) * 4; continue; }
				case 0xab: { const q = (pc + 4) & ~3; const np = buf.readInt32BE(c0 + q + 4); pc = q + 8 + np * 8; continue; }
				case 0xc4: pc += buf[at + 1] === 0x84 ? 6 : 4; continue;
				default: break;
			}
			pc += OP_LEN[op];
		}
	};
	const eachAttr = (cb) => {
		const n = buf.readUInt16BE(p); p += 2;
		for (let k = 0; k < n; k++) {
			const an = utf[buf.readUInt16BE(p)], len = buf.readUInt32BE(p + 2), start = p + 6;
			if (cb) cb(an, start, len);
			p = start + len;
		}
	};
	if (superIdx) addCls("X", superIdx);
	const ic = buf.readUInt16BE(p); p += 2;
	for (let k = 0; k < ic; k++) { addCls("X", buf.readUInt16BE(p)); p += 2; }
	const fc = buf.readUInt16BE(p); p += 2;
	for (let k = 0; k < fc; k++) { p += 6; eachAttr(null); }
	const mc = buf.readUInt16BE(p); p += 2;
	for (let k = 0; k < mc; k++) {
		p += 6;
		eachAttr((an, start) => { if (an === "Code") walkCode(start + 8, buf.readUInt32BE(start + 4)); });
	}
	eachAttr((an, start) => {
		if (an !== "BootstrapMethods") return;
		let q = start;
		const n = buf.readUInt16BE(q); q += 2;
		for (let k = 0; k < n; k++) {
			const bsm = buf.readUInt16BE(q), na = buf.readUInt16BE(q + 2); q += 4;
			if (tag[bsm] === 15) {
				const m = memberOf(b[bsm]);
				if (m && !STD_BSM.has(m[0])) refs.add("B " + m[0] + " " + m[1] + " " + m[2]);
			}
			for (let x = 0; x < na; x++) { addHandle(buf.readUInt16BE(q)); q += 2; }
		}
	});
	return { name, refs };
}

// Nested jars the translator never loads (it provides these libraries itself); keep in step with
// SKIP_JIJ_PATTERNS in minecraft-web-jvm-translator.js.
const SKIP_JIJ = /^(?:netty|lwjgl|jna|scala-library|guava|fastutil|org\.ow2\.asm|asm-|sponge-mixin|mixinextras|log4j|slf4j|gson-2\.)/i;

// One top-level jar: every class it (and the nested jars the translator loads) defines and references.
function scanJar(bytes, depth, acc) {
	let z;
	try { z = readZip(bytes); } catch { acc.bad++; return; }
	for (const e of z.entries) {
		if (e.name.endsWith(".class") && !e.name.startsWith("META-INF/versions/")) {
			let c = null;
			try { c = scanClass(z.read(e)); } catch { c = null; }
			if (!c || !c.name) continue;
			acc.defined.add(c.name);
			for (const x of c.refs) acc.refs.add(x);
		} else if (e.name.endsWith(".jar") && depth < 3) {
			if (SKIP_JIJ.test(e.name.slice(e.name.lastIndexOf("/") + 1))) continue;
			try { scanJar(new Uint8Array(z.read(e)), depth + 1, acc); } catch { acc.bad++; }
		}
	}
}

// ---------------------------------------------------------------- corpus
const corpus = JSON.parse(fs.readFileSync(path.join(CORPUS, "corpus.json"), "utf8"));
const jarSlugs = new Map(); // sha1 -> Set(slug of the project that jar belongs to)
for (const t of Object.values(corpus.targets || {})) {
	for (const it of t.items || []) {
		if (!it.sha1) continue;
		if (!jarSlugs.has(it.sha1)) jarSlugs.set(it.sha1, new Set());
		jarSlugs.get(it.sha1).add(it.slug || t.slug);
	}
}
const jarDir = path.join(CORPUS, "jars");
const jarFiles = fs.readdirSync(jarDir).filter((f) => f.endsWith(".jar")).sort();
const t0 = Date.now();
const definedBy = new Map(); // class -> count of jars defining it
const scans = [];
let badJars = 0;
for (const f of jarFiles) {
	const acc = { defined: new Set(), refs: new Set(), bad: 0 };
	scanJar(new Uint8Array(fs.readFileSync(path.join(jarDir, f))), 0, acc);
	badJars += acc.bad ? 1 : 0;
	for (const d of acc.defined) definedBy.set(d, (definedBy.get(d) || 0) + 1);
	scans.push({ sha1: f.replace(/\.jar$/, ""), ...acc });
}
const scanMs = Date.now() - t0;

// ---------------------------------------------------------------- resolution
const sb = createClientSandbox();
const res = runIn(sb, () => {
	const rt = sb.T.getSharedRuntime();
	const clsStatus = new Map();
	const resolveCls = (n) => {
		let r = clsStatus.get(n);
		if (r) return r;
		let cls = null;
		try { cls = rt._resolveClassNoInit(n); } catch { cls = null; }
		r = { cls, status: !cls ? "missing" : cls.isStub ? "stub" : cls.isNative ? "native" : "loaded" };
		clsStatus.set(n, r);
		return r;
	};
	const audited = (owner, own) => rt.nativeClasses.has(owner) || (!own.has(owner) && isPlatform(owner));
	const stubHit = (hit) => !hit || (hit.owner && hit.owner.isStub) || (hit.fn && hit.fn.name === "trackedStubInvoker");
	const hasInstanceField = (cls, name) => {
		let c = cls, d = 0;
		while (c && d++ < 64) {
			const defs = c.instanceFieldDefs;
			if (Array.isArray(defs) && defs.some((f) => f && f.name === name)) return true;
			if (c.fieldDescriptors && Object.prototype.hasOwnProperty.call(c.fieldDescriptors, name)) return true;
			c = c.superName ? rt._resolveClassNoInit(c.superName) : null;
		}
		return false;
	};
	// Facade subclasses and implementors: a virtual call on a facade dispatches on the receiver's class, and the
	// receivers the bridge hands out are facade subclasses (ServerLevel for Level, ArrayList for List).
	let descendants = null;
	const descendantsOf = (owner) => {
		if (!descendants) {
			descendants = new Map();
			for (const n of rt.nativeClasses.keys()) {
				const seen = new Set();
				const stack = [n];
				while (stack.length) {
					const cn = stack.pop();
					if (!cn || seen.has(cn)) continue;
					seen.add(cn);
					const c = rt.nativeClasses.has(cn) ? rt._resolveClassNoInit(cn) : null;
					if (!c) continue;
					if (cn !== n) { if (!descendants.has(cn)) descendants.set(cn, []); descendants.get(cn).push(n); }
					if (c.superName) stack.push(c.superName);
					for (const i of c.interfaces || []) stack.push(i);
				}
			}
		}
		return descendants.get(owner) || [];
	};
	const cache = new Map();
	// -> "ok" | "class" (owner missing) | "member" | "soft" (cannot tell statically)
	const resolve = (ref) => {
		let r = cache.get(ref);
		if (r !== undefined) return r;
		const parts = ref.split(" ");
		const kind = parts[0], owner = parts[1];
		const oc = resolveCls(owner);
		if (kind === "X" || kind === "N") r = oc.status === "missing" || oc.status === "stub" ? "class" : "ok";
		else if (kind === "K" || kind === "A") r = oc.status === "missing" || oc.status === "stub" ? "soft" : "ok";
		else if (oc.status === "missing" || oc.status === "stub") r = "class";
		else {
			const cls = oc.cls, name = parts[2], desc = parts[3];
			try {
				if (kind === "S") r = rt._resolveStaticFieldOwner(owner, name, desc) ? "ok" : "member";
				else if (kind === "F") r = hasInstanceField(cls, name) ? "ok" : cls.isNative ? "soft" : "member";
				else {
					const rName = rt.resolveMemberAliasInHierarchy ? rt.resolveMemberAliasInHierarchy(owner, name, desc) : name;
					const look = (n) => {
						if (kind === "s" || kind === "B") return rt._lookupMethodHierarchy(cls, n, desc, false) || rt._lookupMethodHierarchy(cls, n, desc, true);
						if (kind === "p") return n === "<init>" ? rt._getCompiledOrNativeMethod(cls, "<init>", desc, null, null) : rt._lookupMethodHierarchy(cls, n, desc, true, null, null, true);
						return rt._lookupMethodHierarchy(cls, n, desc, true);
					};
					let hit = look(rName);
					if (!hit && rName !== name) hit = look(name);
					if (stubHit(hit) && (kind === "v" || kind === "i") && cls.isNative) {
						for (const dn of descendantsOf(owner)) {
							const dc = rt._resolveClassNoInit(dn);
							const dh = dc && (rt._lookupMethodHierarchy(dc, rName, desc, true) || (rName !== name ? rt._lookupMethodHierarchy(dc, name, desc, true) : null));
							if (!stubHit(dh)) { hit = dh; break; }
						}
					}
					if (!stubHit(hit)) r = "ok";
					else if (kind === "p" && name === "<init>" && cls.isNative) r = "soft";
					else if ((kind === "i" || kind === "v") && cls.isNative && cls.isInterface) r = "soft";
					else r = "member";
				}
			} catch {
				r = "member";
			}
		}
		cache.set(ref, r);
		return r;
	};
	const gapClasses = new Map(), gapMembers = new Map(), softRefs = new Map();
	const note = (m, k, sha) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(sha); };
	let refTotal = 0, refOk = 0;
	const perJar = [];
	for (const s of scans) {
		let jarRefs = 0, jarGaps = 0;
		const gapOwners = new Set();
		for (const ref of s.refs) {
			const owner = ref.split(" ", 2)[1];
			if (!audited(owner, s.defined)) continue;
			jarRefs++;
			const r = resolve(ref);
			if (r === "ok") continue;
			if (r === "soft") { note(softRefs, ref, s.sha1); continue; }
			jarGaps++;
			if (r === "class") { if (!gapOwners.has(owner)) { gapOwners.add(owner); note(gapClasses, owner, s.sha1); } continue; }
			note(gapMembers, ref, s.sha1);
		}
		refTotal += jarRefs;
		refOk += jarRefs - jarGaps;
		perJar.push({ sha1: s.sha1, slugs: [...(jarSlugs.get(s.sha1) || [])], refs: jarRefs, gaps: jarGaps });
	}
	return { gapClasses, gapMembers, softRefs, refTotal, refOk, perJar };
}, 1800000);

// ---------------------------------------------------------------- report
const slugsOf = (shas) => {
	const out = new Set();
	for (const s of shas) for (const sl of jarSlugs.get(s) || [s.slice(0, 10)]) out.add(sl);
	return [...out].sort();
};
const groupOf = (n) => {
	for (const p of ["java/", "javax/", "com/google/common/", "com/google/gson/", "it/unimi/dsi/fastutil/", "org/apache/", "org/slf4j/", "io/netty/", "org/joml/", "net/minecraft/", "com/mojang/", "net/fabricmc/"]) {
		if (n.startsWith(p)) return p;
	}
	return "other";
};
const rank = (m) => [...m.entries()].map(([k, v]) => ({ k, mods: slugsOf(v) })).sort((x, y) => y.mods.length - x.mods.length || (x.k < y.k ? -1 : 1));
const classes = rank(res.gapClasses);
const members = rank(res.gapMembers);
const soft = rank(res.softRefs);
const byGroup = {};
for (const c of classes) { const g = groupOf(c.k); byGroup[g] = byGroup[g] || { classes: 0, members: 0 }; byGroup[g].classes++; }
for (const m of members) { const g = groupOf(m.k.split(" ")[1]); byGroup[g] = byGroup[g] || { classes: 0, members: 0 }; byGroup[g].members++; }
const cleanJars = res.perJar.filter((j) => j.gaps === 0).length;
const lines = [];
lines.push(`LINK_AUDIT: ${res.refOk}/${res.refTotal} external references resolve (${(100 * res.refOk / Math.max(1, res.refTotal)).toFixed(3)}%), ${cleanJars}/${res.perJar.length} jars link cleanly; scan ${scanMs} ms, ${badJars} unreadable jars`);
lines.push(`gaps: ${classes.length} classes, ${members.length} members; ${soft.length} references only checkable at run time (facade interfaces, casts, facade constructors and fields)`);
lines.push("by group: " + Object.entries(byGroup).sort((a, b) => (b[1].classes + b[1].members) - (a[1].classes + a[1].members)).map(([g, v]) => `${g} ${v.classes}c/${v.members}m`).join(", "));
lines.push("", "== missing classes (by mods referencing)");
for (const c of classes.slice(0, TOP)) lines.push(`${String(c.mods.length).padStart(4)} ${c.k}  [${c.mods.slice(0, 6).join(", ")}${c.mods.length > 6 ? ", ..." : ""}]`);
lines.push("", "== missing members (by mods referencing)");
for (const m of members.slice(0, TOP * 2)) lines.push(`${String(m.mods.length).padStart(4)} ${m.k}  [${m.mods.slice(0, 5).join(", ")}${m.mods.length > 5 ? ", ..." : ""}]`);
lines.push("", "== checked only at run time");
for (const m of soft.slice(0, TOP)) lines.push(`${String(m.mods.length).padStart(4)} ${m.k}`);
fs.mkdirSync(OUT, { recursive: true });
fs.writeFileSync(path.join(OUT, "summary.txt"), lines.join("\n") + "\n");
fs.writeFileSync(path.join(OUT, "gaps.json"), JSON.stringify({ classes, members, soft, perJar: res.perJar }, null, 1));
console.log(lines.slice(0, 3).join("\n"));
console.log("report: " + path.join(OUT, "summary.txt"));
