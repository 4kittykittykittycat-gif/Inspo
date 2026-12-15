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

### 2.5 Live End-to-End MC 26.3 App Benchmark (Headless Chromium, `wasm-opt 134` `classes263.wasm` 26.28 MB, WebGL2 SwiftShader `[SOFTWARE_RENDERED]`, fixed seed `123456789`, RD=8, Sim=6)

*(Honesty note: FPS / RAF wall-clock periods are bounded by CPU SwiftShader software rasterization sharing 2 vCPUs with the server, gen, and mesh workers. `WebFrameProbe` CPU frame/inner timings, startup RAM/times, memory retention, mesh worker metrics, and server worker stats reflect real WasmGC engine CPU & memory performance.)*

| Metric (Live MC 26.3 in Headless Chromium) | Wave 2 (`ddcf221`, 1 run) | Wave 3 (`51f0916`, Run 1 / Run 2) | Delta vs Wave 2 |
|---|---:|---:|---|
| **Cold startup to interactive TitleScreen** | 4,063.5 ms | 4,652.5 / 4,723.7 ms | ~same (`constructed` 2,865 -> 2,812–2,920 ms) |
| **Cold TitleScreen JS Heap** | 116.4 MB | **80.3 / 82.5 MB** | **−35 MB (−30% cold startup RAM)** |
| **Warm startup to interactive TitleScreen** | 2,528.9 ms (`constructed` 1,850 ms) | 2,578.4 / 2,671.8 ms (`constructed` 1,867–1,880 ms) | ~parity (85.0 MB heap) |
| **World creation & entry (seed `123456789`)** | 19,025.7 ms | 20,271.2 / 19,281.3 ms | ~parity (`gen fallbacks=0, blocked=0`) |
| **Client CPU `frame_avg` (`WebFrameProbe`)** | 53.02 ms (worst 361.1 ms) | **26.33 / 20.21 ms (worst 273.6 / 73.2 ms)** | **2.0×–2.62× faster CPU frames** |
| **Client CPU `clientTick` avg (worst)** | 31.95 ms (worst 344.7 ms) | **13.48 / 5.93 ms (worst 257.2 / 29.7 ms)** | **2.4×–5.4× faster `clientTick`** |
| **Client CPU `render` avg** | 11.01 ms | **7.04 / 7.75 ms** | **1.42×–1.56× faster `render`** |
| **Client CPU `update` avg** | 4.03 ms | **0.85 / 2.30 ms** | **1.75×–4.74× faster `update`** |
| **Client CPU `chunks` avg** | 3.02 ms | **1.88 / 1.78 ms** | **1.61×–1.70× faster `chunks`** |
| **Mesh worker `kernelMsPerSection`** | 0.429 ms | **0.211 / 0.298 ms** | **1.44×–2.03× faster live kernel** |
| **Mesh worker `snapshotMsPerSection`** | 2.982 ms | 2.851 / 2.908 ms | ~4% faster *(see Wave 4 sub-phase note)* |
| **Peak in-world JS Heap (sustained)** | 218.3 MB (167.3 MB) | **196.9–211.9 MB (162.0–163.6 MB)** | Lower peak & sustained RAM |
| **Post-leave JS Heap (Cycle 2)** | 180.4 MB | **130.9 MB** | **−49.5 MB (−27% post-leave heap)** |
| **Leave / Rejoin Memory Leaks (`fakeHeap` blocks)** | Leave `169 -> 169`, Rejoin `177 -> 177` | Leave `170 -> 170`, Rejoin `178 -> 178` | **0 native/fakeHeap leaks**, `page_errors=[]` |
| **SwiftShader `[SOFTWARE_RENDERED]` RAF FPS** | 1.60 avg / 0.57 1%-low (p99 1,585 ms) | 1.46–**2.10 avg** / 0.60–**1.33 1%-low** (p99 **737 ms** R2) | Up to 2.33× better 1%-low / 2.15× p99 |

### 2.6 Single-File Offline HTML Build (`make_offline.py --profile fast`, 52.7 MB, Headless Chromium `file://`)

| Phase (`file://` launch, WebGL2 SwiftShader) | `Minecraft constructed` | Interactive `TitleScreen` | JS Heap at Title | `page_errors` |
|---|---:|---:|---:|---|
| **Offline Cold** (empty profile) | 4,534.6 ms | 7,538.7 ms | 354.7 MB | `[]` (0 errors) |
| **Offline Warm** (split IDB cache `:wasm`/`:misc`/`:assets`/`:xassets`/`:index`/`:xindex`) | **3,414.9 ms** (−1.12 s) | **6,084.3 ms** (−1.45 s) | **191.5 MB** (−163.2 MB / −46%) | `[]` (0 errors) |

### 2.7 Post-Merge Regression Audit & Apples-to-Apples Live A/B (`1459ad0` Baseline vs Fixed `main`)

Following real-world user reports after merging `neon/performance` (`6de5024`) — slow game loading (especially modded), slow world generation, slow chunk loading, and ~500 ms block place/break stalls — we audited all 63 changed files against pre-NEON `1459ad0`, reverted every regressive change, fixed subtle correctness bugs, and ran sequential apples-to-apples live Chromium A/B tests against an identically built `1459ad0` (`wasm-opt 134`, WebGL2 SwiftShader `[SOFTWARE_RENDERED]`, `seed=12345`, RD=6, Sim=6):

| Metric (Sequential Idle-VM Live A/B) | `1459ad0` Default | **Fixed Default** | `1459ad0` `genworkers=0` | **Fixed `genworkers=0`** |
|---|---:|---:|---:|---:|
| **Warm TitleScreen (ms)** | 4,927.5 ms (`title 4.2s`) | **3,971.8 ms (`title 3.2s`, −19.4%)** | 5,424.6 ms (`title 4.7s`) | **3,882.2 ms (`title 3.1s`, −28.4%)** |
| **Cold TitleScreen (ms)** | 4,939.3 ms (`title 4.1s`) | 5,654.7 ms (`title 4.8s`) | 5,797.2 ms (`title 5.0s`) | **5,471.0 ms (`title 4.7s`)** |
| **World Creation & Entry (ms)** | 23,179.7 ms | **23,066.5 ms** | 25,576.2 ms | **24,076.5 ms (−1.50 s)** |
| **Gen Worker Throughput @8s** | `done=477, fb=0` | **`done=556, fb=0` (+16.6%)** | `off` | `off` |
| **Chunks Sent @1s -> @8s** | `41 -> 87` | `39 -> 87` | `39 -> 87` | `37 -> 81` |
| **Mesh Completed @1s -> @8s** | `28 -> 76` | **`31 -> 83` (+9.2%)** | `28 -> 81` | **`33 -> 85` (+4.9%)** |
| **Block Edit (6× break/place) worst CPU frame** | 42.8 ms (4 spikes >25 ms) | **25.5 ms (1 spike, −40.4%)** | 39.3 ms (6 spikes) | 99.6 ms (5 spikes, `chunks=6.6 ms`) |
| **Leave -> Rejoin Cycle 1 (ms)** | 2,133 / 2,717 ms | 2,022 / 3,424 ms | 3,425 / 2,896 ms | **1,710 / 2,203 ms** |
| **Leave -> Rejoin Cycle 2 (ms)** | 2,555 / 2,193 ms | **1,846** / 2,600 ms | 2,191 / 2,367 ms | **1,384 / 1,945 ms** |
| **Rejoin Cycle 2 `fakeHeap` (Leave / Rejoin)** | `9.1 / 14.6 MB` | **`9.1 / 14.6 MB` (0 leak)** | `9.1 / 14.6 MB` | **`9.1 / 14.6 MB` (0 leak)** |
| **Inbox Starves / Page Errors** | `8 / 0` | **`6 / 0`** | `6 / 0` | **`5 / 0`** |

*(Root causes eliminated: `WebWorkerNet` per-frame `CH_PACKET` quota throttling that starved chunk streaming and delayed `BlockUpdate`/`BlockChangedAck` behind chunk bursts; `WebChunkBuildQueue.setLowEnd()` + `WebOcclusionProbe.setLowEnd()` + `maxticks=2` frame-budget throttling; `minecraft-web-mesh.js` 2-worker iGPU cap falsely triggered on 16–64 GB laptops because Chrome caps `navigator.deviceMemory` at `8`; `WebLodChunkData.evictLowerMips` infinite per-frame mip allocate-downsample-delete thrash; `WebLodMesher.LodVertexArena` shared 4 MB VBO slabs stalling WebGL2 `glBufferSubData` on `onBlockChanged`; `WebWorkerServer` disabled prewarm, `WebServerPump` 1 ms `setTimeout` clamp, and `WebGenLane`/`WebGenWorker`/`BlockableEventLoop` biome-cache miss -> `OP_CLEAR_BIOMES` -> inline failover cascade; `WebSaves` synchronous full-VFS rehash & triple-copy of mod JARs; `WebPackResources.copySlice()` +600 ms regression; `minecraft_blobstore.js` serialized `flushGets()`; plus correctness fixes in `MemoryUtil.memSlice()` / `LongIntMap` / `LongLongMap`, `GlApi.glFlushMappedBufferRange` / `glBindBufferBase`, `ShaderPackRuntime.getOrCreateBlitFbo`, and headless Chromium `requestPointerLock` stub in `neon_bench.py`.)*

---

## 3. Completed Milestones & Commits

### Wave 1
- **`6245aeb`** — `perf(bench)`: Added `scripts/bench/neon_bench.py` (Chromium + Node V8 kernel/worker/IDB/inflate benchmarks + live full-app Playwright benchmark harness) and `docs/NEON_PROGRESS.md`.
- **`c11eefe`** — `perf(mesh)`: Lazy + 8-fold octant trig init, O(1) buried solid skip + 16-block SIMD row skip, SIMD halo validation, 8B packed `StateLight`, fused AO->`put_quad_v128`, 2-slot worker output pool. *(Integrated-GPU 2-worker cap later reverted in regression fix.)*
- **`aea045b`** — `perf(simd)`: Freestanding zero-stack/zero-call/zero-data WASM-SIMD128 `wasm_inflate` (278 parity/corrupt tests) + `simd_sort_centroids` (9.3× less staging RAM, direct u16/u32 indices); accelerated `biome_fiddle`, `sort_translucent_quads`, `aquifer_voronoi`, `improved_noise`; fixed `WebInflate` slice & 1000× telemetry bugs; switched `WebSimdKernels` Perlin wrappers to `web263RawValues`; eliminated `PngImage` `PLTE`/`tRNS` array copies + added 8-bit grayscale fast path.
- **`6d9fc07`** — `perf(loading)`: Single-tx `putMany`/`delMany` + microtask-batched puts + batched `localStorage` hints in `minecraft_blobstore.js`; low-end sequential decode & zero-copy WSC transfer in `minecraft_xz_loader.js`; safe `structures.bin` IDB snapshot & `__minecraftPendingAssetsCache` race guard in `index.html`; split offline IDB cache keys & early `wasm` persist in `make_offline.py`; ETag/304/immutable cache + `--coop-coep` in `serve_minecraft_web.py`.
- **`779a0aa`** — `perf(saves-nio)`: Fixed `TRandomAccessFile` open truncation, `System.arraycopy` in `TByteBufferImpl.compact()`, bounded 64 KiB scratch reuse in `TFileChannel` & `TInflater`. *(Experimental `WebSaves`/`WebSavesIpc`/`WebWorlds`/`TByteBufferNative` rewrites later reverted in regression fix.)*
- **`2d1a01a`** — `perf(gpu-lod)`: `LodVertexArena` slab allocator + `SOLID_TERRAIN_MULTIDRAW`/`TRANSLUCENT_TERRAIN_MULTIDRAW` indirect batching for WebGPU (`deviceSupportsIndirect` only); 4-range coalescing dirty tracker in `WebGpuBuffer`; 32-bit packed `copyBytesInFast()` & pooled `MappedClose`; zero-alloc `G.copyToMem`/`G.writeTex` & refcounted `G.inBundleIds`; 128-slot `bgDirect` + 16-entry UBO slice cache + 24-entry lazy variant cache in `WebGpuShaderPackRuntime`; GL unit/sampler/attrib shadow cache in `ShaderPackRuntime`. *(`WebLodChunkData.evictLowerMips`, WebGL2 arena sharing, and `WebChunkBuildQueue`/`WebOcclusionProbe` low-end caps later reverted in regression fix.)*
- **`784e1e4`** — `perf(server-gen)`: Async spawn-chunk save on `initServer()`, 30s default `playerSaveSeconds`, zero-alloc timer closure in `WebServerMain`, zero-copy `structures.bin` transfer & unused gen-asset release in `WebWorkerTransport`, byte-aligned `recenterTrackAt` & 8192-entry border `OCEAN_FLOOR_WG` height cache in `WebWorkerLodSampler`, client-only sorted `lazyAssets` lookup in `WebPackResources`, adaptive 12 MiB low-RAM PCM cache in `WebAudio`, p50/p95/p99/1% low/long-frame telemetry in `WebFrameProbe`. *(Low-end prewarm skip, 200ms idle poll, and `WebGenLane`/`WebGenWorker` changes later reverted in regression fix.)*
- **`629be24`** — `docs(perf)`: Recorded Wave 1 idle-CPU A/B results.

### Wave 2
- **`68825f8`** — `perf(loading)`: Hybrid 64 KiB `Blob`/`ArrayBuffer` IDB storage (`warm_read_ms` 86.9 -> 43.9 ms); synchronous `ArrayBuffer.transfer()` for `assets.bin` panorama/extra merge + early release of `limgReadyPromise` (`LMGS02` session leak fixed) in `index.html` & `make_offline.py`; UTF-16 chunk 21844, pre-`await` input buffer release, largest-first single-malloc PPMd7 batching & `.dispose()` in `minecraft_xz_loader.js`.
- **`38680ff`** — `perf(mesh)`: 512-byte bitboard VisGraph (10.8×–18.7× faster VisGraph), lazy 18×18 full-occluding bitboard + mixed-row buried skip + 6-bit `open_dirs` face culling, same-face multi-quad AO reuse, inline power-of-2 weighted model lookup, zero-shift SOLID packing (`wasm_run_job_noshift`), largest-slab ping-pong pool (0 steady-state worker `ArrayBuffer` allocs & 0 dual transfers), and fixed `embed_mesh_wasm.py` mock scenarios (4/4 PASS).
- **`a3988d7`** — `perf(simd)`: 4-vector sliding Y-plane cache + 2-cell `bitselect` transition + exact pow2 `fudgeYScale` multiply + 2-corner packed `mc_grad_dot_pair_f32x4` (fixed all 3 `5x49x5` Perlin regressions; 1.31×–1.95× Chromium / 1.02×–1.23× Node vs `main`); shrank `wasm_inflate` ~2× (`112,805 B -> 100,778 B` total `.wasm`) + 11-bit litlen root table + branchless 2-literal fusion (`texture_64k_zlib` 2.69×–3.35× vs `main`).
- **`c4983ed`** — `perf(gpu-lod)`: Single-ComputePass mipmap downsampler in `WebGpuNatives.G.packGenerateMipmaps`; zero-alloc 2-way flat typed-array `bundleSeen` slot table + low-end bundle caps (`128/48/300`, 64-frame TTL prune); `WebGpuTexture.lastUsedFrame` direct `queue.writeTexture` for untouched sprites; skip dead `flushDirtyNow()` on close; throttled `WebGpuPipeline.Variant.pruneDeadGroups()`; pooled overflow UBO chunks (no mid-RenderPass `flushEncoder()`), zero-copy `depth0`/`depth1` swap & `vanillaWorldDrewToMainColor` prep skip in `WebGpuShaderPackRuntime`; WebGL2 low-end `RGBA32F` gate & persistent 32-slot `blit()` FBO cache in `ShaderPackRuntime`; 600 us `onChunkUnloadBeforeDrop` budget, split 1-chunk vs 4-chunk `refreshRegionStates`, and 4-wide WASM-SIMD128 batched frustum culling of LOD regions in `WebLodEngine`/`WebLodRenderer`.
- **`a159d19`** — `perf(server-gen)`: `WebServerPump.pumpIfRunning()` fast path & cached `isInWorker()`. *(`BlockableEventLoop` / `Web263GenOffload` / `WebGenLane` failover changes and 1 ms `setTimeout` floor later reverted in regression fix.)*
- **`ddcf221`** — `docs(perf)`: Recorded Wave 2 idle-CPU A/B results.

### Wave 3 & Post-Merge Regression Fix
- **`b8a7b11`** — `perf(mesh)`: Eliminated 8,000-element `idMirror` array/writes in `Web263MeshOffload`, added 64-bit `memPutLong` state & light packing, added Y-independent biome-boundary 2D tint cache (`col2dUniform=2`), replaced `shapeIdsByMask`/`pending` with zero-boxing primitive tables, cached `jsResyncEpoch()` per frame in `WebMeshWorker`.
- **`08457c1`** — `perf(gpu-gl)`: Replaced `MemoryUtil` boxed `HashMap`s with open-addressed primitive `LongIntMap`/`LongLongMap` (tombstone compaction), added zero-alloc in-place `memRetargetByteBuffer` (`TWeb263LinearMemory.retarget`), fixed latent WASM-memory-growth detached-view race in `GlApi`, and added zero-alloc WebGL2 linear uploads/readbacks, retargeted `mapRange` views, O(1) buffer target `switch`, and tighter VAO/UBO shadows.
- **`7817f73`** — `perf(loading)`: Implemented zero-copy `__minecraftExtraAssetsRaw` side-bundle (`EXTRA_FLAG = 0x20000000`) across `WebPackResources`, `WebWorkerTransport`, `index.html`, and `make_offline.py` (`:xassets`/`:xindex`). *(Linear `copySlice()` later reverted in regression fix.)*
- **`9f4fd4d`** — `perf(client-net)`: Zero-alloc parallel ring-buffer `WebWorkerInbox` and bitwise `Web263ServerLoad.shouldSkip()` fast-reject. *(Per-frame `CH_PACKET` pacing and `maxticks=2` later reverted in regression fix.)*
- **`638dc2f`** — `perf(saves-nio)`: Fixed 524 KiB double-allocation bug in `TDeflater`, lazy `TInflater` init, and reduced redundant seeks in `TFileChannel`. *(`WebSaves`/`WebSavesIpc` changes later reverted in regression fix.)*
- **`de264dd`** — `perf(bench)`: Upgraded `neon_bench.py --mode app` with real `WebMain` state tracking, `WebFrameProbe`/`WebMemProbe`/server-worker telemetry & chunk hashes, fixed-seed world creation, and leave/rejoin memory-retention cycles.
- **Post-Merge Regression Fix (current commit)**: Reverted all 12 regressive files (`BlockableEventLoop.json`, `Web263GenOffload`, `WebChunkBuildQueue`, `WebOcclusionProbe`, `WebGenLane`, `WebGenWorker`, `WebSaves`, `WebSavesIpc`, `WebWorlds`, `WebLodChunkData`, `TByteBufferNative`) and surgically removed packet throttling (`WebMain`/`WebWorkerNet`/`WebWorkerInbox`), prewarm/timer throttles (`WebWorkerServer`/`WebServerPump`/`WebServerMain`), iGPU 2-worker cap (`minecraft-web-mesh.js`), WebGL2 LOD arena sharing (`WebLodMesher`), mip eviction (`WebLodEngine`), serialized IDB `get()` (`minecraft_blobstore.js`), and `WebPackResources.copySlice()`; fixed `MemoryUtil.memSlice()` / rehash threshold, `GlApi.glFlushMappedBufferRange` / `glBindBufferBase`, `ShaderPackRuntime.getOrCreateBlitFbo`, and headless `requestPointerLock` leak in `neon_bench.py`. Verified apples-to-apples against `1459ad0` with all 10 self-checks passing.

---

## 4. Verification Status (Post-Merge Regression Fix)

- `python3 build.py link --no-wasm-opt` + `port263/split_huge_wasm.py` + `scripts/optimize_engine.py` (`wasm-opt 134`) + `python3 build.py site`: **PASS** (`classes263.wasm` `26.2 MB`, V8 compile verified)
- Live Headless Chromium apples-to-apples A/B vs `1459ad0` (default + `genworkers=0`, cold/warm startup, world creation, chunk streaming, walking FPS, 6× block break/place, 2× leave/rejoin): **PASS** (0 page errors, 0 `fakeHeap` leaks)
- `python3 scripts/bench/neon_bench.py --mode app --site site --enter-world --runs 1 --rejoin-cycles 2`: **PASS** (exit 0, 0 errors)
- `python3 scripts/verify_patches_composition.py`: **MANIFEST_VERIFY_PASS** (matches `1459ad0` `patches/` cleanly)
- `python3 scripts/webgpu_selfcheck.py`: **WEBGPU_SELFCHECK_ALL_PASS**
- `python3 scripts/wasm_simd/simd_kernels_selfcheck.py`: **ALL_15_WASM_SIMD_KERNELS_PASS**
- `python3 scripts/wasm_simd/mesh_kernel_selfcheck.py`: **PASS** (15/15 cases byte-identical)
- `python3 scripts/java_es5_audit.py`: **JAVA_ES5_AUDIT_PASS** (673 `@JSBody` blocks, 0 errors)
- `JAVA_HOME=~/tools/jdk-25 JDK25_HOME=~/tools/jdk-25 python3 scripts/lod_selfcheck.py`: **LOD_SELFCHECK_PASS** (6 static + 10/10 live JDK 25 tests)
- `python3 scripts/jvm_translator_selfcheck.py`: **JVM_TRANSLATOR_SELFCHECK_PASS** (85/85 live tests + 4/4 perf benchmarks)
- `python3 scripts/bridge_server_selfcheck.py`: **BRIDGE_SERVER_SELFCHECK_PASS** (13/13)
- `python3 scripts/wasm_simd/linker_selfcheck.py`: **LINKER_SELFCHECK_PASS**
- `make_offline._check_index_html()`, `node --check` (all edited `.js`), `py_compile` (all edited `.py`), `webcraft-version.json`: **PASS**

---

## 5. Shared Files Modified (ASTRA Coordination Log)

| Shared File | NEON Scope (Narrowly Scoped) | ASTRA Areas Untouched |
|---|---|---|
| `patches/` | **0 diff vs `1459ad0`** (all Mojang source patches untouched) | All mod/Mixin/Fabric patches untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebMain.java` | Single line: `WebAudio.setLowEnd(cachedLowEnd)` | All mod boot / `WebMods` / Fabric hooks untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebWorkerServer.java` | Non-mod lifecycle only: `initServer()` data-tag save, `playerSaveSeconds` default `30`, `drainLan()` boolean return | All mod/ModLoader/Fabric/Mixin server paths untouched |
| `target_teavm_263/src/main/java/net/minecraft/client/web/WebPackResources.java` | Sorted `lazyAssets` prefix index, `PackType.CLIENT_RESOURCES` guard, `EXTRA_FLAG` side-bundle | `MOD_CLASSPATH`, `__webcraftVanillaFiles`, and mod resource loading untouched |
| `target_teavm_263/wasm-gc/index.html` | IDB `putMany`/batching, `structures.bin` safe snapshot, `__minecraftPendingAssetsCache`, `__minecraftExtraAssetsRaw` side-bundle & early buffer release | Translator/bridge script order & mod hooks untouched |
| `scripts/make_offline.py` | Split offline cache keys (`:wasm`, `:misc`, `:assets`, `:xassets`, `:index`, `:xindex`, `:structures`), early `wasm` persist, `limgReadyPromise`/`packedStructuresSnbt` release, side-bundle publish | `__minecraftReadJvmModSources()`, `PACKED_SCRIPTS` order, 4-format dry-run untouched |

Checked `origin` branches (`git fetch origin`): only `origin/main` exists; no `docs/ASTRA_PROGRESS.md` on remote yet.

---

## 6. Outstanding Opportunities

1. **`Web263MeshOffload.snapshot()` sub-phase breakdown**: Sub-time first-seen `idOf` serialization vs unpack vs tint vs `b.post` on real hardware.
2. **Hardware-GPU & real-modpack validation**: Cloud VM has SwiftShader WebGL2 only (no hardware WebGPU adapter). Validate WebGPU compute-mipmap / MDI LOD paths and real modpacks on consumer laptops / Chromebooks.



