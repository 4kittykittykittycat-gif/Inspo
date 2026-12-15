"""Offline packaging checks on small synthetic stage files, without game assets."""

import base64
import gzip
import hashlib
import json
from pathlib import Path
import re
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from mod_engine import offline


class EnginePayload(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.site = Path(tmp.name)
        self.files = {
            "wasm": ("wasm-gc/classes263m.wasm", b"\0asm\x01\0\0\0"),
            "translator": ("minecraft-web-jvm-translator.js", b"translator"),
            "bridge": ("minecraft-web-jvm-bridge.js", b"bridge"),
            "classes": ("engine/engine-classes.wcp.gz", offline.MAGIC + b"classes"),
            "mixins": ("engine/mixin-classes.wcp.gz", offline.MAGIC + b"mixins"),
            "table": ("engine/engine-table.json.gz", b'{"chunk":256}'),
            "fabric": ("engine/fabric-api.jar", b"test-archive"),
        }
        self.parts = {"sizes": {}, "runtime": "wasm-gc/classes263.wasm-runtime.js",
                      "simd": "minecraft-web-simd-kernels.js"}
        for key, (filename, raw) in self.files.items():
            data = raw
            if filename.endswith(".gz"):
                self.parts["sizes"][key] = len(raw)
                data = gzip.compress(raw)
            tag = hashlib.sha256(raw if key == "table" else data).hexdigest()[:12]
            if key == "wasm":
                engine = tag
            if filename.endswith(".gz"):
                tag = engine + "-" + tag
            self.parts[key] = filename + "?v=" + tag
            path = self.site / filename
            path.parent.mkdir(exist_ok=True)
            path.write_bytes(data)

    def write_page(self, value):
        (self.site / "index.html").write_text("window.__minecraftEngineParts = " + value + ";")

    def test_no_engine(self):
        # Even a stale engine directory must not activate a vanilla stage.
        self.write_page("null")
        self.assertIsNone(offline.collect(self.site))

    def test_round_trip(self):
        for minified in (True, False):
            for fabric in (True, False):
                parts = self.parts.copy()
                if not fabric:
                    del parts["fabric"]
                literal = json.dumps(parts, separators=(",", ":"))
                if minified:
                    literal = re.sub(r'"([a-z]+)":', r"\1:", literal)
                self.write_page(literal)
                meta, result = offline.collect(self.site)
                self.assertEqual(json.loads(meta), {"sizes": parts["sizes"], "fabric": fabric})
                self.assertEqual(set(result), {"classes", "mixins", "wasm", "table"} | ({"fabric"} if fabric else set()))
                for key, encoded in result.items():
                    data = base64.b64decode(encoded, validate=True)
                    self.assertEqual(data if key == "fabric" else gzip.decompress(data), self.files[key][1])

    def test_stale_or_external_parts(self):
        for key in self.files:
            self.write_page(json.dumps({**self.parts, key: self.parts[key] + "0"}))
            with self.assertRaisesRegex(ValueError, "mismatched"):
                offline.collect(self.site)
        for bad in ["../file", "https://example.invalid/classpack"]:
            self.write_page(json.dumps({**self.parts, "classes": bad}))
            with self.assertRaisesRegex(ValueError, "mismatched"):
                offline.collect(self.site)
        self.parts["sizes"]["mixins"] += 1
        self.write_page(json.dumps(self.parts))
        with self.assertRaisesRegex(ValueError, "size"):
            offline.collect(self.site)

    def test_missing_or_bad_input(self):
        self.write_page("getOtherEngine()")
        with self.assertRaisesRegex(ValueError, "declaration"):
            offline.collect(self.site)
        self.write_page(json.dumps(self.parts))
        (self.site / self.files["mixins"][0]).write_bytes(b"truncated")
        with self.assertRaises(gzip.BadGzipFile):
            offline.collect(self.site)


if __name__ == "__main__":
    unittest.main()
