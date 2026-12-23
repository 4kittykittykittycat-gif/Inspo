#!/usr/bin/env python3
"""Puts Eaglercraft Online into a checkout of Webcraft. Every hook is in this file. One that doesn't fit stops it by name.

  python3 eaglercraftonline/apply.py code    before `build.py sources`: Webcraft's own files
  python3 eaglercraftonline/apply.py game    after `build.py sources`, before `build.py jar`: the reconstructed game files

Pull a newer Webcraft, run it, build. It changes files in place: run it on a build's checkout, and don't commit the result."""
import hashlib
import json
import os
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
WEB = ROOT / "target_teavm_263/wasm-gc"
JAVA = ROOT / "target_teavm_263/src/main/java"
CW = JAVA / "net/minecraft/client/web"
TITLE = "Eaglercraft Live Mods 26.3 V2"
problems = []
done = 0


# Marks of mods that failed on somebody's computer count for one build: the next one may run them.
BUILD = os.environ.get("GITHUB_SHA", "local")[:10]


def edit(path, *pairs, count=1):
    """(name, old, new): old, text or a compiled pattern, must be there exactly `count` times (None: at least once)."""
    global done
    path = Path(path)
    if not path.is_file():
        problems.append("%s: missing file" % path.relative_to(ROOT))
        return
    text = path.read_bytes().decode("utf-8")
    for name, old, new in pairs:
        found = text.count(old) if isinstance(old, str) else len(old.findall(text))
        if found != count and not (count is None and found):
            problems.append("%s: %s (found %d times)" % (path.relative_to(ROOT), name, found))
            continue
        text = text.replace(old, new) if isinstance(old, str) else old.sub(lambda m: m.expand(new), text)
        done += 1
    path.write_bytes(text.encode("utf-8"))


def credits():
    """Credits.java's text is also the key to file names, settings and the save version: put the real values in."""
    text = (CW / "Credits.java").read_text(encoding="utf-8")
    value = lambda n: re.search(r'String %s = "([^"]*)"' % n, text).group(1)
    key = 0x811C9DC5
    for c in "%s\n%s\n%s" % (value("AUTHOR"), value("GITHUB"), value("PROJECT")):
        key = ((key ^ ord(c)) * 0x01000193) & 0xFFFFFFFF

    def open_(m):
        state, out = key, ""
        for n in m.group(1).split(","):
            state = (state * 1103515245 + 12345) & 0xFFFFFFFF
            out += chr((int(n) ^ (state >> 16)) & 0xFFFF)
        if not re.fullmatch(r"[A-Za-z0-9_./-]+", out):
            raise SystemExit("apply.py: Credits.open no longer unlocks as expected: %r" % out)
        return '"%s"' % out

    def number(m):
        n = (int(m.group(1)) ^ key) & 0xFFFFFFFF
        return str(n - (1 << 32) if n >> 31 else n)

    opened = {}
    for path in sorted(JAVA.rglob("*.java")):
        text = path.read_text(encoding="utf-8")
        if path.name == "Credits.java" or "Credits." not in text:
            continue
        text = re.sub(r"Credits\.open\(([-\d, ]+)\)", open_, text)
        text = re.sub(r"Credits\.n\((-?\d+)\)", number, text)
        path.write_text(text, encoding="utf-8")
        opened[path.name] = text
    if "SCHEMA = 1;" not in opened.get("WebSaves.java", ""):
        problems.append("WebSaves.java: the save version is no longer 1, look before building")


def code():
    if (JAVA / "eaglercraftonline").exists():
        raise SystemExit("apply.py: already applied here")
    credits()
    # ---- our classes
    shutil.copytree(HERE / "java/eaglercraftonline", JAVA / "eaglercraftonline")

    # ---- names and credits on screen. The game's files keep calling these two classes, so the names stay.
    (CW / "Credits.java").unlink()
    (CW / "CreditsScreen.java").write_text((HERE / "java/hooks/CreditsScreen.java").read_text(encoding="utf-8"), encoding="utf-8")
    (CW / "WebUpdater.java").write_text((HERE / "java/hooks/WebUpdater.java").read_text(encoding="utf-8"), encoding="utf-8")
    (CW / "WebUpdateScreen.java").unlink()
    edit(CW / "WebMain.java", ("console credit", "System.out.println(Credits.banner());", 'System.out.println("%s by maz_35");' % TITLE),
         ("frame hook", "WebUpdater.onFrame(minecraft);", "eaglercraftonline.EaglercraftOnline.frame(minecraft);"),
         ("frames that keep failing", "\t\t\tif (inWindow >= MAX_FAILURES_PER_WINDOW) {\n",
          "\t\t\tif ((consecutiveFrameFailures == 12 && minecraft.level == null || inWindow >= MAX_FAILURES_PER_WINDOW)\n"
          "\t\t\t\t\t&& eaglercraftonline.EaglercraftOnline.broken()) {\n\t\t\t\treturn;\n\t\t\t}\n"
          "\t\t\tif (inWindow >= MAX_FAILURES_PER_WINDOW) {\n"))
    edit(CW / "WebModErrors.java", ("update screen", re.compile(r"\n\t*\|\| screen instanceof WebUpdateScreen"), ""))
    edit(ROOT / "scripts/mod_engine/engine.txt",
         ("credits entry", "only net/minecraft/client/web/CreditsScreen <init> authorButton button guard line", "only net/minecraft/client/web/CreditsScreen authorButton guard line"))
    screen = CW / "WebModErrorsScreen.java"
    edit(screen,
         ("Discord address", re.compile(r'\tprivate static final String DISCORD_URL = [^\n]*\n'), ""),
         ("Discord field", "\tprivate Button discordButton;\n", ""),
         ("Discord button", re.compile(r"\t\tthis\.discordButton = buttons\.addChild\(\n(?:[^\n]*\n)*?\t\t\t\t\.build\(\)\);\n"), ""),
         ("Discord resize", re.compile(r"\t\tif \(this\.discordButton != null\) \{\n(?:[^\n]*\n)*?\t\t\}\n"), ""),
         ("Discord open", re.compile(r"\tprivate void openDiscord\(\) \{\n(?:[^\n]*\n)*?\t\}\n\n"), ""),
         ("button count", "instanceof ModsScreen ? 3 : 4;", "instanceof ModsScreen ? 2 : 3;"),
         ("Discord hint", "Need help? Copy the report and share it in Discord.", "Need help? Copy the report and send it to maz_35."))
    edit(screen, ("unused imports", re.compile(r"import (?:java\.net\.URI|com\.mojang\.blaze3d\.Blaze3D);\n"), ""), count=2)
    edit(WEB / "minecraft-web-shell.js",
         ("Discord link", re.compile(r',\n\t*el\("a", \{ class: "tc-btn tc-small", href: "https://discord\.gg/[^\n]*\n[^\n]*\)\n'), "\n"),
         ("Discord hint", "Need help? Copy the report and share it in Discord.", "Need help? Copy the report and send it to maz_35."),
         ("console credit", 'console.info("minecraft-web by " + T.credit.author + " - " + T.credit.github);', 'console.info("%s by maz_35");' % TITLE),
         ("report title", 'return "Webcraft " + clean(', 'return "%s " + clean(' % TITLE))

    # ---- the updater: gone from the page, the staging and the single file
    (WEB / "minecraft-web-updater.js").unlink()
    page = WEB / "index.html"
    edit(page,
         ("title", "<title>webcraft</title>", "<title>%s</title>" % TITLE),
         ("description", re.compile(r'\t<meta name="description" content="[^"]*" />\n'), ""),
         ("author", re.compile(r'\t<meta name="author" content="[^"]*" />\n'), ""),
         ("loading label", 'aria-label="Loading webcraft"', 'aria-label="Loading"'),
         ("updater start", re.compile(r'\t*loadScriptsOrdered\(\["minecraft-web-updater\.js"\]\)\.then\((?:[^\n]*\n)*?\t*\}\)\.catch\(function \(\) \{\}\);\n'), ""))
    edit(page, ("update addresses", re.compile(r'\t<meta name="webcraft-(?:update-feed|download-url|offline-url|offline-silent-url)"[^\n]*\n'), ""), count=4)
    edit(ROOT / "scripts/stage_site.py", ("updater file", ', "minecraft-web-updater.js")', ")"))
    offline = ROOT / "scripts/make_offline.py"
    edit(offline,
         ("updater file", '    ("js_updater", "minecraft-web-updater.js"),\n', ""),
         ("title", "'<title>webcraft</title>',", "'<title>%s</title>'," % TITLE),
         ("svg title", "'<title>webcraft</title>\\n'", "'<title>%s</title>\\n'" % TITLE),
         ("author", re.compile(r"        '<meta name=\"author\" content=\"[^\n]*\n"), ""),
         ("loading label", 'aria-label="Loading webcraft"', 'aria-label="Loading"'),
         # a build saved by Webcraft's own updater in this browser must never start in place of ours
         ("saved updates", "async function loadActive() {\n", "async function loadActive() {\n\t\treturn null;\n"),
         ("update list address", re.compile(r'manifest_url = ota_manifest_url or [^\n]*\n'), 'manifest_url = ""\n'),
         ("source address", re.compile(r'github_url = app_ver_info[^\n]*\n'), 'github_url = ""\n'))
    edit(offline, ("update addresses", re.compile(r'    if app_ver_info\.get\("(?:feedUrl|downloadUrl|offlineHtmlUrl|offlineSilentHtmlUrl)"\):\n[^\n]*\n'), ""), count=4)
    version = json.loads((ROOT / "webcraft-version.json").read_text(encoding="utf-8"))
    kept = {k: version[k] for k in ("schemaVersion", "version", "minecraftVersion", "releaseDate")}
    none = "none"
    kept.update(feedUrl=none, downloadUrl=none, offlineHtmlUrl=none,
                releases=[{"version": version["version"], "date": version["releases"][0]["date"], "changes": ["Built %s" % TITLE]}])
    (ROOT / "webcraft-version.json").write_text(json.dumps(kept, indent=2) + "\n", encoding="utf-8")

    # ---- the page: our script, the vault, and only Modrinth for mods
    net = WEB / "minecraft-web-net.js"
    net.write_text(net.read_text(encoding="utf-8").rstrip() + "\n\n" + (HERE / "web/eo.js").read_text(encoding="utf-8"), encoding="utf-8")
    edit(net, ("TCP bridge", "if (globalThis.__minecraftDirectTcp) { return; }", "return; // eaglercraftonline/web/eo.js has it"))
    edit(WEB / "minecraft-web-auth-vault.js",
         ("our keys", "\t// 3) Define immutable non-configurable globals on root\n",
          (HERE / "web/vault-eo.js").read_text(encoding="utf-8") + "\t// 3) Define immutable non-configurable globals on root\n"),
         ("mods' storage", "var MOD_PROTECTED_STORAGE_RE = /(?:", "var MOD_PROTECTED_STORAGE_RE = /(?:chromium\\.account|eaglercraftonline\\.|wispcraft|"),
         ("mods' network", '\t\t"sessionserver.mojang.com",\n\t\t"authserver.mojang.com",',
          '\t\t"eaglercraft.online",\n\t\t"www.eaglercraft.online",\n\t\t"eaglercraftonline.com",\n\t\t"www.eaglercraftonline.com",\n\t\t"chromiumclient.com",\n\t\t"www.chromiumclient.com",\n\t\t"sessionserver.mojang.com",\n\t\t"authserver.mojang.com",'))
    edit(WEB / "minecraft-web-modrinth.js",
         ("update sites", re.compile(r"\tvar ALLOWED_OTA_HOSTS = new Set\(\[\n(?:[^\n]*\n)*?\t\]\);\n"), "\tvar ALLOWED_OTA_HOSTS = new Set();\n"),
         ("user agent", '"chiikabu/minecraft-web/26.3 (modrinth-relay-client)"', '"4kittykittykittycat-gif/live-mods/26.3"'))
    # why a mod can't run: the same sentences in both scripts, which Webcraft checks against each other
    for name in ("minecraft-web-modrinth.js", "minecraft-web-jvm-translator.js"):
        text = (WEB / name).read_text(encoding="utf-8")
        for old, new in (("in Webcraft's browser renderer", "in the browser"), ("use Webcraft's built-in", "use the built-in"),
                         ("not present in Webcraft's browser runtime", "not there in a browser"), ("cannot run in Webcraft", "cannot run in a browser"),
                         ("(Webcraft supports", "(this game supports"), ("(Webcraft runs", "(this game runs")):
            text = text.replace(old, new)
        (WEB / name).write_text(text, encoding="utf-8")
    for path, old, new in ((CW / "ProfileScreen.java", "the next time Webcraft loads", "the next time the game loads"),
                           (CW / "WebProfilePack.java", "Not a valid Webcraft profile .epk file.", "Not a valid profile .epk file.")):
        edit(path, ("name", old, new))

    # ---- adding a mod: quick, and without modpacks
    translator = WEB / "minecraft-web-jvm-translator.js"
    sys.path.insert(0, str(HERE))
    import fast_mods
    translator.write_text(fast_mods.patch(translator.read_text(encoding="utf-8")), encoding="utf-8")
    edit(offline, ("loading words", '\t\t\tvar engineMods = null, startingMods = engineWanted && !engineOff;\n',
                   '\t\t\tvar engineMods = null, startingMods = engineWanted && !engineOff;\n\t\t\tif (startingMods) { stage("Loading mods", 50); }\n'))
    edit(CW / "mods/ModsScreen.java",
         ("Modpacks tab", ".addTabs(this.installedTabDef, this.modrinthTabDef, this.modpacksTabDef)", ".addTabs(this.installedTabDef, this.modrinthTabDef)"),
         ("Modpacks hint", "or switch to Browse Mods / Modpacks above", "or switch to Browse Mods above"))
    edit(CW / "mods/ModsScreen.java", ("file hint", "Drop a .jar, .mrpack, .js, or .mcmod.zip here", "Drop a mod's .jar here"), count=2)
    # which mods work: shown on every mod, and checked again before a file is stored
    page_mods = WEB / "minecraft-web-modrinth.js"
    status = json.loads((HERE / "mod-status.json").read_text(encoding="utf-8"))
    status["build"] = BUILD
    rules = (HERE / "web/mods-eo.js").read_text(encoding="utf-8")
    assert rules.count("/*EO_STATUS*/{ mods: {} }") == 1
    rules = rules.replace("/*EO_STATUS*/{ mods: {} }", json.dumps(status, separators=(",", ":")).replace("</", "<\\/"))
    edit(page_mods, ("mod status", "\n\tvar api = {\n", "\n" + rules + "\tvar api = {\n\t\teoState: eoState,\n\t\teoCheck: eoCheck,\n\t\teoFileProblem: eoFileProblem,\n"
                     "\t\teoRemember: eoRemember,\n\t\teoRevision: function () { return eoRevision; },\n"))
    edit(CW / "mods/ModsScreen.java",
         ("filters", '\t\tCOMPAT("Compat", "compatible", "any"),\n\t\tMC_263("MC 26.3", "compatible", "26.3"),\n', '\t\tCOMPAT("Works", "compatible", "works"),\n'),
         ("add button", '\t\t\t\tthis.mrInstallButton.setMessage(Component.literal(installed ? "Reinstall" : "Install"));\n\t\t\t\tthis.mrInstallButton.active = true;\n',
          "\t\t\t\teaglercraftonline.ModStatus.button(this.mrInstallButton, hit, null, installed);\n"),
         ("selected", "\t\t\tModsScreen.this.updateModrinthButtons();\n\t\t}\n\n\t\t@Override\n\t\tpublic int getRowWidth",
          "\t\t\tif (!this.rebuilding) {\n\t\t\t\teaglercraftonline.ModStatus.check(ModsScreen.this.selectedHit(), null);\n\t\t\t}\n\t\t\tModsScreen.this.updateModrinthButtons();\n\t\t}\n\n\t\t@Override\n\t\tpublic int getRowWidth"),
         ("tick", "\tpublic void tick() {\n\t\tsuper.tick();\n", "\tpublic void tick() {\n\t\tsuper.tick();\n\t\tif (eaglercraftonline.ModStatus.changed()) {\n\t\t\tthis.updateModrinthButtons();\n\t\t}\n"),
         ("gate", "ModrinthClient.isInstallInProgress() || hit == null) {\n\t\t\treturn;\n\t\t}\n\t\tfinal String title",
          "ModrinthClient.isInstallInProgress() || hit == null || !eaglercraftonline.ModStatus.allowed(hit, null)) {\n\t\t\treturn;\n\t\t}\n\t\tfinal String title"),
         ("tag", "\t\t\t\tint line3X = tx;\n\t\t\t\tint line3Rem = textW;\n",
          "\t\t\t\tint eoTag = eaglercraftonline.ModStatus.tag(graphics, ModsScreen.this.font, this.hit, x, y, x + w, tx, y + 27, hovered, mouseX, mouseY);\n"
          "\t\t\t\tint line3X = tx + eoTag;\n\t\t\t\tint line3Rem = textW - eoTag;\n"))
    details = CW / "mods/ModrinthProjectScreen.java"
    edit(details,
         ("button", '\t\t\t\tthis.installButton.setMessage(Component.literal(this.isInstalledCached() ? "Reinstall" : "Install"));\n\t\t\t\tthis.installButton.active = sel != null;\n',
          "\t\t\t\teaglercraftonline.ModStatus.button(this.installButton, this.hit, sel, this.isInstalledCached());\n\t\t\t\tthis.installButton.active &= sel != null;\n"),
         ("gate", "\t\tif (v == null || v.fileUrl.isEmpty()) {\n\t\t\treturn;\n\t\t}\n", "\t\tif (v == null || v.fileUrl.isEmpty() || !eaglercraftonline.ModStatus.allowed(this.hit, v)) {\n\t\t\treturn;\n\t\t}\n"),
         ("check", "\t\tthis.depPreviewVersionId = sel.id;\n", "\t\tthis.depPreviewVersionId = sel.id;\n\t\teaglercraftonline.ModStatus.check(this.hit, sel);\n"),
         ("tick", "\t@Override\n\tpublic void onClose() {\n", "\t@Override\n\tpublic void tick() {\n\t\tsuper.tick();\n\t\tif (eaglercraftonline.ModStatus.changed()) {\n\t\t\tthis.updateButtons();\n\t\t}\n\t}\n\n\t@Override\n\tpublic void onClose() {\n"))
    # a file dropped in, whose needed mod can't run here, doesn't stay either
    edit(CW / "mods/WebMods.java",
         ("dropped files", "if (!imported.isEmpty()) installMissingDependencies(imported);", "if (!imported.isEmpty()) {\n\t\t\t\teoImported = imported;\n\t\t\t\tinstallMissingDependencies(imported);\n\t\t\t}"),
         ("dropped file", "\t\t\t\telse installMissingDependencies(List.of(mod));\n", "\t\t\t\telse {\n\t\t\t\t\teoImported = List.of(mod);\n\t\t\t\t\tinstallMissingDependencies(eoImported);\n\t\t\t\t}\n"),
         ("imported list", "\tstatic void installMissingDependencies(List<InstalledMod> targets) {\n", "\tprivate static List<InstalledMod> eoImported = List.of();\n\n\tstatic void installMissingDependencies(List<InstalledMod> targets) {\n"),
         ("failed at the start", "\t\t\tSystem.out.println(\"[webmods] Java mod translation error (\" + mod.file",
          "\t\t\tif (mod.runtimeError.startsWith(\"Entrypoint\")) {\n\t\t\t\teaglercraftonline.ModStatus.failed(mod.file);\n\t\t\t}\n"
          "\t\t\tSystem.out.println(\"[webmods] Java mod translation error (\" + mod.file"),
         ("needed mod refused", "\t\t\t\tstatus = message;\n\t\t\t\ttoast(ok ? \"Mod dependencies\"",
          "\t\t\t\tif (!ok && message.startsWith(\"Needs \") && targets == eoImported) {\n"
          "\t\t\t\t\tfor (InstalledMod mod : new ArrayList<>(targets)) {\n"
          "\t\t\t\t\t\tif (mods.get(mod.file) == mod && !getMissingExternalDepIds(mod).isEmpty()) {\n"
          "\t\t\t\t\t\t\tremove(mod.file);\n"
          "\t\t\t\t\t\t\tmessage = mod.info.name + \" can't be added: \" + message;\n\t\t\t\t\t\t}\n\t\t\t\t\t}\n"
          "\t\t\t\t\tstatus = message;\n\t\t\t\t\ttoast(\"Not added\", truncate(message, 110));\n\t\t\t\t\tnotifyChanged();\n\t\t\t\t\treturn;\n\t\t\t\t}\n"
          "\t\t\t\tstatus = message;\n\t\t\t\ttoast(ok ? \"Mod dependencies\""))
    edit(CW / "mods/WebMods.java",
         ("last gate", "\t\tModJarInspector.ModInfo info = ModJarInspector.inspect(filename, bytes);\n\t\tif (source == ImportSource.MISSING_DEPENDENCY && info.isJavaScript()) {",
          "\t\tModJarInspector.ModInfo info = ModJarInspector.inspect(filename, bytes);\n"
          "\t\tif (isJvmTranslatableKind(info.kind)) {\n"
          "\t\t\tString eoRefused = eaglercraftonline.ModStatus.refuse(ModJarInspector.sanitizeFilename(filename), bytes, () -> accept(filename, bytes, source));\n"
          "\t\t\tif (eoRefused == null || !eoRefused.isEmpty()) {\n"
          "\t\t\t\tModJarInspector.clearUnzipCache();\n"
          "\t\t\t\tstatus = eoRefused == null ? \"Checking \" + filename + \"...\" : info.name + \" can't be added: \" + eoRefused;\n"
          "\t\t\t\tif (eoRefused != null) {\n\t\t\t\t\ttoast(\"Not added\", truncate(status, 110));\n\t\t\t\t}\n"
          "\t\t\t\tnotifyChanged();\n\t\t\t\treturn eoRefused;\n\t\t\t}\n\t\t}\n"
          "\t\tif (source == ImportSource.MISSING_DEPENDENCY && info.isJavaScript()) {"))
    # a mod that stopped the game is marked on this computer
    edit(translator, ("crashed mod", "failedMods[culprit.filename]={id:culprit.id,mod:culprit.name,version:culprit.version,stage:stageStr,detail};}",
                      "failedMods[culprit.filename]={id:culprit.id,mod:culprit.name,version:culprit.version,stage:stageStr,detail};\n"
                      'try{const k="eaglercraftonline.mods",v=JSON.parse(g.localStorage.getItem(k)||"null")||{files:{}};v.files[culprit.filename]={why:"It stopped the game on this computer",id:"",build:%s};g.localStorage.setItem(k,JSON.stringify(v));}catch(_eM){}}' % json.dumps(BUILD)))
    if not any(f["result"] == "works" for m in status["mods"].values() for f in m["files"]):
        edit(CW / "mods/ModsScreen.java", ("first list", "BrowseFilter filterMode = BrowseFilter.COMPAT;", "BrowseFilter filterMode = BrowseFilter.ALL;"))
    refuse = '"Modpacks can\'t be added here. Add their mods one by one."'
    edit(CW / "mods/ModrinthClient.java",
         ("quick install", "\t\t\t\tquickInstallModpackInternal(project, onProgress, guarded);\n", "\t\t\t\tguarded.accept(false, %s);\n" % refuse),
         ("version install", "\t\t\t\tinstallModpackFromUrlInternal(projectId, projectSlug, projectTitle, version.id,\n\t\t\t\t\tversion.fileUrl, version.filename, version.sha1, version.sha512, onProgress, guarded);\n",
          "\t\t\t\tguarded.accept(false, %s);\n" % refuse))
    edit(CW / "mods/WebMods.java",
         ("file picker", "input.accept = '.js,.mjs,.jar,.zip,.mrpack,", "input.accept = '.js,.mjs,.jar,.zip,"),
         ("dropped modpack", re.compile(r'(return "Expected a mod JAR";\n)\t\t\tfinal String packLabel = (?:[^\n]*\n)*?\t\t\treturn null;\n'),
          "\\1\t\t\tstatus = %s;\n\t\t\ttoast(\"Not added\", status);\n\t\t\tnotifyChanged();\n\t\t\treturn null;\n" % refuse))

    # ---- accounts: off before a mod runs, and joining online-mode servers
    edit(CW / "mods/WebMods.java",
         ("JS mod start", re.compile(r"(\tprivate static void runJsMod\([^\n]*\{\n)"), r"\1\t\teaglercraftonline.EoAccounts.modsLoaded();\n"),
         ("Java mod start", re.compile(r"(\tprivate static void runJavaMod\([^\n]*\{\n)"), r"\1\t\teaglercraftonline.EoAccounts.modsLoaded();\n"))
    edit(CW / "WebRelayAuth.java",
         ("join", "\t\tfinal long epoch = authEpoch;\n\t\tif (!WebAccountVault.hasRelayAccount()) {",
          "\t\tif (eaglercraftonline.EoAccounts.java()) {\n"
          "\t\t\tawaitEoJoin(eaglercraftonline.EoAccounts.joinStart(serverId, publicKeyDer, challenge), callback);\n"
          "\t\t\treturn;\n\t\t}\n"
          "\t\tfinal long epoch = authEpoch;\n\t\tif (!WebAccountVault.hasRelayAccount()) {"),
         ("join answer", "\tpublic static void join(final String serverId,",
          "\tprivate static void awaitEoJoin(final String id, final JoinCallback callback) {\n"
          "\t\torg.teavm.jso.browser.Window.setTimeout(() -> {\n"
          "\t\t\tString[] answer = eaglercraftonline.EoAccounts.joinState(id);\n"
          "\t\t\tif (answer.length == 0) {\n\t\t\t\tawaitEoJoin(id, callback);\n"
          "\t\t\t} else if (answer.length == 4 && answer[0].equals(\"ok\")) {\n"
          "\t\t\t\tcallback.done(JoinResult.ok(b64d(answer[1]), b64d(answer[2]), b64d(answer[3])));\n"
          "\t\t\t} else {\n\t\t\t\tcallback.done(JoinResult.fail(answer.length > 1 ? answer[1] : \"Couldn't sign in\"));\n\t\t\t}\n"
          "\t\t}, 100);\n\t}\n\n\tpublic static void join(final String serverId,"))
    edit(JAVA / "net/minecraft/client/multiplayer/WebLoginHooks.java",
         ("signed in", "if (WebRelayAuth.state() != WebRelayAuth.LINKED) {", "if (WebRelayAuth.state() != WebRelayAuth.LINKED && !eaglercraftonline.EoAccounts.java()) {"),
         ("message", '"Link a Microsoft account to join this server"',
          'eaglercraftonline.EoAccounts.lockedByMods()\n\t\t\t\t\t? "This server needs a Java account, and accounts are off while mods are loaded"\n\t\t\t\t\t: "This server needs a Java account: Edit Profile, Sign in with Microsoft"'))
    edit(CW / "ProfileScreen.java",
         ("account's skin kept", "\tprivate void saveOfflineEdits() {\n\t\tif (!this.microsoftTab", "\tprivate void saveOfflineEdits() {\n\t\tif (!eaglercraftonline.EoAccounts.active() && !this.microsoftTab"),
         ("Microsoft tab", "button -> this.selectTab(true))", "button -> this.minecraft.gui.setScreen(new eaglercraftonline.AccountsScreen(this)))"),
         ("account's name in the box", "\t\tthis.nameEdit.setValue(WebProfile.username());\n\t\tthis.nameEdit.setResponder(",
          "\t\tthis.nameEdit.setValue(eaglercraftonline.EoAccounts.shownName(WebProfile.username()));\n"
          "\t\tthis.nameEdit.setEditable(!eaglercraftonline.EoAccounts.active());\n\t\tthis.nameEdit.setResponder("))
    edit(CW / "ProfileScreen.java",
         ("name after a rebuild", "this.nameEdit.setValue(name);", "this.nameEdit.setValue(eaglercraftonline.EoAccounts.shownName(name));"),
         ("own name kept", "WebProfile.save(this.nameEdit.getValue(), ", "WebProfile.save(eaglercraftonline.EoAccounts.keptName(this.nameEdit.getValue()), "), count=2)
    edit(CW / "WebProfile.java", ("account stays in use", "\tpublic static void applySession(final String name) {\n",
         "\tpublic static void applySession(final String name) {\n\t\tif (eaglercraftonline.EoAccounts.keepUser()) {\n\t\t\treturn;\n\t\t}\n"))

    # ---- Realms and Regions
    edit(CW / "RelaysScreen.java",
         ("title button", "TitleScreen.relaysScreen = RelaysScreen::new;", "TitleScreen.relaysScreen = eaglercraftonline.RealmsScreen::new;"),
         ("pause menu button", "PauseScreen.openToLanScreen = OpenToLanScreen::new;", "PauseScreen.openToLanScreen = eaglercraftonline.RealmHostScreen::new;"))
    edit(CW / "WebWorkerLifecycle.java",
         ("one world, one tab", "\t\tLanServers.endLanModSession(0L);\n\t\tresetLanUiDefaults();\n\t\tif (engineHoldsWorld(spec)) {\n",
          "\t\tif (spec.create && spec.packNames.isEmpty()) {\n\t\t\tcollectUserDataPacks(spec);\n\t\t}\n"
          "\t\tif (eaglercraftonline.WorldGuard.ask(spec)) {\n\t\t\treturn;\n\t\t}\n"
          "\t\tLanServers.endLanModSession(0L);\n\t\tresetLanUiDefaults();\n\t\tif (engineHoldsWorld(spec)) {\n"),
         ("from the worker", "\tpublic static void receive(final byte[] message) {\n", "\tpublic static void receive(final byte[] message) {\n\t\tif (eaglercraftonline.WorldRealm.receive(message)) {\n\t\t\treturn;\n\t\t}\n"),
         ("to the worker", "\tprivate static void post(final byte[] message) {\n", "\tpublic static void eoPost(final byte[] message) {\n\t\tpost(message);\n\t}\n\n\tprivate static void post(final byte[] message) {\n"))
    server = CW / "WebWorkerServer.java"
    edit(server,
         ("from the page", re.compile(r"(\tpublic static void serve\(final byte\[\] message\) \{\n)"), r"\1\t\tif (eaglercraftonline.RealmServer.receive(message, current)) {\n\t\t\treturn;\n\t\t}\n"),
         ("to the page", "\tprivate static void reply(final byte[] message) {\n",
          "\tpublic static void eoReply(final byte[] message) {\n\t\treply(message);\n\t}\n\n"
          "\t/** Open to a realm's guests: the world no longer pauses, and chunks are sent at a guest's pace. */\n"
          "\tpublic void eoShare(final boolean on, final int players) {\n\t\tthis.published = on;\n\t\tthis.lanMaxPlayers = players;\n\t\tapplyLanFlags(on);\n\t}\n\n"
          "\tprivate static void reply(final byte[] message) {\n"),
         ("tick", "\t\t\tthis.tickLan();\n", "\t\t\tthis.tickLan();\n\t\t\teaglercraftonline.RealmServer.tick(this);\n"),
         ("stop", "\t\tcloseLan();\n\t\tcurrent = null;\n", "\t\tcloseLan();\n\t\teaglercraftonline.RealmServer.stopped();\n\t\tcurrent = null;\n"))
    # ---- resources: the tag's font, staged with the game's own
    assets = ROOT / "target_teavm_263/src/main/resources/assets"
    shutil.copytree(HERE / "assets", assets, dirs_exist_ok=True)


    # ---- the compiler: comparisons with NaN, as in Java (test/NanCompare.java)
    patch = ROOT / "patches/compiler.patch"
    ours = (HERE / "compiler-nan.patch").read_bytes()
    kept = patch.read_bytes()
    if ours not in kept:
        patch.write_bytes(kept.rstrip(b"\n") + b"\n" + ours)
        listed = ROOT / "patches/manifest.json"
        entry = json.loads(listed.read_text(encoding="utf-8"))
        entry["compiler"]["patch_sha256"] = hashlib.sha256(patch.read_bytes()).hexdigest()
        listed.write_text(json.dumps(entry, indent=1), encoding="utf-8")

    # ---- Webcraft's self-checks of what was just taken out
    checks = ROOT / "scripts"
    engine = checks / "mod_engine"
    edit(engine / "mod_ui_compat.test.mjs",
         ("saved classes", 'key: "full", incKey: "partial", hit, incHit,', 'key: "full", lastKey: "last", hit, snaps: [incHit].filter(Boolean),'),
         # its two boots claim different configs under one jar hash, which a real jar can't
         ("one hash, two jars", "[boot(name, false, old), boot(name, false, null, plain.partial)]", "[boot(name, false, old)]"),
         ("plugins", 'assert.equal(cold.full, undefined, "', 'assert.equal(cold.full.pluginFree, false, "'))
    edit(engine / "mod_ui_compat.test.mjs", ("saved list", ".partial.byKey.length", ".full.sigs.length"), (("saved entry", re.compile(r"\b(plain|cold|first)\.partial\b"), r"\1.full")), count=None)
    edit(engine / "mixin_md_and_unsafe.test.mjs",
         ("key", '/const key="v15:"', '/const key="v18:"'), ("last key", '/const incKey="v16:"', '/const lastKey="v19:"'))
    edit(engine / "worker_boot.test.mjs", ("last key", "'const incKey=\"v16:\"", "'const lastKey=\"v19:\""))
    edit(engine / "worker_boot.test.mjs", ("keys", '["v15:client:", "v16:client:", "v15:server:", "v16:server:"]', '["v18:client:", "v19:client:", "v18:server:", "v19:server:"]'), count=2)
    mjs = checks / "test_runtime_js_fixes.mjs"
    text = mjs.read_text(encoding="utf-8")
    first, last = text.find('test("concurrent forced update checks'), text.find('test("shader warm-up deadline')
    if 0 < first < last:
        mjs.write_text(text[:first] + re.sub(r"(?m)^(\t?)test\(", r"\1test.skip(", text[first:last]) + text[last:], encoding="utf-8")
    else:
        problems.append("test_runtime_js_fixes.mjs: updater checks")
    edit(checks / "test_profile_epk_and_version.py",
         ("version check", re.compile(r"    def test_first_frame_version\(self\):\n(?:[^\n]*\n)*?(?=    def )"), ""),
         ("name", "Not a valid Webcraft profile .epk file.", "Not a valid profile .epk file."))
    edit(checks / "test_ota_update.py", ("update page check", re.compile(r"    def test_render_and_release\("), "    def removed_render_and_release("))


def game():
    twin = JAVA / "net/minecraft/client/gui"
    edit(twin / "screens/TitleScreen.java",
         ("version line", re.compile(r"graphics\.text\(this\.font, versionString, 2, this\.height - 10, ARGB\.white\(widgetFade\)\);"), ""),
         ("Realms button", 'Component.literal("Relays', 'Component.literal("Realms'),
         ("button layout", "      net.minecraft.client.web.WebUpdater.triggerCheckOnce();\n", "      eaglercraftonline.TitleLayout.apply(this);\n      net.minecraft.client.web.WebUpdater.triggerCheckOnce();\n"))
    edit(twin / "screens/multiplayer/JoinMultiplayerScreen.java",
         ("Realms button", re.compile(r'Component\.literal\("LAN Worlds"\), var1x -> [^\n]*new JoinMultiplayerScreen\([^\n]*, true\)\)'),
          'Component.literal("Realms"), var1x -> this.minecraft.gui.setScreen(new eaglercraftonline.RealmsScreen(this))'),
         ("Regions chip", re.compile(r"(\n      if \(this\.lanView\) \{\n         this\.initLanView\(\);\n         return;\n      \}\n)"),
          r"\1      this.addRenderableWidget(eaglercraftonline.EaglercraftOnline.regionsChip(this));" + "\n"))
    edit(ROOT / "port263/java/net/minecraft/client/gui/screens/PauseScreen.java", ("Realms button", 'Component.literal("Open to LAN")', 'Component.literal("Realms")'))


    servers = twin / "screens/multiplayer/ServerSelectionList.java"
    edit(servers, ("Top servers", re.compile(r"(\n +)(\w+)\.add\(this\.lanHeader\);\n"), r"\1eaglercraftonline.TopServers.add(this, this.screen, \2);\1\2.add(this.lanHeader);" + "\n"))
    player = JAVA / "net/minecraft/client/multiplayer/PlayerInfo.java"
    edit(player, ("looks", "   public PlayerSkin getSkin() {\n", "   public PlayerSkin getSkin() {\n      return eaglercraftonline.Looks.of(this.profile, this.eoSkin());\n   }\n\n   private PlayerSkin eoSkin() {\n"))

    # the tag: before a name in chat, in the tab list and over a head
    chat = ROOT / "port263/java/net/minecraft/client/gui/components/ChatComponent.java"
    # (these two are compiled before our own code, which puts itself in the hook: EaglercraftOnline.frame)
    edit(chat, ("tag in chat", "\n      if (webChatLineHook != null) {\n", "\n      contents = eoTag.apply(contents);\n      if (webChatLineHook != null) {\n"),
         ("chat hook", "UnaryOperator<Component> webChatLineHook;\n", "UnaryOperator<Component> webChatLineHook;\n   public static java.util.function.UnaryOperator<Component> eoTag = line -> line;\n"))
    tab = twin / "components/PlayerTabOverlay.java"
    edit(tab, ("tag in the tab list", re.compile(r"   public Component getNameForDisplay\((?:final )?PlayerInfo (\w+)\) \{\n"),
               r"   public Component getNameForDisplay(final PlayerInfo \1) {\n      return eaglercraftonline.ChromiumTag.before(\1.getProfile().name(), this.eoNameForDisplay(\1));\n   }\n\n"
               r"   private Component eoNameForDisplay(final PlayerInfo \1) {\n"))
    body = next(ROOT / o["path"] for o in json.loads((ROOT / "patches/manifest.json").read_text(encoding="utf-8"))["classes"]["net/minecraft/world/entity/player/Player"]["outputs"])
    edit(body, ("tag over the head", "   public Component getDisplayName() {\n",
                "   public Component getDisplayName() {\n      Component eoName = this.eoDisplayName();\n"
                "      return this.level().isClientSide() ? eoTag.apply(this.getGameProfile().name(), eoName) : eoName;\n   }\n\n"
                "   public static java.util.function.BiFunction<String, Component, Component> eoTag = (name, shown) -> shown;\n\n"
                "   private Component eoDisplayName() {\n"))

    # An old head angle that isn't a number (seen after getting into a boat): Java leaves "while (angle >= 180)" then, but
    # compiled for the browser the test is turned round and never ends: the game froze. So no comparison here can meet a NaN.
    living = ROOT / "port263/java/net/minecraft/world/entity/LivingEntity.java"
    edit(living, ("endless turn", re.compile(r"( +)while \(this\.getYRot\(\) - this\.yRotO < -180\.0F\) \{\n"), r"\1this.eoAngles();\n\1while (this.getYRot() - this.yRotO < -180.0F) {\n"),
         ("angles", "   public interface WebServerDamageHook {\n",
          "   private static float eoOldAngle(final float now, final float old) {\n"
          "      float turn = now - old;\n"
          "      if (!Float.isFinite(turn)) {\n         return now;\n      }\n"
          "      return Math.abs(turn) > 1080.0F ? now : old;\n   }\n\n"
          "   private void eoAngles() {\n"
          "      if (!Float.isFinite(this.yBodyRot)) {\n         this.yBodyRot = this.getYRot();\n      }\n"
          "      if (!Float.isFinite(this.yHeadRot)) {\n         this.yHeadRot = this.getYRot();\n      }\n"
          "      this.yRotO = eoOldAngle(this.getYRot(), this.yRotO);\n"
          "      this.xRotO = eoOldAngle(this.getXRot(), this.xRotO);\n"
          "      this.yBodyRotO = eoOldAngle(this.yBodyRot, this.yBodyRotO);\n"
          "      this.yHeadRotO = eoOldAngle(this.yHeadRot, this.yHeadRotO);\n   }\n\n"
          "   public interface WebServerDamageHook {\n"))

    record((living, chat, tab, body, servers, player, twin / "screens/TitleScreen.java", twin / "screens/multiplayer/JoinMultiplayerScreen.java",
            ROOT / "port263/java/net/minecraft/client/gui/screens/PauseScreen.java"))


def record(paths):
    """Writes our changes to the game's files down the way Webcraft keeps its own (patches/), which the mod engine checks."""
    sys.path.insert(0, str(ROOT / "scripts"))
    import source_edits
    from buildlib import io_utils
    manifest_path = ROOT / "patches/manifest.json"
    manifest = json.loads(manifest_path.read_text(encoding="utf-8"))
    for path in paths:
        name = path.relative_to(ROOT).as_posix()
        family, output = next(((f, o) for f, c in manifest["classes"].items() for o in c["outputs"] if o["path"] == name), (None, None))
        if not output:
            problems.append("%s: not in patches/manifest.json" % name)
            continue
        raw = (ROOT / "build/raw" / (family + ".java")).read_bytes().decode("utf-8")
        now = path.read_bytes().decode("utf-8")
        edits = source_edits.make_edits(raw, now)
        if source_edits.apply_edits(raw, edits) != now:
            problems.append("%s: could not be written down" % name)
            continue
        (ROOT / "patches" / output["edits"]).write_text(json.dumps(edits), encoding="utf-8")
        output["sha256"] = io_utils.bytes_sha256(now.encode("utf-8"))
    manifest_path.write_text(json.dumps(manifest, indent=1), encoding="utf-8")


phase = sys.argv[1] if len(sys.argv) == 2 else ""
if phase not in ("code", "game"):
    raise SystemExit(__doc__)
{"code": code, "game": game}[phase]()
if problems:
    raise SystemExit("apply.py: these hooks didn't fit, so nothing should be built:\n  " + "\n  ".join(problems))
print("Eaglercraft Online: %s, %d hooks in place" % (phase, done))
