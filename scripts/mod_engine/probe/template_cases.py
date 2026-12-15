"""Generate independent structure samples for all the visits in a batch plan."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile
import zipfile


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
SOURCE = HERE / "TemplateSamples.java"
STRUCTURE = re.compile(r"data/[a-z0-9_.-]+/structure/[a-z0-9_./-]+\.nbt")


def sha(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def sources(row, files, client):
    if row["options"].get("template-jar") == "@client":
        return {client.name: (client, sha(client))}
    if "template-jar" in row["options"]:
        raise ValueError("Only @client is supported for external templates")
    jars = {}
    for slug in row["slugs"]:
        item = files[slug]
        path = ROOT / "build/mod-corpus/jars" / (item["sha1"] + ".jar")
        if sha(path) != item["sha256"]:
            raise ValueError(f"Changed archive for {slug}")
        with zipfile.ZipFile(path) as jar:
            if not any(STRUCTURE.fullmatch(key) for key in jar.namelist()):
                continue
        name = item["filename"]
        if name in jars or not name.endswith(".jar") or "/" in name or "\\" in name:
            raise ValueError(f"Invalid or repeated archive name {name}")
        jars[name] = (path, item["sha256"])
    if not jars:
        raise ValueError(f"No structure sources for {row['name']}")
    return jars


def jobs(plan, files, client):
    batches = {}
    for row in plan["packs"]:
        options = {**plan.get("options", {}), **row.get("options", {})}
        output = options.get("templates")
        if output is None:
            continue
        if not re.fullmatch(r"build/[A-Za-z0-9_-][A-Za-z0-9_.-]*\.json", output):
            raise ValueError("Use a structure index directly under build/")
        path = ROOT / output
        jars = sources({**row, "options": options}, files, client)
        if path in batches and batches[path] != jars:
            raise ValueError(f"Different source archives requested for {output}")
        batches[path] = jars
    if not batches:
        raise ValueError("No template cases in this plan")
    return batches


def snapshot(jars, compiler):
    return dict(compiler=compiler, inputs={name: digest for name, (_, digest) in jars.items()})


def cached(path, request):
    record = path.with_suffix(".sources.json")
    if not (path.exists() or record.exists()):
        return False
    if (not path.is_symlink() and not record.is_symlink() and path.is_file() and record.is_file()
            and json.loads(record.read_text("utf-8")) == dict(request, sha256=sha(path))):
        return True
    raise ValueError(f"Changed inputs or incomplete index at {path}. Choose a fresh path.")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--plan", type=Path, required=True)
    parser.add_argument("--jar", type=Path, required=True)
    parser.add_argument("--libraries", type=Path, required=True)
    parser.add_argument("--upgrade-blocks", action="store_true")
    args = parser.parse_args()
    args.jar = args.jar.resolve()
    args.libraries = args.libraries.resolve()
    lock = json.loads((HERE.parent / "corpus-26.3.lock.json").read_text("utf-8"))
    files = {t["slug"]: next(lock["files"][v] for v in t["versions"] if lock["files"][v]["projectId"] == project)
             for project, t in lock["targets"].items()}
    plan = json.loads(args.plan.read_text("utf-8"))
    batches = jobs(plan, files, args.jar)
    dependencies = sorted(args.libraries.glob("*.jar"))
    if not dependencies:
        raise ValueError("No game libraries")
    compiler = dict(source=sha(SOURCE), game=sha(args.jar), upgrade=args.upgrade_blocks,
                    libraries={p.name: sha(p) for p in dependencies},
                    jdk=subprocess.check_output(["java", "--version"], text=True).strip())
    build = ROOT / "build"
    build.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=build) as tmp:
        classes = Path(tmp)
        classpath = os.pathsep.join(map(str, [classes, args.jar, *dependencies]))
        compiled = False
        for index, (path, jars) in enumerate(batches.items()):
            request = snapshot(jars, compiler)
            if cached(path, request):
                print("Rechecked", path.name, flush=True)
                continue
            if not compiled:
                subprocess.run(["javac", "-proc:none", "-cp", classpath, "-d", classes, SOURCE], check=True)
                compiled = True
            work = classes / str(index)
            work.mkdir()
            for name, (original, digest) in jars.items():
                shutil.copyfile(original, work / name)
                if sha(work / name) != digest:
                    raise ValueError(f"Archive changed during extraction: {name}")
            print("Sampling", path.name, flush=True)
            output = work / "samples.json"
            command = ["java", "-Xmx1536m", "-cp", classpath, "TemplateSamples"]
            if args.upgrade_blocks:
                command.append("--upgrade-blocks")
            subprocess.run([*command, output, *(work / name for name in jars)], cwd=work, check=True)
            data = json.loads(output.read_text("utf-8"))
            if data["archives"] != request["inputs"] or not data["templates"]:
                raise ValueError(f"Unexpected sources for {path}")
            record = work / "sources.json"
            record.write_text(json.dumps(dict(request, sha256=sha(output)), indent=2) + "\n", "utf-8")
            # Never replace an index or receipt left by an earlier run.
            os.link(output, path)
            os.link(record, path.with_suffix(".sources.json"))


if __name__ == "__main__":
    main()
