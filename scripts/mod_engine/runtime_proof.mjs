// Link each sampled V8 frame to its callers. Merely appearing in the
// method table, or in the list of profiler nodes, proves no invocation.
export function sampledMethods(profile,names) {
    const nodes = new Map(), parents = new Map(), counts = new Map();
    for (const node of profile.nodes) {
        if (nodes.has(node.id)) throw Error("Duplicate profile node");
        nodes.set(node.id,node);
        for (const child of node.children || []) {
            if (parents.has(child)) throw Error("Ambiguous profile parent");
            parents.set(child,node.id);
        }
    }
    const seen = new Set();
    for (let id of profile.samples) {
        seen.clear();
        while (id!=null) {
            if (seen.has(id) || !nodes.has(id)) throw Error("Broken sample stack");
            seen.add(id);
            const tag=nodes.get(id).callFrame.functionName;
            if (/^jvm__\d+$/.test(tag) && names[tag])
                counts.set(names[tag],(counts.get(names[tag])||0)+1);
            id=parents.get(id);
        }
    }
    return counts;
}

// Some primary archives contain their entire implementation in nested
// modules. Require explicit module names, ownership and actual entrypoint
// execution on each reviewed side. This only verifies the loader stages.
export function checkModules(root,loader,requested) {
    if (!root?.id || root.parent || !root.archiveChecked || root.registered!==0 || root.defined!==0 ||
            Object.keys(root.expected).length || root.ran.length || root.errors.length ||
            root.missing.length || root.gaps || root.custom?.length)
        throw Error("Expected a code-free aggregate archive");
    if (!Array.isArray(requested) || !requested.length || new Set(requested).size!==requested.length)
        throw Error("Expected distinct nested module names");
    const children=loader.filter(m=>m.parent===root.id);
    if (children.some(m=>!m.archiveChecked || m.missing.length || m.errors.length || m.gaps))
        throw Error("Unconfirmed nested module loading");
    for (const id of requested) {
        const modules=loader.filter(m=>m.id===id);
        const child=modules[0];
        if (typeof id!=="string" || !id || modules.length!==1 || child.parent!==root.id || !child.file ||
                !(child.defined>0 && child.registered>=child.defined) || !child.ran.length ||
                !Object.values(child.expected).some(n=>n>0) ||
                !Object.entries(child.expected).every(([phase,n])=>Number.isInteger(n) && n>=0 &&
                    child.ran.filter(name=>name.startsWith(phase+":")).length>=n))
            throw Error("Unconfirmed nested module " + id);
    }
}
