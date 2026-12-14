# NEON Performance Engineering Progress — Webcraft (MC 26.3)

**Owner**: NEON (Lead Performance Engineer)
**Branch**: `neon/performance` (branched from `main` @ `1459ad0`)
**Coordination**: Strict non-overlap with ASTRA (`minecraft-web-jvm-translator.js`, `minecraft-web-jvm-bridge.js`, `scripts/mod_engine/`, Fabric/Mixin compatibility untouched).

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

**Important honesty note**:
- Headless Chromium on this cloud VM renders WebGL2 via **SwiftShader (CPU software rasterizer)** and has no hardware WebGPU adapter.
- All WebGL2 full-app FPS numbers from this machine are explicitly tagged `SOFTWARE_RENDERED` and must **not** be presented as Chromebook or hardware-GPU FPS.
- CPU-bound metrics (WASM-SIMD128 kernels, chunk meshing worker, inflate/decompression, IndexedDB blobstore, WasmGC startup/compile, worldgen/server tick times, JS/WASM heap retention) are measured directly in real V8 / Headless Chromium.

---

## 2. Baseline Measurements (`main` @ `1459ad0`)

Measured with `python3 scripts/bench/neon_bench.py --mode kernels --runs 5` (preliminary baseline captured during background TeaVM compiler build; idle-CPU baseline & full-app `site/` baseline will be added once the initial baseline engine link completes):

### 2.1 WASM-SIMD128 Worldgen / Cull / Sort / Compress Kernels (median)

| Kernel | Chromium (V8) | Node V8 | Unit |
|---|---:|---:|---|
| `simd_improved_noise_batch_16x384x16` | 1.69 | 1.71 | ms |
| `simd_aquifer_voronoi_batch_32k_12c` | 1.15 | 1.16 | ms |
| `simd_beardifier_volume_16x64x16` | 0.17 | 0.15 | ms |
| `simd_biome_fiddle_batch_16k` | 3.52 | 1.82 | ms |
| `simd_cull_aabb_frustum_fog_4k` | 46.25 | 64.20 | us |
| `simd_sort_translucent_quads_4k` | 0.52 | 0.52 | ms |
| `simd_mat4_mul_batch_4k` | 40.00 | 37.39 | us |
| `simd_perlin_add_to_volume_5x49x5` | 42.67 | 40.14 | us |
| `simd_perlin_add_to_volume_16x384x16` | 1.09 | 1.18 | ms |
| `simd_smeared_perlin_5x49x5` | 52.50 | 49.37 | us |
| `simd_perlin_shifted_xz_5x49x5` | 72.67 | 63.75 | us |
| `wasm_xxhash32_64k` | 22.00 | 22.28 | us |
| `wasm_lz4_compress_64k` | 15.00 | 15.85 | us |
| `wasm_lz4_decompress_64k` | 8.00 | 8.60 | us |

### 2.2 Chunk Meshing Web Worker (Headless Chromium, WASM-SIMD=True)

- **Cold world-join `wasm_init` + defs + first job**: median **95.30 ms** (p95 **152.08 ms**)

| Workload (halo=20, smooth AO=1) | Quads | Kernel median (us) | RTT median (us) | Kernel p95 (us) |
|---|---:|---:|---:|---:|
| `empty_air` | 0 | 13.3 | 200.0 | 20.0 |
| `solid_underground` | 0 | 620.0 | 1506.7 | 885.3 |
| `cave_mixed_ao` | 722 | 1633.3 | 2366.7 | 2189.3 |
| `surface_terrain_ao` | 1236 | 1960.0 | 3913.3 | 2057.3 |
| `fluid_shoreline_ao` | 824 | 1240.0 | 2833.3 | 1404.0 |

### 2.3 IndexedDB Blobstore (Headless Chromium, 23.6 MB / 6 shards)

| Metric | Median | p95 |
|---|---:|---:|
| `putMany` batched single-tx supported | `False` | — |
| `cold_write_ms` (6 shards, 23.6 MB) | 263.30 ms | 640.58 ms |
| `warm_read_ms` (6 shards, 23.6 MB) | 306.50 ms | 398.10 ms |
| `deferred_flush_ms` (12 x 64 KB + hints) | 46.80 ms | 62.46 ms |
| `prune_ms` (11 stale keys) | 13.20 ms | 22.60 ms |

### 2.4 Deflate / Zlib Inflate (`WebInflate` JS `tinf`, median us)

| Payload | Chromium (V8) | Node V8 | Raw Size |
|---|---:|---:|---:|
| `texture_64k_zlib` | 1906.7 us | 1206.3 us | 65,536 B |
| `anvil_32k_zlib` | 333.3 us | 180.4 us | 32,768 B |
| `structure_64k_raw` | 513.3 us | 491.9 us | 65,536 B |

### 2.5 Full-App Live Browser Baseline (`site/`, SwiftShader WebGL2)

*(Pending baseline `build.py link` + `build.py site` completion; will be recorded immediately before applying Java/WasmGC changes to the linked engine.)*

---

## 3. Completed Optimizations & Before/After Results

### Milestone 0 — Automated Benchmark Suite & Toolchain Setup
- Added `scripts/bench/neon_bench.py` covering both `--mode kernels` (Node V8 + Headless Chromium WASM-SIMD, chunk meshing Web Worker, IndexedDB blobstore, `WebInflate`) and `--mode app` (cold/warm startup, TitleScreen, world entry, FPS, 1% lows, frame percentiles, long frames, memory, mesh worker stats, server ticks).
- Verified baseline self-checks: `verify_patches_composition.py`, `webgpu_selfcheck.py`, `simd_kernels_selfcheck.py`, `mesh_kernel_selfcheck.py`, `java_es5_audit.py`, `bridge_server_selfcheck.py`, `linker_selfcheck.py`.

*(Wave 1 optimizations launching across 6 non-overlapping domains; results will be logged per milestone below.)*

---

## 4. Planned Optimization Waves (RSI Roadmap)

- **Wave 1A (`mesh-opt`)**: Lazy fluid trig init in `mesh_kernel.c` (`wasm_init` ~95ms -> <5ms), O(1) buried full-occluder skip + 16-block SIMD row skip (`solid_underground` 620us -> <50us), SIMD halo validation, compact `StateLightInfo` AO cache layout, fused AO->`put_quad`, worker buffer pooling.
- **Wave 1B (`simd-inflate-opt`)**: Optimize `simd_aquifer_voronoi_batch`, `simd_sort_translucent_quads`, `simd_biome_fiddle_batch`, `simd_improved_noise_batch`, `simd_perlin_*`; add `simd_sort_centroids` (fixes 9.3x buffer bloat & scalar u16 packing in `WebSimdKernels.java`); add freestanding WASM-SIMD128 `wasm_inflate` kernel + wire `WebInflate.java` (fixing 1000x telemetry bug & slice marshaling); `WebSimdKernels` `web263RawValues` fast paths; `PngImage.java` zero-copy palette/transparency + 8-bit grayscale fast path.
- **Wave 1C (`loading-idb-opt`)**: `minecraft_blobstore.js` single-tx `putMany`/`delMany`, microtask-batched puts/deletes, debounced `localStorage` hints, direct `Uint8Array` IDB storage; `minecraft_xz_loader.js` sequential decode on low-end + remove duplicate `packed.slice()`; `make_offline.py` + `index.html` eliminate cold-boot peak RAM retention (`pendingOfflineCacheWrite` / monolithic `packArchive` / 45MB `assets.bin` realloc); `serve_minecraft_web.py` caching/ETag/COOP-COEP support.
- **Wave 1D (`saves-nio-opt`)**: `WebSaves.java` populate `pieceHashes` on restore (eliminates first-mutation full `.mca` re-upload), wall-clock flush cadence (fixes 200-500ms runaway server flushes), inactivity watchdog on `file://`, pre-sized grouped piece restore, `TRandomAccessFile` no-`fullDirty` on open, `WebWorlds.levelIds()` direct child listing, streaming `buildArchive()`; `TByteBufferNative` 8-byte unrolled copies, `TByteBufferImpl.compact()` `arraycopy`, reusable scratch in `TFileChannel`/`TInflater`.
- **Wave 1E (`gpu-lod-opt`)**: Vanilla WebGPU instanced LOD (`SOLID_TERRAIN_MULTIDRAW` / `TRANSLUCENT_TERRAIN_MULTIDRAW`) + dirty-check transform upload; `WebLodEngine` budgeted `onChunkUnloadBeforeDrop`, lower-mip eviction for persisted real chunks on 4 GB RAM, split `refreshRegionStates`; `WebGpuNatives` compute-shader `packGenerateMipmaps`, zero-alloc `bundleSeen` table + `inBundleIds` leak fix + low-end TTL/caps; `WebGpuCommandEncoder` per-texture `lastUsedFrame` direct `writeToTexture`; `WebGpuBuffer` gap split + skip dying flush; `WebGpuPipeline` throttled `pruneDeadGroups`; `WebGpuShaderPackRuntime` overflow UBO chunks + hashed `bgCache` + depth0/depth1 swap + skip unused `prepScene`; `ShaderPackRuntime` gate `RGBA32F` on low-end + persistent blit FBOs + WebGL2 state cache; `WebChunkBuildQueue.setLowEnd()` bug fix + task split + scaled `WebOcclusionProbe`.
- **Wave 1F (`server-gen-opt`)**: Defer/skip eager `startPrewarm()` on low-end & `WebWorkerServer.stop()`; `WebServerMain` zero-alloc timer & idle sleep; `WebWorkerTransport` zero-copy `structures.bin` transfer + `canInPlace` cache guard + release unused `__minecraftGenAssets`; `WebGenLane` keep 1 warm gen worker across world exit/rejoin + fix `inflightCount()` + budgeted `drain()`; `WebGenWorker` scratch `ProtoChunk` reuse + biome LRU cache; `WebWorkerLodSampler` byte-aligned `recenterTrackAt` + border `getBaseHeight` cache; `WebPackResources` client-only `lazyAssets` scan; `WebAudio` adaptive low-RAM cache cap; `WebMain` screen-gated `WebSavesIpc.reconcile()`; enhanced `WebFrameProbe`/`WebMemProbe` p50/p95/p99/1% low telemetry.

---

## 5. Shared Files Modified

| File | Changes | ASTRA Coordination Notes |
|---|---|---|
| *(none yet — Milestone 0 only adds `scripts/bench/neon_bench.py` and `docs/NEON_PROGRESS.md`)* | — | — |

---

## 6. Outstanding Issues & Integration Notes for ASTRA

- Checked `origin` branches (`git fetch origin`): only `origin/main` (`1459ad0`) exists as of setup; no `docs/ASTRA_PROGRESS.md` on remote yet. Will re-fetch before every milestone push to check for ASTRA updates.
- All edits in shared files (`WebMain.java`, `WebWorkerServer.java`, `WebPackResources.java`, `index.html`, `make_offline.py`) are kept strictly outside ASTRA's mod loader / translator / bridge / `MOD_CLASSPATH` sections.
- `scripts/jvm_translator_selfcheck.py` and `scripts/lod_selfcheck.py` will be run on every integration pass to guarantee zero regressions to modded gameplay or LOD parity.
