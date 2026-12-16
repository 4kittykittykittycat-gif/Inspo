"""Read standard crafting recipes directly from the locked test inputs."""

import argparse
import hashlib
import json
from pathlib import Path
import re
import zipfile

ROOT = Path(__file__).resolve().parents[3]
IDENTIFIER = re.compile(r"[a-z0-9._-]+:[a-z0-9._/-]+")


def crafting_grid(recipe):
    kind = recipe.get("type")
    if kind == "minecraft:crafting_shaped":
        rows = recipe["pattern"]
        if (not isinstance(rows, list) or not 1 <= len(rows) <= 3
                or not all(isinstance(row, str) and 1 <= len(row) <= 3 for row in rows)
                or len({len(row) for row in rows}) != 1):
            raise ValueError("Expected a rectangular 3x3 or smaller shaped recipe")
        ingredients = [recipe["key"][symbol] if symbol != " " else None
                       for row in rows for symbol in row.ljust(3)]
    elif kind == "minecraft:crafting_shapeless":
        ingredients = recipe["ingredients"]
        if not isinstance(ingredients, list) or not 1 <= len(ingredients) <= 9 or None in ingredients:
            raise ValueError("Expected one to nine shapeless ingredients")
    else:
        raise ValueError(f"Requires a separate test for recipe type {kind}")
    if not any(ingredients):
        raise ValueError("No ingredients")
    for ingredient in ingredients:
        if ingredient is not None and (not isinstance(ingredient, str) or not IDENTIFIER.fullmatch(ingredient)):
            raise ValueError(f"Select an explicit item in a manual test case for {ingredient!r}")
    return ingredients


def layouts(grid):
    """Strip outer empty rows and columns, preserving holes and horizontal flips."""
    cells = [(i // 3, i % 3, name) for i, name in enumerate(grid) if name]
    top = min(y for y, _, _ in cells)
    left = min(x for _, x, _ in cells)
    right = max(x for _, x, _ in cells)
    return {tuple(sorted((y-top, right-x if flip else x-left, item) for y, x, item in cells))
            for flip in (False, True)}


def check_conflicts(archive, cases):
    """Reject known competing outputs for the actual grid the driver clicks.

    Only literal, standard recipes can be compared without a live registry.
    In particular a named recipe is not evidence that its grid is unique.
    """
    indexes = {}
    for case in cases:
        bag = tuple(sorted(filter(None, case["grid"])))
        indexes.setdefault(bag, []).append((layouts(case["grid"]), case["output"], case["count"]))
    for path in archive.namelist():
        if not re.fullmatch(r"data/[^/]+/recipe/.+\.json", path):
            continue
        recipe = json.loads(archive.read(path))
        if recipe.get("type") not in ("minecraft:crafting_shapeless", "minecraft:crafting_shaped"):
            continue
        try:
            grid = crafting_grid(recipe)
        except ValueError:
            # A tag or choice needs game data. The live preview remains mandatory.
            continue
        outcome = recipe["result"]
        for shapes, item, count in indexes.get(tuple(sorted(filter(None, grid))), []):
            if recipe["type"] == "minecraft:crafting_shaped" and shapes.isdisjoint(layouts(grid)):
                continue
            if outcome != {"id": item, "count": count} and not (count == 1 and outcome == {"id": item}):
                raise ValueError(f"Ambiguous input for {count} {item}. {path} also matches with {outcome!r}")


def fixture(archive, recipe_id, action):
    if not IDENTIFIER.fullmatch(recipe_id):
        raise ValueError("Supply a recipe identifier")
    namespace, path = recipe_id.split(":")
    key = f"data/{namespace}/recipe/{path}.json"
    if archive.namelist().count(key) != 1:
        raise ValueError(f"Missing or ambiguous archive recipe {recipe_id}")
    recipe = json.loads(archive.read(key))
    outcome = recipe["result"]
    if set(outcome) - {"id", "count"}:
        raise ValueError("Test custom output components separately")
    case = {"table": True, "grid": crafting_grid(recipe),
            "output": outcome["id"], "count": outcome.get("count", 1)}
    if action == "eat":
        case["eat"] = True
    elif action in ("place", "open"):
        case["place"] = True
        if action == "open":
            case["toggle"] = {"property": "open", "before": "false", "after": "true"}
    elif action != "craft":
        raise ValueError("Choose craft, eat, place or open")
    return case


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--case", action="append", nargs=3, metavar=("SLUG", "RECIPE", "ACTION"), required=True)
    args = parser.parse_args()
    lock = json.loads((ROOT / "scripts/mod_engine/corpus-26.3.lock.json").read_text("utf-8"))
    inputs = {target["slug"]: next(lock["files"][version] for version in target["versions"]
                                  if lock["files"][version]["projectId"] == project)
              for project, target in lock["targets"].items()}
    cases = []
    archives = set()
    for slug, recipe_id, action in args.case:
        item = inputs[slug]
        path = ROOT / "build/mod-corpus/jars" / (item["sha1"] + ".jar")
        if hashlib.sha256(path.read_bytes()).hexdigest() != item["sha256"]:
            raise ValueError(f"Changed archive for {slug}")
        with zipfile.ZipFile(path) as archive:
            cases.append(fixture(archive, recipe_id, action))
        archives.add(path)
    for path in sorted(archives):
        with zipfile.ZipFile(path) as archive:
            check_conflicts(archive, cases)
    args.out.write_text(json.dumps(cases, indent=2) + "\n", encoding="utf-8")
    print("--slugs", ",".join(dict.fromkeys(slug for slug, _, _ in args.case)), "--recipes", args.out)


if __name__ == "__main__":
    main()
