# Progress

| Step | State |
|---|---|
| 1. Unchanged build | Done. Built, played, saved, reloaded, opened again: 0 page errors |
| 2. Old project's wires | Updater, Discord and old addresses removed (`apply.py`). 10 minute network log still to do |
| 3. Name and credits | Title screen, tab, loading, console, error report done. Mod screens still to read through |
| 4. Online features | Realms, Regions, Accounts and tag moved from 26.3-Preformance- `chromium-v1` and connected to Webcraft |
| 5. Mod list | Seen in build 4: Works, Not tested, Doesn't work with reasons; no way in by double-click, Enter, button, Details, needed mod, dropped file or modpack file. **No real Modrinth mod tested yet** (blocked, see below) |
| 6. Mods and accounts | A real thief mod (`test/thief`, 120 ways, three rounds, also from mixins) got 0 of 5 stored fake accounts in build 5. Accounts stay off with mods |
| 7. Polish | See the checks |

| Check | Build | Result |
|---|---|---|
| Sign in with Java (pretend Microsoft), refresh after closing, two error messages | 3 | passed, 8 of 8; B-4 found |
| Starts with new, old, damaged and empty settings | 6 | passed, 0 page errors |
| Save, close, open again, 3 times: blocks, chest, level | 6 | passed without mods and with 10 test mods |
| Tab closed without saving, browser killed while busy, graphics lost | 6 | passed |
| Settings pages in a world | 6 | passed, 9 of 9 |
| Resource pack dropped in, turned on, kept | 6 | passed |
| Mouse M1 to M13 | 6 | passed (kick while locked: with the server test) |
| Realm with 4 mods: guest without them sees which, adds them, joins, /register, chat | 5 | passed; joining by itself after the reload failed (B-7) |
| Mods that crash: at the start, endless loop, wrong mixin, in the world | 5 | passed; menu and drawing failed (B-8, B-9) |

Blocked: Modrinth can't be reached from the workspace, so no mod is green yet. It needs maz_35: allow modrinth.com, api.modrinth.com and
cdn.modrinth.com for the workspace, or say yes to testing the mods on GitHub.

For the main chat: other players' skins and capes come from `GET https://eaglercraft.online/api/wardrobe?u=<name>` with the answer
`{skin, slim, cape}` (PNG data URLs). That address is our guess and has to be checked or made.

Checks: `eaglercraftonline/test/`: page.test.mjs, mods.test.mjs, SplitterTest.java, thief/ and bad/ (test mods), server/ (Mojang's own server, after each build).
