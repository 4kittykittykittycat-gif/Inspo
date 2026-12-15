"""Compile the optional read-only Fabric observer. Package only our class and manifest."""
import argparse
import os
import subprocess
import tempfile
import zipfile
from pathlib import Path

SOURCE = Path(__file__).resolve().parent


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--jar", type=Path, required=True)
    parser.add_argument("--libraries", type=Path, required=True)
    parser.add_argument("--fabric-loader", type=Path, required=True)
    parser.add_argument("--fabric-api", type=Path, required=True)
    parser.add_argument("--out", type=Path, default=Path("build/world-probe.jar"))
    args = parser.parse_args()
    args.out.parent.mkdir(exist_ok=True, parents=True)
    with tempfile.TemporaryDirectory(prefix="world-probe-") as tmp:
        root = Path(tmp)
        with zipfile.ZipFile(args.fabric_api) as api:
            for module in ("fabric-api-base", "fabric-lifecycle-events-v1", "fabric-events-interaction-v0", "fabric-entity-events-v1"):
                [entry] = [k for k in api.namelist() if k.startswith("META-INF/jars/" + module + "-") and k.endswith(".jar")]
                (root / (module + ".jar")).write_bytes(api.read(entry))
        cp = os.pathsep.join(map(str, [args.jar, args.libraries / "*", args.fabric_loader, root / "*"]))
        subprocess.run(["javac", "-proc:none", "--release", "25", "-cp", cp, "-d", tmp,
                        str(SOURCE / "WorldProbe.java")], check=True)
        with zipfile.ZipFile(args.out, "w") as jar:
            for path, name in [(SOURCE / "fabric.mod.json", "fabric.mod.json"),
                               (root / "webcraft/test/WorldProbe.class", "webcraft/test/WorldProbe.class")]:
                jar.writestr(zipfile.ZipInfo(name), path.read_bytes())


if __name__ == "__main__":
    main()
