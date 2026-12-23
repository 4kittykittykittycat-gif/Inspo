"""test.py GAME.html: joins Mojang's own 26.3 server with the finished game, in Chrome.
Twice without login, once kicked, and ten times in online mode. The account, the account server and Minecraft's session
service are pretend ones on this machine. The server's serverId hash and the page's have to be the same."""
import functools, http.server, json, os, subprocess, sys, threading, time, urllib.parse, urllib.request, hashlib
from playwright.sync_api import sync_playwright

GAME = os.path.abspath(sys.argv[1]); W = os.path.expanduser("~/server-test"); OUT = os.path.expanduser("~/test-result")
os.makedirs(W, exist_ok=True); os.makedirs(OUT, exist_ok=True)
UID = "0123456789abcdef0123456789abcdef"; NAME = "TestJava"
digests = []; asked = []; results = []

class Session(http.server.BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def do_GET(self):
        u = urllib.parse.urlparse(self.path); q = dict(urllib.parse.parse_qsl(u.query)); body = b"{}"; code = 200
        sent = self.rfile.read(int(self.headers.get("Content-Length") or 0))
        print("asked", self.command, self.path[:160], flush=True)
        if sent.startswith(b"{"): q.update({k: str(v) for k, v in json.loads(sent).items()})
        if u.path.endswith(("/verify", "/hasJoined")):
            end = time.time() + 8; same = False
            while time.time() < end and not same: same = q.get("serverId") in digests; time.sleep(.05)
            asked.append(same); print("hasJoined", q.get("username"), "SAME KEY" if same else "NO MATCH", flush=True)
            if same: body = json.dumps({"id": UID, "name": q["username"], "properties": []}).encode()
            else: code, body = 204, b""
        elif self.command == "GET":
            H = "http://127.0.0.1:9901/session/minecraft/"
            m = {n: {"uri": H + n, "validUris": [H + n]} for n in ("verify", "hasJoined", "join", "getProfileById", "getByName", "getTexture", "getPublicKeys", "getBlocklist", "getAttributes")}
            g = {"endpoints": m, **m}
            body = json.dumps({"environment": "test", "product": "minecraft", "discovery": {k: g for k in ("authentication", "session", "player", "profiles")}}).encode()
        self.send_response(code); self.send_header("Content-Type", "application/json"); self.send_header("Content-Length", str(len(body))); self.end_headers(); self.wfile.write(body)
    do_POST = do_GET
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 9901), Session).serve_forever, daemon=True).start()

def fetch(url): return urllib.request.urlopen(url, timeout=60).read()
if not os.path.exists(W + "/server.jar"):
    v = next(x for x in json.loads(fetch("https://piston-meta.mojang.com/mc/game/version_manifest_v2.json"))["versions"] if x["id"] == "26.3")
    s = json.loads(fetch(v["url"]))["downloads"]["server"]; d = fetch(s["url"])
    assert hashlib.sha1(d).hexdigest() == s["sha1"]; open(W + "/server.jar", "wb").write(d)

class Server:
    def __init__(self, name, port, online):
        d = f"{W}/{name}"; os.makedirs(d, exist_ok=True); self.log = d + "/out.log"
        open(d + "/eula.txt", "w").write("eula=true\n")
        open(d + "/server.properties", "w").write(f"server-port={port}\nserver-ip=127.0.0.1\nonline-mode={str(online).lower()}\nlevel-type=minecraft\\:flat\nview-distance=5\nsimulation-distance=4\nmotd=Test {name}\nspawn-protection=0\nenforce-secure-profile=false\nwhite-list=false\nenforce-whitelist=false\npause-when-empty-seconds=0\ngamemode=creative\ndifficulty=peaceful\n")
        props = [f"-Dminecraft.api.{k}.host=http://127.0.0.1:9901" for k in ("auth", "account", "session", "services", "profiles", "discovery")] + ["-Dminecraft.api.env=custom"] if online else []
        java = os.path.join(os.environ.get("JDK25_HOME", ""), "bin/java") if os.environ.get("JDK25_HOME") else "java"
        env = {k: v for k, v in os.environ.items() if k != "JAVA_TOOL_OPTIONS"}
        self.p = subprocess.Popen([java, "-Xmx1500m", *props, "-jar", W + "/server.jar", "nogui"], cwd=d, stdin=subprocess.PIPE, stdout=open(self.log, "w"), stderr=subprocess.STDOUT, text=True, env=env)
    def text(self): return open(self.log, errors="replace").read()
    def wait(self, t, secs=60, at=0, tick=time.sleep):
        end = time.time() + secs
        while time.time() < end:
            if t in self.text()[at:]: return True
            tick(.4)
        return False
    def say(self, c): self.p.stdin.write(c + "\n"); self.p.stdin.flush()

subprocess.Popen(["node", os.path.join(os.path.dirname(os.path.abspath(__file__)), "wisp.cjs")], cwd=W, stdout=open(OUT + "/wisp.log", "w"), stderr=subprocess.STDOUT, env={**os.environ, "NODE_PATH": W + "/node_modules"})
off = Server("offline", 25570, False); print("offline server:", off.wait("Done (", 300), flush=True)

class Files(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a): pass
threading.Thread(target=http.server.ThreadingHTTPServer(("127.0.0.1", 8123), functools.partial(Files, directory=os.path.dirname(GAME))).serve_forever, daemon=True).start()

def check(name, ok, more=""): results.append((name, bool(ok))); print("RESULT", "PASS" if ok else "FAIL", name, more, flush=True)

P = sync_playwright().start()
b = P.chromium.launch(headless=True, executable_path="/usr/bin/google-chrome", args=["--no-sandbox", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist", "--disable-features=LocalNetworkAccessChecks,LocalNetworkAccessChecksWebSockets"])
c = b.new_context(viewport={"width": 854, "height": 480}); logs = []; calls = []
c.add_init_script("""(()=>{const R=window.WebSocket;function F(u,p){u=String(u);if(/sslip\\.io/.test(u))u='ws://127.0.0.1:5001/';return p?new R(u,p):new R(u)}
F.prototype=R.prototype;F.CONNECTING=0;F.OPEN=1;F.CLOSING=2;F.CLOSED=3;window.WebSocket=F;
if(!localStorage.getItem('eaglercraftonline.accounts')){localStorage.setItem('eaglercraftonline.accounts',JSON.stringify([{id:'java:%s',kind:'java',name:'%s',uuid:'%s',refresh:'R1',added:1}]));localStorage.setItem('eaglercraftonline.account.active','java:%s')}})()""" % (UID, NAME, UID, UID))
def site(r):
    q = r.request; path = urllib.parse.urlparse(q.url).path; cors = {"Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*"}
    if q.method == "OPTIONS": return r.fulfill(status=200, headers=cors)
    calls.append(q.method + " " + q.url[:120]); J = lambda o: r.fulfill(status=200, headers=cors, json=o)
    if path == "/api/msauth/java/refresh": return J({"ok": True, "token": "TEST-SESSION", "expires": int(time.time() * 1000) + 86400000, "refresh": "R2", "name": NAME, "uuid": UID})
    if path == "/api/mc/join":
        d = json.loads(q.post_data); ok = d.get("accessToken") == "TEST-SESSION" and d.get("selectedProfile") == UID
        if ok: digests.append(d["serverId"])
        return J({"status": 204 if ok else 403})
    r.fulfill(status=404, headers=cors, body="")
c.route(lambda u: u.startswith("http") and not u.startswith("http://127.0.0.1"), site)
pg = c.new_page(); pg.set_default_timeout(240000)
pg.on("console", lambda m: logs.append(m.text[:500])); pg.on("pageerror", lambda e: logs.append("PAGEERR " + str(e)[:500]))
def wait(s): pg.wait_for_timeout(int(s * 1000))
def shot(n): pg.screenshot(path=f"{OUT}/{n}.jpg", type="jpeg", quality=70)
def click(x, y, w=1.5): pg.mouse.move(x, y); wait(.2); pg.mouse.down(); wait(.15); pg.mouse.up(); wait(w)
def key(k, w=.6): pg.keyboard.down(k); wait(.12); pg.keyboard.up(k); wait(w)
def typ(s):
    for ch in s: pg.keyboard.press(ch, delay=35); wait(.03)
def frame(): return next((l for l in reversed(logs) if "[26.3-web] frame " in l and " screen=" in l), "")
def screen(name, secs=30):
    end = time.time() + secs
    while time.time() < end:
        if f"screen={name}" in frame(): return True
        wait(.4)
    return False

pg.goto("http://127.0.0.1:8123/" + os.path.basename(GAME), wait_until="commit")
print("title:", screen("TitleScreen", 300), flush=True); wait(6); shot("00-title")
click(427, 244, 3); shot("01-servers")

def join(addr, srv, tag):
    at = len(srv.text())
    if "DisconnectedScreen" in frame(): click(427, 297, 2)
    if not screen("JoinMultiplayerScreen", 5):
        if "TitleScreen" in frame(): click(427, 244, 3)
    click(427, 396, 2); pg.keyboard.press("Control+a"); wait(.2); pg.keyboard.press("Backspace"); typ(addr); shot(tag + "-address"); t = time.time(); key("Enter", 1)
    ok = srv.wait("joined the game", 40, at, wait); took = time.time() - t
    end = time.time() + 30
    while time.time() < end and "level=true" not in frame(): wait(.4)
    wait(4); shot(tag + "-world"); return ok and "level=true" in frame(), "%.1f s" % took
def leave(srv, tag):
    at = len(srv.text()); pg.evaluate("()=>document.exitPointerLock()"); wait(2)
    if "PauseScreen" not in frame(): key("Escape", 2)
    shot(tag + "-pause")
    for y in (348, 372, 324, 396):
        click(427, y, 3)
        if srv.wait("left the game", 3, at, wait): return True
    return False

for n in (1, 2):
    check(f"normal server, join {n}", *join("offline.test", off, f"1{n}-normal"))
    at = len(off.text()); key("t", 1); typ("hello server"); key("Enter", 2); check(f"chat reaches the server {n}", off.wait("> hello server", 10, at, wait))
    off.say("say hello player"); wait(2); shot(f"1{n}-chat")
    if n == 1: check("leave", leave(off, "11-normal"))
off.say(f"kick {NAME} Testing the kick message"); check("kicked: the screen says so", screen("DisconnectedScreen", 20)); wait(1); shot("13-kicked"); print("kick log:", [l for l in logs[-60:] if "Testing the kick" in l][:2]); key("Escape", 3)

off.p.terminate(); on = Server("online", 25571, True); print("online server:", on.wait("Done (", 300, 0, wait), flush=True)
good = 0
for n in range(1, 11):
    before = len(asked); ok, took = join("online.test", on, f"2{n:02}-online"); same = asked[before:] == [True]; good += ok and same
    print(f"online join {n}: joined={ok} same key={same} {took}", flush=True)
    if n == 1: at = len(on.text()); key("t", 1); typ("hello encrypted"); key("Enter", 2); check("chat over the encrypted connection", on.wait("> hello encrypted", 10, at, wait))
    if not leave(on, f"2{n:02}-online"): key("Escape", 2)
check("online mode, 10 joins in a row", good == 10, f"{good} of 10")
check("only to our account server", all(" https://eaglercraft.online/" in " " + x.split(" ", 1)[1] or "chromiumclient.com" in x for x in calls), str(sorted(set(calls)))[:600])
errs = [l for l in logs if l.startswith("PAGEERR")]; check("no page errors", not errs, str(errs[:3]))
open(OUT + "/console.txt", "w").write("\n".join(logs)); open(OUT + "/offline.log", "w").write(off.text()); open(OUT + "/online.log", "w").write(on.text())
on.p.kill(); sys.stdout.flush(); os._exit(0 if all(r[1] for r in results) else 1)
