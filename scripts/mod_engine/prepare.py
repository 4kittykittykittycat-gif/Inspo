"""Prepare the two class packs for a linked mod engine, using local build inputs."""
import argparse
import os
from pathlib import Path
import shutil
import subprocess
import sys
import tempfile

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[1]
TARGET = REPO / "target_teavm_263"


def run(*args, **kwargs):
    subprocess.run([str(a) for a in args], cwd=REPO, check=True, **kwargs)


def prepare(args):
    java = args.jdk / "bin/java"
    javac = args.jdk / "bin/javac"
    classes = TARGET / "build/classes/java/main"
    game = REPO / "game263/build/libs/game263-reconstructed-flipped.jar"
    table = TARGET / "build/mod-engine/engine-table.json"
    wasm = TARGET / "javascript-wasm-gc/wasm-gc/classes263m.wasm"
    inputs = [classes, game, table, wasm, args.jar]
    for path in inputs:
        if not path.exists():
            raise FileNotFoundError(path)
    libs = sorted(args.mixin_libs.glob("*.jar"))
    libs = [p for p in libs if p.name.startswith(("asm-", "sponge-mixin-", "mixinextras-"))]
    game_libs = sorted(args.libraries.glob("*.jar"))
    for library in ("commons-compress", "jopt-simple"):
        if not any(p.name.startswith(library + "-") for p in game_libs):
            raise ValueError(f"Missing {library} in the local game library directory")
    cp = os.pathsep.join(map(str, libs))
    args.out.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="mod-packs-", dir=args.out.parent) as tmp:
        work = Path(tmp)
        runner = work / "runner"
        tools = work / "tools"
        paths = work / "ranges.txt"
        changes = work / "changed.txt"
        port = work / "ported.zip"
        stubs = work / "jdkstubs.jar"
        compiler_api = work / "compiler-api.jar"
        names = work / "names.wcn"
        compile_args = [javac, "--release", "21", "-proc:none", "-cp", cp, "-d"]
        run(*compile_args, runner, *sorted((HERE / "mixin").glob("*.java")))
        run(*compile_args, tools, HERE / "Ported.java", HERE / "PortPack.java", HERE / "JdkStubs.java",
            HERE / "JdkNames.java")
        launch = [java, "-cp", str(tools) + os.pathsep + cp]
        run(*launch, "JdkStubs", stubs, compiler_api)
        run(*launch, "JdkNames", names)
        run(sys.executable, HERE / "mixin_pack.py", "--out", work / "mixin-classes.zip",
            "--stubs", stubs, "--api", compiler_api, "--classes", runner, *libs)
        run(sys.executable, HERE / "ranges.py", REPO.as_posix(), paths)
        with changes.open("wb") as output:
            run(*launch, "Ported", paths, classes, game, stdout=output)
        run(*launch, "PortPack", args.jar, changes, port, HERE / "engine.txt", classes, game)
        run(sys.executable, HERE / "engine_pack.py", "--jar", args.jar, "--table", table,
            "--jdk-names", names,
            "--browser-classes", classes,
            "--ported", port, "--out", work / "engine-classes.zip",
            *(opt for path in game_libs for opt in ("--lib", path)))
        for path in [wasm, table, work / "engine-classes.zip", work / "mixin-classes.zip"]:
            shutil.copyfile(path, args.out / path.name)
        if args.fabric_api:
            shutil.copyfile(args.fabric_api, args.out / "fabric-api.jar")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jdk", type=Path, required=True, help="JDK 25 home")
    parser.add_argument("--jar", type=Path, required=True, help="Original client jar")
    parser.add_argument("--libraries", type=Path, required=True, help="Directory of game library jars")
    parser.add_argument("--mixin-libs", type=Path, required=True, help="Directory of ASM, Mixin and MixinExtras jars")
    parser.add_argument("--fabric-api", type=Path)
    parser.add_argument("--out", type=Path, required=True, help="Directory passed to stage_site.py --mod-engine")
    args = parser.parse_args()
    for name, value in vars(args).items():
        if isinstance(value, Path):
            setattr(args, name, value.resolve())
    prepare(args)
