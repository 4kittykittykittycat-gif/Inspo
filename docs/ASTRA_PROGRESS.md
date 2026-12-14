# ASTRA mod compatibility

## Baseline on 1459ad029

The locked 26.3 corpus has 500 targets and 517 verified archives. All 500 passed dependency and environment planning on both sides. The goal requires 495 verified targets. Optimization mods remain in the denominator.

Direct and fiber JDK 25 checks each matched 4,426 of 4,427 cases with the documented Unicode character name deviation. Both runs used the game class pack and all library suites. The patch, JVM translator, WebGPU, SIMD and standalone engine runtime checks passed. Native shader baking compiled all 219 pipelines. Browser shader behavior remains unverified.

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

## Integration

Reviewed NEON through 6245aeb and its benchmark notes. The harness changes are confined to scripts/mod_engine and this document. No rendering, scheduling, compiler or game patches changed.
