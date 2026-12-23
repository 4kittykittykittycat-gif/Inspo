#!/usr/bin/env python3
"""A test bench on the build machine: the finished game has Minecraft in it, so it is tested where it was built.

Runs job.sh of the branch bench-in each time that branch changes, with GAME pointing at the finished file. What a job leaves in
OUT is encrypted like the build and pushed to locked-bench, also every few minutes while it runs. Ends by itself when idle."""
import os
import signal
import subprocess
import sys
import time
from pathlib import Path

HOME = Path.home()
REPO = "https://x-access-token:%s@github.com/%s.git" % (os.environ["GH_TOKEN"], os.environ["GITHUB_REPOSITORY"])
CERT = Path(os.environ["GITHUB_WORKSPACE"]) / "eaglercraftonline/ci/build-cert.pem"
END = float(os.environ["BENCH_START"]) + 338 * 60
IDLE = 75 * 60


def sh(cmd, **kw):
    return subprocess.run(cmd, shell=True, text=True, capture_output=True, **kw)


def push(out, name):
    d = HOME / "locked-out"
    sh("rm -rf %s && mkdir %s" % (d, d))
    sh("tar cz -C %s . | openssl cms -encrypt -binary -stream -aes-256-cbc -outform DER %s | split -b 45m - %s/out.enc." % (out, CERT, d))
    (d / "STATUS").write_text(name + "\n")
    r = sh("git init -q -b locked-bench && git add -A && git -c user.name=bench -c user.email=bench@users.noreply.github.com commit -qm bench && git push -qf %s locked-bench" % REPO, cwd=d)
    print(time.strftime("%H:%M:%S"), name, "pushed" if r.returncode == 0 else "push failed", flush=True)


def main():
    game = next((HOME / "dist").glob("*.html"))
    os.chmod(game, 0o644)
    seen, last = "", time.time()
    push(sh("mkdir -p ~/empty; echo ~/empty").stdout.strip(), "ready " + os.environ["GITHUB_SHA"])
    while time.time() < END and time.time() - last < IDLE:
        now = sh("git ls-remote %s refs/heads/bench-in" % REPO).stdout[:40]
        if not now or now == seen:
            time.sleep(12)
            continue
        seen = now
        job = HOME / ("job-" + now[:8])
        out = HOME / ("out-" + now[:8])
        sh("rm -rf %s %s; mkdir %s; git clone -q --depth 1 -b bench-in %s %s && rm -rf %s/.git" % (job, out, out, REPO, job, job))
        if (job / "stop").exists():
            break
        env = {k: v for k, v in os.environ.items() if "TOKEN" not in k}
        env.update(GAME=str(game), OUT=str(out), END=str(END))
        p = subprocess.Popen(["bash", "job.sh"], cwd=job, env=env, stdout=open(out / "job.log", "w"), stderr=subprocess.STDOUT, start_new_session=True)
        sent = time.time()
        while p.poll() is None and time.time() < END:
            time.sleep(5)
            if time.time() - sent > 200:
                push(out, "running " + now)
                sent = time.time()
                newer = sh("git ls-remote %s refs/heads/bench-in" % REPO).stdout[:40]
                if newer and newer != now:
                    break
        try:
            os.killpg(p.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        push(out, "%s %s" % ("done" if p.poll() is not None else "stopped", now))
        last = time.time()
    print("bench closed", flush=True)


if __name__ == "__main__":
    main()
