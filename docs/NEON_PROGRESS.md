# NEON Performance Engineering Progress — Webcraft (MC 26.3)

**Owner**: NEON (Lead Performance Engineer)
**Branch**: `neon/performance` (branched from `main` @ `1459ad0`)
**Coordination**: Strict non-overlap with ASTRA (`minecraft-web-jvm-translator.js`, `minecraft-web-jvm-bridge.js`, `scripts/mod_engine/`, Fabric/Mixin compatibility, `MOD_CLASSPATH` untouched). Verified `JVM_TRANSLATOR_SELFCHECK_PASS (85/85)`.

---

## 1. Benchmark Environment & Testing Limitations

| Field | Value |
|---|---|
| Host CPU | Intel(R) Xeon(R) CPU @ 2.30GHz (2 vCPUs) |
| Host Memory | 7.77 GiB RAM + 8.0 GiB swap |
| OS | Linux x86_64 (Ubuntu 24.04) |
| Browser | HeadlessChrome 159.0.8154.6 (Playwright 1.65.2) |
| Node.js | v22.23.5 (V8 WasmGC + Wasm-SIMD128) |
| WebGL2 Backend | ANGLE / Vulkan 1.3.0 **SwiftShader (SOFTWARE_RENDERED)** |
| WebGPU Backend | Unavailable in headless cloud VM (no hardware adapter) |
| Native/WASM C Compiler | Ubuntu `clang 18.1.3` (`--target=wasm32 -msimd128 -O3`) |
| JDKs / Binaryen | Temurin JDK 17.0.21, Temurin JDK 25.0.4 (exact manifest match), Binaryen `wasm-opt 134` |

**Honesty & Hardware Caveat**:
- Headless Chromium on this cloud VM renders WebGL2 via **SwiftShader (CPU software rasterizer)** and has no hardware WebGPU adapter.
- All WebGL2 live-app FPS numbers from this VM are explicitly labeled `SOFTWARE_RENDERED` and must **not** be treated as Chromebook or hardware-GPU FPS.
- All before/after subsystem numbers below were captured on an **identical idle CPU** (`6245aeb` clean `main` worktree vs `784e1e4` Wave 1) using `python3 scripts/bench/neon_bench.py --mode kernels --runs 5`.

---

## 2. Exact Idle-CPU Before vs After — Baseline `main` (`6245aeb`) -> Wave 1 (`784e1e4`) -> Wave 2 (`a159d19`)

### 2.1 Chunk Meshing Web Worker (Headless Chromium, real Web Worker, WASM-SIMD=True)

| Workload (halo=20, smooth AO=1) | Quads | Baseline `main` | Wave 1 (`c11eefe`) | Wave 2 (`38680ff`) | Total Speedup vs `main` |
|---|---:|---:|---:|---:|---:|
| **Cold world-join `wasm_init` + defs + first job** | 0 | **69.40 ms** (p95 75.2) | 4.10 ms | **3.70 ms** | **18.8× faster** |
| `empty_air` kernel (RTT) | 0 | 20.0 us (120.0 us) | 13.3 us (193.3 us) | **13.3 us (80.0 us)** | **1.50× kernel (1.50× RTT)** |
| `solid_underground` kernel (RTT) | 0 | **446.7 us** (660.0 us) | 33.3 us (153.3 us) | **13.3 us (86.7 us)** | **33.6× kernel (7.61× RTT)** |
| `cave_mixed_ao` kernel (RTT) | 722 | **546.7 us** (786.7 us) | 200.0 us (373.3 us) | **140.0 us (286.7 us)** | **3.91× kernel (2.74× RTT)** |
| `surface_terrain_ao` kernel (RTT) | 1236 | **513.3 us** (713.3 us) | 233.3 us (526.7 us) | **173.3 us (400.0 us)** | **2.96× kernel (1.78× RTT)** |
| `fluid_shoreline_ao` kernel (RTT) | 824 | **400.0 us** (586.7 us) | 193.3 us (506.7 us) | **140.0 us (406.7 us)** | **2.86× kernel (1.44× RTT)** |

*(Parity: 15/15 cases, 27,415 quads, 3,071,724 bytes 100% BYTE-IDENTICAL; 65,536 `sin_tab` floats 0-bit diff; 0 worker `ArrayBuffer` allocations and 0 dual-buffer transfers in steady state.)*

### 2.2 WASM-SIMD128 Worldgen / Cull / Sort / Compress Kernels (median, Chromium / Node V8)

| Kernel | Baseline Chromium / Node | Wave 1 Chromium / Node | Wave 2 Chromium / Node | Unit | Speedup vs `main` (Chr / Node) |
|---|---:|---:|---:|---|---:|
| `simd_biome_fiddle_batch_16k` | 3.56 / 1.88 | 0.57 / 0.57 | **0.57 / 0.58** | ms | **6.25× / 3.24×** |
| `simd_sort_translucent_quads_4k` | 0.56 / 0.56 | 0.18 / 0.18 | **0.18 / 0.17** | ms | **3.11× / 3.29×** |
| `simd_sort_centroids_4k_u16` *(new, 9.3× less RAM)* | *(0.56 + Java u16)* | 0.10 / 0.10 | **0.08 / 0.10** | ms | **7.00×+ / 5.60×+** |
| `simd_aquifer_voronoi_batch_32k_12c` | 1.16 / 1.10 | 0.45 / 0.42 | **0.46 / 0.43** | ms | **2.52× / 2.56×** |
| `simd_improved_noise_batch_16x384x16` | 1.76 / 1.57 | 0.89 / 0.90 | **0.88 / 0.90** | ms | **2.00× / 1.74×** |
| `simd_smeared_perlin_5x49x5` | 60.00 / 32.79 | 45.83 / 40.98 | **30.83 / 28.19** | us | **1.95× / 1.16×** |
| `simd_perlin_shifted_xz_5x49x5` | 66.67 / 53.27 | 55.33 / 60.80 | **42.67 / 52.20** | us | **1.56× / 1.02×** |
| `simd_perlin_add_to_volume_5x49x5` | 36.67 / 32.05 | 40.00 / 40.88 | **28.00 / 26.00** | us | **1.31× / 1.23×** |
| `simd_perlin_add_to_volume_16x384x16` | 1.18 / 1.08 | 1.04 / 0.97 | **0.88 / 0.96** | ms | **1.34× / 1.13×** |
| `wasm_lz4_decompress_64k` | 12.67 / 13.46 | 8.67 / 7.94 | **8.67 / 8.09** | us | **1.46× / 1.66×** |
| `wasm_lz4_compress_64k` | 20.00 / 26.58 | 17.50 / 15.24 | **15.00 / 15.36** | us | **1.33× / 1.73×** |
| `simd_mat4_mul_batch_4k` | 45.00 / 39.41 | 40.00 / 38.33 | **41.25 / 37.55** | us | **1.09× / 1.05×** |
| `simd_beardifier_volume_16x64x16` | 0.16 / 0.16 | 0.15 / 0.15 | **0.15 / 0.16** | ms | **1.07× / 1.00×** |
| `wasm_xxhash32_64k` | 22.00 / 21.46 | 21.33 / 21.70 | **21.33 / 21.58** | us | **1.03× / 0.99×** |
| `simd_cull_aabb_frustum_fog_4k` | 45.00 / 63.18 | 43.75 / 63.94 | **47.50 / 63.17** | us | ~1.00× (within clock jitter) |

*(Total embedded SIMD WASM module shrank from `112,805 B` -> `100,778 B` in Wave 2 while fixing all 3 small-volume Perlin regressions; 0 ULP/bit-exact, 0 stack, 0 calls, 0 data segments.)*

### 2.3 Deflate / Zlib Inflate (`WebInflate` WASM-SIMD128 `wasm_inflate` vs JS `tinf`, median us)

| Payload | Baseline JS `tinf` (Chr / Node) | Wave 1 `wasm_inflate` (Chr / Node) | Wave 2 `wasm_inflate` (Chr / Node) | Total Speedup vs `main` |
|---|---:|---:|---:|---:|
| `texture_64k_zlib` (65,536 B) | 1253.3 / 1174.8 us | 693.3 / 550.7 us | **466.7 / 350.3 us** | **2.69× / 3.35×** |
| `anvil_32k_zlib` (32,768 B) | 186.7 / 88.6 us | 60.0 / 44.8 us | **46.7 / 46.4 us** | **4.00× / 1.91×** |
| `structure_64k_raw` (65,536 B) | 660.0 / 483.7 us | 193.3 / 125.3 us | **180.0 / 117.8 us** | **3.67× / 4.11×** |

### 2.4 IndexedDB Blobstore (Headless Chromium, 23.6 MB / 6 shards)

| Metric | Baseline `main` (idle) | Wave 1 (`6d9fc07`) | Wave 2 (`68825f8`, idle) | Result vs `main` |
|---|---:|---:|---:|---|
| `putMany` single-tx supported | `False` | `True` | `True` | — |
| `cold_write_ms` (6 shards, 23.6 MB) | 90.10 ms | 89.50 ms | 92.40 ms | ~parity (within disk jitter) |
| `warm_read_ms` (6 shards, 23.6 MB) | 47.50 ms | 86.90 ms *(regression)* | **43.90 ms** | **1.08× faster** (64 KiB `Blob`/`ArrayBuffer` hybrid recovered + beat `main`!) |
| `deferred_flush_ms` (12 × 64 KB + hints) | 19.50 ms | 7.70 ms | **8.70 ms** | **2.24× faster** |
| `prune_ms` (11 stale keys) | 8.30 ms | 3.10 ms | **3.40 ms** | **2.44× faster** |

---

## 3. Completed Milestones & Commits

### Wave 1
- **`6245aeb`** — `perf(bench)`: Added `scripts/bench/neon_bench.py` (Chromium + Node V8 kernel/worker/IDB/inflate benchmarks + live full-app Playwright benchmark harness) and `docs/NEON_PROGRESS.md`.
- **`c11eefe`** — `perf(mesh)`: Lazy + 8-fold octant trig init, O(1) buried solid skip + 16-block SIMD row skip, SIMD halo validation, 8B packed `StateLight`, fused AO->`put_quad_v128`, 2-slot worker output pool, integrated-GPU <=2 worker cap.
- **`aea045b`** — `perf(simd)`: Freestanding zero-stack/zero-call/zero-data WASM-SIMD128 `wasm_inflate` (278 parity/corrupt tests) + `simd_sort_centroids` (9.3× less staging RAM, direct u16/u32 indices); accelerated `biome_fiddle`, `sort_translucent_quads`, `aquifer_voronoi`, `improved_noise`; fixed `WebInflate` slice & 1000× telemetry bugs; switched `WebSimdKernels` Perlin wrappers to `web263RawValues`; eliminated `PngImage` `PLTE`/`tRNS` array copies + added 8-bit grayscale fast path.
- **`6d9fc07`** — `perf(loading)`: Single-tx `putMany`/`delMany` + microtask-batched puts + batched `localStorage` hints in `minecraft_blobstore.js`; low-end sequential decode & zero-copy WSC transfer in `minecraft_xz_loader.js`; safe `structures.bin` IDB snapshot & `__minecraftPendingAssetsCache` race guard in `index.html`; split offline IDB cache keys & early `wasm` persist in `make_offline.py`; ETag/304/immutable cache + `--coop-coep` in `serve_minecraft_web.py`.
- **`779a0aa`** — `perf(saves-nio)`: `RestoreSession` pre-sized restore + piece hash population (eliminates first-mutation full `.mca` re-upload), wall-clock flush cadence + dirty-path fast path, fixed `TRandomAccessFile` open truncation & full-dirty invalidation, `file://` inactivity watchdog, safe per-world lazy region eviction API (`WebSaves`), direct `/saves` listing & streaming ZIP export (`WebWorlds`), 8-byte unrolled `TByteBufferNative.copy`, `System.arraycopy` in `TByteBufferImpl.compact()`, bounded 64 KiB scratch reuse in `TFileChannel` & `TInflater`.
- **`2d1a01a`** — `perf(gpu-lod)`: `LodVertexArena` slab allocator + `SOLID_TERRAIN_MULTIDRAW`/`TRANSLUCENT_TERRAIN_MULTIDRAW` indirect batching for vanilla WebGPU & shaderpacks + static-frame reuse; `WebLodChunkData.evictLowerMips` tiered mip eviction; 4-range coalescing dirty tracker in `WebGpuBuffer`; 32-bit packed `copyBytesInFast()` & pooled `MappedClose`; zero-alloc `G.copyToMem`/`G.writeTex` & refcounted `G.inBundleIds`; 128-slot `bgDirect` + 16-entry UBO slice cache + 24-entry lazy variant cache in `WebGpuShaderPackRuntime`; GL unit/sampler/attrib shadow cache in `ShaderPackRuntime`; enforced `WebChunkBuildQueue.setLowEnd()` + EMA predictive cutoff + `WebOcclusionProbe.setLowEnd()`.
- **`784e1e4`** — `perf(server-gen)`: Skipped eager title-screen/stop `startPrewarm()` on low-end (`WebWorkerServer`), async spawn-chunk save on `initServer()`, 30s default `playerSaveSeconds`, wired lazy world region restore/eviction; zero-alloc timer closure & 200ms idle sleep in `WebServerMain`; zero-copy `structures.bin` transfer & unused gen-asset release in `WebWorkerTransport`; warm gen-worker reuse (`>4 GB`) / low-end teardown (`<=4 GB`), fixed `inflightCount()`, 5ms `drain()` budget, `ScratchProtoChunk` reuse & 64-chunk LRU biome cache (`WebGenLane`/`WebGenWorker`); byte-aligned `recenterTrackAt` & 8192-entry border `OCEAN_FLOOR_WG` height cache (`WebWorkerLodSampler`); client-only sorted `lazyAssets` lookup (`WebPackResources`); adaptive 12 MiB low-RAM PCM cache (`WebAudio`); `SelectWorldScreen`-gated `WebSavesIpc.reconcile()` (`WebMain`); p50/p95/p99/1% low/long-frame telemetry in `WebFrameProbe`.
- **`629be24`** — `docs(perf)`: Recorded Wave 1 idle-CPU A/B results.

### Wave 2
- **`68825f8`** — `perf(loading)`: Hybrid 64 KiB `Blob`/`ArrayBuffer` IDB storage (`warm_read_ms` 86.9 -> 43.9 ms); synchronous `ArrayBuffer.transfer()` for `assets.bin` panorama/extra merge + early release of `limgReadyPromise` (`LMGS02` session leak fixed) in `index.html` & `make_offline.py`; UTF-16 chunk 21844, pre-`await` input buffer release, largest-first single-malloc PPMd7 batching & `.dispose()` in `minecraft_xz_loader.js`.
- **`38680ff`** — `perf(mesh)`: 512-byte bitboard VisGraph (10.8×–18.7× faster VisGraph), lazy 18×18 full-occluding bitboard + mixed-row buried skip + 6-bit `open_dirs` face culling, same-face multi-quad AO reuse, inline power-of-2 weighted model lookup, zero-shift SOLID packing (`wasm_run_job_noshift`), largest-slab ping-pong pool (0 steady-state worker `ArrayBuffer` allocs & 0 dual transfers), and fixed `embed_mesh_wasm.py` mock scenarios (4/4 PASS).
- **`a3988d7`** — `perf(simd)`: 4-vector sliding Y-plane cache + 2-cell `bitselect` transition + exact pow2 `fudgeYScale` multiply + 2-corner packed `mc_grad_dot_pair_f32x4` (fixed all 3 `5x49x5` Perlin regressions; 1.31×–1.95× Chromium / 1.02×–1.23× Node vs `main`); shrank `wasm_inflate` ~2× (`112,805 B -> 100,778 B` total `.wasm`) + 11-bit litlen root table + branchless 2-literal fusion (`texture_64k_zlib` 2.69×–3.35× vs `main`).
- **`c4983ed`** — `perf(gpu-lod)`: Single-ComputePass mipmap downsampler in `WebGpuNatives.G.packGenerateMipmaps`; zero-alloc 2-way flat typed-array `bundleSeen` slot table + low-end bundle caps (`128/48/300`, 64-frame TTL prune); `WebGpuTexture.lastUsedFrame` direct `queue.writeTexture` for untouched sprites; skip dead `flushDirtyNow()` on close; throttled `WebGpuPipeline.Variant.pruneDeadGroups()`; pooled overflow UBO chunks (no mid-RenderPass `flushEncoder()`), zero-copy `depth0`/`depth1` swap & `vanillaWorldDrewToMainColor` prep skip in `WebGpuShaderPackRuntime`; WebGL2 low-end `RGBA32F` gate & persistent 32-slot `blit()` FBO cache in `ShaderPackRuntime`; 600 us `onChunkUnloadBeforeDrop` budget, split 1-chunk vs 4-chunk `refreshRegionStates`, and 4-wide WASM-SIMD128 batched frustum culling of LOD regions in `WebLodEngine`/`WebLodRenderer`.
- **`a159d19`** — `perf(server-gen)`: Eliminated `WebGenLane.onBlockingWait()` mass failover stall via lazy 1-by-1 `Web263GenOffload.failoverOne()` inside `BlockableEventLoop.managedBlock` (`DOUBLE_SENTINEL_PROOF_PASS` + `MANIFEST_VERIFY_PASS`), FIFO `LinkedHashMap` pending queue; fixed `WebServerPump.millisUntilNextTick()` sub-ms integer truncation spin (~400–1600 wasted spin turns/sec removed) + `pumpIfRunning()` fast path; fixed `WebWorkerNet.schedulePageDrain()` chunk-burst microtask stacking + cached `isInWorker()`.

---

## 4. Verification Status (Wave 2 @ `a159d19`)

- `python3 build.py jar` + `JAVA_HOME=~/tools/jdk-17 ./gradlew :target_teavm_263:compileJava`: **BUILD SUCCESSFUL** (695 patched classes, 0 errors)
- `python3 scripts/verify_patches_composition.py`: **MANIFEST_VERIFY_PASS** (310 classes, 329 outputs, `DOUBLE_SENTINEL_PROOF_PASS`)
- `python3 scripts/webgpu_selfcheck.py`: **WEBGPU_SELFCHECK_ALL_PASS** (91 `@JSBody` snippets)
- `python3 scripts/wasm_simd/simd_kernels_selfcheck.py`: **ALL_15_WASM_SIMD_KERNELS_PASS** (100,778 B, 0 data, 0 calls, 0 stack, 0 ULP, 278 inflate tests)
- `python3 scripts/wasm_simd/mesh_kernel_selfcheck.py`: **PASS** (15/15 cases, 27,415 quads, 3,071,724 bytes 100% byte-identical)
- `python3 scripts/wasm_simd/embed_mesh_wasm.py`: **4/4 PASS** (43,674 B)
- `python3 scripts/java_es5_audit.py`: **JAVA_ES5_AUDIT_PASS** (673 `@JSBody` blocks, 0 errors)
- `JAVA_HOME=~/tools/jdk-25 JDK25_HOME=~/tools/jdk-25 python3 scripts/lod_selfcheck.py`: **LOD_SELFCHECK_PASS** (6 static + 10/10 live JDK 25 tests)
- `python3 scripts/jvm_translator_selfcheck.py`: **JVM_TRANSLATOR_SELFCHECK_PASS** (85/85 live tests + 4/4 perf benchmarks)
- `python3 scripts/bridge_server_selfcheck.py`: **BRIDGE_SERVER_SELFCHECK_PASS** (13/13)
- `python3 scripts/wasm_simd/linker_selfcheck.py`: **LINKER_SELFCHECK_PASS**

---

## 5. Shared Files Modified (ASTRA Coordination Log)

| Shared File | NEON Scope (Narrowly Scoped) | ASTRA Areas Untouched |
|---|---|---|
| `patches/port263/net/minecraft/util/thread/BlockableEventLoop.json` + `patches/manifest.json` | 4-line `managedBlock` loop hook calling `Web263GenOffload.failoverOne()` before `waitForTasks()` | All mod/Mixin/Fabric hooks untouched |
| `port263/java/net/minecraft/world/level/chunk/status/Web263GenOffload.java` | `default boolean failoverOne()` on `Handler` + `static boolean failoverOne()` | Vanilla/mod chunk status semantics preserved |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebMain.java` | 6 lines: `WebAudio`/`WebOcclusionProbe` `setLowEnd` + `SelectWorldScreen` gate on `WebSavesIpc.reconcile()` | All mod boot / `WebMods` / Fabric hooks untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerServer.java` | Non-mod lifecycle only: low-end `prewarm` gating, `stop()` RAM reclaim, `initServer()` data-tag save, `playerSaveSeconds` default, lazy save hooks | All mod/ModLoader/Fabric/Mixin server paths untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebPackResources.java` | Sorted `lazyAssets` prefix index + `PackType.CLIENT_RESOURCES` guard in `listResources()` | `MOD_CLASSPATH` and mod resource loading untouched |
| `target_teavm_263/wasm-gc/index.html` | IDB `putMany`/batching, `structures.bin` safe snapshot, `__minecraftPendingAssetsCache`, `assets.bin` `buffer.transfer()` & early buffer release | Translator/bridge script order & mod hooks untouched |
| `scripts/make_offline.py` | Split offline cache keys (`:wasm`, `:misc`, `:assets`, `:index`, `:structures`), early `wasm` persist, `limgReadyPromise`/`packedStructuresSnbt` release, `buffer.transfer()` merge | `__minecraftReadJvmModSources()`, `PACKED_SCRIPTS` order, 4-format dry-run untouched |

Checked `origin` branches (`git fetch origin`): only `origin/main` (`1459ad0`) and `origin/neon/performance` exist; no `docs/ASTRA_PROGRESS.md` on remote yet.

---

## 6. Next Phase — Full WasmGC Link, Live End-to-End Profiling & Wave 3 RSI

1. **Full WasmGC Link (`build.py link`) + Site Stage (`build.py site`) + Offline Build (`make_offline.py`)**:
   - Build full `classes263.wasm` and staged `site/` (with all 188 non-sound + 4,961 sound assets).
   - Run live Chromium `--mode app` benchmark (fixed seed, locked settings, cold & warm startup, TitleScreen readiness, world creation & entry, `WebFrameProbe` `ClientPhaseProbe` inner breakdown, `WebMemProbe` fakeHeap/NativeImage/JS heap, server worker `benchStats` + deterministic `chunkHashes`, mesh worker report, and repeated world leave/rejoin memory-retention check).
2. **Wave 3 Profile-Driven RSI Targets** (combining live app profile hotspots + known architectural wins):
   - Zero-copy extra-assets side bundle (`__minecraftExtraAssetsRaw` + `EXTRA_FLAG` in `WebPackResources.java` / `index.html` / `make_offline.py`) to eliminate the remaining ~40 MB `assets.bin` merge copy/transfer on startup.
   - Live-profiled hot-spot fixes in client rendering, chunk uploads, entity/block-entity extraction, GC pauses, TeaVM WasmGC allocations, startup timeline, and repeated world leave/rejoin memory retention.
   - Final production `wasm-opt 134` link + Brotli-9 stage + offline `.html` verification + full idle A/B comparison!

