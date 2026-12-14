"""Packs what the page needs to run the Mixin library: the runner, Mixin, MixinExtras, ASM, and under jdk/ the
signatures of the JDK's classes, which Mixin looks up when it compares types.
  mixin_pack.py --out <zip> --stubs <jar> --api <jar> --classes <dir> <library jar>..."""
import argparse, os, re, zipfile
p = argparse.ArgumentParser()
p.add_argument("--out", required=True); p.add_argument("--stubs", required=True); p.add_argument("--classes", required=True)
p.add_argument("--api", required=True, help="JDK java.compiler API archive from JdkStubs")
p.add_argument("jars", nargs="+")
a = p.parse_args()
entries = {}
for root, _, files in os.walk(a.classes):
    for f in files:
        if f.endswith(".class"):
            path = os.path.join(root, f)
            entries[os.path.relpath(path, a.classes).replace("\\", "/")] = open(path, "rb").read()
keep = ("org/spongepowered/", "com/llamalad7/", "org/objectweb/asm/")
for jar in a.jars:
    with zipfile.ZipFile(jar) as z:
        for n in z.namelist():
            if n.endswith(".class") and n.startswith(keep):
                entries.setdefault(n, z.read(n))
own = len(entries)
# Some runtime Mixin types extend compiler interfaces and call their default
# methods. Keep reachable class files intact, separate from type-only stubs.
# Match internal names in class constants, descriptors and signatures.
api_type = re.compile(rb"javax/(?:tools|annotation/processing|lang/model)/[A-Za-z0-9_$/]+")
with zipfile.ZipFile(a.api) as z:
    pending = list(entries.values())
    names = set(z.namelist())
    while pending:
        for match in api_type.finditer(pending.pop()):
            name = match[0].decode("ascii") + ".class"
            if name in names and name not in entries:
                entries[name] = z.read(name)
                pending.append(entries[name])
api_count = len(entries) - own
with zipfile.ZipFile(a.stubs) as z:
    for n in z.namelist():
        if n.endswith(".class"):
            entries["jdk/" + n] = z.read(n)
with zipfile.ZipFile(a.out, "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for n in sorted(entries):
        i = zipfile.ZipInfo(n, (1980, 1, 1, 0, 0, 0)); i.compress_type = zipfile.ZIP_DEFLATED
        z.writestr(i, entries[n])
print("classes", own, "compiler APIs", api_count, "jdk signatures", len(entries) - own - api_count,
      "bytes", os.path.getsize(a.out))
