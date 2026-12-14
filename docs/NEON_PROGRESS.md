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

## 2. Exact Idle-CPU Before vs After — Wave 1 (`6245aeb` -> `784e1e4`)

### 2.1 Chunk Meshing Web Worker (Headless Chromium, real Web Worker, WASM-SIMD=True)

| Workload (halo=20, smooth AO=1) | Quads | Baseline `main` | Wave 1 (`c11eefe`) | Speedup |
|---|---:|---:|---:|---:|
| **Cold world-join `wasm_init` + defs + first job** | 0 | **69.40 ms** (p95 75.2) | **4.10 ms** (p95 4.60) | **16.9× faster** |
| `empty_air` kernel (RTT) | 0 | 20.0 us (120.0 us) | 13.3 us (193.3 us) | 1.50× kernel |
| `solid_underground` kernel (RTT) | 0 | **446.7 us** (660.0 us) | **33.3 us** (153.3 us) | **13.4× kernel (4.3× RTT)** |
| `cave_mixed_ao` kernel (RTT) | 722 | **546.7 us** (786.7 us) | **200.0 us** (373.3 us) | **2.73× kernel (2.1× RTT)** |
| `surface_terrain_ao` kernel (RTT) | 1236 | **513.3 us** (713.3 us) | **233.3 us** (526.7 us) | **2.20× kernel (1.35× RTT)** |
| `fluid_shoreline_ao` kernel (RTT) | 824 | **400.0 us** (586.7 us) | **193.3 us** (506.7 us) | **2.07× kernel (1.16× RTT)** |

*(Parity: 15/15 cases, 27,415 quads, 3,071,724 bytes 100% BYTE-IDENTICAL; 65,536 `sin_tab` floats 0-bit diff.)*

### 2.2 WASM-SIMD128 Worldgen / Cull / Sort / Compress Kernels (median, Chromium / Node V8)

| Kernel | Baseline Chromium / Node | Wave 1 Chromium / Node | Unit | Speedup (Chromium) |
|---|---:|---:|---|---:|
| `simd_biome_fiddle_batch_16k` | 3.56 / 1.88 | **0.57 / 0.57** | ms | **6.25×** |
| `simd_sort_translucent_quads_4k` | 0.56 / 0.56 | **0.18 / 0.18** | ms | **3.11×** |
| `simd_sort_centroids_4k_u16` *(new, 9.3× less RAM)* | *(0.56 + Java u16)* | **0.10 / 0.10** | ms | **5.60×+** |
| `simd_aquifer_voronoi_batch_32k_12c` | 1.16 / 1.10 | **0.45 / 0.42** | ms | **2.58×** |
| `simd_improved_noise_batch_16x384x16` | 1.76 / 1.57 | **0.89 / 0.90** | ms | **1.98×** |
| `simd_perlin_shifted_xz_5x49x5` | 66.67 / 53.27 | **55.33 / 60.80** | us | **1.20×** *(investigate Node 5x49x5 in Wave 2)* |
| `simd_perlin_add_to_volume_16x384x16` | 1.18 / 1.08 | **1.04 / 0.97** | ms | **1.13×** |
| `simd_smeared_perlin_5x49x5` | 60.00 / 32.79 | **45.83 / 40.98** | us | **1.31×** *(investigate Node 5x49x5 in Wave 2)* |
| `simd_perlin_add_to_volume_5x49x5` | 36.67 / 32.05 | 40.00 / 40.88 | us | 0.92× *(caught by A/B — fixing in Wave 2!)* |
| `simd_beardifier_volume_16x64x16` | 0.16 / 0.16 | **0.15 / 0.15** | ms | 1.07× |
| `simd_cull_aabb_frustum_fog_4k` | 45.00 / 63.18 | **43.75 / 63.94** | us | 1.03× |
| `simd_mat4_mul_batch_4k` | 45.00 / 39.41 | **40.00 / 38.33** | us | 1.13× |
| `wasm_xxhash32_64k` | 22.00 / 21.46 | **21.33 / 21.70** | us | 1.03× |
| `wasm_lz4_compress_64k` | 20.00 / 26.58 | **17.50 / 15.24** | us | **1.14× (1.74× Node)** |
| `wasm_lz4_decompress_64k` | 12.67 / 13.46 | **8.67 / 7.94** | us | **1.46×** |

### 2.3 Deflate / Zlib Inflate (`WebInflate` WASM-SIMD128 `wasm_inflate` vs JS `tinf`, median us)

| Payload | Baseline JS `tinf` (Chromium / Node) | Wave 1 `wasm_inflate` (Chromium / Node) | Speedup (Chromium / Node) |
|---|---:|---:|---:|
| `texture_64k_zlib` (65,536 B) | 1253.3 / 1174.8 us | **693.3 / 550.7 us** | **1.81× / 2.13×** |
| `anvil_32k_zlib` (32,768 B) | 186.7 / 88.6 us | **60.0 / 44.8 us** | **3.11× / 1.98×** |
| `structure_64k_raw` (65,536 B) | 660.0 / 483.7 us | **193.3 / 125.3 us** | **3.41× / 3.86×** |

### 2.4 IndexedDB Blobstore (Headless Chromium, 23.6 MB / 6 shards)

| Metric | Baseline `main` (idle) | Wave 1 (`6d9fc07`, idle) | Result / Wave 2 Finding |
|---|---:|---:|---|
| `putMany` single-tx supported | `False` | `True` | — |
| `cold_write_ms` (6 shards, 23.6 MB) | 90.10 ms | **89.50 ms** (p95 99.98 ms) | ~1.01× |
| `warm_read_ms` (6 shards, 23.6 MB) | **47.50 ms** | 86.90 ms (p95 99.58 ms) | **CAUGHT REGRESSION**: Chromium IDB stores `Blob` >64 KiB out-of-band as raw files (2× faster read than inline LevelDB `ArrayBuffer`!). Fixing with `>64 KiB` Blob / `<=64 KiB` ArrayBuffer hybrid in Wave 2! |
| `deferred_flush_ms` (12 × 64 KB + hints) | 19.50 ms | **7.70 ms** | **2.53× faster** |
| `prune_ms` (11 stale keys) | 8.30 ms | **3.10 ms** | **2.68× faster** |

---

## 3. Completed Milestones & Commits

- **`6245aeb`** — `perf(bench)`: Added `scripts/bench/neon_bench.py` (Chromium + Node V8 kernel/worker/IDB/inflate benchmarks + live full-app Playwright benchmark harness) and `docs/NEON_PROGRESS.md`.
- **`c11eefe`** — `perf(mesh)`: Lazy + 8-fold octant trig init (`wasm_init` 69.4 ms -> 4.1 ms), O(1) buried solid skip + 16-block SIMD row skip (`solid_underground` 446.7 us -> 33.3 us), SIMD halo validation, 8B packed `StateLight`, fused AO->`put_quad_v128`, 2-slot worker output pool, integrated-GPU <=2 worker cap.
- **`aea045b`** — `perf(simd)`: Added freestanding zero-stack/zero-call/zero-data WASM-SIMD128 `wasm_inflate` (278 parity/corrupt tests) + `simd_sort_centroids` (9.3× less staging RAM, direct u16/u32 indices); accelerated `biome_fiddle` (6.25×), `sort_translucent_quads` (3.11×), `aquifer_voronoi` (2.58×), `improved_noise` (1.98×); fixed `WebInflate` slice & 1000× telemetry bugs; switched `WebSimdKernels` Perlin wrappers to `web263RawValues`; eliminated `PngImage` `PLTE`/`tRNS` array copies + added 8-bit grayscale fast path.
- **`6d9fc07`** — `perf(loading)`: Single-tx `putMany`/`delMany` + microtask-batched puts + batched `localStorage` hints in `minecraft_blobstore.js`; low-end sequential decode & zero-copy WSC transfer in `minecraft_xz_loader.js`; safe `structures.bin` IDB snapshot & `__minecraftPendingAssetsCache` race guard in `index.html`; split offline IDB cache keys & early `wasm` persist in `make_offline.py`; ETag/304/immutable cache + `--coop-coep` in `serve_minecraft_web.py`.
- **`779a0aa`** — `perf(saves-nio)`: `RestoreSession` pre-sized restore + piece hash population (eliminates first-mutation full `.mca` re-upload), wall-clock flush cadence + dirty-path fast path, fixed `TRandomAccessFile` open truncation & full-dirty invalidation, `file://` inactivity watchdog, safe per-world lazy region eviction API (`WebSaves`), direct `/saves` listing & streaming ZIP export (`WebWorlds`), 8-byte unrolled `TByteBufferNative.copy`, `System.arraycopy` in `TByteBufferImpl.compact()`, bounded 64 KiB scratch reuse in `TFileChannel` & `TInflater`.
- **`2d1a01a`** — `perf(gpu-lod)`: `LodVertexArena` slab allocator + `SOLID_TERRAIN_MULTIDRAW`/`TRANSLUCENT_TERRAIN_MULTIDRAW` indirect batching for vanilla WebGPU & shaderpacks (500–2000 LOD draws -> ~2–8) + static-frame reuse; `WebLodChunkData.evictLowerMips` tiered mip eviction (lossless Mip 0 for real chunks); 4-range coalescing dirty tracker in `WebGpuBuffer`; 32-bit packed `copyBytesInFast()` & pooled `MappedClose` in `WebGpuCommandEncoder`; zero-alloc `G.copyToMem`/`G.writeTex` & exact refcounted `G.inBundleIds` in `WebGpuNatives`; 128-slot `bgDirect` + 16-entry UBO slice cache + 24-entry lazy variant cache in `WebGpuShaderPackRuntime`; GL unit/sampler/attrib shadow cache in `ShaderPackRuntime`; enforced `WebChunkBuildQueue.setLowEnd()` + EMA predictive cutoff + `WebOcclusionProbe.setLowEnd()` spike clamping.
- **`784e1e4`** — `perf(server-gen)`: Skipped eager title-screen/stop `startPrewarm()` on low-end (`WebWorkerServer`), async spawn-chunk save on `initServer()`, 30s default `playerSaveSeconds`, wired lazy world region restore/eviction; zero-alloc timer closure & 200ms idle sleep in `WebServerMain`; zero-copy `structures.bin` transfer & unused gen-asset release in `WebWorkerTransport`; warm gen-worker reuse (`>4 GB`) / low-end teardown (`<=4 GB`), fixed `inflightCount()`, 5ms `drain()` budget, `ScratchProtoChunk` reuse & 64-chunk LRU biome cache (`WebGenLane`/`WebGenWorker`); byte-aligned `recenterTrackAt` & 8192-entry border `OCEAN_FLOOR_WG` height cache (`WebWorkerLodSampler`); client-only sorted `lazyAssets` lookup (`WebPackResources`); adaptive 12 MiB low-RAM PCM cache (`WebAudio`); `SelectWorldScreen`-gated `WebSavesIpc.reconcile()` (`WebMain`); p50/p95/p99/1% low/long-frame telemetry in `WebFrameProbe`.

---

## 4. Verification Status (Wave 1)

- `JAVA_HOME=~/tools/jdk-17 ./gradlew :target_teavm_263:compileJava`: **BUILD SUCCESSFUL** (0 errors)
- `python3 scripts/verify_patches_composition.py`: **MANIFEST_VERIFY_PASS** (310 classes, 329 outputs)
- `python3 scripts/webgpu_selfcheck.py`: **WEBGPU_SELFCHECK_ALL_PASS** (91 `@JSBody` snippets)
- `python3 scripts/wasm_simd/simd_kernels_selfcheck.py`: **ALL_15_WASM_SIMD_KERNELS_PASS** (112,805 B, 0 data, 0 calls, 0 stack)
- `python3 scripts/wasm_simd/mesh_kernel_selfcheck.py`: **PASS** (15/15 cases, 27,415 quads, 3,071,724 bytes 100% byte-identical)
- `python3 scripts/java_es5_audit.py`: **JAVA_ES5_AUDIT_PASS** (673 `@JSBody` blocks, 0 errors)
- `JAVA_HOME=~/tools/jdk-25 JDK25_HOME=~/tools/jdk-25 python3 scripts/lod_selfcheck.py`: **LOD_SELFCHECK_PASS** (6 static + 10/10 live JDK 25 tests)
- `python3 scripts/jvm_translator_selfcheck.py`: **JVM_TRANSLATOR_SELFCHECK_PASS** (85/85 live tests + 4/4 perf benchmarks)
- `python3 scripts/bridge_server_selfcheck.py`: **BRIDGE_SERVER_SELFCHECK_PASS** (13/13)
- `python3 scripts/wasm_simd/linker_selfcheck.py`: **LINKER_SELFCHECK_PASS**

---

## 5. Shared Files Modified (ASTRA Coordination Log)

| Shared File | NEON Scope (Narrowly Scoped) | ASTRA Areas Untouched |
|---|---|---|
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebMain.java` | 6 lines: `WebAudio`/`WebOcclusionProbe` `setLowEnd` + `SelectWorldScreen` gate on `WebSavesIpc.reconcile()` | All mod boot / `WebMods` / Fabric hooks untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerServer.java` | Non-mod lifecycle only: low-end `prewarm` gating, `stop()` RAM reclaim, `initServer()` data-tag save, `playerSaveSeconds` default, lazy save hooks | All mod/ModLoader/Fabric/Mixin server paths untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebPackResources.java` | Sorted `lazyAssets` prefix index + `PackType.CLIENT_RESOURCES` guard in `listResources()` | `MOD_CLASSPATH` and mod resource loading untouched |
| `target_teavm_263/wasm-gc/index.html` | IDB `putMany`/batching, `structures.bin` safe snapshot, `__minecraftPendingAssetsCache` flag | Translator/bridge script order & mod hooks untouched |
| `scripts/make_offline.py` | Split offline cache keys (`:wasm`, `:misc`, `:assets`, `:index`, `:structures`), early `wasm` persist, `packedStructuresSnbt` release | `__minecraftReadJvmModSources()`, `PACKED_SCRIPTS` order, 4-format dry-run untouched |

Checked `origin` branches (`git fetch origin`): only `origin/main` (`1459ad0`) and `origin/neon/performance` exist; no `docs/ASTRA_PROGRESS.md` on remote yet.

---

## 6. Active Wave 2 RSI Targets (In Progress)

1. **Fix Wave 1 A/B micro-regressions**:
   - `minecraft_blobstore.js`: hybrid `>64 KiB` `Blob` / `<=64 KiB` `ArrayBuffer` storage to recover Chromium's 2× faster out-of-band file `warm_read_ms` while keeping 2.5–2.7× faster batched writes/prunes.
   - `worldgen_cull_kernels.c`: recover & improve small `5x49x5` Perlin throughput so ALL 15/15 kernels strictly beat `main` in both Chromium and Node V8.
2. **Wave 2 Deep GPU / WebGPU / LOD / ShaderPack optimizations**:
   - Compute-shader mipmap downsampler in `WebGpuNatives.G.packGenerateMipmaps` (20–40 RenderPasses -> 1 ComputePass for storage-compatible formats).
   - Zero-alloc direct-mapped `bundleSeen` slot table in `G.replayMultiDraw` + low-end `bundleMaxTotal`/`bundleTtl`.
   - Per-texture `lastUsedFrame` direct `writeToTexture` (skipping 4× staging bloat on 16×16 sprites) + skip `flushDirtyNow()` on unreferenced dying buffers + throttled `WebGpuPipeline.Variant.pruneDeadGroups()`.
   - `WebGpuShaderPackRuntime` pooled overflow UBO chunk chaining (no mid-pass `flushEncoder()`), `depth0Tex`/`depth1Tex` swap instead of `copyTexture`, `vanillaWorldDrewToMainColor` skip for `runPrepSceneIfNeeded`; `ShaderPackRuntime` low-end `RGBA32F` gate + persistent `blit()` FBOs.
   - `WebLodEngine` budgeted `onChunkUnloadBeforeDrop` (`600 us`), split `refreshRegionStates` (1-chunk near-vanilla vs 4-chunk full), SIMD frustum culling for LOD regions.
3. **Wave 2 Full WasmGC Link + `site/` Stage + Live End-to-End Chromium App Benchmark**:
   - Build full `classes263.wasm` (`build.py link`) + `site/` (`build.py site`), run live end-to-end Chromium `--mode app` benchmark (cold/warm startup, TitleScreen, world entry, sustained gameplay frame metrics, server ticks, mesh worker stats, repeated world leave/rejoin memory), and drive Wave 3 from real live profiles!
