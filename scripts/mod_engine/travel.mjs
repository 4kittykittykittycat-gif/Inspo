// Block -1 spans [-1, 0), so its center is -0.5.
export function travelTarget(x, y, z) {
    if (![x,y,z].every(Number.isSafeInteger)) throw Error("Invalid block position");
    const center = [x + 0.5, y, z + 0.5];
    const position = center.join(" ");
    return {
        teleport: pitch => `/tp @s ${position} 0 ${pitch}`,
        // Pass numbers as arguments instead of splicing signed literals into subtraction.
        arrived: `((p,x,z) => !!p && Math.abs(p.x-x)<2 && Math.abs(p.z-z)<2)(EaglerMods.getState().player,${center[0]},${center[2]})`,
        atBlock: `entity @s[x=${center[0]},y=${y},z=${center[2]},distance=..0.25]`
    };
}

// This function also runs inside Chromium. ClientLevel.hasChunk always returns true in
// 26.3. Query the actual cache without requesting an empty chunk. Biome interpolation
// can cross a chunk boundary, so check the two quart positions on each axis.
export function sampleTerrain(x, z, radius = 32, r = globalThis.__minecraftEngineSite.engine.runtime) {
    const mc = "net/minecraft/client/Minecraft";
    const client = r.invokeStatic(mc, "getInstance", "()L" + mc + ";", []);
    const level = r.getField(client, mc, "level", "Lnet/minecraft/client/multiplayer/ClientLevel;");
    const cache = r.invokeVirtual(level, "getChunkSource", "()Lnet/minecraft/client/multiplayer/ClientChunkCache;", []);
    const loaded = new Map();
    const found = new Map();
    let samples = 0, pending = 0;
    function ready(cx, cz) {
        const key = cx + "," + cz;
        if (!loaded.has(key)) loaded.set(key, !!r.invokeVirtual(cache, "hasChunk", "(II)Z", [cx,cz]));
        return loaded.get(key);
    }
    for (let dx = -radius; dx <= radius; dx += 8) for (let dz = -radius; dz <= radius; dz += 8) {
        const at = [x + dx, 80, z + dz];
        const xs = [(at[0]-2)>>4, (at[0]+2)>>4];
        const zs = [(at[2]-2)>>4, (at[2]+2)>>4];
        if (!xs.every(cx => zs.every(cz => ready(cx, cz)))) {
            pending++;
            continue;
        }
        const pos = r.invokeStatic("net/minecraft/core/BlockPos","containing","(DDD)Lnet/minecraft/core/BlockPos;",at);
        const holder = r.invokeVirtual(level,"getBiome","(Lnet/minecraft/core/BlockPos;)Lnet/minecraft/core/Holder;",[pos]);
        const opt = r.invokeInterface(holder,"net/minecraft/core/Holder","unwrapKey","()Ljava/util/Optional;",[]);
        const key = r.invokeVirtual(opt,"get","()Ljava/lang/Object;",[]);
        const id = r.invokeVirtual(key,"identifier","()Lnet/minecraft/resources/Identifier;",[]);
        const name = String(r.invokeVirtual(id,"toString","()Ljava/lang/String;",[]));
        if (!found.has(name)) found.set(name, at);
        samples++;
    }
    return {samples, pending, observed:[...found]};
}
