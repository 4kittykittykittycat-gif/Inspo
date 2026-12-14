#!/usr/bin/env node
// Regenerates scripts/mc_class_pack_shadow.txt: vanilla classes the JS bridge facades whose real class
// has public or protected static members the facade lacks. Also writes scripts/mc_class_pack_shadow_instance.txt:
// the other facaded classes whose real class declares instance methods (with a body) that the facade chain
// lacks. The translator runs such a method from the copy on the facade object, never the copy's static
// initializer, so enums, registering classes and large classes qualify there. The class pack carries those classes so the
// mod translator can load a renamed copy and take the missing member from it (getShadowClass in
// minecraft-web-jvm-translator.js). Left out:
//   - enums: a copy would mint a second set of constants
//   - classes whose static initializer registers content (register*, bootstrap*, defineId): a copy
//     would register it twice
//   - compile-time constant fields: javac inlines them into mod code
//   - classes over 48 KB: the engine's core classes, where a missing static is a facade bug to fix
//   - com/mojang/blaze3d: real statics there assert the render thread or call GLFW and GL
//
//   node scripts/mc_class_pack_shadow.mjs --jar <.minecraft>/versions/26.3/26.3.jar
import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath, pathToFileURL } from "node:url";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const OUT = path.join(HERE, "mc_class_pack_shadow.txt");
const OUT_INSTANCE = path.join(HERE, "mc_class_pack_shadow_instance.txt");
const MAX_BYTES = 48 * 1024;
const REGISTERING = /\.(register\w*|bootstrap\w*|createAndRegister\w*|defineId)$/;
const EXCLUDE_PREFIXES = ["com/mojang/blaze3d/"];
const ACC_PUBLIC_OR_PROTECTED = 0x0005, ACC_PRIVATE = 0x0002, ACC_STATIC = 0x0008, ACC_SYNTHETIC = 0x1000, ACC_ENUM = 0x4000;

function arg(name) {
	const i = process.argv.indexOf(name);
	return i >= 0 ? process.argv[i + 1] : null;
}
const jarPath = arg("--jar");
if (!jarPath) {
	console.error("usage: node scripts/mc_class_pack_shadow.mjs --jar <client jar>");
	process.exit(2);
}

function readZip(file) {
	const buf = fs.readFileSync(file);
	let eocd = buf.length - 22;
	while (eocd >= 0 && buf.readUInt32LE(eocd) !== 0x06054b50) eocd--;
	if (eocd < 0) throw new Error("not a zip: " + file);
	const count = buf.readUInt16LE(eocd + 10);
	let p = buf.readUInt32LE(eocd + 16);
	const entries = new Map();
	for (let i = 0; i < count; i++) {
		const method = buf.readUInt16LE(p + 10), csize = buf.readUInt32LE(p + 20);
		const nlen = buf.readUInt16LE(p + 28), elen = buf.readUInt16LE(p + 30), clen = buf.readUInt16LE(p + 32);
		const off = buf.readUInt32LE(p + 42);
		entries.set(buf.toString("utf8", p + 46, p + 46 + nlen), { method, csize, off });
		p += 46 + nlen + elen + clen;
	}
	return {
		entries,
		read(e) {
			const n = buf.readUInt16LE(e.off + 26), x = buf.readUInt16LE(e.off + 28);
			const data = buf.subarray(e.off + 30 + n + x, e.off + 30 + n + x + e.csize);
			return e.method === 0 ? Buffer.from(data) : zlib.inflateRawSync(data);
		},
	};
}

// Access flags, accessible static members, and the calls <clinit> makes.
function parseClass(b) {
	const cpCount = b.readUInt16BE(8);
	const utf8 = [], cls = [], nat = [], ref = [];
	let pos = 10;
	for (let k = 1; k < cpCount; k++) {
		const tag = b[pos];
		if (tag === 1) { const l = b.readUInt16BE(pos + 1); utf8[k] = b.toString("utf8", pos + 3, pos + 3 + l); pos += 3 + l; }
		else if (tag === 7) { cls[k] = b.readUInt16BE(pos + 1); pos += 3; }
		else if (tag === 12) { nat[k] = [b.readUInt16BE(pos + 1), b.readUInt16BE(pos + 3)]; pos += 5; }
		else if (tag === 9 || tag === 10 || tag === 11) { ref[k] = [b.readUInt16BE(pos + 1), b.readUInt16BE(pos + 3)]; pos += 5; }
		else if (tag === 3 || tag === 4 || tag === 17 || tag === 18) pos += 5;
		else if (tag === 5 || tag === 6) { pos += 9; k++; }
		else if (tag === 8 || tag === 16 || tag === 19 || tag === 20) pos += 3;
		else if (tag === 15) pos += 4;
		else throw new Error("bad constant pool tag " + tag);
	}
	const access = b.readUInt16BE(pos);
	pos += 6;
	pos += 2 + 2 * b.readUInt16BE(pos);
	const fields = [], methods = [], clinitCalls = [], instanceMethods = [];
	const fieldCount = b.readUInt16BE(pos);
	pos += 2;
	for (let i = 0; i < fieldCount; i++) {
		const fa = b.readUInt16BE(pos), fn = utf8[b.readUInt16BE(pos + 2)];
		pos += 6;
		let constant = false;
		const ac = b.readUInt16BE(pos);
		pos += 2;
		for (let a = 0; a < ac; a++) {
			if (utf8[b.readUInt16BE(pos)] === "ConstantValue") constant = true;
			pos += 6 + b.readUInt32BE(pos + 2);
		}
		if ((fa & ACC_STATIC) && (fa & ACC_PUBLIC_OR_PROTECTED) && !(fa & ACC_SYNTHETIC) && !constant) fields.push(fn);
	}
	const methodCount = b.readUInt16BE(pos);
	pos += 2;
	for (let i = 0; i < methodCount; i++) {
		const ma = b.readUInt16BE(pos), mn = utf8[b.readUInt16BE(pos + 2)], md = utf8[b.readUInt16BE(pos + 4)];
		pos += 6;
		if ((ma & ACC_STATIC) && (ma & ACC_PUBLIC_OR_PROTECTED) && !(ma & ACC_SYNTHETIC) && mn !== "<clinit>") methods.push([mn, md]);
		const ac = b.readUInt16BE(pos);
		pos += 2;
		for (let a = 0; a < ac; a++) {
			const len = b.readUInt32BE(pos + 2);
			if (!(ma & ACC_STATIC) && !(ma & ACC_PRIVATE) && !(ma & ACC_SYNTHETIC) && mn !== "<init>" && utf8[b.readUInt16BE(pos)] === "Code") instanceMethods.push([mn, md]);
			if (mn === "<clinit>" && utf8[b.readUInt16BE(pos)] === "Code") {
				const code = b.subarray(pos + 14, pos + 14 + b.readUInt32BE(pos + 10));
				// every invoke* operand; a byte that only looks like an opcode can add a call, never hide one
				for (let c = 0; c + 2 < code.length; c++) {
					const op = code[c];
					if (op !== 0xb6 && op !== 0xb7 && op !== 0xb8 && op !== 0xb9) continue;
					const r = ref[code.readUInt16BE(c + 1)];
					const n = r && nat[r[1]];
					if (n && utf8[cls[r[0]]]) clinitCalls.push(utf8[cls[r[0]]] + "." + utf8[n[0]]);
				}
			}
			pos += 6 + len;
		}
	}
	return { access, fields, methods, clinitCalls, instanceMethods };
}

const H = await import(pathToFileURL(path.join(HERE, "mod_parity_harness.mjs")).href);
const sb = H.createClientSandbox();
const rt = sb.rt || sb.ctx.EaglerJvmTranslator.getSharedRuntime();
const jar = readZip(jarPath);
// Facades the bridge builds on first use (most item and block subclasses, many enums) are not in
// nativeClasses until something asks for them; materialize every vanilla class's facade first so
// those are checked too.
const bctx = rt.__bridgeCtx;
if (bctx && typeof bctx._materializeLazyMc === "function") {
	for (const entry of jar.entries.keys()) {
		if (!entry.endsWith(".class")) continue;
		const cn = entry.slice(0, -6);
		if (!cn.startsWith("net/minecraft/") || rt.nativeClasses.has(cn)) continue;
		try { bctx._materializeLazyMc(cn); } catch { /* a facade that cannot build stays absent */ }
		// Facades a lazy resolver builds on first lookup (the bridge's per-class resolver chain);
		// _classExists asks those resolvers without loading the pack's copy.
		if (!rt.nativeClasses.has(cn) && typeof rt._classExists === "function") {
			try { rt._classExists(cn); } catch { /* stays absent */ }
		}
	}
}
// An instance method resolves on the facade chain by name+descriptor or bare name.
function facadeChainHas(nc, mn, md) {
	const seen = new Set();
	const stack = [nc];
	while (stack.length) {
		const c = stack.pop();
		if (!c || seen.has(c.name)) continue;
		seen.add(c.name);
		const m = c.methods || {};
		if ((mn + md) in m || mn in m) return true;
		if (c.superName && c.superName !== "java/lang/Object") stack.push(rt.nativeClasses.get(c.superName));
		for (const it of c.interfaces || []) stack.push(rt.nativeClasses.get(it));
	}
	return false;
}
const picked = [];
const instancePicked = [];
let instanceBytes = 0;
const counts = { facaded: 0, enum: 0, registering: 0, large: 0, complete: 0 };
for (const [name, nc] of rt.nativeClasses) {
	if (!(name.startsWith("net/minecraft/") || name.startsWith("com/mojang/")) || name.includes("$$")) continue;
	if (EXCLUDE_PREFIXES.some((x) => name.startsWith(x))) continue;
	const entry = jar.entries.get(name + ".class");
	if (!entry || !nc || nc.isStub) continue;
	counts.facaded++;
	const bytes = jar.read(entry);
	const info = parseClass(bytes);
	const lacksInstance = info.instanceMethods.some(([mn, md]) => !facadeChainHas(nc, mn, md));
	const instanceOnly = () => { if (lacksInstance) { instancePicked.push(name); instanceBytes += bytes.length; } };
	if (bytes.length > MAX_BYTES) { counts.large++; instanceOnly(); continue; }
	if (info.access & ACC_ENUM) { counts.enum++; instanceOnly(); continue; }
	if (info.clinitCalls.some((c) => REGISTERING.test(c))) { counts.registering++; instanceOnly(); continue; }
	const sm = nc.staticMethods || {}, sf = nc.staticFields || {};
	const lacksMethod = info.methods.some(([mn, md]) => !((mn + md) in sm) && !(mn in sm));
	const lacksField = info.fields.some((fn) => !(fn in sf));
	if (!lacksMethod && !lacksField) { counts.complete++; instanceOnly(); continue; }
	picked.push(name);
}
instancePicked.sort();
fs.writeFileSync(OUT_INSTANCE, [
	"# Facaded vanilla classes (not in mc_class_pack_shadow.txt) whose real class declares instance methods the",
	"# facade lacks: the translator runs a missing method from a renamed copy, with the copy's static fields read",
	"# from the facade and its static initializer never run. Generated by scripts/mc_class_pack_shadow.mjs.",
].concat(instancePicked).join("\n") + "\n");
console.log("instance-method copies: %d classes, %s MB uncompressed -> %s", instancePicked.length,
	(instanceBytes / 1e6).toFixed(2), path.relative(process.cwd(), OUT_INSTANCE));
picked.sort();
const header = [
	"# Vanilla classes the bridge facades whose public static members a facade lacks: the translator",
	"# loads a renamed copy for a missing member only. Generated by scripts/mc_class_pack_shadow.mjs.",
];
fs.writeFileSync(OUT, header.concat(picked).join("\n") + "\n");
console.log("facaded vanilla classes in the jar: %d (enum %d, registering %d, over 48 KB %d, nothing missing %d)",
	counts.facaded, counts.enum, counts.registering, counts.large, counts.complete);
console.log("wrote %d class names to %s", picked.length, path.relative(process.cwd(), OUT));
