# ASTRA mod compatibility

## Baseline on 1459ad029

The locked 26.3 corpus has 500 targets and 517 verified archives. All 500 passed dependency and environment planning on both sides. The new cloud run has **0 functionally verified, 500 untested**. The goal requires 495 verified targets. Optimization mods remain in the denominator.

Direct and fiber JDK 25 checks each matched 4,426 of 4,427 cases with the documented Unicode character name deviation. Both runs used the game class pack and all library suites. The patch, JVM translator, WebGPU, SIMD and standalone engine runtime checks passed. Native shader baking compiled all 219 pipelines. Browser shader behavior remains unverified.

## Reproduce the report

Run from the repository root after restoring the locked corpus as described in [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md).

```sh
node scripts/mod_engine/check_corpus.mjs --gameplay-first --out build/plan-check
node scripts/mod_engine/compatibility.mjs --plans build/plan-check/corpus-report.json --out build/compatibility.json
node --test scripts/mod_engine/compatibility.test.mjs scripts/mod_engine/travel.test.mjs
```

For a single build, supply `--build LABEL --live DIRECTORY` to read individual target reports. Keep build labels unique and use the same corpus, URL, test mode and inputs for a resumed run. Smoke success counts as partial. The report records active client status separately because a loader record cannot establish that every entrypoint ran.

Use `--reviews FILE` to add reviewed evidence. The JSON object contains `build`, the `corpus` digest from the generated report, and `targets` keyed by slug. Each review needs an `evidence` reference to retained logs, screenshots or reports, an `observation` describing the feature and measured behavior, and a `stages` object. Record classLoading, clientInit, serverInit, worldEntry, gameplay and multiMod independently. Use passed, failed, blocked, partial or inapplicable. Omit untested stages. Explain inapplicable stages in the observation. Credit gameplay only after checking the relevant features, including persistence when applicable. Do not credit all members of a pack for one block interaction.

## Gameplay and integration

The travel harness now computes block centers numerically, including negative coordinates, and checks both server and client position before placement. The previous expression could emit invalid subtraction for negative coordinates. Regression tests cover 16 coordinate pairs. The cause of the earlier terrain pack placement failure remains open.

Retest terrain placement and actual generation, homestead storage and persistence, exploration biome and structure behavior, and configuration pack shader errors before expanding the sweep. Results from the earlier handoff remain historical.

Changes are confined to scripts/mod_engine and this document. No shared rendering, scheduling, compiler, release metadata or game patches changed. Only main was advertised by origin at the first NEON check.
