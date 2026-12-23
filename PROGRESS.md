# Progress

| Step | State |
|---|---|
| 1. Unchanged build | Done. Built, played, saved, reloaded, opened again: 0 page errors |
| 2. Old project's wires | Updater, Discord and old addresses removed (`apply.py`). 10 minute network log still to do |
| 3. Name and credits | Title screen, tab, loading, console, error report done. Mod screens still to read through |
| 4. Online features | Realms, Regions, Accounts and tag moved from 26.3-Preformance- `chromium-v1` and connected to Webcraft |
| 5. Mod list | Written: Works, Checking, Not tested, Doesn't work, with a gate on every way in (`test/mods.test.mjs`, 21 checks). To see in the game |
| 6. Mods and accounts | Our keys and account server protected, accounts off with mods. A real test **mod** still to do |
| 7. Polish | Not started |

Realms, played with two copies of the game over a local hub and a local Wisp region: open private with Secure Mode, join by code,
no moving before login, /register, mistyped password, chat, kick, 3 wrong passwords, /login, ban, banned player refused, Close Realm
with the host staying in the world. **Not tested:** the live hub and regions, a public realm with its picture, other versions joining,
a real Java account, realms with mods.

Not moved yet: Top servers in the Multiplayer list, Wardrobe (capes, other players' looks), needed mods shown before joining a realm.
For the main chat: the hub's details have no place for a realm's mod list. Joining needs one to show the mods first.

Checks: `eaglercraftonline/test/page.test.mjs` (Node, real Chrome, fake accounts) and `SplitterTest.java`.
