"""Fixed projection and negative controls. No game files are needed here."""

import json
from pathlib import Path
import tempfile
import unittest

from gallery_textures import check, compare, correlation, projection


def rgb(x, y):
    return ((11*x + 53*y) % 255, (97*x + 3*y) % 255, (7*x + 17*y) % 255)


class Texture:
    size = 16, 16
    width = 16

    def getpixel(self, where):
        return rgb(*where)


class Samples:
    size = 1024, 768

    def __init__(self, mirror=False):
        self.mirror = mirror

    def getpixel(self, where):
        x, y = where
        u, v = (x - 400) // 14, (y - 299) // 14
        return tuple(n // 2 + 4 for n in rgb(15-u if self.mirror else u, v))


class GalleryTest(unittest.TestCase):
    def test_sampling_positions(self):
        points = list(projection((1024, 768), (48, 48)))
        self.assertEqual((len(points), points[0], points[-1]), (2304, (181, 80), (842, 741)))
        with self.assertRaisesRegex(ValueError, "outside"):
            list(projection((320, 768), (48, 48)))

    def test_shaded_panel_and_wrong_orientation(self):
        self.assertGreater(compare(Texture(), Samples()), .99)
        with self.assertRaisesRegex(ValueError, "correlation"):
            compare(Texture(), Samples(True))

    def test_blank_and_off_color(self):
        a = [rgb(i, i) for i in range(100)]
        with self.assertRaisesRegex(ValueError, "contrast"):
            correlation(a, [(100, 100, 100)] * len(a))
        self.assertLess(correlation(a, [p[::-1] for p in a]), .92)
        with self.assertRaisesRegex(ValueError, "counts"):
            correlation(a, a[1:])

    def test_reject_unlocked_modified_or_incomplete(self):
        with tempfile.TemporaryDirectory() as directory:
            jars = Path(directory)
            path = jars / "test.json"
            run = dict(ok=True, finished=True, slugs=["paints"], name="test", archives={"a.jar": "a"*64})
            row = dict(slug="paints", filename="a.jar", sha1="b"*40, sha256="a"*64)
            lock = {"files": {"a": row}}
            (jars / (row["sha1"]+".jar")).write_bytes(b"other")
            path.write_text(json.dumps(run))
            with self.assertRaisesRegex(ValueError, "match the recording"):
                check(path, "paints", lock, jars)
            run["archives"]["a.jar"] = "c"*64
            path.write_text(json.dumps(run))
            with self.assertRaisesRegex(ValueError, "locked"):
                check(path, "paints", lock, jars)
            run["ok"] = False
            path.write_text(json.dumps(run))
            with self.assertRaisesRegex(ValueError, "complete"):
                check(path, "paints", lock, jars)


if __name__ == "__main__":
    unittest.main()
