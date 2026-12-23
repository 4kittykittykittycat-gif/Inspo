"""Fetch the official 26.3 client, libraries and assets from Mojang into a launcher-style folder.
Used only while the build runs. Nothing from it is committed or uploaded unencrypted."""
import hashlib, json, sys, time, urllib.request
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

VERSION = "26.3"
MANIFEST = "https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"
root, game_libs = Path(sys.argv[1]), Path(sys.argv[2])


def get(url, path=None, sha1=None):
    if path and path.is_file() and sha1 and hashlib.sha1(path.read_bytes()).hexdigest() == sha1:
        return path.read_bytes()
    for attempt in range(5):
        try:
            with urllib.request.urlopen(url, timeout=60) as r:
                data = r.read()
            if sha1 and hashlib.sha1(data).hexdigest() != sha1:
                raise OSError("checksum mismatch")
            break
        except OSError as err:
            if attempt == 4:
                raise SystemExit("could not fetch %s: %s" % (url, err))
            time.sleep(2 + attempt * 3)
    if path:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(data)
    return data


entry = next(v for v in json.loads(get(MANIFEST))["versions"] if v["id"] == VERSION)
folder = root / "versions" / VERSION
meta = json.loads(get(entry["url"], folder / (VERSION + ".json"), entry["sha1"]))
client = meta["downloads"]["client"]
get(client["url"], folder / (VERSION + ".jar"), client["sha1"])

game_libs.mkdir(parents=True, exist_ok=True)


def library(lib):
    art = lib.get("downloads", {}).get("artifact")
    if not art:
        return
    data = get(art["url"], root / "libraries" / art["path"], art["sha1"])
    if "natives" not in art["path"]:
        (game_libs / Path(art["path"]).name).write_bytes(data)


def asset(digest):
    get("https://resources.download.minecraft.net/%s/%s" % (digest[:2], digest),
        root / "assets/objects" / digest[:2] / digest, digest)


ix = meta["assetIndex"]
index = json.loads(get(ix["url"], root / "assets/indexes" / (ix["id"] + ".json"), ix["sha1"]))
with ThreadPoolExecutor(24) as pool:
    list(pool.map(library, meta["libraries"]))
    list(pool.map(asset, sorted({o["hash"] for o in index["objects"].values()})))
print("Minecraft %s: %d libraries, %d assets" % (VERSION, len(list(game_libs.glob("*.jar"))), len(index["objects"])))
