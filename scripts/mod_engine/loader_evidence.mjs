// Serialized by the live harness into the client and integrated server contexts.
// Iterate the real Map entries. The runtime overrides .get() to load classes on demand.
export function loaderEvidence(runtime) {
    const loader = runtime?._modLoader;
    if (!loader) return null;
    const defined = new Map();
    // The caller can trigger a library class definition under its current mod ID.
    // Only count a class that came from that mod's archive.
    const archives = new Map(loader.mods.map(mod => [mod.id, mod.file]));
    for (const cls of runtime.definedClasses.values()) {
        if (!cls?._ownerModId || !cls.parsed) continue;
        const id = cls._ownerModId;
        if (!cls._sourceJar || archives.get(id) !== cls._sourceJar) continue;
        defined.set(id, (defined.get(id) || 0) + 1);
    }
    return loader.mods.map(mod => {
        const phases = ["preLaunch", "main", loader.side];
        const expected = {};
        for (const key of phases) {
            const entries = mod.json.entrypoints?.[key];
            if (entries) expected[key] = Array.isArray(entries) ? entries.length : 1;
        }
        const ran = mod.ran.slice();
        const missing = Object.keys(expected).filter(key =>
            ran.filter(name => name.startsWith(key + ":")).length < expected[key]);
        return {id:mod.id, file:mod.file, parent:mod.parent?.id || null,
            registered:mod.classes, defined:defined.get(mod.id) || 0, archiveChecked:true, expected, ran, missing,
            errors:mod.errors.map(String)};
    });
}

// A later successful world open can mask an earlier failure or a recovery that
// removed data. Keep the original messages even when the driver stops early.
export function logEvidence(lines) {
    const select = pattern => lines.filter(line => pattern.test(line));
    return {
        dropped:select(/mixins left out [1-9]|mixin .*left out:|no hook for |could not be applied/i),
        retries:select(/fit Mojang's bodies, not the port's/),
        workerCrashes:select(/\[gone\] (?:Inspector|Target)\.targetCrashed|WORKER DIED/),
        packFailures:select(/\[26\.3-server\] (?:isolating incompatible|skipping incompatible|partial mod data pack recovery failed|vanilla prewarm failed|pre-warmed stem reuse failed)/),
        missingResources:select(/\[WARN\].*(?:missing texture|missing model|unable to load model|missing sprite|missing sound|could not find resource)/i),
        shaderFailures:select(/(?:\[ERROR\]|\[error\]|\[uncaught\]).*(?:shader|pipeline|glsl|wgsl)/i),
        shaderWarmup:select(/Shader Loader eager:|Lazy shader warmup complete:/)
    };
}
