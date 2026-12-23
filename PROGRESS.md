# Progress

| Step | State |
|---|---|
| 1. Unchanged build | Done. Built, played, saved, reloaded, opened again: 0 page errors |
| 2. Old project's wires | Updater, Discord and old addresses removed (`apply.py`). the 45 minute test asked only our own `/api/servers` |
| 3. Name and credits | Title screen, tab, loading, console, error report done. Mod screens still to read through |
| 4. Online features | Realms, Regions, Accounts and tag moved from 26.3-Preformance- `chromium-v1` and connected to Webcraft |
| 5. Mod list | Seen in build 4: Works, Not tested, Doesn't work with reasons; no way in by double-click, Enter, button, Details, needed mod, dropped file or modpack file. **No real Modrinth mod tested yet** (blocked, see below) |
| 6. Mods and accounts | A real thief mod (`test/thief`, 120 ways, three rounds, also from mixins) got 0 of 5 stored fake accounts in build 5. Accounts stay off with mods |
| 7. Polish | Done as far as the checks below go |

| Check | Build | Result |
|---|---|---|
| Mojang's own 26.3 server: normal and online mode, 10 joins in a row, same key each time, chat, kick reason | 11 | passed, 10 of 10 |
| Sign in with Java (pretend Microsoft), name and skin, refresh after closing, two error messages | 11 | passed, 8 of 8 |
| Starts with new, old, damaged and empty settings | 11 | passed, 0 page errors |
| Save, close, open again, 3 times: blocks, chest, level | 11 | passed without mods and with 10 test mods |
| Tab closed without saving, browser killed, graphics lost, same world in two tabs | 11 | passed, 12 of 12 |
| Settings pages in a world, resource pack kept, mouse M1 to M13 | 11 | passed |
| No way in for a mod that can't run: button, double-click, Enter, Details, dropped file, modpack, needed mod | 11 | passed, 8 of 8 |
| Thief mod (120 ways, three rounds, also from mixins) against 5 stored fake accounts | 11 | 0 stolen, 0 requests |
| Mods that crash at the start, in the menu, while drawing (build 7), in the world, or hang | 11 | nobody locked out |
| Realm with 4 mods: the guest sees them, adds them, joins by itself; a mod only the host has | 11 | passed |
| The 9 Realms points, tag in chat, tab list and over the head, Wardrobe skin and cape | 11 | passed, 15 of 15, slowest answer 1.05 s |
| Joining from the public list | 7 | passed |
| 45 minutes with 10 test mods: 120 activities, Nether, End, boats, TNT, deaths | 11 | no crash, no freeze, 0 page errors, 0 game errors, page memory level at 631 to 670 MB; the only address asked was our own `/api/servers` |

Not tested: the live hub and regions, a real Java account, real Modrinth mods, guests on other versions, a real graphics card.

Blocked: Modrinth can't be reached from the workspace, so no mod is green yet. It needs maz_35: allow modrinth.com, api.modrinth.com and
cdn.modrinth.com for the workspace, or say yes to testing the mods on GitHub.

For the main chat: other players' skins and capes come from `GET https://eaglercraft.online/api/wardrobe?u=<name>` with the answer
`{skin, slim, cape}` (PNG data URLs). That address is our guess and has to be checked or made.

Checks: `eaglercraftonline/test/`: page.test.mjs, mods.test.mjs, SplitterTest.java, thief/ and bad/ (test mods), server/ (Mojang's own server, after each build).
