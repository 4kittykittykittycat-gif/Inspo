// Block -1 spans [-1, 0), so its center is -0.5.
export function travelTarget(x, y, z) {
    if (![x,y,z].every(Number.isSafeInteger)) throw Error("Invalid block position");
    const center = [x + 0.5, y, z + 0.5];
    const position = center.join(" ");
    return {
        teleport: (pitch,yaw=0) => `/tp @s ${position} ${yaw} ${pitch}`,
        // Pass numbers as arguments instead of splicing signed literals into subtraction.
        arrived: `((p,x,z) => !!p && Math.abs(p.x-x)<2 && Math.abs(p.z-z)<2)(EaglerMods.getState().player,${center[0]},${center[2]})`,
        atBlock: `entity @s[x=${center[0]},y=${y},z=${center[2]},distance=..0.25]`
    };
}

// This function also runs inside Chromium. ClientLevel.hasChunk always returns true in
// 26.3. Query the actual cache without requesting an empty chunk. Biome interpolation
// can cross a chunk boundary, so check the two quart positions on each axis.
export function sampleTerrain(x, z, radius = 32, r = globalThis.__minecraftEngineSite.engine.runtime, y = 80) {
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
        const at = [x + dx, y, z + dz];
        const xs = [(at[0]-2)>>4, (at[0]+2)>>4];
        const zs = [(at[2]-2)>>4, (at[2]+2)>>4];
        // Visit all interpolation neighbors even after a miss. The driver
        // records the full set of required chunks for slow-load diagnostics.
        let complete=true;
        for (const cx of xs) for (const cz of zs) if (!ready(cx,cz)) complete=false;
        if (!complete) {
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
    const chunks=[];
    for (const [key,present] of loaded) chunks.push({key,loaded:present});
    return {samples, pending, observed:[...found],chunks};
}

// The mod API may cache the last tick's camera angles. Inspect the actual hit
// result used for the next click and the containing render section separately.
export function placementProbe(x,y,z,r = globalThis.__minecraftEngineSite.engine.runtime,precise=false) {
    const mc = "net/minecraft/client/Minecraft";
    const blockPos = "Lnet/minecraft/core/BlockPos;";
    const client = r.invokeStatic(mc, "getInstance", "()L" + mc + ";", []);
    const hit = r.getField(client, mc, "hitResult", "Lnet/minecraft/world/phys/HitResult;");
    const call = (obj, method, desc, args = []) => r.invokeVirtual(obj,method,desc,args);
    let target = null,face = null;
    if (hit && r.isInstanceOf(hit,"net/minecraft/world/phys/BlockHitResult")) {
        // A miss also has a BlockHitResult and a position.
        const type = call(hit,"getType","()Lnet/minecraft/world/phys/HitResult$Type;");
        if (String(call(type,"name","()Ljava/lang/String;")) === "BLOCK") {
            const pos = call(hit,"getBlockPos","()" + blockPos);
            target = ["getX","getY","getZ"].map(method => call(pos,method,"()I"));
            const direction = call(hit,"getDirection","()Lnet/minecraft/core/Direction;");
            face = String(call(direction,"name","()Ljava/lang/String;"));
        }
    }
    const renderer = r.getField(client,mc,"levelRenderer","Lnet/minecraft/client/renderer/LevelRenderer;");
    const area = call(renderer,"viewArea","()Lnet/minecraft/client/renderer/ViewArea;");
    const point = r.invokeStatic("net/minecraft/core/BlockPos","containing","(DDD)" + blockPos,[x,y,z]);
    const section = area && call(area,"getRenderSectionAt","(" + blockPos + ")Lnet/minecraft/client/renderer/chunk/SectionRenderDispatcher$RenderSection;",[point]);
    const mesh = section && call(section,"getSectionMesh","()Lnet/minecraft/client/renderer/chunk/SectionMesh;");
    const layers = !!mesh && !!r.invokeInterface(mesh,"net/minecraft/client/renderer/chunk/SectionMesh","hasRenderableLayers","()Z",[]);
    const result={target,face,layers};
    if (precise && target) {
        const point=call(hit,"getLocation","()Lnet/minecraft/world/phys/Vec3;");
        result.location=["x","y","z"].map(k=>call(point,k,"()D"));
    }
    return result;
}
