"""Extend the shared engine hook list from local JARs without running mod code."""
import argparse
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
sys.path.insert(0, str(HERE))
from engine_pack import SKIP, base


def jars_from_corpus(root):
    for target in json.loads((root / "corpus.json").read_bytes())["targets"].values():
        for entry in target["items"]:
            digest = entry["sha1"]
            if not re.fullmatch("[0-9a-fA-F]{40}", digest):
                raise ValueError("Invalid JAR digest")
            yield root / "jars" / (digest + ".jar")


def select_hooks(table, candidates):
    strings = table["strings"]
    owners = {strings[row[0]]: row for row in table["classes"] if row[3] != 1}
    for rule in candidates:
        _, owner, selector = rule.split()
        if owner not in owners or owner.startswith(base.AUTH_EXCLUDE + SKIP):
            continue
        yield rule
        # If a port changed the descriptor, let the weaver prepare all overloads.
        # Runtime dispatch still has to find a compatible method.
        name, sep, tail = selector.partition("(")
        if sep:
            methods = owners[owner][5]
            if not any(strings[methods[i]] == name and strings[methods[i+1]] == "(" + tail
                       for i in range(0, len(methods), 4)):
                yield f"mixin {owner} {name}"


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jdk", type=Path, required=True)
    parser.add_argument("--mixin-libs", type=Path, required=True)
    parser.add_argument("--table", type=Path, default=ROOT / "target_teavm_263/build/mod-engine/engine-table.json")
    parser.add_argument("--corpus", type=Path, help="Directory containing corpus.json and jars/")
    parser.add_argument("--out", type=Path, default=HERE / "mixins.txt")
    parser.add_argument("jars", type=Path, nargs="*")
    args = parser.parse_args()
    jars = set(args.jars)
    if args.corpus:
        jars.update(jars_from_corpus(args.corpus))
    if not jars:
        parser.error("Supply local JARs or --corpus")
    cp = os.pathsep.join(str(p.resolve()) for p in sorted(args.mixin_libs.glob("asm-*.jar")))
    with tempfile.TemporaryDirectory() as tmp:
        paths, output = Path(tmp) / "paths.txt", Path(tmp) / "hooks.txt"
        paths.write_text("".join(f"{p.resolve(strict=True)}\n" for p in sorted(jars)), encoding="utf-8")
        subprocess.run([args.jdk / "bin/javac", "--release", "21", "-proc:none", "-cp", cp, "-d",
                        tmp, HERE / "HookIndex.java"], check=True)
        subprocess.run([args.jdk / "bin/java", "-Xmx700m", "-cp", tmp + os.pathsep + cp, "HookIndex",
                        HERE / "engine.txt", paths, output], check=True)
        hooks = set(select_hooks(json.loads(args.table.read_bytes()), output.read_text(encoding="utf-8").splitlines()))
    # Preserve manual rules and targets from earlier scans, including absent optional dependencies.
    lines = (HERE / "mixins.txt").read_text(encoding="utf-8").splitlines()
    comments = [line for line in lines if line.startswith("#")]
    previous = {line for line in lines if line.startswith("mixin ")}
    args.out.write_text("\n".join(comments + sorted(previous | hooks)) + "\n", encoding="utf-8", newline="\n")
    print(f"{len(jars)} JARs, {len(hooks - previous)} new rules, {len(previous | hooks)} total")


if __name__ == "__main__":
    main()
