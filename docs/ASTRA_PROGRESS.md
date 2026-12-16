# ASTRA mod compatibility

## Baseline on 1459ad029

The locked 26.3 corpus has 500 targets and 517 verified archives. All 500 passed dependency and environment planning on both sides. The goal requires 495 verified targets. Optimization mods remain in the denominator.

Direct and fiber JDK 25 checks each matched 4,426 of 4,427 cases with the documented Unicode character name deviation. Both runs used the game class pack and all library suites. The patch, JVM translator, WebGPU, SIMD and standalone engine runtime checks passed. Native shader baking compiled all 219 pipelines.

## Parallel pack verification

`run_packs.mjs` runs bounded parallel Chromium sessions on a frozen driver and distribution. See [the batch instructions](../scripts/mod_engine/GAMEPLAY.md#run-and-review-packs-in-parallel). The content plan groups 57 distinct targets into four packs with shared world setup. The evidence collector rechecked 35 files from the industry run, including four profiles. It generated no target verdicts. Treat every new run as unreviewed until its actual interactions and visual results have been assessed.

A terminated browser or interrupted queue previously left finished siblings without a batch-wide completion record. The runner now checks and publishes each pack separately. Use a fresh prefix with `--reuse-from` to revalidate intact evidence and retry interrupted cases without overwriting their logs. Failed cases retain their failure flags. Supplying the same previous timings to each shard balances the measured work, with every unmeasured case still scheduled.

The previous host stopped after 182 single-target checks. The 83 clean initial interactions on that sweep earn no gameplay credit. The replacement workspace has the committed reviews and their checksums, but none of the original raw traces or site files. Treat the 75 verified cases on site 34 as historical. The new host validated 517 archives and all 500 dependency plans. New gameplay results require fresh runs and independent review against one staged distribution.

## Reproduce the report

Run from the repository root after restoring the locked corpus as described in [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md).

```sh
node scripts/mod_engine/check_corpus.mjs --gameplay-first --out build/plan-check
node scripts/mod_engine/compatibility.mjs --plans build/plan-check/corpus-report.json --out build/compatibility.json
node scripts/mod_engine/campaign.mjs --plans build/plan-check/corpus-report.json --out build/campaign.json
node --test scripts/mod_engine/*.test.mjs
```

The campaign report reads the checked-in reviews, keeps a history for each of the 500 targets and groups verdicts by the SHA-256 digest of the complete served tree. Use `--live build/live-1 --build local-1` to include the frozen single-target sweep. Use `--verify-evidence` where the original sites, screenshots, logs and reports are available. A plain checkout can reproduce the recorded verdicts but cannot authenticate local observations without those files.

For an audit of the current distribution with locally available evidence, include `--site`. This reads all reviews for the same tree digest and requires the original logs, reports and evidence files. A changed digest under the same path stops the audit. The output distinguishes earlier reviews outside the scope from the current tally. Each of the 500 rows has a `verdict` with the status and individual stages of one complete run. A row without a review is untested unless planning failed.

```sh
node scripts/mod_engine/campaign.mjs --plans build/plan-check/corpus-report.json \
  --site build/site --out build/campaign-current.json
```

Only a complete review can earn a verified verdict. The report never fills missing stages from a second run. When runs on identical sites disagree, the less favorable verdict wins. A run without a site digest stands alone. The two historical pack reviews now include fingerprints of all 5,146 files from each still-available site. The newer live driver also records individual archive digests for comparison against the lock during audit. A classless pack must be active on the server to claim class loading is inapplicable.

At the local-163 audit the best single distribution had **75 of 500 verified**, leaving 420 to reach the threshold. The audit covered 216 distinct targets with runs and 106 with reviewed evidence, including partial cases. The frozen local-1 sweep had completed 170 runs. Its entry and inventory checks alone earn no gameplay credit. See the campaign report for the current per-build breakdown.

Site 34 has digest `9d02ed0b928fcf465acec28928e6a2c4e79a5c58d79812980aaaa13504134818`. On that site the district, terrain, overworld, display, configuration, builders, neighbors, seasons, exploration, homestead, wildlife, forest and gear reviews cover 95 distinct targets. Of these, 19 remain partial and one failed the pack stage. The frozen sweep includes timeouts under compilation and graphics load. For example, the Create World screen appeared in the log for Custom Villager Trades after the driver had already timed out. Count that run as failed until retested.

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

### First reviewed result

On local-8, Better Days ran with a nondefault clock rate of 2. Client time advanced 238 ticks in 119 game ticks. The server recorded 160 in 80, including a second sample after a save and reload. The MaLiLib A+C shortcut opened the correct settings page and displayed its controls. Clicking the Cherished Worlds star filled it in and changed the tooltip from Add to Favorites to Remove from Favorites. The player rejoined the world. No loader, shader, worker, resource or Mixin failures were recorded. **One verified, two partial, 497 untested on this build.** Test persistence across a browser reload for the two client features.

```sh
node scripts/mod_engine/compatibility.mjs --plans build/plan-check/corpus-report.json --build local-8 \
  --reviews scripts/mod_engine/reviews/config-local-8.json --out build/compatibility-8.json
```

Add `--verify-evidence` on the machine holding the original local artifacts. It checks SHA-256 digests and matches review claims to the recorded pack, build, world, classes and entrypoints. The report without that flag retains the reviewed observations and marks them unaudited on that machine. All binaries, worlds, profiles and screenshots remain outside Git.

### Crafting and storage

On local-7 the server confirmed the three recipes. A timed right-click left hunger unchanged and the food in hand. The test now looks up, grabs the pointer and holds use until a change in item or hunger, then checks the server count. Local-11 reproduced all three server counts with the Homestead pack. A shaped recipe produced one acacia coffee table, a crate yielded nine cabbages and bread plus a Farmer’s Delight patty made a More Delight hamburger. Item use started with 30 ticks remaining. Eating restored hunger from 10 to 18 and saturation from 0 to 12.8. The server confirmed no burger remained. The cabinet round trip passed again at 785, 220, 858. The same missing-tag prewarm and six texture warnings remain on this engine. This run stays failed.

### Pack-aware startup

The worker's early vanilla repository resolved modded tags before their providers were present. This affected at least the Homestead and Exploration packs. When active Java mods supply built-in packs, the worker now waits for the world repository to bind tags. A modded repository would already fail the vanilla reuse check. The vanilla and no-pack paths still qualify for prewarming. Regression tests check selection with and without active packs, convention tags, and the position of the guard before the vanilla repository is created.

On local-13, the rebuilt worker entered and reopened Homestead with no prewarm failure, dropped Mixins, unresolved hooks, inactive mods, worker crashes or shader errors. The acacia cabinet rendered at 784, 220, 845. Its 27-slot menu, deposit, rejoin, server counts, withdrawal and removal passed. All three recipes passed. Eating the crafted More Delight hamburger raised hunger from 13 to 20 and saturation from 0 to 12.8. AppleSkin received exhaustion and saturation updates. Its HUD gained six gold outlines and part of the seventh. Five cable and connector models and one drawer hopper still warn about a missing particle texture.

The [local-13 review](../scripts/mod_engine/reviews/homestead-local-13.json) records **three verified, four partial, 493 untested** on that build. Verification covers representative features. It does not certify every recipe, crop or menu. The previous clock measurement belongs to a different build. Keep results distinct when evaluating a release.

```sh
node scripts/mod_engine/compatibility.mjs --plans build/plan-check/corpus-report.json --build local-13 \
  --reviews scripts/mod_engine/reviews/homestead-local-13.json --out build/compatibility-13.json
```

A separate full-page reload check on local-12 found an actual loss of favorite state. The MaLiLib change reached browser storage, but the world tooltip reverted to Add to Favorites on the next startup. The mod writes an NBT file at the game directory root when clicked and reads it during initialization. Investigate persistence before crediting this mod.

### Sweep diagnostics

After 28 targets on local-1, 26 entered worlds and 24 passed the single-target checks. Four failures remain on that build. Besides the earlier screenshot timeout, Friends & Foes never exercised the original data fixer registration on either side. The port uses a reduced initializer. A successful modern save would leave this unresolved. BetterEnd and BetterNether both failed during Minecraft construction.

### Wrapped constructors

Traces of the two startup crashes exposed a shared bug. A MixinExtras operation wrapping construction of the resource repository received a null source array. WorldWeaver is a dependency of three targets including BCLib. The splitter had divided the replacement between two void hooks with no access to the operands.

The engine now pairs nested allocations with their constructors. For an eligible wrapped site it passes the original arguments through a private dispatch hook and returns the constructed value. The original constructor path remains available. No uninitialized object crosses the bridge. Unmatched sites remain visible in the report. The new table and modded Wasm must ship together. These changes added 14,277 and 5,237 bytes respectively before compression.

On local-17 BetterNether and on local-18 BetterEnd both passed construction and reloaded their own resources with BCLib active. The initial BetterNether driver timed out on a real welcome screen. Its worker also lost persistence after registry setup blocked IndexedDB callbacks for 31.7 seconds. These are open issues. No gameplay credit for either constructor result.

The synthetic bytecode tests cover array arguments, exception propagation and missing hooks. A separate ASM check exercises nested construction, wide parameters and denied members, then verifies the woven client constructor's data flow. Both JDK runs still match 4,426 of 4,427. Run these after weaving with the same ASM libraries as the build.

```sh
mkdir -p build/verify-weaver
javac --release 17 -proc:none -cp "$MIXIN_LIBS/*" -d build/verify-weaver \
  scripts/mod_engine/EngineWeaver.java scripts/mod_engine/probe/WeaverCheck.java
java -cp "build/verify-weaver:$MIXIN_LIBS/*" WeaverCheck target_teavm_263/build/mod-engine/engine.jar
```

### World observation and first-run prompts

Local-14 reached a generated Biomes O' Plenty orchard in Exploration. The terrain sampler found modded biomes in 123 of 231 positions. Placement and removal passed after travel. Menus, searches, storage, waystones and recipes still need their own tests. Some mods expose custom entrypoints through a library. The loader report now distinguishes resolving an entrypoint instance from completing a standard initialization method.

On local-16 the favorites file contained 32 bytes before a page reload. It was missing from both the database preload and the reopened file system. The button reverted to Add to Favorites. The world itself reopened. Local-15 also caught a race between an extra creation click and the Cancel button. A fresh profile now waits for the empty list to open world creation.

The new observer records structure template names, pivots and rotations, with comparison samples extracted independently from the tested archives. A start or a template made entirely of markers cannot pass this check. See [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md) for the commands and evidence limits.

On local-18, Escape on WorldWeaver's checked welcome screen reached the main menu. During creation I selected Yes through a separate mouse input after inspecting the experimental-world warning. Both steps are now explicit driver options. The server gave the player aeridium and reported the End advancement. A missing driver binding stopped the dimension check. The new regression requires client arrival, a loaded chunk and a server dimension match. This worker also lost persistence after 28.2 seconds on the old restore path. Keep this run separate from automated reruns.

### Game directory files and slow startup

The storage bridge now persists a narrow set of game-root files used for mod settings. It accepts plain .dat and .nbt names, keeps the existing access restrictions, and maps these files to a separate key range when the client owns config storage. It leaves the world directory, jar mounts and identical names in /config separate. The translator restores the files before mod initialization. The storage timeout now starts once the event loop can deliver the first IndexedDB callbacks. The deadline still applies to a stalled database. Under load, synchronous startup previously consumed between 20 and 68 seconds of that budget in several packs.

Local-25 on site 8 retained the star across a full page reload. A screenshot and the Java tooltip both show Remove from Favorites on the saved world. The 32-byte NBT file in memory, IndexedDB and the newly initialized file system had the same SHA-256 digest. The action bar setting also saved as false. The clock check failed to obtain a continuous sample, so the run earns no pack credit. Repeat all three checks together. The isolated file, restore deadline, patch, translator, world-mod, WebGPU, SIMD and runtime checks passed.

### Menu and generation diagnostics

Local-24 reached the world but the compositor stopped supplying fresh frames. The failure capture succeeded after opening a new stream. The optional capture mode now retries a stalled stream once and still requires two ordered frame timestamps. On local-25 the saved world reopened and MaLiLib's disk value was unchanged, but the final screen check timed out. The clock probe now records every sample and requires a continuous span after a backwards client tick correction. It does not retry a wrong measured rate.

The menu driver now checks pointer and keyboard actions, item components on the server and portable storage transfers across a rejoin. It verifies the floor on both sides before moving the player. Local-22 fell before the floor arrived. Observer 1.3 records the first template's jigsaw connector count and the number of resolved and populated target pools. In a separate JDK 25 reference run, vanilla data fixing preserved all four street connectors on the forest meeting point and all eleven ship connectors on the ocean base. Compare those counts against generation before assigning a cause to the single-piece starts.

Local-20 and the profiled local-21 still lost registry entries when loading BetterEnd and BetterNether together. In both runs BlockDefinitionLoader.run exceeded 12 seconds by the first rate sample at 5,122 back-edges. Keep the watchdog in place. The new startup profile option records the raw V8 samples and a separate Java method map to investigate that cost.

### Exploration and village checks

Local-27 entered a Biomes O’ Plenty orchard. JEI displayed three wheat in a row and one bread after the inventory recipe key. The backpack opened, received three lapis in slot zero, and retained the stack across save, disconnect and rejoin. After withdrawal the server counted three lapis, one backpack and one control amethyst. JEI startup alone took 4.193 minutes on first entry and 2.707 on rejoin under heavy load.

The run failed both compass actions. The driver matched the Search field as a second button. It also typed before the biome list arrived. The menu probe now checks AbstractButton instances and can wait for actual list counts before and after filtering. Repeat the pack before awarding credit.

Both forest and ocean starts on local-26 were still one piece. All four forest connectors and all eleven ocean connectors resolved to populated pools. On local-28 without Terralith and its alternate placement dependency, the forest village at another location had 163 pieces, including streets. The client matched all 24 sampled template blocks. Five server checks matched, then grass at -1289, 110, 942 disagreed. The driver now keeps up to three later readings for diagnosis and continues to the next view. Any initial disagreement still fails the run.

The five Tom’s Storage models and Storage Drawers hopper that warned on local-13 have no particle slot in the original archives. The two models with a parent use the vanilla block/block model, which has no parent or texture slots. All explicitly referenced textures exist. Keep these warnings visible. The individual blocks still need visual review.

Local-29 added only Lithostitched to the local-28 pack. At the exact same chunk (-81, 59) the forest meeting point retained all five populated connectors but only one of 163 pieces. At chunk (30, 37) the ocean village retained all eleven populated connectors and generated no ships. A temporary trace saw 80 consecutive empty candidate lists, with a holder returned for every corresponding requested pool. This diagnostic distribution earns no credit.

Local-30 reached the orchard world and used the inventory. The server logged a 73.887-second delay and later stopped reporting ticks during platform preparation. The check expired before any menu opened. Wait for the first mode change and floor acknowledgement within the world deadline. Preserve failed feature assertions when running later independent checks. Stop for a disconnection or an interrupted action. All 50 Node tests passed, including the new control-flow cases.

The first 42 single-target runs include two further failures. From the Fog logs an invalid resource identifier on both sides. The same uppercase name and spaces occur in the original archive. Ecologics logged its title screen at 259.7 seconds after the check had timed out. Neither run earns credit.

### Session hooks

On the original sweep Snow! Real Magic! reached a world with Kiwi but one injection into the telemetry sender factory could not be verified. The port omitted that private method. The browser now keeps both call paths to it. The factory returns the existing disabled sender. The outside sender is memoized. Neither path starts a service or a log.

Site 9 passed the compiled method check but failed the same check on the class pack. The original `local` rule selects desktop bytecode, including the service calls. Discard that build. The new `local-port` rule selects the browser implementation while retaining the same dispatch permissions. Site 12 passed the [packaged method check](../scripts/mod_engine/README.md#check-a-local-method-in-the-class-pack), including the woven dispatch, plus the runtime and constructor checks. The table and all 28,557 woven files matched the previous link inputs byte for byte. Live verification is pending.

### Building packs

Local-32 loaded nine building mods on site 8, registering 2,960 blocks and 2,966 items. The survival crafting table yielded three oak paths, two roofs, four bridge sections, three horse fences and eight candy cane blocks. In each case the player took the output, placed one, checked the server count, then broke it in creative. The sixth preview showed four vanilla blue concrete stairs. The original game and Moar Concrete archives declare the same six blue concrete positions with different output namespaces. No modded stairs were crafted. The run stays failed. The remaining three cases were unreached. Repeat with the distinct brick recipe in [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md#feature-checks).

This pack also reached 94,579 block states. The existing worker failed at reset and all sections went through the local compiler. Keep that finding separate from the recipe conflict. The next build tests how to preserve the wire format and worker eligibility on large registries.

Site 14 now keeps direct state IDs from 0 to 65,534 and reserves 65,535 for unresolved palette entries. A state outside the wire range or a block ID wider than its field makes that section ineligible, including a wide state in the neighboring cells. No remapping, changes to worker messages or changes to shader tag indexes. JDK 25 checked seven registry sizes, two consecutive resets, the last usable ID and wide IDs up to the signed integer maximum. The linked build completed.

```sh
mkdir -p build/mesh-state-check
CP="$PWD/build/client-26.3-patched.jar:$GAME_LIBS/*"
javac -proc:none -d build/mesh-state-check -cp "$CP" scripts/mod_engine/probe/MeshStateCheck.java
(cd build/mesh-state-check && java -Xmx1600m -cp ".:$CP" MeshStateCheck)
```

The driver can now acquire a crafting table from the game, fill all nine cells from main inventory, check individual placement costs and test changes to existing blocks across a rejoin. Failed previews stop that craft and leave the pack failed, even when controls can safely proceed to the next recipe. On local-33 a static title screen exhausted both compositor streams. A direct screenshot can now provide a fresh image after both attempts close. The driver records the number of direct captures. All 54 Node tests and three Python archive tests passed.

### Configuration across a page reload

All three targets in the [local-37 review](../scripts/mod_engine/reviews/config-local-37.json) passed their representative features together on site 12. MaLiLib opened from A+C and showed the action bar toggle as true. After editing it, both the saved JSON and the reopened control read false. Cherished Worlds switched from Add to Favorites to Remove from Favorites. Its 32-byte data file had identical digests before saving, in browser storage and after a page reload. The star remained visible and the same world reopened. BetterDays advanced the client clock 260 units in 130 ticks and the integrated server clock 160 in 80, as configured.

Both startups compiled eight eager pipelines and 185 deferred pipelines with one cached on demand. No shader errors, reported missing resources, dropped or unverified Mixins, inactive mods or worker crashes. Keep this three-target result separate from local-13 because the staged distributions differ.

### Runtime warnings and evidence

The first 45 frozen runs on local-1 had 36 recorded smoke passes. Rescanning the original logs found 38 failed mob creations in Naturalist and 16 in Promenade. Naturalist had passed the old check. Promenade already had a failure. The revised local-1 result is **0 verified, 35 partial, 10 failed, 455 untested**. The report retains both the old verdict and the count of runtime failures. A completed world open with a lost server callback or failed entity creation now fails both the live test and evidence audit. All 55 Node tests passed.

Local-34 reached the world with Snow! Real Magic! and Kiwi. The server confirmed the lower oak slab and charged one item. Adding snow failed to convert the slab. The run ended before the final hook audit and save check. No feature credit.

In local-39 the vanilla control cow consumed a spawn egg. The client saw the cow renderer, observed ticks 20 and 28, and targeted the same UUID with a name tag. The integrated server confirmed Visitor1 and a cost of one tag. In the second pen a Naturalist capybara egg led to a disconnect with data ID 20 exceeding maximum 19. No rejoin or modded entity credit. The driver now stops command waits on disconnects as it does for client waits. Use the [living entity procedure](../scripts/mod_engine/GAMEPLAY.md#living-entities) to repeat on a new build.

Observer 1.4 records whether entities are loaded and whether the player's current chunk has reached entity ticking. In local-38 on observer 1.3, chunk (0, 0) was generated at 627.7 seconds. The game located the Forested Highlands there at 666.4 seconds but only confirmed the destination loaded at 799.0 seconds. Keep checking the server after travel. The 61 Node tests passed, and the JDK 25 observer build contains the manifest and one observer class.

The [route check](../scripts/mod_engine/GAMEPLAY.md#travel-between-placed-blocks) exercises named travel in both directions across a save. It reads visible buttons in the list and edits names using normal keys. Three additional tests cover list visibility, label selection and distinct arrival volumes. Local-40 logged an item grant on the worker at 582.6 seconds without a client confirmation by 598.1. The driver now waits up to the configured world timeout for the chat reply, rejects a failed test and stops on disconnect. It still requires the inventory screen to open and close.

### Server startup and structure generation

The worker had a wrapper for the native initServer call. A translated runServer looked the method up separately and missed the same callbacks. Local-31 showed populated source pools and empty shuffled templates. On diagnostic local-36 the callback ran once before loading the world and added more than 10,000 templates. Both dispatch paths now use the wrapper, call the engine body directly once and report unsupported bindings and result errors. The six new tests include order, cancellation and callback exceptions.

Local-38 ran the five locked targets Terralith, Towns and Towers, Dungeons and Taverns, Nature’s Compass and Lithostitched on site 16, without tracing. The compass found Forested Highlands at (12, 15), in agreement with the server. A client biome sample and a server assertion matched. The observer recorded all four starts or chunks. Archive comparisons and server checks gave the following results.

| Structure | Pieces | Populated connectors on first piece | Client matches | Server checks |
| --- | ---: | ---: | ---: | ---: |
| Wild ruin at (-496, -480) | 1 | 0 of 0 | 37 of 40 | 6 of 6 |
| Ocean village at (480, 592) | 46 | 11 of 11 | 64 of 64 on an escort ship | 6 of 6 |
| Forest village at (-1840, -2656) | 124 | 4 of 4 | 13 of 15 | 6 of 6 |

The ship screenshot shows sails, planks and chests. The forest shows streets and mossy stone buildings. The forest differences were two grass blocks replaced by gravel. In the ruin, two decorated pots and a chest were absent. The archive assigns a 60% chance of removal to each of these blocks. A missing village chief pool was referenced by the original jungle center with no definition in the input packs. Nine entity skips and two invalid attachment errors were logged. The final remote interaction at (-1078, 220, -1888) failed despite agreement on player position and selected planks. The floor was visible. No credit for this run.

Observer 1.5 records interaction attempts on the client and server independently, along with the server’s acknowledgement of client loading. The optional `--wait-ticking` requires an active destination chunk before placement. Local-38 reported the earlier camera angle of -90 degrees despite a floor hit. The placement driver now also waits for the client’s 60-degree pitch and an upward hit face. All 76 Node tests passed. The test archive contains only the observer and its Fabric manifest.

### Collection arrays and animation loading

The original single-target run for The Graveyard logged 91 GeckoLib animation failures. The Java array requested by the mod was an array of keyframe triplets. The native collection saw the engine’s generic peer class and returned an array with the wrong component. The bridge now reads the elements once and checks each assignment into a correctly typed array. Four tests cover destination reuse, null termination, nested arrays, partial stores on an array store exception and an array factory called once. A class file scan found 28 class files across 15 archives referring to both FastUtil objects and the erased array overload. These files need further checks.

Local-40 loaded all 16 models and 13 animation files on site 18. The archive contains 92 named animation definitions. No bake exception was logged. The world opened and the server granted an acacia coffin, but the client inventory check timed out. Check moving rendered entities separately before awarding gameplay credit.

### Entity class and attachment data

The spawn failure in local-39 came from the game’s synchronized data builder. An interface call to getClass returned the host wrapper class. Registration used the actual Java type, so the builder allocated too few slots. The weaver now handles Object.getClass on interface receivers the same way as virtual calls. Its regression failed on the previous engine jar. The newly woven jar passed the synthetic checks, the actual constructor check and the existing constructor data flow tests. An isolated weave changed 19 game classes. In the locked archives, 19 primary targets reference synchronized data registration, or 25 when including their dependency trees. These are possible beneficiaries.

Two hanging entities in local-38 reported null attachment positions. The browser’s structure data fixer handled block palettes and omitted the conversion at data version 4314. The data fixer now converts the signed tile coordinates for legacy block-attached entities. This allows the regular structure placer to rotate and move the attachment. It leaves missing or malformed coordinates alone. One template for a jungle torch contained an empty entity record both before and after desktop data fixing. Keep the skipped entity warning and check the original archive when investigating.

The coordinate comparison read the locked archives as data only. It processed each original entity record independently through the 26.3 Java data fixer and the browser twin. The legacy coordinate fields and the resulting block positions matched in all 863 cases across 241 templates in 21 archives, including 744 item frames, 42 glow item frames and 77 paintings. The two reports have SHA-256 `dccf39085cf2559db52178b158db4319611a5f22170f82cb20fe0305a3ad7988`. This only measures attachment position conversion. Other legacy fields, item components and placement in a live world need separate evidence.

```sh
base="$PWD"
dest="$base/build/structure-fix"
mkdir -p "$dest/probe" "$dest/twin"
cp_game="$MC_JAR:$GAME_LIBS/*"
javac -proc:none --release 25 -cp "$cp_game" -d "$dest/probe" \
  scripts/mod_engine/probe/{StructureAttachments,StructureUpgradeCheck,StructureBlockNames,StructureContainers}.java
javac -proc:none --release 25 -cp "$cp_game" -d "$dest/twin" \
  target_teavm_263/src/main/java/dev/browserport/datafix/LegacyItems.java \
  target_teavm_263/src/main/java/net/minecraft/util/datafix/DataFixers.java
(
  cd "$dest"
  cp_port="twin:probe:$base/build/client-26.3-patched.jar:$GAME_LIBS/*"
  java -cp "$cp_port" StructureUpgradeCheck
  java -Xmx1200m -cp "$cp_port" StructureAttachments port port.tsv "$base"/build/mod-corpus/jars/*.jar
  java -Xmx1550m -cp "probe:$cp_game" StructureAttachments vanilla vanilla.tsv "$base"/build/mod-corpus/jars/*.jar
  cmp port.tsv vanilla.tsv
  java -Xmx1360m -cp "$cp_port" StructureBlockNames port blocks.tsv "$base"/build/mod-corpus/jars/*.jar
  java -Xmx1550m -cp "probe:$cp_game" StructureBlockNames vanilla vanilla-blocks.tsv "$base"/build/mod-corpus/jars/*.jar
  cmp blocks.tsv vanilla-blocks.tsv
  java -Xmx1900m -cp "$cp_port" StructureContainers port containers.tsv "$base"/build/mod-corpus/jars/*.jar
  java -Xmx1900m -cp "probe:$cp_game" StructureContainers vanilla vanilla-containers.tsv "$base"/build/mod-corpus/jars/*.jar
  cmp containers.tsv vanilla-containers.tsv
)
```

The modified data fixer twin passed the composition proof and matched the raw reconstruction. The world checks passed 61 cases. The translator, WebGPU, SIMD and site 14 engine pack checks passed. Both Java comparisons still matched 4,426 of 4,427 with the documented Unicode name deviation.

### Current interaction checks

Local-41 reached the snow pack but stopped during an inventory evaluation. The slab use remains unverified. Local-42 received an andesite waystone on the server. The selected slot in the failure screenshot shows a purple block. The player state never reported the expected ID. The new optional registry check compares ordered item, block and entity type IDs in the two runtimes.

Local-43 on site 14 opened the workbench in the nine-mod building pack without the worker reset error. The preview showed three oak paths. The driver read the destination at a fixed 500 ms and reported it empty. The failure screenshot shows three paths in hotbar slot six. The revised driver waits for the exact result in the same slot with an empty cursor, then independently checks the server. It never repeats a click. Neither an early preview nor a late screenshot counts as a pass.

The attachment check uses positions extracted from the original templates, verifies the actual entities both before and after saving, and is separate from the natural generation check. All 82 Node tests passed. See [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md#structures-and-dimensions).

### Numeric registry order and building blocks

Local-44 confirmed a synchronization failure with Waystones and Balm. Both copies of the game had 1,706 items, 1,317 blocks and 161 entity types. The 33 item and 24 block mismatches included item ID 1,661, purpur on the client and andesite on the server. All entity IDs agreed. The registry check now also verifies each block state ID and repeats all four tables at the end of play.

Fabric API normally skips registry synchronization for the single-player owner. The browser worker and client have independent tables and cannot assume the same iteration order. The observed registration path collects the types into sets. Any pack with unordered or side-dependent registration is exposed. Test the existing Fabric synchronization protocol on both sides. A diagnostic read through Java confirmed that writing to the translator's private settings alone had no effect with the production bridge.

On local-45 the building pack completed the first seven survival craft, placement, rendering and removal checks, including the blue concrete bricks. The server also confirmed three oak loft stairs crafted, one placed, two left. The screenshot during removal showed the ray passing between the two treads. This interrupted the run before the ninth recipe. No credit from this failed run. The driver now uses the current selection shape to aim, and still requires the game to confirm the hit.

### Remote chunk placement and the registry handshake

Local-46 moved 768 blocks on each horizontal axis. The observer saw chunk (48, 52) reach ENTITY_TICKING at tick 1,920 with an active player. Client and server both saw deep cold ocean. They recorded the same use on the top face of (776, 219, 843) at ticks 3,007 and 3,028. The server confirmed placement and removal. The observer logged 249 chunk samples including three Terralith biomes. No client observation in a modded biome or structure visit on this run. The [review](../scripts/mod_engine/reviews/terrain-local-46.json) counts all five targets as partial.

Local-47 also found 2,640 of 39,091 block state IDs out of sync. On diagnostic local-48, enabling Fabric's existing registry handshake for the isolated game runtimes made all four numeric tables agree before play and after reopening the save. The player used both andesite waystones, named the destinations, travelled from (34.5, 220, 72.5) to (18.5, 220, 72.5), reopened the world and made the return trip through the menu. Repeat on the release candidate before counting the result.

Local-49 entered the five-mod crafting world. The server counted the stick and the client logged InventoryScreen after a 6.7 second network stall. The browser evaluation timed out before a screenshot. The first inventory waits now use the normal 90 second protocol limit capped by the world timeout, with the action name in the timeout message. No input is retried. No credit on this run.

On diagnostic local-51, the dimension pack repeatedly encountered unresolved dependencies during the first registration pass. The block loader reported at least 256 file exceptions before its retry loop exceeded the time budget after 5,122 back-edges and 42.2 seconds. Investigate resolver ordering, exception costs and repeated pass work. Both client and server failed initialization.

Local-50 on site 18 completed all nine building recipes. Each survival output count matched, placing one consumed one and the server confirmed removal. The stair image shows two treads and the hit landed on the lower one. The final torch rendered with a flame. All 94,579 numeric state IDs matched before and after. Site 18 still had the older Wasm engine from before cb2048d. Its renderer disabled the mesh worker after a failed snapshot. The [review](../scripts/mod_engine/reviews/builders-local-50.json) counts nine partial results. The live check and evidence audit now reject this failure even when the output was logged at INFO level. Both paths still allow a deliberate configuration choice.

On local-52, the cow, two species each from Naturalist and Promenade and their renderers all appeared. The server and client agreed on the names after applying five name tags. All five eggs and tags cost one each in survival. Four natural spawn attempts produced duplicate synced data ID 15 errors. The first pen failed the cow selector after reopening, 28 blocks away from the player. The next run will check the named animal, its UUID and the floor at each pen after its chunk is active, before and after the save.

On [local-53](../scripts/mod_engine/reviews/exploration-local-53.json), the two compass menus reported Orchard at 14,88 and Village Plains at 16,400. The HUD agreed with the new server stack components in both cases. JEI showed three wheat producing bread. Three lapis placed in the backpack returned to the player's inventory after leaving and reopening the world. All 52,252 block state IDs matched. While starting the route check, the harness accepted the leftover nonempty control stack before the replacement arrived. The server and next screenshot showed the requested waystone. Keep all six cases partial until the full pack completes. The shared hand check now requires the selected slot, expected item and server confirmation before use.

### Terrain with class packs on site 24

[Local-54](../scripts/mod_engine/reviews/terrain-local-54.json) completed the interactions. The two data-only packs were active on the server. All required entrypoints ran for the Java archives. A later log review found a serialization warning at 819.7 seconds. Two stacks of two chains failed to load in the crafter at (137, −1, 151). The audit now marks all four feature claims partial pending a clean run. Lithostitched also needs a test of a specific modifier.

* Nature's Compass found Forested Highlands at (24, 19). The stack and HUD agreed. The server independently located that biome at (26, 23), and the client and server both recognized it at a sample. They agreed on Bryce Canyon after a second long trip.
* At (48, 65, 96), the ruin matched all 12 rotated samples of `wild_ruin_12`. The ocean village at (480, 592) had 46 pieces. An escort's 64 samples matched. The forest village at (−1840, −2656) had 124 pieces. The town center matched 13 of 15 samples. Both differences were grass changed to gravel. Its `street_forest` processor preserves underlying gravel and also randomly substitutes gravel for grass at a rate of 20%. The worker confirmed six sampled blocks for each structure.
* Placing the jungle library separately yielded the expected upward-facing frame and compass at (26, 223, 87). The UUID, attachment, orientation and held compass matched after Save and Quit and reopening. This tests a different template from the malformed torch in local-38.
* The previously failing remote site now accepted a mouse placement and break. The worker acknowledged active entities and a loaded player chunk at tick 7,760. The oak planks rendered at (−1078, 220, −1887). The server confirmed placement and removal.

## Translator

The repeat loop watchdog failed twice under concurrent browser load. A heavy callback took 1,010 ms at reduced process priority and 502 ms at normal priority despite its 100 ms repeat budget. The clock started after 1,024 back-edges. The following 4,096-edge rate sample could consume the budget before the next check, and larger adaptive samples could skip the repeat step limit.

Previously over-budget methods now start the clock on entry and check every 64 back-edges or at the remaining limit. Ordinary methods retain the original fast path. This affects any translated method that trips the watchdog. No corpus failure has yet been attributed to this issue. The same repeat test took 103 ms with concurrent browser load. A new regression checks the step cap with a fast loop. The existing time and step thresholds are unchanged.

All 86 translator cases passed, as did patch composition, WebGPU, 13 SIMD kernels and the class-pack runtime suite. Both complete JDK comparisons matched 4,426 of 4,427 with the same documented deviation. The new staged JS and release metadata were verified over loopback. Engine Wasm, table and class pack match the initial engine byte for byte.

The [comparison runner](../scripts/mod_engine/README.md#compare-translator-builds) checks four Java workloads and times installation, execution, planning, decompression and parsing. A control run used the same original minified translator twice in alternating order. All four checksums matched on every call. Both sides processed the same 747 classes and 5,687 methods. Recheck both Java paths and gameplay before accepting gains. The original staged translator was 3,227,554 bytes minified, 854,333 gzip, 833,058 Brotli at quality 4 and 700,261 Zstandard.

After the first round of compatibility changes the site 8 translator measured 4,304,308 bytes of source and 3,230,180 bytes after staging minification. At the same compression settings it measured 855,371 gzip, 834,479 Brotli and 701,175 Zstandard. The minified SHA-256 digest is `ff45821d8d841e42ca554434173c895e45475dde24fc3c84f06ab19c2db9dafd`.

The startup profile of local-21 had 1,614 of 53,175 samples in hash bucket insertion, 1,144 in JVM method compilation and 928 in primitive array allocation. Model loading, Mixin selectors and JSON readers were major callers. The earlier four-workload benchmark covered updates to existing keys. The expanded six-workload version adds insertion, growth, removal, iteration and variable-size arrays. Load the JVM bridge for every comparison. Running only the translator left the bridge-dependent collection layer inactive, which produced a different iteration checksum. Both the working tree and staged bridge runs matched all six JDK 25 checksums.

In a four-round alternating trial with 8,192 elements and 12 repetitions the median CPU time for the insertion workload changed from 565 to 535 ms with smaller segments. Individual times overlapped substantially and the other collection workload slowed down. Keep the existing thresholds. Repeat under steadier load for performance claims.

The post-fix reference translator at 83bf13b has SHA-256 `8d6acd69d2dfd7c74dc83930be40575246beb604e8dd36e6e36a0efadbb5b08e`. The source is 4,305,489 bytes. The staging minifier produced 3,230,581 bytes, or 855,520 with gzip, 834,685 with Brotli quality 4 and 701,276 with Zstandard. The minifier was run separately with the staging arguments because the stage timeout could expire under concurrent game load. A five-round experiment moving up to 20 map entries by hand gave 424 ms median insertion CPU time compared to 415 ms for the reference. Discard that experiment.

### Registry synchronization and startup costs

Site 23 enables Fabric API's existing single-player registry handshake through Java System.setProperty before mod initialization in each engine. Standalone translation keeps its original properties. Tests exercise both JVM bridge configurations and independent client and server state. The setting does not enable CSV output. The engine still reports missing or unremappable entries.

Loading the call table formerly created full parameter arrays for 31,434 distinct method signatures. Calculate only WebAssembly argument kinds on the first walk and parse full signatures on demand. Group access widener rules by owner and recheck previously defined classes once per file. Tests cover repeated files, aliases, overloads and early and late class definitions.

The source SHA-256 is `d9a761df5426316c1d307a1f238671383628282be6944291522b9a00ba520830`. Reproduce with the [comparison runner](../scripts/mod_engine/README.md#compare-translator-builds), the same unminified bridge and site 8 engine table and class pack for both sides. Use `--rounds 6 --count 8192 --repeats 24 --slugs jei,biomes-o-plenty,geckolib,architectury-api,farmers-delight-refabricated` against the 83bf13b reference. All six JDK workloads and final access flags agreed. The archives contain 5,461 primary classes, 39,285 methods, 350 access rules and 186 referenced game classes. They changed 299 flags.

| Median per fresh Node process | Reference | Site 23 source |
| --- | ---: | ---: |
| Retained startup heap, bytes | 46,160,644 | 36,175,396 |
| Runtime installation CPU, ms | 578.5 | 381.1 |
| First six workload calls CPU, ms | 145.4 | 179.3 |
| Load and apply access rules CPU, ms | 381.5 | 88.4 |

These timings overlap real browser runs. The heap reduction was consistent across all six pairs. CPU times varied substantially, including the slower first calls. Repeat on a quieter system before making broader performance claims. No frame rate inference.

Site 23 uses the new Wasm build with SHA-256 `610d57022ccf3cc40483fe7a4b2ec231b9fdfa19eba0e832265cb22e2a798f12`. The independent call table check passed for all 148,075 methods, 56,036 fields and 3,018 exports. All 96 Node tests, patch composition, translator, WebGPU, SIMD, class pack, root file and world storage checks passed. Direct and fiber JDK 25 comparisons each matched 4,426 of 4,427 with the documented Unicode name difference.

### Class pack size and memory

Staging now shares repeated class file UTF-8 constants without decoding them. A WCP1 directory points to literal runs, references and the unchanged rest of each file. The translator reconstructs a requested class on demand. Class existence checks use the directory. Original engine inputs, user jars and the ZIP loader remain usable. The new [round trip check](../scripts/mod_engine/README.md) compares every path and byte, including Mixin's separate lazy reader.

| Gzipped download in bytes | Site 23 ZIP | Site 24 WCP1 |
| --- | ---: | ---: |
| Game and libraries, 36,149 entries | 26,137,695 | 19,489,394 |
| Mixin, 4,637 entries | 3,454,487 | 1,813,789 |
| Total | 29,592,182 | 21,303,183 |

The downloads shrank 28.0%. After decompression the two buffers occupy 72,373,207 bytes, down from 118,134,448. The constant indexes add 1,371,392 bytes. These figures exclude JS objects, temporary buffers and classes loaded during gameplay. Site 24's runtime checks passed on both representations, including services, nested jars, lazy Mixin reads and class path resources. All 99 Node cases, patch composition, engine table, translator, WebGPU, SIMD, world storage and file persistence checks passed.

Direct and fiber comparisons on the WCP1 translator both matched 4,426 of 4,427 JDK checks, with the same Unicode name deviation. A separate join profile can now measure recipe registration between world creation and entering play.

### Larger packs and structure samples

The diagnostic wildlife run local-55 confirmed each of five tagged animals by name and UUID on the server before and after saving. The cow, both capybaras, the deer and the duck had the original Java renderers on rejoin. A teleport to each pen and an ENTITY_TICKING check avoided inspecting unloaded pens. The run failed on natural spawns with duplicate synchronized data IDs. No verification credit.

Local-56 entered the 14-target building world on site 24. All 197,224 block state IDs matched. Both compositor streams and the fallback screenshot timed out at the first world view. No recipe was tested in this run.

An independent template extraction across nine more locked archives found two assumptions in the test tools. A 9.3 MB uncompressed cave template exceeded 64 MiB of NBT accounting. Nineteen samples used an unqualified block name. The standalone reader now permits up to 128 MiB per decoded template and resolves palette names once with Minecraft's identifier parser. The browser runtime limits are unchanged. All 62,218 samples from 1,658 templates and 6,215,937 source blocks passed archive and schema validation. They are references for later natural generation checks.

A negative locate response now records the missing destination and continues the remaining visits. The run still fails. Malformed responses and errors during movement stop the group. All 15 structure and travel tests passed.

Local-59 retested the nine construction targets from local-50 on site 24. The survival crafting table returned the expected outputs for all nine recipes. The server validated the exact increase in inventory, a one-item decrease on placement and removal of each placed block. The red text for a failed inventory query in two placement screenshots records the expected zero count after using the only stool or torch. Visual review confirmed the path boards, stepped roof, bridge deck and rails, horse fence post, striped candy block, concrete brickwork, stool legs, separate loft treads and torch flame. Client and server registry hashes matched before and after. No mesh failure recurred.

The site fingerprint also matches local-54. The revised audit gives nine verified targets on this distribution. The older nine partial reviews remain attached to their original site.

Local-60 entered the second building world. The first grid returned four calcite bricks. The same archive declares both bricks and polished calcite for that exact pattern. A new fixture check rejects competing literal outputs across the selected archives, including horizontal mirrors, offsets and shapeless matches. The original nine inputs regenerated identically. The replacement uses six stone for a wall. The game recipes are unchanged.

In that run the apple crate was crafted, placed and removed. The trapdoor also opened and closed. The stable door opened but the next use produced the height-limit message at Y 220. Its selection shape stays put while the visible model rotates. The driver sent a second identical teleport and accepted the old crosshair hit immediately. The 26.3 server rejects uses while awaiting acknowledgement of a position change and sends that same limit message. The driver now skips redundant teleports and checks the client view, server position and actual hit for new angles. A fresh run is required. No targets credited from local-60.

### Library evidence

A dependency review can now name translated methods observed during entry into a world. Record `methods` as a list of the exact Java names from the adjacent `-join-methods.json`. Include hashes of the name map and `-join.cpuprofile` in the review file manifest. The audit walks actual V8 samples through the calling frames, checks the reported sample and method counts and requires all named methods to be on sampled stacks. Sampling may miss short calls. An unobserved method cannot support a claim.

Use `modules` for a classless archive that delegates its implementation to nested modules. Supply a list of distinct direct child IDs. Each must have classes defined from its own archive and complete all expected entrypoints on both sides. Any loading gap among the direct children invalidates the claim. Both forms require locked archive digests. Each review must still identify a real gameplay effect.

All seven evidence, profile, compatibility and campaign tests passed. The fixtures reject a missing server module, a name that appears only in the translation map and a changed sample count.

### Additional inventory and structure checks

In local-58 the Nature's Compass reported an orchard at (16, 87). The client and server agreed on the biome and on generated clover and sprouts. Explorer’s Compass pointed to (16, 400), 313 blocks away. The integrated server recorded a 152-piece plains village there. The aerial image shows roofs, farms, paths and lit lamps. The render check failed at Y 100, the top of the bounding box. The sampled surface was a grass block at Y 69. The run gets no verification credit.

The driver now checks the section of the actual sampled block or a matched piece. A separate reference option accepts an archive that supplies vanilla template samples without installing it as a mod. The local 26.3 index contains 1,511 structures. New storage checks exercise front-face item transfers and networked terminals. All 29 storage, screen, template and travel tests passed. The [gameplay instructions](../scripts/mod_engine/GAMEPLAY.md) include the inputs and required observations.

### Homestead on the updated translator

Local-61 passed with all seven targets installed on site 28. Client and server registry hashes matched on entry and after rejoining. The cabinet rendered at (784, 220, 847) and opened in survival. One scroll moved one lapis out of three into the cabinet and an opposite scroll after reopening moved it back. Both server queries agreed. A full deposit survived saving and rejoining. The player recovered all three, kept a control amethyst and broke the cabinet.

The player unpacked nine cabbages and crafted a hamburger from bread and a beef patty. The tooltip showed four food icons and six full and one partial saturation outlines. Eating changed hunger from 13 to 20 and saturation from zero to 12.8. The log contains the corresponding AppleSkin updates. Four targets earned audited functional reviews. The coffee table was crafted but still needs a rendering check. The six particle warnings are for the same storage models missing particle slots in the locked inputs on local-13.

On the same site local-62 crafted, placed and removed an acacia coffee table. The screenshot shows the tabletop, rim and supporting leg. The player then placed an oak drawer on the same platform. A right click transferred three emeralds. The emerald icon on the front and a count of three in the block entity survived rejoining. Three left clicks moved them back one at a time. The server reported 2, 1 and empty and the icon disappeared. The two reviewed targets bring this Homestead group to six on one site.

### Slow searches and server acknowledgements

Local-64 measured a 201.6 second search in Explorer’s Compass during generation. The driver abandoned its pending component check after 60 seconds and continued. That response appeared in a later backpack count. It invalidates the run even though the game eventually reported a successful search. The Bread recipe shortcut also timed out waiting for the server to change slots.

Component polls now share a single world deadline. Losing the reply to any server assertion stops the sequence. Sixteen menu, storage, log and feature tests passed, including the case of a late command spilling into the next menu. The change affects the live harness. Runtime limits are unchanged.

Local-63 reached the network terminal and picked up seven amethyst shards. It could not deposit them. The crosshair hit the top of the floor and placed the terminal flat. Its backing neighbor was stone. The driver now holds Shift, checks the side of the connector under the crosshair and right-clicks it. An unexpected face fails before placement.

Local-64 also reached the village. The start, one of 25 nearby terrain samples and six path blocks were confirmed. All 25 samples of the meeting point were still in an unavailable client chunk when the driver moved on. The template reader now checks pending pieces together under a single deadline. It still requires three distinct positions, two block types and independent server confirmations. All 27 focused tests passed. Neither run earns credit.

### Initialization across the JavaScript and Wasm boundary

The local-55 registration trace showed a translated subclass allocating synchronized fields before its compiled parents had run. Site 26 exposes the compiler's one-time Class initializer through a generated `x_initializeClass` export. The translator initializes compiled ancestors before running a translated child, including parents with no static field to read. It traverses default-bearing superinterfaces in declaration order, keeps passive class lookup passive and remembers failed initialization. Older Wasm builds still use an active field read when available.

Six initialization tests cover parent order, shared interface ancestors, a parent with no fields, failure propagation and the older engine path. The bytecode check and the export inspection passed. Wasm SHA-256 is `5aeca204bf0598a0f2fcbb7109341aebd40fc212ae19f876a9c0f4b306e13433`. All 131 Node tests and the full validation set passed on this staged combination. With the legacy class pack, direct and fiber JDK comparisons still had the single character name deviation.

In local-57 the worker finished installing 43 modules in 143.2 seconds after starting the mod loader. It was still registering content when the page stopped it 180 seconds after worker creation. Four browser profiles and local validation shared four CPU cores. No entity result can be inferred from this run. The next test will run with less contention.

### Translator measurements on sites 26 and 28

The translator is byte-identical on these sites. Site 28 uses an earlier Wasm link. The release minifier reduced the translator from 3,230,787 to 3,195,788 bytes against the site 23 source. Gzip fell from 855,630 to 853,018 bytes, Brotli quality 4 from 834,510 to 832,628 and Zstandard from 701,333 to 700,573. The new minified SHA-256 is `0b0cce30a7304c7b70b0e29409f11b810a68feffceefa60ba7a6f61a289a9d36`. Both builds used the same staging options. The comparison covers 405 exception definitions, 339 Unicode block fields, 782 names and aliases and all 1,114,112 code points.

The WCP download path uses the expanded sizes in the site manifest. It streams the response into a single buffer, detects host decompression and rejects incomplete or oversized results. Four paired Chromium 156 runs of the isolated class download returned identical digests. Median sampled backing storage growth fell from 153.8 MB to 107.3 MB. Elapsed time fell from 2,312 to 783 ms. Keep `parts.sizes` when forwarding entries to the worker. The older buffered route remains available to pages without size metadata.

The parser reuses short ASCII constants in a bounded table after checking their bytes. Field operations now skip redundant name conversion for internal JVM names. The shared change to `minecraft-web-auth-vault.js` only skips splitting strings without dots. Receiver, parent and member checks still run on each read and write, including the two halves of an atomic update.

Six alternating pairs used Node 24.22.3, JDK 25, both host scripts, the same engine table and pack, and the [comparison runner](../scripts/mod_engine/README.md#compare-translator-builds) with 4,096 inputs and 12 repeats. JEI, Biomes O’ Plenty, GeckoLib, Architectury API and Farmer’s Delight Refabricated provided 5,461 classes and 39,285 methods.

| Median | Site 24 | Site 28 |
| --- | ---: | ---: |
| Parse CPU, ms | 1,747 | 1,048 |
| Retained heap after parsing, MB | 146.5 | 104.0 |
| Atomic field workload CPU, ms | 803 | 225 |
| Access rule workload CPU, ms | 217 | 89 |
| Map insertion CPU, ms | 860 | 963 |
| Bridge installation CPU, ms | 84 | 169 |

The unrelated timings were variable with browsers and compilation running. In the two profiled Exploration runs (local-58 and local-64), JEI startup went from 4.522 to 2.275 minutes. Recipe registration went from 3.458 to 1.479 minutes. Of the sampled stacks inside JEI, 23,042 of 39,127 included the member hierarchy check before the change and 5,876 of 19,262 after it. These measurements do not establish frame rate or a whole-game speedup.

### Finishing blocks and network storage on site 28

[Local-65](../scripts/mod_engine/reviews/finishers-local-65.json) matched all 138,368 block states, 3,195 items, 2,792 blocks and 161 entity types before and after play. The survival crafting table returned six stone walls, one apple crate, two ranch trapdoors, three stable doors and four oak windows. Each placement cost one item. The screenshots show a stone post, red apples in a wooden crate, crossed oak slats, a barred stable door and a transparent framed window. The door and trapdoor both opened and closed with matching server properties. Creative removal returned each position to air.

Two unrelated warnings came from the locked Windows archive. The item model for `window_bar` refers to a texture absent from the archive. Its gothic iron bar model defines a numbered texture and no particle slot. No mismatch, dropped injection or unresolved Mixin was reported.

[Local-71](../scripts/mod_engine/reviews/homestead-local-71.json) fixed the mounting error from local-63. The terminal faced the player, backed by the connector. Only the connector touched the chest. In survival the player put seven amethyst shards into the terminal. The server counted all seven in the chest and none in the player inventory before and after rejoining. The first cell showed seven shards. Moving them to the player left the chest empty. All 49,624 block state IDs agreed. The six particle warnings match the locked inputs from local-61.

These three Homestead runs and the finishing blocks give site 28 twelve reviewed targets. Site 24 has thirteen. Keep the two totals separate.

### Full JDK comparisons on site 29

The strict comparisons with the staged translator and class pack matched **4,427 of 4,427** JDK 25 checks in both direct and fiber execution. There were no deviations. The linker inputs match site 26. All 131 Node tests and the patch, translator, WebGPU, SIMD, world storage, call table, class pack and runtime checks passed. Reproduce with the [JDK probe commands](../scripts/mod_engine/README.md#build-a-matching-set-of-files).

The new class pack contains a front-coded table of 40,077 explicit character names generated by the target JDK. One page of 128 code points is decoded at a time. A full-range digest, all 294,579 reverse lookups, rejected inputs and a regular expression with a named escape passed on both ZIP and WCP. All 36,149 earlier entries were unchanged. The table added 128,752 compressed bytes to the game classes.

The Mixin archive now includes the 73 reachable compiler API class files from the local JDK. This removes the missing `Messager` and `Diagnostic.Kind` warnings at startup. The Java probe exercised default diagnostics methods, enumeration values, ordinals, names and module identity on both pack formats. All 4,637 earlier entries were unchanged. The increase was 22,791 compressed bytes. These additions leave the plain game download unchanged.

Hash collections now shift entries and hashes together and release the obsolete flat array on transition to segmented storage. Forty-one JDK comparisons passed, including null keys, growth, removal, collisions and iteration order. Two cycles on maps and sets confirmed release. In the 1,300-value test with 32 KiB per value, removing 1,250 entries left 35,225,600 bytes retained in HashMap and 42,598,400 in LinkedHashMap on site 28. Both retained 1,638,400 on the new path, exactly the remaining 50 values.

Six alternating pairs of 4,096 inputs and 24 repeats used the same host, call table and bridge. Insertion, removal and iteration together fell from 2,088 to 526 ms median CPU time. The smaller collection workload fell from 123 to 69 ms. Dispatch rose from 18 to 24 ms and installation from 129 to 151 ms under concurrent load. These results apply to the synthetic workloads.

### Farming and animal checks

Local-72 named the control cow and confirmed its inventory costs. A 30-second browser evaluation expired during chunk generation at the second pen. The server had already acknowledged the floor at (16, 219, 73). The test stopped before using the snake egg. No credit.

The pens now expand outwards from the player's position. The first four player positions stay in the original chunk. The client must see each server-confirmed floor within the same limit used for loading a new platform. Fifteen animal, aiming and farming checks passed. Three more tests cover an optional Superflat setting for checks independent of terrain generation. It requires both the visible preset and three server terrain samples.

The new farming driver disables random ticks in a disposable world. It checks planting, fertilizer costs, crop age on both sides, empty-hand harvesting, replanting and item gain. Local-73 failed during registry negotiation before the first crop. The server could not call ChannelHandlerContext.attr and the handler received null when setting an attribute. This pack has no gameplay result yet.

### Exploration on site 29

Local-68 loaded all twelve targets and logged no unresolved Mixins, entity failures or worker crashes. The player's three lapis stayed in the backpack after rejoining. Withdrawing restored all three and left a separate amethyst in place. The player travelled from Birch to Alder, saved and rejoined, and travelled back. Both arrivals passed server position checks.

Nature's Compass reported the orchard at (24, 83). The server confirmed a sprout at (24, 64, 72). Explorer's Compass returned (16, 400) after 134 seconds. The visible display agreed with the data on the server. The generated village had 152 pieces. The client matched 24 of 25 meeting point samples and six server block tests passed. The image shows a well, villagers, a golem and a farm. Surrounding chunks were still missing.

The run failed when the result screenshot timed out, even though the next failure capture showed the correct result. The inventory for the JEI test appeared after its 15-second deadline. No credit. The driver now records screenshot timeouts and, after two animation frames, tries one new compositor stream. Images still require separate frame timestamps. A menu shortcut now uses the same inventory deadline as the first inventory check. Surface structure views wait for the four nearest chunk sections. The new animal checks require a visible pen section and can measure displacement and walking separately from ticking.

### Animal rejoin and equipment coverage

Local-74 on site 29 put a cow, snake, hedgehog, two distinct capybaras, deer and duck in seven small pens near spawn. All seven eggs and name tags cost one each. All seven animals were alive on the server with their original UUIDs just before saving. In particular the snake no longer failed during synchronized attribute setup. The first six retained their UUID and name across rejoin. The Promenade capybara moved to (19.51, 220, 77.23), over three blocks from the original aim position. The player could not target it and the run ended before checking the duck. No credit. The snake screenshot also missed the animal despite a positive client hit.

The test now places the player two blocks from the current animal, waits for a matching camera angle and checks the crosshair after two more animation frames. Tests include the original miss and both signs of world coordinates. The new [armor test](../scripts/mod_engine/GAMEPLAY.md#survival-armor) checks clicked equipment transfers, the exact source of crafted items, changes to the armor attribute on both sides and persistence. Its first live run is pending.

### Building pack on site 29

[Local-69](../scripts/mod_engine/reviews/builders-local-69.json) selected Superflat using the World tab. The server reported plains and grass at −61 in chunks (0, 0), (0, −1) and (−1, −1). The driver waited 42 seconds for the first inventory to appear. All nine survival recipes yielded the expected stacks. Placement cost one of each. Screenshots show the paths, roof, bridge rails, fence post, striped cube, blue bricks, stool, two separated loft treads and torch. A hit on each actual selection shape removed the block in creative.

The client and server matched all 4,624 items, 4,246 blocks, 163 entity types and 94,579 block states both before and after play. No dropped, unresolved or unverified injections. This gives site 29 nine reviewed targets, all already exercised on site 24.

### Worker startup on site 30

On local-51 and local-57 the server lost the initial three-minute race while loading mod packs. The [startup check](../scripts/mod_engine/README.md#check-mod-worker-startup) now covers two ordered milestones. A successful mod worker reports completion of the engine downloads and then the return from mod loading. Neither message carries game traffic or opens a connection. The client checks the elapsed time again on timeout. A stalled phase still expires after 180 seconds. Receivers ignore repeats, late messages and out-of-order progress. Failed and ordinary unmodded starts still have a fixed bound. The total can never earn more than two additional intervals.

During local-76 the client began waiting at 134.0 seconds. The worker reported the parts at 158.1 and startup of 58 modules at 259.3. Its realm was ready at 307.8 and the client processed READY at 317.6, 183.6 seconds after it began waiting. This demonstrates handoff in a real browser under load. Gameplay checks continue independently.

Site 30 has a new Wasm module with SHA-256 `e2af43e7987935b4ff6b5a5427a56ec4e4dbca294f04e1e6b3f5d182f5f50051`. The table, engine archive, Mixin archive and Fabric API match site 29 byte for byte. Direct and fiber strict JDK 25 comparisons each matched all 4,427 cases with the staged files. The controller clock tests, 156 Node tests, composition, WebGPU, SIMD, world, class pack, table and runtime checks passed. Three attempts at the translator self-check exceeded the 15-second Node deadline during concurrent compilation and gameplay. It passed with the same deadline after one browser exited.

### Exploration and other packs on site 30

[Local-76](../scripts/mod_engine/reviews/exploration-local-76.json) exercised twelve targets. Both registries agreed on all 52,252 block states, 1,869 blocks, 2,287 items and 190 entity types at join. JEI showed a wheat row yielding bread. The survival player named two waystones 16 blocks apart, travelled to the first, saved and rejoined, then travelled back.

Nature’s Compass reported Orchard at (15, 83). Generation in chunk (0, 5) and the visit after reopening agreed. Flowering trees were visible. Explorer’s Compass found a plains village at (16, 400) on the server. The earlier HUD image still read Searching. The locate command agreed and 24 of 25 meeting point samples matched. Six server tests passed. Villagers and a farm were visible, with gaps farther away.

The backpack appeared after the menu check expired. The hotbar still held all three lapis and the control shard. No transfer evidence and no final registry comparison, so all twelve reviews are partial. There were no runtime errors or dropped or unresolved injections. The driver now waits for the selected item’s components to synchronize and uses the same bounded screen wait as the other custom inventories.

Local-75 stopped after the player moved 0.63 blocks towards the next animal and remained out of reach. The driver now keeps walking until the animal moves and its walk cycle advances. In local-77 a block definition loader exceeded the existing execution limit during registry initialization in both realms. The watchdog is still in place. In local-79 a restored pause menu body called a method on ReportingContext missing from the engine table. The Save and Quit action failed. None of these runs count towards verification.

### Channel attributes and translator measurements

At 362.9 seconds in local-73 the server tried to attach state to a registry reply. The context lacked the attribute accessor and the channel disconnected on a null write. Contexts now share their channel’s attribute map. A key has one atomic slot per channel. Removing an old handle cannot remove a later replacement. Class member scans found attribute references in five primary archives and six dependency closures. This is an estimate of potential exposure. The [same Java probe](../scripts/mod_engine/README.md#compare-netty-channel-attributes) ran 30 checks against the 26.3 Netty libraries and the browser port classes on JDK 25. Browser negotiation and farming still need a live comparison.

WCP2 keeps the class archive lazy and shares path and constant prefixes. It separates tags from operands and uses relative pool indices. A comparison using site 30 inputs checked every name and byte in all 36,150 engine entries and 4,710 Mixin entries. The new loader also read the unchanged WCP1 downloads. Six measured rounds per variant on Node 24 after warmup gave these medians for decompression, indexing and extracting every file. Times are CPU milliseconds. This measures file handling only.

| Pack | Download before | Download after | Expanded before | Expanded after | CPU before | CPU after |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Engine | 19,618,146 | 17,775,706 | 67,536,405 | 56,062,613 | 846.5 | 706 |
| Mixins | 1,836,580 | 1,781,415 | 5,304,238 | 4,486,624 | 46.5 | 48.5 |

In the local-76 join profile, 315 of 11,690 translator samples were in field slot resolution. The cache now looks up owner and field directly, with separate keys for descriptor and receiver. It keeps the 16,384 entry limit and invalidation on field layout changes. The translated Java probe hides an inherited field in eight classes. With 4,096 inputs and 12 passes the median of four paired CPU measurements fell from 6.321 to 4.375 ms. The JDK and both sites returned −302761009. This change alone added 374 bytes to the gzipped translator. The timings do not predict a frame rate.

### Site 31 and workstation diagnosis

Site 31’s Wasm SHA-256 is `e930beb45a5eea59c3fdbfa03b4714719bdeede49fc0d69ec0220bd0f7ccb109`. The new engine archive adds DefaultAttributeMap. All 36,150 previous entries and all 4,710 Mixin entries are unchanged. The staged engine and Mixin packs are 17,777,899 and 1,781,415 bytes. Their decoded files all matched. Direct and fiber comparisons using the staged translator and WCP2 engine pack each matched 4,427 of 4,427 JDK 25 cases with strict checking. The fiber run took 8,749 steps. The composition, translator, WebGPU, SIMD, 61 world checks, 167 Node tests, table, runtime, collection, compiler API and character name checks passed.

In local-78 the integrated server accepted the registry data map reply at 499.9 seconds and progressed to play. Local-73 disconnected there. Three recipes succeeded and the player planted Nether wart on soul sand. Both sides saw the bone meal click at 871.7–871.8 seconds. The server still counted all 16 bone meal. No farming credit.

The survival crafting table in local-80 on site 30 returned the expected preview of four oak planks for an oak log. After closing the screen the server said the block was missing a block entity. In local-85 both VMs agreed on the ordered IDs of all 1,293 blocks. All three replacement blocks were present on both sides. The new [binding check](../scripts/mod_engine/GAMEPLAY.md#workstation-persistence) found three different item mappings. The client pointed the crafting table, anvil and enchanting table at the modded variants. The worker used the original blocks. The Nether Chest agreed. No credit. On the JDK and in the JS runtime, Mixin transformation of the same resource reload method emitted the context assignment before the tag notification and removal afterwards. Execution still needs tracing.

On site 30 the seven animals in local-81 were named and alive when the player saved. Both capybaras moved with a measured walk cycle. On rejoin the cow, snake and hedgehog passed the name and UUID checks. The screenshot stream stalled at the hedgehog and the browser stopped responding to the repaint check. The other four rejoin checks are outstanding. No credit.

The 1.6 world observer records Fabric tag and server startup callbacks. The optional server join profile uses the integrated server worker's compiled method labels, independently of the client profile. Fourteen focused tests passed, including rejection of a client-only sample as proof of a server call.

### Structure upgrades and pause menu callbacks

Local-66 logged ten errors about grass_path while exploring older structures. The port's structure fixer updated the names of the fields but left obsolete block IDs inside them. DataFixers now upgrades grass_path at data version 2680, grass at 3692 and chain at 4541. It checks each palette, alternative palette and jigsaw final state, leaving other namespaces and state suffixes intact. It only changes the field format when crossing 5006.

The block comparison above scanned 16,432 templates in the 517 locked archives. Both class paths passed 977 focused cases. For the three names the JDK 25 game and the port produced identical reports for 1,668 records, SHA-256 `d0142b8fa67e7eb879c83dcf7fdbb2319e15ecf8ba247acbeaee2275870b679f`. They changed 1,664 records across 1,405 templates in 31 archives. The 863 attachment records still matched. These comparisons do not verify natural placement or other data fixer rules.

In local-79 the survival armor value rose from zero to 21. The modded pause menu then called the original exit handler and stopped at the missing reporting callback. The static scan found PauseScreen Mixins referencing createPauseMenu in 12 primary archives and 21 dependency sets. The engine table now permits only the browser's existing draft query and callback. The [callback check](../scripts/mod_engine/README.md#check-pause-menu-callbacks) failed on the old table and passed with the new one. The excluded reporting class, constructors, services and fields remain unavailable. This does not address the button's three profile fetch errors.

### Exploration and farming on site 31

The [exploration review](../scripts/mod_engine/reviews/exploration-local-82.json) covers 12 targets. In local-82 the Recipes screen showed bread made from three wheat. The two compass HUDs, server stacks and client components agreed on Orchard at (20, 87) and Village Plains at (16, 400). The backpack kept three lapis through a save and reload and returned them on withdrawal. A separate shard remained in inventory. Both ends confirmed the trip from birch to alder and the return after another save and reload.

The player then visited Orchard, including clover at (56, 65, 72), and the village. At the meeting point 24 of 25 block samples matched, including six server checks. The overview still had loading gaps at the edges. All 52,252 block states matched on join and at the end. The original biome source retry completed in both VMs with no unresolved Mixins. All three entries logged a timeout waiting for the client to load chunks. The run took 2,483 seconds under SwiftShader. Recipe viewer startup accounted for 15,854 inclusive samples in the join profile.

The [farm review](../scripts/mod_engine/reviews/farm-local-88.json) adds four targets on the identical site. Each recipe showed the correct texture, tooltip and preview count. The server confirmed nine cabbages, a cooked rice half leaf feast and eight ube cookies. With random ticks off, planting and two bone meal produced flowering garlic. It was still age seven after saving and rejoining. Right clicking with an empty hand reset the age to zero and the player picked up two garlic. JamLib handled connection events and the server capabilities packet. This run used only the garlic plot. Nether wart in local-78 still needs a fix and a separate test.

For local-88 Chromium used ANGLE with software Mesa llvmpipe in an isolated Xvfb display. Use WebGL with `LIBGL_ALWAYS_SOFTWARE=1`, `GALLIUM_DRIVER=llvmpipe`, `LP_NUM_THREADS=2` and `CHROME_FLAGS="--use-gl=angle --use-angle=gl --enable-gpu --enable-webgl --ignore-gpu-blocklist --disable-dev-shm-usage"` under `xvfb-run --auto-servernum --server-args="-screen 0 1024x900x24 -nolisten tcp"`. Chromium sandboxing stays enabled. These are gameplay checks under shared CPU load. Keep timing comparisons on the same backend.

The [wildlife test](../scripts/mod_engine/reviews/wildlife-local-89.json) on site 31 finished under Mesa. All seven survival spawn eggs and name tags worked. Before and after saving, the server found each named animal by UUID and confirmed that its pen was ticking. The client targeted all seven again. The snake, hedgehog, deer, duck, cow and two distinct capybaras were visible. For the two capybaras the server confirmed movement and the client walk positions advanced from 0 to 1.418 and 9.495 to 11.553. The movement shots point at the pen wall. The restored shots show the capybaras themselves.

### Startup callbacks in the integrated server

In local-90 the tag event fired with a registry in both VMs. The [listener snapshots](../scripts/mod_engine/GAMEPLAY.md) showed that the server had no Puzzles Lib handlers for tag loading, server startup or block use. The client had all three. Registration waits for a load-complete event normally dispatched at a constructor call in the dedicated launcher's main method. Our browser worker enters through WebServerMain instead. Of 500 locked targets, 13 primary archives and 406 dependency sets reference this launcher in a Mixin. That includes Fabric API. Only 26 dependency sets contain the load-complete callback class. These are possible impacts, without an assumption that every injection runs on this path.

The translator now runs the actual inserted handlers at the server bootstrap boundary. It uses Mixin's instruction edits to retain supported static callbacks and cancellation checks between bootstrap and settings construction. Original launcher instructions, including file and service setup, stay out of the worker. Unsupported edits appear in the unresolved list. The registry freeze uses the installed Mixin in place of a hardcoded sequence. Six tests exercise execution order, argument reuse, cancellation, exceptions, invalid edits and unsupported locals. A separate transformation with the real registry, data generation and load-complete Mixins located all three handlers in two inserted regions.

Site 33 was an isolated translator trial using site 31's Wasm while site 32 was linking. In [local-91](../scripts/mod_engine/reviews/stations-local-91.json) the server had all three handlers. Both profiles sampled the tag callbacks and item rebinding. The client and server agreed that the original table item placed a Visual Workbench table. Closing the screen left an oak log visible on top and in the block data. After reopening the world the player crafted four planks. The server confirmed four planks in inventory and empty inputs and output in the block. All 35,725 block state IDs matched on both checks. The four credits for site 33 are separate from site 31.

Site 32 adds the structure upgrades and pause screen changes above. Its Wasm SHA-256 is `b3392030ff967720eb5d8e30e6fddb4efe06f47877f6796c7c5e796accd1d30b`. The pause callback check rejected the prior table and passed with the new table and ZIP. All 176 Node tests, patch composition, translator, world mod, WebGPU and SIMD checks passed. The registry probe now also checks that the item, block and entity type registries are frozen after joining on both sides.

Both site 32 engine class packs passed 41 collection checks and diagnostics for 73 packaged classes. The character name checks covered 1,114,112 code points and 294,579 reverse lookups. Direct and fiber comparisons using the staged WCP2 pack both matched all 4,427 JDK 25 results.

The [local-93 farm](../scripts/mod_engine/reviews/farm-local-93.json) on site 33 adds five verified targets. The player crafted three recipes, grew Nether wart with five bone meal and garlic with three, and harvested each with an empty hand. The server confirmed both inventory changes and age resets. The garlic survived rejoin at age seven. The connection profile and two-sided configuration update also exercised JamLib. This brings site 33 to nine targets.

### Detecting lost data during gameplay

The server can continue running after a codec drops saved state. The live check and evidence audit now reject serialization warnings and field decode failures, including those in full logs from earlier runs. This caught the two missing chain stacks on site 24 and older pottery decorations on sites with newer engines. The original logs and report hashes stay unchanged.

Local-84 captured ten native canvas frames, including the first equipped piece. The next piece remained in the hotbar. Equipment tests now wait for the expected item on the cursor and check the source and destination separately. The client also logged blocked external profile requests. Keep those failures visible and preserve the browser's access restrictions.

### Old structure inventories and decorations

The data fixer now handles the change from a list of pottery items to named faces for decorated pots, including the component in a stack. The item component changed at 4996 and the block entity at 4996.1. The transfer preserves the order back, left, right, front and fills absent faces with brick. It retains unrelated fields and namespaces. Container item renames are limited to the relevant vanilla block entity schemas and version ranges.

The [probe](../scripts/mod_engine/probe/StructureContainers.java) matched the original game on 59 checks and all 3,056 sampled fields from locked structure templates. The two TSV files had SHA-256 `9d001a4e558e0c489d1f34a6b8d56c6994861eb0b07a11cf91a182e73fb9e75d`. Across 16 archives, 2,907 decorations changed. Seven chest stacks in ATI Structures needed short grass and two crafter stacks in Dungeons and Taverns needed iron chain. The vanilla probe logs a schema warning for its deliberately unknown `pack:crafter` control. A clean live retest is still required.

### Nine structure packs in one world

In [local-83](../scripts/mod_engine/reviews/overworld-local-83.json) on site 32, all nine visits had a real structure start, a client render section and six independent server block confirmations. Five pieces matched every sampled block. Two large pieces still had unloaded positions. The outpost and witch village also had differences in marker materials. The original harness returned success, but the full log has 29 decorated pot decode errors. All nine remain partial pending a clean retest.

The two Structory archives had empty entrypoint objects and Mixin arrays. The old check missed both. New runs also accept empty declarations when there is a real data file, no Java class, nested JAR, access widener or initialization code and the server loaded the data pack. This only affects evidence about applicable stages. It gives no gameplay credit.

### Equipment and snow on site 32

[Local-94](../scripts/mod_engine/reviews/snow-local-94.json) consumed an oak slab and a snow layer in survival. The server confirmed the resulting block at (1, 220, −1) and the snow rendered above the wood on both visits. The Kiwi library sent and received cosmetic packets during both joins. Both remote sources for its contributor list were unreachable under the browser restrictions. Retain partial credit for Kiwi.

[Local-96](../scripts/mod_engine/reviews/armor-local-96.json) verified equipment with three content mods plus Cloth Config and Fabric API. Moving the crafted bone helmet, Netherite-Diamond Chestplate, Dragon Scale Leggings and iron boots through the inventory raised the armor score from zero to 1, 10, 19 and 21. The server reconfirmed all four slots after rejoining, both sides measured 21, and the preview showed all four pieces. The run does not cover the separate HUD and online profile mods in local-84.

### Passing time values between JavaScript and the engine

Opening an anvil in local-92 disconnected the player. An isolated run on the site 32 Wasm with diagnostic logging in local-95 showed the game receiving `PT-0.001S` before the exception. This is Java's valid representation of minus one millisecond. The translator and `ValueExports.java` now pass the signed seconds and normalized nanoseconds directly in both directions for Duration and Instant. Rebuild and stage the matching pair together.

The standalone runtime also used a second, millisecond-only implementation of Duration. Both paths now share the nanosecond implementation. The [engine conversion tests](../scripts/mod_engine/engine_time.test.mjs) cover identity, negative fractions and the largest supported values. Five more JDK comparisons test formatting, ordering, normalization and elapsed time. Among primary archives, 50 reference both Minecraft and Duration from one class, and 36 reference Minecraft and Instant. Counting dependencies raises these to 88 and 414. References indicate potential exposure only.

Before linking the new exports, the working translator matched all 4,432 JDK 25 checks in both direct and fiber modes with the site 32 WCP2 pack. Repeat with the new engine before accepting a gameplay fix.

### Formatting and descriptor caches

The translator now reads simple string signatures without a regex pass and validates conversion names before invoking Java code. Java objects can update later arguments in the same array. Class name and descriptor caches now survive unrelated member invalidations, both bounded at 32,768 entries. Registering a class alias invalidates them immediately, including between records in the same Tiny batch.

Six alternating pairs against 63e39c4 used Node 24, JDK 25, CPU 3, count 4,096 and 16 repeats. Both variants used the same site 32 bridge, engine table and ZIP, with puzzles-lib, visual-workbench, biomes-o-plenty, waystones, jei and ubes-delight. The new workload checked all 148,106 method descriptors and 31,812 distinct signatures. Median process CPU time in milliseconds follows.

| Operation | Before | After |
| --- | ---: | ---: |
| Formatting | 308.18 | 207.77 |
| Descriptor batches | 125.39 | 104.32 |
| Repeated descriptors | 216.72 | 104.76 |

Median retained heap after the descriptor workload fell from 117,795,740 to 114,709,244 bytes. Source grew 965 bytes, gzip grew 357 and Zstandard grew 180. The engine link and browsers were active. Other measurements varied substantially, including JSON decoding and Java class parsing, which these changes leave untouched. These numbers support only the measured microbenchmarks.

### Late Fabric initializers

The engine loader looked only at declarations collected during discovery. Fabric's Java entrypoint storage can receive further registrations from preLaunch. In local-98 a later registry initializer never ran and registry loading failed. In local-101 the client and worker both ran the new main entry. The client also ran the added client entry. The game exposed 119 mod blocks and items in each registry and the player crafted, placed and broke borderless glass. The run still failed due to model errors.

The shared loader now snapshots the current entries per phase and shares the instance for each entry and requested type across queries and invocations. The bridge adds entries through Java collection operations and rejects an absent adapter. Regression tests cover custom adapters, errors, unknown providers, order, side and duplicate definitions. A bytecode string scan including nested JARs found references to entrypoint storage in six locked archives used by 13 targets. This estimates exposure only.

### Java arguments in split Mixins

Local-101 reported 400 model load errors. A split method ran the injection in the translator and passed its Java deserialization context back to the engine as a generic peer. The Wasm body could not cast it. In local-103, keeping methods with those descriptors together cleared the errors and rendered the crafted glass. Local-104 tested the narrower change, which retains the fast path for native values. The worker still reported a missing server launcher hook.

The compiler now chooses between the complete transformed bytecode and the split body before executing an injection. A single method can receive both native and translated values. Tests alternate between them on static and instance calls, including null and a Java object already represented by an engine peer. Four archives used by 13 locked targets referenced the two affected cuboid model deserializers. Other Gson users might also exercise this boundary.

The [local-102 district run](../scripts/mod_engine/reviews/district-local-102.json) matched all 60,155 block state IDs in both checks. Five recipes were crafted and their blocks placed and broken. The client and server each had an uncalled `DataFixers.addFixers` Mixin. The port's lightweight data fixer never enters the full schema builder. All five results remain partial.

### Adjacent blocks and saved fields

[Local-104](../scripts/mod_engine/reviews/glass-local-104.json) used an isolated diagnostic copy of site 32 with the Mixin and entrypoint changes. Two adjacent crafted blocks rendered with a single glass border. Removing one restored the side border on the survivor in the same camera view. The four crafted items became three then two after the two survival placements. There were zero model errors, but the integrated server left one injected handler out. The audit keeps the run partial.

For the structure retests, the new generated block checks read the server data and require exact slot counts and nested fields on blocks found at their original coordinates. The old logging checks still apply even if the observed blocks pass.

### Integrated server launcher and site 34

Some injections into the desktop launcher run after it has stored the server services. The worker now recognizes that instruction boundary and passes its own services object to the transformed code before server initialization. The early bootstrap remains separate. Unsupported edits stay in the report. The service hook counts as executed only after the callback returns successfully. Neither the launcher nor any online service starts.

One archive used by three locked targets contains a class referencing both the server launcher and the services type. Separately, two archives used by three targets reference `addFixers`. Nineteen archives used by 39 targets reference the data fixer class. These are bytecode string matches including nested archives. A match does not establish a failure.

[Local-106](../scripts/mod_engine/reviews/district-local-106.json) on site 34 ran the service callback once. Both registry snapshots matched all 61,358 block states. All five crafting previews, item costs, placements and removals passed. The adjacent glass shared a border until the neighbor was removed. The paired flower pots rendered at different heights. Registry synchronization ran during the join. This verifies three targets. Ice bricks, the oceanographer table and the infuser were visible, but the biome, trading and enchanting features remain partial. The earlier pack including the data fixer injection remains partial as well.

In local-105, opening the anvil no longer disconnected the player. The test then waited for a repair preview on an empty grid. The corrected check requires empty inputs and output before use, and compares the damage on the item returned by the server with the saved preview. No credit for that run.

The staged engine passed 4,432 of 4,432 JDK checks in each of direct and fiber mode using the class pack, the full Unicode comparison, both class pack comparisons, collection checks and the call table check. The patch composition, world, Node, WebGPU, SIMD, translator and ZIP runtime checks also passed. The earlier descriptor and formatting change added 307 minified bytes, 141 gzip bytes and 97 Zstandard bytes under the same production compression settings.

### Terrain retest on site 34

[Local-107](../scripts/mod_engine/reviews/terrain-local-107.json) verified four targets together. The biome compass found Forested Highlands, the result survived a reload and both sides agreed on the biome during a separate visit. The wild ruin matched the 12 archive samples. The ocean village ship matched 64 of 64. Two grass blocks in the forest village became gravel under the street processor. The server agreed on six blocks per structure. An upward-facing frame in the library preserved its UUID and compass after reopening.

The generated crafter at 137,-1,151 now contained two iron chains in each of slots 0 and 2. The previous run lost both stacks. The server and client confirmed remote placement and removal after the structure visits. Lithostitched remains partial pending independent evidence for one of its modifiers.

### Inventory and HUD on site 34

[Local-116](../scripts/mod_engine/reviews/display-local-116.json) verified ten targets together. The interactive check now records sampled Java stacks separately from world entry. The visible shulker preview changed with Shift, matching the two stacks on the server. Selecting it and the enchanted book changed the text above the hotbar. The tooltip for the book added an explanation of Unbreaking II. The damaged pickaxe showed the right durability and a separate rendered model. The inventory included colored rarity borders, a food tooltip and a duration bar.

The samples independently show the color lookup in the border renderer and the Iceberg model renderer under the tooltip component. The numeric timer was obscured, and a distinct tool efficiency line and the persistent inventory overlay still need tests. Three config libraries loaded without an edit and reload check. Those six targets remain partial. Fabric API was already reviewed with the registry test in local-106.

### Nine structure packs on site 34

[Local-108](../scripts/mod_engine/reviews/overworld-local-108.json) reached all nine sites. The client and server agreed on six independent block checks per structure. The two previously damaged pots at 11,66,-14 and 14,83,-10 each retained mourner, sheaf, prize and shelter sherds in back, left, right and front order. The full log contained no decoration decode errors. All 64 ocean village center samples loaded and matched on this run.

The two missing pink blocks under the crane correspond to the explicit air features at offsets -1 and -2 in the connected deepslate ore pool. At the witch village, the pillar and rule processors account for 13 of the 15 template differences. The last two positions involved vines and roots. The 31-piece village, wooden paths and raised buildings rendered in the swamp.

Eight packs earned verification. ATI Structures remains partial. The inn matched 62 of 64 samples, but the game warned that the terrain pool was empty or missing. The locked archive lacks a matching pool file. This run averaged two game frames per second under concurrent load, with no real-time performance claim. The offline profile and Realms type warnings concern unavailable online features, outside these structure checks.

### Incomplete interactions on site 34

Local-110 restored the backpack, then hit the loop watchdog in the search index during the second world reload. Local-111 collected thirteen outputs but missed a stone move in the other recipe. In local-112 the server confirmed four recipes and three pieces of equipment. The boots were still in the hotbar when the driver timed out. None of these runs earned verification.

The new driver waits for the actual hovered slot before pressing the mouse button. It checks grid contents, sources and cursor state between moves and records the ingredients at the preview. These waits only inspect live screens. They never repeat a click or alter the contents of a menu. The equipment, menu, station, crafting, screen and wheel suites passed all 33 checks.

### Command synchronization and independent template samples

The frozen single-target Serene Seasons run failed when synchronizing the command tree. The class lookup saw StringRepresentableArgument for a SeasonArgument. Four locked archives used by 41 targets reference StringRepresentableArgument. This estimates reach, not confirmed failures. The new woven ArgumentTypeInfos.byClass calls H.classOf at both lookup sites following 83bf13b. The live `--signals` test will check actual command replies and client and server redstone states before and after rejoining.

The independent Java reader indexed 1,171 Nether and End templates from five archives and 6,291 Overworld templates from six. The first Overworld pass stopped at an absent palette ID. The game uses air for missing IDs and an empty list for a missing palette. The reader now reports 20 out-of-range rows across 20 CTOV templates and all 373 rows in a Better Archeology room without a palette. None of those rows can contribute block evidence. The synthetic Java check and both archive digest checks passed.

Local-118 made the first two recipes before losing mouse hover while opening inventory for the third. The revised driver waits for pointer release and repeats only the movement when the target slot is not highlighted. It still sends one press and release per transfer. All 54 selected tests passed including the live input, signal, template and travel helpers.

### Configuration and reload on site 34

In [local-113](../scripts/mod_engine/reviews/config-local-113.json), MaLiLib kept the edited action bar toggle after a complete page reload and world rejoin. Cherished Worlds retained the star and tooltip. The 32 bytes on disk matched the original save and the data read on restore. BetterDays advanced day time by 216 ticks in 108 client ticks and by 160 ticks in 80 server ticks. A backward packet correction preceded the measured client interval.

Both shader warmups reported 185 compilations and one cached on demand. The report has no shader, loader, missing resource or data pack failures. No Mixins were dropped. The overloaded server warning and four frames per second under load remain relevant for NEON. The single deployment audit verified all three interactions and the complete distribution fingerprint.

### Building and neighbor checks on site 34

[Local-120](../scripts/mod_engine/reviews/builders-local-120.json) crafted, placed and removed fourteen different blocks from fourteen targets. Each recipe now records the occupied positions and ingredients before the player takes the output. The previously failed stone wall recipe consumed six stone and returned six walls. Both hinged panels opened and closed. The client and worker matched on 197,224 block states, 6,161 items, 5,752 blocks and 163 entity types.

The window frame and glass rendered. The two unrelated warnings from local-65 recurred. Inspection of the locked archive confirmed that the window bar item texture was absent and that its gothic iron bar model lacked a particle slot. There were no shader failures, dropped or unverified Mixins. The run averaged eight game frames per second under concurrent load.

[Local-119](../scripts/mod_engine/reviews/neighbors-local-119.json) tested paired doors and diagonal railings, walls and glass. The lower halves of both doors changed together on each click. The diagonal neighbors gained and lost the opposite properties in both realms. A floor tile broke during fence cleanup and the remaining glass was difficult to see in isolation.

This pack earned **no verified targets**. The loader explicitly refused a Collective hook into the account service. The protected boundary remains in place. Ten corpus targets include this archive. The report records the failed pack stage for Collective and four partial feature checks. The class and entrypoint results alone cannot establish full support.

### Combining inventory tests

On site 34, local-126 crafted three recipes and ate the burger. The drawer kept the emeralds and the terminal returned seven amethyst shards after a reopen. The next test put another shard in the hotbar as a cabinet control and expected one in the entire inventory. The server correctly counted eight. The driver now chooses two items with zero holdings, checks the starting totals and still requires exact totals after each transfer. No gameplay credit for this interrupted run.

Local-125 interrupted the equipment pack during the first crafting move. The browser stopped answering a read of the pointer lock for ten seconds while the server continued ticking. It left the ingredient in its original slot.

### Seasonal signals and snow

Local-124 entered the seasons pack on site 34. The earlier command argument disconnect did not recur. Winter, summer and autumn produced sensor power 0, 6 and 0 with matching HUD icons and lamp states. The summer query and lit lamp survived a world reload. The survival player then covered an oak slab with one snow layer. At the second reopen the client showed the original wood and the server no longer found a covered slab. The run remains unsuccessful. The seasonal and snow libraries both implement melting. The observation alone cannot distinguish a melt from lost state.

The new `--canopy` check looks for natural snowfall on previously empty ground under persistent leaves. It compares the entire vertical column with the server, including snowy grass, three air blocks and the leaves. This is independent of the manual item interaction.

### Verifying animal movement on site 34

In local-114 snow on a slab survived a reload. The fourth animal moved 0.342 blocks and the server confirmed the displacement. The sixth had moved only 0.150 blocks in the client animation when the driver released the forward key. The server rejected the movement selector. The driver now holds forward until the client sees at least 0.25 blocks of horizontal movement and still requires a separate positive server response. The run remains unsuccessful.

### Compiler retention and number formats on site 41

Site 34 froze in the fourth station screen in local-109. The deobfuscated trap came from a cast to DecimalFormatSymbols during slot rendering. A generic object initializer sent a translated DecimalFormat into the engine with only its pattern. A native constructor then received an incompatible peer in place of the symbols. Six archives used both symbols and this generic factory in the same class, reaching nine locked targets. This measures exposure only.

Both overloads of Util.make now execute their original bytecode in the caller's runtime. For explicit crossings, the engine exposes DecimalFormatSymbols and copies twelve symbol properties. The [factory probe](../scripts/mod_engine/probe/check_factories.mjs) failed on site 34 and passed on site 41 in Node and Chromium. It checked object identity, one invocation per callback, native symbol values and the string `1_234,50` before and after conversion. Local-117 rendered the merged count of 128 in the fourth screen.

The Java compiler now counts incoming edges during stack analysis, builds the entry set on demand and shares stack emission between paths. Moving instance null checks to the existing call wrappers avoids retaining the compiler's local state. The [wrapper tests](../scripts/mod_engine/compiled_calls.test.mjs) cover direct and array calls, null receivers and exception handling. With the six archives below, both site translators processed all 37,243 code bodies including 2,195 exception handlers. The 31,210 generated functions had identical SHA-256 `50af4abbf09c1abc4e0786e35f11cc5edc8b52e84e9066cabf9305c9fca39b58`.

```sh
node scripts/mod_engine/bench_translator.mjs --translator build/site-astra-41/minecraft-web-jvm-translator.js \
  --against build/site-astra-34/minecraft-web-jvm-translator.js --bridge build/site-astra-41/minecraft-web-jvm-bridge.js \
  --rounds 1 --count 1024 --repeats 2 --compile 100000 --check-codegen \
  --slugs puzzles-lib,visual-workbench,biomes-o-plenty,waystones,jei,ubes-delight --out build/compiler-check.json
```

For timings use `--rounds 7 --compile 16384` and omit `--check-codegen`. Before adding the separate formatting change, the compiler-only comparison on Node 24.22.3 returned the following medians in alternating order. CPU time is specific to compilation. Elapsed time varied under concurrent browser load.

| Measurement | Site 34 | Compiler change |
| --- | ---: | ---: |
| Main thread CPU, ms | 2,990 | 2,697 |
| Process CPU, ms | 7,292 | 6,758 |
| Elapsed, ms | 24,227 | 20,489 |
| Retained JS heap delta, bytes | 97,634,712 | 67,181,288 |
| Process RSS delta, bytes | 186,044,416 | 193,503,232 |

The retained heap fell 31%. Process RSS rose by 7.5 MB and varied widely between runs. With both changes the minified translator fell from 3,201,736 to 3,199,856 bytes. Gzip increased from 855,964 to 856,127 bytes and Zstandard from 702,720 to 702,992 bytes.

Site 41 Wasm SHA-256 is `8cd207017835b837798db066785ff552185edc99f9db680022c2e01f225c7728`. Staged direct and fiber JDK 25 parity each passed 4,432 of 4,432 checks. Patch composition, world mods, WebGPU, SIMD, standalone engine, compiler, collection and Unicode checks passed, along with 217 Node tests. Three concurrent-load runs hit a selfcheck deadline, the FOV limit or the tick limit. An unchanged rerun passed all 86 execution checks and all four performance checks. No time limit was increased.

### Taking large stacks from storage

Local-117 restored all four menus after saving. The workbench produced four oak planks, the pickaxe came back with damage 118 instead of 180, and the player retrieved the book and three lapis. The last slot restored 128 quartz. The driver expected its first click to lift the size of the first deposit, 64. The menu's primary action requests the entire contents. The test timed out on the cursor check. No gameplay credit for this run.

The driver now checks the actual source, cursor and destination counts on every click. It supports both limited pickups and large cursors, checks the maximum stack size in player slots, and requires server confirmation of every withdrawal. The regression includes both paths, rejected overflows, duplicate stacks, losses and substitutions.

### Wheel input after reopening

In local-130 the independent cabinet control was flint. After one downward wheel step the server found one lapis in storage, two in inventory and one flint. On reopening the screen, the second step left the stacks unchanged. The screenshot lacked the hover tooltip. The driver used to send the wheel event half a second after moving the pointer. It now waits for the selected slot inside the game before each wheel event. A failed hover never generates a wheel event.

## Winter weather and persistent workstations

The [local-131 seasons run](../scripts/mod_engine/reviews/seasons-local-131.json) on site 34 verified eight targets. Autumn, summer and winter produced sensor power 0, 6 and 0 and matching lamp states. The summer reading survived a save and reload. The HUD matched all three independent queries. Ending in winter let us confirm that the player-applied snow stayed on the slab after the next reload. A separate plot began clear under a persistent leaf roof. Winter precipitation produced snow at (13, 220, 3). The server confirmed snowy grass below, three air blocks and intact leaves above. The client ray hit the new snow. The driver never placed snow on this plot.

All 39,688 block state IDs matched. Profiles and logs showed season cycle packets, configuration reloads and the local cosmetic-state exchange. Kiwi could not refresh the external contributor list offline. Performance was poor under concurrent load. The last state reported 3 FPS and the final sample measured 2 animation frames per second and 0 game FPS. This case verifies behavior under load without establishing playability on slower devices.

The [local-133 stations run](../scripts/mod_engine/reviews/stations-local-133.json) verified seven targets on site 41. Its results are separate from site 34. All four blocks displayed their contents or custom menu, persisted through a disconnect and rejoin, and finished empty. The workbench yielded four planks. The anvil consumed an ingot and a level to reduce damage from 180 to 118. The enchanting screen showed offers and returned the book and three lapis. No enchantment was purchased. The nether chest showed 128 quartz in one slot before and after saving. The player picked up 128 and deposited 64 in each of two slots. The server verified both stacks. All 35,746 block state IDs matched, eight configuration packets arrived and the final sample measured 6 game FPS.

## Exploration and Homestead together on site 34

The [local-121 Exploration review](../scripts/mod_engine/reviews/exploration-local-121.json) verifies twelve targets. The player opened the bread recipe in JEI, searched both compasses, saved three lapis in a backpack, withdrew them after rejoining, and traveled between two named waystones across another rejoin. All 52,252 block state IDs matched. Orchard appeared on the HUD at (15, 83) and the next visit located it at (31, 83). Both positions were in server chunks with the expected biome. The village compass agreed with locate at (16, 400). The well, paths, fields, houses and villagers were visible. Some surrounding chunks had yet to appear. The client matched 24 of 25 meeting point samples, including the six server-confirmed blocks. One sampled water position had become a path.

The earlier JEI loop timeout in local-110 did not recur. Its 12-second per-invocation watchdog was unchanged. The full filter build for 2,607 ingredients took 28.84, 13.60 and 19.49 seconds over the three joins. The MultiNoiseBiomeSource transforms used original bodies on both sides. No hook remained unverified. The final sample measured 7 game FPS. A message waited 124 seconds in the inbox during this heavily contended run. Treat this as a functional result with substantial stalls.

The [local-134 Homestead review](../scripts/mod_engine/reviews/homestead-local-134.json) verifies seven targets. A log and fence produced an acacia coffee table. The player placed and removed it, unpacked nine cabbages and ate a hamburger made with a beef patty. Food rose from 12 to 20 and saturation from zero to 12.8. The oak drawer restored three emeralds. A terminal recovered seven amethyst shards from an adjacent chest. At (761, 220, 778) the player opened the acacia cabinet, scrolled one lapis in and back out, then stored all three through another reload. Both wheel events landed on slot 61 and the flint control stayed at one. The client and server agreed on all 49,624 block states. The same six particle texture warnings for unused cable and hopper models remain. The final sample measured 11 game FPS.

These runs added thirteen distinct verified targets to the same distribution. Rechecking the campaign now reads each review once, hashes each served tree once per invocation and checks each manifest against that snapshot. Each run still has its own loader, profile and log evidence. The reports from the two implementations matched byte for byte across all 500 rows before the separate full audit with the live sweep.

## Wildlife on site 34

Local-132 verified five targets together. Alongside a cow, the player used eggs and name tags in survival to spawn and name a snake, hedgehog, deer, duck and two capybaras from different mods. After rejoining, the client could target each animal with its original name, UUID and renderer. The server confirmed both capybaras moved. Their walk counters rose from zero to 1.424 and 1.092. Those numbers come from live entity state. The motion screenshots missed the moving animals, so the review uses the named and restored screenshots for appearance.

The player also placed snow on an oak slab, saw the snow surface and targeted the same composite block after a restart. Registry and packet profiles and all three pairs of cosmetic messages support the two libraries' local paths. Online contributor lookup was unavailable. Only Naturalist and Promenade were new to this site's verified total.

The local-143 audit rechecked retained evidence, including the 5,146 served files on site 34. Of 155 finished single-target runs, 73 were partial and 82 failed. Four interrupted pack runs (local-127, 135, 140 and 142) are excluded from the audit and need fresh runs.

## Additional feature checks and current failures

The live driver can now record trade menus, server interactions after joining, data migrations on fresh inputs and landscape settings with column checks. World Probe 1.7 records both sides of entity interactions. Version 1.8 also records the spacing and separation of random spread structure sets. The probes never modify the world or invoke mod callbacks directly.

* Local-139 recorded a right-click on the same villager UUID on both sides. The Oceanographer was employed at the player's placed table. Server samples included trade creation and pricing, but the saved Offers compound was empty. A native test reproduced the split between a successful inherited list add and a size of zero in the game.
* Local-141 opened the merchant, refreshed the offers and saw them in a separately placed trading block. It stopped before payment. The screen restored the pre-render hover field even while showing the emerald tooltip. When that field is empty, the driver now asks the game for the slot hit by its current scaled pointer before sending a click.
* Local-123 found a fortified village with 92 pieces, confirmed template blocks and recorded an interior view. Searching for outposts next disconnected the client with StackOverflowError. The error came through a native future callback. Local-122 stopped at a new world's experimental prompt. Local-138 reached three Nether structures and the End. A search found the requested biome over empty space, and the server rejected a check below its build limit. The driver now records that failure and can continue to the remaining searches. In enclosed dimensions it looks for a visible floor below the roof.

No gameplay credit was added from these runs.

## Restoring data migrations and native list writes

Local-102 exposed an unused Mixin in the original schema builder. Two locked archives used by three targets transform that builder. The browser normally defers initialization and uses a compact updater. For the affected case, PortPack now checks the original initializer, helpers and the static fields read by both declared readers. The translator restores these paths only when a transformation needs a removed method. It rejects missing readers, competing hooks, replay after an active use and any attempt to restore a protected owner. The ordinary compact updater stays available on the original fast path.

The first native replay tried to cast a list to a map. A translated stream could not see the callbacks behind a native collector. EngineWeaver keeps the bytecode of 17 callable static collector factories with their consumers. Three archives covering six targets directly reference the affected game or FastUtil factories. The next failure came from Guava reading a generic superclass that was absent in the native class. The engine now reads the remaining FunctionType witness class from the original class pack, like its other generic witnesses.

Local-139 exposed a separate split in inherited list storage. The bridge omitted a JDK base when it had an engine table row. An add could succeed in translated storage while the game's copy loop still saw zero offers. Both paths now reach the native collection. The corpus includes eight archives used by ten targets with calls to inherited offer mutations. These counts estimate exposure, including dependencies. They do not establish failures or passes for those targets.

Site 42 linked in 1 h 20 min under load. Its Wasm SHA-256 is `0b3367b3a8d8e4cbd07f5f71ddd8913c4e2b9b3de1f9690c2f093ee2bbca8780`. The staged table has 12,486 classes and 146,905 callable methods. The linked probe rebuilt the schemas once, checked both readers and the version key 14600, collected a map and a set, and passed six boundary cases. A separate probe verified list size, insertion, removal, clearing and independence of the native copy. The engine table, class packs, compiler, collections, character names, factory bridge and runtime checks passed. These tests contribute no gameplay credit.

The same six cases passed with Node's default stack. Strict JDK parity on site 42 matched all **4,432 cases in direct and fiber mode** with zero deviations. The translator portions took 57.6 s direct and 223.8 s in 8,746 fiber steps under concurrent load. These are correctness runs, unsuitable for isolated speed comparisons.

## Moving storage and seating

[Local-146](../scripts/mod_engine/reviews/relocate-local-146.json) verified five targets on site 43. An azalea slab accepted the modded seat at (5.5, 220.5, 0.5). Dismounting removed its UUID on the server and left the slab. The player carried a barrel containing seven amethyst shards, set it down two blocks away and reopened the world. The old position was air and the original stack was still in slot zero at the new position.

The player also spawned and named a squirrel, penguin and coconut crab. The server confirmed movement and the squirrel's walk counter reached 2.671. All three original UUIDs, names and renderers returned on a second reload. All 40,472 block state IDs agreed before and after play. Each join received the synchronized settings. This distribution uses the preceding engine with the new translator, so these results stay separate from sites 34 and 42.

Local-145 moved four seagrass into a merchant's payment slot, but no result appeared. The trading station selects its active merchant in the offer button handler. The driver now clicks the visible button at the matching index in the reopened list, then requires the real payment and output slots, inventory changes, XP and saved trade use.

## Biome changes on site 34

[Local-147](../scripts/mod_engine/reviews/forest-local-147.json) verified five targets, three new on this distribution. At seed 8675309 the local-138 control had forest in chunk (0,5). With the forest replacement rule in the game directory, Biome Replacer ran on the server and both sides found cherry grove at (8,80,88). The 256-column scan found 108 columns with cherry leaves and two with Geophilic's bamboo. Both block samples matched on the server. The photos show the canopy and flowers with a gap at a neighboring section edge.

Sparse Structures doubled village spacing and separation to 68 and 16 chunks, and igloos to 64 and 16. The player visited a 162-piece plains village near (1424,66,-1600). Of 51 matching template samples, six were also checked on the server. BetterDays advanced the clock at twice the tick rate on both sides. The two dimension packs, the toast override and the prompt Mixin remain partial on this run. The experimental warning disappeared, but no owned definition or source trace of the transformation was captured.

## Market transactions on site 42

Local-150 paid five emeralds and received a water bucket through the trading station. The villager had five XP on reload but the offer showed zero uses. Villagers can restock during the workday. That run lacked a pre-save use check, so it cannot distinguish restocking from a failed save.

[Local-152](../scripts/mod_engine/reviews/market-local-152.json) verified six targets together. The Oceanographer took the job at a survival-placed table. Cycling changed both offers. A second block opened the changed list, received four seagrass and gave one emerald. Outside working hours, the server reported one use of that exact offer before and after save. The same UUID, experience, inventory and both refreshed offers survived. The server profile captured trade cycling and trade notification, and the client drew the offers, clicked the selection and received the result. All 48,315 state IDs agreed at each check.

## Tracing merged code

Local-147 showed how a mod could change a screen while reporting no ordinary class definitions. The live harness now checks loaded Mixin targets for executable methods carrying MixinMerged metadata. It compares the source class slice against the exact byte range in its archive. A review can name the side, source, target and full method descriptor. This establishes loading only. The gameplay verdict still needs evidence of the effect, and failed hooks still invalidate the run.

An isolated client load on site 45 found 1,513 merged methods across Fabric API and Yeetus Experimentus. Three belonged to the latter, one in CreateWorldScreen and two in WorldOpenFlows. That diagnostic did not run the game. The earlier partial verdict remains.

## Crafting, equipment and crops on site 34

[Local-155](../scripts/mod_engine/reviews/gear-local-155.json) verified eleven targets together, eight new to this site. Cloth Config remains partial in this pack. Four survival crafting operations produced nine cabbage, a cooked rice half leaf feast, eight ube cookies and a bone helmet. The player equipped the crafted helmet, a netherite-diamond chestplate, dragon scale leggings and iron boots. The server reported 0, 1, 10, 19 and 21 armor points in sequence and 21 again after saving and rejoining.

With random ticks off, four uses of bone meal took nether wart from age zero to three and the stack from 16 to 12. Earlier, a held click in local-148 had used two items. The driver now queues press and release together for a single tap. Garlic grew to age seven, flowered and stayed ripe across a second save. Harvesting with an empty hand replanted both crops at age zero. The player collected one wart and three garlic. All 40,775 state IDs agreed. Method samples cover the event dispatcher, growth particle packet, harvest callback, settings, overlay and registry synchronization.

## Interface methods and station updates

Local-151 left a gold ingot in a bartering station for 3,000 ticks. The timer never advanced. A translated subclass could inherit a more specific interface method, but the native game called its own forwarding method. Peer dispatch now resolves those interface candidates on demand. Nine targets have potential overrides in the scanned classes, including five with a ticker. Seven class hierarchies in the direct and Wasm regression cover precedence, inheritance, conflicts and native BlockState dispatch.

[Local-159](../scripts/mod_engine/reviews/industry-local-159.json) verified five targets on site 45. On rejoin a piglin traded the saved gold for one fire charge in slot six. The player took it and the station was empty. Two cows ate two of three saved wheat at the trough and produced a calf. The player retrieved the remaining wheat. The server profile contains both the library ticker and the exchange method. The client rendered both menus. All 35,734 block states agreed. A glass pane keeps the adults from stepping on the low block and displacing the player as in local-156.

The standalone bridge also now selects Writer.write(String) and Appendable.append(CharSequence) by descriptor. One configuration set previously wrote one NUL per file. All 16 files wrote and reopened twice in the isolated test. The linked game already used full Gson. The scan found Gson appendable calls in 73 archives used by 137 targets. This is potential exposure only.

Site 45 used the site 42 engine with the new JS. Its version notes still included pending Java changes, so keep the digest separate from the final distribution. JDK parity passed 4,435 of 4,435 in direct and fiber modes, with 253 Node tests and the patch, world, WebGPU, SIMD, translator and class pack checks passing.

## Paid services and inventory persistence

[Local-158](../scripts/mod_engine/reviews/service-local-158.json) verified seven targets together on site 45. The player used the advanced infuser to repair 120 damage on a diamond shovel and selected Efficiency I through the search field. Experience fell from 30 levels to 28 and then 26. Reopening and withdrawing the shovel preserved the exact enchantment and zero damage. The table yielded four planks, the anvil reduced pickaxe damage from 180 to 118 and the chest returned 128 quartz in two full stacks. Both sides agreed on 35,747 block states.

## Verification throughput

The campaign auditor now hashes a site's engine files once in a single synchronous audit. It parses CPU samples from the same bytes it checked. A single iterative walk accumulates sample counts up the call tree and counts a recursive method once per sample. Across 15 actual profiles from runs 147, 152, 155, 158 and 159, the old and new readers found identical sets of executed methods. Main-thread CPU for counting 420,264 samples fell from 3,455 to 779 ms, excluding JSON parsing. The local-163 audit rechecked the full evidence, including the nine distinct targets verified on site 45.

## Java callbacks and legacy entity states

The local-123 disconnect reached StackOverflowError through the game's completion adapter, whenComplete and combined futures. The class library now drains deeply nested completions on a separate synchronous queue. This preserves depth-first callback order and permits a callback to join its dependents. Executor rejection completes the dependent exceptionally without stranding unrelated work. Of 517 archives, 123 referenced CompletableFuture and 45 referenced whenComplete. This describes reachability, not a failure count.

The JDK 25 comparison matched all 896 cases and completed 50,000 stages with a 256 KiB thread stack. The previous engine overflowed the default Node stack at 198 of 4,096 stages in the engine-to-JVM probe. Site 44 completed all 4,096 for both successful and rejected chains. The affected village pack still requires a complete live retest.

Local-138 also lost four lava block states. The compact DataFixers path now upgrades typed block states in entities and passengers, including their properties. Scanning 16,432 structure templates found five matching legacy entries in two archives. The port and the JDK game fixer agreed on all five. One was an arrow state, the others falling blocks. This does not cover old attachment coordinates. In local-157 the player crafted and placed a birch beehive and restored three named animals. The natural hut matched its templates, but the game logged three invalid item frame positions. The pack failed.

Site 44 has digest `d88917a1b393c4edc7936fb9af9e59d5490430d7696eb9caac15b4291aa330ef` and engine Wasm SHA-256 `64b74fd186139b897d5d26d82073a5603d8b9838cfcbf726717cb6b294d65fe6`. Direct and fiber parity each passed all 4,435 checks. The engine table, both class packs, collectors, interface dispatch, native list writes, Unicode and migrations passed. The patch, world mod, WebGPU, SIMD, translator, runtime and 259 Node tests passed.

## Single-file engine selection

Staging accepts `build.py site --mod-engine DIR`. The packager checks the staged part addresses and lengths and bundles the linked engine. The client and integrated server use the selected module and copies of the same scripts. Starting without active mods leaves the additional payloads encoded. The offline packager checks passed in all four formats. A loopback test of one 82,290,660 byte HTML file on site 44 started both loaders, logged zero dropped Mixins, entered a world and matched the registries. Managed Chromium blocked direct file navigation. The session was interrupted before interaction checks and earns no campaign credit.

The shared files for this change are `build.py`, `scripts/make_offline.py`, `WebMods.java` and release metadata. When integrating NEON's offline cache work, preserve deferred plain compilation, select the engine after installing the worker runtime and keep the mod payloads independent of the plain module cache. The optional builder still uses an explicitly configured URL. Offline pages skip the implicit localhost probe.

## Regenerating cases and checking tools

The new travel plan exercises five groups, including the End and Nether visits. `probe/template_cases.py` generated 17,070 reference structures in five indexes from the locked archives and reference client. The first extraction took about 230 seconds while the engines were linking. Rechecking the inputs and cached files took 0.95 seconds. This comparison measures preparation on one host. Every browser run still generates a world and checks its own structure starts and actual block states.

The driver's preflight parsed all five travel packs, all four content packs and the tool cases. In the driver, independent read-only block and ingredient conditions can share a browser call. Every condition needs an ordered server reply. Invalid counts, extra replies and timeouts fail the group. The survival tool cases check a one-block pickaxe control, a crafted hammer and a crafted wand with replicated mode changes. The checks are described in [GAMEPLAY.md](../scripts/mod_engine/GAMEPLAY.md#compare-crafted-area-tools-with-ordinary-mining). There is no new gameplay credit from preflight or unit tests.

## Reused position objects in sets and maps

In local-169 the ordinary pickaxe removed the center stone. The test hammer also left most of its wall intact. The local-171 trace covered all nine positions but showed only one adjacent block change. A separate native stream test reproduced the failure with no mod loaded. One cursor advanced through nine distinct positions and the translated hash set kept only one key.

The table now compares the full insertion hash before object equality. Linked maps keep the original key hash separately from iteration order. A callback that checks a second collection no longer changes the array used by the outer removal. Primitive keys retain their fast lookup index without rehashing objects mixed into the set. Changing a key in a set is outside Java's portable contract. The tests compare the concrete JDK 25 behavior used by this game version.

A bytecode string scan found `betweenClosedStream` in the dependency closures of 24 targets. Five classes across Just Hammers, Tree Harvester and Tom's Storage referenced both the stream and `HashSet`. The scan measures exposure. Only the hammer case reproduced the gameplay defect here.

The first implementation slowed 12,288 string lookups from about 7 ms to 91 ms. Restoring the primitive index removed that large regression. Three alternating measurements compared the final code with c982a04 while a build was running. For 4,096 object insertions the median across trials fell from 14.45 ms to 5.97 ms. String lookup medians were 6.62 ms and 7.12 ms. These are local microbenchmarks. Combined gzip size at level 9 grew by 1,079 bytes.

Run the standalone regression and then the native game case with a matched staged engine.

```sh
node scripts/mod_engine/probe/check_collections.mjs
node --stack-size=6000 scripts/mod_engine/probe/check_positions.mjs --site build/site
```

Site 50 contains 5,146 files with digest `c160470f7e3616051959ee571ca7bb06f89df28c9d878aeddb228815f05a2468`. The collection probes matched 121 JDK cases and 27 positions in three native planes. Strict direct and fiber parity each matched 4,435 of 4,435 checks using the staged classes. The table, packed classes, compiler diagnostics, code points, data fixes, translator, world mods, WebGPU and SIMD self-checks passed. Browser gameplay used WebGL 2 on Mesa llvmpipe.

[Local-174](../scripts/mod_engine/reviews/tools-local-174.json) verifies Just Hammers and Building Wands. Crafting yielded one of each. The ordinary pickaxe removed one stone. The hammer cleared all nine. The wand switched through three replicated modes and added nine planks in one use, leaving the original wall and three of twelve planks in stock. Client and server readings agreed for every cell. Both profiles show the corresponding code running. All registries matched. The live run took 321.8 seconds. Rechecking its unchanged evidence through a separate queue took 3.09 seconds after preflight and added no credit. The first raw audit for this distribution verifies 2 of 500, leaving 493 to reach 495.

The shared edits also include SDLBrowser, WebSaves, the boot declarations in make_offline.py and release metadata. A pending pointer lock grant after an inventory opens now releases the pointer without another Escape. The tool run opened the inventory, used two crafting grids and moved both items through real slots. Whole root data and piece keys go through one path decoder when restoring. The database open and initial deadline share cancellation. The root file round trip and five event queue tests passed. A temporary integration tree with 6de5024 retained the lazy region reader, progress deadline and additional asset fields. The same five tests passed on that tree. No branch was merged.

## Homestead on site 50

[Local-179 Homestead](../scripts/mod_engine/reviews/homestead-local-179.json) completed in 833 seconds alongside two other browsers. All seven targets passed review of 51 evidence files. The current site audit covers all 500 targets and verifies nine, leaving 486 to reach 495. The 75 on site 34 remain a separate historical result.

Crafting and placing a coffee table, unpacking a cabbage crate and crafting and eating a hamburger exercised the furniture, food and tooltip paths. Food rose from 5 to 13 and saturation reached 12.8. The drawer restored three emeralds, the network restored seven shards and the cabinet restored three lapis after separate disconnects. Each withdrawal conserved its inventory. At the remote cabinet both wheel directions moved one lapis through slot 61 without changing the flint count. The cabinet then broke. Keep the particle warnings for five cable models and a drawer hopper open. Those models were outside the tested paths.

One independent TerraBlender world entry and basic interaction also passed on site 50. Screening alone earns no verified target. The first configuration run found that the toggle click missed the visible control. It retained no saved value and earned no credit. A new run uses the actual control and checks the nested boolean.

## Configuration and exploration on site 50

The [configuration review](../scripts/mod_engine/reviews/config-local-181.json) adds all three targets after a 687-second run. MaLiLib saved the edited nested boolean and displayed the same value on reopening. The favorite star, tooltip and all three SHA-256 checks of 32 bytes agreed across a page reload. The client advanced 238 time units over 119 ticks and the server advanced 160 over 80. Both boots compiled eight pipelines up front, then 185 in deferred warmup with one cached on demand. Neither boot logged the 24 historical shader errors.

Use `--plan scripts/mod_engine/cases/homestead-pack.json` with the pack runner to repeat Homestead and the corrected configuration case in independent profiles. The scenario, recipes and terminal descriptions are byte copies of the inputs for local-179 Homestead and local-181 Config. Keep fresh labels for the new driver.

[Exploration](../scripts/mod_engine/reviews/exploration-local-180.json) took 1,568 seconds and adds eleven verified targets. The recipe and inventory screens, backpack contents, waystone trip in each direction and compass search for an Orchard survived the multi-mod run. The visit showed modded vegetation with all 25 biome samples present. We confirmed clover at (8, 63, 72) and a sprout at (24, 64, 72). Client and server registry hashes agreed at entry and completion. All three joins warned that the player entered before chunk loading finished.

**Village rendering remains open.** The second compass, item data and locate command all gave (16, 400). The server reported a 152-piece start. Of 32 meeting-point samples, 29 matched, with grass in place of cobblestone, a path in place of water and mossy cobblestone replacing cobblestone. The server confirmed six distinct samples including the bell. Five of the 25 surrounding client terrain readings were pending at the first deadline. All four nearby sections eventually reported renderable layers, yet both the overview and detail images showed missing terrain. Withhold Explorer's Compass credit until a complete view and an independent review. This is also relevant to the rendering and chunk delivery work in main.

The site-bound audit now verifies 23 targets out of 500 and needs 472 more. These reviews and reproducibility inputs do not modify the served tree. Remote main was at `6de5024` on the latest check. No separate NEON branch was advertised.

[Local-179 Visitors](../scripts/mod_engine/reviews/visitors-local-179.json) adds the feeding trough, bartering station and Puzzles Lib. Its five reviewed targets include two libraries already verified in Exploration. Three wheat and one gold ingot survived the save. Two adult cows consumed two wheat and produced a calf with a distinct UUID. One piglin traded the gold for one fire charge in slot six. The player recovered the wheat and fire charge in slots nine and ten and both block inventories ended empty. The server profile captured the library ticker and configuration lookups during the exchange. Run `--plan scripts/mod_engine/cases/visitors-pack.json` with the same probe. This brings site 50 to **26 verified, 469 more required**.

## Workstations and harder controls on site 50

[Local-179 Stations](../scripts/mod_engine/reviews/stations-local-179.json) adds four gameplay targets. All four workstations kept their inputs after a world save and rejoin. The player crafted four planks, repaired a pickaxe from 180 to 118 damage, saw enchanting offers and recovered the book and three lapis. The nether chest showed 128 quartz in one slot before and after the save. The player took two full stacks. The server confirmed all four inventories were empty. The registry comparison covered 35,746 block states at both checks. The campaign verifies **30 of 500**, with 465 more needed for the target.

[Local-182 Reserve](../scripts/mod_engine/reviews/reserve-local-182.json) exercises a stricter storage case without double counting it. The player enabled the keep-last-item filter on a chest. After rejoining, the terminal released six of seven shards. One remained on the server. The same network in Homestead allowed all seven to leave.

Local-182 Harvest compared nine wheat plants and two six-log trees in survival. Eight ripe plants reset to age zero and yielded eight wheat. The immature control remained at age three. One ordinary cut removed one log. The crouched cut cleared the second trunk and the sampled leaves, replanted a sapling and cost six durability. **No credit** because the Mixin audit found an attempted edit to a restricted client method. Keep the restriction and investigate the generated callback. The locked library is in ten targets' dependency plans.

Local-180 Terrain located the highlands and checked clay and leaf litter. A cliff obstructed the camera. The ruin had twelve matching template samples and six server confirmations. The ocean village had a 46-piece server start but none of the required client samples at the deadline. The new driver checks the camera path, records all 25 samples against the world timeout and saves consecutive terrain images for review. Replaying the image check on the Exploration screenshots flagged both incomplete village views while accepting the Orchard. The driver now batches up to six independent block tests per round trip. Retry in fresh profiles before awarding credit.

Local-183 Town stopped in the translated tag loader after 5,122 loop edges in 89,970 ms. Profile tag parsing and resource reads with the current time limit. The runtime, patches, WebGPU, SIMD and 282 harness tests passed. The translator self-check passed on rerun after one timeout under concurrent Chromium load. No changes to the served site in this checkpoint.

## Winter and world creation diagnostics

[Local-185 Seasons](../scripts/mod_engine/reviews/seasons-local-185.json) ran eight targets for 562 seconds on site 50. Five are new to this distribution, including Kiwi. The signed reviews now cover **35 verified of 500**, leaving 460 for the goal. Use `--plan scripts/mod_engine/cases/controls.json` to reproduce the winter test and the workstation test in fresh worlds.

In mid-autumn, mid-summer and mid-winter, the season queries agreed with the HUD. The client and server reported summer sensor powers of 0, 6 and 0 at (-4, 220, 2). The lamp stayed lit through the first save. Unlike the earlier autumn run, the snow layer on the bottom oak slab at (-4, 220, 1) stayed in place through a second save and reconnect. The client profile recorded the block item placement hooks. One of the 100 initially clear columns under a leaf canopy acquired snow during winter precipitation. Both sides confirmed grass, snow, three air blocks and persistent leaves at (5, 220, 4). The test does not check remote cosmetic downloads.

The town run exposed a gap between startup and join profiles. Use `--profile-create` to isolate client registry, data pack and tag loading while the world creation menu opens. A translated loop abort is now terminal for the driver. The original 89,970 ms overrun would have stopped that wait around second 664 instead of waiting for a screen that never opened. Both batch collection and the independent audit rescan the log for these failures, including old reports. Rechecked all local site 50 evidence under that rule. No runtime changes here.

## Production callbacks and survival harvest on site 51

The [local-187 Harvest review](../scripts/mod_engine/reviews/harvest-local-187.json) covers five of 500 targets on the new distribution `64dcf3c7bcb6cf3795d569a83470c37db13feead1cb60438d00fe73d58c4a09f`. The earlier 35 on site 50 are separate. Use `--plan scripts/mod_engine/cases/harvest-pack.json` with the same archives, seed and world probe. The 574-second run produced eight wheat, one ordinary log, six crouched logs and a replanted sapling in survival. The client and server profiles captured both libraries in the interaction paths. All 35,723 block state IDs agreed at entry and exit. There were no rejected edits, unresolved Mixins or runtime errors. The other targets using the same dependency need their own functional tests.

The new compiler pass runs after Sponge validates and applies the injections. It recognizes static methods returning references and a freshly allocated callback passed only to a new private static handler. For a straight-line entry with the entire original body intact, the pass traces the active path of the handler. Only constant tests, a stable Fabric Loader mode check, unconditional jumps and a return qualify. A read of the callback, a field access, a call with unknown effects, an exception handler or an uncertain environment leaves the injection in place. The merged method is unchanged. No access rule or failure check changed.

With the original mod archive, JDK 25 and Sponge, production mode removed the 17-instruction prefix. Development mode kept the full body, including the active branch. The browser logged one fold in the production run. All 25 ASM checks passed, including JVM verification of the optimized class. The staged distribution matched all 4,435 JDK checks in both modes, all Unicode comparisons and both class packs. The patch, world, translator, SIMD, WebGPU and runtime checks passed.

The only shared files changed here are the translator and `webcraft-version.json` for 26.3.3-beta.13. Rebuild the Mixin pack with the matching translator. The linked Wasm was unchanged.

## Tree controls and terrain follow-up on site 51

Local-188 Field harvested the wheat, but the crouched control lost the rest of its trunk instead of leaving five logs. The client and server checks both failed. The previous log did not establish the stance at the instant of the attack. World Probe 1.9 now observes the player's position, main hand, Shift state and crouching pose on the server. The driver requires the same tool and stance in both attack callbacks at the selected block. The observer returns PASS. It never changes the player, drops or blocks. The two cases in `cases/harvest-pack.json` use separate profiles and opposite control stances. Commit 75300c4 retains the earlier 1.8 protocol for local-187.

Local-186 Terrain recorded all 25 samples at each destination. The forested highlands check succeeded and the ocean ship matched all 64 block samples. The forest meeting point matched 13 of 15. The ruin matched 37 of 40, but the overview still had a gap at the deadline. Ten server warnings reported skipped entities with invalid IDs during this visit. The subsequent generated block, placement and removal steps ran and the server confirmed both changes at (905, 220, 920). The pack failed. Neither run adds to the five verified on site 51.

Compiled the observer with JDK 25. Both pack inputs validated. The 291 Node tests and patch, world mod, WebGPU, SIMD, JVM and runtime checks passed. Only the test harness changed in this checkpoint.

## Outfitter on site 51

The [local-188 review](../scripts/mod_engine/reviews/outfitter-local-188.json) adds 19 distinct targets. Of 27 in one fresh profile, 22 passed and five remain partial. Three passed in both Harvest and Outfitter. The identical site now has **24 verified of 500**, leaving 471. The review checks observables against the original 941-second run, including two returns to the same save. It does not claim external service support. The optional Prickle update check received HTTP 503.

The player took nine cabbage, a cooked rice half leaf feast, eight ube cookies and the crafted bone helmet. Server armor changed from zero to 1, 10, 19 and 21. All four equipped pieces survived reopening. With random ticks off, four bone meal uses grew nether wart and two grew garlic. The flowering garlic survived another save. Both crops reset and the player collected one wart and three garlic.

The expanded shulker preview contained the seven lapis and three apples the server reported. The detailed tool tooltip showed 648 remaining out of 1,561. Both the numeric overlay and duration bar were visible in this run. Speed II at 2,249 ticks showed II and 1m. The corner was clear before and after. The persistent inventory overlay, extra mining statistics and three configuration libraries need further tests. No engine files changed for this review.

## Rechecking completed packs and saved trades on site 51

The [local-188 Trades review](../scripts/mod_engine/reviews/trades-local-188.json) passed ten targets in 943 seconds. Seven are new to this site. The current total is **31 verified of 500**, with 464 still needed. Both registry comparisons passed for 48,339 block states. The advanced infuser repaired 120 damage on a diamond shovel, then applied Efficiency I. The level count moved from 30 to 28 and then 26. After reconnecting, the player recovered that shovel, crafted four planks, repaired a pickaxe and took 128 quartz from a single chest slot.

An unemployed villager took the Oceanographer job. One click replaced a water bucket trade with an offer of two emeralds for eight kelp. The fish food trade remained. The player took both emeralds through the Trading Post. The original merchant showed one use and one XP after a second reload. Both profiles and screenshots were checked against the recorded menu and inventory changes.

Use `campaign.mjs --site build/site --attempts` with the plan and output arguments to inventory completed packets. One synchronous audit shares the site hashes and the checksums already validated for feature reviews. The next audit rereads the files. Six completed packets on this distribution covered 59 distinct targets, 157 screenshots and 18 profiles. Three packs failed. No pack-level outcome assigns a verdict to any individual mod. The audit took 5.23 seconds on this host with a warm file cache. On site 50 a separate audit found 14 packets and 72 distinct targets. Its 35 verified remain separate. The 294 Node tests and the composition, world mod, WebGPU, SIMD, JVM and runtime checks passed.

## Structure diagnostics after local-186

During the failed ruin view the observer also reported a 132-piece village in sparse jungle. The locked archive contains a one-column torch decoration in that village's pool with an empty entity compound. Only the first 12 piece transforms were recorded. This makes the decoration a candidate, without establishing how many of the ten warnings came from it. The observer now retains counts for all named single-template pieces. The transform and independent block requirements remain separate.

The JDK 25 probe read 16,432 templates containing 12,028 top-level entities in the 517 archives. Twenty records across five archives lacked entity IDs. Both the official data fixer and the compact port left all 20 unresolved when decoded using the game's registries. The positive control resolved a pig and the empty control failed. See [the comparison commands](../scripts/mod_engine/GAMEPLAY.md#diagnose-skipped-structure-entities). No game data or Java mod was changed.

World Probe 1.10 compiled and all five travel plans validated. The camera now records a five-by-five neighborhood of generated columns, client cache state and mesh status before the overview and again after a gap. When the four nearest surfaces differ in elevation by at least eight blocks, it first tries 76 degrees instead of 60 from the same height. This choice is made before capture and stays fixed. All 30 terrain, template and frame tests passed. The failed run gets no credit and the new observer needs its own live test.

## Skyline camera coverage

On site 51 local-189-skyline ran for 2,731 seconds. The oak outpost and grassy archaeologist camp had clear views. The arena had 64 block matches. The small village and campsite close-ups were partly occluded despite a clear center column. A later campsite overview had a gap. A brushable block at −1994, 47, 2063 also failed serialization. All these observations stay attached to a failed attempt.

Before selecting a close-up the driver now measures 24 neighboring positions over three heights at each candidate. It prefers open sides, then vertical clearance. Only previously matched blocks are eligible. The driver records the candidates, keeps the original overview and requires the same visual and server checks. All 31 frame, template and world evidence tests passed. The camera change needs a live retest.

## Tag callbacks, exception traces and Harvest on site 52

Build 26.3.3-beta.14 has distribution SHA-256 `224397b7fb00ae1ff89ecc7a4b5d3456c3b6a9eb63b18a1437a0343f3475c39a`. Its first five reviewed targets are in [local-191-harvest](../scripts/mod_engine/reviews/harvest-local-191.json). This is **5/500 on site 52**, with 490 more required. The 31 on site 51 and 75 on site 34 are separate results.

The client and server agreed on the axe, stance, base block and all nine sampled cells after each survival cut. Standing yielded one log and left five. Crouching cost six durability, cleared the trunk and three sampled leaves, planted a sapling and brought the inventory to seven logs. A single hoe use harvested all eight ripe wheat and preserved the ninth plant at age three. Server and client agreed on all 35,723 block state indices at entry and after the trials. Two harvest attempt packets reached the client. No hook was dropped. The engine still reported differences between port and original Mixin targets and soft class lookups in unrelated services. These reviews cover the exercised gameplay and library paths only.

The engine weaver can now expose live locals at a call site. Two sites keep the tag resource loop in the compiled engine when the actual Mixin edits only add eligible handlers. The weaver resolves typed locals at the precise instruction. The translator checks the edit, arguments, control flow, protected regions and retained entry points. A mismatch keeps the full translated body. The 12-second translated loop budget is unchanged. Throwable construction retains an error snapshot with deferred formatting, including after the old 250-per-second cutoff. The trace tests exercise both locked and writable stack hooks and check replacement and refresh behavior.

Local-187-town aborted after 5,122 back edges in TagLoader.load on site 51. Local-190-town on site 52 reached dynamic registries and loot tables but exceeded the 600-second creation deadline. It earned no gameplay credit. The shared changes cost 522 bytes in the Wasm module, 166 bytes in the compressed engine table and 1,458 bytes in the compressed translator compared with site 51. The class packs are unchanged.

The actual engine passed the JVM bytecode verifier probe, including exception boundaries. Both JDK modes matched all 4,435 checks without deviations. Patch composition, world-mod, runtime, JVM, WebGPU, SIMD, migration and staging checks passed. The GitHub integration points are EngineWeaver, engine.txt, the translator and release metadata. The latest inspected main remains `6de5024`.

## Replaying timing evidence

The [profile reporter](../scripts/mod_engine/profile_report.mjs) verified existing packets and replayed 50 recordings from 18 runs in 56 seconds on this host, including hash checks for the three staged distributions. It attributed 1,711,924 samples across 10,246 seconds of elapsed recordings. It set aside 387 seconds before the first samples, 170 seconds in 1,127 long gaps and the final unobserved intervals. It handled 111 backward timestamps. Elapsed intervals include idle time and concurrent recordings can overlap. These timings do not change any verdict.

The creation screen in local-190-town appeared at 992.6 seconds, after the existing 600-second creation limit. The attached 652.5-second trace estimates 207.4 seconds of self time in a custom tag decoder, 150.4 in throwable capture and 94.4 in the lambda adapter. The new local capture callback was sampled. A faster exception path still needs testing. All 302 harness tests passed, including paired method map checks, recursive stacks, timing gaps and corrupted files.

## Input state, trading and terrain on site 52

The site 52 campaign now has **16 verified, 4 partial and 480 without a review**. The gap to the target is 479. The [Field](../scripts/mod_engine/reviews/field-local-196.json), [Trades](../scripts/mod_engine/reviews/trades-local-190.json) and [Terrain](../scripts/mod_engine/reviews/terrain-local-192.json) packets are independent from earlier distributions. Harvest and Field share three targets, and Trades also exercises Fabric API.

In local-195-field the server saw crouch on the axe attack at tick 1907 and no crouch at the actual break on 1920. Chromium had sent a mouse event with no modifier mask. SDL releases stale keys on such an event. The driver now carries held modifiers across pointer, keyboard and wheel actions. World Probe 1.11 records the server's break decision before default handlers. Local-196-field then took one log and one durability while crouched. Standing at the next tree took six of each. Both trials used the same base coordinates, fresh axes and actual player input. The server also recorded eight hoe breaks at tick 2163. All eight ripe plants reset while the immature control kept age three.

The new Oceanographer swapped its kelp and sea pickle offers for fish food and diet food on the first cycle. The player paid four emeralds for fish food through the post. The same merchant retained two XP and a single use on reload. Separate stations persisted a repaired and enchanted shovel, a pickaxe repair, a visible workbench input and 128 quartz in one slot. Client and server agreed on 48,339 block states.

Nature's Compass retained a Forested Highlands result at 16,15 across reload. Both sides agreed on the biome. Six samples per structure passed server checks. The compass frame kept its UUID and orientation. The generated crafter had the expected iron chains. Inspection still found small sky-colored gaps in the four overviews. The three content targets remain partial, as does Lithostitched pending independent execution evidence. The full-resolution detector found connected patches of 491, 180, 6,216 and 1,000 pixels in those final views, while the earlier grid accepted them. It adds a rejection at 128 connected smooth blue pixels. All previous rejection rules remain in force. A positive signal can also mean a blue block. Images still require individual review.

The dedicated Chromium comparison preserved the six monitored event records in each realm, Java and JS traces and sampling of compiled methods. The harness limits the duplicate inspector stack metadata to eight frames where supported. Runtime events stay enabled. All 306 tests passed. No game assets, mod code or generated worlds are included.

## Town and Harvest on site 52

The site 52 audit now has **29 verified, 8 partial and 463 without a review**, 466 short of the goal. The [20-target Town review](../scripts/mod_engine/reviews/town-local-197.json) recorded 16 passes. VillagersPlus and Enchanting Infuser have stronger evidence in Trades, but the campaign keeps the partial observations from Town. Ecologics also needs broader field tests. Macaw’s Windows rendered a crafted oak window. Its separate window bar model references a missing texture and the gothic iron bars lack a particle reference in the archive.

The client and server agreed on all 222,859 block states, 6,503 items, 6,081 blocks and 176 entity types before and after the tests. The player crafted 19 different blocks, placed them in survival and removed them in creative. The connected glass border disappeared between two blocks and returned after breaking one. Right-clicking both the door and trapdoor changed the open property and clicking again restored the original state.

The world creation profile on identical site bytes fell from 652.53 seconds in local-190-town to 157.36 in local-197-town with the smaller secondary inspector trace. The custom tag callback used 14.4 seconds of sampled self time, throwable capture 11.46 and the lambda adapter 4.35, down from 207.44, 150.41 and 94.44 respectively. Host load differed between runs. Startup still took 573 seconds under contention. The second run completed before all existing deadlines and recorded zero dropped hooks or runtime errors.

[Harvest again](../scripts/mod_engine/reviews/harvest-local-196.json) recorded the standing server break at tick 1774, then crouched server breaks for the entire trunk at 2065. The sapling and seven collected logs matched the earlier result. This repeat adds no distinct targets.

The driver now matches pending waits on arrival of each page or worker message. It replays any lines delivered before command acknowledgment, checks every condition reply position through shutdown and aborts outstanding waits on a lost connection. Inventory clicks check the live scaled mouse hit before retrying hover motion. No state-changing click is repeated. All 313 current unit tests passed, including checks for stale slots, late duplicate replies, crashes and missing responses. The new driver awaits a full live run.

Both local-195-apiary and local-199-apiary entered a world but lost the browser connection while collecting profiles. Only the join profile survived that phase. Neither attempt earns any passes. NEON remained at 6de5024 on the latest fetch.

## Server recordings and the Terrain repeat

[Local-198 Terrain](../scripts/mod_engine/reviews/terrain-local-198.json) verified all five targets on site 52. The ship matched all 64 block samples, the ruin all 12 and the forest village 13 of 15. Both differences were gravel where the template had grass. All six server conditions passed at each structure. The first forest image had a large gap. Both additional frames were clear. The Highlands location, saved compass, frame UUID, attachment and contents survived their checks. Earlier partial observations remain in the site aggregate of 29 verified and eight partial across 13 attempts. Six attempts failed.

Local-200 Apiary captured **30,493 server samples across four parts**, plus 11,179 across two play parts. The first two exports totaled about 140 MiB. Together they would exceed Node’s default 128 MiB WebSocket payload limit. The earlier disconnects had no close code, so their cause remains unconfirmed. The measured gaps between parts totaled 14.71 and 0.55 seconds respectively. All six recordings replayed through the collector. Part boundaries, distinct method labels and non-overlap are checked separately from sample attribution. Disposable page and worker tests also rechecked real error and rejection events during profiling.

Apiary crafted and placed a birch beehive and two carpet tiles, then failed the neighboring tile crosshair assertion. The old pitch missed the 1/16-block selection shape. The driver now measures the outline at the comparison position, then checks the target on both clicks using the same angles. No credit from the interrupted run. NEON remains at 6de5024.

## Legacy structure items and lambda calls on site 53

Local-189 hit an item decoder error in a generated brushable block with a legacy zero-count air stack. The compact data fixer now converts typed item records at their version boundaries. It removes empty brushable contents, converts counts and legacy components and keeps remaining custom data. The new helper lives in `dev/browserport/datafix/LegacyItems.java`. The existing `DataFixers` twin calls it from the typed upgrade paths. Unrelated mod data does not undergo a general recursive rewrite.

[StructureItems](../scripts/mod_engine/probe/StructureItems.java) compared the patched converter against the signed 26.3 game on JDK 25. All 573 boundary comparisons passed. Across 517 archives and 16,432 templates, 1,424 block entities had 4,805 legacy stacks in the fields examined. The game changed 4,454 stacks, including 204 removals. The converter matched all counts, IDs, slots and remaining stack metadata. This measures the archived examples and the named boundary cases. Other old save formats need separate comparisons. The previous container, block state and attachment reports still match byte for byte. A new live case checks an existing block entity, a missing item field and persistence after a save.

In the translator the fixed-arity lambda paths now release pooled argument slots in `finally`. This removes a second throw of the same exception. All 14 calling conventions passed checks for argument order, exception identity and reuse. In an isolated Chromium test the median for 40,000 throws across six runs went from 271 to 182 ms. With inspector stack depth eight, the median for 6,000 throws went from 47.3 to 28.8 ms. These are noisy microbenchmarks. Mixed gameplay speed remains unmeasured.

Site 53 is **26.3.3-beta.15**, digest `939b526b47dace9352dd14f58ea2d7dfc80d0d557324cbe4155a278de65b6305`, with engine Wasm SHA-256 `8ce8dec1fdc1bbb40ea86293a0ea04eec9947059a7cb7f6c548becfd89066b26`. Both strict JDK comparisons passed all 4,435 cases. Patch composition, world mods, SIMD, WebGPU, translator, weaver, table, compiled packs, migration, Unicode, compiler, collection and runtime checks passed along with all 319 Node tests. The shared changes are the data fixer twin, its patch manifest and version metadata.

## Seabed and Outfitter on site 53

The [Outfitter review](../scripts/mod_engine/reviews/outfitter-local-203.json) verified 22 targets in a 27-target pack. The session took 661.5 seconds and checked 147 condition replies. The survival player crafted four recipes, equipped the crafted bone helmet and restored all four armor slots at 21 armor. Six bone meal applications grew nether wart, two grew garlic and both ripe plants reset at harvest. The visible shulker contents changed with Shift, the active timer showed II and 1m, and the cyan bar shortened. The separate inventory panel, mining stats and three configuration libraries remain partial. Both registry comparisons covered 40,775 block states.

Local-202 Seabed reproduced the underwater ruin with a counterclockwise quarter turn at (-2000, 47, 2064). At (-1994, 47, 2063), the client and server agreed on suspicious gravel. The saved brushable block had a readable ID and no residual item before and after reopening. There were no decoder errors, dropped hooks or registry mismatches. The underwater captures are too dark to establish rendering. This run supplies a regression check only. All 13 targets remain available for full feature review.

The audit after the two runs covered 39 distinct attempted targets on the identical distribution. It records **22 verified and five partial**, 473 short of the goal. The profiler can now index sampled methods by live module in each phase. It uses existing class definitions and does not resolve a class by sampling it. A merged name match is a lead for review. Repeated names and unassigned frames count only in the original profile. Neither the index nor the runtime probe changes acceptance.

## Pasture on site 53

[Pasture](../scripts/mod_engine/reviews/pasture-local-203.json) took 1,164.8 seconds in a three-browser run. All nine targets passed. With two overlapping dependencies the combined count is **29 verified and five partial** on site 53, 466 short of the goal. The three disconnects exercised the covered slab, loaded barrel and livestock. The ten tagged animals included two separately registered capybaras. They all retained their UUIDs. Snapshots showed the two capybaras and a squirrel changing position with independent server checks. The sit vehicle appeared and disappeared around a real mount and dismount.

Biolith's MultiNoiseBiomeSource failed against the port's modified method bodies. After the fallback to original bodies, both loaders reported the two resolver handlers, the entry injection and three accessors merged. No unresolved or dropped Mixins remained. This flat-world test does not establish that Biolith changes natural terrain. The client and server agreed on all 51,552 states and 236 entity types.

Local-204 Apiary failed on the pen floor during heavy server lag. Future workbench cases wait for the rendered floor across the four sides of the work area, including adjacent chunk sections, before placing anything. The wait has its own deadline and leaves the placement and interaction checks intact. The failed attempt earns no credit.

## Record keys in 26.3.3-beta.16

Server profiles showed repeated record hashing in the data fixer rewrite cache. Differential tests found two correctness faults in the ObjectMethods bootstrap. The translator evaluated components in declaration order for equality, reversing JDK 25's observable short circuit. It also compared text with numbers and builders using their printed forms. The new suite reproduced five mismatches on beta.15 and matched all 511 cases on the fix. Each bootstrap site now reuses invalidatable field and virtual dispatch caches from normal bytecode. No component value or hash is memoized.

A scan for the ObjectMethods constant found 6,799 top-level class entries across 293 of 517 locked archives. That covers 281 target JARs directly and 348 targets including their locked dependencies. The game archive has 2,009 matching classes. This is potential exposure. Neither use of a record nor a profile sample proves a defect in a particular target.

On Node 24.22.3 with four alternating processes per variant, the JDK-checked nested record workload used a median 739.020 ms of main-thread CPU on beta.15 and 532.877 ms on beta.16, down 27.9%. Use `bench_translator.mjs --against PATH_TO_OLD_TRANSLATOR --rounds 4 --count 8192 --repeats 8 --out build/records.json`. The individual timings varied under live Chromium load. This measures record work only. The translator grew from 4,293,349 to 4,293,826 bytes, or 396 more bytes at gzip level 9. Further size reduction remains open.

Site 54 is `6ba053fd05176dab23f254c574fc4f9211eb1ff7cd207b8466ab2195a6000884` and reuses the unchanged Wasm and class packs from site 53. Both direct and fiber suites passed **4,444/4,444** against the staged translator. The runtime, table, class packs, Unicode, compiler, collections, migrations, patch composition, shader, SIMD, world mods and translator checks passed alongside 323 engine tests. No earlier gameplay totals carry forward. The only shared release file in this change is `webcraft-version.json`. Remote main still ends at `6de5024`.

## Rechecking structure images and terrain differences

Local-204 Terrain on site 53 failed. Both villages had clean overview and detail frames. All three structures passed six server predicates apiece. The wild ruin had 37 of 40 client matches, but its downhill edge still showed sky. Ten invalid entity warnings coincided with this visit. A nearby generated 132-piece village contained 13 copies of the sparse jungle tiki torch with the malformed entity record found in the JDK scan. The counts do not establish which records triggered the warnings. The crafter data and final placement and break succeeded. The run adds no credit.

The driver now tries a centered downward view from 12 blocks above steep terrain and measures adjacent air columns for close-ups. It still requires the original target, every server condition and a clear full-resolution image. New batches save a hash of the common inputs to compare independent sessions. World Probe 1.12 records the actual seed, selected generator, densities and four resource sources. It also records late distinct templates. Each additional archive with sufficient observations in one client snapshot receives its own block checks.

[The paired terrain scenario](../scripts/mod_engine/cases/relief.json) differs by exactly one archive. Its two inputs passed preflight with 3,539 indexed templates. [The comparison command](../scripts/mod_engine/GAMEPLAY.md#compare-two-generators) rejects inconsistent seeds, driver or probe changes, a different distribution, missing or duplicate readings and dirty runs. It produces no automatic verdict. All 50 targeted tests and the full 328-test suite passed. The new observer compiled with JDK 25. This test-only change has no effect on the staged distribution.

## Workbench conversions and entity variants

Local-205 Emporium reached survival but timed out waiting for a crafting menu. The use callback consumes the first click on a command-placed table to replace it. The new `--workbench-conversion` option checks the original block, an empty hand, the actual click, the replacement on both sides and the absence of a menu. Opening the station for a recipe still takes a separate click. The 27-target repeat passed input validation. A missing item texture and missing particle reference in the earlier run remain open.

[The tank inputs](../scripts/mod_engine/cases/tank.json) use normal spawn eggs with a registry component. Local-211 confirmed the first axolotl’s survival egg cost, synchronized `minecraft:lucy` key, saved variant on the server and one name tag spent to name that UUID Visitor1. The post-naming camera missed the swimmer, so the run failed before save and reload. The driver now aims at the moving UUID on the server and checks fresh client hit results. It also records the water, key, name and UUID independently before saving and after rejoining. A name or renderer by itself earns no credit.

The audit now retains ASM AnalyzerException messages even if the loader reports zero dropped Mixins. Local-206 Amber and Basalt both printed the exception while loading the server. Amber reached a Chorus Forest with synchronized nylium, then aborted a structure generation loop after 284,009 back-edges in 12,187 ms. Neither the runtime limits nor the gameplay requirements changed. The four affected test groups passed all 28 cases and the full suite passed 332. No new verified results on site 54.

## Launcher verification in 26.3.3-beta.17

The local-variable generator inspecting `net.minecraft.server.Main` could not load the class files of `joptsimple.ValueConverter` or `joptsimple.util.PathConverter`. The resulting ASM error at instruction 104 appeared in both local-206 servers. The mod engine now includes the original game-library classes and two message bundles. A staged probe checked class ownership, verifier bytes, both resources, private path isolation and the JDK result for aliases, abbreviations, repeated options, paths, trailing arguments and an invalid option use.

A scan of class-file references including nested Fabric JARs found JOpt Simple in seven target archives. Thirteen targets mention the server main class directly and 406 include it in the resolved set. This is exposure, not a count of affected mods. [The diagnostic replay](../scripts/mod_engine/README.md#replay-mixin-verification-before-creating-a-world) loaded the same Amber archives and observer on each build. Both transformed 266 eager and 37 deferred targets in 66 modules and reported zero drops. Site 54 failed on the verifier exception. Site 55 completed in 130 seconds without that error. These are isolated transformation checks. The world generation timeout is separate.

Site 55 is `5b56346bfaf4a2419f70799e9ac310bf32b28d3356749d60457b6f93be2b4cd7`. The engine class download grew from 17,781,835 to 17,815,253 bytes. No change to Wasm, the call table, patched sources, renderer or worker scheduling. Keep `jopt-simple` in the local game libraries during integration. Fresh direct and fiber JDK comparisons each passed 4,444/4,444. Both pack round trips, table, compiler, character names, collectors and migrations, runtime, patch composition, world mods, WebGPU, SIMD and translator checks passed alongside 332 Node tests. No gameplay credit carries over.

## Inspecting actions together and surveying hillsides

[The action index](../scripts/mod_engine/GAMEPLAY.md#review-recipes-and-animals-together) rechecks a completed packet and groups observations and screenshots by the requested actions. It reconciled 19 Town and four Outfitter recipes and ten Pasture animals, including both capybaras and the squirrel that moved on the server and advanced their client walk cycles. It retained missing work in local-205 and local-211. These historical checks make no changes to any verdict.

Local-207 Valley confirmed the oak and birch villages but failed the peak image check after all seven frames showed a gap. Around the mountain all 25 sampled columns had geometry. Their heights ranged from 73 to 138. The driver now checks the uphill sightline toward the original block before the first photo. The full-resolution rejection rules still apply. A paired comparison needs new runs for both generators.

Local-206 Basalt crafted and removed blocks, then switched to the Nether. A pause menu appeared after the loading screen. Server ticks stopped while commands still received negative replies. New dimension tests record a single resume, require a fresh load check, then confirm the actual player position and dimension. No interaction clicks are retried. All 337 Node tests passed. This checkpoint changes the test harness only.

## Mixed lookup keys in 26.3.3-beta.18

Local-206 Amber reached a generated Chorus Forest before a translated structure search exceeded the loop budget. A six-neighbor traversal isolated repeated lookups with mutable positions. A separate Java differential exposed a correctness problem in the secondary index. On beta.17 a custom query key could miss a stored string with the same hash once the index was active. This could also lose an exception from the query's equals method or add a duplicate. Ten of 137 comparisons failed across HashMap and LinkedHashMap.

HashMap now searches the existing table segment for object keys. LinkedHashMap includes direct keys in its hash buckets when a mixed lookup needs them. Both collections retain insertion hashes. The translator reuses invalidatable call sites for virtual hashCode and equals dispatch without retaining the results of either method. The locked corpus including nested jars references HashMap directly in 320 targets, LinkedHashMap in 225, HashSet in 256 and mutable positions in 86. These overlapping counts measure exposure only.

[The traversal check](../scripts/mod_engine/README.md#compare-translated-position-traversal-with-java) matched JDK 25 through 44,395 positions at seven radii on sites 55 and 56. Across twelve alternating radius-15 pairs, median Node main-thread CPU time fell from 521.9 to 346.3 ms (33.6%). Median wall time fell from 2,324.7 to 2,018.9 ms under concurrent browser load. This is an isolated test. The two runtime scripts grew by 1,639 bytes combined, or 591 bytes compressed separately at gzip level 9. The engine packs and Wasm are unchanged.

Site 56 is `6b2f6babe6a19ded3ee63c6159836dc0ffde62be8eb29ebc3514468a369597ad`. It passed 137 collection comparisons, all 27 native positions, both strict 4,444/4,444 JDK suites, the launcher, migrations, compiler, character names, table, both pack round trips, runtime, patch composition, world mods, WebGPU, SIMD and 337 Node tests. The translator self-check hit its 15-second child process timeout under load and passed on an unchanged retry. Shared release metadata changed in `webcraft-version.json`.

No live credit carries over. The latest tank attempt could not target the moving control after spawning it. Local-212 on site 55 reached the save after the workbench, trade and station actions but aborted on reopen in TagLoader.tryBuildTag at 30,928 back edges. The 12-second limit remains intact. A merged pack needs a complete replay.

## Continuous Chromium recordings and targeting swimmers

On local-212 the server play profile occupied 26.4 MB in 15 pieces. The first sample delays totaled 87.06 seconds and time between parts totaled 15.62 seconds. The last piece started with 11.63 seconds unobserved around a loop abort. For comparison a local six-size TagLoader test through the staged Fabric API on site 56 matched JDK 25 for duplicate entries, nested references and optional missing entries. A 32,768-entry build took 0.77 to 0.91 seconds elapsed over three trials on Node. The timings cannot establish what the browser was doing during the gap.

The [inspector pipe](../scripts/mod_engine/GAMEPLAY.md#feature-checks) can collect a continuous recording in each requested phase. It requires no browser port or extra library. A disposable Chromium worker returned 135,266,314 bytes intact. The same diagnostics passed through both transports in the page and worker, including uncaught exceptions, rejected promises and translated frames. Replaying either continuous or segmented evidence now checks exact method IDs and rejects empty recordings. The 29 signed passes and five partial results on site 53 survived replay.

The screenshot after local-213 showed the ceiling of the tank. The command aimed from the player's feet at the animal's eyes. The driver now anchors both ends at eye height and records the UUID, positions, tick and client hit per attempt. Each survival click still requires a fresh hit. Local-214 and local-217 stopped during a cloud session restart. Neither has a completed review packet. Both have fresh runs on site 56. All 341 Node tests passed. No engine or shared release file changed.

## Four axolotl variants on site 56

[Local-218](../scripts/mod_engine/reviews/tank-local-218.json) verifies More Axolotl Variants API, More Axolotl Variants Mod and Fabric API together. The [aquarium plan](../scripts/mod_engine/cases/aquarium.json) used 39 recorded views for 16 confirmed client hits. Four survival egg clicks and four name tags each cost one item. I inspected the pink control and the black, green and turquoise variants before and after reload. The client component key, server variant, name and UUID matched for every animal. The client render and particle handlers and server variant lookups were sampled. The mod declaring only Mixins has no client or server entrypoint to run.

The run finished in 376 seconds with 21 images, 9,009 client and 8,186 server join samples, and 17,866 client and 16,996 server play samples. Both sets of registry hashes agreed on 1,658 items, 1,286 blocks, 35,723 block states and 161 entity types. No missing resources or recorded failures were found in this run. The earlier failed local-213 remains in the attempt history. The full site 56 audit now gives **3 verified of 500, 492 more needed**. The 29 on site 53 are separate.

## Direct template evidence and two dimension diagnostics

On beta 18, local-219-amber and local-219-basalt each reached a modded dimension after two crafting, placement and removal checks. Both remain failed attempts. A server launch transform lacked two supported boundaries in the End pack. The dependency appears in three target graphs. I also found 13 references to absent debug item textures across the four locked archives, including nested JARs. The End run recorded the Chorus Forest ruins, all 26 sampled blocks on the client and six server confirmations. Those observations do not resolve the launch or resource failures.

In the Nether, the server and client agreed on a geyser in a magma biome. The server located a garden 720 blocks away and reported bounds from −649, 61, −263 to −641, 67, −257. The observer recorded no template, and its roof view failed the interior check. The generated garden uses a direct template piece. World Probe 1.13 reads its saved, qualified template name and the actual mirror, rotation, pivot and placement position through Minecraft's public APIs. Sample comparison still needs the matching archive digest, in-bounds client blocks and independent server checks. No search for a better fit is permitted. The probe builds against 26.3 and all 28 template and world evidence tests passed. Live retests are pending.

## Emporium on beta 18

Local-220 combined 27 targets in one profile, one new world and two save and reconnect cycles. It finished in 1,664 seconds with 471 condition replies, 115 images and six recordings. Startup, creation, join, worker and both play profiles passed the evidence audit. All 19 crafting sequences matched the planned grid, output, inventory changes and removal checks. The workbench, anvil, advanced infuser and Nether Chest preserved their contents. The same Oceanographer returned with five XP and one use of the five-emerald water bucket exchange. All four registries matched across the client and server, including 222,883 block states.

The review verified **24 of 27**. Ecologics still needs a biome and animal check, and two window asset warnings remain. The server handled a trade refresh, but the same two offers swapped order. Trade Cycling stays partial. The driver now requires a purchase whose cost or result was absent as an exchange in the original menu. The three earlier signed refresh reviews document new exchanges. A changed order, lost entry, duplicate or XP-only change fails the new regression test. The repeatable plan is `scripts/mod_engine/cases/emporium-pack.json`.

The complete beta 18 digest audit through local-226 covered six completed packs and 37 attempted targets. Four packs failed. There were **26 of 500 verified and three partial**, with 469 still needed. The 186 screenshots and 28 recordings include diagnostic runs. Interrupted runs have no completed packet. These figures stay separate from earlier distributions.

## Survival field trials on beta 18

Local-231 added five unique verified targets on site 56. The digest audit now gives 31 verified and three partial targets there, with 464 more needed. KleeSlabs and Balm processed four independent upper and lower hits on oak and stone. Each survival trial spent two slabs, preserved the opposite half on both sides after the first break, and returned one slab per break. The driver follows drops that land off center and rejects any surplus. One hoe click harvested eight ripe wheat plants and preserved the age-three plant. Crouching broke one log and standing felled six. The axe took the corresponding damage in both cases.

Two failed packs illustrate the remaining risk. Local-221 Apiary got the correct trade result back on reload but queried the merchant while the server was still reporting a missing chunk. Local-222 Study recovered all ten armor points after nine crafting trials but left a dedicated initialization callback unplaced. Neither attempt earned credit.

## Outfitter on beta 18

The 27-target local-221 Outfitter run verified 22 targets after two separate saves. Five remain partial. The update request for Inventory HUD failed again, Prickle received two 503 responses, Tool Stats lacked a distinctive tooltip, and two configuration libraries still need a settings round trip. The review covers four crafts, restored armor of 21, five held items, effect bars and timer, the shulker preview, the enchanted book, and two crop cycles. Three applications matured nether wart. Garlic stayed at age seven across the second reload with random ticks disabled. The harvest returned two garlic.

With Field, Tank and Emporium, site 56 now has 48 verified, eight partial and 447 to go. Every verdict refers to a complete review on the same distribution.

## Server startup on 26.3.3-beta.19

Site 57 has fingerprint `a77c9d8e96b5c75d1d55025b0c064d34f2b948afeef9ded019804ad8166d2736`. It is the fixed candidate for the next campaign. Its unminified translator is 4,299,566 bytes and 1,075,619 bytes under gzip level 9, an increase of 1,518 compressed bytes from site 56. The previous distribution keeps its own 48 verdicts.

Three locked dependency graphs use the storage and error handlers that local-219 could not place. Another five use the server directory handler that stopped local-222. The translator validates the transformed launcher instructions and runs the actual handlers. It recognizes the directory argument reaching the services factory, chains the storage expressions in order and identifies the exception handler around pack configuration and world loading. Unsupported local reads, unrelated warnings, removed instructions and wrong signatures remain visible. The directory callback runs after bootstrap without opening a desktop path.

The shared changes are limited to WebWorkerServer and the release feed. Two private worker calls expose world storage and pack startup errors. The worker closes storage on a failed callback. Ordinary world creation must exercise any installed storage hook. The error hook has a separate counter and a successful session may never trigger it. The locked BCLib graph preserved the original exception identity and nested cause in the linked diagnostic. The 626 linker warnings matched the previous link by sorted text.

Both strict JDK suites matched 4,444 of 4,444 checks. The patch, world mod, JVM, WebGPU, SIMD, standalone loader, class packs, migration, collection, character names and compiler probes passed. The first full test pass included 365 Node tests. The first 13-target live run entered its world with matching registries but lost the moving target during a variant check. No gameplay verdict is inferred from these diagnostics.

## Compiler coverage and Basalt on site 57

The [compiler scan](../scripts/mod_engine/README.md#measure-translation-coverage) read all 517 pinned archives. It parsed all 203,896 class entries and emitted a compiled function for every one of the 1,495,074 method bodies, covering 65,035,445 input bytecodes. Shared bundled libraries count once per containing archive. Across the 500 targets alone, 471 had 914,991 Java bodies directly in the target archive. Including bundled libraries, 478 targets contained 1,407,043 Java bodies and 22 had none. All dependency graphs were free of compiler errors. Nineteen targets had native declarations that require separate runtime investigation. These counts measure compilation only.

The frozen translator SHA-256 is `838e0d2c82f3a001c034be1b9eee5f872dbd22fdba0e750f006f030b5578218c`. The cold run took 711,896 ms. Rechecking the archive and cache digests took 10,404 ms and reproduced the report byte for byte, SHA-256 `2905b04e39c7eb22304de9cd22d2e5807544845cf8b8ba401e2af8109a967424`. The same counts also came from an independent scan before the directory callback change. The first scan took 1,539,231 ms while the worker link was running.

[Local-228 Basalt](../scripts/mod_engine/reviews/basalt-local-228.json) verified BetterNether, BCLib and Fabric API on site 57. It crafted, placed, rendered and removed blue obsidian bricks and full bone blocks. The player entered the Nether, visited Magma Land and inspected a newly generated garden. The recorded counterclockwise quarter turn about pivot (3, 0, 4) matched all 42 client samples and six independent server block predicates. The images show the two planting beds, lava and brickwork. The storage callback completed once. No pack failure callback ran. Both registry comparisons matched and no missing resources were reported.

This first reviewed pack gives site 57 three verified targets. The 48 on site 56 and the historical 75 remain separate.

## Inventory input timings

A menu slot tap queues both physical button edges in order after the game confirms the pointer is over the requested slot. The harness requires both acknowledgements and checks the resulting inventory state. The crafting driver now waits for the actual input stacks, tests the complete grid after every pickup and deposit, checks the pointer on the output slot, and reads the result and destination immediately before polling. The clips and server counts still cover each transaction.

The time between the first inventory image and the fourth crafted stack was 102.9 seconds in local-221 Outfitter and 37.6 seconds in local-233. Ingredient reply waits accounted for 11.7 and 5.1 seconds of those times. These runs had different load and game versions. Local-233 then exposed a test collision during the shared save. A crop pickup occupied a vacated armor input slot. The armor total of 21 survived, but the empty-slot check failed, so the run has no verdict.

## Amber and Pasture on beta 19

Site 57 now has 11 distinct verified targets and one partial. Local-228 crafted, placed and removed BetterEnd amber and aeternium blocks. The Chorus Forest ruins matched all 26 sampled positions of the rotated ruins_3 template and the worker confirmed six. BCLib distance transforms, atmospheric fog and Fabric events ran. The original BetterEnd archive has 13 debug models with unresolved textures. Those warnings keep BetterEnd partial.

Local-233 Pasture exercised seating, carrying a barrel containing seven shards, snow on a slab, and ten living animals, including two independent capybaras. Egg and tag counts, client renderers, ticking, movement of both capybaras and the squirrel, and post-reload identities checked out. All nine targets passed. The two checks of Fabric API count once. Biolith's retry against original bodies produced seven merged methods on MultiNoiseBiomeSource on both sides with no unresolved Mixins.

## One reload for armor and crops on site 57

Local-238 Outfitter completed in 478.6 seconds. Its 27 targets produced 21 passes and six partials, bringing the distinct site 57 total to **30 verified, seven partial**. Four survival crafts produced cabbage, a leaf feast, eight cookies and a bone helmet. With independent work areas and reserved input slots, the helmet and three other equipped pieces still provided 21 armor after one 30.6 second save, disconnect and reopen. Garlic was still mature and yielded one garlic on empty-hand replant. Both checks used the same world. All assertions before and after the save still ran.

The Speed II duration fell from 2,396 to 2,330 ticks and the visible bar shortened. Recipe notifications covered the timer text on the active HUD captures. Status Effect Timer stays partial in this run. The config, update and tooltip gaps from the previous review remain. The local-233 Seasons attempt had two chunk save errors after reopening and contributes no passes.

## Stations and revised snow coverage on site 57

After local-233 Stations and a downgrade, site 57 has **33 verified and eight partial**. Four station inventories survived the same save. The player crafted four planks, repaired the pickaxe from 180 to 118 damage, removed the book and lapis from the enchantment menu and split the single stack of 128 quartz into two ordinary stacks. Enchantment offers changed from two to three after reopening. Paid enchanting is separate. Seven targets passed, four new to the site.

The Seasons run reached snow formation but failed two chunk saves. Matching the linked mod binary to its external TeaVM debug symbols traced the exception to NbtOps.createLongList at line 349. SnowAccumulationData.toPacked uses a primitive stream builder. A focused JDK differential reproduced a null stream and 12 mismatches. This changes the Pasture assessment for Snow Real Magic to partial even though its covered slab survived. The earlier site 57 figures are historical snapshots.

## Compact reviews and shared reloads

`inspect_actions.mjs --brief` keeps full validation and returns counts and the first issue per category. An optional reference review supplies search terms for fresh positive samples in the exact same phase. The output cannot award a verdict. A wrong distribution is rejected. The stack decoder matched two failing Seasons chunk saves to the same trace, marked unmapped offsets, and rejected a link from a different site.

The shared save driver reserves separate working heights, checks inputs and restores each participant in reverse order through a single ordinary disconnect. Outfitter completed this route. The slab checks require four distinct survival trials with separate pickups. The portal checks require client and server inputs, exact costs, rejection of a duplicate, preserved frame data through a reload and all nine portal blocks. A unit-tested driver does not establish a mod result. All 377 Node checks passed, including deliberate evidence corruption.

Local-233 Study completed nine crafts, two placement and removal cycles and an armor reload on site 57. The launcher no longer left an unresolved server handler. The four equipped pieces restored ten armor. The twelve-target review confirms the shared Fabric API and leaves eleven partial, including spell effects and jewelry bonuses still to test. The site stays at 33 distinct verified targets.

## Primitive stream builders and Seasons on 26.3.3-beta.20

Site 58 has SHA-256 `388fe74d6176d3a3f5f3b00267e201b4ab07a937e5209e917739965bf5e171e5`. It uses the same linked Wasm and class packs as site 57. The translator now implements the three primitive stream builders, including consumer calls, exact signed long values, empty streams and single-use ownership of the buffer. Four locked target graphs referenced these builders. Python gzip at level 9 increased from 1,075,619 to 1,075,899 bytes. Shared game code was unchanged.

Local-239 Seasons verified eight targets on site 58. The summer sensor changed from 0 to 6 to 0 through autumn, summer and winter. The lamp and HUD followed. Three disconnects and reloads preserved the summer output, a snow-covered slab and a naturally snowed column under intact leaves. Both sides confirmed all six blocks at the same coordinates before and after the last save. No chunk errors, runtime errors or missing resources appeared.

The direct and fiber comparisons can share one compilation and one fresh JVM reference using `--both`. They have independent translated runtimes. Repeated labels previously overwrote four rows. Each occurrence is now compared and both executions matched **4,458 of 4,458** with strict checking. The earlier 4,444 figure counted unique labels before ten new builder tests. Patch composition, world mods, JVM, SIMD, WebGPU, class packs, runtime and Node checks passed.

## A changed trade and four restored stations on site 57

Local-238 Emporium had 25 verified and two partial results. This brings site 57 to **51 distinct verified**. Keep these separate from beta 20. One trade cycle replaced kelp and diet food with seagrass and calm food. Clicking the new offer at the trading post consumed four seagrass for an emerald. The same villager returned after a shared 158.9 second reload with one XP, one used exchange and the other untouched. All four stations retained their independent inventory and service results. The complete pack took 1,620 seconds alongside other runs, including 19 separate survival crafts and block tests. The two Macaw's Windows texture problems are unchanged. This pack exercised Ecologics ice bricks only. Pasture separately exercised its live animals.

## Checking player saves on reload

The beta 19 Relics pack placed eleven distinct End Remastered eyes and rejected a duplicate. Its frame data survived reload. The player came back at spawn with a replacement starter kit and without the spare eye. The server recorded 16 player save failures. Reading the selected book through the server also failed. No target gets credit for this run.

The log audit now checks player, world, entity and chunk save errors even at warning level on the server. Collection and retrospective reviews use the same check across the entire recorded log. It finds both failed chunks in the original Seasons test, all 16 player warnings in Relics and none in the beta 20 Seasons rerun. The checks require no change to the distribution.

## Homestead on beta 19

Local-238 Homestead verified all ten targets on site 57. The oak drawer, terminal and four named axolotls shared one disconnect. Server storage, network slots, entity identities, variants, movement and appearance survived reload. A separate trip to a ticking chunk retained three lapis in a placed cabinet across a second save. Opposite wheel inputs transferred exactly one lapis each way. The three crafting tests covered furniture placement and removal, unpacking cabbages and consuming the hamburger. Food rose from 13 to 20 and saturation from zero to 12.8.

The 727-second run had six missing texture warnings on five other cable models and a drawer hopper. See the review for the limits of these results. The combined site 57 ledger now has 57 verified out of 77 reviewed targets. Every review is bound to that site's digest and the original profiles, logs and captures.

## Public player identity on beta 21

Site 59 has SHA-256 `a54d54b6920964329f7e7255732a4ab80657670ae9d44ac0cca0fa4dca5c2e05`. A separate diagnostic run on beta 20 exposed the exception behind the player save warnings. A Mixin read the player profile through a shadow field and then called `id()` on null. The engine deliberately withholds both raw profile accessors. The bridge already answers the Java getter using just the entity UUID and plain name. It can now explicitly bind the same public getter to the matching unexported instance field. No change to the engine allowlist, account APIs, Java game code, server workers or mods.

The staged identity probe failed on beta 20 and passed on both sides of beta 21. Local-243 Relics used the standard observer and original seven targets. No player save warnings recurred. The handbook and instrument screens opened, all five recipes completed and 13 clicks included a rejected duplicate. Eleven saved eye IDs survived reload with the spare eye in hand. The last new eye activated all nine interior blocks. The original first-run generation of sixteen eye files still logged an error per file in both realms. The dependency graph also requested two Cloth Config versions and only the newer version was active. The pack remains failed. No compatibility credit.

Both direct and fiber suites matched all 4,458 checks. Patch composition, world mods, WebGPU, SIMD kernels, class packs, runtime, 387 Node tests and the JVM checker passed. The first low-priority JVM run hit its 15-second subprocess timeout under concurrent play. A normal-priority rerun used the same limit and passed. The translator is 4,300,689 bytes, or 1,076,063 at gzip level 9. The total compressed increase across translator and bridge was 168 bytes. Release metadata changed in `webcraft-version.json`.

## December 15 — Three invalid frame positions in the apiary pack

The 238 apiary run located a beekeeper hut but logged three invalid block attachments. The observed wall2 piece started at (−120, 120, 767) with a counterclockwise quarter turn. The three frame positions in the error log matched the saved attachments at X −28 through −30, Y −59, Z −14 exactly. The transformed attachments should have X −120, Y 120 and Z 765 through 767.

`probe/AttachmentPositions.java` reproduced all three mismatches with identical output from the official 26.3 data fixer and the port's data fixer. The locked structure processor mixin replaces the placement path, updates Pos and removes UUID. Its entity write omits the block_pos update present in vanilla. The item frame helper changes rotation. This points to the processor path, but a full native Fabric comparison is still outstanding. No mod or game behavior was overridden. The pack remains uncredited despite the other completed actions. Reproduction steps are in the mod engine README.

## December 15 — Terrain on beta 21

[Terrain 241](../scripts/mod_engine/reviews/terrain-local-241.json) passed the five target reviews in 843 seconds of browser time. The run used site 59 (`a54d54b6920964329f7e7255732a4ab80657670ae9d44ac0cca0fa4dca5c2e05`). The full 500-target report for that build now has five verified entries. Other builds' verdicts stay separate.

Nature's Compass found Forested Highlands at 1681,1430 and retained the HUD result through a save. The server and client agreed on a separate nearby biome sample and exposed clay. A half-turned wild ruin matched 12 of 12 samples. The ocean ship matched 64 of 64 and the forest meeting point matched 13 of 15. All three structures passed six server checks apiece. The live run also exercised the cartographer template, a generated crafter and placement and removal of oak planks. Visual inspection covered both views of each structure. Neither the preflight nor the anchor coordinates contributed a pass.

## December 15 — Configuration and interaction checks

[Configuration 244](../scripts/mod_engine/reviews/config-local-244.json) adds three reviewed targets on site 59, bringing that build to eight. The 566-second run exercised the MaLiLib settings screen, a persisted favorite in the world list, a page reload and real time advancement at twice the normal rate on both sides. No shader errors were recorded. A single early correction to the client's clock was retained in the report.

The other three runs from this batch failed. A default brightness key conflicted with other actions, a building tool did not enter mode one, and a moving crow evaded the name tag. The last pack also reported shader compilation errors. The driver now supports a real key change through the controls screen and can track a moving animal on dry land by its existing UUID. Each actual interaction still requires the crosshair hit and the server result. The XP check records individual and combined values, identity through a world save and final payment to the player. These changes passed the focused tests and the 397-test Node suite. The new cases need live review.

## December 15 — Regular alpha variants for translucent materials

Beta 22 adds the non-additive form of each matching vanilla material snippet whose OIT pipeline adds OIT_ADDITIVE. The bake uses the native pipeline builder for depth bounds, transmittance and accumulation. No shader lookup fallback was added. Shared changes are limited to the offline bake, its differential test and version metadata. Rebuild the shader bake when integrating with NEON. A stale explicit `--shader-bake` will lack the new entries.

The old bake had 219 pipelines and 250 lookup keys. The new bake has 228 pipelines and 262 keys. Every original key retained its module hash. The three missing vertex keys from joinery 244 and their corresponding fragment keys are present. The raw size rose from 684,246 to 700,468 bytes. At zlib level nine the increase was 717 bytes. Two independent bakes were byte-identical. The twin and native paths matched all 456 stages and an independent assertion checks both blend forms of energy swirl.

Site 61 is `38aee12ac1de3b7287e5302c03984bbb701782f5af146e5cc97dd9170facdbe4`. Stage with the site 57 engine and the refreshed bake, `--no-minify --no-precompress --no-relays`. A first staging run on site 60 minified 11 of 13 scripts. The unminified site keeps the harness independent of minifier timeouts. Both have identical translator, bridge, class pack, engine table, Fabric API, Mixin pack and game Wasm bytes to site 59. Direct and fiber parity on these engine inputs matched all 4,458 checks each. Composition, JVM, runtime, world mod, WebGPU, SIMD and 397 Node checks passed. The same 15-target joinery pack reached 187 lazy shader compilations and one cached pipeline with no shader errors, compared with three missing keys and 36 error lines previously. Full gameplay review is separate.

## December 15 — Digsite camera and mining controls

Digsite 241 reached an ancient city at −720,432. The structure's centre piece matched 60 of 64 samples, but the overview showed a forest at camera height 128. The selected template block was at Y −51, and the required render section was absent. The run failed. For deep overworld structures the camera now surveys open columns above matches from a server-checked piece. The overview needs an additional server-confirmed block, the original render section and visible geometry near the camera. The detail still needs its own image and a server check. None of the terrain is replaced. The separate mist run found neither requested structure and logged invalid resource paths. It also failed.

The mining case compares single hits with and without the hold key and enchantment and repeats the released-key control. The review rechecks the inputs, contact point, all nine initial and final blocks, the separate ore, item cost, survival drops and images. The focused mining and terrain suites passed 42 and 57 checks respectively. Neither suite awards gameplay credit.

## December 15 — First reviewed pack on beta 22

[Joinery 246](../scripts/mod_engine/reviews/joinery-local-246.json) ran for 743 seconds and passed the 15-target pack integrity checks on site 61. The campaign now has **13 verified and two partial**. This pack had stopped at the crow and logged 36 shader error lines on beta 21. On beta 22 it completed without recorded errors. Manual review covered the crafting, paired blocks, slab halves and all six animals at spawn, naming and rejoin. The audit had no missing images or gaps for the two recipes, six creatures and four slab trials.

The two doors opened and closed together. The angled fence, wall and glass connections had opposite flags, rendered and separated. The four top and bottom slab tests recovered eight halves. GeckoLib animation evaluation, server ticks and configuration synchronization appeared in the recordings. The Graveyard and Mutant Monsters remain partial until broader gameplay demonstrates structures, boss behavior and distinct creature abilities. The eight site 59 verdicts and historical best of 75 on site 34 are separate.

## December 15 — Measured keyboard effects

[View 245](../scripts/mod_engine/reviews/view-local-245.json) passed four of five reviews. Two overlap joinery, so site 61 is now at **15 verified out of 18 reviewed**. In 276 seconds the game went from 70 degrees to 17.575 degrees and back with a physical Z hold. The in-game key menu changed only the brightness action from G to J. Measured gamma went from 0.5 to 15 and back to 0.5 as the shaded wall brightened and dimmed. Input, client tick, server event and configuration save methods were sampled. Konkrete loaded alongside Just Zoom, but the recordings did not isolate direct Konkrete activity. It remains partial.

## December 15 — Orchard and movement controls

[Orchard 245](../scripts/mod_engine/reviews/orchard-local-245.json) adds four unique targets after accounting for shared libraries. Site 61 has **19 verified and three partial** after 22 reviews. The eight-target orchard pack ran for 303 seconds. A standing cut took one log and one point of durability. A crouched cut took six of each and replanted the sapling. The selected field crop returned to age zero while the neighboring plants were preserved. The pickup HUD showed the relevant log, sapling, wheat and seed counts. Three audited actions had no gaps.

The movement checks record the open inventory, normal and boosted jump trajectories and a low passage, with the server independently checking each stop. The 45 focused Node checks passed. These controls have no gameplay credit pending live execution. The metro diagnostic reached the custom dimension on site 59 and recorded concrete, terracotta and stone bricks. The views did not establish a complete city or the effect of its extension, so the successful driver exit has no verdict.

## December 15 — Verify the generated city and isolate the farm

A worker running generation code and a forest screenshot could not identify a city in local-241. The new landscape case visits the generated concrete roof at chunk (-9, -1), checks the biome and asks the server which city and style occupy that exact chunk. Matching the add-on requires an identifier in its own namespace. A style mismatch keeps independent surface observations and fails the test. The parser rejects client echoes and contradictory fields.

Local-245 farm lost the middle row of wheat exactly where the earlier animal pen ended. Both client and server reported air in all three cells. Use y=300 above the save platforms for harvest trials, with the same nine-cell checks, crop ages and inventory requirements. Neither run earned new credit. All 405 mod engine tests passed.

## December 15 — Stream verification and give one failure hint per job

The batch runner rechecks the five loopback responses concurrently, hashing each complete HTTP 200 body as it arrives. It still hashes all 5,146 staged files on disk for site 61 and verifies the HTTP bytes before play, after every pack and again at completion. Redirects, changed final chunks, partial responses and truncated downloads fail. On Node 24 I alternated three old and three new processes (old, new, new, old, old, new), each checking site 61 three times during concurrent browser and build work. Median elapsed time for those three HTTP passes went from 3,730 to 1,857 ms, process CPU time from 1,692 to 789 ms and incremental peak RSS from 277,740 to 84,768 KiB. Those figures apply to HTTP checks alone. Each failed pack can now print its first problem in 132 characters with its flags, including on a rechecked resume.

Local-245 experience stopped on a batch reader that accepted blocks and held items but rejected selectors. The reader now handles all five XP phases with bounded selectors and rejects appended commands. Local-241 valley found both villages and the peaks. The downhill edge of its overview still showed a gap after six retries. Keep the entire default vertical field of view facing uphill and check the sightline before taking the first frame. The pitch tests cover 120 orientations. No frame thresholds or review requirements changed. All 409 tests passed. Six queued packs with 35 distinct targets passed input checks. No new gameplay credit.

## December 15 — Six more targets from the seasons pack

[Local-245 seasons](../scripts/mod_engine/reviews/seasons-local-245.json) completed in 642.7 seconds. Autumn, summer and winter changed the overlay, sensor power and lamp together. Rejoining preserved summer power 6, the snow-covered slab and a naturally accumulated snow layer at (9, 220, 6) under persistent oak leaves. The new profiles contained all requested methods. Rechecking all eight claims brings site 61 to **25 verified and 3 partial out of 500**.

The new [computer recipe](../scripts/mod_engine/cases/computer.json) connects crafting to a terminal, redstone output and a saved block entity. Its observer checks exact prompts and typed commands, label responses, server ID, paired lamp states, images and reconnection. Negative tests reject a repeated command, a stale lamp, the wrong block, a changed ID and a missing response. The case passed preflight and 38 focused tests. Live behavior remains to be measured.

## December 15 — Beta 23 enumerates generated pack directories

The original Veinminer enchantment pack was visible to both loaders in local-245. The server could not resolve its enchantment. The game calls Files.find in PathPackResources, and the port's TFiles returned an empty stream. In a local comparison the old site opened files by name, recognized both namespaces and read metadata but missed both enchantments when listing the directory.

TFiles now walks directories lazily in depth-first order. The matcher receives real attributes. A missing root, bad depth and matcher exceptions stay visible. [The traversal and generated pack checks](../scripts/mod_engine/README.md#compare-directory-data-packs-with-the-native-game) now pass. On both sides of site 62, the real game call path matched JDK 25 for nested files, recipes, client resources and the similar neighboring paths. The engine grew by 1,640 bytes to 63,995,594 bytes uncompressed.

Site 62 is `27bac3e95ef8c022f0f9221d15e818898a449c3eed4406f2c2a3e1ccd927f465`. The class check recovered 20,508 engine and 4,711 Mixin classes. Validation covered 413 Node tests, composition, world mods, JVM translation, WebGPU, SIMD and runtime checks. Direct and fiber strict parity each matched all 4,458 existing observations. The first live attempt reached a confirmation screen before world entry. A new run permits only the recognized experimental world prompt. No credit for pack registration or these comparisons.

Shared changes for NEON are confined to TFiles and the release entry. Stage the new engine with the refreshed OIT shader bake as on site 61. No scheduling or rendering changes.

## December 15 — Faster terrain polling and stricter retries

Previously each terrain poll parsed the whole log. A per-log index now checks the old prefix, parses appended records and rebuilds if any earlier line changed. It retains immutable snapshots, including incomplete structures. New pieces can invalidate earlier layouts. Offline reports still reconstruct everything without this cache.

I replayed the slopes (2,771 lines) and skyline (9,519 lines) logs at 96 equally spaced prefixes each. All objects matched the reader from f1d0686 at every prefix. With four polls at each prefix and the order old, new, new, old, the two-run mean process CPU time was 1,182 to 47 ms for slopes and 1,199 to 79.5 ms for skyline. These are parser timings. The browser still waits for generated chunks, server assertions, client delivery and clear images.

Unexpected world prompts now fail at the screen with an image and title. The opt-in experimental prompt still requires the exact title and buttons. In local-252 the game accepted the generated enchantment. The first two single-block controls passed. The third trial cleared the five ores for five durability, left the guard and two stone blocks and showed scattered drops. Only three diamonds were collected, so the attempt failed. The retry checks survival positions and cumulative inventory on the way to each drop, and rejects loose diamonds before or after the trial. All 415 tests passed. No gameplay credit yet.

## December 15 — Beta 24 builds Java method handles from argument lists

Local-249 stopped at world open with a Java RuntimeException caused by a call to an absent JS helper. The list overload of MethodHandles.dropArguments now calls the actual List.toArray method. Both overloads validate positions, nulls, parameter kinds and slot limits. Identity and constant handles retain their signatures. Inserted and bound arguments undergo reference or primitive checks. Positional folds and return filters combine handles with the specified types, including void combiners.

On the initial 16 checks the old implementation agreed with JDK 25 once per mode. The new version agrees on all 41 cases, including negative tests, copied lists, nested operations, wide slots and actual invocations. For a quick check run `node scripts/jdk_parity_selfcheck.mjs --only HandleSuite --both --strict`. Focused runs compile the selected suites and entry points plus shared sources. Full parity still builds every available suite.

The list signature and method name were present in four classes across the CC: Tweaked, Fabric API and Distant Horizons archives, including nested JARs. Their dependency closure covers 402 locked plans. Three more classes in WorldEdit contained the array form. These are candidates for exercising the code path, not a failure count.

Site 63 is `1f9ce08a90c8eeb82c8dff9052f7ef5ab59fdf967c2b1a41ad484adf2bc4144d` with the site 62 engine. Local-253 joined the previously failing computer world. This is still short of functional proof. Strict direct and fiber parity both matched 4,499 observations. The JVM, WebGPU, SIMD, world mods, composition, runtime, Node and packed class checks passed. The two uncompressed JavaScript files grew by 4,375 bytes together. Shared change outside the translator and bridge is the release entry.

## December 15 — Beta 24 mining controls

Distribution `1f9ce08a90c8eeb82c8dff9052f7ef5ab59fdf967c2b1a41ad484adf2bc4144d` has four verified targets and one partial after `local-255-vein`. The hold key was Y. One survival hit per trial produced one, one, five and one diamonds with matching tool damage. The only full vein required both Y and the enchantment. The detached ore survived every hit. All eight before and after images agree with the block checks. The pickup route collected every drop and left no diamond entities. The earlier run with two missing drops remains unsuccessful. The Kotlin standard library ran, but its parent language adapter had zero class definitions. It remains partial.

The plain jump in `local-254-movement` showed only three samples because the observer started after key release. The driver now samples from before Space goes down until landing, independent of command latency. The original peak, crossing, sample count and landing rules still apply. The harness and parity utility tests passed 416/416. A new movement run is required. No shared runtime changes in this checkpoint.

## December 15 — Seven verified on beta 24

`local-257-movement` passed a fresh review on the same distribution as the mining run. A plain jump peaked at 1.252 blocks. The fence stopped ordinary forward movement at Z 8.075. Pressing Space reached 1.538 and crossed at 1.500. With the inventory open the player moved from Z 7.5 to 12.7 and stayed there on close. Assigning J changed Crawl from unbound to a working control. Standing stopped short, crawling reached Z 10.7 inside the tunnel and eye height returned from 0.50 to 1.62 on standing again. Client and server agreed on all 12 stops. InvMove, Jump Over Fences and Crawl add three unique targets. Fabric API was also present in the mining run. Cloth Config received partial credit only. Seven verified and two partial leave 488 more required for 495.

The new first-join test checks equipment slots on both sides, food consumption and exact inventory after a restart. An optional merchant check requires the same live villager to keep a server-confirmed custom name across a completed trade and reload. Both have independent evidence checks. Terminal waits now use separate limits for boot and shell commands and keep the last readable display on error. These driver changes add no compatibility credit on their own and do not affect NEON's runtime files.

## December 15 — Beta 24 trading and orb persistence

The same beta 24 site now has 17 verified, two partial and 478 still required. The nine reviews for `local-258-settlement` and four for `local-253-experience` added ten unique passes. Both packets passed digest validation and had zero missing action checks. No verdict from a different distribution contributes.

- The first survival inventory held a sword, nine bread, leather boots and a shield. Eating raised food from 10 to 15. The second join showed eight bread and the same gear. The only test grant before this check was a stick.
- The oceanographer Colton kept his UUID and assigned name. A reroll made fish food available. The trading post took four emeralds and gave one fish food. On the next join the offer had one use, the merchant had two XP and the result was still in the inventory. The post used an empty payment slot.
- A two-point orb and a three-point orb became a single five-point entity. It kept its UUID over a save, disappeared on pickup and gave the player exactly five XP. The pickup overlay displayed a green orb with “5x Experience Orb”. The sampled configuration holder is the one the renderer reads.
- `local-253-computer` failed at a blank terminal after the computer had been crafted and placed. No terminal credit. The server bridge and Java waits are under separate investigation.

## December 15 — Complete exploration pack on beta 24

`local-254-exploration` verified twelve targets, ten new on this distribution. That brings beta 24 to 27 verified and two partial, with 468 more needed. The first movement failure remains in the attempt history.

The biome filter narrowed 136 choices to Orchard. The compass point (26, 82) and later locate point (42, 82) were in separate Orchard chunks. A sprout at (40, 65, 88) matched on both sides. The structure filter narrowed 52 choices to Village Plains and the compass point (16, 400) matched the located village. Both 25-sample terrain grids were complete. The overview and close view showed a well, paths, crops, buildings and torches. The JEI recipe showed three wheat producing bread. Three lapis persisted through a backpack save and withdrawal. The player travelled both directions between named waystones across another reload.

Bridge and translator work continues on a separate candidate. A merge analysis against `origin/main` at `7852f0e` reported no conflicts. No remote branch was merged.

## December 15 — Six more unique gameplay passes from the farm

All ten targets in `local-253-farm` passed review on beta 24. The distribution now has 33 verified, two partial and 462 more required. The farm and exploration reviews refer to the same site digest as the two earlier trading and orb reviews.

The station reload retained three wheat and one gold ingot. Two adult cows consumed two wheat and produced a calf. A piglin used the other station, which paid one fire charge. The player withdrew both payouts. Four slab trials recovered one slab at a time while leaving the other half intact on the first hit. Eight wheat plants changed from age seven to zero, one stayed at age three and the inventory gained eight wheat. Crouching broke one log at one durability. Standing broke six logs at six durability. There were no missing action checks in the packet.

## December 15 — Server worker ticks and Java conditions in beta 25

The server worker can now resume a suspended Java thread on the next server tick, including ticks with no mod listeners. It no longer waits for a counter advanced only by the client. The scheduler returns to the idle path when work finishes. Reentrant locks track the logical Java thread, and a condition wait releases and reacquires all holds. Signal, timeout, interruption and cleanup use the same cooperative queue. This does not supply native parallelism or a strict fairness guarantee.

The new condition suite passed all 18 comparisons against JDK 25. All 4,517 comparisons passed separately in direct and fiber execution on staged distribution `c3f2901eaf4eb0e73651a3e31892b41b2d7e70dce078cdf2ab615a42a751cece`. The translator and bridge grew by 4,183 and 609 raw bytes. The server bridge suite passed 24 checks. The translator self-check passed with its original 15-second limit after reducing competing work. Compiling all three isolated fixture jars in one javac invocation preserved their respective contents and cut one measured run from 23.24 to 7.09 seconds.

The live computer trial still timed out on a blank terminal after crafting, placing and opening the computer. No pass. The 33 verified targets on beta 24 remain separate from this distribution.

## December 15 — Faster runtime stress checks

The eight Java 21 test JARs in `scripts/jvm_torture_selfcheck.py` now use one JDK 25 compiler invocation instead of sixteen. Each source package must belong to one fixture. The packager excludes support classes and rejects missing entrypoints. All 51 entries matched the original filenames, order and uncompressed SHA-256 values across the eight archives. ZIP modification times are outside that comparison.

The previous suite took 173.46 seconds of wall time and 50.80 seconds of CPU time on the four-core worker. The batched run with `--strict` took 38.07 and 10.56 seconds respectively. All 28 checks passed, including the thousand-method checksum and fifty load and unload cycles. Live browsers shared the worker, so timing varies with concurrent load.

## December 15 — Java atomic field updates in beta 26

The staged build is `fd8ea23306fc3176149209b87876520c99427ff3ab10de89431c8460a142c087`. The three atomic field updater types share guarded access to the original field. Unary and binary updates retry after an intervening write. Reference fields retain their declared type, and long fields support both decrement operations. This reduced the raw translator by 1,628 bytes to 4,303,582.

In both direct and fiber execution the focused JDK 25 comparison improved from 4/33 to 33/33. The full strict suite matched 4,550/4,550 on both paths. The translator, class packs, 28 strict stress checks, 428 Node tests, patch composition, world mods, WebGPU, SIMD and runtime checks passed. The parity compiler now uses one javac process and avoids expensive optimizing compilation of javac itself on HotSpot. All 180 emitted test class files matched by path and SHA-256. The observed compilation CPU cost fell from 30.84 seconds to 16.83 seconds. Each reference program still runs in its own JVM under the normal settings.

An isolated replay with original scheduler classes completed two submitted tasks instead of zero. The bundled Lua implementation evaluated a loop and compiled its BIOS. Neither experiment counts as gameplay. A live test still needs a working computer, terminal interaction and confirmation of saved state after reopening the world.

## December 15 — Recover a stalled canvas read without reusing an image

Local-253 Kitchen reopened its world but timed out on the subsequent canvas read. The inventory checks after rejoining never ran. The run remains failed. With both capture options enabled, a timed-out read now records the screenshot name in `canvasTimeouts` and starts a new compositor stream. It needs two increasing frame timestamps after the timeout. Blank replies, stale or repeated frames, browser errors and an exhausted retry still fail. This path cannot fall back to a static direct capture. All 431 Node tests passed.

## December 15 — Outfitter on beta 26

Distribution `fd8ea23306fc3176149209b87876520c99427ff3ab10de89431c8460a142c087` has 22 verified and five partial targets from [local-261 Outfitter](../scripts/mod_engine/reviews/outfitter-local-261.json). It needs 473 more verified targets. Totals from earlier builds stay separate.

The player equipped the crafted bone helmet and three other pieces. Armor rose from zero to 21 and survived rejoining. Garlic also persisted through the same save. It took three fertilizer applications and yielded two garlic on harvest. Nether wart took four and yielded one. The server agreed with both pickups. This run captured the Speed II HUD unobstructed, including the one-minute overlay, the decreasing duration bar and the cleared control. The inventory overlay, mining tooltip and three configuration or update cases still lack full evidence.

The separate computer run started the server worker but the terminal stayed blank. Isolated task and Lua tests do not resolve that failure.

## December 15 — Batch generated container reads

A terrain run reached all four locations and timed out waiting for the generated crafter's block data. Its reply arrived after 37.8 seconds, beyond the 30-second limit. It remains unverified. The new reader sends the full data request and both slot counts together after confirming the block on both sides. This reduces three command submissions to one for this container. It still requires an intact data response for the exact coordinates within 30 seconds and separately audited slot replies. Other groups can include up to eight distinct slots per block. Tests cover misplaced, truncated, duplicated, late and missing replies. The live terrain replay is pending.

## December 15 — Failure diagnostics for worker tasks

When a server play profile is active, an interaction exception now records queue counts and the last five translated frames of up to twelve worker threads. This takes one bounded, read-only request to the same server session. An unavailable session is recorded separately from an empty queue. The report contains class names, methods, instruction positions and scheduling state. It omits arguments, locals and error messages. The original error and all acceptance checks are unchanged.

## December 15 — Living display regression

Local-265 Keepsakes on beta 26 completed the handbook, instrument, survival display and deer interactions. The display UUID, worn acorn cap, persistence and retrieval agreed across server and client. **No targets credited.** The server reported four serialization failures when reading or saving the empty stand. In this locked build, `HatDisplay.addAdditionalSaveData` passes slot zero to a list using `ItemStack.CODEC` even when empty. The codec rejects zero air with both count and item errors. Preserve that validation and the empty-slot tests. The stand is in the dedicated regression group. Independent handbook, instrument and animal checks still require a fresh run.

## December 15 — Survival controls and failed landings

The recovery driver checks normal and crouched use of a damaged enchanted tool, storage-only totem activation, a fall below bedrock, return above build height and the saved state. The optional observer now records server health from the post-damage event so regeneration cannot obscure the immediate result. Two builds of probe 1.15 produced SHA-256 `b9f3e3000a267476d89cb4c9c60d6be027ad6947b11b2be932621a64695783a9`.

Local-264 on beta 26 saw pickaxe damage 10 → 6 and XP 5 → 3. The totem stayed in storage through six damage, leaving 14 health. A hit of 40 consumed it and left one health. Later, the server observed Y = -90 then 384 but the player died on landing. In local-260 the player survived but the predicted client fall went below -128. Local-263 missed the immediate single-health observation. None qualify. Keep the high drop as a separate regression even when testing the shorter approach to the void.

## December 15 — Compact station audits

The action inspector now rechecks every station under `--brief`, including screen, position, payment, retained items, visitor exchanges, cursor counts, each inventory receipt, the empty block and capture coverage. The compact view keeps totals and the first gap. Full rows include quantities and slots. Replaying eight archived reports checked 28 stations without gaps. Negative tests detect a duplicated slot, missing half of a 128-item withdrawal, excessive stack sizes, wrong damage, stale menu state and missing images. These checks add no target verdicts.

## December 15 — Observe the moving-animal camera within one browser request

Local-264 Kitchen failed during the second swimming axolotl's name-tag check. The server acknowledged the camera teleport, but the driver timed out waiting to see that position on the client. Aiming now sends the command, checks the position on animation frames and observes the target in one browser request. A new test reproduces a one-frame arrival. The original 0.06-block tolerance, 20-second arrival bound, fresh-frame requirement and UUID and renderer checks remain. All 24 focused tests passed. The live replay remains pending.

## December 15 — Enforce action completeness during collection and review

Both the collector and strict review now audit the declared recipe, entity, station, starter, named trade, recovery and existing action records against their screenshots. A review with missing observations cannot pass merely because the program exited normally. The check runs once per shared evidence file. All 121 archived batch identities agreed with their plans. Among reports that reached a successful exit, the inspector found 100 complete recipes, 34 animal records and 28 station records.

Five older runs lack all the harvest captures required today. They are local-187 Harvest, local-191 Harvest, local-196 Field, local-196 Harvest and local-231 Field. The old reports remain untouched. A strict audit now rejects those claims. Beta 26 still has 22 verified targets after the stricter check. The low-platform recovery trial also died on landing after a high return, so both trajectories remain failed.

## December 15 — Emporium on beta 26

Local-261 Emporium completed 19 survival crafts in one world. The client showed the connected glass seam disappearing and returning, a working trapdoor and door, and the placed blocks shown in the review. A shared reload retained the enchanted repaired shovel, four planks ready to collect, an iron pickaxe repair from 180 to 118 damage, and 128 quartz which split into two player stacks. After cycling the Oceanographer's offers, three emeralds paid for one sea pickle at the post. The same villager retained one use and one XP. Both registry snapshots agreed on all 222,883 block states.

The evidence audit verified 25 of 27 targets. Ecologics still needs a biome and creature test. Macaw's Windows rendered the crafted window but the archive has two missing texture references. Together with Outfitter on the identical site, beta 26 now has **44 unique verified targets of 500**. It needs 451 more to reach 495. No earlier build contributes to that total.

## December 15 — Terrain on beta 26

Local-265 Terrain verified all five targets. Forested Highlands loaded at the shore, the compass kept X 13 and Z 8 through a reload and the terrain showed the server-confirmed surface water. The ruin matched 12 of 12 samples. The ocean village escort matched 64 of 64, and the forest meeting point matched 13 of 15. Initial screenshots at the ruin and ocean village showed missing terrain. Both recovered with two consecutive complete frames at the requested coordinates. The paired close views and server checks passed. A crafter at 137, -1, 151 held two iron chains in each of the two declared slots, and the separate wall-mounted compass survived a save and rejoin.

The strict audit now gives beta 26 **49 verified targets of 500** from 56 with reviews. Another 446 are required to reach 495 on this distribution. The incomplete movement run captured only two samples during the control jump and received no credit.

## December 15 — Resume server tasks inside modded worlds on beta 27

A mod engine worker sends an empty legacy server pack to avoid loading the mods twice. As a result neither of the legacy tick paths ran after the worker created a Java thread. WebWorkerServer now binds one callback to the server's own runtime at construction. On running ticks the callback checks for queued work, then uses the existing 0.75 or 1.5 ms background slice. A vanilla worker binds no callback. The game remains responsible for Fabric tick events.

Local-266 Computer reached the Lua startup script on the integrated server. The previous test only reached the worker launch. This one generated the file handler methods and failed on a missing readAll field in Lua. The terminal never booted. The worker returned to WAITING and the harness rejected the run. No Computer targets verified.

Beta 27 site `ff13f21a9b3696014d21153094dfaa195392a01f82a070695e6fa80eec908173` linked and passed package, runtime, collection, compiler, Unicode, patch, world mod, translator, WebGPU and SIMD checks. The bridge passed 28 checks including yielding without either legacy dispatcher, then going idle. Direct and fiber each matched all 4,550 strict JDK comparisons. All 452 harness tests passed before the subsequent movement observer change. The WebAssembly module grew by 711 bytes.

The only shared server file changed here is WebWorkerServer.java. Preserve NEON's startup and scheduling changes when integrating the callback. It is separate from the earlier modded prewarm guard.

## December 15 — Outfitter and Flight on beta 27

Local-269 Outfitter verified 22 of 27. The armor rating reached 21 and survived reconnect. Seven bone meal uses ripened the wart. The two harvests returned one wart and three garlic with both ages reset to zero. Speed II fell from 2,392 ticks to 1,778 and its timer and duration bar disappeared in the cleared control. Five targets retain partial status for missing settings or independent visual evidence.

Local-266 Flight verified three of three with a separate fall trial in survival. A server trace showed Y -96 followed by Y 384, both over the same column. Two positive persistent data replies during flight were bracketed by negative controls. The player landed on the restored platform with regeneration off and one health point, then rejoined there alive. Previously failed combinations that included the other rescue mods still need investigation.

The site audit counts **24 unique verified targets of 500** from 29 with reviews. This excludes the duplicate Fabric API result. Beta 27 needs 471 more to reach 495.

## December 15 — Configuration on beta 27

All three targets passed local-266 Config. The action bar option went from true to false, the file recorded false and the screen still showed false after a full page reload. The world retained its favorite star, tooltip and identical 32-byte data. BetterDays advanced daytime by 212 over 106 client ticks and by 160 over 80 server ticks. Shader warmup finished on both loads with no shader errors.

A previous server shutdown on beta 26 exceeded the loop guard while lighting work remained. This run completed shutdown, restored the world and reconnected. The loop guard is unchanged and the earlier failure is unresolved. Beta 27 now has **27 verified targets of 500**, with 468 needed to reach 495.

## December 15 — Java dispatch and generic method arguments on beta 28

An isolated test with the locked Java classes reproduced the missing Lua file operation. Two strings had the same bytes and hash but compared unequal on a background thread. The interpreter had dropped the class named by the bytecode. It reached the identity comparison inherited from Object instead of a private overload. The compiled path and method references also picked the wrong implementation for private methods shadowed by a subclass or an implementing class.

Virtual calls and method references now share lookup logic with the declared owner, interface kind and caller for access checks. Owner-specific cache entries distinguish same-named private interface methods. The new Java comparisons improved from 12/15 direct and 6/15 on fibers to 15/15 in both.

Guava type tokens now resolve variables by their declaring class and name, including nested arguments, superclasses, interfaces, bounds and arrays. The resolver builds the binding map on first use. Guava comparisons improved from 64/75 to 75/75 on both paths. With both fixes the isolated interpreter listed all five file functions, read a line and the remaining bytes, sought to position seven, read two bytes, and closed the handles. These diagnostics provide no gameplay credit.

Beta 28 uses the same WebAssembly code as beta 27. Site `405cc6bbfcd744b07e55ceeb10573caf26467df435645404279a5dfaad2f8274` passed 4,578/4,578 strict checks in both modes. The 28 bridge checks, 454 harness tests, patch composition, translator, GPU, SIMD, world mod, runtime, package and class table checks passed. Both scripts together grew by 1,753 bytes or 736 bytes with separate level-nine gzip. Shared files changed here are the JavaScript translator, bridge and release feed.

## December 15 — Hotkeys and tool inputs

Local-269 View verified four targets. Z narrowed the measured view from 70 degrees to 17.575 and release restored 70. G conflicted with Quick Actions. The player changed only the brightness binding to J, turned gamma from 0.5 to 15 and then restored 0.5. Both controls showed the same target wall. The sample lacked an isolated Konkrete action, so it remains partial. Beta 27 now has **30 verified targets of 500**.

In local-269 Tools the first two mode changes reached both client and server. The third client change timed out. The item uses tick polling with a separate long-hold action. The driver now releases the key after observing a client tick instead of using a fixed 75 ms. The client stack and server must still independently confirm every mode before the next press. A timeout or mismatch stops the trial without retrying the key. The failed run receives no credit.

## December 15 — Movement on beta 27 and the first beta 28 computer run

The beta 27 movement pack `local-270-movement` recorded all 12 server stops. Inventory movement advanced 5.2 blocks. The flat jump peaked at 1.252 blocks over the floor. Forward alone stopped at the fence and the 1.538-block jump cleared it. Rebinding crawl to J allowed entry under the low ceiling, then the player stood upright beyond it. Both jumps used the full tick trace. Four targets passed and Cloth Config stayed partial. Beta 27 now has 33 unique passes across 39 reviewed targets.

For scope estimates only, the 203,896 locked classes include private interface calls in 17 target archives, private overloads of `equals` called from four, and three direct calls to Guava `TypeToken.resolveType` in one archive. The lock also includes direct calls to `Thread.start` in 85 target archives. Static references establish retest priorities only.

The first beta 28 `local-271-computer` run generated the file handle wrappers without the previous nil `readAll` error. The worker then hit the mod's own "Too long without yielding" timeout 18.5 seconds after starting. No credit for boot, program execution or the pack. Keep the real timeout in place when measuring translated thread throughput.

## December 15 — Tools on beta 28 and a mixed livestock pack

[Local 273 tools](../scripts/mod_engine/reviews/tools-local-273.json) completed on beta 28. Both crafts moved from their actual storage slots. A control swing opened one hole, the hammer cleared the entire nine-block plane and the area wand consumed nine of twelve planks while adding the second plane. Three tick-spanning V presses selected modes 1, 2 and 3 on both sides. The client rendered the area preview and the server ran the corresponding placement code. The hammer, wand and Fabric API passed. Cloth Config remains partial.

Local 271 pasture used a real world save and restored the same released chicken and minecart. The grass hit, sheep response and cow control matched the planned observations. The chosen flute melody, playback flag and timing were present on the server. The subsequent deer test could not aim past the chicken at the target floor. The entire run remains failed. The next run keeps the cart and chicken on a separate platform so they remain available after the save. See [the pasture command](../scripts/mod_engine/GAMEPLAY.md#check-passengers-and-herd-reactions).

Orchard 272 failed after the trunk and leaves were cleared. At the expected sapling both ends reported air. The locked mod requires a matching sapling item within two seconds. Investigate drop timing and chance before attributing this failure to the engine. No change to the sapling requirement.

## December 15 — Audit all tool planes and repeat movement on beta 28

The action audit now checks every tool scenario against its recipe destination, declared control, ordered modes, target face, material counts, images and both sides of each plane. The ten planes in the standard tool pack require 90 individual block comparisons. The compact summary retains gap counts and the first missing observation. Full samples remain archived. The audit found no gaps in local 174 or 273 and rejected incomplete wand observations from local 269. Negative tests include deleting trials or images, swapping modes, missing an edge cell and changing only one server reply.

[Movement 273](../scripts/mod_engine/reviews/movement-local-273.json) confirmed the binding change, all twelve server stops and both complete jumps on beta 28. The crawl request reached the server. Inventory movement advanced 5.2 blocks. The two measured peaks were 1.252 and 1.538 blocks. The same site now has six unique passes and one partial across these two reviewed packs.

## December 15 — Joinery and configuration on beta 28

[Joinery 272](../scripts/mod_engine/reviews/joinery-local-272.json) passed 13 of 15 target reviews. All three diagonal pairs connected, rendered and separated. The two doors changed together and reset. The four slab trials recovered both halves each. The glass and flower pot crafts matched, and six named animals kept their identities through a save and rejoin. The Graveyard and Mutant Monsters remain partial because the test covered a subset of their gameplay.

[Configuration 273](../scripts/mod_engine/reviews/config-local-273.json) passed all three targets with zero shader, worker or loop failures. A fresh page retained the edited toggle and the favorite with matching 32-byte records. Following one client correction, 294 daylight units over 147 ticks agreed with the server's independent 400 over 200. Beta 28 has 21 verified and three partial targets after 24 unique reviews.

For new pairs, the driver checks each transition in one client snapshot including loaded chunks, both registry IDs and the two exact properties. Each side keeps its own server condition and reply. The compact audit checks the entire sequence, placements and costs, targets, removals, images and new response records. Both prior reviews with eight archived pairs matched the state audit. The added server reply records apply to fresh trials. The same callback still refuses stale properties and an unsuccessful response on either side.

## December 15 — Separate trade proceeds from shared drawer checks

Local 271 kitchen reached the rejoined merchant, animals and terminal, then failed before drawer withdrawal. Nine ropes had bought one emerald from the chef. The drawer had previously stored three emeralds and its exact check required none in the inventory. No credit for this run. The next trial picks the drawer item before entering the world from stacks absent from all possible offers. The purchased item stays in the player's possession. Initial, deposit, reload and withdrawal totals remain exact.

The new storage driver sends one independent read group per inventory snapshot. For a terminal this replaces six sequential server requests and three client block reads with one group and one simultaneous client sample. Four snapshots still require all 24 server replies. The drawer still reads its independent server block data on every transfer. The compact audit validates the position, menu, cursor, contents and post-reload counts, with reserve rules when requested. All five historical drawer and terminal observations matched across three locally available complete reports. The new groups have unit coverage and await a fresh gameplay run.

## Survival recovery and season controls on beta 28

The verified total on the `405cc6bb` distribution is now 29 of 500 across 32 reviewed targets. `local-271-rescue` verified all four targets. The first survival click changed neither damage nor XP. Shift-use repaired the same pickaxe from 10 to 6 damage for two XP. The only totem was in storage. The first hit left it in place at 14 health with no effects. The lethal hit spent it, displayed Postmortal and produced absorption and regeneration. The saved pickaxe, XP and absence of a totem survived rejoining.

All eight targets in `local-272-seasons` passed. The HUD and server showed autumn, summer and winter in order. Sensor power was 0, 6 and 0, with the lit summer lamp retained across a reconnect. Snow accumulated under a three-block air gap below persistent oak leaves at (13, 220, 9) after a 100-column empty check. Two item uses also produced a snow-covered slab. Both surfaces remained visible after separate reloads. The log contains 147 season updates, eight shared config deliveries, four config files and four pairs of cosmetic packets. These results share dependencies with prior reviews. Counts use distinct corpus targets on one payload.

## December 15 — Method handle conversion and file paths on beta 29

The old bridge retagged a handle without adapting the arguments and result of the target. This lost the distinction between Java booleans and integers at an Object boundary. With the locked script runtime, a false file test became a truthy number. The translated main thread and background thread now both return Boolean false, Boolean true, boxed true, boxed false, numeric zero and numeric one for the six controls. The real BIOS started reading APIs, then its own deadline stopped the run. This is still open. The watchdog and acceptance criteria are unchanged.

The bridge converts each boundary using the original and requested descriptors, rejects impossible conversions before the call and caches the most recent adapter on the handle. Exact invocation checks the call-site signature. The same conversions cover object arguments, invokers and array spreading. Both direct and fiber checks rose from 48/83 to 83/83 on the expanded HandleSuite. There are 63 static references to asType in 21 of 517 locked archives across 20 direct targets and 410 dependency graphs. This measures reach, not the number of affected or verified targets.

Paths without separators needing translation, dot components, duplicate separators or a trailing separator bypass splitting and reduction. A Node comparison against beta 28 matched 228,357 non-directory names under assets and data in the hash-checked corpus. With one quarter relative paths, four passes per measurement and rotated order after warmup, median process CPU per 913,428 lookups went from 1,875 to 287 ms over three measurements. This is a local path benchmark. Full launch still spends substantial time in Mixin and model baking.

Site `d54d430575feef3bfd9d035bca5d105177cebffa1807842a1d16f9fb567f1a36` retains the beta 27 linked WebAssembly. Strict direct and fiber checks each matched 4,620/4,620. All 465 Node tests, 28 bridge checks, JVM, class table and pack, patch composition, runtime, world mods, WebGPU, SIMD and release metadata checks passed. The shared translator and bridge grew by 2,592 bytes in total, or 819 bytes with separate level-nine gzip. The release feed is the other shared edit. Main remains at `7852f0e`. The new payload starts without gameplay credit.

The beta 28 `local-271-flight` return was followed by a fatal landing. The marker was present twice, the player crossed below the world and returned at Y 384, but server health was zero on landing. The earlier half-heart landing on beta 27 does not establish support here.

## December 15 — Merchant and mining controls on beta 28

The same `405cc6bb` tree now has 37 unique verified targets across 41 reviewed. All nine targets in `local-272-settlement` passed. The starting kit included nine bread, a wooden sword, boots and a shield. Eating one loaf changed hunger from 13 to 18 and eight loaves remained after rejoin. Granville adopted the oceanographer profession. One reroll replaced the sea pickle and fish food offers. Five emeralds bought a water bucket through the separate trading post. The same UUID, name, profession, five XP, one use, zero remaining emeralds and bucket survived the second reload.

In `local-271-vein` four survival trials collected 1, 1, 5 and 1 diamonds. Every trial used one hit. Holding Y with the enchanted tool removed exactly five connected ores, cost five durability and left the detached ore alone. Releasing Y restored single-block mining. Four targets passed. Fabric Language Kotlin stays partial. Its nested standard library defined 209 client and 227 server classes and executed sequences and continuations, but its outer language adapter had no loaded classes.

## December 15 — Exploration, farm and experience on beta 28

After rechecking the evidence against the same staged files, the `405cc6bb` campaign has 52 verified targets and four partials among 56 reviewed. The following pack counts overlap.

- All 12 passed in `local-273-exploration`. Orchard and Shrubland each returned 25 terrain samples with zero pending. Both sides agreed on a modded sprout at (24, 64, 72). The structure compass, server locator and a 152-piece plains village start agreed at (16, 400). Overview and close images showed paths, crops, the well and villagers. The backpack retained three lapis, JEI displayed bread from three wheat and both named waystones supported travel across a restart.
- All ten passed in `local-272-farm`. One crouched cut and one ordinary cut produced one and six logs with corresponding durability costs. The wheat count rose from one to nine. Four slab trials recovered each half separately. The saved trough produced a calf and one remaining wheat. The saved bartering station exchanged one ingot for a fire charge.
- All four passed in `local-271-experience`. Two XP and three XP combined into one five-point orb. The UUID survived reload. Collection cleared the cell, raised XP to five with progress 5/7 and produced a visible pickup notice for five XP.

## December 15 — Faster profile verification

The recording reader now validates the parent links and walks the call tree once when both timing and proof are requested. Indexed arrays handle densely numbered Chrome nodes. Sparse identifiers use a bounded map. The two measurements keep separate counters and recursion checks. Time gaps, reversed timestamps, labels and the selection of the top timing entries cannot affect raw proof counts. A source and line label cache lasts for one recording only. Missing children, cycles, duplicate nodes, duplicate parents and malformed identifiers still fail the audit.

Compared the prior and current readers in alternating order on the same decoded inputs from exploration 273, experience 271, farm 272, tank 211 and emporium 212. Twenty recordings, including four split recordings, contained 1,106,460 nodes and 828,189 samples. Ordered method counts and all timing outputs matched on every replay. Summing the median of three Node process CPU measurements per recording gave 9,210 ms before and 3,104 ms after. This excludes file IO, JSON decoding, checksums and game execution. On the 180,718-node exploration interaction profile alone the median fell from 1,792 to 620 ms.

The 500-row beta 28 report with 56 reviewed targets was byte-identical after full site and evidence revalidation, SHA-256 `f61430ff8f35bbc8cc11f7cde9b7b348ab9e790b740049647313153464e96e33`. All 45 focused tests passed, including comparison with an independent parent walk on 35 shuffled forests.

## December 15 — Declared language adapters on beta 30

The engine loader previously bypassed adapters whose keys started with a particular language name. It now instantiates the declared provider, invokes its Java create method and keeps the per-entry and requested-type cache. The engine reports absent and broken providers. Seven locked manifests request the Kotlin provider in 18 entrypoint declarations.

The real Kotlin adapter needs MethodHandleProxies for method references. The bridge now adapts all overloads of one abstract method name, preserves interface defaults, distinguishes wrapper instances from ordinary lambdas and exposes the original target and interface. Method handles propagate exceptions from reflected methods and constructors without the extra reflection wrapper. A proxy preserves declared and unchecked failures and wraps undeclared checked exceptions. The expanded differential suite went from 85/107 to 107/107, then matched three more explicit exception tests for 110/110 in both modes.

An isolated comparison used the original locked language adapter with its nested reflection and standard libraries and a separate Kotlin fixture. A class, singleton, property and method callback contributed 1, 10, 1,000 and 100. With the real adapter enabled, the last case initially failed with a missing proxy result. The JVM and staged engine loader now both reach 1,111. The staged runtime also confirmed the provider's parsed Java class was loaded. This loader check runs without a game or Mixin pack and awards no gameplay credit.

Site `8aa26187855d6428341cbd6db60a8782750347297b067ddc1b9f3b215e36c879` uses the same linked WebAssembly as beta 29. Both strict modes matched 4,647/4,647. The 469 Node tests, 28 bridge checks, translator, class packs, table, world mods, runtime, patch composition, SIMD, WebGPU and version checks passed. The shared JavaScript translator shrank by 301 bytes. The bridge grew by 2,796 bytes for a combined increase of 739 bytes after separate level-nine gzip. The release feed was updated. No engine Java or worker scheduling changes.

## Beta 28 outfitters and survival inventory tests

The unchanged beta 28 site reached 69 distinct verified targets among 77 reviewed. The 27-target `local-272-outfitter` run supported 22. The player equipped a crafted helmet, changed armor from 0 to 21 and kept it across the shared save. With random ticks off, three applications of bone meal matured the nether wart and two matured garlic. Empty-hand harvest collected one wart and two garlic. The five remaining targets still lack a demonstrated setting, tooltip feature or persistent overlay.

The new workshop case checks the vanilla grindstone preview before the book changes the recipe, all cursor and slot transitions, the exact XP charge and both saved items. Its optional inventory test follows one stack through a right-click deposit, reload and withdrawal. The observer reads the actual container component. Tests reject stale cargo, duplication, lost tool damage, wrong level costs, missing images and incomplete server replies. These cases need live evidence before credit. No game code changed.

## Browser observation cost and accuracy

On beta 28, `local-273-terrain` reached the ocean village and produced two clear overview frames. The second took 120,383 ms from the start, beyond the 120,000 ms budget. The visit failed. After two flagged images the observer had inspected the edge and returned to the original pose. That turn cannot earn credit. This run stays failed.

A subsequent change measures each captured canvas JPEG in the same inspector request and charges slow frames against the retry delay. Compositor fallbacks still require fresh measurements of the saved frame. The deadline and two consecutive clear frames after a gap are unchanged. In Chromium, alternating the two paths on 15 terrain images produced identical JPEGs and tile and pixel measurements. Measurement and capture requests fell from 30 to 15 and outbound serialized request bytes from 4,636,021 to 80,204. Elapsed time was 8.62 vs 8.23 seconds in this replay. The byte reduction does not predict full pack speed.

`local-274-kitchen` lost sight of the precise camera arrival beside the second swimming animal. The server had acknowledged the teleport. No reload credit. The driver now allows at most two repeat positioning commands within the same 20 seconds, only for a nearby player. It records exact arrivals and checks all four swimmer hits against the UUID, position and tick. No animal is moved by these commands. The shared release and engine are unchanged.

## Beta 28 pasture

The unchanged site reached 74 verified targets among 82 reviewed. `local-274-pasture` demonstrated nine of ten. The rider and cart separated only on crouched use and were still separate after reopening. A sheep lost one health point through intact short grass. Another sheep acquired the same attacker, stayed unharmed and moved 2.51 blocks. The cow control did neither. The player also crafted the adventure guide and flute. The server handled a requested song, held-item playback state agreed at tick 1744 and the client ran the playback progress code. The browser was muted. A named deer walked, animated and retained its UUID on a second reload. Cloth Config is partial here because no setting was edited. The report retains failures and incomplete reviews separately.

## Superflat spawn tests

An independent recheck of the first 20 completed beta 28 packs covered 104 attempted targets, seven failed runs, 570 screenshots and 71 profiles. The reviewed count stayed at 74 verified and eight partial. A pack failure remains visible even if some members worked elsewhere on the site. The new habitat trial tests a survival egg interaction with an adult, a blocked spawn and a successful control on the same floor. Its observations must agree after saving. The harness and input plan are tested. No live habitat verdict yet.

## Orchard and first 77 on one build

The unchanged beta 28 campaign now has 77 verified targets out of 500, from 85 reviewed. The target remains 495, leaving 418. `local-274-orchard` passed all eight targets. A diamond hoe right-click reset the center wheat to age zero. Seven mature neighbors and one immature corner retained their ages. Standing and crouched axe inputs took one and six logs respectively, with matching damage and a new sapling after the crouched cut. The pickup HUD showed the wheat, two seeds and separate log counts.

Rechecking the earlier `local-245-orchard` recording exposed an incorrect description of an empty hand. Its server pose records show a diamond hoe. I corrected the wording and ran full evidence verification for that review. Its eight verdicts are unchanged and belong to the earlier site only.

## Less waiting between crafting inputs

The 19 town recipes contain 96 ingredients. The former successful path had 95 setup and count requests plus 384 separate pointer-release and inventory observations. The revised test exercises 22 setup and count requests and 211 observations. It still requires all 192 pickup and deposit clicks and their individual hover checks. These counts cover the successful setup and transition path only. They exclude retries, mouse input, crafting results and world actions.

The driver now sends setup commands with the ingredient predicates. The ninth ingredient pushes the output count into its own request. Each move after the first waits for the preceding inventory state and pointer release together. The packet retains actual cursor, grid and source stack values at every step for independent reconstruction. Script tests reject dropped or reordered steps, missed clicks and inventory drift. Field timing and gameplay still require the new driver on a real pack.

## Selecting close views in narrow rooms

The fortified village in `local-273-skyline` had a wall at the camera edge. Its connected uniform area exceeded the rejection limit, so the detail observation failed. The revised driver surveys more open columns from the same checked template pieces before taking the first close-up. It retains the original focus, coverage requirements, image thresholds and deadlines. Every additional selected block requires independent server, client and renderer checks. There is no second choice after a rejected image.

Across 33 previous close-ups the new candidate list retained all 234 originally confirmed columns, including every previously selected subject, with 602 more client matches available for checks. This is a candidate comparison only. No historical verdict changed.

## Market and workshop results

Beta 28 reached **94 of 500** on one distribution. The site 67 audit through local-272-emporium covers 122 attempted targets, 104 reviewed, 699 screenshots and 81 profiles. Seven of the 22 completed packs failed. The market pack verified 25 of its 27 targets, adding 17 distinct passes. The player exchanged eight kelp for two emeralds. The same merchant retained the used offer and its experience on rejoin. The Nether Chest returned 128 quartz as two stacks. Infusing Efficiency I reduced the player's level from 30 to 26 and consumed 120 units of fuel. Two absent window textures and the lack of an ecology trial leave two verdicts partial.

Beta 30 has its own count. Local-276-outfitter verified 22 of 27 targets on site 69. The player crafted and wore a bone helmet, reached 21 armor and rejoined with all four slots equipped. Speed II fell from 2,397 to 2,004 ticks. The timer became legible after the toast and disappeared on clearing the effect. Neither batch inherits credit from the other.

## Shaping and adapter input checks

The shaping trial follows one output of the crafting grid through a custom tool menu. It checks the carried component in survival, the contents after a rejoin, the returned stack and both placements against the server. The separate audit requires the same menu and inventory slots, intermediate choices, payment for each neighbor and 13 pictures. The driver suite passed all 488 tests. This trial still needs a live run.

On beta 30, local-275-lens initialized through the declared adapter and entered a world, then reported a binding conflict. The default C key also controls the built-in zoom. The second plan assigns J through the in-game settings. The original attempt stays failed.

## Leaf distance after a survival cut

World Probe 1.16 samples the leaf above a cut in an already cached chunk for at most 40 ticks. The grove trial holds random tick speed at zero. It measures from the first observed distance of seven, rejects missing ticks and checks that the upper persistent leaf and both intact columns survive. Server queries test all nine states, including distance and persistence, in one group before and another after the cut.

Two observer builds matched at SHA-256 `c5a5036d346bcdd375b27e8e34d059f5f35782960d4c0545affa1ca9a5d488c7`. The 26 related tests passed. Rechecking the previous 22 beta 28 packs retained 94 verified targets. Six new pack plans validated their inputs, including the grove. The new decay case has no verdict yet.

## First artisan run and the skyline survey

Local-275-artisan verified all five targets on beta 30. The single-site count rose to 24. An unmodified grindstone result was a pickaxe. Adding a book presented a transfer for ten levels. Payment, the book with Unbreaking I, the tool with 17 damage and three shards inside a shulker box survived rejoining. The player retrieved all three shards without placing the box.

Local-273-skyline on beta 28 failed four image checks across three locations. At the campsite the camera looked down from 16 above the floor but only ten above the roof. Flat terrain with a matched raised structure now gets a centered overhead candidate with room above the roof. The camera uses the original margin and clearance checks, and the independent detail view remains mandatory when available. No frame limit, pixel threshold or retry requirement changed. The rule proposed a different view at three of 27 recorded sites. Fifty surface and template tests passed. The failed pack receives no credit.

## One audit for pack and campaign reports

The campaign command can require several specific pack reviews and emit their full per-pack reports using the same validation as the site tally. It also rechecks each completed attempt, requires a decision for every scheduled target and compares the raw packet against the review before publishing. A partial decision remains partial. No trusted cache persists between commands.

An alternating six-run comparison on beta 30 used a fixed review directory containing local-275-artisan and local-276-outfitter. The two individual 500-row reports and the combined 500-row campaign matched byte for byte in every comparison. Median CPU time fell from 6.057 to 2.221 seconds and median elapsed time from 11.275 to 5.007 seconds under concurrent gameplay load. These are audit measurements only. The 37 related tests passed.

## Mining controls and kitchen persistence

The first five completed beta 30 packs cover 50 attempted targets with 155 images and 20 profiles. The audit found 40 verified targets out of 48 reviewed and one failed pack. Beta 28 remains the high mark at 94 on a single build.

Local-275-mining verified seven of eight. A two-point orb and a three-point orb merged into one entity, retained its UUID on reload and paid five XP with a matching HUD notice. The four mining trials yielded one, one, five and one diamonds. The Kotlin library ran during play, but these entrypoints used the default Java declarations. This run leaves the language adapter partial.

Local-276-kitchen verified 16 of 18. A chef accepted nine ropes for an emerald and kept the used offer after rejoining. The drawer held three prismarine crystals and the linked chest held seven amethyst shards. The player collected those and reopened an acacia cabinet in chunk (48,48) with all three lapis after another reload. Placing and removing a second blue carpet changed the rendered border in both directions. Five other cable models and a drawer hopper logged missing particle references. A crafted birch hive did not establish mob behavior or hut generation. Both targets stay partial. Mouse Tweaks runs on the client only.

## Free key selection and climbing comparison

Local-275-athletics exposed a conflict between the requested crawl key and the wand palette. M was the only unoccupied letter. The default J-only trial remains failed. A case may now supply an ordered list. Both the physical driver and independent audit require the first free letter and unchanged unrelated mappings. Rechecking local-269-view and local-273-movement on their own distributions found no evidence gaps.

A new movement case climbs a fixed ladder twice and compares the slide with a level and a downward gaze. It records every client tick, checks the direction, position, acceleration and landing and queries the server at the top and bottom in survival. The 29 input and movement checks passed. The combined retry still needs gameplay evidence.

## December 15 — Painting evidence

Added a three-size survival trial with one shared save cycle. It checks entity geometry, registry variants, UUID-bound server data and recovered items. The optional offline checker loads the exact locked JAR, matches its SHA-256 to the recorded archive and samples the original canvas frames at fixed texel centers. The selected 16×16, 48×16 and 48×48 textures decoded locally. Negative controls reject mirrored, blank and mismatched samples and altered inputs. Gameplay remains uncredited until recorded and reviewed. Changes are confined to the harness and documentation.

## December 15 — Landing diagnostics

The combined beta 30 rescue attempt consumed the inventory totem and later returned from below bedrock with two positive flag replies. The player died on landing, so the run earns no credit. The previous server damage observer skipped fatal hits. Optional World Probe 1.17 adds passive incoming damage and continuous descent records after crossing the build limits. Two JDK 25 compilations produced the same SHA-256 `bfa14f9c44f2616ff26154b52a97b6f4d66e2e93cfaec58eb38f7520e8aa0e75`. The flight acceptance tests are unchanged.

## December 15 — Daylight and hillside visibility

The nine-structure beta 28 run reached all nine visits but failed two overviews and one dark detail. It carries no compatibility credit. A replay of 23 recorded camera surveys identified two blocked uphill views with an exposed roof right over the matched floor, exactly the tavern and AdoraBuild failures. Before capture the driver now checks additional uphill positions 11 and 7 blocks higher in these two cases. A fresh browser run must still pass the original image and structure checks. The optional daylight setting requires confirmation on both sides. All 39 camera and batch tests passed.

A separate beta 30 configuration run verified the saved MaLiLib toggle, the Cherished Worlds star after a page reload and the doubled BetterDays clock on both sides. The clock advanced by 212 over 106 client ticks after a correction and by 160 over 80 server ticks. Local-275-config brings beta 30 to 43 verified of 51 reviewed, with 452 more needed. Beta 28 remains at 94 verified.

## December 15 — Rechecked view controls, workstations and trades

Beta 30 reached 65 verified targets among 76 reviewed after deduplication. Local-275-view verified four of five. Holding and releasing the zoom key changed the field of view from 70 to 17.575 degrees and back. One menu rebind moved brightness to J. Two presses changed gamma from 0.5 to 15 and back. Konkrete still lacks an isolated runtime observation.

Local-276-emporium verified 25 of 27. Nineteen crafts, placements and removals completed. Four workstations and the Oceanographer shared one save cycle. The same villager kept two XP, one use of the four emeralds for one diet food exchange and zero uses of the bucket offer. The anvil returned the pickaxe at 118 damage, the infuser retained Efficiency I and the chest yielded 128 quartz. Ecologics still needs a biome and living creature trial and two Macaw’s Windows model references remain missing.

Cross-checking saved offers against the trading notes identified two stale item descriptions in the Forge Config API Port observations. Corrected local-238 to four seagrass for one emerald and local-272 to eight kelp for two emeralds. Both original packets revalidated at 25 of 27. No verdict changed. The local-152 market packet is unavailable here and was excluded from this cross-check.

## December 15 — Merchant receipts in compact checks

The compact audit now reports the exact exchange only after matching the first new offer, inventory, result transfer, full saved trade lists and merchant identity. All 41 related tests passed. Of ten local recordings with original data, nine passed. Local-220-emporium only reversed two offers, so the new market check rejects its reroll. Its historical Trade Cycling review was already partial. A fresh campaign pass over the original beta 30 packets confirmed four emeralds for one diet food and nine rope for one emerald, both with two XP and one use. The total remains 65 of 500. This change affects offline observation and verification only.

## December 15 — Animal portraits and stand editing

Local-276-aquarium on beta 30 confirmed all seven named animals by UUID on both sides of a save. The lucy, black, green and glowxolotl holders matched the saved variants. The moobloom moved 0.68 blocks and the client walk cycle advanced 2.36, but the camera lost the animal in the movement photo. Friends & Foes stays partial. Four of five targets passed. The campaign now has 67 verified among 78 reviewed, with 428 more needed.

New walking trials retain the original motion observation and server comparison. The driver reacquires the same displaced animal, brackets the image with two client hits and asks the server again. A new normal-world pen input will test slime spawning in the same six-archive set used on superflat. The stand trial opens the actual style screen by crouching, toggles arms, tests shovel ownership and reverts the setting after rejoining. These checks have no live credit yet. All 512 Node tests passed. No engine or distribution edits were needed.

## December 15 — Seasonal reloads and controlled leaf decay

Local-276-seasons on beta 30 verified eight targets. Sensor power and the lamp followed 0/off, 6/on, 6/on after reload and 0/off. The HUD tracked all three seasons. The snow-covered slab and the layer that accumulated below the canopy at (3, 220, 7) both survived rejoining.

Local-278-grove verified nine. A survival axe cut an oak log with random ticks disabled. At tick 2899 the unsupported nonpersistent leaf reached distance seven. At 2905 it became air. The persistent leaf above it remained as did both supported trees. The wheat, replanting, durability and pickup checks also passed. The combined campaign reached 77 verified and 88 reviewed on one beta 30 distribution. These two records share dependencies and added ten distinct passes.

## December 15 — Verify adapter startup and distant terrain

The collector, compact comparison and compatibility audit now share a list of six recording phases. A review can require positive startup or world creation samples independently of joining, interaction and server work. The raw profile, translated labels, options, counts and manifest must agree. The 513 Node tests passed.

Local-278-lens on beta 30 used Controls to rebind Zoomify to J. The view moved from 70 degrees to 17.5 while held and back to 70 when released. The startup trace contains 1,088 samples through the declared Kotlin adapter, with the dependent Kotlin callback and delegated configuration reads during gameplay. Three targets verified. YACL remains partial pending a configuration edit through its screen.

Local-277-terrain verified all five targets. The compass kept Forested Highlands at X 14, Z 9 across the reload. The biome search, client column and surface check agreed. A rotated ruin, ocean escort and forest meeting point matched 12 of 12, 64 of 64 and 13 of 15 sampled blocks with six server confirmations per piece. A frame with a compass persisted in the placed library. Both the retries and the final views are retained. A later oak plank placement and break succeeded after travel. Beta 30 reached 83 verified among 95 reviewed on the same distribution.

## December 15 — Configuration and zoom interaction

Added an optional settings step to the existing key trials. It searches the mod list, chooses a single result, opens its configuration, changes a numeric slider, saves, reopens and repeats the original camera measurement with the same key. Both releases must restore the original view. The audit requires the observed zoom factor to match the displayed setting each time. Twenty-three focused tests passed. No new gameplay claim comes from adding this scenario.

## December 15 — Farm replay and key timing

Local-276-farm verified ten targets on beta 30. The station and trough retained their inputs across reload. The adult cows consumed two of three wheat and the calf joined them. The piglin consumed the one gold ingot and the player withdrew a fire charge. The separate crop, tree and slab controls passed, with all 49 requested methods present in the correct phases. This brings the combined result to 88 verified among 100 reviewed.

Local-278-athletics failed at the first tool mode. The mode selector distinguishes a tap from a hold four HUD ticks after it first sees the held key. The old observer could miss early ticks while waiting for Chrome's keydown reply. That run did not record the press length, so the cause remains unconfirmed. The driver now arms the observer before input and records the key, times and ticks for every cycle. It still requires each client stack transition and each independent server check. The follow-up movement case can run independently. All 27 focused tests passed.

## Beta 30 settlement and animal reviews

The byte-identical beta 30 distribution now has **94 verified of 500** across 107 reviewed targets. That matches beta 28's total independently. No results carry between distributions. `local-276-settlement` and `local-278-pasture` supplied all 86 required positive method samples in their reference checks. Raw campaign revalidation gave the packs 9/9 and 8/10 respectively.

- The player ate one of nine starter loaves, raising food from 10 to 15. Eight loaves, boots, sword and shield returned. Sonny kept his assigned name and oceanographer profession. One reroll changed the offers. Buying diet food through the post consumed four emeralds. One use, two merchant XP and the food persisted.
- Only crouched use released the minecart passenger. The uninjured sheep moved 4.23 blocks after the grass targeting trial while the cow stayed still. The flute retained the selected MIDI and playback state with audio muted. Cloth Config had no settings trial. The deer walked 3.55 blocks and kept its name and UUID, but the camera missed the moving subject and only captured part of its body on spawn and return. That trial stays partial.
- A reconnect interrupted exploration, joinery and the normal-world spawn control. Those unfinished runs earn no credit. The Jagged Peaks overview failed the same sky-region check on nine frames. Its terrain pack also earns no credit.

Only review records and this log changed in this checkpoint.

## Beta 31 Fabric dependencies and Mixin comparisons

The translator now registers the ModDependency interface and keeps declaration order across dependency kinds. Requirements deduplicate equal predicates, invalid ranges propagate errors and repeated reads return the same unmodifiable collection. Registered containers take precedence over standalone bridge defaults. These paths serve callers that stream dependency IDs and examine positive requirements, including Moog's Structure Lib and SuperMartijn642's Core Lib. This test does not cover the full version interval API.

- The new JVM comparison first found 21 ordering differences and two masked Fabric API records in 517 archives. All **2,476 declarations across 517 archives** now match the reference for the recorded operations. A separate client load matched all 22 declarations of five requested primary archives together. Neither probe grants gameplay credit.
- Mixin edit detection streams the unchanged case without a second instruction array. All 25 optimizer checks passed. With the same V8 random seed to stabilize Mixin-generated identifiers, a client weave before and after matched all 398 transformed classes and 363 edit records byte for byte with zero dropped Mixins. CPU times varied under concurrent browser load, so there is no speed claim. The combined bridge and translator grew by 609 bytes with gzip level 9.
- Strict direct and fiber parity each matched 4,653/4,653. The Fabric parity test file now uses LF like its entrypoint. Composition, WebGPU, SIMD, world, 28 bridge checks, 517 Node tests, class pack, engine runtime, migration, script and version checks passed. The translator self-check timed out in a 15-second subprocess at low priority and passed unchanged at normal priority.
- Site `build/site-astra-70` has 5,146 files, SHA-256 `419a492ee063993528acb9d92930f180d833dbe4794f53ac7d991839ed2e1e57`. All gameplay counts start fresh for this distribution. Shared release metadata now reads 26.3.3-beta.31. No changes to NEON's rendering, scheduler or world generation paths.

## Shorter sightline for biome surveys

The upper left of the failed Jagged Peaks image in `local-277-valley` contained a contiguous sky region of 6,499 pixels on all nine captures. On steep biome surveys the driver now checks a closer sightline to the same block first. It still probes the full near margin and center ray and fixes the pose before capturing any images. Neither structure camera ordering nor the rejected-frame recovery threshold changed.

All 518 Node tests passed. The new geometry test checks all 360 integer compass angles, both edges of the vertical field of view, the target intersection and the unchanged fallback list. No gameplay credit follows from the geometry test.

## Beta 31 movement verification

`local-280-movement` verified 5 of 6 targets against beta 31's own raw files. The player moved 5.2 blocks with inventory open, crossed the intact fence with a 1.538-block jump and used the newly bound J key to crawl through a one-block gap. On the same ladder, both 22.2-block climbs took 72 ticks. Descents took 148 ticks with pitch 0 and 48 ticks with pitch 89. Server queries confirmed both endpoints each time. All five Better Climbing client injections merged and four were sampled.

Four generated method names differed from the smaller comparison pack. One additional controls injection was woven but absent from the profile. The key binding, crawl movement and sampled pose updates on both sides were checked independently. Cloth Config remains partial. No beta 30 results enter this count.

## Stonecutter and protected pen evidence

A new two-cut Townscape case spends crafted pictor on a stool template, then turns that template into an oak stool. It checks actual cursor transitions, the visible recipe page, exact counts at every step and the same placed block after save and rejoin. Both the live trial and offline evidence review require the intermediate stack and return of unused input.

In the normal-world control `local-281-spawncontrol`, a full-size slime spawned, rendered and killed the player before naming and reload. The run failed. A separate case explicitly gives resistance to the survival player while observing the pens. It verifies the effect on each visit and checks removal after leaving the pen. No change to mob or mod behavior. The flat-world exclusion test still awaits a finished normal-world control.

All 524 Node tests passed without skips and both new cases passed input validation. No gameplay credit for preparation. These changes affect the harness and its case data only.

## Compact review of changed Mixin names

On `local-280-movement` the reference check found 12 of 17 exact names. The new diagnostic identified the same four generated names found in manual review and left the unsampled controls method unresolved. The compact JSON result used 603 characters versus 6,585 for the full result. All previous fields matched after serialization. A suggestion requires a unique merged handler in the locked primary archive on the right side and a positive sample in the right phase. The five missing exact names still count as missing. Campaign verification is unchanged.

`local-280-settings` changed Initial Zoom from 4× to 3× but never returned to the list. The screenshot showed Done after Save Changes. The driver now checks the committed value and captures that state before clicking Done. The run also reported twelve WebP image errors and receives no credit. The same missing ImageReaderSpi class reproduced outside gameplay. All 21 focused input, setting and action tests passed.

## Beta 30 joinery and Beta 31 tools

On Beta 30, local-281-joinery brings the campaign to 99 verified from 114 reviewed on distribution 8aa26187. Both doors changed on one click and reset on the next. Opposite diagonal properties appeared on the fence, wall and window pairs and cleared on separation. Each axe and pickaxe hit removed just the targeted half of a doubled slab. The two recipes yielded four blocks of borderless glass and one flower pot cluster for placement. All six entities returned with the original UUIDs, names and renderers. The Graveyard and Mutant Monsters remain partial. The current Balm handler was sampled under its new generated name.

On Beta 31, local-280-tools brings distribution 419a492e to 7 verified from 8 reviewed. The control pickaxe removed one block, the crafted hammer removed nine, and the wand switched modes three times on both sides before placing nine planks from a stack of twelve. The run included all 13 requested handler samples. These totals belong to separate distributions.

## Beta 31 exploration

The exploration run in local-282 brings distribution 419a492e to 18 verified from 19 reviewed. All 23 requested method samples were present. The Orchard compass found (11, 71). After the return trip the server located Orchard at (27, 71) and both sides saw the sprout at (24, 64, 72). The other compass located a 152-piece plains village at (16, 400) in Shrubland. Each visit returned 25 of 25 terrain samples. Waystone trips settled at (11.5, 220, 71.5) and (27.5, 220, 71.5) across rejoin. The three lapis remained in the backpack through reload and returned to inventory on withdrawal. JEI showed three wheat producing bread.

## Keep the survival observer inside the monitored chunk

The normal-world comparison in local-283-spawncontrol consumed both spawn eggs and name tags. The pig came back on reload. The slime then knocked the player from (23, 220, 78) to (25, 220, 81). The worker kept reporting the player's new chunk (1, 5) while the harness waited for (1, 4). This attempt cannot establish persistence. Protected trials now place the first four pens, walls included, inside the starting chunk. The test covers all 1,024 combinations of X and Z from -16 to 15. Arrival, survival, full ticking, UUID, saved name, mesh, aim, resistance removal and both sides' observations are still required. The 22 targeted tests and the 527-test suite passed.

## Repeated raw audits and Beta 31 kitchen

A foreground `campaign.mjs --session` request hashes every staged and evidence file again. It reuses in-memory method counts only when the full file manifest and distribution match. The report, warnings, claims, phase eligibility and requested raw bundles are checked on each request. No verdicts are cached. The first Beta 30 audit took 82.1 s and 37.2 CPU seconds. Two repeats took 11.3 and 15.9 s, using 5.3 and 6.4 CPU seconds. Both the 99-verified campaign and local-281-joinery report matched the independent one-shot outputs byte for byte. Negative checks cover changed samples, metadata, labels, logs, claims and staged bytes. A five-way canvas benchmark gave no consistent speed improvement, so capture is unchanged.

Beta 31 distribution 419a492e now has 32 verified from 35 reviewed. Local-280-kitchen sampled all 66 requested methods. The burger raised food from 10 to 18 and saturation from zero to 12.8. The chef traded nine ropes for an emerald. The offer use, seven amethyst shards and three prismarine crystals survived a shared reload. The distant cabinet retained three lapis. Five cable models and a separate hopper model reported particle references. The two Friends and Foes targets remain partial pending broader creature and hut evidence.

## Counting paintings after a reload

The first Beta 31 gallery run mounted the paintings, reopened the world and collected the first one. The next inventory assertion incorrectly expected zero paintings. The verifier now expects the previous collections before each break and one more afterward. Independent fixture counts reject both a missing painting and an extra one. All four gallery tests passed. The interrupted attempt receives no credit.

## Armor stands and steep survey views on Beta 31

[Armor Statues](../scripts/mod_engine/reviews/statue-local-284.json) passed with Puzzles Lib, Forge Config API Port and Fabric API. The player equipped a stand after enabling its arms. The same UUID and shovel returned after closing and reopening the world. The player retrieved the shovel and turned the arms off again. Both screen openings and both style messages were recorded. All four passed the audit, bringing this distribution to 33 verified out of 36 reviewed. The best single build remains Beta 30 with 99 verified.

The valley recording remains a failure. A snowbank blocked the close camera margin. The wider view left a strip of sky in the top corner through 13 captures. The camera now probes a steeper sightline at the same height before falling back to the wider views. The full air margin, ground target and image checks still apply. All 24 surface tests passed, including the recorded obstruction and compass sweeps.

## Gallery reload on Beta 31

The [fresh gallery run](../scripts/mod_engine/reviews/gallery-local-286.json) passed both targets in 808 seconds and added one new verification. Tropical Fish, Taiga Medium and Wither Rose matched the original 16×16, 48×16 and 48×48 textures in both sets of gameplay images. The mounting positions, variants and UUIDs survived reopening. After each break, the bare wall and running counts of one, two and three showed the player collected the individual paintings. The repeat audit took 13.5 seconds including 5.2 seconds of CPU time. This distribution has 34 verified out of 37 reviewed.

## Equipment transfer evidence at the smithing table

The locked primary archives contain smithing recipes in 16 targets. The new case covers a transformation with no template and an unchanged item ID. The driver tracks each pointer transfer, ingredient consumption, custom data on the preview and server result, both equipped views and retrieval after loading. The case parser also supports templates. All 531 mod engine tests passed. The input plan passed for the three-target smithing pack. No gameplay verdict is assigned by these checks.

The gallery's six projected texture comparisons scored 0.99972 to 0.99978 against the locked PNGs. Two other attempts failed. In the fall trial the server reported ground contact at Y −52.846 before the landing packet at Y −54 on the next tick. The player died. During terrain generation the translated structure pool search exceeded the 12-second loop budget by 97 ms. The limit still applies.

## Beta 30 spawn comparison

[Local-277-habitat](../scripts/mod_engine/reviews/habitat-local-277.json) raises the Beta 30 audit to 101 verified from 116 reviewed on 8aa26187. The skeleton egg produced a distinct offspring beside the adult in survival. The smaller skeleton rendered and both UUIDs returned on reload. The pig appeared on the enclosure floor. Using a slime egg on the same surface consumed the egg with no slime immediately, 27 ticks later or upon reentry.

Local-288-spawncontrol used the identical build, archives and probe in regular terrain. Both pig and slime spawned and kept their UUIDs on reload. The control manifest digest in the review binds the raw recordings. Rechecking requires both runs. These six targets include four that already passed other packs. No extra credit is assigned for the control or for other distributions.

## Faster review of gameplay methods and input timing

`inspect_actions.mjs --brief --activity` reports the top sampled method per target and gameplay phase with row counts. On four attempts it reduced the output from 673,214 to 5,372 bytes (99.2% smaller). All four statuses and flags matched, including the problems in the failed flight. Each of the 27 leading rows was compared against the full listing of 5,083 method rows. The audit still checks the raw profiles, logs and captures.

Local-284-rescue caught the old standing pose immediately after Shift. Repair, harvest and pasture now wait for a fresh server pose with both crouch fields correct before input. The same deadline covers every observation. A changed item, movement, stale tick or wrong dimension stops the action. The original failed attempt remains uncredited.

## Limit simultaneous launches and verify the server transport

Beta 31 runs local-290-smithy and local-291-rescue started together during a link. Neither reached server readiness. They failed at 477 and 497 seconds respectively and remain uncredited. The earlier local-289-smithy and local-284-shaping ended during a workspace reconnect with no completion marker.

`run_packs.mjs --jobs 2 --startup-jobs 1` lets a second browser launch once the first has entered a world and stayed there through settling. The total slot stays occupied during gameplay and final verification. A private child message associated with that build only releases startup capacity. Tests cover duplicate releases, a launch error, a stop during queued work and an unsuccessful exit after entry.

Readiness requires the page transport announcement during first entry and after reload. The old substring also matched an activation failure. A replay of 199 completion records found the announcement in all 97 awaiting or through review, including an early message before the logger started. Three failed attempts had explicit boot errors. The audit checks the original log again and keeps these failures distinct from crashes.

## Faster accounting tests and early storage errors

The compatibility test now calls the same command-line parser, fresh assessor and on-disk report writer for each changed fixture in one Node process. Four child processes still exercise the standalone CLI for clean and rejected runs. In an alternating run on the cloud host the two in-process trials took 9.110 and 7.236 seconds. The same assertions using 65 CLI launches took 43.398 seconds. All 21 successful report hashes matched after normalizing the temporary directory name. The measured ratio was 5.31× elapsed and 5.40× CPU. This reduces test overhead. Each gameplay verdict still checks its own files.

Local-287-settings logged an IndexedDB timeout at 324.6 seconds and lost the current page when creating the world. The first error preceded the final report by 319 seconds. Live waits now stop at an explicit loss of persistence. Retryable writes remain in the audit while observation continues. A page reload or a later title screen cannot clear a storage failure. No credit for this run.

## Animal interactions after reload

The [meadow](../scripts/mod_engine/cases/meadow.json) test asks a named animal for a serving after checking its UUID, renderer and pen on reload. The supplied item is an empty bowl. The browser reads effect holders from the resulting stack. Three groups of server queries independently check survival, the hand and both item totals before and after collection and after eating. The original 26.3 flower block converts six seconds to 120 ticks. The test expects that duration and the matching effect on both sides, the eating animation, a food increase and the bowl back. This is a new test case with no verdict yet.

The previous item frame mismatch at the generated beekeeper hut in local-238-apiary is still unresolved. A superflat animal and crafting test cannot settle that structure case.

## 2026-12-15 · Beta 32 image readers and server progress

Site `5aa67304a734dda720dd84e36dab07525cb59b588d38c14c1b30e9687f6b95e9` has 5,146 files. The translator now calls the real Java image reader factory through its SPI and exposes image streams, reader events, raster views, byte and integer pixel layouts, alpha and sRGB conversions. Removed a bridge path that returned blank images. Other color profiles still need support. The four original Zoomify WebP previews decoded through the bundled Java readers in the staged runtime matched JDK 25 byte for byte across 6,972,420 pixels. Direct and fiber parity each matched 4,680/4,680 including the new image suite. All 517 archives matched on 2,476 dependency declarations. Packed classes, runtime, migrations, patch composition, translator, shader, SIMD, worker and harness checks passed.

The sender records each mod startup phase completion. WebWorkerBoot validates its order, timestamp and deadline even when the client is busy. The original 180 s limit still applies per phase. Local 287 settings reached READY in 274.5 s with intervals of 114.9, 144.8 and 14.8 s. IndexedDB timed out in that run, so it has no gameplay credit. The best previous single-site score remains 101/500.

Compared with beta 31 the translator, bridge and modded Wasm together grew by 3,033 bytes at gzip level 6 (+4,965, −1,742, −190). The engine class pack is unchanged. All staged files together grew by 14,067 bytes uncompressed. No engine timing claim follows from the image checks.

## Timing and grouped server queries

Local 293 settings ran the Java WebP reader in the browser. The images appeared and changed in the preview. The menu saved and reopened the slider at 3×, but the 650 ms camera samples were 18.049° and 24.178° at a 70° baseline. They failed both the 4× and 3× comparisons. When a factor is known, the key trial now waits for that angle within the original deadline before the delayed second check. Both readings must agree to within 0.05°. No credit for the earlier run.

Smithing needed ten checks in a single stage. Local 293 stopped at the nine-command limit. Dry runs now validate the actual smithing queries. Longer sets are split into bursts of at most nine under one deadline, retaining every reply in order. Tests cover all five stages of the glow recipe and a three-input upgrade, including duplicate replies and invalid late commands. Two missing gateway vertex shader variants still block a clean run. Local 293 meadow also failed during camera tracking on rejoin. The server was still ticking when the browser evaluation timed out.

## Rescue on beta 32

[Local 293 rescue](../scripts/mod_engine/reviews/rescue-local-293.json) verified all four targets in 379 s. The ordinary-use control kept the Mending I diamond pickaxe at 10 damage and the player at 5 XP. Crouch-use changed them to 6 and 3, confirmed again after reopening. A six-point hit preserved the totem in a main inventory slot. The next 40-point hit left one health at impact, triggered the protection animation and consumed the totem. No totem returned on reload. The recording includes client and server handlers for Better Than Mending, Inventory Totem, Collective and Fabric API. Site 71 has 4/500, separate from site 69's 101/500.

## Parallel compiler scan

The scanner accepts `--jobs 2` for a cold pass, defaults to one compiler and starts no workers for a fully cached report. The parent checks each locked archive hash, shares in-flight nested work, publishes verified records and preserves failure paths in ZIP order. Tests include invalid files, a failed worker, repeated embedded libraries and the first sixteen diagnostics. None contributes gameplay credit.

The staged beta 32 translator compiled all 1,495,074 bodies across 203,896 class entries. There were 1,032 distinct top-level or nested archive digests. All 517 top-level hashes were checked again on the warm pass. Both reports had SHA-256 `d0f048a6f148c289583be5dbfbb8bbe81937575afc09e89d874ac68d73548f64` and matched the previous census except for version information. The low-priority two-worker cold scan took 1,039.9 s alongside browser runs. The single-worker warm run took 12.75 s. A separate cold timing sample of 24 locked archives (51,696 method bodies) gave 12.78, 11.27, 13.46 and 27.61 s with 1, 2, 2 and 1 workers. Each archive matched the full report. Load varied too much to project a full-run speedup.

## Heated station trials

[The cider plan](../scripts/mod_engine/cases/cider.json) puts two apples in one cooking slot, sugar in a second and a bottle in the vessel slot. The two apples match the repeated ingredient in the original recipe. The trial checks every stored stack before saving and after rejoining, adds heat under the station and requires a single cider in the correct output slot. The server must confirm the recipe inputs are gone, no other stacks are present, and the collected drink is in the player's inventory. A retained vessel template outside inventory is distinct from a leftover bottle. The camera, transfer and exact-receipt requirements of the other station trials still apply. The 553 harness tests pass. No claim is made from a test fixture.

## Settings on beta 32

[Local 294 settings](../scripts/mod_engine/reviews/settings-local-294.json) passed all five targets in 268 s with no image, worker or shader errors. The player assigned keys, held and released zoom, opened Mod Menu, found one matching entry, changed Initial Zoom from 4× to 3× in the generated YACL screen, saved and reopened it. A changing WebP preview rendered alongside the slider. The camera measured 70° → 17.5° → 70° before the edit and 70° → 23.3333° → 70° afterwards. The patterned wall and central target changed scale accordingly. The recording includes Kotlin adapter initialization and property reads. Fabric's networking and lifecycle modules supplied client and server entrypoints. Screen and input Mixins supplied client callbacks only. The two reviewed packs overlap on Fabric API, bringing this distribution to 8/500 verified.

## Recipe transport regression

The first local 294 meadow attempt stopped at recipe setup with an undefined `queryGroup` in the live driver. The combined cold-storage and entity trials were not reached. No credit. Settings did not request a recipe. Local 294 district started with the same frozen driver and needs a new run for the crafting checks.

The driver now imports one factory for both read-only query series and recipe setup. Only reads may be split into bursts. A real inventory setup is sent once and remains capped at nine checks. The new test sends 1, 4, 5, 8 and 9 ingredients through the live factory, checks the separate tenth predicate on a full table and rejects a repeated write. All 554 tests passed. An independent undefined-variable check located the error in the previous driver and found none in the corrected set of 224 modules.

## December 15 — A shared animal pen and kitchen save

[Local 295 meadow](../scripts/mod_engine/reviews/meadow-local-295.json) took 409 seconds on the unchanged Beta 32 distribution `5aa67304a734dda720dd84e36dab07525cb59b588d38c14c1b30e9687f6b95e9`. The run cleared six action rows and all requested profile checks. Four targets passed, one already counted. This brings the distribution to 11 verified from 12 reviewed, with 484 more needed. The beehive recipe and the three named animals do not establish generation of the separate beekeeper hut. Its frame issue stays open.

The pen and the cold cooking pot shared one save and a 32.4 second reopen. The penguin, crab and Moobloom retained their UUIDs and names. The Moobloom moved, filled a bowl and supplied stew with 120 ticks of saturation. The player held use, went from 14 to 20 food and got back the bowl. The pot showed the original two apples in slot zero, sugar in one and bottle in seven before and after reload. A magma block supplied heat. The player took one apple cider from slot eight and the server confirmed the empty inventory.

The locked cider recipe lists three ingredients. The original recipe wrapper counts occupied input slots and the base matcher requires that number to equal the ingredient list length. This run deliberately used only two slots for the three ingredients. Server play samples included the injected recipe check, stack matcher and pot tick. The earlier local 294 run that stopped before crafting earns no credit.

## Batched profile lookups

`inspect_actions.mjs` now accepts repeated `--reference` arguments from the same corpus. It validates each list before combining identical target, phase and method requests. One pass still checks the new recording, site and evidence. This does not copy observations, expand a generated handler to a different overload or transfer a verdict.

In a replay on local 295 meadow, four separate lookups used 8.452 CPU seconds. Combining the kitchen reviews from local 276 and 280 with local 276 outfitter and settlement took 1.463 CPU seconds. There were 30 requests with 20 distinct keys. The detailed results matched the union of all four runs including five misses. The unchanged action checks and all other fields also matched. Separate detailed displays used 31,161 bytes, the combined display 11,423, and `--brief` 791. None of those earlier reviews supplied credit.

## December 15 — Optional shader captures on Beta 33

On site 71, local 293 smithy logged four missing SPIR-V keys for a gateway pipeline and its three transparency passes. A scan found 31 locked archives containing shader files, though only the tested set is established here. The [capture tool](../scripts/mod_engine/README.md#bake-a-locked-mods-registered-shader-pipelines) reads declared fields from trusted locked code in the staged engine and records the new registrations. The bake replays their layouts, defines and vertex formats through the native compiler. Extra stage keys bind the full name, stage, defines and SHA-256 of the shader text. Changing the text under the same name failed the negative check. A duplicate capture failed without overwriting the previous output.

Two captures produced the same five registrations and two shader sources. All 466 stages across 233 pipelines matched the desktop GLSL. The expanded pack is 710,926 bytes. The default pack remained byte-identical at 700,468 bytes with all 456 stages matching. The Wasm module grew by 722 bytes. The shared runtime change is in Webcraft's own `BakedShaders.java`. Other changes are the shader bake tools, tests and version metadata. There is no new render loop or general browser shader compiler.

Site 72 with the expanded bake is `e5906565b5bd41f17b74a6ad9a4c3826e83d44c30f746114f8cfc9bc120c645a`. The live client deferred 189 pipelines after eight eager compiles. Local 298 smithy compiled 188 and found one cached on demand, compared with 184, one cached and four failures previously. This verifies warmup only. The new site starts separate gameplay accounting. Rechecking the 517 archived inputs reproduced the site 71 translation report in 14.35 seconds. Both JDK modes matched 4,680 of 4,680 checks. Patch composition, world, bridge, JVM, WebGPU, SIMD, packed classes, metadata, runtime, migrations and all 560 harness tests passed. Main remained at `7852f0e` on the 23:00 UTC fetch.

## December 15 — Glowing wings on Beta 33

[Local 298](../scripts/mod_engine/reviews/smithy-local-298.json) used the extended shader bake. Survival smithing consumed the elytra and ink sac and produced the Glowing result. The server confirmed the flag on the equipped item after reload and on return to inventory. No missing resources or shader failures were reported. Chat obscured part of the equipped view and the recording lacks a paired plain view. Elytra Trims stays partial. Kotlin code ran, but the language adapter was unproven. Only Fabric API passed here, with real network and registry synchronization in both sessions. The audit counted 1/500 for this distribution only.

## December 15 — Engine enum copies on Beta 34

The shared translator recognizes an unmodified Java enum `values()` body only when its entire instruction stream reads a static final array of that exact type, calls the matching array clone, casts and returns. It reads the live engine field each time and copies references into a fresh typed array. Changes to returned copies stay local. A new read sees mutations to the backing array. Watched or replaced methods, custom bodies, exceptional control flow and missing values keep engine behavior. Seven real enum types passed the identity and mutation checks in `probe/check_enum_copies.mjs`. Tests also cover changed bytecode.

Site 73 is `060dc5833bf2fca5bc85df8acc34aacf61079039809062da64b07572c2e78c68`. The translator grew 1,362 bytes uncompressed. Wasm, game assets and engine classes matched site 72 byte for byte. With both sites loaded in the same process, 21 alternating radius-15 iterations of `probe/check_traversal.mjs` used median 195.6 and 146.0 ms of thread CPU respectively (25.4% less). Both agreed with JDK 25 at seven radii through 44,395 positions. This measures that Java workload only.

Both strict JDK modes matched 4,680/4,680. The patch, translator, WebGPU, SIMD, world, bridge, pack, metadata, runtime and migration checks passed, as did 566 Node tests. All 1,495,074 code bodies across 203,896 classes compiled on the locked scan, including nested inputs. Two workers took 130.35 s cold and 5.20 s for the identical cached report. Native declarations and gameplay remain separate.

Local 299 reached the title in 386 s versus 615 s in the earlier shaping trial under different load. After a successful chisel craft the client disconnected when constructing a menu by type. No score for the pack.

## December 15 — Matched smithing and renderer check

[Local 303 gateway](../scripts/mod_engine/reviews/gateway-local-303.json) on site 73 finished in 242 s. The same camera direction and HUD-free third-person view showed plain gray wings, a dark star field on the smithing result and a dark star field again after rejoining. Player poses differed slightly. The test now equips and returns the plain item before crafting. The server reported an unflagged chest item for that control, consumption of the nether star, the gateway flag on the chest in both sessions and exactly one flagged elytra back in inventory after removal. The preview and actual output showed Cosmic. Sampling covered recipe assembly, flag writes, gateway rendering and Cosmic render type selection. There were no shader errors.

All 24 method and phase lookups from the earlier glow trial matched this fresh recording. The adapter still lacks evidence. The site 73 audit counts Elytra Trims and Fabric API, 2/500 to date. Other distributions retain their own scores.

## December 15 — Restored repair transfer

Local 295 stopped after taking the anvil output when the menu closed before the next slot hover. A worn replacement is possible but unproven. The 51-target attempt gets no credit. The focused runs caught a missing client screen name, a number key that edited the item name and an unconfirmed Shift-click. No credit for those either.

[Local 305](../scripts/mod_engine/reviews/repair-local-305.json) on site 73 reached all four stages in 260 s. The ingot and pickaxe were visible on the placed block. Both persisted. Taking the result put a single pickaxe with 118 damage on the cursor, down from 180. Closing the menu returned it to the first empty hotbar slot. Reopening confirmed an empty station and no other change in the 36 player slots. The server independently confirmed the target, tool count, destination, damage, missing ingot, one level spent and an empty Items list. The block remained intact in this run. The replacement branch has synthetic tests only.

Server serialization and client slot restoration ran through Puzzles Lib. The server config loaded on both joins and the client logged both reload events. A fresh audit of both packs counts five distinct targets on site 73. Nothing from site 73 carries to the worker startup change.

## December 15 — Short campaign checks

An old audit process rejected a new repair recording because it still had an earlier validator loaded. A fresh audit confirmed the complete receipts. Session mode now compares the lock and sibling module bytes before each request and before writing reports. This detects same-size changes, additions and removals. A changed module requires a fresh process. New reviews still work in the current session.

Two identical `--brief --session` audits of 303 and 305 took 2.19 s and 1.03 s in one run. Each printed a line with five verified on this distribution and the counts for each pack. The full JSON agreed byte for byte with the separate, cold audit. Eleven focused tests passed. The cache still covers only derived samples under identical input hashes.

## December 15 — Launcher order on Beta 35

Worker startup ran every accepted early injection after the entrypoints. A comparison using the same five original archives isolated the order. At the end of registration the annotation handler had zero registry groups and the item and menu fields were null. Both groups existed by the time the worker finished, too late to observe registrations. Moving every callback before entrypoints instead froze the registries while they were still needed.

In the desktop launcher the loader starts just before the timer invocation. A callback shifted back to the preceding static `Bootstrap.validate()V` runs before registration. A callback at the timer still runs after registration. The shared translator now separates those two locations in the worker, including cancellation and exception handling. The isolated run ended with the registered item and menu in both fields, no mod errors, and a subsequent registry freeze. No mod identity participates in this decision.

Site 74 is `3ede2ba78bede48fcd68cdd0407244ab761f8facfc178a7b1e253746712ae219`. Local 306 crafted the tool and opened its real WidgetContainerScreen. The earlier disconnect is gone. The next step left four cobblestone on the cursor. The client loaded 46 shaping recipes and the server reported zero. No credit. The worker tests passed 19/19 and the full Node run passed 570 tests at that revision. Both strict JDK modes matched 4,680 results. Patch composition, translator, SIMD, WebGPU, bridge, world, linked packs, runtime, dependency, migration, live enum and worker launcher checks passed.

## December 16 — Shared reload with 51 targets

[District 301](../scripts/mod_engine/reviews/district-local-301.json) on beta 35 (site 74) completed in 1,165 seconds. The audit accepted **44 of 51** gameplay reviews. The server and client agreed on 6,926 items, 6,271 blocks, 178 entity types and 227,995 block states before and after rejoining. Both recorded zero runtime errors. These are 44 verified targets on this distribution. The earlier high of 101 on site 69 remains separate.

The player took 23 crafting outputs and placed and broke 19 different blocks. A single save held four populated workstations, the Oceanographer’s refreshed trade, equipped armor and flowering garlic. After rejoin the player collected the enchanted shovel and four planks, took the repaired pickaxe and split 128 quartz into two stacks. Taking the anvil output and closing the menu put the tool in the first free hotbar slot. Damage fell from 180 to 118 and the cost was one level. The stored trade still showed one use for four emeralds and two XP.

The seven partial reviews cover two missing window resources, an Inventory HUD update exception, Prickle’s 503 response, an unproven tool-stat line, two untouched settings screens and Ecologics biome and fauna behavior. Of 68 method lookups from earlier packs, three config editor calls were absent. The client and server both sampled live config sync on the two joins. No config editor claim uses the missing samples.

This branch incorporates upstream main through `7852f0e`. The district run used the frozen pre-integration site, so its observations cannot establish performance or compatibility on the merged runtime.

## December 16 — In-game reports and the storage launcher

The client displays a dismissible report for failed file reads, installs, Java or JavaScript startup, and attributed callbacks. Window and worker reports share a bounded notice. The copy button uses the clipboard or selects a read-only text fallback. The external invite carries no report data. A Chromium regression test loads a stored mod with a missing dependency and verifies clipboard denial, redaction, layout and dismissal. Run `python3 scripts/mod_engine/probe/check_mod_notice.py --chrome PATH` on the sources or add `--site` for a staged build.

A dedicated server main injection at the call creating level storage went unplaced in the integrated worker. The worker had zero chiseling recipes while the client had 46. The engine now checks the file-to-path call, storage factory, result store and injected bytecode before moving a self-contained callback. It runs at the first storage open in the worker. Retries preserve cancellation and throwable identity. All 22 launcher unit tests passed. The original failed gameplay attempt remains uncredited pending another live test.

`WebWorkerServer`, `engine.txt` and the mod engine need to be rebuilt together. The worker transports diagnostics independently of BOOT and game packets. The release notice, shared shell, CSS, installer and boot error paths also changed. Keep the directory and offline bootstraps aligned.

## December 16 — Chiseling, worker startup and sprint controls

Run 307 on the frozen Beta 36 site verified four targets. Crafting a chisel, choosing a connected beam pattern and saving preserved four transformed blocks on rejoin. Placing two produced the continuous surface in the preview. The client and server traces cover the selection packet, recipe lookup and model quads. The configuration library remains partial because this run never exercised a setting. The [review](../scripts/mod_engine/reviews/shaping-local-307.json) applies only to its recorded distribution.

A build without the mod engine tried to wrap the missing worker callback as a Java function. Keeping the optional JS reference raw through the null check restored new-world entry without requiring a mod payload.

The shell follows SDL and GLFW relative mouse mode. It requests Keyboard Lock for gameplay shortcuts only when the canvas has pointer lock in page fullscreen. Chromium on a private X display delivered both transitions for Ctrl+W, A, S, D and 1 after Alt+Enter. Escape opened the pause menu. Ctrl+D also stayed in the game in a normal tab, where Chrome reserves Ctrl+W. The hint includes a fallback for unavailable or refused Keyboard Lock. Rebuild the engine with the matching shell.

## December 16 — Shader packs on WebGL and WebGPU

Tested Miniature 2.19, Super Duper Vanilla 1.3.9.h2 and Bliss 2.1.2 from their unmodified archives. Across the Overworld, Nether and End, Chromium linked 83, 76 and 77 pairs on WebGL. Naga translated the same sets and Dawn accepted the resulting modules. These are shader checks and earn no mod gameplay credit.

In a live Overworld the scene included a tree, a brick and glass shelter, colored blocks behind water and a gold block on quartz. With a 567×375 scene buffer, WebGL used the window bounds to scissor the 1024×1024 shadow target. Reading the depth attachment now shows the geometry across the map, with a one-pixel border at every edge. The corrected image shows the tree shadow and the colored reflections. The test switched packs and returned to vanilla. All three rendered terrain and shadows with 1, 14 and 16 active post passes on WebGL multi-draw, WebGL single draw and WebGPU. In one single-draw run the base scene had a dark corner before and after loading shaders. The checks used software rendering and do not establish hardware FPS or pixel parity with desktop shaders.

The translator now handles guarded stage interfaces, unsigned arithmetic and vector component arguments. World passes mask unwritten color attachments. Custom images give way to the first published result in each post stage. Cache schema v9 invalidates older translations. Rebuild the Rust translator, GL command encoder and LevelRenderer twins with the client. The section buffer upload precedes the render pass for shader packs. WebMain limits outstanding WebGL work with a nonblocking fence for active packs outside normal animation-frame pacing. With VSync off, six browser frames followed by a GPU completion check took 0.74 seconds with Miniature, down from 43 seconds in the earlier run. This measures backlog on llvmpipe and includes browser scheduling.

Run `python3 scripts/shaderpack/selfcheck.py`, `node --test scripts/mod_engine/shader_pacing.test.mjs` and `cargo test --locked` in the translator crate for the focused checks.

## December 16 — Captured callbacks and release stack traces

The grouping of arguments now selects a cached factory and a positional invoker for up to 18 values including the receiver. Only fixed parameter names and counts go into generated code. Adaptations, missing links and wider signatures use the general call path. The tests exercise 333 signatures on both stack layouts, throwable identity, null receivers, alias invalidation and wider callbacks. The release minifier took the translator from 3,230,434 to 3,227,584 bytes, or 870,402 to 870,302 bytes at gzip level 6.

The first release check lost 17 background-thread results. Minification had changed the interpreter name used to reconstruct the Java stack. The interpreter now sets its public frame name and abstract method traps carry a marker. Both structured and text stacks passed. JDK 25 matched 4,684 of 4,684 results in direct and fiber mode on source with the engine ZIP and again with release-minified scripts and WCP2. The source run and compressed run used different class packs, so these are parity measurements only.

In a four-pair trial, several direct callbacks with three or more captures fell from 0.78–2.18 µs to 0.02–0.04 µs each. Smaller calls were mixed. The broader benchmark varied under concurrent builds. No overall load-time or frame-rate multiplier follows from these measurements.

## December 16 — WebGL frame pacing and terrain fallback

A terrain section can still require a single draw with the multi-draw extension present. Switching absolute translucent indices off reproduced a render-pass exception on the previous engine. The new path checks the actual layer programs and draw requirements before deferring section data. The same scene kept drawing with the switch off and after restoring it. Rechecked all three shader packs, then disabled them. Fullscreen Chrome delivered Ctrl with W, A, S, D and 1 to the focused canvas.

Unpaced WebGL now checks the oldest of three frame fences without blocking the event loop. With VSync off at 854×480, render distance 4, simulation distance 5 and seed 123456789, two 12-second Chromium movement tests against 7852f0e measured median animation callback intervals of 600–608 ms. Two completed runs here measured 66–67 ms. Returning to the title took 0.82–1.08 seconds versus 17.55–20.20 seconds. Cold titles took 5.79–6.40 seconds versus 4.84–4.97 seconds under concurrent build load. One additional run stopped at the save list. The next run reopened its world twice. These are software rendering results on llvmpipe. The callback interval cannot establish hardware FPS or input latency.

The patch composition, shader, WebGPU, SIMD, translator, bridge, world and Node checks passed. Keep VSync and WebGPU on their existing scheduling paths.

## December 16 — smaller mod engine and offline builds

When Binaryen and Node are available, `prepare.py` can shrink the optional engine in a temporary directory. It keeps observable traps and checks V8 compilation. Cache hits require the source, optimizer, scripts, flags, module and symbol map to match. Use `--no-wasm-opt` to keep the original. With Binaryen 134 the beta.41 module went from 64,108,438 to 55,358,560 bytes. Gzip went from 16,750,937 to 15,882,238 bytes and Brotli quality 4 from 16,114,355 to 14,606,155. The initial pass took about ten minutes on this host. Two runs of a five-mod shaping test with and without the optimizer on an earlier link had similar total CPU usage. Both variants produced a saved chisel selection and placed and broke the resulting blocks.

Compact offline encodings now cover the engine too. With fast packing, silent audio, no relays and no shader packs, the same staged site produced 68,824,356 bytes in uutf4 and 82,057,914 in base64. The archive step took 8–15 seconds instead of 72 after avoiding another compression pass on already minified scripts. Two builds with a fixed SOURCE_DATE_EPOCH matched byte for byte. Checked cold, warm, worker fallback, vanilla and disabled-mod launches in Chromium across three encodings. In a separate real single-page test with the original engine over loopback HTTP, a damaged iron pickaxe and ingot survived an anvil save and reload. Taking the repaired tool moved it to the inventory. The page fetched no separate engine files. Browser policy blocked testing from a file URL.

Eleven Python offline and preparation tests passed along with the translator, WebGPU, shader, SIMD, patch, world, bridge and Node checks. These packaging tests award no gameplay credit.

## December 16 — beta 41 compressed game checks

Both execution modes on site 80 matched all 4,684 JDK 25 comparisons, with no exceptions to parity. The staged table, class packs, worker launch, interface dispatch, factories, player identity, data migration and 4,096-deep completion chain passed.

[Settings 310](../scripts/mod_engine/reviews/settings-local-310.json) verified five targets after 387 seconds. Holding the assigned key narrowed the field of view from 70° to 17.5°. The user interface saved a change from 4× to 3×, the reopened page retained it and the same key gave 23.33°. Releasing the key restored 70° both times. The audit located 33 of 34 reference samples. The review names only observed methods.

District 310 stopped after the 21st recipe. The requested single right-click produced two client use events at ticks 10051 and 10055. The integrated server saw both uses and the stable door finished open. The required return to the original state failed. This run earns zero passes. The largest server backlog warning occurred during the inspection before the first world screenshot. Check profiler and registry observation overhead before interpreting that delay as game performance.

## December 16 — single taps and registry scan timing

The recipe driver now queues mouse press and release together for each single placement and toggle, then waits for both acknowledgements. A held mouse button can repeat after four client ticks. The server checks for consumption, changed state, return to the initial state and removal are unchanged. The regression test rejects a gate that stays open.

[Taps 319](../scripts/mod_engine/reviews/taps-local-319.json) verified four targets on site 80. The ranch trapdoor responded once to each tap. The stable door opened at server tick 2027 and closed at 2063. Removing the adjacent glass block restored the edge in the fixed view. The entry and final registry comparisons covered 70,767 block states. These two settings and block tests total eight distinct reviewed passes on this distribution. The earlier failed district run remains excluded.

The driver times the registry reads in both VMs and records the separate round trips including DevTools export. Check `registryInspections` against the game log before attributing an isolated pause to the application. Every numeric ID and reverse lookup still contributes to the original comparison.

## December 16 — beta 42 WebGL frame waits

After beta 40 one run still stalled in an animation callback with VSync off. When the oldest fence is busy, submit pending commands once and check again after 4, 8 and then 12 ms. A hidden tab waits 50 ms. Completed frames require no timer. WebGPU and normal VSync keep their existing scheduling.

In Chromium on Mesa llvmpipe, the same 854×480 benchmark with VSync off and a server-confirmed seed of 123456789 measured 12.14–13.05 seconds to enter and 0.86–1.26 seconds to return to the title across three runs. On main at 7852f0e these ranges were 14.00–19.66 and 14.66–22.10 seconds. Cold startup varied from 5.16–7.77 seconds here and 5.20–6.89 on main. Browser animation callbacks sometimes remained 600 ms apart in both builds, even while the engine submitted 11–24 frames per second.

For a separate motion test, alternate A and D on a fixed platform at 756×500, render distance 4, simulation distance 5 and a 60 FPS limit. Count changed images of a 448×208 patch of the private X display over 12 seconds per setting. Each group ran beta, main, main, beta in separate browsers. The second group started with VSync and allowed another 14 seconds after setup.

| Test order | VSync | 7852f0e | Beta 42 |
| --- | --- | --- | --- |
| Off first | Off | 153, 131 | 310, 402 |
| Off first | On | 366, 447 | 329, 396 |
| On first | On | 190, 264 | 383, 153 |
| On first | Off | 12, 10 | 227, 181 |

The samples can miss changes between reads. Concurrent compilation and packing affected timing, especially the last trial. The VSync-off result held up across these tests. VSync-on results varied in both directions. No hardware FPS claim follows from this setup.

The three unmodified shader packs each displayed terrain, shadows and post-processing on WebGL and WebGPU. The WebGPU pass counts were 1/1, 14/14 and 16/16. The WebGL test also confirmed the Ctrl+D shortcut in a focused window, Ctrl+W in fullscreen, and Escape releasing capture. The regression suite passed 594 Node tests. Patch composition, GPU, SIMD, shader, translator and offline checks passed. One CPU-starved translator test timed out and passed at normal scheduling priority with the same limits.

## December 16 — packaged beta 42

Site 82 has SHA-256 `5054cea469500d7d078d14461a8828a45272681b1c97d2f73b2356a5991a4edb`. The packaged translator matched 4,684 of 4,684 JDK 25 results in each execution mode. The 64,108,543-byte mod engine shrank to 55,358,595 bytes. Gzip produced 15,882,257 bytes and Brotli quality 4 produced 14,606,101. The staged engine, bridge and translator matched the build outputs after decompression.

With compilation and other browser jobs stopped, the 12-second motion test recorded 378 changed images on 7852f0e and 479 here with VSync off. The 95th percentile gap between changes fell from 67.69 ms to 27.73 ms. With VSync on the counts were 465 and 452 and the gaps were 28.76 ms and 41.23 ms. These are two runs under software rendering. They support the improvement with VSync off. They give no assurance of smoother VSync or physical GPU performance.

[District 320](../scripts/mod_engine/reviews/district-local-320.json) finished in 877 seconds with **44 verified and 7 partial** out of 51 targets. The audit rechecked 175 files. Both loader snapshots contained all expected entry points. There were no dropped injections, worker crashes or runtime errors in the harness. Of 69 method searches from prior packs, 67 matched. The two absent packet wrapper names carry no credit.

The player took 23 recipe outputs and placed and broke 19 different blocks. Each door and trapdoor toggle reached the server once. The save reopened in 81 seconds. The four stations kept a repaired Efficiency I shovel, an oak log with its four-plank output, both anvil inputs and 128 quartz. Withdrawing the quartz filled two slots. Taking the repaired pickaxe reduced damage from 180 to 118 and consumed one level. The villager still showed one sale for three emeralds and one XP. The mixed set still gave 21 armor. Harvesting mature garlic after rejoin produced two garlic and reset its age to zero.

Macaw’s Windows logged two missing model resources. Inventory HUD logged an update exception and Prickle received HTTP 503. The run left the Tool Stats line, two configuration interfaces and Ecologics world generation unproven. All seven remain partial.

The earlier 9,040 ms warning did not repeat with the compiler and other browsers stopped. Joining still produced warnings of 2,027 and 2,907 ms. The full test-only lookup covered 227,995 block states on each side. The server spent 3.48 seconds in the entry scan and 2.10 seconds in the final scan. The 4,216 and 3,101 ms warnings coincided with those inspections. Both snapshots matched. The windows between seconds 377 and 726 covered 6,960 server ticks averaging 18.25 ms, with a 625.3 ms maximum. After rejoining, seconds 806 through 858 covered 1,040 ticks averaging 19.31 ms, with a 203.4 ms maximum. Neither gameplay interval had a backlog warning. Single ticks can still stall.

## December 16 — beta 42 release checkpoint

[Settings 321](../scripts/mod_engine/reviews/settings-local-321.json) verified five targets in 219 seconds. The player assigned J and M, opened the mod list, searched for Zoomify, changed Initial Zoom from 4× to 3× and reopened the saved setting. Holding J changed the field of view from 70° to 17.5° before the edit and 23.33° afterward. Releasing J restored 70° both times.

Together with District 320, site 82 has **48 distinct verified targets, 7 partial and 445 without a completed review**. Fabric API appears in both packs and counts once. The follow-up queue stopped at the release checkpoint. Interrupted exploration and repair runs earn no credit. The best earlier single distribution remains at 101 verified. The 495 target is still open.

## Integration

Reviewed NEON through ddcf221 including its second round of server, mesh and generation changes. Keep NEON’s low-end gate and pending world restore check when integrating the mod pack guard in WebWorkerServer.startPrewarm. The guard belongs immediately before the pending structures check. No changes to rendering or worker scheduling here. Reconcile any parallel webcraft-version.json entry with the pending 26.3.3-beta.3 notes before shipping.

Both branches touch WebSaves.java. Preserve NEON’s lazy restore and keep the logical path mapping in the shared piece decoder. Start the opening timer and its initial progress timestamps on the first event-loop turn. Preserve NEON’s timeout for a genuine stall after progress.

Reviewed NEON again through de264dd. The pipelined database requests still feed RestoreSession.accept. Preserve the new batching and the inbox pacing changes when testing with packs.

In WebWorkerNet.java keep the new last-progress check in finishBootTimeout and the shared WebWorkerBoot.TIMEOUT_MS at startup alongside NEON's packet pacing. The translator sends eight-byte BOOT progress messages from the mod worker. Deploy the translator and WebWorkerBoot receiver together. No changes to the network message queue or to READY semantics.

Both branches modify Web263MeshOffload.java. Keep NEON’s scheduling and buffer changes. The state table limit belongs in reset, idOf and define, which still share their original logic through de264dd. The protocol and worker are unchanged.

For class packs the shared changes are confined to staging the mod engine and its script URLs. Keep the content hashes for the translator and bridge in the engine parts passed to the client and integrated server. The optional script loader in index.html uses the same URLs. Ship the matching decoder with WCP2.
