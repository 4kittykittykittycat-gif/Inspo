// minecraft-web by chiikabu (https://github.com/chiikabu)

package net.minecraft.client.web;

import com.mojang.datafixers.util.Pair;
import com.mojang.serialization.Codec;
import com.mojang.serialization.DynamicOps;
import com.mojang.serialization.codecs.RecordCodecBuilder;
import it.unimi.dsi.fastutil.longs.Long2ObjectOpenHashMap;
import it.unimi.dsi.fastutil.objects.ReferenceOpenHashSet;
import it.unimi.dsi.fastutil.shorts.ShortList;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.EnumSet;
import java.util.HashMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Supplier;
import net.minecraft.SharedConstants;
import net.minecraft.core.Holder;
import net.minecraft.core.HolderLookup;
import net.minecraft.core.HolderSet;
import net.minecraft.core.LayeredRegistryAccess;
import net.minecraft.core.QuartPos;
import net.minecraft.core.Registry;
import net.minecraft.core.RegistryAccess;
import net.minecraft.core.registries.Registries;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.Tag;
import net.minecraft.network.FriendlyByteBuf;
import net.minecraft.resources.RegistryDataLoader;
import net.minecraft.resources.RegistryOps;
import net.minecraft.resources.RegistryValidator;
import net.minecraft.resources.ResourceKey;
import net.minecraft.server.Bootstrap;
import net.minecraft.server.RegistryLayer;
import net.minecraft.server.WorldLoader;
import net.minecraft.server.packs.repository.PackRepository;
import net.minecraft.server.packs.repository.ServerPacksSource;
import net.minecraft.server.packs.resources.CloseableResourceManager;
import net.minecraft.tags.TagLoader;
import net.minecraft.util.Mth;
import net.minecraft.util.Util;
import net.minecraft.world.flag.FeatureFlags;
import net.minecraft.world.level.ChunkPos;
import net.minecraft.world.level.LevelHeightAccessor;
import net.minecraft.world.level.WorldDataConfiguration;
import net.minecraft.world.level.biome.Biome;
import net.minecraft.world.level.biome.BiomeGenerationSettings;
import net.minecraft.world.level.biome.BiomeManager;
import net.minecraft.world.level.biome.BiomeSpecialEffects;
import net.minecraft.world.level.block.Blocks;
import net.minecraft.world.level.block.state.BlockState;
import net.minecraft.world.level.chunk.ChunkGenerator;
import net.minecraft.world.level.chunk.LevelChunkSection;
import net.minecraft.world.level.chunk.PalettedContainer;
import net.minecraft.world.level.chunk.PalettedContainerFactory;
import net.minecraft.world.level.chunk.ProtoChunk;
import net.minecraft.world.level.chunk.UpgradeData;
import net.minecraft.world.level.chunk.status.ChunkStatus;
import net.minecraft.world.level.levelgen.Beardifier;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.NoiseBasedChunkGenerator;
import net.minecraft.world.level.levelgen.RandomState;
import net.minecraft.world.level.levelgen.blending.Blender;
import net.minecraft.world.level.levelgen.carver.WorldCarver;
import org.teavm.jso.JSBody;
import org.teavm.jso.JSFunctor;
import org.teavm.jso.JSObject;
import org.teavm.jso.typedarrays.Int8Array;

public final class WebGenWorker {
	private static final Map<String, Dimension> dimensions = new HashMap<>();
	private static int workerIndex;
	private static WorldDataConfiguration cachedConfig;
	private static boolean cachedPruned;
	private static RegistryAccess.Frozen cachedRegistries;
	private static EnumSet<Heightmap.Types> terrainHeightmaps;

	private WebGenWorker() {
	}

	private static EnumSet<Heightmap.Types> terrainHeightmaps() {
		EnumSet<Heightmap.Types> set = terrainHeightmaps;
		if (set == null) {
			set = EnumSet.of(
				Heightmap.Types.MOTION_BLOCKING,
				Heightmap.Types.MOTION_BLOCKING_NO_LEAVES,
				Heightmap.Types.OCEAN_FLOOR,
				Heightmap.Types.WORLD_SURFACE
			);
			terrainHeightmaps = set;
		}
		return set;
	}

	@JSBody(script = "return !!self.__minecraftGenWorker;")
	public static native boolean isGenRole();

	@JSBody(script = "return self.__minecraftGenWorkerIndex | 0;")
	private static native int genIndex();

	public static void run() {
		workerIndex = genIndex();
		System.setProperty(Credits.open(16150, 30252, 50378, 23864, 65121, 56953, 20163, 9233, 4513, 32803, 63638, 55468, 13928, 63354, 22928, 47281, 34039, 2192, 25633, 23918, 62245, 16541), "true");
		System.setProperty("java.awt.headless", "true");
		SharedConstants.CHECK_DATA_FIXER_SCHEMA = false;
		SharedConstants.tryDetectVersion();
		long t = System.currentTimeMillis();
		// Set via system property BEFORE touching Language so Language.<clinit> does not run first!
		System.setProperty("minecraft.web.suppressMissingLangWarn", "true");
		WebPackResources.preload();
		Bootstrap.bootStrap();
		WebSimdKernels.install();
		log("gen worker " + workerIndex + " bootstrapped in " + (System.currentTimeMillis() - t) + "ms");
		listen(data -> onMessage(data.copyToJavaArray()));
		FriendlyByteBuf ready = WebGenCodec.buf(16);
		ready.writeByte(WebGenCodec.READY);
		ready.writeVarInt(workerIndex);
		post(WebGenCodec.toInt8AndRelease(ready));
	}

	public static void fail(final Throwable e) {
		log("gen worker " + workerIndex + " failed: " + e);
		throw new RuntimeException(e);
	}

	private static void onMessage(final byte[] msg) {
		FriendlyByteBuf buf = WebGenCodec.wrap(msg);
		byte tag = buf.readByte();
		try {
			if (tag == WebGenCodec.INIT) {
				init(buf);
			} else if (tag == WebGenCodec.JOB) {
				job(buf);
			} else if (tag == WebGenLane.OP_RESET) {
				// Release per-world Dimension state (generators, RandomState, scratch chunks, biome caches)
				// while keeping cachedRegistries warm across world exit/rejoin.
				dimensions.clear();
			} else if (tag == WebGenLane.OP_CLEAR_BIOMES) {
				String dim = buf.readUtf();
				Dimension d = dimensions.get(dim);
				if (d != null && d.biomeCache != null) {
					d.biomeCache.clear();
				}
			} else {
				throw new IllegalStateException("unknown message " + tag);
			}
		} catch (Throwable e) {
			log("gen worker " + workerIndex + ": " + e);
			throw new RuntimeException(e);
		}
	}

	private static void init(final FriendlyByteBuf buf) throws Exception {
		int protocol = buf.readVarInt();
		if (protocol != WebGenCodec.PROTOCOL) {
			throw new IllegalStateException("protocol " + protocol);
		}
		String dimension = buf.readUtf();
		long seed = buf.readLong();
		int minY = buf.readInt();
		int height = buf.readInt();
		String fingerprint = buf.readUtf();
		Tag configTag = buf.readNbt();
		Tag generatorTag = buf.readNbt();
		long t = System.currentTimeMillis();
		WorldDataConfiguration config = WorldDataConfiguration.CODEC.parse(NbtOps.INSTANCE, configTag).getOrThrow();
		boolean tryPruned = isVanillaDefault(config);
		RegistryAccess.Frozen access = null;
		ChunkGenerator generator = null;
		if (tryPruned) {
			try {
				access = getOrLoadWorldgenRegistries(config, true);
				String mine = WebGenCodec.registryFingerprint(WebGenCodec.biomes(access));
				if (!mine.equals(fingerprint)) {
					// Full WORLD_REGISTRIES loads the exact same vanilla pack & static Block registry,
					// so a fingerprint mismatch cannot be resolved by falling back to pruned=false
					// (which also omits non-worldgen registries in the worker snapshot).
					Dimension d = new Dimension();
					d.name = dimension;
					d.declined = "registry fingerprint " + mine + " != server " + fingerprint;
					dimensions.put(dimension, d);
					log("gen worker " + workerIndex + ": " + d.declined);
					return;
				}
				DynamicOps<Tag> ops = RegistryOps.create(NbtOps.INSTANCE, access);
				generator = ChunkGenerator.CODEC.parse(ops, generatorTag).getOrThrow();
			} catch (Throwable e) {
				log("gen worker " + workerIndex + ": pruned registries fallback (" + e + ")");
				access = null;
				generator = null;
			}
		}
		if (access == null) {
			try {
				access = getOrLoadWorldgenRegistries(config, false);
				String mine = WebGenCodec.registryFingerprint(WebGenCodec.biomes(access));
				if (!mine.equals(fingerprint)) {
					Dimension d = new Dimension();
					d.name = dimension;
					d.declined = "registry fingerprint " + mine + " != server " + fingerprint;
					dimensions.put(dimension, d);
					log("gen worker " + workerIndex + ": " + d.declined);
					return;
				}
				DynamicOps<Tag> ops = RegistryOps.create(NbtOps.INSTANCE, access);
				generator = ChunkGenerator.CODEC.parse(ops, generatorTag).getOrThrow();
			} catch (Throwable e) {
				Dimension d = new Dimension();
				d.name = dimension;
				d.declined = "worldgen registries unavailable (" + e.getClass().getSimpleName() + ": " + e.getMessage() + ")";
				dimensions.put(dimension, d);
				log("gen worker " + workerIndex + ": " + d.declined);
				return;
			}
		}
		Dimension d = new Dimension();
		d.name = dimension;
		if (!(generator instanceof NoiseBasedChunkGenerator noise)) {
			d.declined = "generator " + generator.getClass().getSimpleName();
			dimensions.put(dimension, d);
			return;
		}
		d.generator = noise;
		d.randomState = RandomState.create(access.lookupOrThrow(Registries.NOISE), seed, noise.generatorSettings().value());
		d.heights = LevelHeightAccessor.create(minY, height);
		d.containers = PalettedContainerFactory.create(access);
		d.biomeSeed = BiomeManager.obfuscateSeed(seed);
		d.sectionCount = d.heights.getSectionsCount();
		d.minSectionY = d.heights.getMinSectionY();
		d.quartMinY = QuartPos.fromBlock(minY);
		d.quartMaxY = d.quartMinY + QuartPos.fromBlock(height) - 1;
		// Pre-encode one empty AIR terrain section so ScratchProtoChunk resets dirty sections in O(1) without allocation.
		FriendlyByteBuf emptyTmp = WebGenCodec.buf(32);
		new LevelChunkSection(d.containers).web263WriteTerrain(emptyTmp);
		d.emptySectionBuf = WebGenCodec.wrap(WebGenCodec.bytes(emptyTmp));
		d.biomeCache = new LinkedHashMap<>(96, 0.75F, true);
		@SuppressWarnings("unchecked")
		PalettedContainer<Holder<Biome>>[][] activeSlots =
			(PalettedContainer<Holder<Biome>>[][]) new PalettedContainer<?>[9][];
		d.activeSlots = activeSlots;
		d.carverBiomeCache = new Long2ObjectOpenHashMap<>(256);
		final int dMinSectionY = d.minSectionY;
		final int dQuartMinY = d.quartMinY;
		final int dQuartMaxY = d.quartMaxY;
		d.biomes = new BiomeManager(new BiomeManager.Web263SectionBiomeResolver() {
			@Override
			public Holder<Biome> getNoiseBiome(final int qx, final int qy, final int qz) {
				int cx = QuartPos.toSection(qx) - d.currentX + 1;
				int cz = QuartPos.toSection(qz) - d.currentZ + 1;
				int slot = (cx < 0 || cx > 2 || cz < 0 || cz > 2) ? 4 : (cz * 3 + cx);
				int clampedY = Mth.clamp(qy, dQuartMinY, dQuartMaxY);
				int secIdx = (clampedY >> 2) - dMinSectionY;
				return activeSlots[slot][secIdx].get(qx & 3, clampedY & 3, qz & 3);
			}

			@Override
			public Holder<Biome> web263SingleSectionBiome(final int chunkX, final int chunkZ, final int quartY) {
				int cx = chunkX - d.currentX + 1;
				int cz = chunkZ - d.currentZ + 1;
				int slot = (cx < 0 || cx > 2 || cz < 0 || cz > 2) ? 4 : (cz * 3 + cx);
				int clampedY = Mth.clamp(quartY, dQuartMinY, dQuartMaxY);
				int secIdx = (clampedY >> 2) - dMinSectionY;
				PalettedContainer<Holder<Biome>> c = activeSlots[slot][secIdx];
				return c.bitsPerEntry() == 0 ? c.get(0, 0, 0) : null;
			}
		}, d.biomeSeed);
		d.biomes.enablePositionCache();
		d.possibleBiomes = new ReferenceOpenHashSet<>(32);
		dimensions.put(dimension, d);
		log("gen worker " + workerIndex + ": " + dimension + " ready in " + (System.currentTimeMillis() - t) + "ms"
			+ (cachedPruned ? " (pruned)" : " (full)"));
	}

	private static boolean isVanillaDefault(final WorldDataConfiguration config) {
		List<String> enabled = config.dataPacks().getEnabled();
		return enabled.size() == 1 && "vanilla".equals(enabled.get(0))
			&& FeatureFlags.DEFAULT_FLAGS.equals(config.enabledFeatures());
	}

	private static RegistryAccess.Frozen getOrLoadWorldgenRegistries(
		final WorldDataConfiguration config,
		final boolean pruned
	) {
		if (cachedRegistries != null && cachedPruned == pruned && config.equals(cachedConfig)) {
			return cachedRegistries;
		}
		RegistryAccess.Frozen loaded = loadWorldgenRegistries(config, pruned);
		cachedConfig = config;
		cachedPruned = pruned;
		cachedRegistries = loaded;
		return loaded;
	}

	private static Codec<Biome> terrainBiomeCodec() {
		BiomeSpecialEffects dummyEffects = new BiomeSpecialEffects.Builder().waterColor(0).build();
		return RecordCodecBuilder.create(
			i -> i.group(
				Codec.BOOL.fieldOf("has_precipitation").forGetter(Biome::hasPrecipitation),
				Codec.FLOAT.fieldOf("temperature").forGetter(Biome::getBaseTemperature),
				Biome.TemperatureModifier.CODEC.optionalFieldOf("temperature_modifier", Biome.TemperatureModifier.NONE)
					.forGetter(b -> Biome.TemperatureModifier.NONE),
				Codec.FLOAT.fieldOf("downfall").forGetter(b -> 0.0F),
				WorldCarver.LIST_CODEC.optionalFieldOf("carvers", HolderSet.empty())
					.forGetter(b -> HolderSet.empty())
			).apply(i, (hasPrecipitation, temperature, temperatureModifier, downfall, carvers) -> {
				BiomeGenerationSettings.PlainBuilder gen = new BiomeGenerationSettings.PlainBuilder();
				for (Holder<WorldCarver> carver : carvers) {
					gen.addCarver(carver);
				}
				return new Biome.BiomeBuilder()
					.hasPrecipitation(hasPrecipitation)
					.temperature(temperature)
					.temperatureAdjustment(temperatureModifier)
					.downfall(downfall)
					.specialEffects(dummyEffects)
					.generationSettings(gen.build())
					.build();
			})
		);
	}

	private static List<RegistryDataLoader.RegistryData<?>> prunedWorldRegistries() {
		List<RegistryDataLoader.RegistryData<?>> pruned = new ArrayList<>(9);
		for (RegistryDataLoader.RegistryData<?> data : RegistryDataLoader.WORLD_REGISTRIES) {
			ResourceKey<? extends Registry<?>> key = data.key();
			if (key.equals(Registries.BIOME)) {
				pruned.add(new RegistryDataLoader.RegistryData<>(Registries.BIOME, terrainBiomeCodec(), RegistryValidator.none()));
			} else if (key.equals(Registries.CARVER)
				|| key.equals(Registries.NOISE_SETTINGS)
				|| key.equals(Registries.NOISE)
				|| key.equals(Registries.DENSITY_FUNCTION)
				|| key.equals(Registries.MATERIAL_RULE)
				|| key.equals(Registries.MATERIAL_CONDITION)
				|| key.equals(Registries.MULTI_NOISE_BIOME_SOURCE_PARAMETER_LIST)
				|| key.equals(Registries.BLOCK_STATE_PROVIDER)) {
				pruned.add(data);
			}
		}
		return pruned;
	}

	private static RegistryAccess.Frozen loadWorldgenRegistries(
		final WorldDataConfiguration config,
		final boolean pruned
	) {
		PackRepository repository = ServerPacksSource.createVanillaTrustedRepository();
		WorldLoader.PackConfig packConfig = new WorldLoader.PackConfig(repository, config, false, false);
		Pair<WorldDataConfiguration, CloseableResourceManager> opened = packConfig.createResourceManager();
		try (CloseableResourceManager resources = opened.getSecond()) {
			LayeredRegistryAccess<RegistryLayer> initial = RegistryLayer.createRegistryAccess();
			List<Registry.PendingTags<?>> staticTags = TagLoader.loadTagsForExistingRegistries(resources, initial.getLayer(RegistryLayer.STATIC));
			RegistryAccess.Frozen loadContext = initial.getAccessForLoading(RegistryLayer.WORLD);
			List<HolderLookup.RegistryLookup<?>> lookups = TagLoader.buildUpdatedLookups(loadContext, staticTags);
			List<RegistryDataLoader.RegistryData<?>> registries = pruned ? prunedWorldRegistries() : RegistryDataLoader.WORLD_REGISTRIES;
			RegistryAccess.Frozen worldgen = RegistryDataLoader.load(resources, lookups, registries, Util.backgroundExecutor()).join();
			staticTags.forEach(Registry.PendingTags::apply);
			return initial.replaceFrom(RegistryLayer.WORLD, worldgen).compositeAccess();
		}
	}

	private static void job(final FriendlyByteBuf buf) {
		int id = buf.readInt();
		String dimension = buf.readUtf();
		int x = buf.readInt();
		int z = buf.readInt();
		byte kind = buf.readByte();
		Dimension d = dimensions.get(dimension);
		FriendlyByteBuf out = WebGenCodec.buf(kind == WebGenCodec.KIND_BIOMES ? 2048 : 32768);
		out.writeByte(WebGenCodec.RESULT);
		out.writeInt(id);
		if (d == null || d.declined != null) {
			out.writeBoolean(false);
			out.writeUtf(d == null ? "no INIT for " + dimension : d.declined);
			post(WebGenCodec.toInt8AndRelease(out));
			return;
		}
		try {
			ChunkPos pos = new ChunkPos(x, z);
			if (kind == WebGenCodec.KIND_BIOMES) {
				ScratchProtoChunk chunk = d.acquireScratch(pos, false);
				d.generator.createBiomes(d.randomState, Blender.empty(), null, chunk).join();
				d.putChunkBiomes(ChunkPos.pack(x, z), chunk);
				out.writeBoolean(true);
				WebGenCodec.writeBiomes(out, chunk);
			} else {
				Beardifier beardifier = WebGenCodec.readBeardifier(buf);
				int presentMask = kind == WebGenLane.KIND_TERRAIN_CACHED ? (buf.readShort() & 0x1FF) : 0x1FF;
				int sectionCount = d.sectionCount;
				PalettedContainer<Holder<Biome>>[][] activeSlots = d.activeSlots;
				boolean cacheMiss = false;
				int slot = 0;
				for (int dz = -1; dz <= 1; dz++) {
					for (int dx = -1; dx <= 1; dx++, slot++) {
						long key = ChunkPos.pack(x + dx, z + dz);
						PalettedContainer<Holder<Biome>>[] entry;
						if ((presentMask & (1 << slot)) != 0) {
							entry = d.readAndPutBiomes(buf, key);
						} else {
							entry = d.biomeCache.get(key);
							if (entry == null) {
								cacheMiss = true;
							}
						}
						activeSlots[slot] = entry;
					}
				}
				if (cacheMiss) {
					Arrays.fill(activeSlots, null);
					out.writeBoolean(false);
					out.writeUtf("biome cache miss");
					post(WebGenCodec.toInt8AndRelease(out));
					return;
				}
				ScratchProtoChunk chunk = d.acquireScratch(pos, true);
				chunk.terrainDirty = true;
				chunk.centerBiomes = activeSlots[4];
				chunk.setPersistedStatus(ChunkStatus.BIOMES);
				d.currentX = x;
				d.currentZ = z;
				d.biomes.clearPositionCache();
				Set<Holder<Biome>> possible = d.possibleBiomes;
				possible.clear();
				try {
					for (int sSlot = 0; sSlot < 9; sSlot++) {
						PalettedContainer<Holder<Biome>>[] slotBiomes = activeSlots[sSlot];
						for (int s = 0; s < sectionCount; s++) {
							slotBiomes[s].forEachInPalette(possible::add);
						}
					}
					d.generator.web263BuildTerrain(chunk, beardifier, d.randomState, d.biomes, possible, d.carverBiomeCache);
				} finally {
					chunk.centerBiomes = null;
					Arrays.fill(activeSlots, null);
					possible.clear();
				}
				Heightmap.primeHeightmaps(chunk, terrainHeightmaps());
				out.writeBoolean(true);
				WebGenCodec.writeTerrain(out, chunk);
			}
			if (++d.jobsSinceGc >= 16) {
				d.jobsSinceGc = 0;
				d.randomState.garbageCollect();
			}
		} catch (Throwable e) {
			// Discard scratch chunk on failure so no partially-locked section or corrupted state can persist.
			d.scratchChunk = null;
			Arrays.fill(d.activeSlots, null);
			out.release();
			out = WebGenCodec.buf(128);
			out.writeByte(WebGenCodec.RESULT);
			out.writeInt(id);
			out.writeBoolean(false);
			out.writeUtf(String.valueOf(e));
			log("gen worker " + workerIndex + ": job " + id + " failed: " + e);
		}
		post(WebGenCodec.toInt8AndRelease(out));
	}

	// Reusable per-Dimension ProtoChunk eliminating 24+ LevelChunkSection & 6 Heightmap allocations per chunk job.
	// Overrides getPos(), getOrCreateHeightmapUnprimed(), carverBiome(), and biome lookups for 100% deterministic parity.
	private static final class ScratchProtoChunk extends ProtoChunk {
		private final Heightmap[] heightmapPool = new Heightmap[Heightmap.Types.values().length];
		private final int minSectionY;
		private final int quartMinY;
		private final int quartMaxY;
		ChunkPos activePos;
		boolean terrainDirty;
		PalettedContainer<Holder<Biome>>[] centerBiomes;

		ScratchProtoChunk(
			final LevelHeightAccessor heights,
			final PalettedContainerFactory containers,
			final int minSectionY,
			final int quartMinY,
			final int quartMaxY
		) {
			super(ChunkPos.ZERO, UpgradeData.EMPTY, heights, containers, null);
			this.activePos = ChunkPos.ZERO;
			this.minSectionY = minSectionY;
			this.quartMinY = quartMinY;
			this.quartMaxY = quartMaxY;
		}

		@Override
		public ChunkPos getPos() {
			return this.activePos;
		}

		@Override
		public Heightmap getOrCreateHeightmapUnprimed(final Heightmap.Types type) {
			Heightmap existing = this.heightmaps.get(type);
			if (existing != null) {
				return existing;
			}
			int ord = type.ordinal();
			Heightmap cached = this.heightmapPool[ord];
			if (cached == null) {
				cached = new Heightmap(this, type);
				this.heightmapPool[ord] = cached;
			}
			this.heightmaps.put(type, cached);
			return cached;
		}

		@Override
		@Deprecated
		public BiomeGenerationSettings carverBiome(final Supplier<BiomeGenerationSettings> source) {
			return source.get();
		}

		@Override
		public Holder<Biome> getNoiseBiome(final int quartX, final int quartY, final int quartZ) {
			PalettedContainer<Holder<Biome>>[] center = this.centerBiomes;
			if (center != null) {
				int clampedQuartY = Mth.clamp(quartY, this.quartMinY, this.quartMaxY);
				int secIdx = (clampedQuartY >> 2) - this.minSectionY;
				return center[secIdx].get(quartX & 3, clampedQuartY & 3, quartZ & 3);
			}
			return super.getNoiseBiome(quartX, quartY, quartZ);
		}

		@Override
		public Holder<Biome> web263SingleSectionBiome(final int quartY) {
			PalettedContainer<Holder<Biome>>[] center = this.centerBiomes;
			if (center != null) {
				int clampedQuartY = Mth.clamp(quartY, this.quartMinY, this.quartMaxY);
				int secIdx = (clampedQuartY >> 2) - this.minSectionY;
				PalettedContainer<Holder<Biome>> c = center[secIdx];
				return c.bitsPerEntry() == 0 ? c.get(0, 0, 0) : null;
			}
			return super.web263SingleSectionBiome(quartY);
		}

		void reset(final ChunkPos pos, final boolean resetTerrain, final FriendlyByteBuf emptySectionBuf) {
			this.activePos = pos;
			this.centerBiomes = null;
			this.setPersistedStatus(ChunkStatus.EMPTY);
			if (resetTerrain && this.terrainDirty) {
				BlockState air = Blocks.AIR.defaultBlockState();
				for (int i = 0; i < this.sections.length; i++) {
					LevelChunkSection s = this.sections[i];
					if (!s.hasOnlyAir() || s.getStates().bitsPerEntry() != 0 || s.getStates().web263SingleValue() != air) {
						emptySectionBuf.readerIndex(0);
						s.web263ReadTerrain(emptySectionBuf);
					}
				}
				for (Heightmap hm : this.heightmaps.values()) {
					Arrays.fill(hm.getRawData(), 0L);
				}
				this.heightmaps.clear();
				for (int i = 0; i < this.postProcessing.length; i++) {
					ShortList list = this.postProcessing[i];
					if (list != null) {
						list.clear();
					}
				}
				if (!this.getEntities().isEmpty()) {
					this.getEntities().clear();
				}
				if (!this.blockEntities.isEmpty()) {
					this.blockEntities.clear();
				}
				if (!this.pendingBlockEntities.isEmpty()) {
					this.pendingBlockEntities.clear();
				}
				if (!this.getAllStarts().isEmpty()) {
					this.setAllStarts(Collections.emptyMap());
				}
				if (!this.getAllReferences().isEmpty()) {
					this.setAllReferences(Collections.emptyMap());
				}
				this.tryMarkSaved();
				this.terrainDirty = false;
			}
		}
	}

	private static final class Dimension {
		String name;
		String declined;
		NoiseBasedChunkGenerator generator;
		RandomState randomState;
		LevelHeightAccessor heights;
		PalettedContainerFactory containers;
		long biomeSeed;
		int sectionCount;
		int minSectionY;
		int quartMinY;
		int quartMaxY;
		FriendlyByteBuf emptySectionBuf;
		ScratchProtoChunk scratchChunk;
		LinkedHashMap<Long, PalettedContainer<Holder<Biome>>[]> biomeCache;
		PalettedContainer<Holder<Biome>>[][] activeSlots;
		Long2ObjectOpenHashMap<BiomeGenerationSettings> carverBiomeCache;
		BiomeManager biomes;
		ReferenceOpenHashSet<Holder<Biome>> possibleBiomes;
		int currentX;
		int currentZ;
		int jobsSinceGc;

		ScratchProtoChunk acquireScratch(final ChunkPos pos, final boolean resetTerrain) {
			ScratchProtoChunk sc = this.scratchChunk;
			if (sc == null) {
				sc = new ScratchProtoChunk(this.heights, this.containers, this.minSectionY, this.quartMinY, this.quartMaxY);
				this.scratchChunk = sc;
			}
			sc.reset(pos, resetTerrain, this.emptySectionBuf);
			return sc;
		}

		@SuppressWarnings("unchecked")
		PalettedContainer<Holder<Biome>>[] readAndPutBiomes(final FriendlyByteBuf buf, final long key) {
			int n = buf.readVarInt();
			if (n != this.sectionCount) {
				throw new IllegalStateException("section count " + n + " != " + this.sectionCount);
			}
			PalettedContainer<Holder<Biome>>[] entry = this.biomeCache.get(key);
			if (entry == null) {
				if (this.biomeCache.size() >= WebGenLane.BIOME_CACHE_CAP) {
					Iterator<Map.Entry<Long, PalettedContainer<Holder<Biome>>[]>> it = this.biomeCache.entrySet().iterator();
					Map.Entry<Long, PalettedContainer<Holder<Biome>>[]> eldest = it.next();
					entry = eldest.getValue();
					it.remove();
				} else {
					entry = (PalettedContainer<Holder<Biome>>[]) new PalettedContainer<?>[n];
					for (int i = 0; i < n; i++) {
						entry[i] = this.containers.createForBiomes();
					}
				}
				this.biomeCache.put(key, entry);
			}
			for (int i = 0; i < n; i++) {
				entry[i].read(buf);
			}
			return entry;
		}

		@SuppressWarnings("unchecked")
		void putChunkBiomes(final long key, final ProtoChunk chunk) {
			LevelChunkSection[] sections = chunk.getSections();
			int n = sections.length;
			PalettedContainer<Holder<Biome>>[] entry = this.biomeCache.get(key);
			if (entry == null) {
				if (this.biomeCache.size() >= WebGenLane.BIOME_CACHE_CAP) {
					Iterator<Map.Entry<Long, PalettedContainer<Holder<Biome>>[]>> it = this.biomeCache.entrySet().iterator();
					Map.Entry<Long, PalettedContainer<Holder<Biome>>[]> eldest = it.next();
					entry = eldest.getValue();
					it.remove();
				} else {
					entry = (PalettedContainer<Holder<Biome>>[]) new PalettedContainer<?>[n];
				}
				this.biomeCache.put(key, entry);
			}
			for (int i = 0; i < n; i++) {
				entry[i] = WebGenCodec.mutableBiomes(sections[i]);
			}
		}
	}

	@JSFunctor
	private interface DataHandler extends JSObject {
		void data(Int8Array data);
	}

	@JSBody(params = {"onData"}, script = "self.onmessage = function(e) { onData(new Int8Array(e.data)); };")
	private static native void listen(DataHandler onData);

	@JSBody(params = {"dat"}, script = "self.postMessage(dat.buffer, [dat.buffer]);")
	private static native void post(Int8Array dat);

	private static void log(final String line) {
		System.out.println("[26.3-gen] " + line);
		postLog("[26.3-gen] " + line);
	}

	@JSBody(params = {"line"}, script = "self.postMessage({__minecraftGenLog: line});")
	private static native void postLog(String line);
}
