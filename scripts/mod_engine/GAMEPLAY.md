# 26.3 gameplay handoff

The goal is at least 99% verified compatibility across 500 targets. Prioritize content, terrain generation and packs. Test optimization mods last and keep them in the denominator. Fix behavior shared by the runtime, loader, Mixin engine and resource pipeline. Avoid per-mod branches, exclusions and silent fallbacks.

## Reproduce the test inputs

Use JDK 25, Node 22 or newer and Chromium. The [build instructions](README.md) cover the engine and class packs. The local build used ASM 9.10.1, Fabric Loader 0.20.0, Sponge Mixin 0.17.5+mixin.0.8.7 and MixinExtras Fabric 0.5.5. Prepare the client, libraries, game assets and TeaVM build separately. Keep the engine table, modded Wasm module and class packs from the same build.

Run these commands from the repository root. The lock contains public version IDs, filenames and checksums. The first command fetches missing files from Modrinth and verifies cached files. It preserves a matching local corpus and refuses to replace a different one.

```sh
node scripts/mod_corpus.mjs --locked
node scripts/mod_engine/check_corpus.mjs --gameplay-first --out build/plan-check
node scripts/mod_engine/runtime_selfcheck.mjs --pack build/mod-engine/engine-classes.zip
```

Serve the staged site locally on port 8264. Set `CHROME_PATH` if needed. Use a distinct output directory and build label whenever the engine, scripts or corpus changes. Add `--resume` only for the same inputs.

```sh
export WORLD_MS=420000 TITLE_MS=240000
url='http://127.0.0.1:8264/?webgl&seed=8675309'
run_pack() {
  node scripts/mod_engine/live_check.mjs --url "$url" --out build/pack-check --settle 5 --play --name "$1" --slugs "$2"
}
run_pack terrain terralith,towns-and-towers,dungeons-and-taverns,natures-compass
run_pack homestead farmers-delight-refabricated,more-delight,appleskin,macaws-furniture,toms-storage,storagedrawers,mouse-tweaks
run_pack exploration biomes-o-plenty,waystones,travelersbackpack,explorers-compass,natures-compass,jei
run_pack config malilib,cherished-worlds,betterdays
node scripts/mod_engine/check_corpus.mjs --live --interact --gameplay-first --jobs 1 --settle 5 --url "$url" --out build/live-1 --build local-1
```

## Last local results on December 13, 2026

All 500 client and server plans passed against 517 distinct archives. The full live sweep is incomplete. A plan only checks the loader's selection. A live inventory check alone leaves recipes, rendering, terrain generation and other feature behavior unverified.

| Test | Last observation | Next check |
| --- | --- | --- |
| Terrain | World entry, inventory and remote chunk loading succeeded. The server did not confirm oak plank placement. | Compare client position, selected slot, block target and server state after travel. Check that a sampled modded biome actually generated. |
| Homestead | The server confirmed placing and breaking an acacia cabinet. The first screenshot showed an outline before terrain finished drawing. | Inspect the delayed screenshot, open the cabinet and verify inventory persistence. |
| Exploration | The server confirmed placing and breaking algal end stone after travel. The registry listed 69 modded biomes. | Confirm a modded biome on both sides and verify actual structures and mod interactions. |
| Config | The world loaded with 24 shader errors. | Retest the new baked shader lookup against equivalent GLSL sources. Keep errors for unsupported shader code. |

These pack results precede the new biome sample and container screen checks. Retest on a fresh build before crediting them. Both direct and fiber JDK runs matched 4,426 of 4,427 checks with a documented Unicode character name difference. Those checks measure Java behavior separately from mod compatibility.
