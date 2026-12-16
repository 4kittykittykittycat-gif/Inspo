"""Exercise the site's mod error notice in an isolated Chromium profile without external requests."""

import argparse
import io
import json
import os
from pathlib import Path
import zipfile

from playwright.sync_api import sync_playwright


def check(page, site, screenshot):
    errors, requests = [], []
    page.on("pageerror", lambda error: errors.append(str(error)))
    origin = "http://localhost/mod-notice"

    def respond(route):
        if route.request.url == origin:
            route.fulfill(content_type="text/html", body=(
                '<!doctype html><meta name="webcraft-version" content="1.2.3">'
                '<body style="background:#353239"><canvas id="game_frame"></canvas></body>'))
        else:
            requests.append(route.request.url)
            route.abort()

    page.route("**/*", respond)
    page.goto(origin)
    page.add_style_tag(path=site / "minecraft-web.css")
    for script in ("shell", "jvm-translator"):
        page.add_script_tag(path=site / ("minecraft-web-" + script + ".js"))
    fixture = io.BytesIO()
    with zipfile.ZipFile(fixture, "w", zipfile.ZIP_DEFLATED) as jar:
        jar.writestr("fabric.mod.json", json.dumps({
            "schemaVersion": 1, "id": "example", "version": "2.4", "name": "Example Library",
            "depends": {"missing_dependency": "*"}
        }))
    page.evaluate("""async bytes => {
        window.copied = [];
        Object.defineProperty(navigator, "clipboard", { configurable: true,
            value: { writeText: async text => copied.push(text) } });
        const db = await new Promise((ok, bad) => {
            const rq = indexedDB.open("minecraft_web263", 1);
            rq.onupgradeneeded = () => rq.result.createObjectStore("files");
            rq.onerror = () => bad(rq.error);
            rq.onsuccess = () => ok(rq.result);
        });
        const tx = db.transaction("files", "readwrite");
        const files = tx.objectStore("files");
        files.put(new Uint8Array(bytes), "/config/mods/example.jar");
        files.put(new Uint8Array(1), "/config/mods/disabled.jar");
        files.put(new TextEncoder().encode("disabled=disabled.jar"), "/config/mods/state.txt");
        await new Promise((ok, bad) => { tx.oncomplete = ok; tx.onerror = () => bad(tx.error); });
        db.close();
        await EaglerJvmTranslator.engineBegin({parts: {}, off: true});
    }""", list(fixture.getvalue()))
    card = page.locator("#tc-mod-error")
    assert card.count() == 0, "Starting without mods displayed a failure"
    page.evaluate("() => EaglerJvmTranslator.engineBegin({parts:{}})")
    assert card.count() == 0, "Normal launch queued errors must not show HTML overlay over loading splash"
    queued = page.evaluate("() => ({pending: MinecraftWeb.modFailures.hasPending(), items: MinecraftWeb.modFailures.items()})")
    assert queued["pending"] and len(queued["items"]) == 1, queued
    assert queued["items"][0]["mod"] == "Example Library 2.4" and "missing_dependency" in queued["items"][0]["detail"]
    page.evaluate("() => MinecraftWeb.modFailures.showFallbackHtml()")
    assert card.is_visible(), (errors, page.locator("body").inner_text())
    assert "Example Library 2.4" in card.inner_text() and "missing_dependency" in card.inner_text()
    assert "disabled.jar" not in card.inner_text()
    link = card.get_by_role("link", name="Join Webcraft Discord")
    assert link.get_attribute("href") == "https://discord.gg/NraC6mKXZj"
    assert link.get_attribute("rel") == "noopener noreferrer"
    assert link.get_attribute("target") == "_blank"
    page.evaluate("""() => {
        const issue = {mod:"Example Tools", version:"1.0", side:"server", stage:"Entrypoint main",
                       detail:"java.lang.IllegalStateException: Failed to read configuration"};
        for (let i=0; i<500; i++) MinecraftWeb.modFailure(issue);
        MinecraftWeb.modFailure({mod:"Example Tools", version:"1.0", side:"client", stage:"Entrypoint main",
                                 detail:"java.lang.IllegalStateException: Failed to read configuration"});
    }""")
    assert card.locator(".tc-mod-list > div").count() == 2
    assert "Client & Server" in card.inner_text()
    assert not page.evaluate("copied.length")
    if screenshot:
        card.screenshot(path=screenshot, animations="disabled")
    page.evaluate("""() => MinecraftWeb.modFailure({
        mod:"<img src=x>", detail:"/home/somebody/game.jar https://no.test/secret?q=1 accessToken=privatevalue"
    })""")
    assert not card.locator("img").count()
    assert not any(s in card.inner_text() for s in ("somebody", "no.test", "privatevalue"))
    button = card.get_by_role("button", name="Copy report")
    button.click()
    report, = page.evaluate("copied")
    assert report.startswith("Webcraft 1.2.3") and report.count("Example Tools") == 1
    assert "Client & Server" in report and "Client" in report and "missing_dependency" in report
    assert not any(s in report for s in ("somebody", "no.test", "privatevalue"))
    page.set_viewport_size({"width": 320, "height": 480})
    page.evaluate("() => { navigator.clipboard.writeText = () => Promise.reject(Error('denied')); }")
    button.click()
    manual = card.get_by_role("textbox")
    assert manual.is_visible() and manual.input_value() == report
    assert manual.evaluate("el => el.readOnly && el.selectionStart === 0 && el.selectionEnd === el.value.length")
    assert card.evaluate("el => el.scrollWidth <= el.clientWidth && el.getBoundingClientRect().x >= 0")
    manual.press("Escape")
    assert not card.is_visible()
    page.evaluate("() => EaglerJvmTranslator.engineBegin({parts:{}})")
    assert not card.is_visible(), "Dismissed failure immediately reopened"
    page.evaluate("() => { for (let i=0;i<200;i++) MinecraftWeb.modFailure({mod:'A',detail:String(i)}); MinecraftWeb.modFailures.showFallbackHtml(); }")
    assert card.locator(".tc-mod-list > div").count() == 12
    assert "first 12" in card.inner_text()
    card.get_by_role("button", name="Dismiss mod errors").click()
    assert not card.is_visible()
    assert not errors, errors
    assert not requests, requests


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--site", type=Path, default=Path("target_teavm_263/wasm-gc"))
    parser.add_argument("--chrome", default=os.environ.get("CHROME_PATH"))
    parser.add_argument("--screenshot", type=Path)
    args = parser.parse_args()
    with sync_playwright() as pw:
        browser = pw.chromium.launch(executable_path=args.chrome, headless=True)
        try:
            check(browser.new_page(), args.site, args.screenshot)
        finally:
            browser.close()
    print("Mod notice, dependency failure, privacy, clipboard, mobile layout and dismissal passed.")
