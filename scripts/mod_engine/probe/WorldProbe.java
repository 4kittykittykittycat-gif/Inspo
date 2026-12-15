package webcraft.test;

import java.util.LinkedHashMap;
import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.entity.event.v1.ServerLivingEntityEvents;
import net.fabricmc.fabric.api.event.Event;
import net.fabricmc.fabric.api.event.lifecycle.v1.CommonLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerChunkEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerLifecycleEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.fabricmc.fabric.api.event.player.AttackBlockCallback;
import net.fabricmc.fabric.api.event.player.PlayerBlockBreakEvents;
import net.fabricmc.fabric.api.event.player.UseBlockCallback;
import net.fabricmc.fabric.api.event.player.UseEntityCallback;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.resources.Identifier;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.util.RandomSource;
import net.minecraft.world.InteractionResult;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.block.LeavesBlock;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.Heightmap;
import net.minecraft.world.level.levelgen.NoiseBasedChunkGenerator;
import net.minecraft.world.level.levelgen.structure.PoolElementStructurePiece;
import net.minecraft.world.level.levelgen.structure.TemplateStructurePiece;
import net.minecraft.world.level.levelgen.structure.pieces.StructurePieceSerializationContext;
import net.minecraft.world.level.levelgen.structure.placement.RandomSpreadStructurePlacement;
import net.minecraft.world.level.levelgen.structure.pools.SinglePoolElement;

/** Optional test mod. Observe completed chunks without loading neighbors or changing the world. */
public final class WorldProbe implements ModInitializer {
    @Override
    public void onInitialize() {
        CommonLifecycleEvents.TAGS_LOADED.register((registries, client) ->
            System.out.println("WEBCRAFT_TAGS " + (client ? "client" : "server") + " " + (registries != null)));
        ServerLifecycleEvents.SERVER_STARTING.register(server -> System.out.println("WEBCRAFT_SERVER starting"));
        ServerLifecycleEvents.SERVER_STARTED.register(server -> {
            System.out.println("WEBCRAFT_SERVER started");
            terrain(server.overworld());
            var sets = server.registryAccess().lookupOrThrow(Registries.STRUCTURE_SET);
            for (var set : sets) {
                if (set.placement() instanceof RandomSpreadStructurePlacement spread) {
                    System.out.println("WEBCRAFT_SPREAD " + sets.getKey(set) + " "
                        + spread.spacing() + " " + spread.separation());
                }
            }
        });
        ServerChunkEvents.CHUNK_GENERATE.register(WorldProbe::generated);
        ServerTickEvents.END_LEVEL_TICK.register(WorldProbe::time);
        // AFTER_DAMAGE does not include fatal hits. Observe the incoming
        // amount before vanilla applies it, without vetoing any damage.
        ServerLivingEntityEvents.ALLOW_DAMAGE.register((entity, source, amount) -> {
            if (entity instanceof ServerPlayer player && Level.OVERWORLD.equals(player.level().dimension())) {
                System.out.println("WEBCRAFT_INCOMING " + player.level().getGameTime() + " "
                        + player.getY() + " " + player.getHealth() + " " + source.getMsgId() + " "
                        + amount + " " + player.fallDistance + " " + player.onGround() + " "
                        + player.isChangingDimension() + " " + player.getInvulnerableTime());
            }
            return true;
        });
        // Read the post-hit value before the next regeneration tick.
        // This listener never alters a hit or the player's effects.
        ServerLivingEntityEvents.AFTER_DAMAGE.register((entity, source, base, taken, blocked) -> {
            if (entity instanceof ServerPlayer player && Level.OVERWORLD.equals(player.level().dimension())) {
                var pos = player.blockPosition();
                System.out.println("WEBCRAFT_PLAYER_DAMAGE " + player.level().getGameTime() + " "
                        + pos.getX() + " " + pos.getY() + " " + pos.getZ() + " "
                        + player.getHealth() + " " + player.onGround() + " " + base + " " + taken + " " + blocked);
            }
        });
        // An attack can precede the server's break decision by many ticks.
        // Observe before any default listener can cancel it or change the tool.
        var phase = Identifier.parse("webcraft_world_probe:observe");
        PlayerBlockBreakEvents.BEFORE.addPhaseOrdering(phase, Event.DEFAULT_PHASE);
        PlayerBlockBreakEvents.BEFORE.register(phase, (level, player, pos, state, entity) -> {
            if (level instanceof ServerLevel server && Level.OVERWORLD.equals(level.dimension())) {
                var above = pos.above();
                var chunk = server.getChunkSource().getChunkNow(above.getX() >> 4, above.getZ() >> 4);
                if (chunk != null && chunk.getBlockState(above).getBlock() instanceof LeavesBlock) {
                    watchedLeaf = above.immutable();
                    breakTick = level.getGameTime();
                }
            }
            System.out.println("WEBCRAFT_BREAK " + level.dimension().identifier() + " " + level.getGameTime() + " "
                    + BuiltInRegistries.ITEM.getKey(player.getMainHandItem().getItem()) + " "
                    + pos.getX() + " " + pos.getY() + " " + pos.getZ() + " "
                    + player.isShiftKeyDown() + " " + player.isCrouching());
            return true;
        });
        AttackBlockCallback.EVENT.register((player, level, hand, pos, face) -> {
            System.out.println("WEBCRAFT_HIT " + (level.isClientSide() ? "client" : "server") + " "
                    + level.dimension().identifier() + " " + level.getGameTime() + " " + hand.name() + " "
                    + BuiltInRegistries.ITEM.getKey(player.getItemInHand(hand).getItem()) + " "
                    + pos.getX() + " " + pos.getY() + " " + pos.getZ() + " "
                    + player.isShiftKeyDown() + " " + player.isCrouching());
            return InteractionResult.PASS;
        });
        UseEntityCallback.EVENT.register((player, level, hand, entity, hit) -> {
            System.out.println("WEBCRAFT_INTERACT " + (level.isClientSide() ? "client" : "server") + " "
                + level.dimension().identifier() + " " + level.getGameTime() + " " + hand.name() + " "
                + BuiltInRegistries.ENTITY_TYPE.getKey(entity.getType()) + " " + entity.getStringUUID());
            return InteractionResult.PASS;
        });
        UseBlockCallback.EVENT.register((player, level, hand, hit) -> {
            var pos = hit.getBlockPos();
            var item = BuiltInRegistries.ITEM.getKey(player.getItemInHand(hand).getItem());
            System.out.println("WEBCRAFT_USE " + (level.isClientSide() ? "client" : "server") + " "
                + level.dimension().identifier() + " " + level.getGameTime() + " " + hand.name() + " " + item
                + " " + pos.getX() + " " + pos.getY() + " " + pos.getZ() + " " + hit.getDirection().name());
            return InteractionResult.PASS;
        });
    }

    // Read the generator selected for this level, not merely a registered
    // preset. Sampling the density functions does not request any chunks.
    private static void terrain(ServerLevel level) {
        var source = level.getChunkSource();
        if (!(source.getGenerator() instanceof NoiseBasedChunkGenerator generator)) return;
        var holder = generator.generatorSettings();
        var settings = holder.value();
        var noise = settings.noiseSettings();
        var router = settings.noiseRouter();
        var state = source.randomState();
        System.out.println("WEBCRAFT_NOISE " + level.dimension().identifier() + " "
                + holder.getRegisteredName() + " " + noise.minY() + " " + noise.height() + " " + settings.seaLevel()
                + " " + level.getSeed());
        for (int i = -1; i <= 1; i++) {
            int x = 512 * i + 8, y = settings.seaLevel(), z = 256 * i + 8;
            System.out.println("WEBCRAFT_DENSITY " + level.dimension().identifier() + " " + x + " " + y + " " + z
                    + " " + state.sampleBlockValueUncached(router.continents(), x, y, z)
                    + " " + state.sampleBlockValueUncached(router.erosion(), x, y, z)
                    + " " + state.sampleBlockValueUncached(router.ridges(), x, y, z)
                    + " " + state.sampleBlockValueUncached(router.depth(), x, y, z));
        }
        var resources = level.getServer().getResourceManager();
        for (String file : new String[]{"noise_settings/overworld", "density_function/overworld/continents",
                "density_function/overworld/erosion", "density_function/overworld/final_density"}) {
            var id = Identifier.parse("minecraft:worldgen/" + file + ".json");
            var resource = resources.getResource(id);
            System.out.println("WEBCRAFT_SOURCE " + id + " "
                    + (resource.isPresent() ? resource.get().sourcePackId() : "<missing>"));
        }
    }

    private static BlockPos watchedLeaf;
    private static long breakTick;

    // Record every tick until the first air block, without loading a chunk
    // or consuming game randomness. The caller checks for missed ticks.
    private static void watchLeaf(ServerLevel level, long tick) {
        if (watchedLeaf == null || !Level.OVERWORLD.equals(level.dimension())) return;
        var pos = watchedLeaf;
        var chunk = level.getChunkSource().getChunkNow(pos.getX() >> 4, pos.getZ() >> 4);
        if (tick < breakTick || tick - breakTick > 40 || chunk == null) {
            watchedLeaf = null;
            return;
        }
        var state = chunk.getBlockState(pos);
        boolean leaf = state.getBlock() instanceof LeavesBlock;
        System.out.println("WEBCRAFT_LEAF " + breakTick + " " + tick + " " + pos.getX() + " "
                + pos.getY() + " " + pos.getZ() + " " + BuiltInRegistries.BLOCK.getKey(state.getBlock()) + " "
                + (leaf ? state.getValue(LeavesBlock.DISTANCE) : 0) + " "
                + (leaf && state.getValue(LeavesBlock.PERSISTENT)));
        if (!leaf) watchedLeaf = null;
    }

    private static long traceUntil = -1;

    // Bounded trace of the return from outside world height. This includes
    // the descent between the high samples and the damage callback.
    private static void descent(ServerPlayer player, long tick) {
        var level = player.level();
        if (player.getY() < level.getMinY() || player.getY() > level.getMaxY() + 1) {
            traceUntil = tick + 400;
        }
        if (tick > traceUntil || tick < traceUntil - 400) return;
        System.out.println("WEBCRAFT_DESCENT " + tick + " " + player.getY() + " "
                + player.getHealth() + " " + player.fallDistance + " " + player.onGround() + " "
                + player.isChangingDimension() + " " + player.isInWater() + " " + player.isInLava()
                + " " + player.getAbilities().mayfly + " " + player.getAbilities().flying);
        if (player.onGround() || player.getHealth() <= 0) traceUntil = -1;
    }

    private static void time(ServerLevel level) {
        long tick = level.getGameTime();
        watchLeaf(level, tick);
        if (Level.OVERWORLD.equals(level.dimension()) && !level.players().isEmpty()) {
            descent(level.players().getFirst(), tick);
        }
        // A fall can cross the entire gap below bedrock between two
        // one-second pose samples. Keep fast sampling local to extreme states.
        if ((tick & 1) == 0 && Level.OVERWORLD.equals(level.dimension()) && !level.players().isEmpty()) {
            var player = level.players().getFirst();
            var pos = player.blockPosition();
            if (pos.getY() < level.getMinY() || pos.getY() > level.getMaxY() || player.getHealth() <= 2.0f) {
                System.out.println("WEBCRAFT_EXTREME " + tick + " " + pos.getX() + " " + pos.getY()
                        + " " + pos.getZ() + " " + player.getHealth() + " " + player.onGround());
            }
        }
        if (tick % 20 == 0 && !level.players().isEmpty()) {
            var local = level.players().getFirst();
            var feet = local.blockPosition();
            System.out.println("WEBCRAFT_POSE " + level.dimension().identifier() + " " + tick + " "
                    + BuiltInRegistries.ITEM.getKey(local.getMainHandItem().getItem()) + " "
                    + feet.getX() + " " + feet.getY() + " " + feet.getZ() + " "
                    + local.isShiftKeyDown() + " " + local.isCrouching());
        }
        if (tick % 40 == 0 && Level.OVERWORLD.equals(level.dimension())) {
            System.out.println("WEBCRAFT_TIME " + tick + " " + level.getDefaultClockTime());
        }
        // getChunkNow only checks the current server cache. A completed
        // generator event can precede entity ticking by hundreds of ticks.
        if (tick % 80 != 0 || level.players().isEmpty()) return;
        var player = level.players().getFirst();
        var pos = player.chunkPosition();
        var chunk = level.getChunkSource().getChunkNow(pos.x(), pos.z());
        System.out.println("WEBCRAFT_TICKING " + level.dimension().identifier() + " " + pos.x() + " " + pos.z()
            + " " + tick + " " + (chunk == null ? "MISSING" : chunk.getFullStatus().name())
            + " " + level.areEntitiesLoaded(pos.pack()) + " " + player.isSpectator()
            + " " + player.connection.hasClientLoaded());
    }

    private static void generated(ServerLevel level, LevelChunk chunk) {
        var pos = chunk.getPos();
        int x = pos.getMinBlockX() + 8;
        int z = pos.getMinBlockZ() + 8;
        int surface = chunk.getHeight(Heightmap.Types.WORLD_SURFACE, x, z);
        var state = chunk.getBlockState(new BlockPos(x, surface, z));
        var biome = chunk.getNoiseBiome(x >> 2, 80 >> 2, z >> 2);
        String where = level.dimension().identifier() + " " + pos.x() + " " + pos.z();
        System.out.println("WEBCRAFT_CHUNK " + where + " " + biome.getRegisteredName()
            + " " + surface + " " + BuiltInRegistries.BLOCK.getKey(state.getBlock()));
        for (var start : chunk.getAllStarts().values()) {
            if (!start.isValid()) continue;
            var key = level.registryAccess().lookupOrThrow(Registries.STRUCTURE).getKey(start.getStructure());
            var box = start.getBoundingBox();
            System.out.println("WEBCRAFT_START " + where + " " + key + " " + start.getPieces().size()
                + " " + box.minX() + " " + box.minY() + " " + box.minZ()
                + " " + box.maxX() + " " + box.maxY() + " " + box.maxZ());
            // Keep the first pieces and each distinct template for comparison
            // with archive NBT. An injected piece may be late in a village.
            // Never place templates here. A list of pieces alone proves no blocks.
            int count = 0;
            var templates = new LinkedHashMap<String,Integer>();
            for (var piece : start.getPieces()) {
                if (piece instanceof PoolElementStructurePiece pool && pool.getElement() instanceof SinglePoolElement element) {
                    String location;
                    try {
                        location = element.getTemplateLocation().toString();
                    } catch (RuntimeException e) {
                        // Inline templates have no archive key. Either.orThrow
                        // rejects them. Keep evidence of the failed lookup.
                        System.out.println("WEBCRAFT_PIECE " + where + " " + key + " unavailable " + e);
                        continue;
                    }
                    templates.put(location, templates.getOrDefault(location, 0) + 1);
                    if (++count > 12 && templates.get(location) > 1) continue;
                    var origin = pool.getPosition();
                    System.out.println("WEBCRAFT_PIECE " + where + " " + key + " " + location
                        + " " + pool.getRotation().name() + " " + origin.getX() + " " + origin.getY() + " " + origin.getZ());
                    if (count == 1) {
                        // Use an independent RNG. Consuming the world's random
                        // stream here would change the generation being tested.
                        var links = element.getShuffledJigsawBlocks(level.getStructureTemplateManager(),
                            origin, pool.getRotation(), RandomSource.create(1L));
                        var registry = level.registryAccess().lookupOrThrow(Registries.TEMPLATE_POOL);
                        int resolved = 0;
                        int populated = 0;
                        for (var link : links) {
                            var target = registry.getValue(link.pool());
                            if (target != null) {
                                ++resolved;
                                if (target.size() > 0) ++populated;
                            }
                        }
                        System.out.println("WEBCRAFT_LINKS " + where + " " + key + " " + location + " "
                            + links.size() + " " + resolved + " " + populated);
                    }
                } else if (piece instanceof TemplateStructurePiece direct) {
                    // Use the piece's own serialization and actual transform.
                    // Some vanilla pieces save a local alias. Do not infer an
                    // archive location for an unqualified or missing key.
                    var data = direct.createTag(StructurePieceSerializationContext.fromLevel(level));
                    String location = data.getString("Template").orElse("");
                    if (location.indexOf(':') < 1 || Identifier.tryParse(location) == null) {
                        System.out.println("WEBCRAFT_UNNAMED_TEMPLATE " + where + " " + key);
                        continue;
                    }
                    templates.put(location, templates.getOrDefault(location, 0) + 1);
                    if (++count > 12 && templates.get(location) > 1) continue;
                    var origin = direct.templatePosition();
                    var settings = direct.placeSettings();
                    var pivot = settings.getRotationPivot();
                    System.out.println("WEBCRAFT_PIECE " + where + " " + key + " " + location
                        + " " + settings.getRotation().name() + " " + origin.getX() + " " + origin.getY() + " " + origin.getZ()
                        + " " + settings.getMirror().name() + " " + pivot.getX() + " " + pivot.getY() + " " + pivot.getZ());
                }
            }
            // Include the tail of large villages for diagnostics without
            // resolving or placing any extra templates. Only the original
            // transform samples above can be used to verify actual blocks.
            if (count > 0) {
                var line = new StringBuilder("WEBCRAFT_LAYOUT ").append(where).append(' ')
                    .append(key).append(' ').append(count).append(' ').append(start.getPieces().size());
                for (var entry : templates.entrySet()) {
                    line.append(' ').append(entry.getKey()).append('=').append(entry.getValue());
                }
                System.out.println(line);
            }
        }
    }
}
