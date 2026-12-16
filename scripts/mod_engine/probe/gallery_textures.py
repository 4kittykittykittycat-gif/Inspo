"""Compare gallery canvas captures with the exact paintings in the locked JAR.

Run alongside the action audit. This never creates or changes a screenshot.
"""

import argparse
import hashlib
import io
import json
import math
from pathlib import Path
import re
import zipfile

from PIL import Image

ROOT = Path(__file__).resolve().parents[3]
MIN_SCORE = 0.92


def digest(data):
    return hashlib.sha256(data).hexdigest()


def projection(frame_size, texture_size):
    """One center per texel for the driver's head-on, 70 degree vertical view."""
    width, height = frame_size
    # Eye at y+1.62, painting centered at y+1.5 on the front of a 1/16 block.
    scale = height / (2 * (2.5 - 1 / 16) * math.tan(math.radians(35)))
    tw, th = texture_size
    for y in range(th):
        for x in range(tw):
            px = int(width / 2 + scale * (x + 0.5 - tw / 2) / 16)
            py = int(height / 2 + scale * (0.12 + (y + 0.5 - th / 2) / 16))
            if not (1 <= px < width - 1 and 1 <= py < height - 1):
                raise ValueError("Painting outside the viewport")
            yield px, py


def correlation(reference, observed):
    """Reject a blank frame, color changes and spatial mismatch, tolerate shading."""
    if len(reference) != len(observed) or not reference:
        raise ValueError("Mismatched pixel counts")
    left = right = dot = 0
    for a, b in zip(zip(*reference), zip(*observed)):
        left += sum(v*v for v in a) - sum(a)**2 / len(a)
        right += sum(v*v for v in b) - sum(b)**2 / len(b)
        dot += sum(x*y for x, y in zip(a, b)) - sum(a)*sum(b) / len(a)
    if min(left, right) < len(reference) * 3 * 4**2:
        raise ValueError("Insufficient contrast")
    return dot / math.sqrt(left * right)


def resource(identity):
    if not re.fullmatch(r"[a-z0-9._-]+:[a-z0-9._/-]+", identity):
        raise ValueError("Invalid resource name")
    return identity.split(":")


def read_texture(archive, art):
    namespace, key = resource(art["variant"])
    variant = json.loads(archive.read(f"data/{namespace}/painting_variant/{key}.json"))
    size = variant["width"], variant["height"]
    if size != (art["width"], art["height"]) or any(n not in (1, 3) for n in size):
        raise ValueError("Variant bounds disagree")
    ns, asset = resource(variant["asset_id"])
    raw = archive.read(f"assets/{ns}/textures/painting/{asset}.png")
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != "PNG" or image.size != tuple(n * 16 for n in size):
            raise ValueError("Expected a static 16 texel per block texture")
        if image.convert("RGBA").getextrema()[3] != (255, 255):
            raise ValueError("Expected an opaque painting")
        return digest(raw), image.convert("RGB")


def compare(texture, frame):
    reference, observed = [], []
    for i, (px, py) in enumerate(projection(frame.size, texture.size)):
        reference.append(texture.getpixel((i % texture.width, i // texture.width)))
        patch = [frame.getpixel((x, y)) for y in range(py-1, py+2) for x in range(px-1, px+2)]
        observed.append(tuple(sum(channel) / 9 for channel in zip(*patch)))
    score = correlation(reference, observed)
    if not score >= MIN_SCORE:
        raise ValueError(f"Texture correlation {score:.6f} below {MIN_SCORE}")
    return score


def check(path, slug, lock, jars):
    data = path.read_bytes()
    run = json.loads(data)
    if not (run["ok"] is True and run["finished"] is True and slug in run["slugs"]
            and re.fullmatch(r"[a-zA-Z0-9_.-]+", run["name"]) and path.name == run["name"]+".json"):
        raise ValueError("Expected a complete report for this archive")
    matches = [row for row in lock["files"].values() if row["slug"] == slug
               and run["archives"].get(row["filename"]) == row["sha256"]]
    if len(matches) != 1:
        raise ValueError("Expected a single locked archive")
    row = matches[0]
    jar = (jars / (row["sha1"]+".jar")).read_bytes()
    if digest(jar) != row["sha256"]:
        raise ValueError("Local archive does not match the recording")
    spec = run["check"]["gallery"]
    if not 2 <= len(spec) <= 4 or len({art["variant"] for art in spec}) != len(spec):
        raise ValueError("Expected distinct variants")
    frames = []
    with zipfile.ZipFile(io.BytesIO(jar)) as archive:
        for n, art in enumerate(spec, 1):
            source, texture = read_texture(archive, art)
            for phase in ("mounted", "restored"):
                key = f"gallery-{phase}-{n}"
                if run["canvasCaptures"].count(key) != 1:
                    raise ValueError("Missing or duplicate capture "+key)
                name = run["name"] + "-" + key + ".jpg"
                raw = (path.parent / name).read_bytes()
                with Image.open(io.BytesIO(raw)) as image:
                    if image.format != "JPEG":
                        raise ValueError("Expected JPEG canvas capture")
                    try:
                        score = compare(texture, image.convert("RGB"))
                    except ValueError as exc:
                        raise ValueError(f"{name} {exc}") from exc
                frames.append(dict(file=name, sha256=digest(raw), variant=art["variant"],
                                   source=source, correlation=score))
    return dict(report=digest(data), archive=row["sha256"], frames=frames)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("report", type=Path)
    parser.add_argument("slug")
    args = parser.parse_args()
    corpus = Path(__file__).resolve().parents[1] / "corpus-26.3.lock.json"
    print(json.dumps(check(args.report, args.slug, json.loads(corpus.read_bytes()),
                           ROOT / "build/mod-corpus/jars"), indent=2))
