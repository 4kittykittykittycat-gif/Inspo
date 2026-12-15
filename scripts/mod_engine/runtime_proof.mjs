// Count the samples in each subtree once. When a method calls itself
// recursively, only its outermost occurrence owns the sample. A profile
// can contain tens of thousands of samples from a single deep stack.
export function sampledMethods(profile,names) {
    // Proof always uses raw, unweighted samples from translated frames.
    return aggregateProfile(profile,frame=>/^jvm__\d+$/.test(frame.functionName) && names[frame.functionName]);
}

export function aggregateProfile(profile,key,weights,self) {
    const nodes = new Map(), parents = new Set(), counts = new Map();
    for (const node of profile.nodes) {
        if (nodes.has(node.id)) throw Error("Duplicate profile node");
        nodes.set(node.id,{node,hits:0});
        for (const child of node.children || []) {
            if (parents.has(child)) throw Error("Ambiguous profile parent");
            parents.add(child);
        }
    }
    for (let i = 0; i < profile.samples.length; i++) {
        const entry = nodes.get(profile.samples[i]);
        if (!entry) throw Error("Broken sample stack");
        entry.hits += weights ? weights[i] : 1;
    }
    const stack = [], active = new Set();
    for (const [id,entry] of nodes) if (!parents.has(id)) stack.push(entry);
    let visited = 0;
    while (stack.length) {
        const entry = stack.pop();
        if (entry.end) {
            if (entry.parent) entry.parent.hits += entry.hits;
            if (entry.owner) {
                active.delete(entry.owner);
                if (entry.hits) counts.set(entry.owner,(counts.get(entry.owner)||0)+entry.hits);
            }
            continue;
        }
        visited++;
        const {callFrame,children} = entry.node;
        const name = key(callFrame);
        if (self && name && entry.hits) self.set(name,(self.get(name)||0)+entry.hits);
        if (name && !active.has(name)) {
            entry.owner = name;
            active.add(name);
        }
        entry.end = true;
        stack.push(entry);
        for (const id of children || []) {
            const child = nodes.get(id);
            if (!child) throw Error("Broken sample stack");
            child.parent = entry;
            stack.push(child);
        }
    }
    if (visited!==nodes.size) throw Error("Broken sample stack");
    return counts;
}

// A merged handler proves loading, not invocation. Even a pure Mixin
// needs separate functional evidence before its gameplay can pass.
export function checkMerged(run,file,requested) {
    if (!run.archives || !file || !Array.isArray(requested) || !requested.length)
        throw Error("Require locked archives and a merged method list");
    const seen = new Set();
    for (const item of requested) {
        const {side,mixin,target,method} = item || {};
        const key = JSON.stringify([side,mixin,target,method]);
        if (!["client","server"].includes(side) || seen.has(key) ||
                [mixin,target,method].some(s=>typeof s!=="string" || !s.trim()))
            throw Error("Invalid merged method claim");
        seen.add(key);
        const matches = run[side+"Loader"]?.filter(m=>!m.parent && m.file===file);
        const mod = matches?.[0];
        if (matches?.length!==1 || !mod.archiveChecked || !(mod.registered>0) || mod.errors.length ||
                mod.missing.length || mod.gaps || !mod.merged?.some(row =>
                    row.mixin===mixin && row.target===target && row.method===method))
            throw Error("Unconfirmed merged method " + target + "." + method);
    }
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
