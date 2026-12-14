#!/usr/bin/env python3
"""Build the Minecraft class pack the mod translator resolves vanilla classes from.

Mods reference vanilla classes the JS bridge has no facade for: an interface a mod block
implements, an abstract placement modifier a worldgen mod extends, an enum a config screen
switches on. Without the real class the translator can only make an empty stub, so default
methods, constants and inherited logic are missing. This script copies those classes out of
the player's own client jar into one stored zip. The translator parses a class from it only
when a mod first touches that class, and the bridge's facades always win over the pack.

Which classes go in is fixed by scripts/mc_class_pack.txt (one internal name per line), so
the site build is deterministic and fast. Debug attributes the translator only uses for
stack traces (LineNumberTable, LocalVariableTypeTable, SourceFile, SourceDebugExtension) are
dropped; LocalVariableTable stays because mixin local capture reads it. The zip is stored,
not deflated: the site serves it brotli-compressed and the offline build packs it with its
own stream compressor, both of which beat per-entry deflate by more than half.

    python scripts/mc_class_pack.py --jar <.minecraft>/versions/26.3/26.3.jar --out site/mc-classes.zip \
        --lib <.minecraft>/libraries/com/google/guava/guava/<v>/guava-<v>.jar --lib ...

Library classes (Guava, Apache Commons Lang, IO and Codec, which Minecraft ships and mods call
freely) go in the same pack, from the jars given with --lib, when scripts/mc_class_pack_libs.txt
lists them. The translator uses them only for classes the bridge has no facade for. Gson goes in
whole: its real classes replace the Gson facades (all but the JSON tree classes) when mods load.

Vanilla classes the bridge does facade, but whose public static members a facade lacks (a CODEC
field, a static factory), are listed in scripts/mc_class_pack_shadow.txt. The translator loads
one as a renamed copy when a mod reaches such a member, and only for that member. Enums and
classes whose static initializer registers content are left out, because a second copy would
make duplicate constants or register twice; scripts/mc_class_pack_shadow.mjs regenerates it.

The other facaded classes whose real class declares instance methods a facade lacks are listed in
scripts/mc_class_pack_shadow_instance.txt (same generator). The translator runs such a method from the
renamed copy on the facade object and never runs the copy's static initializer, so enums, registering
classes and large classes are fine there. The pack names them in META-INF/shadow-instance.txt, which
keeps the translator from using them for static members.

Regenerating the list (needs the mod corpus and a facade probe, see --select):

    python scripts/mc_class_pack.py --jar ... --select --refs build/corpus-mc-refs.json \
        --missing build/jar-mc-missing.json --touched build/harness-touched-stubs.json
"""
import argparse
import io
import json
import re
import os
import struct
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
LIST_PATH = os.path.join(HERE, "mc_class_pack.txt")
LIB_LIST_PATH = os.path.join(HERE, "mc_class_pack_libs.txt")
FASTUTIL_LIST_PATH = os.path.join(HERE, "mc_class_pack_fastutil.txt")
SHADOW_LIST_PATH = os.path.join(HERE, "mc_class_pack_shadow.txt")
SHADOW_INSTANCE_LIST_PATH = os.path.join(HERE, "mc_class_pack_shadow_instance.txt")
SHADOW_INSTANCE_ENTRY = "META-INF/shadow-instance.txt"

PREFIXES = ("net/minecraft/", "com/mojang/")
# Libraries on Minecraft's classpath that mods use directly. Must match LIB_PACK_PREFIXES in
# minecraft-web-jvm-translator.js.
LIB_PREFIXES = (
    "com/google/common/", "com/google/thirdparty/", "org/apache/commons/lang3/",
    "org/apache/commons/io/", "org/apache/commons/codec/", "com/google/gson/",
    # authlib's plain Gson adapters (UUIDTypeAdapter, UndashedUuid...). Nothing under com/mojang/authlib/
    # matches, so no auth class leaves authlib's jar.
    "com/mojang/util/",
    # fastutil's real classes replace the bridge's fastutil facades (scripts/mc_class_pack_fastutil.txt).
    "it/unimi/dsi/fastutil/",
    # JOML: members the bridge's vector and matrix facades lack run from a copy; the rest loads whole.
    "org/joml/",
)
FASTUTIL_PREFIX = "it/unimi/dsi/fastutil/"
# Library jars by Maven group/artifact, as the version JSON names them.
LIB_ARTIFACTS = (
    "com.google.guava:guava", "org.apache.commons:commons-lang3", "commons-io:commons-io",
    "commons-codec:commons-codec", "com.google.code.gson:gson", "com.mojang:authlib",
    "it.unimi.dsi:fastutil", "org.joml:joml",
)
# The renderer, audio, auth and platform layers belong to the engine (WasmGC); translated mod
# code reaches them through facades only.
EXCLUDE_PREFIXES = (
    "com/mojang/blaze3d/", "com/mojang/renderpearl/", "com/mojang/authlib/",
    "com/mojang/realmsclient/", "net/minecraft/client/main/", "com/mojang/jtracy/",
    "net/minecraft/obfuscate/", "com/mojang/logging/",
)
# Concrete classes whose logic is self-contained (data, math, codecs over plain values) and that
# mods construct or extend. Service classes that open files, sockets or GPU resources stay stubs.
PURE_PREFIXES = (
    "net/minecraft/world/level/levelgen/", "net/minecraft/util/valueproviders/",
    "net/minecraft/world/entity/ai/goal/", "net/minecraft/world/entity/ai/behavior/",
    "net/minecraft/world/entity/ai/util/", "net/minecraft/world/entity/ai/sensing/",
    "net/minecraft/world/entity/ai/control/", "net/minecraft/world/level/storage/loot/",
    "net/minecraft/advancements/", "net/minecraft/commands/arguments/",
    "net/minecraft/world/item/component/", "net/minecraft/world/item/consume_effects/",
    "net/minecraft/world/level/block/grower/", "net/minecraft/world/level/block/MultifaceSpreader",
    "net/minecraft/util/SimpleBitStorage", "net/minecraft/util/StringRepresentable$",
    "net/minecraft/world/level/ExplosionDamageCalculator", "net/minecraft/world/level/chunk/DataLayer",
    "net/minecraft/server/level/ChunkLevel", "net/minecraft/server/players/SleepStatus",
    "net/minecraft/core/component/predicates/", "net/minecraft/world/item/enchantment/effects/",
    "net/minecraft/world/item/enchantment/providers/", "net/minecraft/world/item/crafting/display/",
    "net/minecraft/world/level/biome/", "net/minecraft/util/random/",
    "net/minecraft/world/item/crafting/RecipeBookCategor", "net/minecraft/world/item/crafting/DyeRecipe",
    "net/minecraft/data/worldgen/", "net/minecraft/core/dispenser/",
    "net/minecraft/client/renderer/entity/layers/",
    "net/minecraft/util/Interval", "net/minecraft/core/registries/codec/",
    "net/minecraft/world/entity/ai/memory/MemorySlot",
)
UNSAFE = (
    "net/minecraft/world/level/levelgen/structure/templatesystem/StructureTemplateManager",
)
# Concrete data classes outside PURE_PREFIXES that mods keep and pass around, whose only platform
# reference is one the translator implements (ServerAddress parses host names with java.net.IDN).
EXTRA_CLASSES = (
    "net/minecraft/client/multiplayer/resolver/ServerAddress",
    # GameRuleMap: the rule-to-value map mods build for TestEnvironmentDefinition and game rule
    # presets; plain fastutil map logic over the GameRule facade.
    "net/minecraft/world/level/gamerules/GameRuleMap", "net/minecraft/world/level/gamerules/GameRuleMap$Builder",
    # LivingEntity.SwingState: the arm-swing timer mods read through LivingEntity.swingState; the
    # bridge's swingState field builds one per entity, so its tick and getAnimation logic is vanilla.
    "net/minecraft/world/entity/LivingEntity$SwingState",
)
# Never shipped: the session, login handshake and chat-signing key classes the translator's auth guard
# protects (a superset of AUTH_PROTECTED_CLASSES in minecraft-web-jvm-translator.js).
AUTH_EXCLUDE = (
    "net/minecraft/client/User", "net/minecraft/client/multiplayer/AccountProfileKeyPairManager",
    "net/minecraft/client/multiplayer/ProfileKeyPairManager", "net/minecraft/client/multiplayer/ClientHandshakePacketListenerImpl",
    "net/minecraft/client/multiplayer/ClientLoginPacketListenerImpl", "net/minecraft/network/protocol/login/",
    "net/minecraft/world/entity/player/ProfileKeyPair", "net/minecraft/world/entity/player/ProfilePublicKey",
    "net/minecraft/util/Crypt", "net/minecraft/util/Signer", "net/minecraft/util/SignatureValidator",
    "net/minecraft/network/chat/SignedMessage", "net/minecraft/network/chat/MessageSignature",
    "net/minecraft/network/chat/LocalChatSession", "net/minecraft/network/chat/RemoteChatSession",
    "net/minecraft/client/multiplayer/chat/report/", "net/minecraft/server/network/ServerLoginPacketListenerImpl",
)
# Concrete classes the JS bridge builds its own objects of (with bridge-private fields): resolving them
# to real bytecode would make those objects unreadable to the real methods.
BRIDGE_OWNED = (
    "net/minecraft/advancements/Advancement", "net/minecraft/advancements/AdvancementTree",
    "net/minecraft/client/renderer/ShaderDefines", "net/minecraft/data/DataGenerator",
    "net/minecraft/server/level/ColumnPos",
    "net/minecraft/world/item/crafting/CraftingInput$Positioned",
    "net/minecraft/world/item/crafting/SelectableRecipe$SingleInputSet",
    "net/minecraft/world/level/biome/Climate$Sampler", "net/minecraft/world/level/chunk/ChunkGenerator",
    "net/minecraft/world/level/levelgen/structure/templatesystem/StructureProcessorList",
    "net/minecraft/world/level/storage/loot/providers/number/ints/ResolvableInt$Constant",
)
# Platform code a class must not reach to enter the pack by the broad rules below (records, constant and
# static-utility classes): it stays a stub that returns defaults instead of running file, thread, network
# or native code in the translator. Boot and entry classes stay stubs too.
IMPURE_CLASSES = frozenset((
    "java/lang/Thread", "java/lang/Runtime", "java/lang/ProcessBuilder", "java/lang/Process",
    "java/io/File", "java/io/FileInputStream", "java/io/FileOutputStream", "java/io/RandomAccessFile",
))
IMPURE_PREFIXES = (
    "java/nio/file/", "java/nio/channels/", "java/net/", "java/lang/foreign/", "java/lang/management/",
    "java/util/concurrent/Executors", "java/awt/", "javax/", "sun/", "jdk/internal/", "org/lwjgl/",
    "com/sun/jna/", "oshi/", "io/netty/",
) + EXCLUDE_PREFIXES
# Platform classes the bridge facades (the netty buffer API stream codecs read and write) or that only
# appear on a throw path; a reference to one does not make a class impure.
PURE_EXCEPTIONS = frozenset((
    "io/netty/buffer/ByteBuf", "io/netty/buffer/Unpooled", "io/netty/buffer/ByteBufUtil",
    "io/netty/handler/codec/DecoderException", "io/netty/handler/codec/EncoderException",
))
DROP_ATTRS = {"LineNumberTable", "LocalVariableTypeTable", "SourceFile", "SourceDebugExtension"}
# fastutil is never a mixin target (it is not loaded by the game's class loader), so its local variable
# names (read only for inline mixin weaves) can go too. Signature stays: Gson resolves fastutil generics.
FASTUTIL_DROP_ATTRS = DROP_ATTRS | {"LocalVariableTable"}

ACC_STATIC = 0x0008
ACC_INTERFACE = 0x0200
ACC_ABSTRACT = 0x0400
ACC_ENUM = 0x4000


class ClassInfo:
    __slots__ = ("name", "access", "super_name", "interfaces", "data")


def _read_cp(b):
    count = struct.unpack_from(">H", b, 8)[0]
    pos = 10
    utf8 = {}
    classes = {}
    k = 1
    while k < count:
        tag = b[pos]
        pos += 1
        if tag == 1:
            ln = struct.unpack_from(">H", b, pos)[0]
            utf8[k] = bytes(b[pos + 2:pos + 2 + ln]).decode("utf-8", "replace")
            pos += 2 + ln
        elif tag in (3, 4):
            pos += 4
        elif tag in (5, 6):
            pos += 8
            k += 1
        elif tag == 7:
            classes[k] = struct.unpack_from(">H", b, pos)[0]
            pos += 2
        elif tag in (8, 16, 19, 20):
            pos += 2
        elif tag in (9, 10, 11, 12, 17, 18):
            pos += 4
        elif tag == 15:
            pos += 3
        else:
            raise ValueError("bad constant pool tag %d" % tag)
        k += 1
    return pos, utf8, classes


def parse_header(b):
    pos, utf8, classes = _read_cp(b)
    access, this_i, super_i, icount = struct.unpack_from(">HHHH", b, pos)
    name_of = lambda i: utf8.get(classes.get(i)) if i else None
    info = ClassInfo()
    info.name = name_of(this_i)
    info.access = access
    info.super_name = name_of(super_i)
    info.interfaces = [name_of(struct.unpack_from(">H", b, pos + 8 + 2 * j)[0]) for j in range(icount)]
    return info, pos, utf8


def strip_class(b, drop=DROP_ATTRS):
    """Return the class bytes without the attributes in drop (DROP_ATTRS by default; at every level)."""
    pos, utf8, _ = _read_cp(b)
    out = bytearray(b[:pos])
    icount = struct.unpack_from(">H", b, pos + 6)[0]
    hdr_end = pos + 8 + 2 * icount
    out += b[pos:hdr_end]
    pos = hdr_end

    def attrs(pos, sink):
        n = struct.unpack_from(">H", b, pos)[0]
        pos += 2
        kept = []
        for _ in range(n):
            name_i, ln = struct.unpack_from(">HI", b, pos)
            body_start = pos + 6
            body_end = body_start + ln
            name = utf8.get(name_i, "")
            if name in drop:
                pos = body_end
                continue
            if name == "Code":
                code = bytearray()
                code_len = struct.unpack_from(">I", b, body_start + 4)[0]
                p = body_start + 8 + code_len
                code += b[body_start:p]
                exc_len = struct.unpack_from(">H", b, p)[0]
                code += b[p:p + 2 + 8 * exc_len]
                p += 2 + 8 * exc_len
                attrs(p, code)
                kept.append(struct.pack(">HI", name_i, len(code)) + bytes(code))
            else:
                kept.append(bytes(b[pos:body_end]))
            pos = body_end
        sink += struct.pack(">H", len(kept))
        for k in kept:
            sink += k
        return pos

    for _member_kind in range(2):  # fields, then methods
        n = struct.unpack_from(">H", b, pos)[0]
        out += b[pos:pos + 2]
        pos += 2
        for _ in range(n):
            out += b[pos:pos + 6]
            pos += 6
            pos = attrs(pos, out)
    pos = attrs(pos, out)
    if pos != len(b):
        raise ValueError("trailing bytes in class file")
    return bytes(out)


def shippable(name):
    """False for classes the pack must never carry (engine internals, auth, bridge-owned)."""
    if name.startswith(LIB_PREFIXES):
        return "module-info" not in name and "package-info" not in name
    if not name.startswith(PREFIXES) or name.startswith(EXCLUDE_PREFIXES) or name.startswith(AUTH_EXCLUDE):
        return False
    return name not in BRIDGE_OWNED and name.split("$", 1)[0] not in BRIDGE_OWNED


def members(b):
    """(kind, access, name, descriptor) of every field ("F") and method ("M") of a class file."""
    pos, utf8, _ = _read_cp(b)
    icount = struct.unpack_from(">H", b, pos + 6)[0]
    pos += 8 + 2 * icount
    out = []
    for kind in ("F", "M"):
        n = struct.unpack_from(">H", b, pos)[0]
        pos += 2
        for _ in range(n):
            acc, ni, di, ac = struct.unpack_from(">HHHH", b, pos)
            pos += 8
            for _ in range(ac):
                pos += 6 + struct.unpack_from(">I", b, pos + 2)[0]
            out.append((kind, acc, utf8.get(ni), utf8.get(di)))
    return out


def is_static_holder(data):
    """A class with no instance state and no instance methods: constants and static helpers."""
    for kind, acc, name, _ in members(data):
        if not acc & ACC_STATIC and (kind == "F" or name != "<init>"):
            return False
    return True


def is_pure(name, data):
    """No platform reference (IMPURE_CLASSES/IMPURE_PREFIXES) and not a boot or entry class."""
    simple = name.rsplit("/", 1)[-1].split("$", 1)[0]
    if simple == "Main" or simple.endswith("Bootstrap"):
        return False
    _, utf8, classes = _read_cp(data)
    for name_i in classes.values():
        n = utf8.get(name_i) or ""
        while n.startswith("["):
            n = n[1:]
        if n.startswith("L") and n.endswith(";"):
            n = n[1:-1]
        if n in PURE_EXCEPTIONS:
            continue
        if n in IMPURE_CLASSES or n.startswith(IMPURE_PREFIXES):
            return False
    return True


def class_kind(info):
    if info.access & ACC_INTERFACE:
        return "I"
    if info.access & ACC_ENUM:
        return "E"
    if info.access & ACC_ABSTRACT:
        return "A"
    if info.super_name == "java/lang/Record":
        return "R"
    return "C"


def read_list(path=LIST_PATH):
    names = []
    with open(path, "r", encoding="utf-8") as handle:
        for line in handle:
            line = line.strip()
            if line and not line.startswith("#"):
                names.append(line)
    return names


def shadow_names(shadow_list=SHADOW_LIST_PATH):
    """The facaded vanilla classes copied for missing static members (scripts/mc_class_pack_shadow.mjs).
    The generator cannot see the auth exclusions, so those are dropped here."""
    if not shadow_list or not os.path.exists(shadow_list):
        return []
    return [n for n in read_list(shadow_list) if shippable(n)]


def shadow_instance_names(shadow_instance_list=SHADOW_INSTANCE_LIST_PATH):
    """The facaded vanilla classes copied for missing instance methods only (scripts/mc_class_pack_shadow.mjs)."""
    if not shadow_instance_list or not os.path.exists(shadow_instance_list):
        return []
    return [n for n in read_list(shadow_instance_list) if shippable(n)]


def pack_names(list_path=LIST_PATH, lib_list=LIB_LIST_PATH, shadow_list=SHADOW_LIST_PATH, with_libs=True,
               fastutil_list=FASTUTIL_LIST_PATH):
    """Every listed class name the pack holds: the vanilla list, the facade shadow list and, when
    library jars are given, the library and fastutil lists. build() adds the shadows' nested classes."""
    names = read_list(list_path) + shadow_names(shadow_list)
    if with_libs and lib_list and os.path.exists(lib_list):
        names += read_list(lib_list)
    if with_libs and fastutil_list and os.path.exists(fastutil_list):
        names += read_list(fastutil_list)
    return names


_FU_TYPE = re.compile(r"(Int|Long|Float|Double|Byte|Short|Char|Boolean|Object|Reference)")
_FU_PKG = re.compile(r"(ints|longs|floats|doubles|bytes|shorts|chars|booleans|objects)")


def pack_order(name):
    """Zip order: fastutil's classes are one template per element type, so each template's type
    variants go side by side, where gzip's 32 KB window shares them (half the gzipped size)."""
    if name.startswith(FASTUTIL_PREFIX):
        return (1, _FU_TYPE.sub("T", _FU_PKG.sub("P", name)), name)
    return (0, name, name)


def fastutil_closure(fastutil_jar, roots):
    """fastutil classes reachable from roots: supertypes and every class the constant pools name."""
    with zipfile.ZipFile(fastutil_jar) as z:
        present = set(e[:-6] for e in z.namelist() if e.endswith(".class"))
        seen = set()
        stack = [r for r in roots if r.startswith(FASTUTIL_PREFIX)]
        while stack:
            n = stack.pop()
            if n in seen or n not in present:
                continue
            seen.add(n)
            data = z.read(n + ".class")
            info, _, _ = parse_header(data)
            _, utf8, classes = _read_cp(data)
            nxt = [info.super_name] + list(info.interfaces)
            for name_i in classes.values():
                c = utf8.get(name_i) or ""
                while c.startswith("["):
                    c = c[1:]
                if c.startswith("L") and c.endswith(";"):
                    c = c[1:-1]
                nxt.append(c)
            for c in nxt:
                if c and c.startswith(FASTUTIL_PREFIX) and c not in seen:
                    stack.append(c)
    return sorted(seen)


FU_NAME_RE = re.compile(rb"it/unimi/dsi/fastutil/[A-Za-z0-9_/$]+")


def fastutil_roots(vanilla_jar, bridge_js=None, extra=()):
    """Roots for fastutil_closure: what vanilla's classes and the bridge name, plus extra names (the mod
    corpus's references, the current list)."""
    roots = set(extra)
    with zipfile.ZipFile(vanilla_jar) as z:
        for e in z.namelist():
            if e.endswith(".class"):
                roots.update(m.decode() for m in FU_NAME_RE.findall(z.read(e)))
    if bridge_js and os.path.exists(bridge_js):
        src = open(bridge_js, encoding="utf-8").read()
        roots.update(FASTUTIL_PREFIX + m for m in re.findall(r'_FU\+"([A-Za-z0-9_/$]+)"', src))
    return roots


def library_jars(version_json, libraries_dir):
    """Paths of the LIB_ARTIFACTS jars a Minecraft version JSON lists, under a libraries folder."""
    with open(version_json, encoding="utf-8") as handle:
        meta = json.load(handle)
    out = []
    for lib in meta.get("libraries", []):
        parts = str(lib.get("name", "")).split(":")
        if len(parts) < 3 or ":".join(parts[:2]) not in LIB_ARTIFACTS:
            continue
        group, artifact, version = parts[0], parts[1], parts[2]
        path = os.path.join(libraries_dir, *group.split("."), artifact, version, "%s-%s.jar" % (artifact, version))
        if os.path.exists(path):
            out.append(path)
    return out


def build(jar_path, out_path, names=None, report=False, lib_jars=(), shadows=None, instance_shadows=None):
    """Write the stored zip of the listed classes; returns (classes written, bytes). The nested classes
    of each listed vanilla class and shadow (the anonymous codecs and helpers their code constructs)
    come along when they pass the same purity test as the vanilla selection. Instance-method-only copies
    are named in META-INF/shadow-instance.txt."""
    names = read_list() if names is None else names
    shadows = shadow_names() if shadows is None else shadows
    instance_shadows = shadow_instance_names() if instance_shadows is None else instance_shadows
    static_ok = set(names) | set(shadows or ())
    instance_only = sorted(n for n in set(instance_shadows or ()) if n not in static_ok)
    written_names = set()
    written = 0
    skipped = 0
    raw = 0
    buf = io.BytesIO()
    libs = [zipfile.ZipFile(p) for p in lib_jars]
    lib_index = {}
    for lz in libs:
        for entry in lz.namelist():
            if entry.endswith(".class") and entry[:-6].startswith(LIB_PREFIXES):
                lib_index.setdefault(entry, lz)
    with zipfile.ZipFile(jar_path) as jar, zipfile.ZipFile(buf, "w", zipfile.ZIP_STORED) as zout:
        present = set(jar.namelist())
        wanted = set(names) | set(shadows or ())
        outers = tuple(n + "$" for n in wanted if not n.startswith(LIB_PREFIXES))
        inst_outers = tuple(n + "$" for n in instance_only)
        instance_only = set(instance_only)
        wanted |= instance_only
        for entry in present:
            if not entry.endswith(".class"):
                continue
            static_nested = bool(outers) and entry.startswith(outers)
            if not static_nested and not (inst_outers and entry.startswith(inst_outers)):
                continue
            nested = entry[:-6]
            if nested not in wanted and shippable(nested) and is_pure(nested, jar.read(entry)):
                wanted.add(nested)
                # A nested class of an instance-only copy (an enum facade among them) stays instance-only.
                if not static_nested:
                    instance_only.add(nested)
        for name in sorted(wanted, key=pack_order):
            entry = name + ".class"
            source = lib_index.get(entry) if name.startswith(LIB_PREFIXES) else (jar if entry in present else None)
            if source is None or not shippable(name):
                skipped += 1
                continue
            data = source.read(entry)
            slim = strip_class(data, FASTUTIL_DROP_ATTRS if name.startswith(FASTUTIL_PREFIX) else DROP_ATTRS)
            raw += len(data)
            zi = zipfile.ZipInfo(entry, date_time=(2020, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_STORED
            zout.writestr(zi, slim)
            written += 1
            written_names.add(name)
        marker = sorted(n for n in instance_only if n in written_names)
        if marker:
            zi = zipfile.ZipInfo(SHADOW_INSTANCE_ENTRY, date_time=(2020, 1, 1, 0, 0, 0))
            zi.compress_type = zipfile.ZIP_STORED
            zout.writestr(zi, ("\n".join(marker) + "\n").encode("ascii"))
    for lz in libs:
        lz.close()
    payload = buf.getvalue()
    tmp = out_path + ".tmp"
    with open(tmp, "wb") as handle:
        handle.write(payload)
    os.replace(tmp, out_path)
    if report:
        print("mc class pack: %d classes (%d listed names not in this jar), %.2f MB -> %s" % (
            written, skipped, len(payload) / 1e6, out_path))
    return written, len(payload)


def class_refs(data):
    """Internal names of every Minecraft class a class file's constant pool names."""
    _, utf8, classes = _read_cp(data)
    out = set()
    for name_i in classes.values():
        n = utf8.get(name_i) or ""
        while n.startswith("["):
            n = n[1:]
        if n.startswith("L") and n.endswith(";"):
            n = n[1:-1]
        if n.startswith(PREFIXES):
            out.add(n)
    return out


def select(jar_path, refs, missing, touched):
    """The class list rule.

    Every interface, enum and abstract class the bridge has no facade for; every record and every
    constant or static-utility class (is_static_holder) that reaches no platform code (is_pure), so
    mods outside the corpus find them too; records and pure-logic concrete classes (PURE_PREFIXES)
    that a corpus jar names or the harness stubbed; then, to a fixed point, their supertypes and every
    class of those kinds their constant pools name, so a pack class's static initializer
    (TrunkPlacerType registering every trunk placer) finds real classes.
    """
    infos = {}
    with zipfile.ZipFile(jar_path) as jar:
        for entry in jar.namelist():
            if not entry.endswith(".class"):
                continue
            name = entry[:-6]
            if not name.startswith(PREFIXES) or name.endswith("package-info") or name.endswith("module-info"):
                continue
            data = jar.read(entry)
            info, _, _ = parse_header(data)
            info.data = data
            infos[name] = info
    cand = [n for n in missing if n in infos and shippable(n)]
    pure_cache = {}

    def broad(n, kind):
        """Records and constant/static-utility classes that reach no platform code."""
        if n.startswith(UNSAFE) or kind not in "RC":
            return False
        hit = pure_cache.get(n)
        if hit is None:
            data = infos[n].data
            hit = is_pure(n, data) and (kind == "R" or is_static_holder(data))
            pure_cache[n] = hit
        return hit

    chosen = []
    for n in cand:
        kind = class_kind(infos[n])
        hits = refs.get(n, 0)
        if kind in "IEA":
            chosen.append(n)
        elif kind == "R" and (hits >= 1 or n in touched):
            chosen.append(n)
        elif kind == "C" and n.startswith(PURE_PREFIXES) and not n.startswith(UNSAFE) and (hits >= 1 or n in touched):
            chosen.append(n)
        elif n in EXTRA_CLASSES:
            chosen.append(n)
        elif broad(n, kind):
            chosen.append(n)
    def safe(n):
        if n not in missing or n not in infos or not shippable(n):
            return False
        kind = class_kind(infos[n])
        return kind in "IEAR" or (n.startswith(PURE_PREFIXES) and not n.startswith(UNSAFE)) or n in EXTRA_CLASSES or broad(n, kind)

    out = set()
    stack = list(chosen)
    while stack:
        n = stack.pop()
        if n in out or n not in missing or n not in infos or not shippable(n):
            continue
        out.add(n)
        info = infos[n]
        for dep in [info.super_name] + info.interfaces:
            if dep and dep.startswith(PREFIXES):
                stack.append(dep)
        for dep in class_refs(info.data):
            if dep not in out and safe(dep):
                stack.append(dep)
    for n in list(out):
        if class_kind(infos[n]) == "E":
            k = 1
            while (n + "$%d" % k) in infos:
                if shippable(n + "$%d" % k):
                    out.add(n + "$%d" % k)
                k += 1
    return sorted(out)


def main():
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--jar", required=True, help="the official client jar")
    parser.add_argument("--out", help="where to write mc-classes.zip")
    parser.add_argument("--list", default=LIST_PATH, help="class list (default: scripts/mc_class_pack.txt)")
    parser.add_argument("--select", action="store_true", help="regenerate the class list instead of building")
    parser.add_argument("--refs", help="--select: JSON map class -> number of corpus jars referencing it")
    parser.add_argument("--missing", help="--select: JSON list of jar classes the bridge has no facade for")
    parser.add_argument("--touched", help="--select: JSON list of classes the parity harness stubbed")
    parser.add_argument("--lib", action="append", default=[], help="a library jar (repeatable)")
    parser.add_argument("--libs-from", nargs=2, metavar=("VERSION_JSON", "LIBRARIES_DIR"),
                        help="take the library jars from a version JSON and a libraries folder")
    parser.add_argument("--lib-list", default=LIB_LIST_PATH, help="library class list (default: scripts/mc_class_pack_libs.txt)")
    parser.add_argument("--shadow-list", default=SHADOW_LIST_PATH,
                        help="facaded vanilla classes copied for missing static members (default: scripts/mc_class_pack_shadow.txt)")
    parser.add_argument("--fastutil-list", default=FASTUTIL_LIST_PATH,
                        help="fastutil class list (default: scripts/mc_class_pack_fastutil.txt)")
    parser.add_argument("--select-fastutil", metavar="FASTUTIL_JAR",
                        help="regenerate the fastutil list: the closure of what vanilla (--jar), the bridge and --fu-refs name")
    parser.add_argument("--fu-refs", help="--select-fastutil: file of extra root names, one per line (the mod corpus's fastutil references)")
    args = parser.parse_args()
    if args.select_fastutil:
        extra = read_list(args.fastutil_list) if os.path.exists(args.fastutil_list) else []
        if args.fu_refs:
            extra += read_list(args.fu_refs)
        bridge = os.path.join(os.path.dirname(HERE), "target_teavm_263", "wasm-gc", "minecraft-web-jvm-bridge.js")
        names = fastutil_closure(args.select_fastutil, fastutil_roots(args.jar, bridge, extra))
        with open(args.fastutil_list, "w", encoding="utf-8", newline="\n") as h:
            h.write("# fastutil classes the mod translator runs from real bytecode in place of the bridge's facades:\n")
            h.write("# the closure of what vanilla, the bridge and the mod corpus name. Generated by\n")
            h.write("# scripts/mc_class_pack.py --select-fastutil; one internal class name per line.\n")
            for n in names:
                h.write(n + "\n")
        print("wrote %d fastutil class names to %s" % (len(names), args.fastutil_list))
        return 0
    if args.select:
        with open(args.refs, encoding="utf-8") as h:
            refs = json.load(h)
        with open(args.missing, encoding="utf-8") as h:
            missing = set(json.load(h))
        with open(args.touched, encoding="utf-8") as h:
            touched = set(json.load(h))
        names = select(args.jar, refs, missing, touched)
        with open(args.list, "w", encoding="utf-8", newline="\n") as h:
            h.write("# Vanilla classes the mod translator loads from the player's jar when no bridge facade exists.\n")
            h.write("# Generated by scripts/mc_class_pack.py --select; one internal class name per line.\n")
            for n in names:
                h.write(n + "\n")
        print("wrote %d class names to %s" % (len(names), args.list))
        return 0
    if not args.out:
        parser.error("--out is required unless --select is given")
    lib_jars = list(args.lib)
    if args.libs_from:
        lib_jars += library_jars(args.libs_from[0], args.libs_from[1])
    names = pack_names(args.list, args.lib_list, args.shadow_list, with_libs=bool(lib_jars), fastutil_list=args.fastutil_list)
    build(args.jar, args.out, names, report=True, lib_jars=lib_jars)
    return 0


if __name__ == "__main__":
    sys.exit(main())
