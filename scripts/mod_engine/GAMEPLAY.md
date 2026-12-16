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

## Run and review packs in parallel

The content plan exercises 57 distinct targets in four packs. To reproduce the storage and configuration reviews use `cases/homestead-pack.json` in the same directory. Use `cases/visitors-pack.json` for the trough and bartering tests. Build the world probe below as `build/world-probe-1.8.jar` and point the local server at the exact directory passed to `--site`. First check every input without launching Chromium.

```sh
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix trial-01 \
  --plan scripts/mod_engine/cases/content.json --plan-only
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix trial-01 \
  --plan scripts/mod_engine/cases/content.json --jobs 2
```

On a CPU-limited host, try `--jobs 2 --startup-jobs 1`. The first slot starts a fresh browser and enters the world. After the settling period, the driver checks it is still in the world and signals its parent over a private Node channel. Another pack can then start while the first continues gameplay. A failure before entry also frees the startup slot. Rechecked records need no message. The limit applies only inside one invocation. Use a separate shard per host.

The default startup limit is the total job count. Set it from 1 through `--jobs`. Each launch still occupies a full browser slot until completion. A scheduling message cannot supply world-entry evidence or a verdict. Timeouts, stop files, failure flags and per-pack input checks are unchanged.

Each slot runs one fresh browser profile at a time. Adjust `--jobs` to local CPU and RAM. A single slot is the default. A `--stop-file PATH` lets in-flight checks finish before the queue stops. Each worker rechecks its inputs and the served game before publishing a completion record. If a different browser stops unexpectedly, existing records remain usable.

The runner copies the driver files, checks each distinct dependency once per validation phase and compares the served page, release file, translator, bridge and modded module with the staged files. It hashes the whole site before and after each new completion. Each driver verifies the archives it gives to Chromium. Use `--resume` only to reuse completed runs with identical inputs. It rechecks the driver, game, cases, JARs, browser, flags and saved evidence, including failures. Use a new prefix for a retest or any change.

After an interruption use a fresh prefix and `--reuse-from trial-01`. A previous completion is reused only after the full check. A partially written directory stays untouched. Its replacement starts in a clean browser in the new directory. Corrupt records or changed input hashes stop reuse. Read the resulting per-pack build labels in the new summary, since some may still use the old prefix.

For multiple hosts, use the same plan and `--shard 1/2` or `--shard 2/2` with separate output directories. Optionally supply the **same frozen** `--timings build/batch-trial-01-1-1.json` on every host. The prior summary's timings put longer jobs first and assign each pack to the least-loaded shard. Unmeasured packs use the median observed time. Durations affect scheduling only. A timing file supplies no evidence.

```sh
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix trial-02 \
  --plan scripts/mod_engine/cases/content.json --jobs 2 --reuse-from trial-01
```

In each `build/pack-PREFIX-NAME` directory inspect `observations.json`, the original log, screenshots and method samples. `review` means the pack awaits human review. Even a clean run earns zero automatic credit. The draft `review-input.json` records hashes and leaves target decisions empty. Complete it per feature using the review rules below, retain the raw evidence locally, and validate with `campaign.mjs --verify-evidence`. Never promote a dependency just because its consumer worked.

### Review recipes and animals together

The following command reads multiple completed packets from one distribution. It validates the run and file hashes and rescans the logs before indexing the observations. Keep the review index in the ignored build directory.

```sh
node scripts/mod_engine/inspect_actions.mjs --site build/site \
  build/pack-trial-01-town build/pack-trial-01-outfitter >build/actions-trial-01.json
```

Each row refers to the frozen plan in sequence order. Recipe rows group the grid, ingredient confirmations, preview, transferred stack, server totals, placement, neighbor, state changes or food use with the relevant image names. Animal rows cover the UUID, variant, renderer, costs, movement, pens and reload. The `gaps` array identifies missing or contradictory observations, including actions never reached after an error. Other images, warnings, failed steps and overall attempt flags remain available. Review the images, module attribution, code profiles and any other features separately. This command never assigns compatibility or edits a packet.

### Decode numeric Java frames

If a live log contains `Throwable$FakeClass.fakeMethod` frames, keep the original linked Wasm and its external `.teadbg` file together. Use the pinned TeaVM core JAR from the build. The decoder checks the staged module byte for byte against the link output, groups duplicate stacks in each log, and marks offsets without source locations. Use the debug file from that exact link. The decoder cannot check the origin of a detached symbols file. Never use a pre-optimization line map directly on an optimized binary.

```sh
core=$(find build/teavm/maven/org/teavm/teavm-core -name '*.jar' ! -name '*-sources.jar' ! -name '*-javadoc.jar' | head -1)
java -cp "$core" scripts/mod_engine/probe/DecodeStack.java \
  target_teavm_263/javascript-wasm-gc/wasm-gc/classes263m.wasm \
  build/site/wasm-gc/classes263m.wasm build/pack-trial-01-*/*.log
```

### Combine persistence checks

Use `--share-save` when at least two of the following checks can share a world. The group takes the place of the first selected check. Each check prepares a separate survival platform, ten blocks higher than the preceding one. The order is armor, a crop sequence with one requested reload, face storage, terminal, market, animals and stations. A crop sequence with no reload or more than one keeps its original sequence. Reserve the upper platforms for this group. Check that the cases do not consume each other's inventory items, experience or inputs.

For example, these options combine two persistence checks in Outfitter.

```sh
--recipes scripts/mod_engine/cases/gear.json --armor scripts/mod_engine/cases/armor.json \
--crops scripts/mod_engine/cases/crops.json --display --share-save
```

The last participant opens the pause menu, disconnects, selects the sole saved world and rejoins. Each check runs its original validation in reverse preparation order. To return to an earlier platform, the driver confirms client position, server position, loaded chunk and survival mode before testing the saved contents. It never restores test inputs itself. The group must have one confirmed return per participant. Check the shared pause, saved, world list and reopened images alongside the member-specific evidence. The report retains the order and timings under `interactions.sharedSave`.

For merchant tests, combine `--world-probe` with `--wait-ticking` to require a fresh observation of active entities after reopening. In either mode a loaded stall, the same rendered UUID, server confirmation, purchased stack, payment, profession, experience and trade use must all survive.

### Console output during live checks

Each failed batch line includes the first available error, limited to one line of 132 characters. A resumed check derives it from the report after verifying the saved files. The line keeps the failure flags even when no message is available.

The pack runner uses `live_check.mjs --brief` to write one short line in `driver.log`. It includes phase durations, observed action counts, error counts and the first failure. These counts include started actions that later failed. A clean run is eligible for review only. Direct calls to `live_check.mjs` without that switch retain the full console output. The driver always saves the complete report, page and worker log, screenshots and requested CPU profiles.

### Read a compact action report

Add `--brief` to `inspect_actions.mjs` for a one-line JSON display of completed attempts. It runs the same validation and includes the flags and first reported problem, counts of missing resources and action gaps, and the first example of each. Re-run without the option for every row and image name. A zero gap count alone earns no verdict. Review screenshots, logs, method evidence and any features outside the action index.

Add `--activity` to index sampled client interactions and server play by target. Use it with `--brief` for the most sampled method and distinct method count in each phase. Without `--brief` it lists the samples in descending order. The index follows nested modules to the primary archive and checks the file name and digest against the lock. Missing profiles, ambiguous ownership and unsampled code leave gaps. Check merged handlers separately with the loader records. Neither summary changes the flags or review requirements.

For a repeat run, add `--reference scripts/mod_engine/reviews/outfitter-local-221.json` or a different reviewed packet from the same lock. Repeat `--reference` to search several previous packs in one pass over the new recordings. Only exact duplicate requests for the same target, phase and method are combined. Each input must match the current lock. This reads the requested methods as a checklist. The summary shows how many exact names have positive samples in the corresponding phase of the current pack, the first missing request and the targets with no requests. The detailed output lists each lookup. Generated Mixin handler names can change between packs. Check any differences against the merged handler owner and current recording. The comparison never imports previous observations or scores. The final review reads the original recordings again.

Harvest rows check all nine client blocks against server confirmations, including the unripe control and any untouched neighbors. Both tree trials require matching stance, attack events, break decision, axe damage, blocks and survival pickup totals. The before, after and collected frames are required for new runs. Older harvest captures may lack the last frame. Portal rows compare the exact client block and facing with server states and saved eye data.

Before taking a surface overview, the driver checks the 25 nearby cached chunks with a bounded backoff. This read does not load terrain or move the camera. The raw report includes the missing coordinates at each poll. The ordinary image and renderer checks still apply, including when the cache check times out. Candidate camera positions also check adjacent cells near the lens, sharing one sample per distinct block in a single browser call.

When an exact generated handler is absent, a completed reviewable packet may include `samples.hints`. A hint needs a unique current merge owned by the same locked primary archive, the same target and handler name apart from the generated identifier and a positive sample in the requested phase. Ambiguous overloads give no hint. Inspect the full descriptor and owner before writing a new claim. The brief report keeps `hintCount` and the first unresolved reference alongside the original miss count. Hints have no effect on scores or the exact-method checks in the campaign.

### Audit pack attempts on a single build

```sh
node scripts/mod_engine/campaign.mjs --plans build/plan-check/corpus-report.json \
  --site build/site --attempts --out build/gameplay-report.json
```

To check several newly reviewed packs and refresh the campaign in one process, pass the build IDs from the review packets.

```sh
node scripts/mod_engine/campaign.mjs --plans build/plan-check/corpus-report.json \
  --site build/site --check-pack local-275-artisan --check-pack local-276-outfitter \
  --reports-dir build --out build/gameplay-report.json
```

For repeated reviews of a running batch, use one foreground process. Enter a JSON array of completed build names for each audit. Send EOF to finish.

```sh
node scripts/mod_engine/campaign.mjs --session --plans build/plan-check/corpus-report.json \
  --site build/site --reports-dir build --out build/gameplay-report.json
```

For example, the first line could be `["local-275-artisan"]` and the second `["local-276-outfitter"]`. Each line requests another complete campaign audit, including the newly requested raw pack checks. Every request rehashes the full site and the files in each selected review. Only the previous request’s sampled method counts can be reused, and only after the build, site, corpus and complete evidence manifest match. Logs, stage claims and verdicts are checked again. No cache is written to disk. The session compares the corpus and module source bytes at the start of each request and before writing results. Restart it if those files change. Add `--brief` for a single line with the campaign total and each requested build’s nonzero outcomes. Full JSON reports are unchanged. A failed request ends the session. Only use the report after the matching completion message.

Each requested build needs a successful completion record, the original packet with only the target decisions added and a fully audited review for every scheduled target. Include partial decisions where appropriate. A wrong distribution, missing target or changed source fails before writing the reports. The optional `--reports-dir` writes the same `compatibility-BUILD.json` files as individual audits in an existing directory. Add `--attempts` to include all completed attempts too. The process reuses checked hashes in memory for this invocation only.

Use a current plan and a complete staged tree. The optional `--attempts` switch includes completed `build/pack-*/batch-result.json` bundles for that distribution. It rechecks the original packet, report, log, test identities, hashes, profiles and images against the local files. It also rescans logs for failures detected by newer checks. A mismatched local artifact stops the report. An incomplete run with no marker is left alone.

Each of the 500 rows gets a list of attempt labels. Look up elapsed time, flags, profile sample counts, image count and outstanding review slugs in the top-level `attempts` array. A driver status of `review` means the original driver finished cleanly. `unreviewed` lists the members of that run still lacking feature review. The `activity` counts overlap. A mod can have a successful feature review and also participate in a different failed pack. Investigate that failure before assigning blame. Only the reviewed evidence contributes to `verdict`. The audit does not resume or rerun any jobs.

### Find conflicting archives before launching

`run_packs.mjs` reports when multiple filenames from one locked project appear together. The same message is available with `--plan-only`. It lists the requesting targets for each archive. This is a scheduling warning. All archives remain in the plan and the live loader and inactive archive checks still apply. For isolation, run each group with its full locked dependency list and retain the original result.

### Repeat a structure search

For a previously observed structure on a fixed seed, append `@X:Z` to its visit, for example `--visit structure=towns_and_towers:village_forest@-1840:-2656`. Use coordinates from the game's own earlier locate result. The server executes a new locate command from that search origin. It must return the exact ID and coordinates. A changed start fails even when another matching structure is nearby.

The origin affects the search command only. The player still travels into the fresh world and the same generation, block, renderer, cross-client and image checks run. Use a plain visit when testing distance from the player's current position or searching tags. Search origins are unavailable for biomes, dimensions and tags.

### Prepare the travel pack inputs

Build the observer as `build/world-probe-1.10.jar`. With the locked corpus in place, generate the reference samples for all five packs in `cases/travel.json`. Use the same local client and game libraries as the staged site. The Java reader runs the official data fixer separately from Webcraft.

```sh
plan=scripts/mod_engine/cases/travel.json
python3 scripts/mod_engine/probe/template_cases.py --jar "$MC_JAR" --libraries "$GAME_LIBS" \
  --plan "$plan" --upgrade-blocks
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix visits-01 \
  --plan "$plan" --plan-only
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix visits-01 \
  --plan "$plan" --jobs 2
```

`--plan-only` runs the driver's real parsers and cross-checks the source archives in a temporary directory. It starts no browser and writes no gameplay evidence. The template reader records the game, library, JDK, extractor, archive and index fingerprints in `build/*.sources.json`. Matching files allow reuse of the same reference data. Use a new output filename in a copy of the plan if an input changes. Keep these generated files local.

The terrain and overworld inputs include fixed block positions for seed 8675309. Verify the loaded structure, transformed samples, block entity contents, visuals and logs for each claim. Check both components and the destination of a compass search. A valid plan does not imply a successful interaction.

## Follow a crafting output through the stonecutter

Use these arguments with the live harness, a fresh profile and a world probe.

```sh
--slugs yuushya-townscape,architectury-api,fabric-api --superflat --item minecraft:stick \
  --recipes scripts/mod_engine/cases/furniture-grid.json \
  --stonecutting scripts/mod_engine/cases/furniture-cut.json
```

The input must come from one successful grid recipe. Each cut consumes one unit. The driver reads the displayed stacks on the active page, scrolls if needed and selects the requested output by mouse. It checks the selection index, preview, cursor, destination and return of excess input. Server counts cover the source, every intermediate and the final product before and after placement and reload. Review the two menu captures per cut and the placed, restored and removed views in addition to the ingredient grid. The stonecutter itself is a fixture.

## Protect an observer during a hostile spawn test

The separate normal-world control uses `--entities scripts/mod_engine/cases/protected-pens.json --wait-ticking`. Keep the same dependency archives as the corresponding superflat habitat run. Each entry explicitly requests player resistance for the entire pen trial. The driver checks survival and effect changes, verifies the effect during each server pen check on both sides of the save and clears it on the glass roof. This setup tests spawning and persistence. Do not use it as evidence about combat damage. Ordinary pen trials have no resistance setup.

## Compare crafted area tools with ordinary mining

Generate the two recipe cases directly from the locked inputs, then run the tool actions in a fresh survival world. Use a unique label and point `$url` at the matched stage.

```sh
python3 scripts/mod_engine/probe/recipe_cases.py \
  --case just-hammers justhammers:diamond_hammer craft \
  --case building-wands wands:diamond_wand craft --out build/hammerwand.json
node scripts/mod_engine/live_check.mjs --url "$url" --settle 5 \
  --out build/pack-tools-01 --build tools-01 --name tools \
  --slugs just-hammers,building-wands,fabric-api,cloth-config \
  --registry-check --frame-capture --canvas-capture --world-probe build/world-probe-1.8.jar \
  --superflat --item minecraft:stick --profile-interactions --profile-server-play --profile-us 4000 \
  --recipes build/hammerwand.json --tools scripts/mod_engine/cases/tools.json
```

The player crafts both items, retrieves the actual outputs through inventory clicks and targets the center of a 3×3 wall. Only one block should break with an ordinary diamond pickaxe. The hammer must remove the entire wall with one sustained input. The wand test requires three mode changes, confirmed in both the client stack and the server's custom data. One right click must extend all nine oak planks into empty space, leave the original wall intact and reduce stock from 12 to 3.

Each plane uses nine independent client readings and nine ordered server conditions. The server conditions can travel in the same browser call. A missing or extra reply invalidates that group. A deadline remains a failure even when a later diagnostic reads the expected state. Review all before and after frames and the full log for the action being claimed.

## Isolate the mining key and enchantment

With Veinminer, Veinminer Client and Veinminer Enchantment, pass `--experimental-world --vein scripts/mod_engine/cases/vein.json`. The test reads the actual letter assigned to the hold key. Four trials each target just the centre ore of a five-block vein with a fresh diamond pickaxe in survival.

| Hold key | Enchanted | Expected diamonds and damage |
| --- | --- | --- |
| Released | Yes | 1 |
| Held | No | 1 |
| Held | Yes | 5 |
| Released again | Yes | 1 |

The player collects scattered drops across the floor in survival. The check records the inventory and server position at every stop. It rejects pre-existing or leftover diamonds on the ground, a drop in inventory and any total other than the exact yield. The two stone blocks and a separate ore stay intact. The driver checks the client wall and all nine server block conditions before and after each single hit. It records the held item, a before and after image, the survival drops and durability. Review the client preview, the active callbacks on both sides and all four rows. Removing the enchantment field describes the key-only mechanic in packs without an enchantment requirement. That test cannot establish enchantment support.

## Check physical movement

Use `--movement scripts/mod_engine/cases/movement.json` with InvMove, Jump Over Fences, Crawl and their dependencies. Each entry can be exercised separately. No selected feature can be skipped during a run.

- Inventory movement must begin and end against known positions with the inventory still open. Closing the screen must leave the player at the second position.
- Fence movement starts with a normal jump on a flat lane. In the next trial, the player must stop against the fence without jumping, then cross above its collision shape and land on the other side. A read-only client tick listener starts before pressing Space. It copies the position and ground flag on every tick from takeoff to landing, even when the browser presents several ticks in one frame. Both jumps require a continuous trace, a measured peak, a server-confirmed landing and an intact course. The audit also accepts earlier frame traces under the same height and clearance limits.
- Crawling uses the key settings screen to bind a free letter. The standing control must stop at a one-block passage. The live pose and eye height must change, the player must reach the stop inside the passage, and releasing and leaving must restore standing height. The roof stays in place.

- Climbing compares two survival climbs of the same ladder. The player holds W to reach the cap, first looking level and then down at 89 degrees. A tick listener must record uninterrupted movement on the ladder, increasing ascent speed and a controlled slide back to the ground after each release. The level control must stay near 0.15 blocks per tick on the way down. Looking down must more than halve the descent time. The server independently checks both endpoints and all nine sampled blocks.

Use `--movement scripts/mod_engine/cases/ladder.json` for just the ladder or `--movement scripts/mod_engine/cases/athletics.json` to combine the four movement checks. Both movement and key trials accept a letter or an ordered `assign` list such as `["J","M"]`. The driver selects the first unused letter in the recorded bindings, uses the key settings screen and verifies that only the intended binding changed. The audit independently computes the choice. The trial fails if every candidate is occupied.

The driver records each stop with a client sample, an exact server position condition in survival and a screenshot. Only the starting teleports and the course setup use commands for movement. The trials themselves use keyboard events.

## Check survival harvesting

Run the crop and tree checks in the same fresh profile. Build the read-only World Probe 1.11 as `build/world-probe-1.11.jar` for this case. It records the server player's pose every 20 ticks and observes block attacks on both sides without changing the result. Each cut requires the expected main hand, player position, Shift state and crouching pose before input. The client and server must then record the attack on the same trunk in that stance. The harness releases the mouse on the first local change and holds the stance until the server reports the break. A read-only listener in a phase before the default block break callbacks records the tick, stance, axe and block even when another mod cancels the event. A missing or different observation fails the test. Choose a unique prefix.

```sh
node scripts/mod_engine/run_packs.mjs --plan scripts/mod_engine/cases/harvest-pack.json \
  --url "$url" --site build/site --prefix harvest-01 --jobs 1
```

Both packs build a nine-plant plot. The client and server must agree on every growth stage before and after one right click with a diamond hoe. Eight ripe plants must reset to zero and the ninth must stay at age three. The inventory must gain exactly eight wheat.

The packs run in separate worlds. `harvest.json` expects a crouched harvest and a replacement sapling. `field.json` expects a standing harvest and an empty base. To reproduce the earlier 1.8 evidence without pose telemetry, use the plan, probe and driver from commit 75300c4.

The harvest platform uses y=300 so that the far wall of an earlier animal pen cannot occupy the middle row of the wheat plot. The tree test compares two six-log trunks on dirt with non-persistent leaves. It uses identical fresh axes, a normal cut and a crouched cut. The control must leave five logs and three sampled leaf positions intact. The configured harvest must agree with the expected base block, upper logs, leaf samples, axe damage and number of logs picked up. Replanting depends on a real drop. Missing drops or delayed saplings fail the assertion and require investigation. Random ticks are disabled for the fixtures and restored afterward. Only combine handlers for different interactions in one attribution run.

Use `--harvest scripts/mod_engine/cases/grove.json` with World Probe 1.16 and `--wait-ticking` to add a delayed decay check to that pack. A standing survival cut removes the center support from three separate columns. The observer samples the leaf above the cut at the end of each server tick until removal or 40 ticks. The audit requires every tick, a distance of seven and a delay of five to twenty ticks before air. Both random tick speed queries must return zero. Compare all nine client blocks with server predicates before and after the cut. Both control columns and the persistent leaf above the removed block must survive.

For a crop pack whose default radius covers only one block, use `--harvest scripts/mod_engine/cases/orchard.json` with Harvest With Ease and Tree Harvester. The center must replant and yield one wheat. All seven adjacent ripe crops and the unripe control must stay unchanged. The tree trial is the same crouched cut and standing control as in `harvest.json`. The standard area cases continue to require all eight pickups.

## Check passengers and herd reactions

Use a fresh creative-enabled superflat test world and the read-only 1.15 world probe. The fixture switches to survival before using the items or interacting with animals. The cart, herd and later pen occupy different floors.

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --settle 5 \
  --out build/pack-pasture-01 --build pasture-01 --name pasture \
  --slugs dismount-entity,collective,herdspanic,cloth-config,cut-through,puzzles-lib,forge-config-api-port,adventurez,immersive-melodies,fabric-api \
  --registry-check --frame-capture --canvas-capture --world-probe build/world-probe-1.15.jar \
  --superflat --experimental-world --wait-ticking --item minecraft:stick \
  --profile-join --profile-server --profile-interactions --profile-server-play --profile-us 5000 \
  --menus scripts/mod_engine/cases/field-menus.json --recipes scripts/mod_engine/cases/field-guide.json \
  --pasture scripts/mod_engine/cases/pasture.json --entities scripts/mod_engine/cases/deer.json
```

The menu action `{"escape":true}` is allowed only as the last step. It waits for return to the world before checking the selected stack on both sides. The flute trial selects a specific MIDI track and requires active playback metadata. Audio output needs separate evidence.

A plain click on the cart must keep the chicken seated. A shift-click must release that same chicken. Check the identities of both the released bird and empty cart again after a real save, disconnect and rejoin. The grass trial aims through intact vegetation at a sheep. Require the hit recorded against the player, one point lost only by the target, a matching attacker on the moving unhurt sheep, an unaffected cow and zero block hits. Collection and review check the complete set of requested trials and images.

## Feature checks

Use `--migrations FILE` after installing a mod with saved-data upgrades. The driver tests the installed client fixer after world entry. Each row supplies an input ID, an exact expected ID and source and target data versions. Include a control before the version boundary. The item path uses a fresh NBT stack. The structure path uses a single-state palette through the native updater. Neither edits the world. Keep the actual in-world feature checks for each mod.

```json
[
  {"kind":"item","input":"minecraft:chain","from":4539,"to":4540,"expected":"minecraft:chain"},
  {"kind":"structure","input":"minecraft:chain","from":4540,"to":4541,"expected":"minecraft:iron_chain"},
  {"kind":"entity","entity":"minecraft:falling_block","field":"BlockState","input":"minecraft:lava","from":5005,"to":5006,"expected":"minecraft:lava"}
]
```

For Fabric event diagnostics add `--event-listeners`. The live report stores `bootListeners` when the server worker is ready and `joinListeners` after entry. Both snapshots include the client and server. Compare the classes that registered listeners and the order of the active callback objects. A missing `sameOrder` means the dispatch target could not be inspected, as with a custom invoker. The snapshots read initialized Fabric API classes without calling listeners or loading classes. They cannot establish invocation or functional compatibility.

Run `node scripts/mod_engine/probe/check_runtime_events.mjs` with Chromium on PATH or set `CHROME_PATH`. It compares the console and exception records used by the harness in a temporary page and worker before and after limiting the browser inspector’s duplicate stack metadata to eight frames. It checks logged errors, an uncaught exception, a rejected promise, Java throwable frames, a 48-frame JS stack and sampling of compiled Java. CPU profile depth, exception descriptions, Java stack capture and event subscription are independent of this setting. Older browsers without the optional protocol command use their usual settings. See `inspector` in the report for the applied sizes.

Use `--frame-capture` if the Chromium screenshot command stalls while the game remains responsive. It takes the second distinct frame from a short compositor stream. After a 45 second timeout it opens a new stream once. The capture fails if no fresh frame arrives. It leaves WebGL and canvas settings alone.

Add `--canvas-capture` for screens drawn entirely in the game. This reads the native-size game canvas on an animation frame and lists those images in `canvasCaptures`. If the center is covered, the canvas differs from the viewport or the middle row stays blank, the normal screenshot path runs instead. Omit this flag when testing browser overlays or page controls.

Each new live run records archive SHA-256 digests. A copied corpus file must match the local corpus manifest. An ambiguous filename with conflicting content stops the check before the browser starts. The optional observer digest is separate.

For a slow client initializer, add `--profile-startup`. The driver records a V8 CPU profile at 2 ms sampling intervals from navigation until the first requested screen. Use the adjacent `-methods.json` file to resolve sampled `jvm__` names to Java methods. These are client samples. Server work runs in a separate worker. Record separate build labels for profiled and unprofiled checks, and keep both files under `build/`.

For recorded phases, `observations.json` also lists the twelve largest self and inclusive time estimates. Recompute those diagnostics across existing packets with one in-memory site hash cache per invocation.

```sh
node scripts/mod_engine/profile_report.mjs build/pack-*/review-input.json > build/profile-cost.jsonl
```

Each line identifies a build, distribution and recording. The tool checks the staged tree and packet digests before processing a recording. It attributes the interval between samples to the earlier stack. Durations are microseconds of sampled elapsed time, including idle periods. Long gaps over 100 ms and the unsampled start and end remain separate. Backward timestamps cannot count overlapping intervals twice. Recursive methods contribute only once per stack to inclusive time. Inclusive values for different frames can overlap. Use these estimates to prioritize profiling. The raw sample counts and gameplay checks alone supply the review inputs. A timing report never awards compatibility.

Use `--profile-create` to capture the client from the single-player click to the world creation screen. The `-create.cpuprofile` and `-create-methods.json` files include client data pack and tag loading. A JVM loop abort ends the wait, preserves the profile and fails the run even if rendering resumes. The profile helps diagnose loading and does not prove world entry or interaction.

Use `--profile-join` to include client work like ingredient and recipe registration that happens after the title screen. This captures a separate `-join.cpuprofile` from the Create World click until the player appears in the world or the check fails. You can enable both profiles on the same run.

The default interval is 2,000 microseconds. Use `--profile-us 6000` on long generation runs to reduce sampling and export costs. Short calls may then go unsampled and cannot be claimed from the trace. Reports record the requested interval for each profile. A profile export gets four minutes, including a paired restart if requested. Ordinary inspector calls keep their original limit.

Use `--profile-server` for the integrated server during that same interval. It can run alongside the client profile. The driver locates the live server VM, samples it and looks up the method labels in that worker. Profiles and labels from different VMs are independent. For a review with a `serverMethods` list, include both the `-server.cpuprofile` and `-server-methods.json` digests. The auditor rejects a method seen only on the client. The samples can establish that a library ran during a feature test. The feature still needs separate gameplay evidence.

Use `--profile-interactions` to sample the client from the first inventory check through the last requested interaction. Record `interactionMethods` with digests of `-interactions.cpuprofile` and `-interactions-methods.json`. An attributed method must occur on a sampled stack in that interval. This option requires interactions in one page lifetime because reloading resets the method labels.

Add `--profile-server-play` to capture the server during interactions. A review can require `serverPlayMethods` with the corresponding `-serverPlay.cpuprofile` and `-serverPlay-methods.json` digests. Keep the profiles from each VM and interval together. An entry sample cannot prove the trade code ran later. A profile that fails to finish is unavailable for attribution.

On local Chromium use `--inspector-pipe` for continuous recordings, especially when an individual CDP response can exceed the WebSocket payload limit. Chrome sends the page and worker messages over its child process pipes. This avoids reopening the profiler while game code is running. Keep enough memory for the entire profile and its parsed tree. An invalid, oversized or incomplete reply fails the connection. Pass `"inspector-pipe":true` in a batch plan and omit `split-server-profile` for a single recording per phase. The batch records the transport and includes the driver and flags in its reuse checks.

Check both connections with disposable Chromium profiles. The second probe also verifies a 129 MiB worker reply byte for byte.

```sh
node scripts/mod_engine/probe/check_runtime_events.mjs
node scripts/mod_engine/probe/check_runtime_events.mjs --inspector-pipe --large-reply
```

To bound peak export size, use `--split-server-profile` with either or both server options. Keep the same sampling interval. The driver requests a stop and immediate restart every 10,000 sample intervals or 60 seconds, whichever comes first. The first recording keeps its filename. Later recordings add `-part-2`, `-part-3` and so on before each extension or `-methods.json`. Hash every part and its labels. Keep each tree separate because node IDs restart.

The report contains the actual time bounds and sample count of every part. Observations show the total time between recordings in `hotspots.betweenUs`. A large export can delay the next recording. The auditor checks the ranges, labels and totals before using a method from that phase. A gap supplies no samples. A failed export fails the run.

New recordings also list the defining modules of class names in the profile. When the profiler stops, the driver walks classes already defined in that VM and compares both owner and source archive against the loader's file and class entry. In `observations.json` each phase with this information has a `byModule` list sorted by its largest method sample count. A nested library keeps its own ID and parent. The raw method counts remain available even for unassigned frames.

A `mergedName` marks a name shared with one recorded merged handler. Overloads cannot be distinguished in this profile format. Ambiguous merged names stay unassigned. Use this index to find relevant stacks, then inspect the handler signature, loader, exact phase, actions and outcomes. An index entry does not award a pass or substitute for a review.

### First-join inventory

Use `--scenario scripts/mod_engine/cases/starting-inventory.json --item minecraft:stick` in a fresh survival world. The ordinary inventory probe must use an item distinct from every configured starting item. The driver checks the exact food stack and equipment in the inventory screen and on the server, selects the food using a number key, creates hunger, and uses the held item. It requires a one-item decrease and a food increase, then saves, disconnects and verifies the remaining stack and gear on the next join. A second grant, wrong slot or missing item leaves a gap. Run this check before any other action that changes the inventory.

Combine it with `--market scripts/mod_engine/cases/named-market.json` to check a villager summoned without a supplied name. With `named` enabled, a nonempty custom name must appear on the client, match the server selector in the isolated stall and survive a real trade and a rejoin on the same villager UUID. The driver checks for an empty payment slot to avoid replacing starting supplies. The original offer, experience, payment and result checks still apply.

### Villager jobs and commerce

Pass `--market FILE` with a job site block, expected profession and the complete novice pool. Each expected row includes the exact single payment, output and villager XP. Use a fresh world with a free trading platform. The case may also name a trade refresh button and a second trading block and its screen. Substitute the actual registered IDs, widget and menu names in this example.

```json
{
  "job":"example:table",
  "profession":"example:merchant",
  "offers":[
    {"cost":{"id":"minecraft:emerald","count":3},"result":{"id":"example:snack","count":1},"xp":2},
    {"cost":{"id":"minecraft:kelp","count":8},"result":{"id":"minecraft:emerald","count":2},"xp":1}
  ],
  "refresh":"RerollButton",
  "post":{"block":"example:counter","screen":"CounterScreen"}
}
```

The driver places the job block in survival, checks an unemployed villager acquired the profession and opens the normal trade screen. When configured, it must find a new exchange within four refreshes and buy that specific offer through the second block. Reordering or removing old offers, changing only XP and adding duplicates do not qualify. On reopening, the driver finds the required offer in the current list, clicks its active button and checks the exact payment and result slots before taking the output. It verifies server inventory changes and villager XP. After rejoining it checks the original UUID, profession, trade use and XP. World Probe 1.7 and later record main-hand interaction events on each side. An empty offer list fails even when both sides saw the interaction.

The offline market audit reconstructs the offered rows, identifies the first genuinely new exchange after a requested reroll, checks the post button and follows the result from the preview to the player. It compares the entire client list after reopening with the server's serialized offers on both sides of the save. A changed order alone leaves a gap. For a complete transaction `inspect_actions.mjs --brief` prints `exchange` with exact cost, result, experience and uses. Use those values when writing the review. Always check the frames for the menu, selected trade and retrieved item.

To combine this check with workstations and survival crafting, build World Probe 1.13 as `build/world-probe-1.13.jar` and run the 27-target plan below. This uses separate saves for the loaded workstations and the completed exchange in a single world. Inspect the before and after inventory, transfer, placement and market frames. The earlier local-220 run used World Probe 1.12 and the driver from `2f1dbb7`. That run remains partial for refresh because the two offers traded places.

```sh
node scripts/mod_engine/run_packs.mjs --plan scripts/mod_engine/cases/emporium-pack.json \
  --url "$url" --site build/site --prefix emporium-01 --jobs 1
```

The fixture sets the time to 13000 before payment so a daytime restock cannot clear the use count between observations. A server data predicate checks the same villager UUID, purchase, sale and single use both before saving and after rejoining. The report preserves both serialized offer lists.

### Compare two generators

Use the same fixed seed for both sessions. Build World Probe 1.12 as `build/world-probe-1.12.jar` using the command below. The new observer records the selected noise settings, seed from the server level, climate samples at three fixed positions and providers for four world generation resources. It runs on startup without requesting any terrain.

```sh
plan=scripts/mod_engine/cases/relief.json
python3 scripts/mod_engine/probe/template_cases.py --plan "$plan" --jar "$MC_JAR" \
  --libraries "$GAME_LIBS" --upgrade-blocks
node scripts/mod_engine/run_packs.mjs --plan "$plan" --url 'http://127.0.0.1:8264/?webgl&seed=8675309' \
  --site build/site --prefix relief-01 --jobs 1
node scripts/mod_engine/compare_terrain.mjs --site build/site --target tectonic \
  build/pack-relief-01-valley build/pack-relief-01-slopes > build/terrain-delta.json
```

The comparator rechecks completed evidence for the selected site. It needs clean sessions with matching driver, browser, environment, observer, scenario, archive hashes and load order, with one extra target and JAR in the second run. For this reason each new `batch-input.json` includes a digest of the shared inputs. Older bundles cannot supply this comparison. The tool compares generated chunk centers at identical overworld coordinates and lists changed biome, height and surface observations. It reports zero differences as such. A changed generator resource or a numeric difference earns no gameplay credit by itself. Review the client and server checks and images in both runs.

### Landscape checks

Pass `--landscape FILE --world-probe build/world-probe.jar` to check a known overworld location. Use regular terrain. The measured center is block (8, 80, 8) relative to the chunk's horizontal origin. For a biome replacement, also run the same seed without the rule and preserve the control's chunk events.

```json
{
  "chunk":[0,5], "radius":2, "biome":"minecraft:cherry_grove",
  "blocks":["minecraft:cherry_leaves","minecraft:bamboo"],
  "spread":{"minecraft:villages":[68,16],"minecraft:igloos":[64,16]}
}
```

World Probe 1.8 reports the actual random spread spacing and separation in the server registry. The optional `spread` map sets expectations for these pairs. The client reads only loaded columns within the given radius in chunks. Each requested block must be at the visible surface in the specified biome, with independent block and biome checks on the server. Inspect the close views. Combine with `--visit` and a template index to check actual generation under the changed settings.

For a generated landmark in another dimension, include `dimension` as in `cases/city.json`. The optional `inspect` entry runs a server debug command at the measured chunk. It accepts only `<name> debug` and checks the named fields in new server output. A value like `lcmt:*` requires a complete identifier in that namespace. The city case requires the correct two chunk coordinates, a city flag, the add-on style and an independently confirmed roof. Review the overview and close views as well. A style mismatch fails the check even when a building is visible.

In dimensions with a ceiling the harness looks for a view below the roof. Empty columns at the edge of an island supply no terrain evidence. When the search finds only empty columns it records a failure and continues the remaining visits.

While polling, the driver reuses parsed events from the unchanged prefix of the live log. It checks earlier lines for changes on each poll, rebuilds if necessary and resolves pending pieces against newly arrived structure starts. The final report still reads the entire log independently.

After travel, the survey waits up to `WORLD_MS` for all 25 client samples, the server's center column and, for a structure, the matching generated start. The report records missing samples as the chunks arrive. A late response fails the survey. A surface visit checks the eye position and the first six blocks of the sightline before moving the camera. For close views, rank the original confirmed columns and up to 24 further matching samples from those server-checked pieces by open space. The choice is fixed before capturing. An extra column requires a new server block confirmation, a repeated client block read and a rendered section. Any mismatch fails the check. Inspect both the full view and any close view, even if all mesh checks passed. A flat region covering at least one percent of the frame can indicate a gap. The driver saves suspect frames, waits for two consecutive clear images within the capture budget and records each attempt. A clear frame alone cannot establish correct rendering.

The survey records 25 nearby columns around the camera before a surface overview. When the image contains a large contiguous flat region it repeats those observations after the capture sequence. The readings distinguish a missing generated column, an empty column, a missing client chunk and an unbuilt mesh. With all four nearby samples, the camera tries 76 and 90 degrees at 16 blocks above the subject. When the surface drops eight or more blocks, it first tries a centered view from 12 blocks up to keep distant corners inside the rendered area. A close-up can move a block to either side of a wall before capture. Both columns must have full air clearance through eye height and the server must still confirm the original block. It stays fixed for the entire sequence. The 120-second limit, required clear images and block tests still apply.

### Diagnose skipped structure entities

World Probe 1.10 emits `WEBCRAFT_LAYOUT` for every generated start with named single-template pieces, including those after the twelfth sample. Each layout reports the named and total piece counts. Names and frequencies are useful for tracing suspect data. Only observed transforms, block matches, server assertions and images can support a gameplay review.

Compare the archived structures with the game and the compact converter in one JDK 25 process. The temporary package name keeps the port class separate from the official classes in the signed client. The registry controls decode a pig and reject a missing identifier. Only missing or blank IDs are compared. Each converter receives a fresh copy of the complete structure. JARs from the corpus are read as ZIP data and never added to the class path.

```sh
set -eu
d="$PWD/build/structure-entities"
cp="$MC_JAR:$GAME_LIBS/*"
mkdir -p "$d/compare"
sed 's/^package net.minecraft.util.datafix;$/package webcraft.probe;/' target_teavm_263/src/main/java/net/minecraft/util/datafix/DataFixers.java > "$d/DataFixers.java"
javac -proc:none -cp "$cp" -d "$d/compare" "$d/DataFixers.java" \
  target_teavm_263/src/main/java/dev/browserport/datafix/LegacyItems.java \
  scripts/mod_engine/probe/{StructureEntityIds,StructureItems}.java
(cd "$d" && java -Xmx1500m -XX:ActiveProcessorCount=2 -cp "$d/compare:$cp" StructureEntityIds results.tsv ../mod-corpus/jars/*.jar)
(cd "$d" && java -Xmx2200m -XX:ActiveProcessorCount=2 -cp "$d/compare:$cp" StructureItems ../mod-corpus/jars/*.jar)
```

In `build/structure-entities/results.tsv` each row contains the archive, template, data version, entity index, game ID and unresolved flag, followed by the port ID and unresolved flag. Matching unresolved IDs diagnose a data problem. They do not grant a pass or suppress a server warning.

`StructureItems` separately compares item stacks across data version boundaries. It checks the complete top-level `item` and `Items` stacks in structure block entities from templates older than 3833. An unexpected field, deletion, size change or metadata mismatch fails the comparison. The signed game can report parse errors on the deliberately unknown block entity in the boundary cases. These comparisons exercise Java conversion alone. An actual generated structure needs separate gameplay evidence.

### HUD and tooltip checks

For example, run a display pack with the same unmodified items and effects across builds.

```sh
node scripts/mod_engine/live_check.mjs --url 'http://127.0.0.1:8264/?webgl&seed=8675309' \
  --out build/display-check --build display-check --name display \
  --slugs status-effect-bars,statuseffecttimer,durability-tooltip,shulkerboxtooltip \
  --superflat --item minecraft:stick --world-probe build/world-probe-1.6.jar \
  --display --registry-check --frame-capture --canvas-capture --profile-interactions
```

The driver verifies component values and counts on the server, selects each item and checks its identity on both sides. It records a control frame, a ticking Speed II effect, normal and Shift tooltips for five stacks, then confirms removal of the effect. The inventory must stay unchanged. Review the actual frames for mod-specific information such as the two item stacks in the shulker box and the durability of the damaged pickaxe. The automated checks establish the inputs and state transitions. A vanilla tooltip or a sampled method alone earns no display credit.

### Neighbor interactions

Pass a JSON array with `--pairs FILE`. For a diagonal pair, supply the two boolean connection properties in placement order. For a toggle, supply a single property that must change on both adjacent blocks during one click. The item and the placed registry key can differ.

```json
[
  {"item":"minecraft:oak_door","toggle":"open"},
  {"item":"minecraft:oak_fence","block":"diagonalfences:minecraft/oak_fence","diagonal":["north_west","south_east"]}
]
```

The driver places both blocks in survival, checks item costs, reads the client block states and asks the server for each property separately. Toggle cases require a second click to restore both blocks. Removing the near block must leave the far block disconnected. Inspect the joined and separated frames for geometry. Unrelated properties and missing fields never stand in for a false value.

### Splitting double slabs

Use `--slabs scripts/mod_engine/cases/slabs.json` with KleeSlabs, Balm and Fabric API. Each entry names a slab block and a survival tool. Include only one mod that changes slab breaking in an attribution run.

Each trial places two slabs with separate clicks and checks both inventory costs. The driver aims at the north face of the double slab and records the exact hit point again before mining. A top hit must leave the bottom slab. A bottom hit must leave the top slab. The client and server must agree about the remaining half and its subsequent removal. The player must collect one slab after each break. Review the frames for both orientations and tools.

### Zoom and brightness keys

The Kotlin adapter trial uses `--key-trials scripts/mod_engine/cases/lens-rebound.json`. The original `lens.json` records a conflict on C with the built-in zoom. Use the key settings screen to assign a free key in the new profile, then check the changed mapping and the full field of view sequence.

Use `--key-trials scripts/mod_engine/cases/view.json` with Just Zoom, Konkrete, Full Brightness Toggle, Collective and Fabric API. The driver records the installed key map and uses physical key events while the player faces a target in survival. Missing, duplicate, unbound and conflicting letter bindings fail the trial.

Each input requires three images and three measurements. Holding zoom must reduce camera FOV by at least a quarter and releasing must restore it within 0.05 degrees. The brightness toggle must increase gamma by at least one and then return it to the original value. Screen trials specify a class and check that Escape returns to gameplay. The driver measures again after the transition, checks the player's survival position and target block on the server, and never writes the measured options. The report checks the bindings, transitions, observations and images again. Inspect all three views before awarding a verdict.

When a default key conflicts, use an explicit `assign` letter as in `cases/view-rebound.json`. The test clicks through Options, Controls and Key Binds, finds the named row, selects the change button and presses an unused letter in the private test profile. The audit requires all other key mappings to remain unchanged. The normal physical input and gameplay checks still apply.

### Merged experience and pickup

Use `--xp-orbs` with Clumps on a fresh world. The survival player observes a glass chamber from ten blocks away. The driver checks an empty chamber, summons an orb worth two, and only adds a second worth three after both sides confirm the single orb. There must be exactly one orb worth five. The server must report one entry for each original denomination in the merged data.

After saving and reopening the world, the orb must retain its UUID, value and both entries. The player then moves into the chamber. The orb must disappear on both sides, the total must rise from zero to five and the client bar must show five sevenths of level zero. The report records a frame, the client observations, the server conditions and replies for each phase. Review the frames, the save sequence and the interaction profile before deciding the verdict.

### Place and recover displayed equipment

Use `--recipes scripts/mod_engine/cases/keepsakes.json --menus scripts/mod_engine/cases/keepsake-menus.json --entities scripts/mod_engine/cases/deer.json --world-probe <jar> --wait-ticking --superflat --item minecraft:stick` with AdventureZ, Immersive Melodies, Simple Hats, Fabric API and Cloth Config. The third recipe's `exhibit` identifies a living display entity, a wearable item and its saved list field. A survival use must consume the crafted display. The driver records the targeted entity UUID and renderer, the equipment slot, server data and inventory counts before and after the player equips it, rejoins and retrieves the item. Empty-slot serialization errors still fail the run. Inspect the screenshots for both equipment states as well as the two item screens and the named animal.

### Distinct End portal eyes

Run End Remastered (`endrem`) with `--portal scripts/mod_engine/cases/portal.json --world-probe build/world-probe-1.13.jar`. This case uses a separate save because the rejected item must remain in the selected hand across a disconnect. Run with the same profile and registry evidence as other packs.

The driver builds an empty inward-facing vanilla frame and confirms all twelve sides and nine interior cells. The player aims at each top surface and uses eleven distinct eyes. The twelfth attempt reuses the first kind. Matching client and worker interaction events must show the exact input, face and position. The duplicate must remain in hand without changing the last frame or opening the portal. After reopening the world, the server must still report the saved eye ID in every occupied frame. The client must agree on block type, orientation and eye state. The last unique insertion must then consume exactly one item and activate all nine portal cells on both sides. Inspect the three portal images and the interaction log before drawing a verdict.

### Sitting and moving containers

Pass `--handling FILE` with a JSON array. Each case supplies a block and either the expected vehicle ID or a unique item stack to move. For example, with Sit, Carry On and Ecologics, save this as `build/relocate.json`.

```json
[
    {"block":"ecologics:azalea_slab","vehicle":"sit:entity_sit"},
    {"block":"minecraft:barrel","item":"minecraft:amethyst_shard","count":7}
]
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/objects --build objects-1 \
  --name objects --slugs bl4cks-sit,carry-on,ecologics --item minecraft:stick \
  --handling build/relocate.json --frame-capture --registry-check
```

In survival the player targets the top face with empty hands. A seat check requires the expected client vehicle at the seat, its UUID on the server, a third-person view and removal of the vehicle after dismount. For a container, the driver supplies only the starting block and stack. It uses Shift and right click for pickup, then places the object on the opposite side. It checks for an empty source, exact item counts in the destination and absence of duplicate items on the player. It repeats these checks after a save and rejoin. Review the pictures to verify the carried object and sitting pose.

### Command-driven redstone

Use `--signals FILE` to test a command that changes a sensor's output. The driver sets up a sensor and an adjacent lamp on the test platform. It never sets the output property or lamp state. Every step requires a fresh exact reply, a separate query, matching properties on both sides and a crosshair hit on the sensor. Adjacent steps must change the query response, output and lamp state. With `reopen`, the query and both block checks run a second time after a save and reload, without repeating the command.

For example, save the following as `build/signals.json`. Use English and the default season durations.

```json
{
    "block":"sereneseasons:season_sensor",
    "mode":{"season":"1"},
    "query":"season get",
    "steps":[
        {"set":"season set mid_winter","reply":"Set season to Mid Winter","prefix":"Current season is Mid Winter,","value":"0","lit":false},
        {"set":"season set mid_summer","reply":"Set season to Mid Summer","prefix":"Current season is Mid Summer,","value":"6","lit":true,"reopen":true},
        {"set":"season set mid_autumn","reply":"Set season to Mid Autumn","prefix":"Current season is Mid Autumn,","value":"0","lit":false}
    ]
}
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/signals --build signals-1 \
  --name seasons --slugs serene-seasons,seasonhud-fabric,snow-under-trees \
  --signals build/signals.json --frame-capture --registry-check --item sereneseasons:season_sensor
```

Inspect the screenshots for changes in the HUD and lamp. This test alone cannot establish a change in snowfall or crop growth.

Use `--canopy` in a cold biome or end the signal test in winter. In a fresh test world this builds a grass plot under a 12 by 12 roof of persistent leaves. It checks 100 empty interior columns, starts precipitation, then waits for snow on the ground. The client and server must agree on the grass, snow, gap and leaves before saving and after reopening at the same location. Inspect `canopy-snow`, `canopy-restored` and the server log for chunk save errors. The test never places snow or sets the snowy property. When combining this with `--uses`, finish the item and reload checks before the precipitation test. The driver leaves the weather clear.

### Storage and crafting

For `--storage` the driver finds two items absent from the player's inventory and verifies the starting counts of three and one. This keeps earlier withdrawals from being counted as control items when combining `--terminal` and `--storage`. The driver records both IDs and checks exact inventory totals after each move and after rejoining.

The harness runs mouse, keyboard and chat input in a fresh Chromium profile. Set `--item namespace:name` to choose the item. `--storage` adds a deposit, save and quit, reload and withdrawal to `--play`. It requires a block with an inventory visible to the server's item predicate. It checks the cursor and both slots as well as the server's counts in the block and player. A separate control item must survive. Review the screenshots for the placed block and its menu. Renderable section geometry alone cannot prove a particular model was drawn.

For `--recipes FILE` pass an array of 2×2 survival recipes, with hotbar ingredients placed by command. Each `grid` uses row order with null gaps. The driver clicks the real crafting slots, checks the preview and collects the output. It verifies the change in server counts. Use `"eat": true` for a single serving to also verify consumption and hunger.

Use `--recipes scripts/mod_engine/cases/computer.json` with CC: Tweaked and Fabric API for a programmable block. The player crafts and places the computer, then types into its terminal to assign a label and switch a lamp on and off. After a save and reconnect the player asks the computer for its label. The case names the screen and text classes for read-only line inspection. All commands run through the keyboard. The test requires fresh prompts, new replies, the same server computer ID and label, and client and server agreement on the lamp before and after each transition. Review the paired screen and lamp captures for all four stages, as well as placement, crafting, removal and the world reload.

After opening a computer, the driver allows at most two minutes for a boot prompt and 30 seconds per command. A timeout fails the run and records the pending command, screen and terminal text when the display is still readable.

The crafting, armor, container and station checks wait for the game to highlight the requested slot before clicking it. Each click is sent once. For crafting the driver verifies the cursor, each ingredient source and the entire grid after pickup and deposit. The driver sends ingredient setup and independent server predicates together. It adds the initial output count when it fits within the nine-reply limit. A full grid gets a separate count. After each ingredient click, the next move waits for pointer release and the preceding inventory change in one observation. The report retains the cursor, every cell, each ingredient source and the ingredients still present at preview time. The offline check reconstructs all transfers independently. A timeout during a move leaves that recipe unverified.

```json
[
  {"grid":["minecraft:acacia_log",null,"minecraft:acacia_fence"],"output":"mcwfurnitures:acacia_coffee_table"},
  {"grid":["farmersdelight:cabbage_crate"],"output":"farmersdelight:cabbage","count":9},
  {"grid":["minecraft:bread","farmersdelight:beef_patty"],"output":"moredelight:simple_hamburger","eat":true}
]
```

For a 3×3 grid set `table` to true. The driver builds a station, opens it with a right click and moves the ingredients from the main inventory. Set `place` to true to place one crafted block in survival, check both copies of the block and its cost, and break it in creative. For a stateful block, add `"toggle":{"property":"open","before":"false","after":"true"}` to require two right clicks with the expected server transitions. A conflicting preview fails the run. With an empty cursor the driver closes the menu, verifies the count stayed unchanged and continues testing the remaining recipes.

If the installed pack converts a vanilla table on first use, add `--workbench-conversion visualworkbench:minecraft/crafting_table` with the expected replacement ID. This requires a table recipe. Before supplying ingredients the driver checks the original block, aims at it with an empty hand and right clicks once. Both sides must see the new block with no menu open. The following click must still open a working crafting screen. Use the station checks below for persistent inputs.

Use `"pair":true` on a placement recipe yielding two or more blocks to check connections. The player places two neighbors from the crafted stack and breaks one. The player aims at the second block’s selection shape from the comparison position. Compare the `pair` and `single` captures at the same camera position. Check the visible shared edge and the restored border before claiming connected texture support.

To target a placed block the driver reads its outline at the test position. It aims at the center of a solid part and checks the actual crosshair hit before sending mouse input. It reads the shape again after a toggle or game mode change. A ray through a gap between steps or through an open doorway cannot authorize the next click.

Read standard shaped and shapeless recipes directly from the locked archives with `probe/recipe_cases.py`. Specify the slug, recipe ID and one of `craft`, `place`, `open` or `eat`. Each case checks the primary JAR digest. Use a manual grid and a known valid ingredient for a tag or alternative. Select a control item for the initial inventory check.

The generator compares literal grids across all selected primary archives. It accounts for mirrored patterns, shifts within the grid and unordered shapeless inputs. If a second recipe could return another stack or a different quantity, choose a distinct recipe. For example, the locked Stoneworks archive declares two outputs for a square of four calcite blocks. This check cannot resolve tags, custom recipe types or conditions. Always require the live crafting preview and the server count.

```sh
python3 scripts/mod_engine/probe/recipe_cases.py --out build/builders-unique.json \
 --case macaws-paths-and-pavings mcwpaths:oak_planks_path place \
 --case macaws-roofs mcwroofs:oak_roof place \
 --case macaws-bridges mcwbridges:oak_log_bridge_middle place \
 --case macaws-fences-and-walls mcwfences:oak_horse_fence place \
 --case macaws-holidays mcwholidays:blue_candy_cane_block place \
 --case moar-concrete moarconcrete:blue_concrete_bricks place \
 --case macaws-furniture mcwfurnitures:oak_stool_chair place \
 --case macaws-stairs mcwstairs:oak_loft_stairs place \
 --case macaws-lights-and-lamps mcwlights:oak_tiki_torch place
node scripts/mod_engine/live_check.mjs --url "$url" --out build/builders --build builders-1 --name builders \
  --slugs macaws-paths-and-pavings,macaws-roofs,macaws-bridges,macaws-fences-and-walls,macaws-holidays,moar-concrete,macaws-furniture,macaws-stairs,macaws-lights-and-lamps \
  --frame-capture --item minecraft:stick --recipes build/builders-unique.json
python3 scripts/mod_engine/probe/recipe_cases_test.py
```

For a sequence of right clicks on a single position, save the following array and pass `--uses FILE`. The first click targets the floor. Subsequent clicks target the block above it. The driver equips each input, checks the server before and after use, waits for the expected client block and looks for a rendered section. Inspect the screenshots for the actual block appearance. The default cost is one item. Set `consume` to false for an item that should remain in the inventory. Set `reload` to true to repeat the block checks after Save and Quit and rejoining.

```json
[
  {"item":"minecraft:oak_slab","block":"minecraft:oak_slab","state":{"type":"bottom"}},
  {"item":"minecraft:snow","block":"snowrealmagic:slab","reload":true}
]
```

For age-based crops, save this array and pass `--crops FILE`. Each plot names its soil, one seed, the growing block, the mature age and the expected produce. Run only in a disposable profile. The driver turns off random ticks to isolate fertilizer effects. It places the soil and supplies the inputs. Survival mouse clicks must plant the crop, use one fertilizer per application, and harvest the mature crop with an empty hand. The server must confirm the age seen on the client and a gain in produce with the crop replanted. The optional reload checks the mature plant before harvest. A successful run restores the old tick rule.

```json
[
  {"soil":"minecraft:soul_sand","seed":"minecraft:nether_wart","block":"minecraft:nether_wart","produce":"minecraft:nether_wart","mature":3},
  {"soil":"minecraft:farmland","seed":"ubesdelight:garlic","block":"ubesdelight:garlic_crop","produce":"ubesdelight:garlic","mature":7,"reload":true}
]
```

With Universal Bone Meal and Right Click Harvest, the first case requires both mods to work on nether wart. Include Ube’s Delight and Farmer’s Delight for the second case. Test other harvest handlers on a separate run to avoid attributing one callback to multiple mods.

Build the optional read-only Fabric observer with the same client, flattened library directory, loader and Fabric API used to prepare the engine. This adds a test archive outside the corpus. Its digest is recorded in the report. It listens for new chunks, valid structure starts and overworld ticks. It never requests a chunk or changes a block.

```sh
python3 scripts/mod_engine/probe/build.py --jar "$MC_JAR" --libraries "$GAME_LIBS" \
  --fabric-loader "$FABRIC_LOADER_JAR" --fabric-api build/mod-engine/fabric-api.jar --out build/world-probe.jar
node scripts/mod_engine/live_check.mjs --url "$url" --out build/storage --build storage-1 --name homestead \
  --slugs farmers-delight-refabricated,more-delight,appleskin,macaws-furniture,toms-storage,storagedrawers,mouse-tweaks \
  --world-probe build/world-probe.jar --storage --wheel --item farmersdelight:acacia_cabinet
node scripts/mod_engine/live_check.mjs --url "$url" --out build/visits --build visits-1 --name terrain \
  --slugs terralith,towns-and-towers,dungeons-and-taverns,natures-compass --world-probe build/world-probe.jar \
  --visit 'biome=#terralith:reference/all_with_structures,structure=#nova_structures:nova_structures_overworld,structure=#towns_and_towers:town'
```

`--wheel` requires `--storage` and a pack that supports scrolling items between inventories. Before each wheel step the game must report a hover over the intended player slot. The driver sends one wheel step, closes the menu and checks the server counts. It then scrolls the other way after reopening. Both actions must move exactly one item and leave the cursor empty before the normal deposit and reload.

Two more storage checks work without a standard container menu.

* Use `--face-storage storagedrawers:oak_full_drawers_1` for a single-stack drawer. The player places the block, right-clicks its front with a stack of three, saves, rejoins and left-clicks to withdraw one at a time. Emeralds are the default. When a merchant shares the save, the fixture chooses an item outside all planned prices and proceeds. It still requires an initial count of zero. Each step checks both the player's inventory and the server's block entity data. The check expects an item ID and a single `Count` field while occupied. The drawer and terminal tests keep the individual server replies for every batched inventory check.
* Use `--terminal FILE` for a storage network. The JSON describes a terminal, adjacent connector, Java screen class and first visible storage cell in scaled GUI units relative to the menu. For example, use `{"block":"toms_storage:storage_terminal","connector":"toms_storage:inventory_connector","screen":"StorageTerminalScreen","cell":[16,26]}`. Commands set up the backing chest and connector. Only the connector touches the chest. The player places the terminal in survival and uses its screen to deposit seven amethyst shards and retrieve them after rejoining. The driver checks the cursor, player slots, client blocks and actual chest contents. Inspect the network and menu screenshots as well.

For a filtered network use `--terminal scripts/mod_engine/cases/reserve.json` with the same backing chest. The player aims the configuration item at the chest and clicks a single visible control in the sidebar. The before and after images should show the reserve setting change. The server must persist the flag on the chest, keep all seven shards through a rejoin and allow exactly six to be taken. Retain the server and interaction profiles to confirm the position search, click and filtered extraction.

`--visit` needs the observer. The test cross-checks the dimension, position, generated chunk and natural surface at the result of each server search. A biome needs a matching client sample and server assertion. A structure needs a valid start with a matching key and chunk or bounds. Check the actual pieces and visuals separately. The reports preserve worker errors, failed prewarm, pack recovery, dropped Mixins, shader errors and missing resources even for a run that later enters a world.

Observer 1.5 also records Fabric block use callbacks, then returns PASS so that normal processing continues. The `generated.uses` array separates client and server events by process, item, hand, position and face. Callbacks only describe the attempt. A server block check and a rendered view are still required. The player chunk status includes a separate client load acknowledgement.

For slow travel, add `--play --wait-ticking` to a run with observer 1.5 or later. This requires a fresh server observation after arrival with the right dimension, an entity-ticking player chunk, loaded entities and an acknowledged, non-spectator player before checking placement. Bare `--play` still works without the observer. Both modes check the platform, camera angle, hotbar slot and top face of the target before clicking.

### Travel between placed blocks

Use `--registry-check` with any pack to compare item, block, entity type and block state numeric IDs after joining and again after the interactions. The probe reads the game tables in both processes, checks reverse lookups, and compares all slots, including the state properties used to decode chunks. It retains counts, digests and up to 64 mismatches for each table. Both VMs must have frozen their item, block and entity type registries. A disagreement fails the check even when the world opened.

Pass `--route build/route.json` for a block that opens a name editor on placement and lists named destinations on use. A test case for the Exploration pack follows.

```json
{"item":"waystones:andesite_waystone","edit":"WaystoneEditScreen","select":"WaystoneSelectionScreen","save":"Save","names":["alder","birch"]}
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/travel --build travel-1 --name route \
  --slugs waystones,balm --frame-capture --registry-check --item minecraft:stick --route build/route.json
```

The driver prepares floors and gives the player the blocks and experience. It places both endpoints in survival 16 blocks apart. It checks the cost, edits each name, clicks Save, and finds a uniquely labeled active button in the list. It checks the origin and destination on both sides of the connection, with no movement commands between selecting a destination and confirming arrival. The return trip must work after a save and rejoin. Inspect the list, the loaded blocks and both landings in the screenshots.

### Workstation persistence

Repeated deposits to one slot must merge. The driver withdraws from the actual saved slot and verifies the number remaining there plus the number on the cursor. When a large cursor needs several player slots, the driver uses an empty slot for each deposit. Each stack must respect its item limit. The cursor must empty and the server must confirm every resulting stack after the menu closes.

An empty menu must have no carried stack and no occupied station slots, both before filling it and after withdrawal. With `"repair":true`, the preview must show strictly less damage than the input. The damage must survive the reload, and the server must report that same value on the item taken into inventory.

For up to four workstations, pass `--stations build/stations.json` with the blocks, expected screen classes, input slots and optional output. Set `item` if the inventory stack places a different `block`. The test checks the cost against the item and requires the specific placed block in both VMs. The screen index includes result slots. Use survival items that are absent at the start. These cases use one save and reload for all four stations.

For a station that needs heat, see [cider.json](cases/cider.json). Run `--stations scripts/mod_engine/cases/cider.json` with AutoChef’s Delight and Farmer’s Delight. `heat.source` is the block to put under the station **after** reopening. `heat.output` identifies the one expected output stack. Use distinct input slots and specify the entire count per slot. The heated mode expects the server to serialize the inventory as `Inventory.Items` with byte `Slot` and integer `count`. The checks cover the unheated menu, saved inputs, cooked output, cursor movements and final inventory receipts. Confirm the actual renderer, server processing and handler execution before crediting a recipe change.

Use `--registry-check` with the stations to record the block each item points to in both VMs. A mod can change the field or override the getter without adding or renumbering any registry entries. The client and server must agree on both readings and the set of related names. The 1.6 observer logs `WEBCRAFT_TAGS` with the Fabric event side and whether the registry argument is present, and `WEBCRAFT_SERVER` for startup events.

```json
[
  {"item":"minecraft:crafting_table","block":"visualworkbench:minecraft/crafting_table","screen":"CraftingScreen","inputs":[{"index":1,"item":"minecraft:oak_log"}],"result":{"index":0,"item":"minecraft:oak_planks","count":4}},
  {"item":"minecraft:anvil","block":"easyanvils:minecraft/anvil","screen":"ModAnvilScreen","inputs":[{"index":0,"item":"minecraft:iron_pickaxe","damage":180},{"index":1,"item":"minecraft:iron_ingot"}],"result":{"index":2,"item":"minecraft:iron_pickaxe","repair":true}},
  {"item":"minecraft:enchanting_table","block":"easymagic:minecraft/enchanting_table","screen":"ModEnchantmentScreen","inputs":[{"index":0,"item":"minecraft:book"},{"index":1,"item":"minecraft:lapis_lazuli","count":3}]},
  {"block":"netherchested:nether_chest","screen":"NetherChestScreen","inputs":[{"index":0,"item":"minecraft:quartz","count":64},{"index":0,"item":"minecraft:quartz","count":64}]}
]
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/workstations --build workstations-1 --name stations \
  --slugs visual-workbench,easy-anvils,easy-magic,nether-chested,puzzles-lib,forge-config-api-port,fabric-api \
  --frame-capture --registry-check --item minecraft:stick --stations build/stations.json
```

The test supplies experience and the input stacks. It places every station in survival, opens each with an empty hand and clicks to move the inputs. Closed menus must leave the items in the block entity. The server's block data and player inventory are checked before and after rejoining. The reopened menu must show the same input stacks, counts and damage. A repair preview must reduce damage. The player takes the result where specified and withdraws the original stacks elsewhere. This requires an empty menu, no retained input in the server's block data and exact counts in separate inventory slots. Check the screenshots for the visible items above each station and any missing textures.

Add `--stations scripts/mod_engine/cases/repair-close.json` to exercise a repair that may change the station block and close the menu. The result's `hotbar` object names the first empty zero-based hotbar slot, an exact level cost and an optional replacement block. Another slot stays free to reopen the station. The driver confirms the result under the pointer and clicks it once. If the block leaves the menu open, it verifies the tool on the cursor before closing the menu. It checks survival levels, material count, tool damage, the exact destination and the total tool count on the server. It reopens the station at the same coordinates to verify an empty cursor, empty station, all 36 player slots and the level change. The ordinary withdrawal test still requires each cursor pickup and deposit.

### Workstations with visitors

Use an `activity` in place of a fixed output when a visitor processes a stored payment. The driver saves and restores the station before adding any visitors. A breeding test starts with three items, requires two adults and one baby with distinct UUIDs, and withdraws exactly one remaining item. An exchange starts with one item, which must disappear. Only a distinct output slot with a single allowed payout qualifies. Both tests compare the menu, server inventory and block data before the player retrieves the result.

For the feeding and bartering cases, read the reward bounds from the matching local game archive before play. The book entry produces an enchanted book.

```sh
python3 - <<'PY'
import json, os, zipfile
with zipfile.ZipFile(os.environ["MC_JAR"]) as jar:
    pool = json.loads(jar.read("data/minecraft/loot_table/gameplay/piglin_bartering.json"))["pools"][0]
rewards = {}
for entry in pool["entries"]:
    name = entry["name"]
    if name == "minecraft:book":
        name = "minecraft:enchanted_book"
    size = entry.get("modifier", {}).get("count", 1)
    if isinstance(size, int):
        size = {"min": size, "max": size}
    reward = dict(id=name, min=size["min"], max=size["max"])
    assert name not in rewards or rewards[name] == reward
    rewards[name] = reward
cases = [
    dict(block="animal_feeding_trough:feeding_trough", screen="FeedingTroughScreen",
         inputs=[dict(index=0, item="minecraft:wheat", count=3)],
         activity=dict(kind="breed", entity="minecraft:cow")),
    dict(block="barteringstation:bartering_station", screen="BarteringStationScreen",
         inputs=[dict(index=0, item="minecraft:gold_ingot")],
         activity=dict(kind="exchange", entity="minecraft:piglin", rewards=list(rewards.values())))
]
with open("build/visitors.json", "w") as out:
    json.dump(cases, out, indent=2)
PY
node scripts/mod_engine/live_check.mjs --url "$url" --name industry --out build/industry --build industry-1 \
  --slugs animal_feeding_trough,bartering-station,puzzles-lib,forge-config-api-port,fabric-api \
  --frame-capture --registry-check --superflat --item minecraft:stick --stations build/visitors.json
```

### Paid repairs and enchantments

Use `--stations scripts/mod_engine/cases/service.json` with the following pack.

```sh
node scripts/mod_engine/live_check.mjs --url "http://127.0.0.1:8264/?webgl&seed=8675309" \
  --name service --build local-service --out build/pack-local-service --settle 5 \
  --slugs enchanting-infuser,visual-workbench,easy-anvils,nether-chested,puzzles-lib,forge-config-api-port,fabric-api \
  --frame-capture --canvas-capture --registry-check --world-probe build/world-probe-1.8.jar --superflat \
  --item minecraft:stick --stations scripts/mod_engine/cases/service.json --event-listeners --check-factories \
  --profile-join --profile-server --profile-interactions --profile-server-play --profile-us 3500
```

The driver finds one active button of each requested class in the screen and its nested lists. It uses actual clicks and text input. Repair must remove all damage at the stated level cost. Selecting and applying an enchantment must consume additional levels. The server checks the exact enchantment ID, level and damage on the withdrawn item. Keep the filtered search, applied result and reopened screen in the review.

### Spawn controls

Use `--superflat --world-probe build/world-probe-1.15.jar --habitat scripts/mod_engine/cases/habitat.json` with Tiny Skeletons, Superflat World No Slimes and their locked dependencies. The driver builds a shaded enclosure in a fresh world and places a single adult as the initial target. It changes the difficulty to normal and uses a matching spawn egg on that adult in survival. A second, smaller entity must appear with the expected type, baby flag, health and renderer.

The next two eggs use the same floor block. Both clicks must consume a single egg. The blocked species must be absent immediately and after at least 20 more client ticks of the same resident. The positive control must spawn. Server counts and UUID lookups, the client render list and a full world reload must agree on exactly one adult, one offspring and one control. Review all captures and the event evidence before claiming a mod. A missing entity alone gives no credit.

For a comparison across world types, repeat with `--entities scripts/mod_engine/cases/protected-pens.json --wait-ticking` in a normal world. Keep the site, URL, ordered target list, exact archives and probe identical. Set `spawnControl` on the relevant review entries to the control build name and the SHA-256 of its `batch-result.json`, as in [this review](reviews/habitat-local-277.json). The audit opens and validates the independent recording again. It checks for varied terrain, two distinct spawns from the same egg types used in the flat world, consumption, and restoration of each UUID. All stages and sampled methods for the primary run still come from its own recording.

### Editable armor stands

Use `--superflat --world-probe build/world-probe-1.15.jar --statue scripts/mod_engine/cases/statue.json` with Armor Statues and its dependencies. The driver supplies an armor stand and a wooden shovel. It places the stand, waits for server-confirmed crouching with an empty hand and opens the editor by right-clicking. It selects the style tab in the running UI and requires a unique active Show Arms widget.

On the same stand the player enables arms, equips the shovel, saves, rejoins, retrieves the shovel and disables arms again. Six phases require the targeted client entity, the server's UUID-specific arm flag, the exact main-hand item and inventory totals. Inspect the editor, the shovel before and after the save, and the reset pose. Screen and widget names live in the test input.

### Smithing equipment

Use `--superflat --smithing scripts/mod_engine/cases/glow.json` with the mod that supplies the transformation and its locked dependencies. A case names `base`, `addition`, `output` and an armor `slot`. Supply `template` for a three-input recipe. When the item ID stays the same, supply a namespaced `flag` that must appear in the result's custom data. Keep the input slots and armor destination empty when combining checks.

The driver supplies the ingredients and table. Survival clicks must load each input, expose the preview, consume all inputs, move the result through the cursor, equip it and remove it after a reload. The client reads the flag from the stack. Server predicates check the component and item counts in inventory and on the player. Review both third-person images for the expected equipment, alongside the smithing screen, inventory and save sequence. This check covers equipment recipes without leftover ingredients.

For a matched visual trial, use `--smithing scripts/mod_engine/cases/gateway.json` on the [extended shader build](README.md#bake-a-locked-mods-registered-shader-pipelines). With `"compare": true` the player equips the original unmodified item from its input slot, checks the absence of the flag on the server, then returns the item before forging. Compare `smith-plain`, `smith-worn` and `smith-restored` at the same camera position with the HUD hidden. The slot checks alone cannot establish how the effect looks.

### Paintings

Run `--superflat --gallery scripts/mod_engine/cases/gallery.json` with the painting archive and Fabric API. The driver prepares a wall and supplies a variant stack for each size. In survival it checks the held component, targets the support, right-clicks and requires the item to be consumed. The targeted painting must match the expected position, dimensions and registry holder. The server confirms the saved variant for the same UUID. Save once, reopen, recheck all three identities, then break each with an empty hand and count the recovered items.

Alongside the action audit and human review, use Pillow to check every mounted and restored painting against the texture in the locked archive.

```sh
python3 scripts/mod_engine/probe/gallery_textures.py build/pack-local-279-gallery/gallery.json macaws-paintings
```

The comparison reads the original JPEG captures at a fixed 70-degree vertical field of view with the HUD hidden. For every texel it averages a 3×3 patch at the projected center. Each frame must have contrast and reach 0.92 centered RGB correlation. The output binds the report, JAR, source textures and captures by SHA-256. Keep it with the local evidence. This checks the three selected variants at this camera angle only.

### Shaping blocks with a crafted tool

Use `--superflat --recipes scripts/mod_engine/cases/shaping-tool.json --shaping scripts/mod_engine/cases/shaping.json`. Supply the tool through the ordinary recipe grid. The shaping case specifies a screen name, its dimensions, a stored item component and menu choices in GUI coordinates. Each choice needs its own expected block ID.

The player puts four loose blocks into the crafted tool, selects a variant, switches its connection mode, closes the screen and rejoins the save. Compare the held tool component before and after rejoining. Require the transformed stack in the reopened menu, remove it, and check both the cleared component and the original inventory slot. Then place two adjacent outputs and remove them one at a time. Review the close views of the preview, pair and single block for missing or incorrectly joined textures. A successful menu transition alone provides no rendering verdict.

### Grindstone and portable storage

Use `--superflat --world-probe build/world-probe-1.15.jar --workshop scripts/mod_engine/cases/artisan.json` with Grind Enchantments and Easy Shulker Boxes and their locked dependencies. For just the grindstone, use `cases/workshop.json` with Grind Enchantments. Start in a fresh survival world with empty hotbar slots 4 through 7 (zero based).

* Prepare a damaged, enchanted pickaxe, an ordinary book and 30 levels. Click the tool into the grindstone. First check the ordinary unenchanted tool preview. Adding the book must change the result to an enchanted book. Take it with the mouse and retrieve the stripped pickaxe. Verify the damage, transferred enchantment, book count and exact cost before and after rejoining.
* For the optional portable transfer, pick up all three shards and right-click the box in the inventory. Require an empty cursor and source slot and one matching stack in the box on both sides. Reopen the saved world, verify the same contents, right-click the box to withdraw them and return the shards to their original slot. The box must be empty again.

Commands supply only the trial inputs, XP and station. Each inventory check sends independent predicates together, including negative controls for extra books and loose cargo. Keep the menu captures and all server replies. Inspect both sets of transitions on the same save.

### Survival repair and rescues

Use `--superflat --world-probe build/world-probe-1.15.jar --recovery scripts/mod_engine/cases/recovery.json` on a new world with the matching mods. Each key selects an independent trial. The driver uses real mouse and keyboard input for item use. Commands prepare the inventory, apply damage and open the shaft. The observer records position, health and ground contact on the server every other tick when a player crosses the build limits or drops to two health points or less.

* Repair requires the same enchanted item and XP on both client and server. Ordinary use must leave 10 damage and 5 points unchanged. Crouched use must reduce them to 6 and 3. The saved item and XP must survive a restart.
* A single totem in storage slot 9 must survive a nonlethal hit. Neither hand can hold a totem. Check both post-damage events before regeneration changes health. A lethal hit must consume it and leave a living player with one health point, regeneration and absorption. Verify that no totem returns after reloading.
* For the void trial, remove the floor over a shaft through bedrock and restore it after the player falls. No movement command rescues the player. Require server samples below the world, above the ceiling and back on the original platform in tick order. Check the one-point landing and the saved position after rejoining.

For a separate trajectory, use `cases/recovery-low.json` to start at Y = -54 instead of 220. Only the initial platform changes. Both trials require the original altitude bounds, a one-health landing and the same floor on rejoin. Keep each result separate.

World Probe 1.17 adds diagnostic rows for failed landings. `WEBCRAFT_INCOMING` records the tick, Y, health, damage type, incoming amount, fall distance, ground state, dimension transition and invulnerability timer before damage. This listener always returns true. `WEBCRAFT_DESCENT` captures those positions and movement flags at the end of each tick during an excursion outside the build limits and for up to 400 ticks after return, ending at ground contact or death. The first row can include damage later cancelled. The survival and save checks still require their own independent observations.

To isolate each behavior, run `cases/flight.json` with Forgiving Void, Balm and Fabric API and `cases/rescue.json` for the repair and totem tests. The flight case requires a server NBT flag to be absent before the fall, set on two separate reads during the return and descent, and cleared after landing. The health, trajectory and save checks still apply. Report this combination separately from a larger pack that fails the same trial.

Keep all controls, server observations, screen captures and the reloaded world in the evidence. A failed or missing stage cannot establish a complete pass.

### Survival armor

Pass a list of one to four pieces to `--armor`. Each slot can appear once. This check expects each item to add at least one displayed point of armor. Use a fresh survival character. With `"crafted":true`, the input must come from a unique successful `--recipes` result in the player's main inventory. Otherwise setup supplies one piece in a hotbar slot. No command writes to a worn slot.

Save the recipe as `build/armor-recipes.json` and the four pieces as `build/armor.json`.

```json
[{"table":true,"grid":["minecraft:bone","minecraft:bone","minecraft:bone","minecraft:bone",null,"minecraft:bone"],"output":"immersive_armors:bone_helmet"}]
```

```json
[
  {"slot":"head","item":"immersive_armors:bone_helmet","crafted":true},
  {"slot":"chest","item":"advancednetherite:netherite_diamond_chestplate"},
  {"slot":"legs","item":"dragonloot:dragon_leggings"},
  {"slot":"feet","item":"minecraft:iron_boots"}
]
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/equipment --build equipment-1 --name equipment \
  --slugs immersive-armors,advanced-netherite,dragonloot,ukus-armor-hud,ukulib,cloth-config,fabric-api \
  --frame-capture --registry-check --item minecraft:stick --recipes build/armor-recipes.json --armor build/armor.json
```

Mouse clicks move each item into its armor slot. The test checks the source and cursor emptied, reads the player's armor and compares it with a fresh server attribute score. All prior pieces must remain in place after every transfer and after rejoining. Review the four tooltips, inventory preview and HUD separately. Equipping an item alone gives no evidence of a special effect, repair behavior or combat mechanic.

### Living entities

Save a list of entity types in `build/animals.json`. The driver uses the corresponding spawn egg unless an entry specifies a different `egg` identifier. Put a vanilla animal first when testing the interaction itself. Use small groups of land animals that fit a five-block-wide pen and accept name tags.

```json
[
  {"type":"minecraft:cow"},
  {"type":"naturalist:capybara"},
  {"type":"naturalist:deer"}
]
```

```sh
node scripts/mod_engine/live_check.mjs --url "$url" --out build/animals --build animals-1 --name wildlife \
  --slugs naturalist --frame-capture --item minecraft:stick --entities build/animals.json
```

Commands prepare separate glass pens and give inputs to the survival player. The driver checks each pen was empty, aims at the actual floor, right-clicks, checks the cost of the egg and verifies the server spawn. It then checks the client render list, type, UUID, health, renderer and advancing ticks. Use of a name tag requires the crosshair on the same entity, a survival cost, a successful server selector and a synchronized name. Save and Quit, rejoin, then check each named animal and renderer again. Look at the screenshots and walk animation samples before reviewing movement. A renderer and a ticking entity alone cannot establish correct animation.

The driver waits for the floor's render section before using an egg and before taking a restored screenshot. It positions the player two blocks from the animal and checks the hit after the camera turns. If the player drifts away before the first matching frame, the driver can repeat the same positioning command twice within 20 seconds while the player remains within 0.75 blocks. Every tracked view still requires arrival within 0.06 blocks before hit sampling. For swimmers, the recorded hits must match the UUID, tick and position of all four views through reload. Add `"walk":true` to a case to walk the player towards the named animal. It must move at least one quarter of a block horizontally on the client, advance its walk animation and move at least one eighth of a block on the server. Inspect the images too. A thin floor or a delayed section mesh can leave the view empty.

A `meal` entry asks the player to collect a serving after reopening the world. See [meadow.json](cases/meadow.json) and [beehive.json](cases/beehive.json). Use `--entities scripts/mod_engine/cases/meadow.json --recipes scripts/mod_engine/cases/beehive.json --wait-ticking` with the world probe. The driver supplies only the empty container for collection. A direct hit on the named animal must produce a single serving. The optional `stew` key requires one effect with an exact registry ID and duration in ticks. Compare the filled hand, hunger, eating and returned container captures with the server replies and the client stack. The animal must be visible again with the same UUID before the exchange.

For a walking subject, the server must confirm displacement and the client must record at least a quarter block of horizontal movement with an advancing walk cycle. Starting with recordings marked `walkPortraits`, the driver then retargets the same named animal. The crosshair must still hit the displaced subject immediately before and after the movement photo and the server must confirm the displacement again. A view of an empty pen cannot establish movement. For a normal-world control on the flat-world suppression trial, keep the same archives and use `--entities scripts/mod_engine/cases/regular-pens.json --wait-ticking` with the observer and regular terrain.

With `--world-probe` and `--wait-ticking`, each pen must also have active entities and an acknowledged player before inspection. The driver revisits each pen both before saving and after loading. Compare the floor, the named selector and the original UUID separately. A missing animal fails the run even when the others are present.

To replay the four pens with continuous profiles and the world observer, run the [aquarium plan](cases/aquarium.json) with a new prefix and a fresh profile.

```sh
node scripts/mod_engine/run_packs.mjs --site build/site --url "$url" --prefix tank-01 \
  --plan scripts/mod_engine/cases/aquarium.json
```

Use [tank.json](cases/tank.json) with `--slugs mavapi,mavm,fabric-api --item minecraft:stick --entities scripts/mod_engine/cases/tank.json` to exercise the variant checks. For aquatic animals, `"water":true` adds a layer of water after the egg is used and checks the water before and after the save. The driver aims from the player’s eyes at the swimmer’s eyes by UUID, records the attempted views and requires the client crosshair to hit the entity before using a name tag. For variants identified by a registry holder, set `"variant":{"component":"example:fish/variant","id":"example:blue"}`. This requires the egg component on the server, the synced key on the live client entity and the serialized `variant` on that same UUID at spawn and across reload. Inspect the corresponding images for the distinct appearances. Include a control with a known appearance in the same world.

For checks independent of natural generation, such as crafting or container transfers, add `--superflat --world-probe build/world-probe-1.5.jar`. The driver selects Superflat through the World tab, takes a screenshot and requires the server to report grass at Y -61 in three separate plains chunks. An ignored preset fails the run. Keep the default terrain for structures, biomes, dimensions and natural spawns. A flat-world review gives no evidence for those features.

### Structures and dimensions

After a dimension command the driver checks the destination on the client, waits for a loaded chunk and verifies the player's exact position and dimension on the server. If the pause menu appears during the load, it records the interruption and presses Escape once. Resuming needs a fresh load check. Repeated pauses fail the run.

On a steep hillside the driver estimates the uphill direction from eight neighboring chunk heights. It checks the space along the view toward the original surface block before choosing a position. If both uphill views are obstructed and the same measured center column shows a roof with air above, the survey tries the same bearings at roof height. It checks all the raised sightlines and their margins before selecting a camera. All cameras still require the server position, client angles and complete image checks.

With `--survey-daylight` the driver also records the clock before photographing each surface structure in the overworld. Outside ticks 1,200–9,600 it requests noon with `/time set 6000` and requires the server reply and client daylight before capture. Time continues to advance. Weather, image thresholds, required consecutive frames, deadlines and detail checks stay unchanged. Leave this option off when observing natural time progression.

When checking an indexed structure piece, the driver sends up to six independent block predicates together after taking a single client snapshot. The comparison records the ordered conditions, the complete replies and elapsed time. A failed condition still collects mismatch diagnostics and fails even if the blocks subsequently agree. No further input is safe when the batch has a missing or extra reply.

For downward Overworld views of surface structures, the driver also decodes each captured JPEG in the browser. It flags a connected region of nearly uniform 8×8 tiles covering at least one percent of the frame. A second check flags smooth, light blue regions of at least 128 connected pixels at full resolution to catch narrow openings. These signals can also flag genuinely uniform blocks. Review the original views. This can indicate missing terrain even when neighboring meshes report geometry. Only frames from the original camera position and angle count. After two flagged overview frames the driver can look toward the affected edge once and return. It reconfirms the client pose and server position on both turns. The inspection uses the same time allowance. The test retains all captures with their measurements under `overviewFrames` or `detailFrames`. After a flagged image it requires two consecutive clear views within two minutes and within `WORLD_MS`. An unresolved image fails the check. Uniform surfaces can produce false alarms and smaller holes can escape detection. Always inspect the pictures and the corresponding world data before giving credit.

The template extractor counts absent palette IDs as air, following `StructureTemplate.SimplePalette.stateFor`. The index records the number as `fallbackAir` on each affected template. The driver reports the overall count and copies the individual counts into piece comparisons. These positions cannot supply a block match. If the entire palette is absent there are no usable samples, even if a state defaults to zero. With a nonempty palette the extractor requires each state to be explicit. Compile `probe/TemplateSamplesCheck.java` alongside `probe/TemplateSamples.java` on the client and library classpath to check sparse palettes.

Add `--upgrade-blocks` immediately after `TemplateSamples.java` to run the 26.3 Java data fixer on a copy of the palette and connector records. It reads the template's own data version and keeps entity attachments separate. This mode includes nonempty jigsaw replacements in the sampled positions. The report marks these with `fromJigsaw` and checks matching replacements with the server first. Use the original game JAR on the Java class path for an independent reference.

The independent template reader also exports local attachment positions from older entity records. For a focused placement test use a small structure with a known frame or painting, and the same archives used to create the index. The following case uses the structure from the jungle village.

```sh
java -Xmx1g -cp "$MC_JAR:$GAME_LIBS/*" scripts/mod_engine/probe/TemplateSamples.java \
  build/attachments.json build/visits/named-jars/terrain/t_and_t-*.jar
node scripts/mod_engine/live_check.mjs --url "$url" --out build/attachments --build attachments-1 \
  --name library --slugs towns-and-towers --frame-capture --templates build/attachments.json \
  --place-template kaisyn:village/sparse_jungle_polynesian/houses/sparse_jungle_cartographer_and_library_1
```

The driver uses the game's place command above the terrain. It requires the entities to be absent before placement, then present on the server, with the exact predicted attachment and contents on the client. The view faces each object. After saving and reopening, the type, position, direction, UUID and contents must agree. This checks template conversion and persistence. Natural generation still needs the separate structure visit below.

World Probe 1.13 adds direct template pieces. It reads the name saved by the structure piece, the placement position, the mirror and the rotation pivot. Only a fully qualified template name can select an archive entry. `WEBCRAFT_UNNAMED_TEMPLATE` records a piece with no such key. For direct pieces the driver mirrors integer block positions, rotates about the stated pivot, adds the placement position and discards samples outside the recorded bounds. The comparison uses exactly those positions. A start, template name or count alone cannot confirm placement. Earlier jigsaw observations keep their zero pivot and no mirror.

The observer also reports the original template key, pivot and rotation of the first twelve single jigsaw pieces per valid start. Version 1.12 also includes the first occurrence of each later distinct template. A single client reading can support multiple archives. After the first sufficient piece, the driver records every remaining client result and applies the same server checks to one sufficient piece from each additional archive in that snapshot. Reject any server disagreement. Extract an independent sample index from the exact JARs for this pack. The named copies are in the previous run's output directory. Keep the JARs off the helper's classpath.

```sh
java -Xmx1g -cp "$MC_JAR:$GAME_LIBS/*" scripts/mod_engine/probe/TemplateSamples.java \
  build/terrain-index.json build/visits/named-jars/terrain/*.jar
node scripts/mod_engine/live_check.mjs --url "$url" --out build/structures --build structures-1 --name terrain \
  --slugs terralith,towns-and-towers,dungeons-and-taverns,natures-compass --world-probe build/world-probe.jar \
  --templates build/terrain-index.json \
  --visit 'biome=#terralith:reference/all_with_structures,structure=#nova_structures:nova_structures_overworld,structure=towns_and_towers:village_forest'
```

The driver verifies the SHA-256 of each archive that supplied samples. It transforms coordinates with the placement recorded by the server, then checks the exact blocks on the client and server. Up to six matches per piece get server checks. One piece must match a majority of its samples with at least three distinct positions and two block types. Markers and air do not qualify. The report records how many samples fall inside the bounds of other generated structures. Those bounds can include air. Review overlaps, water, generic terrain, multiple palettes, processors and missing templates alongside the screenshots. A successful comparison alone grants no gameplay credit.

For a vanilla structure in a modded world, pass `"$MC_JAR"` to the sample extractor and add `--template-jar "$MC_JAR"` alongside `--templates` when running the live check. This archive is only a local reference. The driver checks the digest before launching the browser and keeps it out of the mod list. Inspect `renderAt` for the coordinates of the sampled natural surface or matched structure block. A structure's upper bound can be in an empty render section.

Observer 1.3 also counts jigsaw connectors and resolved, populated destination pools on the first named piece. Its independent random source keeps the world's random sequence intact. On single-palette templates the count must match the archive. A piece with no roads, houses or other expected attachments still needs investigation. If there is a clear column above a confirmed block, the driver takes a second screenshot from below any canopy or cave ceiling.

To change dimensions before a search use `--visit 'dimension=minecraft:the_nether,biome=minecraft:nether_wastes'`. The player travels in spectator mode. The driver waits for the client to switch and for the integrated server to confirm the dimension and loaded chunk.

See [ASTRA progress](../../docs/ASTRA_PROGRESS.md) for the new results.

Observer 1.4 also samples the first player's chunk on the server every 80 game ticks. The report's `generated.ticking` array separates chunk availability, full status, entity loading and spectator mode. A chunk generation event can precede entity ticking. The driver still requires a successful server `execute if loaded` for travel.

### Generated block entities

Add `--generated-blocks build/generated-blocks.json` to a normal world run with `--world-probe`. Use fixed coordinates for the chosen seed and exact pack. For example, the terrain and overworld runs use separate files containing one of the following checks each.

```json
[
  {"at":[137,-1,151],"block":"minecraft:crafter","slots":[
    {"slot":0,"item":"minecraft:iron_chain","count":2},
    {"slot":2,"item":"minecraft:iron_chain","count":2}
  ]},
  {"at":[11,66,-14],"block":"minecraft:decorated_pot","fields":{
    "sherds.back.id":"minecraft:mourner_pottery_sherd",
    "sherds.left.id":"minecraft:sheaf_pottery_sherd",
    "sherds.right.id":"minecraft:prize_pottery_sherd",
    "sherds.front.id":"minecraft:shelter_pottery_sherd"
  }}
]
```

The player travels in spectator mode after the visits. The driver waits for the real client chunk and checks the block on both sides. It records the server block data, checks each requested field with a nested block predicate and counts each stack through its own slot. These checks leave the existing world contents intact.

For an expected omission, include a positive `fields.id` assertion and list top-level field names in `absent`. The checker also requires a readable block entity ID before accepting a failed field presence test. With `reopen` set to true it checks those same coordinates again after saving, leaving and reopening the world. See [brushable.json](cases/brushable.json) for an empty item in a generated underwater ruin. Its coordinates depend on the seed and pack.

### Item menus

The inventory and the screen opened by an item each get up to 90 seconds, bounded by `WORLD_MS`. After the server confirms a component change the driver waits for the client stack to match too. The report keeps the selected client's component values as strings alongside the server's original data response. Compare both with the rendered result.

When combining checks, the order is configuration, menus, crafting, shaping, area tools, armor, display, pairs, slabs, portal, signals, handling, stations, market, item uses, canopy, crops, harvesting, statue, gallery, habitat, pasture, workshop, recovery, experience orbs, vein mining, movement, keyboard trials, face storage, terminals, entities, routes, attachments, visits, generated blocks and placement. If a group reports unsuccessful observations after returning to the world, the driver records them in `interactions.failures` and can collect the remaining independent observations. The run still fails. A disconnected player or an exception in the middle of an action stops the sequence.

Component changes can require synchronous generation. Each changed-item check gets one `WORLD_MS` deadline for polling and server responses together. A negative reply permits another query while time remains. A missing reply stops the sequence because the next command would use the same chat response format.

Use `--menus FILE` with a JSON array of checks. The driver builds an empty platform in a loaded chunk, waits for the client to see the floor and checks both positions before using the selected item. A case can instead open the inventory, hover a slot with the specified item and press `inventoryKey`. Review the actual recipe and output when testing a recipe viewer. A matching screen name alone is insufficient.

```json
[
  {"item":"naturescompass:naturescompass","screen":"NaturesCompassScreen",
   "actions":[{"minEntries":3},{"click":[190,20]},{"text":"orchard"},{"entries":1},
              {"click":[200,62]},{"button":"Search"}],
   "components":{"naturescompass:compass_state":2,"naturescompass:biome_id":"biomesoplenty:orchard",
                 "naturescompass:found_x":null,"naturescompass:found_z":null}},
  {"item":"minecraft:bread","inventoryKey":"R","screen":"RecipesGui"},
  {"item":"travelersbackpack:standard","screen":"BackpackScreen","storage":true}
]
```

Coordinates are in GUI units. Each action rechecks the Java screen class. Use `minEntries` to wait for a selection list to populate and `entries` to wait for an exact count after filtering. Both require one visible list. Named buttons must be visible, active and unique. A text box with the same label is a separate control. The server must reject the component predicate before use and satisfy it afterwards. A null value means the key must be present. Compare returned coordinates against actual generation. The storage case deposits three lapis, leaves the world, rejoins and withdraws them. Both transfers must update cursor and slot contents. Server checks track the items, the container and an independent control stack. The test grants no replacement stacks after deposit.

### Configuration and clocks

With `--scenario FILE`, the harness writes supplied test settings into the disposable profile before boot. Letter chords are actual key presses. Use a screen's simple class name for the expected result. The world-list offset is in GUI units relative to the left and vertical middle of the entry. A clock check needs the observer and compares both clocks over at least 80 ticks, allowing two ticks of rounding. The driver retains the raw client readings. A backward adjustment to the predicted client tick starts a new sample window. A world exit, reset to zero, server rollback or measured rate mismatch fails the check. A later success cannot erase a failed step.

```sh
cat >build/config-scenario.json <<'EOF'
{"files":{"betterdays-common.toml":"[time]\ndaySpeed = 2.0\nnightSpeed = 2.0\n"},"clockRate":2,"hotkeys":[{"keys":["A","C"],"screen":"MaLiLibConfigGui"}],"worldToggle":{"offset":[-12,0],"before":"Add to Favorites","after":"Remove from Favorites"}}
EOF
node scripts/mod_engine/live_check.mjs --url "$url" --out build/config --build config-1 --settle 5 --name config \
  --slugs malilib,cherished-worlds,betterdays --world-probe build/world-probe.jar --scenario build/config-scenario.json
```

For a persistence check, add `"reload":true` to `worldToggle`. After saving, the harness reloads the page and waits for a new worker. The first world's tooltip must retain its changed value. A hotkey can also have an `edit` object. For example, `{"point":[204,126],"file":"malilib.json","path":["Generic","enableActionbarMessages","enabled"],"expected":false}` clicks the action bar setting on this version's Generic tab. The harness checks the saved value after closing the menu, then checks again and reopens the menu when testing a full page reload. Review the two screenshots to confirm the visible setting.

For a world-list setting kept in a game-root NBT file, also set `"dataFile":"example.dat"` inside `worldToggle`. Only use a known test file in the disposable profile. The report records byte lengths and SHA-256 digests before and after reloading. A changed tooltip or missing file fails the scenario while still allowing checks on the reopened world's other settings.

If world creation reaches an unrequested confirmation or disconnection screen, the driver captures it and fails immediately. For a first-run information screen, inspect the screenshot and supply the expected simple Java class with `--dismiss-screen WelcomeScreen`. The driver presses Escape only on that screen. For a pack that marks a new test world experimental, add `--experimental-world`. This permits Yes on the English experimental settings warning during world creation in the empty profile. The driver records the prompt, checks it again after taking the screenshot and refuses other confirmation dialogs.

## Earlier local results on December 13, 2026

All 500 client and server plans passed against 517 distinct archives. The full live sweep is incomplete. A plan only checks the loader's selection. A live inventory check alone leaves recipes, rendering, terrain generation and other feature behavior unverified.

| Test | Last observation | Next check |
| --- | --- | --- |
| Terrain | World entry, inventory and remote chunk loading succeeded. The server did not confirm oak plank placement. | Compare client position, selected slot, block target and server state after travel. Check that a sampled modded biome actually generated. |
| Homestead | The server confirmed placing and breaking an acacia cabinet. The first screenshot showed an outline before terrain finished drawing. | Inspect the delayed screenshot, open the cabinet and verify inventory persistence. |
| Exploration | The server confirmed placing and breaking algal end stone after travel. The registry listed 69 modded biomes. | Confirm a modded biome on both sides and verify actual structures and mod interactions. |
| Config | The world loaded with 24 shader errors. | Retest the new baked shader lookup against equivalent GLSL sources. Keep errors for unsupported shader code. |

These pack results precede the new biome sample and container screen checks. Retest on a fresh build before crediting them. Both direct and fiber JDK runs matched 4,426 of 4,427 checks with a documented Unicode character name difference. Those checks measure Java behavior separately from mod compatibility.
