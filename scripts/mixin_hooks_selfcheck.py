#!/usr/bin/env python3
"""Mixin hook parity selfcheck.

Compiles a small fixture mod with javac (real @Mixin / @ModifyArgs / @Inject bytecode against
compile-time stubs), loads it through the JVM translator and bridge in the same sandbox the mod
parity harness uses, drives engine events, and checks that each mixin ran the number of times
vanilla would run it, with the argument values vanilla would pass, and that cancelling works.

Each fixture mirrors a mixin shape that real mods ship (the sound fixtures follow Puzzles Lib).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent
_HOME = Path.home()
_EXE = ".exe" if os.name == "nt" else ""


def _find_tool(name: str, extra: list[Path]) -> Path:
    found = shutil.which(name)
    if found:
        return Path(found)
    for p in extra:
        if p.is_file():
            return p
    return Path(name)


JAVAC = _find_tool("javac", [
    *([] if not os.environ.get("JAVA_HOME") else [Path(os.environ["JAVA_HOME"]) / "bin" / f"javac{_EXE}"]),
    _HOME / "Tools" / "jdk-25" / "bin" / f"javac{_EXE}",
    _HOME / "Tools" / "jdk-17" / "bin" / f"javac{_EXE}",
])
NODE = _find_tool("node", [_HOME / "AppData" / "Local" / "nodejs" / f"node{_EXE}"])

STUBS = {
    "org/spongepowered/asm/mixin/Mixin.java": """
package org.spongepowered.asm.mixin;
import java.lang.annotation.*;
@Retention(RetentionPolicy.CLASS)
public @interface Mixin { Class<?>[] value() default {}; String[] targets() default {}; int priority() default 1000; }
""",
    "org/spongepowered/asm/mixin/injection/At.java": """
package org.spongepowered.asm.mixin.injection;
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME)
public @interface At { String value(); String target() default ""; int ordinal() default -1; }
""",
    "org/spongepowered/asm/mixin/injection/Inject.java": """
package org.spongepowered.asm.mixin.injection;
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME)
public @interface Inject { String[] method(); At[] at(); boolean cancellable() default false; }
""",
    "org/spongepowered/asm/mixin/injection/ModifyArgs.java": """
package org.spongepowered.asm.mixin.injection;
import java.lang.annotation.*;
@Retention(RetentionPolicy.RUNTIME)
public @interface ModifyArgs { String[] method(); At at(); }
""",
    "org/spongepowered/asm/mixin/injection/invoke/arg/Args.java": """
package org.spongepowered.asm.mixin.injection.invoke.arg;
public abstract class Args {
    public abstract int size();
    public abstract <T> T get(int index);
    public abstract <T> void set(int index, T value);
}
""",
    "org/spongepowered/asm/mixin/injection/callback/CallbackInfo.java": """
package org.spongepowered.asm.mixin.injection.callback;
public class CallbackInfo { public void cancel() {} public boolean isCancelled() { return false; } }
""",
    "com/llamalad7/mixinextras/sugar/Cancellable.java": """
package com.llamalad7.mixinextras.sugar;
import java.lang.annotation.*;
@Retention(RetentionPolicy.CLASS)
@Target(ElementType.PARAMETER)
public @interface Cancellable {}
""",
    "net/fabricmc/api/ClientModInitializer.java": """
package net.fabricmc.api;
public interface ClientModInitializer { void onInitializeClient(); }
""",
    "net/minecraft/resources/Identifier.java": """
package net.minecraft.resources;
public final class Identifier { public String getPath() { return ""; } }
""",
    "net/minecraft/core/Holder.java": """
package net.minecraft.core;
public interface Holder<T> { T value(); }
""",
    "net/minecraft/sounds/SoundEvent.java": """
package net.minecraft.sounds;
import net.minecraft.resources.Identifier;
public class SoundEvent { public Identifier location() { return null; } }
""",
    "net/minecraft/sounds/SoundSource.java": """
package net.minecraft.sounds;
public enum SoundSource { MASTER, MUSIC, RECORDS, WEATHER, BLOCKS, HOSTILE, NEUTRAL, PLAYERS, AMBIENT, VOICE, UI }
""",
    "net/minecraft/world/entity/Entity.java": """
package net.minecraft.world.entity;
public class Entity {}
""",
    "net/minecraft/world/level/Level.java": """
package net.minecraft.world.level;
public abstract class Level {}
""",
    "net/minecraft/server/level/ServerLevel.java": """
package net.minecraft.server.level;
public class ServerLevel extends net.minecraft.world.level.Level {}
""",
    "net/minecraft/client/multiplayer/ClientLevel.java": """
package net.minecraft.client.multiplayer;
public class ClientLevel extends net.minecraft.world.level.Level {}
""",
    "net/minecraft/client/player/LocalPlayer.java": """
package net.minecraft.client.player;
public class LocalPlayer extends net.minecraft.world.entity.Entity {}
""",
    "org/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable.java": """
package org.spongepowered.asm.mixin.injection.callback;
public class CallbackInfoReturnable<R> extends CallbackInfo { public R getReturnValue() { return null; } public void setReturnValue(R r) {} }
""",
    "com/llamalad7/mixinextras/injector/wrapoperation/WrapOperation.java": """
package com.llamalad7.mixinextras.injector.wrapoperation;
import java.lang.annotation.*;
import org.spongepowered.asm.mixin.injection.At;
@Retention(RetentionPolicy.RUNTIME)
public @interface WrapOperation { String[] method(); At[] at(); }
""",
    "com/llamalad7/mixinextras/injector/wrapoperation/Operation.java": """
package com.llamalad7.mixinextras.injector.wrapoperation;
public interface Operation<R> { R call(Object... args); }
""",
    "net/minecraft/world/effect/MobEffect.java": """
package net.minecraft.world.effect;
public class MobEffect {}
""",
    "net/minecraft/world/effect/MobEffectInstance.java": """
package net.minecraft.world.effect;
import net.minecraft.core.Holder;
public class MobEffectInstance {
    public Holder<MobEffect> getEffect() { return null; }
    public int getAmplifier() { return 0; }
    public int getDuration() { return 0; }
    public boolean tickServer(net.minecraft.server.level.ServerLevel level, net.minecraft.world.entity.LivingEntity e, Runnable onUpdate) { return false; }
}
""",
    "net/minecraft/world/entity/LivingEntity.java": """
package net.minecraft.world.entity;
import net.minecraft.core.Holder;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.effect.MobEffectInstance;
public abstract class LivingEntity extends Entity {
    public boolean addEffect(MobEffectInstance inst, Entity source) { return false; }
    public boolean removeEffect(Holder<MobEffect> effect) { return false; }
    public boolean removeAllEffects() { return false; }
    protected void tickEffects() {}
}
""",
}

PROBE = "com/webparity/sound/SoundProbe.java"
FIXTURE = {
    PROBE: """
package com.webparity.sound;
import net.fabricmc.api.ClientModInitializer;
import net.minecraft.core.Holder;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
public class SoundProbe implements ClientModInitializer {
    public static int serverPos, serverEntity, clientPos, clientEntity, clientHead, localPlayer;
    public static String lastServer = "", lastClient = "", lastHead = "", lastLocal = "";
    public static boolean initialized;
    public void onInitializeClient() { initialized = true; }
    public static boolean muted(SoundEvent ev) {
        return ev != null && String.valueOf(ev.location()).equals("minecraft:block.note_block.bell");
    }
    public static String fmt(Object sound, SoundSource src, double x, double y, double z, float vol, float pitch) {
        Object id = sound instanceof Holder ? ((SoundEvent) ((Holder<?>) sound).value()).location() : ((SoundEvent) sound).location();
        return id + "|" + src + "|" + x + "," + y + "," + z + "|" + vol + "|" + pitch;
    }
}
""",
    "com/webparity/sound/mixin/ServerLevelSoundMixin.java": """
package com.webparity.sound.mixin;
import com.llamalad7.mixinextras.sugar.Cancellable;
import com.webparity.sound.SoundProbe;
import net.minecraft.core.Holder;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyArgs;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.invoke.arg.Args;
@Mixin(ServerLevel.class)
public abstract class ServerLevelSoundMixin {
    @ModifyArgs(method = "playSeededSound(Lnet/minecraft/world/entity/Entity;DDDLnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;FFJ)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/network/protocol/game/ClientboundSoundPacket;<init>(Lnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;DDDFFJ)V"))
    private void webparity$pos(Args args, @Cancellable CallbackInfo ci) {
        SoundProbe.serverPos++;
        Holder<SoundEvent> sound = args.get(0);
        SoundSource src = args.get(1);
        double x = args.get(2), y = args.get(3), z = args.get(4);
        float vol = args.get(5), pitch = args.get(6);
        long seed = args.get(7);
        SoundProbe.lastServer = SoundProbe.fmt(sound, src, x, y, z, vol, pitch) + "|" + seed + "|" + args.size();
    }
    @ModifyArgs(method = "playSeededSound(Lnet/minecraft/world/entity/Entity;Lnet/minecraft/world/entity/Entity;Lnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;FFJ)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/network/protocol/game/ClientboundSoundEntityPacket;<init>(Lnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;Lnet/minecraft/world/entity/Entity;FFJ)V"))
    private void webparity$entity(Args args, @Cancellable CallbackInfo ci) {
        SoundProbe.serverEntity++;
    }
}
""",
    "com/webparity/sound/mixin/ClientLevelSoundMixin.java": """
package com.webparity.sound.mixin;
import com.llamalad7.mixinextras.sugar.Cancellable;
import com.webparity.sound.SoundProbe;
import net.minecraft.client.multiplayer.ClientLevel;
import net.minecraft.core.Holder;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import net.minecraft.world.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.ModifyArgs;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.invoke.arg.Args;
@Mixin(ClientLevel.class)
public abstract class ClientLevelSoundMixin {
    @ModifyArgs(method = "playSeededSound(Lnet/minecraft/world/entity/Entity;DDDLnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;FFJ)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/client/multiplayer/ClientLevel;playSound(DDDLnet/minecraft/sounds/SoundEvent;Lnet/minecraft/sounds/SoundSource;FFZJ)V"))
    private void webparity$pos(Args args, @Cancellable CallbackInfo ci) {
        SoundProbe.clientPos++;
        double x = args.get(0), y = args.get(1), z = args.get(2);
        SoundEvent sound = args.get(3);
        SoundSource src = args.get(4);
        float vol = args.get(5), pitch = args.get(6);
        boolean delay = args.get(7);
        long seed = args.get(8);
        SoundProbe.lastClient = SoundProbe.fmt(sound, src, x, y, z, vol, pitch) + "|" + delay + "|" + seed + "|" + args.size();
        if (SoundProbe.muted(sound)) ci.cancel();
    }
    @ModifyArgs(method = "playSeededSound(Lnet/minecraft/world/entity/Entity;Lnet/minecraft/world/entity/Entity;Lnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;FFJ)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/client/resources/sounds/EntityBoundSoundInstance;<init>(Lnet/minecraft/sounds/SoundEvent;Lnet/minecraft/sounds/SoundSource;FFLnet/minecraft/world/entity/Entity;J)V"))
    private void webparity$entity(Args args, @Cancellable CallbackInfo ci) {
        SoundProbe.clientEntity++;
    }
    @Inject(method = "playSeededSound(Lnet/minecraft/world/entity/Entity;DDDLnet/minecraft/core/Holder;Lnet/minecraft/sounds/SoundSource;FFJ)V", at = @At("HEAD"), cancellable = true)
    private void webparity$head(Entity except, double x, double y, double z, Holder<SoundEvent> sound, SoundSource src, float vol, float pitch, long seed, CallbackInfo ci) {
        SoundProbe.clientHead++;
        SoundProbe.lastHead = SoundProbe.fmt(sound, src, x, y, z, vol, pitch) + "|" + seed;
    }
}
""",
    "com/webparity/sound/mixin/LocalPlayerSoundMixin.java": """
package com.webparity.sound.mixin;
import com.llamalad7.mixinextras.sugar.Cancellable;
import com.webparity.sound.SoundProbe;
import net.minecraft.client.player.LocalPlayer;
import net.minecraft.sounds.SoundEvent;
import net.minecraft.sounds.SoundSource;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.ModifyArgs;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfo;
import org.spongepowered.asm.mixin.injection.invoke.arg.Args;
@Mixin(LocalPlayer.class)
public abstract class LocalPlayerSoundMixin {
    @ModifyArgs(method = "playSound(Lnet/minecraft/sounds/SoundEvent;FF)V",
        at = @At(value = "INVOKE", target = "Lnet/minecraft/world/level/Level;playLocalSound(DDDLnet/minecraft/sounds/SoundEvent;Lnet/minecraft/sounds/SoundSource;FFZ)V"))
    private void webparity$local(Args args, @Cancellable CallbackInfo ci) {
        SoundProbe.localPlayer++;
        double x = args.get(0), y = args.get(1), z = args.get(2);
        SoundEvent sound = args.get(3);
        SoundSource src = args.get(4);
        float vol = args.get(5), pitch = args.get(6);
        SoundProbe.lastLocal = SoundProbe.fmt(sound, src, x, y, z, vol, pitch) + "|" + args.size();
    }
}
""",
}

EFFECT_PROBE = "com/webparity/sound/EffectProbe.java"
# Shaped like Balm's LivingEntityMixin: HEAD injects on the effect methods plus WrapOperations on the
# activeEffects lookup in addEffect, the activeEffects clear in removeAllEffects and the tickServer
# call in tickEffects, which is how it tells new effects from refreshed ones and sees expiries.
FIXTURE[EFFECT_PROBE] = """
package com.webparity.sound;
import net.minecraft.world.effect.MobEffectInstance;
public class EffectProbe {
    public static int addHead, addGet, clearHead, clearWrap, expired, removeHead;
    public static String adds = "", olds = "", clears = "", expiries = "", removes = "";
    public static String fmt(Object o) {
        if (o == null) return "null";
        MobEffectInstance i = (MobEffectInstance) o;
        return i.getAmplifier() + "/" + i.getDuration();
    }
}
"""
FIXTURE["com/webparity/sound/mixin/LivingEntityEffectMixin.java"] = """
package com.webparity.sound.mixin;
import com.llamalad7.mixinextras.injector.wrapoperation.Operation;
import com.llamalad7.mixinextras.injector.wrapoperation.WrapOperation;
import com.webparity.sound.EffectProbe;
import java.util.Map;
import net.minecraft.core.Holder;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.effect.MobEffect;
import net.minecraft.world.effect.MobEffectInstance;
import net.minecraft.world.entity.Entity;
import net.minecraft.world.entity.LivingEntity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;
@Mixin(LivingEntity.class)
public abstract class LivingEntityEffectMixin {
    @Inject(method = "addEffect(Lnet/minecraft/world/effect/MobEffectInstance;Lnet/minecraft/world/entity/Entity;)Z", at = @At("HEAD"))
    private void webparity$addHead(MobEffectInstance inst, Entity source, CallbackInfoReturnable<Boolean> cir) {
        EffectProbe.addHead++;
        EffectProbe.adds += EffectProbe.fmt(inst) + (source == null ? "" : "+src") + ";";
    }
    @WrapOperation(method = "addEffect(Lnet/minecraft/world/effect/MobEffectInstance;Lnet/minecraft/world/entity/Entity;)Z",
        at = @At(value = "INVOKE", target = "Ljava/util/Map;get(Ljava/lang/Object;)Ljava/lang/Object;"))
    private Object webparity$addGet(Map<Holder<MobEffect>, MobEffectInstance> map, Object key, Operation<Object> op) {
        Object old = op.call(map, key);
        EffectProbe.addGet++;
        EffectProbe.olds += EffectProbe.fmt(old) + "@" + (key != null) + ";";
        return old;
    }
    @Inject(method = "removeAllEffects()Z", at = @At("HEAD"))
    private void webparity$clearHead(CallbackInfoReturnable<Boolean> cir) {
        EffectProbe.clearHead++;
    }
    @WrapOperation(method = "removeAllEffects()Z", at = @At(value = "INVOKE", target = "Ljava/util/Map;clear()V"))
    private void webparity$clearWrap(Map<Holder<MobEffect>, MobEffectInstance> map, Operation<Void> op) {
        EffectProbe.clearWrap++;
        EffectProbe.clears += map.size() + ";";
        op.call(map);
    }
    @WrapOperation(method = "tickEffects()V", at = @At(value = "INVOKE",
        target = "Lnet/minecraft/world/effect/MobEffectInstance;tickServer(Lnet/minecraft/server/level/ServerLevel;Lnet/minecraft/world/entity/LivingEntity;Ljava/lang/Runnable;)Z"))
    private boolean webparity$tick(MobEffectInstance inst, ServerLevel level, LivingEntity entity, Runnable onUpdate, Operation<Boolean> op) {
        boolean alive = op.call(inst, level, entity, onUpdate);
        if (!alive) {
            EffectProbe.expired++;
            EffectProbe.expiries += EffectProbe.fmt(inst) + ";";
        }
        return alive;
    }
    @Inject(method = "removeEffect(Lnet/minecraft/core/Holder;)Z", at = @At("HEAD"))
    private void webparity$removeHead(Holder<MobEffect> effect, CallbackInfoReturnable<Boolean> cir) {
        EffectProbe.removeHead++;
        EffectProbe.removes += (effect != null) + ";";
    }
}
"""

FABRIC_MOD = {
    "schemaVersion": 1, "id": "webparity_sound", "version": "1.0.0", "name": "Webparity sound fixture",
    "environment": "*", "entrypoints": {"client": ["com.webparity.sound.SoundProbe"]},
    "mixins": ["webparity_sound.mixins.json"], "depends": {"fabricloader": "*"},
}
MIXIN_CFG = {
    "required": True, "package": "com.webparity.sound.mixin", "compatibilityLevel": "JAVA_21",
    "mixins": ["ServerLevelSoundMixin", "LivingEntityEffectMixin"], "client": ["ClientLevelSoundMixin", "LocalPlayerSoundMixin"],
    "injectors": {"defaultRequire": 1},
}


def build_jar(work: Path) -> Path:
    src = work / "src"
    out = work / "classes"
    stub_out = work / "stubs"
    for rel, body in {**STUBS, **FIXTURE}.items():
        f = src / rel
        f.parent.mkdir(parents=True, exist_ok=True)
        f.write_text(body.lstrip(), encoding="utf-8")
    files = [str(src / rel) for rel in {**STUBS, **FIXTURE}]
    out.mkdir(parents=True, exist_ok=True)
    proc = subprocess.run([str(JAVAC), "--release", "21", "-nowarn", "-d", str(out), *files], capture_output=True, text=True)
    if proc.returncode != 0:
        raise SystemExit("javac failed:\n" + proc.stdout + proc.stderr)
    jar = work / "webparity_sound.jar"
    with zipfile.ZipFile(jar, "w", zipfile.ZIP_DEFLATED) as z:
        for cls in sorted(out.rglob("*.class")):
            rel = cls.relative_to(out).as_posix()
            if rel.startswith("com/webparity/"):
                z.write(cls, rel)
        z.writestr("fabric.mod.json", json.dumps(FABRIC_MOD))
        z.writestr("webparity_sound.mixins.json", json.dumps(MIXIN_CFG))
    del stub_out
    return jar


def main() -> int:
    if not JAVAC.is_file() and not shutil.which(str(JAVAC)):
        print(f"[FAIL] javac not found ({JAVAC})")
        return 1
    with tempfile.TemporaryDirectory(prefix="mixin-hooks-") as tmp:
        jar = build_jar(Path(tmp))
        proc = subprocess.run([str(NODE), str(REPO / "scripts" / "mixin_hooks_selfcheck.mjs"), str(jar)], text=True, timeout=300)
        return proc.returncode


if __name__ == "__main__":
    sys.exit(main())
