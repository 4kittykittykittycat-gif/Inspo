#!/usr/bin/env node
// Driver for scripts/mixin_hooks_selfcheck.py: loads the javac-built fixture mod into the same
// client sandbox the mod parity harness uses, fires engine events, and compares what each mixin
// saw (and how often it ran) with what vanilla would do.
import fs from "node:fs";
import path from "node:path";
import { createClientSandbox, runIn, errText } from "./mod_parity_harness.mjs";

const jarPath = process.argv[2];
if (!jarPath || !fs.existsSync(jarPath)) {
	console.error("usage: node scripts/mixin_hooks_selfcheck.mjs <fixture.jar> (built by mixin_hooks_selfcheck.py)");
	process.exit(2);
}
const bytes = new Uint8Array(fs.readFileSync(jarPath));
const filename = path.basename(jarPath);
const results = [];
const check = (ok, name, detail) => {
	results.push({ ok: !!ok, name });
	console.log(`${ok ? "PASS" : "FAIL"} ${name}${detail ? " :: " + detail : ""}`);
};

const PROBE = "com/webparity/sound/SoundProbe";
const sb = createClientSandbox();
try {
	runIn(sb, () => {
		const { T, B } = sb;
		T.loadJarBatch([{ filename, bytes, opts: { id: "webparity_sound", name: "Webparity sound fixture", version: "1.0.0", filename } }], { side: "client" });
		try { B.drainClientStarted(); } catch (_e) { /* not every build has it */ }
		const rt = T.getSharedRuntime();
		const str = (v) => (v == null ? "null" : rt.jvmToString(v, "Ljava/lang/Object;"));
		const num = (n) => Number(rt.getStatic(PROBE, n, "I")) | 0;
		const text = (n) => str(rt.getStatic(PROBE, n, "Ljava/lang/String;"));
		const counts = () => ({
			serverPos: num("serverPos"), serverEntity: num("serverEntity"), clientPos: num("clientPos"),
			clientEntity: num("clientEntity"), clientHead: num("clientHead"), localPlayer: num("localPlayer"),
		});
		const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

		const rep = T.getModReport(filename) || {};
		check(rep.mixinsUnsupported === 0, "sound mixins: none unsupported",
			`attached=${rep.mixinsAttached} unsupported=${rep.mixinsUnsupported} ${JSON.stringify(rep.unsupportedTargets || [])}`);
		check((rep.mixinsAttached | 0) >= 12, "sound and effect mixins: all twelve handlers attached", `attached=${rep.mixinsAttached}`);
		check(rt.getStatic(PROBE, "initialized", "Z") === true || rt.getStatic(PROBE, "initialized", "Z") === 1, "client entrypoint ran");

		// A block sound somewhere in the level: the server broadcast path and the client level path
		// each run once, the HEAD inject sees the same values, nothing player- or entity-bound runs.
		const c1 = B.dispatchSoundPlay("minecraft:block.stone.place", 0.8, 1.25, 3.5, 70, -8.25, "BLOCKS");
		check(c1 === false, "level sound: not cancelled", String(c1));
		check(same(counts(), { serverPos: 1, serverEntity: 0, clientPos: 1, clientEntity: 0, clientHead: 1, localPlayer: 0 }),
			"level sound: per-path counts match vanilla", JSON.stringify(counts()));
		check(text("lastServer") === "minecraft:block.stone.place|BLOCKS|3.5,70.0,-8.25|0.8|1.25|0|8",
			"server packet @ModifyArgs: Holder, source, x/y/z, volume, pitch, seed", text("lastServer"));
		check(text("lastClient") === "minecraft:block.stone.place|BLOCKS|3.5,70.0,-8.25|0.8|1.25|false|0|9",
			"client playSound @ModifyArgs: SoundEvent, source, x/y/z, volume, pitch, delay, seed", text("lastClient"));
		check(text("lastHead") === "minecraft:block.stone.place|BLOCKS|3.5,70.0,-8.25|0.8|1.25|0",
			"client playSeededSound @Inject HEAD: positional parameters", text("lastHead"));

		// The player's own sound at the player's position: LocalPlayer.playSound and the server
		// broadcast run, the client level path does not.
		const c2 = B.dispatchSoundPlay("minecraft:entity.player.attack.sweep", 1.0, 1.0, 10.5, 65.0, -20.25, "PLAYERS");
		check(c2 === false, "player sound: not cancelled", String(c2));
		check(same(counts(), { serverPos: 2, serverEntity: 0, clientPos: 1, clientEntity: 0, clientHead: 1, localPlayer: 1 }),
			"player sound: per-path counts match vanilla", JSON.stringify(counts()));
		check(text("lastLocal") === "minecraft:entity.player.attack.sweep|PLAYERS|10.5,65.0,-20.25|1.0|1.0|8",
			"LocalPlayer.playSound @ModifyArgs: playLocalSound arguments", text("lastLocal"));

		// A handler that cancels through @Cancellable CallbackInfo stops the sound.
		const c3 = B.dispatchSoundPlay("minecraft:block.note_block.bell", 1.0, 1.0, 0, 64, 0, "RECORDS");
		check(c3 === true, "cancel via @Cancellable CallbackInfo stops the sound", String(c3));
		const c4 = B.dispatchSoundPlay("minecraft:block.note_block.harp", 1.0, 1.0, 0, 64, 0, "RECORDS");
		check(c4 === false, "other sounds still play after a cancel", String(c4));

		// Effect lifecycle: the engine owns effects, so the bridge replays LivingEntity's effect
		// methods from the player's active-effect list once a tick. Script a timeline and check
		// what each Balm-shaped handler sees.
		const EP = "com/webparity/sound/EffectProbe";
		const enum_ = (n) => Number(rt.getStatic(EP, n, "I")) | 0;
		const etext = (n) => str(rt.getStatic(EP, n, "Ljava/lang/String;"));
		let effects = [];
		sb.g.EaglerMods.getActiveEffects = () => effects;
		const tick = () => {
			sb.state.tick++;
			B.prepareTick(sb.state.tick, sb.state);
			T.dispatchHook("tickEnd", { tick: sb.state.tick, hasPlayer: true, inWorld: true, state: sb.state, cancelled: false });
		};
		const eff = (id, amplifier, duration) => ({ id, amplifier, duration, category: "BENEFICIAL" });
		tick();
		check(enum_("addHead") === 0 && enum_("addGet") === 0, "effects: first snapshot fires nothing", `${enum_("addHead")}/${enum_("addGet")}`);
		effects = [eff("minecraft:speed", 0, 600)];
		tick();
		check(enum_("addHead") === 1 && enum_("addGet") === 1, "effects: new effect runs addEffect HEAD and the activeEffects.get wrap once", `${enum_("addHead")}/${enum_("addGet")}`);
		check(etext("adds") === "0/600;" && etext("olds") === "null@true;", "effects: new effect sees itself and no previous instance", `${etext("adds")} ${etext("olds")}`);
		effects = [eff("minecraft:speed", 0, 599)];
		tick();
		check(enum_("addHead") === 1, "effects: a ticking-down duration is not an addEffect", String(enum_("addHead")));
		effects = [eff("minecraft:speed", 1, 900)];
		tick();
		check(enum_("addHead") === 2 && etext("olds") === "null@true;0/599@true;", "effects: an upgrade passes the instance it replaces", etext("olds"));
		effects = [eff("minecraft:speed", 1, 1)];
		tick();
		effects = [];
		tick();
		check(enum_("expired") === 1 && etext("expiries") === "1/1;" && enum_("removeHead") === 0, "effects: running out is a tickServer that returned false, not a removeEffect",
			`${enum_("expired")} ${etext("expiries")} remove=${enum_("removeHead")}`);
		effects = [eff("minecraft:speed", 0, 600), eff("minecraft:haste", 0, 600)];
		tick();
		check(enum_("addHead") === 4, "effects: two new effects run addEffect twice", String(enum_("addHead")));
		effects = [];
		tick();
		check(enum_("clearHead") === 1 && enum_("clearWrap") === 1 && etext("clears") === "2;" && enum_("removeHead") === 0,
			"effects: losing every effect at once is removeAllEffects, and the clear wrap sees the full map",
			`head=${enum_("clearHead")} wrap=${enum_("clearWrap")} ${etext("clears")} remove=${enum_("removeHead")}`);
		effects = [eff("minecraft:regeneration", 0, 600), eff("minecraft:speed", 0, 600)];
		tick();
		effects = [eff("minecraft:speed", 0, 599)];
		tick();
		check(enum_("removeHead") === 1 && etext("removes") === "true;" && enum_("clearHead") === 1, "effects: one effect cut short is a removeEffect with its holder",
			`remove=${enum_("removeHead")} ${etext("removes")} clear=${enum_("clearHead")}`);

		const after = T.getModReport(filename) || {};
		check((after.hookSkips | 0) === 0 && !after.lastHookError, "no hook errors", `hookSkips=${after.hookSkips} last=${after.lastHookError || ""}`);
		return 0;
	}, 120000);
} catch (e) {
	check(false, "fixture run", errText(e) + (e && e.stack ? " | " + String(e.stack).split("\n").slice(1, 4).join(" | ") : ""));
}
for (const l of sb.errors.slice(0, 10)) console.log("  console: " + String(l).slice(0, 240));
const failed = results.filter((r) => !r.ok).length;
console.log(`MIXIN_HOOKS: ${results.length - failed}/${results.length} checks pass`);
process.exit(failed ? 1 : 0);
