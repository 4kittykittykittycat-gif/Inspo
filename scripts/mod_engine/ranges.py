"""Locate edited members in generated Java sources without requiring a raw source cache."""
import hashlib
import json
from pathlib import Path
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from verify_patches_composition import ins_len


def edit_ranges(text, edits):
    # Edits use Python character indices in the original file. Ported.java
    # compares against javac's UTF-16 offsets with CRLF counted as one unit.
    positions = []
    delta = 0
    for edit in edits:
        start = edit["start"] + delta
        size = ins_len(edit["insert"])
        positions.extend((start, start + size))
        delta += size - edit["delete"]
    previous = total = 0
    offsets = []
    for end in positions:
        if not previous <= end <= len(text):
            raise ValueError(f"Invalid edit position {end}")
        part = text[previous:end]
        total += len(part.encode("utf-16-le")) // 2 - part.count("\r\n")
        if part.endswith("\r") and text[end:end + 1] == "\n":
            total -= 1
        offsets.append(total)
        previous = end
    return ",".join(f"{a}-{b}" for a, b in zip(offsets[::2], offsets[1::2]))


def build(repo, output):
    manifest = json.loads((repo / "patches/manifest.json").read_text(encoding="utf-8"))
    with output.open("w", encoding="utf-8", newline="\n") as out:
        for name, entry in manifest["classes"].items():
            # A compiled TeaVM twin shadows the corresponding reconstructed class.
            outputs = entry["outputs"]
            item = next((o for o in outputs if o["path"].startswith("target_teavm_263/")), outputs[0])
            source = repo / item["path"]
            data = source.read_bytes()
            if hashlib.sha256(data).hexdigest() != item["sha256"]:
                raise ValueError(f"Source does not match the patch manifest: {source}")
            patch = json.loads((repo / "patches" / item["edits"]).read_text(encoding="utf-8"))
            edits = patch["edits"] if isinstance(patch, dict) else patch
            ranges = edit_ranges(data.decode("utf-8"), edits)
            print(name, source.as_posix(), ranges, item["path"], sep="\t", file=out)
    print(len(manifest["classes"]), "patched classes")


if __name__ == "__main__":
    build(Path(sys.argv[1]).resolve(), Path(sys.argv[2]))
