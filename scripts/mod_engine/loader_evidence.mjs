// Serialized into the browser. Empty Fabric metadata sections are common in
// pack wrappers. Require a data file and independently check the archive.
export function isDataOnly(mod) {
    if (!mod?.json || mod.errors.length) return false;
    const {entrypoints, languageAdapters, mixins, jars, accessWidener, initializer, initializers} = mod.json;
    const emptyMap = x => x === undefined ||
        (x !== null && typeof x === "object" && !Array.isArray(x) && Object.keys(x).length === 0);
    const emptyList = x => x === undefined || (Array.isArray(x) && !x.length);
    if (!emptyMap(entrypoints) || !emptyMap(languageAdapters) || !emptyList(mixins) ||
        !emptyList(jars) || accessWidener !== undefined || initializer !== undefined || !emptyList(initializers))
        return false;
    let data = false;
    for (const name of mod.dir.entries.keys()) {
        if (/\.(?:class|jar)$/i.test(name)) return false;
        if (name.startsWith("data/") && !name.endsWith("/")) data = true;
    }
    return data;
}

// Passive snapshots. Do not resolve classes, call invokers or retain callbacks.
// In a stable event the public invoker delegates to an updatable target.
export function eventEvidence(runtime) {
    const result = {};
    const owner = listener => listener?.__lambdaSite?._lambdaMeta?.ownerName ?? listener?.__cls ?? null;
    for (const [name,cls] of runtime.definedClasses) {
        if (cls?.initState !== 2 || !name.startsWith("net/fabricmc/fabric/api/")) continue;
        for (const [field,event] of Object.entries(cls.staticFields)) {
            if (!Array.isArray(event?.handlers) ||
                !/^net\/fabricmc\/fabric\/impl\/base\/event\/(?:Stable)?ArrayBackedEvent$/.test(event.__cls)) continue;
            const {handlers} = event;
            const row = result[name+"."+field] = {registered:handlers.map(owner)};
            const target = event.invokerObject?.t ?? event.invoker;
            if (Array.isArray(target?.l) && target.__cls?.includes("/FabricEvent$Loop$")) {
                row.dispatch = target.l.map(owner);
                // Callbacks from one lambda site can have different captures.
                row.sameOrder = handlers.length === target.l.length && handlers.every((v,i)=>v===target.l[i]);
            } else if (handlers.length === 1 && target === handlers[0]) {
                row.dispatch = [owner(target)];
                row.sameOrder = true;
            }
        }
    }
    return result;
}

// Serialized by the live harness into the client and integrated server contexts.
// Iterate the real Map entries. The runtime overrides .get() to load classes on demand.
export function loaderEvidence(runtime) {
    const loader = runtime?._modLoader;
    if (!loader) return null;
    const defined = new Map();
    // The caller can trigger a library class definition under its current mod ID.
    // Only count a class that came from that mod's archive.
    const archives = new Map(loader.mods.map(mod => [mod.id, mod]));
    const merged = new Map();
    for (const [target,cls] of runtime.definedClasses) {
        if (!cls?.parsed) continue;
        // A Mixin may never be defined under its own name. Look for its
        // code in the transformed target. Check the retained class slice
        // against the exact entry in the owning archive without linking it.
        if (loader.mixins?.targets?.has(target)) {
            for (const [method,md] of Object.entries(cls.methodDefs || {})) {
                if (!md.code?.bytes?.length) continue;
                for (const a of md.annotations || []) {
                    if (a.type !== "Lorg/spongepowered/asm/mixin/transformer/meta/MixinMerged;" || !a.visible) continue;
                    const {sessionId,mixin:name} = a.values || {};
                    if (typeof sessionId !== "string" || !sessionId || typeof name !== "string" || !name) continue;
                    const mixin = name.replaceAll(".","/");
                    const source = runtime._classResourceSlices?.get(mixin);
                    const mod = archives.get(source?.modId);
                    if (!mod?.file || mod.file !== source.sourceJar || !mod.json.mixins?.length) continue;
                    const entry = mod.dir.entries.get(mixin+".class");
                    const bytes = source.comp;
                    if (!entry || !bytes?.byteLength || bytes.buffer !== mod.dir.bytes.buffer ||
                            bytes.byteOffset !== mod.dir.bytes.byteOffset + entry.dataStart ||
                            bytes.byteLength !== entry.dataEnd - entry.dataStart) continue;
                    if (!merged.has(mod.id)) merged.set(mod.id,[]);
                    merged.get(mod.id).push({mixin,target,method});
                }
            }
        }
        const id = cls._ownerModId;
        if (!id || !cls._sourceJar || archives.get(id)?.file !== cls._sourceJar) continue;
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
        // Providers may request custom keys through getEntrypoints() and
        // dispatch the callbacks themselves. Record resolution separately
        // from successfully invoked standard entrypoints.
        const custom = [];
        for (const key of Object.keys(mod.json.entrypoints || {})) {
            if (["preLaunch","main","client","server"].includes(key)) continue;
            for (const entry of runtime._modEntrypoints?.get(key) || []) {
                if (entry.modId === mod.id)
                    custom.push({key,spec:entry.spec,resolved:!!entry._made?.size});
            }
        }
        const telemetry = runtime._getModTelemetry?.(mod.id);
        const gaps = {};
        if (telemetry) {
            for (const key of ["hookSkips","stubMethodCalls","stubFieldReads","stubFieldWrites","stubStaticFields","nativeStubCalls"])
                if (telemetry[key]) gaps[key] = telemetry[key];
            for (const key of ["mcPackInitErrors","skippedJij","topMissing"])
                if (telemetry[key]?.length) gaps[key] = telemetry[key];
            if (telemetry.softStubs?.size) gaps.referencedStubs = [...telemetry.softStubs];
        }
        return {id:mod.id, file:mod.file, parent:mod.parent?.id || null,
            registered:mod.classes, defined:defined.get(mod.id) || 0, archiveChecked:true, expected, ran, missing,
            ...(merged.has(mod.id) ? {merged:merged.get(mod.id)} : {}),
            errors:mod.errors.map(String), ...(custom.length ? {custom} : {}), ...(Object.keys(gaps).length ? {gaps} : {})};
    });
}

// A timed-out method is capped for later invocations. Even a seemingly
// successful screen after that abort cannot establish clean gameplay.
const loopFailure = /\[EaglerJvmTranslator\] loop in .+ ran \d+ ms \(\d+ back-edges\); aborted|(?:Error|RuntimeException): JVM loop time budget exceeded in /;

// Match the page transport's positive announcement only. A worker can
// return READY and then fail while exposing that transport.
export const workerReady=/^\d+(?:\.\d+)? \[log\] (?:\[INFO\] minecraft - \[STDOUT\]: )?\[26\.3-web\] worker READY: server realm owns integrated-server worlds$/;
const workerBootFailure=/\[26\.3-web\] worker (?:READY activation failed:|could not start:|did not reach READY|unavailable; singleplayer remains worker-only)|\[26\.3-server\] worker boot failed:/;

// A known loss of persistence cannot support a save/reopen verdict. A
// retryable write error remains evidence, but lets the driver observe the
// subsequent flush. Player chat is not a storage diagnostic.
const storageLine=/^(?:\d+(?:\.\d+)? \[(?:log|error|info|warn|warning)\] (?:\{W\} )?)?(?:\[INFO\] minecraft - \[STDOUT\]: )?\[26\.3-web\] IndexedDB /;
const noPersistence=line=>storageLine.test(line) &&
    /(?:timed out after \d+ms(?: \(file:\/\/ origin\))?; continuing without persistence|unavailable; worlds will not survive a reload|write failed \(quota\?\); saves stay in RAM for this session)$/.test(line);

// A command acknowledgement can never arrive after a terminal disconnect.
// Check both server log waits and client state waits against the same events.
export function stoppedSession(line) {
    if (loopFailure.test(line) || workerBootFailure.test(line) || noPersistence(line)) return true;
    return /worker did not reach READY|the mods (?:failed to|could not) start|Minecraft construction failed|worker server failed|world open failed|Client disconnected with reason:|screen=DisconnectedScreen|\[error\].*net\.minecraft\.ReportedException: Registry Loading|\[gone\] (?:Inspector|Target)\.targetCrashed|WORKER DIED/i.test(line);
}

// A later successful world open can mask an earlier failure or a recovery that
// removed data. Keep the original messages even when the driver stops early.
export function logEvidence(lines) {
    const select = pattern => lines.filter(line => pattern.test(line));
    // A failed port-body match can be followed by a successful retry on the
    // original body. Require the same target and realm in that order. The
    // engine's dropped/left/unhooked reports still apply after a retry.
    const retries = new Set(), mixinFailures = [], unresolvedMixins = [];
    for (let i=lines.length-1; i>=0; i--) {
        const line = lines[i];
        const realm = line.includes("{W}") ? "worker " : "client ";
        const retry = line.match(/\[mods\] Mixins into (\S+) fit Mojang's bodies, not the port's/);
        if (retry) retries.add(realm + retry[1].replaceAll(".","/"));
        // The local-variable generator can print a verifier exception and
        // continue weaving. Zero dropped Mixins does not resolve that error.
        if (/\[JVM\]\s+(?:Caused by: )?org[./]objectweb[./]asm[./]tree[./]analysis[./]AnalyzerException\b/.test(line)) {
            mixinFailures.push(line);
            unresolvedMixins.push(line);
            continue;
        }
        if (!/\[mod-loader\] Mixin: Mixin apply for mod \S+ failed /.test(line)) continue;
        mixinFailures.push(line);
        const target = line.match(/ -> ([a-zA-Z0-9_.$/]+):/)?.[1];
        if (!target || !retries.has(realm + target.replaceAll(".","/"))) unresolvedMixins.push(line);
    }
    return {
        mixinFailures:mixinFailures.reverse(),unresolvedMixins:unresolvedMixins.reverse(),
        dropped:select(/mixins left out [1-9]|mixin .*left out:|no hook for |could not be applied/i),
        retries:select(/fit Mojang's bodies, not the port's/),
        entityFailures:select(/\[(?:WARN|ERROR)\] minecraft - (?:Failed to (?:create|load|add) (?:mob|entity)|Skipping entity)\b/i),
        // A registry or codec error can discard a field while the server keeps running.
        // Continuation lines sometimes appear without the initial warning in old samples.
        // PlayerDataStorage logs a warning and returns normally on a failed
        // write. The chunks can survive a reload without the player data.
        serializationFailures:select(/\[(?:WARN|ERROR)\] (?:minecraft|26\.3-server) - (?:\[minecraft\] )?(?:Serialization errors:|[Ff]ailed to (?:load|save) (?:player data|chunk|entity|world)\b)|Failed to decode value .* from field '/),
        hookFailures:select(/\[mods\] (?:A mod's hook into the start of the server did not run here|Hooks of mods into the start of the server are not in place|The start of the game's loops is not prepared for mods|Starting the mods failed)/),
        loopFailures:select(loopFailure),
        storageFailures:lines.filter(line=>noPersistence(line) ||
            (storageLine.test(line) && line.endsWith("write failed (quota/abort?); will retry on next flush"))),
        workerBootFailures:select(workerBootFailure),
        workerCrashes:select(/\[gone\] (?:Inspector|Target)\.targetCrashed|WORKER DIED/),
        meshFailures:select(/\[26\.3-web\] mesh worker disabled, snapshot failed:/),
        packFailures:select(/\[26\.3-server\] (?:isolating incompatible|skipping incompatible|partial mod data pack recovery failed|vanilla prewarm failed|pre-warmed stem reuse failed)/),
        missingResources:select(/\[WARN\].*(?:missing texture|missing model|unable to load model|missing sprite|missing sound|could not find resource)/i),
        shaderFailures:select(/(?:\[ERROR\]|\[error\]|\[uncaught\]).*(?:shader|pipeline|glsl|wgsl)/i),
        shaderWarmup:select(/Shader Loader eager:|Lazy shader warmup complete:/)
    };
}
