"""Assemble an optional, self-contained copy of the staged Java mod engine."""

import base64
import gzip
import hashlib
import json
import re
from pathlib import Path

from .class_pack import MAGIC


_FILES = {
    "wasm": "wasm-gc/classes263m.wasm",
    "translator": "minecraft-web-jvm-translator.js",
    "bridge": "minecraft-web-jvm-bridge.js",
    "classes": "engine/engine-classes.wcp.gz",
    "mixins": "engine/mixin-classes.wcp.gz",
    "table": "engine/engine-table.json.gz",
    "fabric": "engine/fabric-api.jar",
}


def _descriptor(index):
    # Both unminified HTML and the Uglify output contain a literal object.
    # Accept bare object keys, never execute JavaScript from a staged page.
    match = re.search(r"\bwindow\.__minecraftEngineParts\s*=\s*", index)
    if not match:
        raise ValueError("No mod engine declaration in staged index.html. Re-stage this site.")
    literal = re.match(r"null\b|\{(?:[^{}]|\{[^{}]*\})*\}", index[match.end():])
    if not literal:
        raise ValueError("Unrecognised mod engine declaration in staged index.html")
    value = re.sub(r'([,{]\s*)([a-z]+)\s*:', r'\1"\2":', literal[0])
    return json.loads(value)


def _tag(data):
    return hashlib.sha256(data).hexdigest()[:12]


def collect(site):
    """Keep the linked module and its own table, classes and scripts together.

    The JS bridge, translator, SIMD and runtime are already in the main archive.
    All lookup paths here are constants, never input taken from index.html.
    """
    root = Path(site)
    parts = _descriptor((root / "index.html").read_text(encoding="utf8"))
    if parts is None:
        return None
    sizes = parts.get("sizes")
    if not isinstance(sizes, dict) or sizes.keys() != {"classes", "mixins", "table"}:
        raise ValueError("Missing or invalid mod engine part sizes")
    if parts.get("runtime") != "wasm-gc/classes263.wasm-runtime.js" or parts.get("simd") != "minecraft-web-simd-kernels.js":
        raise ValueError("Unexpected mod engine runtime or SIMD script")
    content = {}
    for key, filename in _FILES.items():
        if key == "fabric" and key not in parts:
            continue
        data = (root / filename).read_bytes()
        tag = _tag(data)
        if key == "wasm":
            if not data.startswith(b"\0asm"):
                raise ValueError("Invalid mod engine Wasm")
            engine_tag = tag
            data = gzip.compress(data, compresslevel=6, mtime=0)
        elif key in sizes:
            expanded = gzip.decompress(data)
            if not expanded or len(expanded) != sizes[key]:
                raise ValueError("Incorrect staged size for " + filename)
            if key == "table":
                tag = _tag(expanded)
            elif not expanded.startswith(MAGIC):
                raise ValueError("Unsupported class pack format in " + filename)
            del expanded
            tag = engine_tag + "-" + tag
        if parts.get(key) != filename + "?v=" + tag:
            raise ValueError("Stale or mismatched mod engine component " + filename)
        if key not in ("translator", "bridge"):
            content[key] = base64.b64encode(data).decode("ascii")
    meta = {"sizes": sizes, "fabric": "fabric" in content}
    return json.dumps(meta, separators=(",", ":")), content
