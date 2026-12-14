package webcraft.test;

import net.fabricmc.api.ModInitializer;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerChunkEvents;
import net.fabricmc.fabric.api.event.lifecycle.v1.ServerTickEvents;
import net.minecraft.core.BlockPos;
import net.minecraft.core.registries.BuiltInRegistries;
import net.minecraft.core.registries.Registries;
import net.minecraft.server.level.ServerLevel;
import net.minecraft.world.level.Level;
import net.minecraft.world.level.chunk.LevelChunk;
import net.minecraft.world.level.levelgen.Heightmap;

/** Optional test mod. Observe completed chunks without loading neighbors or changing the world. */
public final class WorldProbe implements ModInitializer {
    @Override
    public void onInitialize() {
        ServerChunkEvents.CHUNK_GENERATE.register(WorldProbe::generated);
        ServerTickEvents.END_LEVEL_TICK.register(WorldProbe::time);
    }

    private static void time(ServerLevel level) {
        long tick = level.getGameTime();
        if (tick % 40 == 0 && Level.OVERWORLD.equals(level.dimension())) {
            System.out.println("WEBCRAFT_TIME " + tick + " " + level.getDefaultClockTime());
        }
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
        }
    }
}
