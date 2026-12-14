// Live mod check: real engine + real jars in an isolated headless Chrome profile.
// node scripts/mod_engine/live_check.mjs --url http://localhost:8264/ --slugs a,b --out <dir> [--name run1]
import { spawn } from "node:child_process";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync, existsSync, copyFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";

import {loaderEvidence} from "./loader_evidence.mjs";
import {travelTarget, sampleTerrain} from "./travel.mjs";

const args = process.argv.slice(2);
const opt = (n, d) => { const i = args.indexOf("--" + n); return i < 0 ? d : args[i + 1]; };
const url = opt("url", "http://localhost:8264/");
const repo = resolve(opt("repo", "."));
const outDir = resolve(opt("out", "live-out"));
const runName = opt("name", "run");
const slugs = String(opt("slugs", "")).split(",").map((s) => s.trim()).filter(Boolean);
const scratch = resolve(opt("scratch", outDir));
const settle = Number(opt("settle", "12")) * 1000;
const play = args.includes("--play");
const interact = play || args.includes("--interact");
if (!Number.isFinite(settle) || settle < 0) throw new Error("Invalid --settle time");
const chromePath = opt("chrome", process.env.CHROME_PATH || (process.platform === "win32"
    ? "C:/Program Files/Google/Chrome/Application/chrome.exe" : "chromium"));
if (!slugs.length || !/^[a-zA-Z0-9_.-]+$/.test(runName)) throw new Error("Supply --slugs and a simple run name");
if (!["localhost", "127.0.0.1", "[::1]"].includes(new URL(url).hostname)) throw new Error("Use a local test server");

mkdirSync(outDir, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const corpus = slugs.every(s => s.endsWith(".jar")) ? { targets: {} }
	: JSON.parse(readFileSync(join(repo, "build/mod-corpus/corpus.json"), "utf8"));
const bySlug = new Map(Object.values(corpus.targets).filter((t) => t && t.items && t.items.length).map((t) => [t.slug, t]));
const jars = []; const seenJar = new Set();
const jarDir = join(scratch, "named-jars", runName); mkdirSync(jarDir, { recursive: true });
for (const s of slugs) {
	if (s.endsWith(".jar")) { if (!existsSync(s)) { console.error("missing jar " + s); process.exit(2); } if (!seenJar.has(s)) { seenJar.add(s); jars.push(resolve(s)); } continue; }
	const t = bySlug.get(s);
	if (!t) { console.error("no corpus entry: " + s); process.exit(2); }
	for (const it of t.items) {
		const src = join(repo, "build/mod-corpus/jars", it.sha1 + ".jar");
		if (!existsSync(src)) { console.error("missing jar " + src); process.exit(2); }
		if (!it.filename || /[\\/]/.test(it.filename)) throw new Error("Unexpected jar name");
        const p = join(jarDir, it.filename);
		copyFileSync(src, p);
		if (!seenJar.has(it.filename)) { seenJar.add(it.filename); jars.push(p); }
	}
}

const log = []; const errors = []; const t0 = Date.now();
const profile = mkdtempSync(join(scratch, "chrome-live-"));
const chrome = spawn(chromePath, [`--user-data-dir=${profile}`, "--remote-debugging-port=0", "--headless=new",
	"--no-first-run", "--no-default-browser-check", "--disable-extensions", "--mute-audio", "--window-size=1024,900",
	...(process.env.CHROME_FLAGS || "").split(" ").filter(Boolean), "--disable-background-timer-throttling", "--disable-renderer-backgrounding", "--disable-backgrounding-occluded-windows", "about:blank"], { stdio: "ignore" });
const result = { name: runName, slugs, jars: jars.length, phases: {}, ok: false, finished: false };
result.check = {url, build:opt("build", ""), settle:settle / 1000, interact, play};
// What there is so far goes to disk now and then: a run that is stopped from outside leaves its log.
const flush = setInterval(() => { try { writeFileSync(join(outDir, runName + ".log"), log.join("\n")); writeFileSync(join(outDir, runName + ".json"), JSON.stringify(result, null, 1)); } catch { /* next time */ } }, 15000);
let code = 1;
let closeBrowser;
let captureFailure;
let launchError;
chrome.once("error", err => { launchError = err; });
try {
	let version = null;
    const portFile = join(profile, "DevToolsActivePort");
	for (let i = 0; i < 100 && !version; i++) { await sleep(150); if (launchError) throw launchError; try {
        const port = Number(readFileSync(portFile, "utf8").split("\n")[0]);
        version = await (await fetch(`http://127.0.0.1:${port}/json/version`)).json(); } catch { /* starting */ } }
	if (!version) { throw new Error("Chrome did not open its debugging port"); }
	const ws = new WebSocket(version.webSocketDebuggerUrl);
	await new Promise((ok, no) => { ws.addEventListener("open", ok); ws.addEventListener("error", no); });
	let next = 1; const pending = new Map(); const workers = new Map();
	ws.addEventListener("message", (ev) => {
		const m = JSON.parse(ev.data);
		if (m.id && pending.has(m.id)) { const p = pending.get(m.id); pending.delete(m.id); if (m.error) { p.reject(new Error(m.error.message)); } else { p.resolve(m.result); } return; }
		if (m.method === "Target.attachedToTarget" && m.params.targetInfo.type === "worker") {
			// dedicated workers hold the integrated server: its log is where data pack and mod errors land
			workers.set(m.params.sessionId, m.params.targetInfo.url.slice(-40));
			const id = next++; pending.set(id, { resolve() {}, reject() {} }); ws.send(JSON.stringify({ id, method: "Runtime.enable", sessionId: m.params.sessionId }));
			return;
		}
		if (m.method === "Target.detachedFromTarget") workers.delete(m.params.sessionId);
		if (m.method === "Target.detachedFromTarget" || m.method === "Inspector.targetCrashed" || m.method === "Target.targetCrashed") { log.push(`${((Date.now() - t0) / 1000).toFixed(1)} [gone] ${m.method} ${workers.get(m.params.sessionId || m.sessionId) || ""}`); return; }
		// A dialog of the page (leave site?, alert) is noted and accepted, as a player would.
		if (m.method === "Page.javascriptDialogOpening") {
			log.push(`${((Date.now() - t0) / 1000).toFixed(1)} [dialog] ${m.params.type}: ${String(m.params.message).slice(0, 200)}`);
			const id = next++; pending.set(id, { resolve() {}, reject() {} }); ws.send(JSON.stringify({ id, method: "Page.handleJavaScriptDialog", params: { accept: true }, sessionId: m.sessionId }));
			return;
		}
		if (m.method === "Runtime.consoleAPICalled") {
			const text = (workers.has(m.sessionId) ? "{W} " : "") + m.params.args.map((a) => a.value !== undefined ? String(a.value) : (a.description || "")).join(" ");
			log.push(`${((Date.now() - t0) / 1000).toFixed(1)} [${m.params.type}] ${text}`);
			if (m.params.type === "error" || /\[ERROR\]|\[FATAL\]/.test(text)) { errors.push(text); }
		} else if (m.method === "Runtime.exceptionThrown") {
			const d = m.params.exceptionDetails; const text = "UNCAUGHT " + (d.exception && d.exception.description || d.text);
			log.push(`${((Date.now() - t0) / 1000).toFixed(1)} [uncaught] ${text}`); errors.push(text);
		}
	});
	ws.addEventListener("close", () => {
		for (const p of pending.values()) p.reject(new Error("Chrome connection closed"));
		pending.clear();
	});
	const raw = (method, params = {}, sessionId) => new Promise((ok, no) => {
		if (ws.readyState !== WebSocket.OPEN) return no(new Error("Chrome connection closed"));
		const id = next++;
		const timer = setTimeout(() => {
			pending.delete(id);
			no(new Error("Timeout in " + method));
		}, method === "Browser.close" ? 2000 : 90000);
		pending.set(id, {
			resolve(value) { clearTimeout(timer); ok(value); },
			reject(err) { clearTimeout(timer); no(err); }
		});
		ws.send(JSON.stringify({ id, method, params, sessionId }));
	});
	closeBrowser = () => raw("Browser.close");
	const target = (await raw("Target.getTargets")).targetInfos.find((t) => t.type === "page");
	const { sessionId } = await raw("Target.attachToTarget", { targetId: target.targetId, flatten: true });
	const send = (m, p) => raw(m, p, sessionId);
	await send("Target.setAutoAttach", { autoAttach: true, waitForDebuggerOnStart: false, flatten: true });
	await send("Runtime.enable"); await send("Page.enable"); await send("DOM.enable");
	// The page handles a dying worker quietly; the test wants to know why.
	await send("Page.addScriptToEvaluateOnNewDocument", { source: "(function(){var W=window.Worker;window.Worker=function(u,o){var w=o===undefined?new W(u):new W(u,o);w.addEventListener('error',function(e){console.error('WORKER DIED '+String(u).slice(-40)+': '+e.message+' '+(e.filename||'')+':'+e.lineno+':'+e.colno);});return w;};window.Worker.prototype=W.prototype;})();" });
	await send("Emulation.setDeviceMetricsOverride", { width: 1024, height: 768, deviceScaleFactor: 1, mobile: false });
	await send("Emulation.setFocusEmulationEnabled", { enabled: true });
	const ev = async (expression) => {
		const r = await send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
		if (r.exceptionDetails) { throw new Error("eval: " + (r.exceptionDetails.exception && r.exceptionDetails.exception.description || r.exceptionDetails.text)); }
		return r.result.value;
	};
	const shot = async (name) => { const r = await send("Page.captureScreenshot", { format: "jpeg", quality: 80 }); writeFileSync(join(outDir, `${runName}-${name}.jpg`), Buffer.from(r.data, "base64")); };
	captureFailure = () => shot("failure");
	const captureLoaders = async () => {
		result.clientLoader = await ev("(" + loaderEvidence + ")(EaglerJvmTranslator.getSharedRuntime())");
		for (const session of [...workers.keys()].reverse()) {
			let snapshot;
			try {
				snapshot = await raw("Runtime.evaluate", {returnByValue:true,
					expression:"globalThis.__minecraftEngineSite?.side === 'server' ? (" + loaderEvidence +
						")(globalThis.__minecraftEngineSite.engine?.runtime) : null"}, session);
			} catch (e) {
				if (!workers.has(session) || /Session with given id not found/.test(e.message)) continue;
				throw e;
			}
			if (snapshot.exceptionDetails) throw Error("Server evidence failed: " + snapshot.exceptionDetails.text);
			if (snapshot.result.value) {
				result.serverLoader = snapshot.result.value;
				return;
			}
		}
	};
	const waitLog = async (re, ms, what, from = 0) => {
		const end = Date.now() + ms;
		for (;;) {
			while (from < log.length) {
				const line = log[from++];
				if (/worker did not reach READY|the mods failed to start|Minecraft construction failed/i.test(line))
					throw new Error(line.slice(0, 400));
				if (re.test(line)) return from - 1;
			}
			if (Date.now() > end) throw new Error("timeout waiting for " + what);
			await sleep(200);
		}
	};
	const waitEv = async (expr, ms, what, from = log.length) => {
		const end = Date.now() + ms;
		for (;;) {
			while (from < log.length) {
				const line = log[from++];
				if (/worker server failed|world open failed|Client disconnected with reason|screen=DisconnectedScreen/.test(line))
					throw new Error(line.slice(0, 400));
			}
			let v;
			try { v = await ev(expr); } catch { /* a navigation can replace the context */ }
			if (v) return v;
			if (Date.now() > end) throw new Error("timeout waiting for " + what);
			await sleep(250);
		}
	};
	const move = (x, y) => send("Input.dispatchMouseEvent", { type: "mouseMoved", x, y });
	const key = async (key, code, windowsVirtualKeyCode) => {
		for (const type of ["rawKeyDown", "keyUp"]) {
			await send("Input.dispatchKeyEvent", { type, key, code, windowsVirtualKeyCode });
			await sleep(75);
		}
	};
	const click = async (x, y) => {
		await move(x, y);
		await sleep(250);
		for (const type of ["mousePressed", "mouseReleased"]) {
			await send("Input.dispatchMouseEvent", { type, x, y, button: "left", clickCount: 1 });
			await sleep(60);
		}
	};
	const SCREEN = "(() => { const s = window.EaglerMods && EaglerMods.getState ? EaglerMods.getState() : null; return s ? String(s.screenName || s.screen || '') : null; })()";
	const phase = (n, t) => { result.phases[n] = Math.round(Date.now() - t); };

	// The jars go straight into the page's storage, where the game keeps them.
	let t = Date.now();
	await send("Page.navigate", { url: new URL("webcraft-version.json", url).href });
	await waitEv(`location.origin === ${JSON.stringify(new URL(url).origin)} && !!document.body`, 15000, "test origin");
	if (jars.length) {
		await ev(`(() => { const i = document.createElement("input"); i.type = "file"; i.multiple = true; i.id = "f"; document.body.appendChild(i); return 1; })()`);
		const doc = await send("DOM.getDocument", { depth: 0 });
		const node = await send("DOM.querySelector", { nodeId: doc.root.nodeId, selector: "#f" });
		await send("DOM.setFileInputFiles", { nodeId: node.nodeId, files: jars });
		const stored = await ev(`(async () => { const db = await new Promise((ok, bad) => { const r = indexedDB.open("minecraft_web263", 1); r.onupgradeneeded = () => r.result.createObjectStore("files"); r.onsuccess = () => ok(r.result); r.onerror = () => bad(r.error); });
			const files = []; for (const f of document.getElementById("f").files) files.push([f.name, await f.arrayBuffer()]);
			const tx = db.transaction("files", "readwrite"), os = tx.objectStore("files"); for (const [n, b] of files) os.put(b, "/config/mods/" + n);
			await new Promise((ok, bad) => { tx.oncomplete = ok; tx.onerror = () => bad(tx.error); }); db.close(); return files.length; })()`);
		log.push("0.0 [driver] stored " + stored + " jars");
	}
	// What the game itself notes once Java mods are switched on: the real page starts the mod engine on it.
	await ev(`localStorage.setItem("minecraft.webmods.hasJavaMods", "1")`);
    t = Date.now();
    await send("Page.navigate", { url });
	await waitLog(/ screen=TitleScreen overlay=- /, Number(process.env.TITLE_MS || 240000), "title screen");
	phase("boot", t);
	// With mods the server's worker is ready a while after the title screen.
	await waitLog(/worker READY/, Number(process.env.TITLE_MS || 240000), "the server worker");
	phase("serverReady", t);
	await sleep(3000);
	result.diagnostics = JSON.parse(await ev("JSON.stringify(EaglerMods.getDiagnostics ? EaglerMods.getDiagnostics() : null)") || "null");
	await shot("title");
	// 4. create a world (mods are on by default for a new world)
	t = Date.now();
	await click(512, 366); await sleep(3000);
	let sc = await ev(SCREEN);
	if (/SelectWorld/i.test(sc || "")) { await click(660, 690); await sleep(3000); sc = await ev(SCREEN); }
	await waitEv(`/CreateWorld/i.test(${SCREEN} || '')`, 60000, "Create World screen (now: " + sc + ")");
	await click(512, 420); await sleep(600); // Allow Commands: ON
	await shot("create");
	const worldMark = log.length;
	await click(275, 719);
	const inWorld = `(() => { const s = EaglerMods.getState(); return !!(s && s.inWorld && s.player && !(s.screenName || s.screen)); })()`;
	await waitEv(inWorld, +(process.env.WORLD_MS || 240000), "in-world", worldMark);
	phase("enterWorld", t);
	result.enteredWorld = true;
	await sleep(settle);
	await captureLoaders();
	if (!await ev(inWorld)) throw new Error("Left world during the settling period");
	await shot("world");

	// 5. what the game registered for the mods' namespaces
	if (interact) {
		t = Date.now();
		const steps = result.interactions = {};
		const registry = kind => ev(`String(EaglerMods.getRegistryIds(${JSON.stringify(kind)}) || "").split(",").filter(
			x => !x.startsWith("minecraft:") && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(x)).sort()`);
		const ids = await registry("item");
		const blocks = new Set(await registry("block"));
		const biomes = await registry("biome");
		steps.biomes = {count:biomes.length, sample:biomes.slice(0,12)};
		steps.modBlocks = blocks.size;
		steps.modItems = ids.length;
		steps.item = ids.find(id => blocks.has(id)) || ids[0] || "minecraft:oak_planks";
		const chat = cmd => ev("EaglerMods.sendChat(" + JSON.stringify(cmd) + ")");
		// Check the integrated server's inventory. A command submitted to chat is
		// not evidence that its item was registered or arrived on the server.
		await chat("/give @s " + steps.item + " 1");
		await sleep(350);
		const mark = log.length;
		await chat("/execute if items entity @s container.* " + steps.item);
		const response = await waitLog(/Test passed|Test failed/, 15000, "inventory check", mark);
		steps.received = /Test passed/.test(log[response]);
		if (!steps.received) throw Error("Server did not find " + steps.item + " in inventory");
		await key("e", "KeyE", 69);
		await waitEv(`/Inventory/i.test(${SCREEN} || "")`, 12000, "inventory screen");
		steps.screen = await ev(SCREEN);
		await sleep(650);
		await shot("inventory");
		await key("Escape", "Escape", 27);
		await waitEv(inWorld, 12000, "return from inventory");
		steps.returned = true;
		if (play) {
			const ask = async (condition, timeout = 20000) => {
				const mark = log.length;
				await chat("/execute if " + condition);
				const response = await waitLog(/\[CHAT\] Test (passed|failed)/, timeout, condition, mark);
				return log[response].includes("Test passed");
			};
			const press = async (button, hold) => {
				for (const type of ["mousePressed","mouseReleased"]) {
					await send("Input.dispatchMouseEvent", {type, x:512, y:384, button, clickCount:1,
						buttons:type === "mouseReleased" ? 0 : button === "left" ? 1 : 2});
					await sleep(type === "mousePressed" ? hold : 800);
				}
			};
			// Travel to a fresh chunk in this disposable world, wait for the
			// client and server to agree on the position, then use real mouse input.
			const [x,z] = await ev("(() => { const p = EaglerMods.getState().player; return [Math.floor(p.x) + 768, Math.floor(p.z) + 768]; })()");
			const y = 220;
			if (![x,z].every(Number.isInteger)) throw Error("Missing player position");
			await chat("/gamemode creative");
			await sleep(450);
			const target = travelTarget(x,y,z);
			const look = pitch => chat(target.teleport(pitch));
			const travelStart = Date.now();
			steps.destination = [x,y,z];
			await look(-90);
			await waitEv(target.arrived, 60000, "arrival in new terrain");
			for (let retry=0;retry<15;retry++) {
				if (await ask(`loaded ${x} ${y} ${z}`, 150000)) { steps.loaded = [x,y,z]; break; }
				await sleep(600);
			}
			if (!steps.loaded) throw Error("Server did not load the destination chunk");
			phase("travel", travelStart);
			// Query generated terrain through the same public Java methods used
			// by mods, then check a sample against the integrated server.
			if (biomes.length) {
				const until = Date.now()+60000;
				let terrain;
				do {
					terrain = await ev("(" + sampleTerrain + ")(" + x + "," + z + ")");
					if (!steps.initialTerrain) steps.initialTerrain = terrain;
					if (!terrain.pending) break;
					await sleep(800);
				} while (Date.now() < until);
				steps.observed = terrain.observed;
				steps.biomeSamples = terrain.samples;
				steps.unloadedSamples = terrain.pending;
				if (!terrain.samples) throw Error("Client did not receive the destination terrain");
				const sample = steps.observed.find(([name]) => biomes.includes(name)) || steps.observed[0];
				if (!sample || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(sample[0])) throw Error("No biome at destination");
				steps.checkedBiome = sample;
				steps.checkedModdedBiome = biomes.includes(sample[0]);
				steps.biomeMatches = await ask("biome " + sample[1].join(" ") + " " + sample[0]);
				if (!steps.biomeMatches) throw Error("Client and server biome checks disagreed");
			}
			await chat(`/fill ${x-3} ${y-1} ${z-3} ${x+3} ${y-1} ${z+3} minecraft:smooth_stone`);
			await chat(`/fill ${x-2} ${y} ${z-2} ${x+2} ${y+3} ${z+2} minecraft:air`);
			steps.block = blocks.has(steps.item) ? steps.item : "minecraft:oak_planks";
			await chat("/item replace entity @s hotbar.0 with " + steps.block);
			await look(-90);
			await sleep(1700);
			await click(512,384);
			await sleep(700);
			await look(60);
			steps.atDestination = await ask(target.atBlock);
			if (!steps.atDestination) throw Error("Server position differs from placement platform");
			await waitEv(`(() => {
				const p = EaglerMods.getState().player;
				return p && Math.hypot(p.x - ${x+0.5},p.y - ${y},p.z - ${z+0.5}) < 0.25;
			})()`, 15000, "client position on platform");
			steps.position = await ev("(({x,y,z}) => [x,y,z])(EaglerMods.getState().player)");
			await sleep(1000);
			await key("1","Digit1",49);
			const readHand = `(() => {
				const p = EaglerMods.getState().player;
				return {yaw:p.yaw,pitch:p.pitch,slot:p.selectedHotbarSlot,item:p.mainHand};
			})()`;
			steps.hand = await ev(readHand);
			await waitEv(`((hand) => hand.slot === 0 && hand.item === ${JSON.stringify(steps.block)})(${readHand})`,
				15000, "placement item in selected slot");
			steps.hand = await ev(readHand);
			steps.serverHeld = await ask("items entity @s weapon.mainhand " + steps.block);
			if (!steps.serverHeld) throw Error("Server selected item differs from the client");
			await press("right",90);
			steps.placed = await ask(`block ${x} ${y} ${z+1} ${steps.block}`);
			await key("9","Digit9",57);
			await sleep(3800);
			await key("F1","F1",112);
			await sleep(550);
			await shot("placed");
			await key("F1","F1",112);
			if (!steps.placed) throw Error("Server did not confirm placement of " + steps.block);
			await press("right",100);
			await sleep(700);
			steps.blockScreen = await ev(SCREEN);
			if (steps.blockScreen) {
				await shot("block-screen");
				await key("Escape","Escape",27);
				await waitEv(inWorld,12000,"return from block screen");
				await sleep(650);
			}
			await press("left",160);
			steps.broken = await ask(`block ${x} ${y} ${z+1} minecraft:air`);
			if (!steps.broken) throw Error("Server did not confirm block removal");
			await waitEv(inWorld, 10000, "play after block removal");
		}
		phase("interactions", t);
	}
	result.state = JSON.parse(await ev("(() => { const s = EaglerMods.getState(); return JSON.stringify({ fps: s.fps, screen: s.screenName, user: s.username, dim: s.dimension, gm: s.player && s.player.gameMode }); })()"));
	// fps over a few seconds, in world with no screen open
	result.fps = JSON.parse(await ev(`(async () => { const t = performance.now(); let n = 0; await new Promise((r) => { const f = () => { n++; if (performance.now() - t < 4000) { requestAnimationFrame(f); } else { r(); } }; requestAnimationFrame(f); }); return JSON.stringify({ raf: Math.round(n / ((performance.now() - t) / 1000)), game: EaglerMods.getState().fps }); })()`));
	result.site = await ev("(() => { try { const s = window.__minecraftEngineSite; return s ? JSON.stringify({ mode: s.mode, detail: s.detail, files: s.files, fabric: s.fabric, tries: localStorage.getItem('minecraft.webmods.engineTries'), last: localStorage.getItem('minecraft.webmods.engineLast'), hint: localStorage.getItem('minecraft.webmods.hasJavaMods'), parts: !!window.__minecraftEngineParts, wanted: window.__minecraftEngineWanted, imports: window.__minecraftWebSharedModule ? WebAssembly.Module.imports(window.__minecraftWebSharedModule).some((i) => i.module === 'webeng') : null }) : 'no site state'; } catch (e) { return 'ERR ' + e.message; } })()");
	const installed = jars.map(p => basename(p));
	const snapshot = await ev("("+function(names) {
		const t = window.EaglerJvmTranslator, reports = {}, dataOnly = {};
		const runtime = t.getSharedRuntime();
		const mods = runtime._modLoader?.mods || [];
		for (const n of names) {
			const r = t.getModReport(n);
			const m = mods.find(mod => mod.file === n);
			if (m && !m.errors.length && !m.json.entrypoints && !m.json.mixins && !m.json.jars) {
				const entries = [...m.dir.entries.keys()];
				if (entries.some(e => e.startsWith("data/")) && !entries.some(e => e.endsWith(".class")))
					dataOnly[n] = m.id;
			}
			reports[n] = r ? [r.ok && !r.skippedDuplicate, r.runtimeStatus, r.runtimeReason || ""] : null;
		}
		const mx = runtime._engine?.mixins;
		return {reports, dataOnly, unhooked: mx?.unhooked || [], bytecodeOnly: mx?.bytecodeOnly || {},
			left: mx?.left || [], sitesWrong: mx?.sitesWrong || []};
	}+")("+JSON.stringify(installed)+")");
	result.reports = snapshot.reports;
	result.clientLoader = await ev("(" + loaderEvidence + ")(EaglerJvmTranslator.getSharedRuntime())");
	result.dataOnly = snapshot.dataOnly;
	result.unhooked = snapshot.unhooked;
	result.bytecodeOnly = snapshot.bytecodeOnly;
	result.unverified = Object.keys(snapshot.bytecodeOnly).filter(k => !snapshot.bytecodeOnly[k]);
	result.left = snapshot.left;
	result.sitesWrong = snapshot.sitesWrong;
	// Query the live integrated server too. Worker warnings alone do not include
	// failed hook lookups or a translated method that never got called.
	for (const session of [...workers.keys()].reverse()) {
		let worker;
		try {
			worker = await raw("Runtime.evaluate", {returnByValue:true, expression:"("+function() {
				const site = globalThis.__minecraftEngineSite;
				if (site?.side !== "server" || site.mode !== "engine") return null;
				const r = site.engine.runtime;
				const mx = r._engine?.mixins;
				if (!mx) return null;
				const mods = r._modLoader?.mods || [];
				return {unhooked:mx.unhooked, left:mx.left, sitesWrong:mx.sitesWrong,
					bytecodeOnly:mx.bytecodeOnly || {}, runs:Object.keys(site.runs || {}),
					failed:mods.filter(m => m.errors.length).map(m => [m.id, String(m.errors[0])])};
			}+")()"}, session);
		} catch (e) {
			if (!workers.has(session) || /Session with given id not found/.test(e.message)) continue;
			throw e;
		}
		if (worker.exceptionDetails) throw Error("Server report failed: " + worker.exceptionDetails.text);
		if (worker.result.value) {
			result.server = worker.result.value;
			const evidence = await raw("Runtime.evaluate", {returnByValue:true,
				expression:"(" + loaderEvidence + ")(globalThis.__minecraftEngineSite.engine.runtime)"}, session);
			if (evidence.exceptionDetails) throw Error("Server evidence failed: " + evidence.exceptionDetails.text);
			result.serverLoader = evidence.result.value;
			break;
		}
	}
	if (!result.server) throw Error("No live integrated server report");
	for (const k of Object.keys(result.server.bytecodeOnly)) {
		if (!result.server.bytecodeOnly[k]) result.unverified.push("server " + k);
	}
	result.serverPacks = log.flatMap(line => line.match(/creating with data packs \[([^\]]*)\]/)?.[1].split(/,\s*/) || []);
	result.worldErrors = log.slice(worldMark).filter((l) => /\[error\]|\[ERROR\]|\[uncaught\]/.test(l)).length;
	result.site = JSON.parse(result.site);
	result.inactive = installed.filter(name => {
		const report = result.reports[name];
		if (report && (!report[0] || report[1] !== "active")) return true;
		if (result.dataOnly[name]) return !result.serverPacks.includes(result.dataOnly[name]);
		return !report;
	});
	result.dropped = log.filter(line => /mixins left out [1-9]|mixin .*left out:|no hook for |could not be applied/i.test(line));
	if (!result.clientLoader || !result.serverLoader) throw Error("Missing live mod loader");
	result.loaderFailures = ["client","server"].flatMap(side => result[side+"Loader"]
		.filter(m => m.errors.length || m.missing.length)
		.map(m => ({side, id:m.id, missing:m.missing, errors:m.errors})));
	result.ok = !result.loaderFailures.length && result.site.mode === "engine" && !result.inactive.length && !result.dropped.length &&
		!result.unhooked.length && !result.unverified.length && !result.left.length &&
		!result.sitesWrong.length && !result.server.unhooked.length && !result.server.left.length &&
		!result.server.sitesWrong.length && !result.server.failed.length && !errors.length && await ev(inWorld);
	code = result.ok ? 0 : 1;
} catch (e) {
	result.error = String(e && e.message || e);
	if (captureFailure && !/Timeout in |Chrome connection closed/.test(result.error)) {
		try { await captureFailure(); } catch (err) { result.captureError = String(err); }
	}
	console.error("live_check " + runName + ": " + result.error);
} finally {
	try { await closeBrowser?.(); } catch { /* closing */ }
	result.errors = errors.length;
	const norm = (x) => x.replace(/^[0-9.]+ /, "").replace(/\b\d{3,}\b/g, "#").slice(0, 400);
	const tally = (list) => { const c = new Map(); for (const x of list) { const k = norm(x); c.set(k, (c.get(k) || 0) + 1); } return [...c].sort((a, b) => b[1] - a[1]).slice(0, 60); };
	result.errorSamples = tally(errors.filter((x) => !/FakeClass\.fakeMethod|^\s+at /.test(x)));
	result.warnSamples = tally(log.filter((x) => /\[WARN\]|\[warning\]|\[warn\]/.test(x)));
	clearInterval(flush);
	result.finished = true;
	result.ms = Date.now() - t0;
	writeFileSync(join(outDir, runName + ".json"), JSON.stringify(result, null, 1));
	writeFileSync(join(outDir, runName + ".log"), log.join("\n"));
	await sleep(1200);
	try { chrome.kill(); } catch { /* gone */ }
	await sleep(500);
	try { rmSync(profile, { recursive: true, force: true }); } catch { /* Chrome may still hold it */ }
}
console.log(JSON.stringify({ name: runName, ok: result.ok, error: result.error, phases: result.phases, fps: result.fps, errors: result.errors, inactive: result.inactive, dropped: result.dropped?.length, unhooked: result.unhooked?.length, unverified: result.unverified?.length, left: result.left?.length, interactions: result.interactions }));
process.exit(code);
