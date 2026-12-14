# ASTRA mod compatibility

## Baseline on 1459ad029

The locked 26.3 corpus has 500 targets and 517 verified archives. All 500 passed dependency and environment planning on both sides. The goal requires 495 verified targets. Optimization mods remain in the denominator.

Direct and fiber JDK 25 checks each matched 4,426 of 4,427 cases with the documented Unicode character name deviation. Both runs used the game class pack and all library suites. The patch, JVM translator, WebGPU, SIMD and standalone engine runtime checks passed. Native shader baking compiled all 219 pipelines.

## Reproduce the report

Run from the repository root after restoring the locked corpus as described in [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md).

```sh
node scripts/mod_engine/check_corpus.mjs --gameplay-first --out build/plan-check
node scripts/mod_engine/compatibility.mjs --plans build/plan-check/corpus-report.json --out build/compatibility.json
node --test scripts/mod_engine/*.test.mjs
```

For a single build, supply `--build LABEL --live DIRECTORY` to read individual target reports. Keep build labels unique and use the same corpus, URL, test mode and inputs for a resumed run. Smoke success counts as partial. The report checks both loaders for completed pre-launch, common and side-specific entrypoints. Only class definitions traced to the owning archive count. The original local-1 run recorded definitions by caller, so its class counts are diagnostic only. Older reports lack some of these fields and leave those stages untested.

Use `--reviews FILE` to add reviewed evidence. The JSON object contains `build`, the `corpus` digest from the generated report, and `targets` keyed by slug. Each review needs an `evidence` reference to retained logs, screenshots or reports, an `observation` describing the feature and measured behavior, and a `stages` object. Record classLoading, clientInit, serverInit, worldEntry, gameplay and multiMod independently. Use passed, failed, blocked, partial or inapplicable. Omit untested stages. Explain inapplicable stages in the observation. Credit gameplay only after checking the relevant features, including persistence when applicable. Do not credit all members of a pack for one block interaction.

## Gameplay on the initial engine

The single-target local-1 run started with **0 verified, 2 partial, 498 untested** after its first two results. TerraBlender and Biomes O’ Plenty passed world entry and inventory. The latter registered 69 biomes. No generation credit yet.

The pack runs use the [gameplay commands](../scripts/mod_engine/GAMEPLAY.md) with WebGL, seed 8675309 and Chromium using SwiftShader. The live harness now retains a screenshot on failure and records server and client position and selected item before placement. Regression tests cover 16 coordinate pairs, including negative block centers.

| Pack | Evidence | Still open |
| --- | --- | --- |
| Terrain, local-1 | Obtained Nature’s Compass. Client reported plains at 745, 80, 819 before neighboring chunks arrived. Server rejected the sample. | The 26.3 client level always reports chunks present. Check its chunk cache directly, including neighbors needed by biome interpolation. |
| Terrain, local-2 | After travel to 793, 220, 847 only 1 of 81 points was ready. All 81 later reported deep cold ocean. Server confirmed 761, 80, 815. Oak planks rendered on a stone platform. The server confirmed placement and removal. No errors or dropped hooks. | The earlier placement failure did not recur. 95 registered mod biomes, none observed. Verify terrain, structures and compass search. |
| Homestead, local-1 | The server confirmed placing and breaking an acacia cabinet. Right-click opened a 27-slot cabinet. The menu and item were visible. The earlier block screenshot showed only sky. | Verify world rendering, transfer and reload. Inspect missing texture references for connectors and drawers. |

## Extended gameplay

The first 10 single-target results on local-1 had 10 world entries, **0 verified, 9 partial, 1 failed, 490 untested**. Dungeons and Taverns entered the world and then hit the 90-second screenshot timeout. The pack result below does not replace that failure. Keep the original run and inputs separate from later engine revisions.

| Pack | Observations | Open issues |
| --- | --- | --- |
| Exploration, local-3 | Client and server reached the remote platform with algal end stone. JEI showed ingredients. 69 mod biomes registered, 30 of 81 destination samples loaded within 60 seconds, all deep cold ocean. | The server rejected placement. The client still reported pitch −90° after the command requested 60°. The new driver waits for a real block hit on the support before clicking. Retest, then check biome generation, storage, travel and recipes. |
| Config, local-4 | Zero shader errors on this run, down from 24 in the earlier report. Eight eager pipelines, 185 warmed, one on demand. The client stayed connected through placement and removal with no errors, inactive archives or dropped hooks. | Test the hotkeys, world list and clock controls. |
| Homestead, local-5 | Placed, rendered, opened and broke a Farmer’s Delight acacia cabinet. Moved three lapis into it through the GUI. Saved, disconnected and rejoined via world selection. The server confirmed the same block, three stored, zero carried and one control shard. Withdrew the stack. The server then reported zero stored, three carried and one shard. | The driver correctly failed the run on an earlier vanilla prewarm with a missing knives tag. Six particle texture warnings on connector and drawer models. No hook drops or worker crashes. |
| Terrain, local-6 | Observed 259 generated chunks. The server located Terralith highlands at 12, 64, 88. All 25 ready client samples agreed. The server also confirmed the biome at −4, 64, 72 and short grass at 8, 64, 88. Dungeons and Taverns wild ruin at chunk 3, 6 and Towns and Towers ocean village at 30, 37 each had a valid one-piece start. | The screenshots showed partial terrain and water. Inspect template blocks and rendered pieces before crediting structures. Nature’s Compass still needs a search. |

Local-3 through local-6 used the watchdog fix and the initial engine Wasm. Local-5 and local-6 included the optional test observer version 1.0. Neither the observer nor unreviewed pack members earn corpus credit. Use the [feature checks](../scripts/mod_engine/GAMEPLAY.md#feature-checks) to reproduce the interactions.

## Translator

The repeat loop watchdog failed twice under concurrent browser load. A heavy callback took 1,010 ms at reduced process priority and 502 ms at normal priority despite its 100 ms repeat budget. The clock started after 1,024 back-edges. The following 4,096-edge rate sample could consume the budget before the next check, and larger adaptive samples could skip the repeat step limit.

Previously over-budget methods now start the clock on entry and check every 64 back-edges or at the remaining limit. Ordinary methods retain the original fast path. This affects any translated method that trips the watchdog. No corpus failure has yet been attributed to this issue. The same repeat test took 103 ms with concurrent browser load. A new regression checks the step cap with a fast loop. The existing time and step thresholds are unchanged.

All 86 translator cases passed, as did patch composition, WebGPU, 13 SIMD kernels and the class-pack runtime suite. Both complete JDK comparisons matched 4,426 of 4,427 with the same documented deviation. The new staged JS and release metadata were verified over loopback. Engine Wasm, table and class pack match the initial engine byte for byte.

After compatibility work, optimize the translator for transfer size, startup time, memory and execution speed. Compare identical inputs and compression settings. Recheck both Java paths and gameplay before accepting gains. The original staged translator was 3,227,554 bytes minified, 854,333 gzip, 833,058 Brotli at quality 4 and 700,261 Zstandard.

## Integration

Reviewed NEON through 6245aeb and its benchmark notes. The only shared file changed is webcraft-version.json, adding a pending 26.3.3-beta.3 release entry. Reconcile any parallel prerelease entry before shipping. No rendering, scheduling, compiler or game patches changed.
