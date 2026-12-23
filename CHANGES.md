# Changes to Webcraft in Eaglercraft Live Mods 26.3 V2

Webcraft is by chiikabu, under the Apache License 2.0 (`LICENSE`, `NOTICE`). maz_35 changed it. The changes are applied by `eaglercraftonline/apply.py`, which lists every place.

- Added Eaglercraft Online (`eaglercraftonline/`): Realms with Secure Mode, Regions, accounts, Top servers' list and the Chromium tag.
- Java servers are reached through our two regions over plain Wisp. The Relays screen and Open to LAN are replaced.
- Removed the updater, its addresses, and starting builds it had saved.
- Removed the Discord links.
- Changed the names shown to players. The credits in `Credits.java`, which other values were computed from, are replaced by those values.
- The account vault also protects our own account keys and server. Accounts are off while mods are loaded.

- Main menu: Singleplayer, Multiplayer, Realms and Mods in full width, Options and Edit Profile below.
- Adding a mod keeps the work done for the mods before it, and Fabric API comes prepared in the file.
- No modpacks.
- The mod list says Works, Not tested or Doesn't work and why, and mods that can't run can't be added in any way.
- Realms with mods: guests see which mods they need, add them, and join by themselves.
- A mod that breaks the main menu or the picture is left out at the next start by itself.
- A world can be open in one tab only.
- The compiler (TeaVM) treats comparisons with NaN as Java does (`eaglercraftonline/compiler-nan.patch`). This also fixes boats that leave the ground.
