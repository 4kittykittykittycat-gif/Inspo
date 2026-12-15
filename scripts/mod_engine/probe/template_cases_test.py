"""Run with python3 scripts/mod_engine/probe/template_cases_test.py."""
import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
from zipfile import ZipFile

import template_cases as cases


class Samples(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.root = Path(folder.name)
        patcher = patch.object(cases, "ROOT", self.root)
        patcher.start()
        self.addCleanup(patcher.stop)
        jars = self.root / "build/mod-corpus/jars"
        jars.mkdir(parents=True)
        self.client = self.root / "client.jar"
        self.client.write_bytes(b"client")
        self.files = {}
        for key in ("first", "second", "empty"):
            archive = jars / (key + ".jar")
            with ZipFile(archive, "w") as jar:
                if key != "empty":
                    jar.writestr(f"data/{key}/structure/hall.nbt", key)
                jar.writestr("data/worldgen/not-a-template.nbt", "example")
            self.files[key] = dict(filename=key + ".jar", sha1=key, sha256=cases.sha(archive))

    def plan(self, parts, name="build/samples.json"):
        return cases.jobs(dict(options=dict(templates=name), packs=parts), self.files, self.client)

    def test_named_inputs_from_exact_archives(self):
        pack = dict(slugs=["empty", "first"], name="a")
        job, = self.plan([pack, pack]).values()
        self.assertEqual(list(job), ["first.jar"])
        self.assertEqual(job["first.jar"][1], self.files["first"]["sha256"])
        with self.assertRaises(ValueError):
            self.plan([pack, dict(slugs=["second"])])
        with self.assertRaises(ValueError):
            self.plan([pack], "build/../out.json")
        self.files["first"]["sha256"] = "0" * 64
        with self.assertRaises(ValueError):
            self.plan([pack])

    def test_reference_client(self):
        pack = dict(slugs=["first"], options={"template-jar": "@client"})
        source, = self.plan([pack]).values()
        self.assertEqual(source, {"client.jar": (self.client, cases.sha(self.client))})
        pack["options"]["template-jar"] = "other.jar"
        with self.assertRaises(ValueError):
            self.plan([pack])

    def test_cache_requires_matching_inputs_and_output(self):
        path = self.root / "samples.json"
        request = cases.snapshot({"client.jar": (self.client, cases.sha(self.client))}, {"source": "abc"})
        self.assertFalse(cases.cached(path, request))
        path.write_text("{}", "utf-8")
        with self.assertRaises(ValueError):
            cases.cached(path, request)
        record = path.with_suffix(".sources.json")
        record.write_text(json.dumps(dict(request, sha256=cases.sha(path))), "utf-8")
        self.assertTrue(cases.cached(path, request))
        for key in ("compiler", "inputs"):
            with self.assertRaises(ValueError):
                cases.cached(path, {**request, key: {}})
        path.write_text("changed", "utf-8")
        with self.assertRaises(ValueError):
            cases.cached(path, request)


if __name__ == "__main__":
    unittest.main()
