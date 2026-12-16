#!/usr/bin/env python3
"""Build the class pack for the engine made for mods.

There, mods run on the game's own classes: the engine does the work and JavaScript calls it through a table
(EngineWeaver.java). The translator still needs the class files. They give names, annotations and generic types, they
are what mixins are applied to, and methods a mixin changed run from them. So this pack holds every class of the game
and of the libraries the table covers, taken from the player's own client jar and library jars, not only the ones
without a stand-in (scripts/mc_class_pack.py, whose rules about account classes and debug attributes apply here too).

Classes this port changed are in it twice: as Mojang made them, and under port/ with the port's method bodies put in
(PortPack.java), which is what goes with the engine. port/classes.json says what is the port's.

port/readers.json lists, for every field whose type the table has no class for, the methods that read it. A value of
such a type that JavaScript made cannot be put into the engine's field; it then stays in JavaScript, and so must the
methods that read it.

    python scripts/mod_engine/engine_pack.py --jar <26.3.jar> --lib <jar> ... --table engine-table.json \\
        --ported ported.zip --out pack.zip
"""
import argparse
import json
import os
import struct
import sys
import zipfile

HERE = os.path.dirname(os.path.abspath(__file__))
sys.path.insert(0, os.path.dirname(HERE))
import mc_class_pack as base  # noqa: E402

GAME = ("net/minecraft/", "com/mojang/")
# Never in a pack: account classes (base.AUTH_EXCLUDE), and what only a desktop start needs.
SKIP = ("com/mojang/authlib/", "com/mojang/realmsclient/", "net/minecraft/client/main/", "net/minecraft/obfuscate/",
        "com/mojang/jtracy/", "com/mojang/logging/")
LIBS = ("com/google/common/", "com/google/thirdparty/", "com/google/gson/", "org/apache/commons/lang3/",
        "org/apache/commons/io/", "org/apache/commons/codec/", "org/apache/commons/compress/",
        "com/mojang/util/", "com/mojang/brigadier/", "joptsimple/",
        "com/mojang/serialization/", "com/mojang/datafixers/", "it/unimi/dsi/fastutil/", "org/joml/")


def wanted(name, table, fastutil):
    """Whether a class goes in."""
    if "module-info" in name or "package-info" in name or name.startswith(base.AUTH_EXCLUDE) or name.startswith(SKIP):
        return False
    if name in table:
        return True
    if name.startswith("it/unimi/dsi/fastutil/"):
        return name in fastutil
    return name.startswith(GAME) or name.startswith(LIBS)


def parents(data):
    """The superclass and the interfaces of a class file."""
    count = struct.unpack(">H", data[8:10])[0]
    at, i = 10, 1
    pool = [None] * count
    while i < count:
        tag = data[at]
        if tag == 1:
            size = struct.unpack(">H", data[at + 1:at + 3])[0]
            pool[i] = data[at + 3:at + 3 + size].decode("utf-8", "replace")
            at += 3 + size
        elif tag in (7, 8, 16, 19, 20):
            pool[i] = struct.unpack(">H", data[at + 1:at + 3])[0]
            at += 3
        elif tag in (5, 6):
            at += 9
            i += 1
        else:
            at += 4 if tag == 15 else 5
        i += 1
    above, n = struct.unpack(">HH", data[at + 4:at + 8])
    return [pool[pool[k]] for k in (above,) + struct.unpack(">%dH" % n, data[at + 8:at + 8 + 2 * n]) if k]


# Bytes each instruction takes, where that is not one; switches and "wide" are worked out in code_reads.
SIZES = {0x10: 2, 0x12: 2, 0xa9: 2, 0xbc: 2, 0x11: 3, 0x13: 3, 0x14: 3, 0x84: 3, 0xa7: 3, 0xa8: 3, 0xbb: 3, 0xbd: 3,
         0xc0: 3, 0xc1: 3, 0xc6: 3, 0xc7: 3, 0xc5: 4, 0xb9: 5, 0xba: 5, 0xc8: 5, 0xc9: 5}
SIZES.update({op: 2 for op in list(range(0x15, 0x1a)) + list(range(0x36, 0x3b))})
SIZES.update({op: 3 for op in list(range(0x99, 0xa7)) + list(range(0xb2, 0xb9))})
# Field types that always get across: nothing has to be known about who reads them.
PLAIN = ("java/lang/String", "java/lang/Object", "java/lang/Class", "java/lang/Integer", "java/lang/Long", "java/lang/Float",
         "java/lang/Double", "java/lang/Boolean", "java/lang/Byte", "java/lang/Short", "java/lang/Character",
         "java/util/Optional", "java/util/OptionalInt", "java/util/OptionalLong", "java/util/OptionalDouble", "java/util/UUID")


def code_reads(data):
    """The fields each method of a class file reads: [(method name + descriptor, {(owner, field name)})]."""
    count = struct.unpack(">H", data[8:10])[0]
    at, i = 10, 1
    pool = [None] * count
    while i < count:
        tag = data[at]
        if tag == 1:
            size = struct.unpack(">H", data[at + 1:at + 3])[0]
            pool[i] = data[at + 3:at + 3 + size].decode("utf-8", "replace")
            at += 3 + size
        elif tag in (7, 8, 16, 19, 20):
            pool[i] = struct.unpack(">H", data[at + 1:at + 3])[0]
            at += 3
        elif tag in (9, 10, 11, 12, 17, 18):
            pool[i] = struct.unpack(">HH", data[at + 1:at + 5])
            at += 5
        elif tag in (5, 6):
            at += 9
            i += 1
        else:
            at += 4 if tag == 15 else 5
        i += 1
    at += 6
    at += 2 + 2 * struct.unpack(">H", data[at:at + 2])[0]

    n = struct.unpack(">H", data[at:at + 2])[0]
    at += 2
    for _ in range(n):
        k = struct.unpack(">H", data[at + 6:at + 8])[0]
        at += 8
        for _ in range(k):
            at += 6 + struct.unpack(">I", data[at + 2:at + 6])[0]
    out = []
    n = struct.unpack(">H", data[at:at + 2])[0]
    at += 2
    for _ in range(n):
        name, desc, k = struct.unpack(">HHH", data[at + 2:at + 8])
        at += 8
        reads = set()
        for _ in range(k):
            what, size = struct.unpack(">HI", data[at:at + 6])
            if pool[what] == "Code":
                p = at + 14
                start, end = p, p + struct.unpack(">I", data[at + 10:at + 14])[0]
                while p < end:
                    op = data[p]
                    if op in (0xb2, 0xb4):
                        owner, nt = pool[struct.unpack(">H", data[p + 1:p + 3])[0]]
                        reads.add((pool[pool[owner]], pool[pool[nt][0]]))
                    if op == 0xaa:
                        q = p + 1 + (-(p + 1 - start)) % 4
                        low, high = struct.unpack(">ii", data[q + 4:q + 12])
                        p = q + 12 + 4 * (high - low + 1)
                    elif op == 0xab:
                        q = p + 1 + (-(p + 1 - start)) % 4
                        p = q + 8 + 8 * struct.unpack(">i", data[q + 4:q + 8])[0]
                    elif op == 0xc4:
                        p += 6 if data[p + 1] == 0x84 else 4
                    else:
                        p += SIZES.get(op, 1)
            at += 6 + size
        if reads:
            out.append((pool[name] + pool[desc], reads))
    return out


def readers(t, files, ours):
    """Who reads the fields whose type the table has no class for: {"class.field": ["class.method", ...]}."""
    strings = t["strings"]
    known = {strings[c[0]] for c in t["classes"]}
    kept = set()
    for c in t["classes"]:
        if c[3] == 1:
            continue
        for i in range(0, len(c[6]), 4):
            d = strings[c[6][i + 1]].lstrip("[")
            if d.startswith("L") and d[1:-1] not in known and d[1:-1] not in PLAIN:
                kept.add((strings[c[0]], strings[c[6][i]]))
    found = {}
    for name in sorted(files):
        data = ours.get("port/" + name + ".class") or files[name]
        for method, reads in code_reads(data):
            for field in reads & kept:
                found.setdefault(field[0] + "." + field[1], []).append(name + "." + method)
    return found


def ported(path, table, fastutil):
    """The entries for the classes the port changed."""
    entries, notes = {}, {}
    with zipfile.ZipFile(path) as z:
        for name, note in sorted(json.loads(z.read("ported.json")).items()):
            if wanted(name, table, fastutil):
                notes[name] = note
                entries["port/" + name + ".class"] = base.strip_class(z.read(name + ".class"))
    entries["port/classes.json"] = json.dumps(notes, separators=(",", ":")).encode("utf-8")
    return entries


def build(jar, libs, table_path, out, report=True, ported_path=None, browser_classes=None, jdk_names=None):
    with open(table_path, encoding="utf-8") as h:
        t = json.load(h)
    table = {t["strings"][c[0]] for c in t["classes"] if c[3] != 1}
    fastutil = set(base.read_list(base.FASTUTIL_LIST_PATH))
    files, others = {}, {}
    # The browser provides its own LWJGL implementation. Load its actual
    # version information even when desktop native libraries are absent.
    if browser_classes:
        name = "org/lwjgl/Version"
        with open(os.path.join(browser_classes, name + ".class"), "rb") as stream:
            files[name] = base.strip_class(stream.read(), base.DROP_ATTRS)
    jars = [zipfile.ZipFile(path) for path in [jar] + list(libs)]

    def add(name, z):
        files[name] = base.strip_class(z.read(name + ".class"), base.FASTUTIL_DROP_ATTRS if name.startswith("it/unimi/") else base.DROP_ATTRS)

    for z in jars:
        for n in z.namelist():
            name = n[:-6]
            if n.endswith(".class") and not n.startswith("META-INF/"):
                if name not in files and wanted(name, table, fastutil):
                    add(name, z)
                others.setdefault(name, z)
    # A class is of no use without the ones it extends, wherever they come from.
    todo = list(files)
    while todo:
        for name in parents(files[todo.pop()]):
            if name not in files and name in others and not name.startswith(base.AUTH_EXCLUDE + ("com/mojang/authlib/",)):
                add(name, others[name])
                todo.append(name)
    # A mod can read game definitions before the client has fetched the
    # server data packs. Keep the original JSON files in the local pack so
    # both realms see the same class path and Fabric container at startup.
    resources = {n: jars[0].read(n) for n in jars[0].namelist()
                 if n == "version.json" or (n.startswith(("data/", "assets/")) and n.endswith(".json"))} if out else {}
    # Use the same archive that supplied the parser. Local-variable analysis
    # needs the converter hierarchy, and the parser reads both message bundles.
    if out and "joptsimple/OptionParser" in others:
        parser = others["joptsimple/OptionParser"]
        for key in ("joptsimple/ExceptionMessages.properties", "joptsimple/HelpFormatterMessages.properties"):
            resources[key] = parser.read(key)
    for z in jars:
        z.close()
    if not out:
        return files
    ours = ported(ported_path, table, fastutil) if ported_path else {}
    ours.update(resources)
    who = readers(t, files, ours)
    ours["port/readers.json"] = json.dumps(who, separators=(",", ":"), sort_keys=True).encode("utf-8")
    if jdk_names:
        with open(jdk_names, "rb") as data:
            ours["jdk/names.wcn"] = data.read()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_STORED) as z:
        for name in sorted(files):
            z.writestr(zipfile.ZipInfo(name + ".class", (1980, 1, 1, 0, 0, 0)), files[name])
        for name in sorted(ours):
            z.writestr(zipfile.ZipInfo(name, (1980, 1, 1, 0, 0, 0)), ours[name])
    if report:
        lacking = [name for name in sorted(table - set(files)) if "port/" + name + ".class" not in ours]
        print("%d classes, %d changed by the port, %.1f MB; %d classes of the table have no class file; readers of %d fields" % (
            len(files), sum(1 for n in ours if n.endswith(".class")), os.path.getsize(out) / 1e6, len(lacking), len(who)))
    return files


def main():
    ap = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    ap.add_argument("--jar", required=True)
    ap.add_argument("--lib", action="append", default=[])
    ap.add_argument("--table", required=True)
    ap.add_argument("--ported")
    ap.add_argument("--browser-classes")
    ap.add_argument("--jdk-names", help="Explicit character names generated from the target JDK")
    ap.add_argument("--out", required=True)
    a = ap.parse_args()
    build(a.jar, a.lib, a.table, a.out, ported_path=a.ported, browser_classes=a.browser_classes,
          jdk_names=a.jdk_names)
    return 0


if __name__ == "__main__":
    sys.exit(main())
