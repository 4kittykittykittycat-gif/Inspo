#!/usr/bin/env python3
"""Starts a finished file once with Fabric API and puts what the mod engine worked out into it (see eoSeed in apply.py).
Without it the first start with a Fabric mod does that work on the player's PC, which takes most of a minute.

  python3 eaglercraftonline/seed.py FILE.html      needs Chrome and `pip install playwright`; changes FILE.html"""
import base64
import gzip
import io
import json
import sys
import tempfile
import time
import zipfile
from pathlib import Path

from playwright.sync_api import sync_playwright

READ = """() => new Promise((ok, bad) => {
  const q = indexedDB.open('minecraft_web263_mxcache');
  q.onerror = () => bad(q.error);
  q.onsuccess = () => { const d = q.result; if (!d.objectStoreNames.contains('entries')) { d.close(); ok(null); return; }
    const s = d.transaction('entries').objectStore('entries'), k = s.getAllKeys(), v = s.getAll();
    v.onsuccess = async () => { d.close();
      const e = k.result.map((key, i) => ({key, entry: v.result[i]})), last = e.filter(x => x.key.startsWith('v19:'));
      const full = e.filter(x => x.key.startsWith('v18:') && last.some(l => l.entry.key === x.key));
      if (full.length !== 2) { ok(null); return; }
      const parts = [], pack = v => v instanceof Uint8Array ? (parts.push(v), {$b: v.length})
        : Array.isArray(v) ? v.map(pack) : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([a, b]) => [a, pack(b)])) : v;
      const head = new TextEncoder().encode(JSON.stringify({engine: last[0].key.split(':').slice(2).join(':'), entries: full.map(pack)}));
      const n = new Uint8Array(4); new DataView(n.buffer).setUint32(0, head.length);
      const f = new FileReader(); f.onload = () => ok(f.result.slice(f.result.indexOf(',') + 1)); f.readAsDataURL(new Blob([n, head, ...parts])); }; }; })"""
PUT = """b => new Promise((ok, bad) => { const q = indexedDB.open('minecraft_web263');
  q.onsuccess = () => { const d = q.result, t = d.transaction('files', 'readwrite');
    t.objectStore('files').put(Uint8Array.from(atob(b), c => c.charCodeAt(0)), '/config/mods/seed.jar');
    t.oncomplete = () => { d.close(); localStorage.setItem('minecraft.webmods.hasJavaMods', '1'); ok(); }; t.onerror = () => bad(t.error); }; })"""


def make(url, setup=None):
    jar = io.BytesIO()
    with zipfile.ZipFile(jar, "w") as z:
        z.writestr("fabric.mod.json", json.dumps({"schemaVersion": 1, "id": "seed", "version": "1.0.0", "name": "seed", "environment": "*", "depends": {"fabric-api": "*"}}))
    with sync_playwright() as p, tempfile.TemporaryDirectory() as profile:
        c = p.chromium.launch_persistent_context(profile, headless=True, channel="chrome", args=["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"])
        c.route(lambda u: u.startswith("http"), lambda r: r.abort())
        if setup:
            setup(c)
        page = c.pages[0]
        page.set_default_timeout(300000)
        log = []
        page.on("console", lambda m: log.append(m.text[:300]))
        page.on("pageerror", lambda e: log.append("PAGEERR " + str(e)[:300]))

        def until(what, seconds):
            end = time.time() + seconds
            while time.time() < end:
                page.wait_for_timeout(500)
                if what():
                    return
            raise SystemExit("seed.py: timed out\n" + "\n".join(log[-40:]))

        page.goto(url, wait_until="commit")
        until(lambda: any("boot: " in l and "title" in l for l in log), 300)
        page.wait_for_timeout(5000)
        page.evaluate(PUT, base64.b64encode(jar.getvalue()).decode())
        log.clear()
        page.reload(wait_until="commit")
        until(lambda: any("boot: " in l and "title" in l for l in log) and any("[mods] server" in l and "started with" in l for l in log), 600)
        bad = [l for l in log if "PAGEERR" in l or "failed" in l and "[mods]" in l]
        if bad:
            raise SystemExit("seed.py: the start with Fabric API had errors\n" + "\n".join(bad[:20]))
        page.wait_for_timeout(12000)
        got = []
        until(lambda: got.append(page.evaluate(READ)) or got[-1], 60)
        c.close()
    return base64.b64encode(gzip.compress(base64.b64decode(got[-1]), 9)).decode()


def main():
    path = Path(sys.argv[1]).resolve()
    seed = make(path.as_uri())
    html = path.read_bytes()
    at = html.rfind(b"</body>")
    if at < 0 or b'id="p-mxseed"' in html:
        raise SystemExit("seed.py: no place for it in " + path.name)
    path.write_bytes(html[:at] + b'<script type="text/plain" id="p-mxseed">' + seed.encode() + b"</script>\n" + html[at:])
    print("seed.py: Fabric API is prepared, %.2f MB more" % (len(seed) / 1e6))


if __name__ == "__main__":
    main()
