"""Regression tests for archive-derived crafting cases."""

import io
import json
import unittest
import zipfile

from recipe_cases import crafting_grid, fixture


class CraftingCases(unittest.TestCase):
    def test_pads_rows_without_reordering(self):
        shaped = {"type": "minecraft:crafting_shaped", "key": {"A": "test:a", "B": "test:b"},
                  "pattern": [" A", "BA"]}
        self.assertEqual(crafting_grid(shaped), [None, "test:a", None, "test:b", "test:a", None])
        for pattern in ([], [" "], ["A", "AA"], ["AAAA"], ["A"] * 4):
            with self.assertRaises(ValueError):
                crafting_grid(dict(shaped, pattern=pattern))

    def test_unknown_ingredients_are_not_substituted(self):
        for ingredients in ([], [None], ["#test:unknown"], ["test:a"] * 10,
                            [["test:a", "test:b"]], [{"tag": "test:unknown"}]):
            with self.assertRaises(ValueError):
                crafting_grid({"type": "minecraft:crafting_shapeless", "ingredients": ingredients})
        with self.assertRaises(ValueError):
            crafting_grid({"type": "minecraft:smelting"})

    def test_reads_named_recipe_and_declared_count(self):
        record = {"type": "minecraft:crafting_shapeless", "ingredients": ["test:a", "test:b"],
                  "result": {"id": "test:gate", "count": 3}}
        with zipfile.ZipFile(io.BytesIO(), "w") as archive:
            archive.writestr("data/test/recipe/parts/gate.json", json.dumps(record))
            result = fixture(archive, "test:parts/gate", "open")
            self.assertEqual(result["count"], 3)
            self.assertEqual(result["output"], "test:gate")
            self.assertTrue(result["table"] and result["place"])
            self.assertEqual(result["toggle"]["before"], "false")
            with self.assertRaises(ValueError):
                fixture(archive, "test:missing", "craft")
            with self.assertRaises(ValueError):
                fixture(archive, "test:parts/gate", "wrong")
            record["result"]["components"] = {"test:open": True}
            archive.writestr("data/test/recipe/custom.json", json.dumps(record))
            with self.assertRaises(ValueError):
                fixture(archive, "test:custom", "craft")


if __name__ == "__main__":
    unittest.main()
