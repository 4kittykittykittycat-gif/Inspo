// Count each translated method once per recorded stack, even when a
// recursive call was sampled. Raw hits never depend on elapsed time.
function method(frame,names) {
    return /^jvm__\d+$/.test(frame.functionName) && names[frame.functionName];
}
export function sampledMethods(profile,names) {
    return aggregateProfile(profile,frame=>method(frame,names));
}

// The Chrome profiler normally numbers nodes 1..n in arbitrary order.
// Index those IDs directly. Sparse IDs use a map bounded by the number
// of records, never the largest ID encountered in an input file.
function indexOf(nodes) {
    const dense=nodes.every(({id})=>Number.isSafeInteger(id) && id>=0 && id<=nodes.length);
    const ids=dense ? new Uint32Array(nodes.length+1) : new Map();
    for (let i=0;i<nodes.length;i++) {
        const id=nodes[i].id;
        if (dense) {
            if (ids[id]) throw Error("Duplicate profile node");
            ids[id]=i+1;
        } else {
            if (!Number.isSafeInteger(id) || id<0) throw Error("Invalid profile node");
            if (ids.has(id)) throw Error("Duplicate profile node");
            ids.set(id,i+1);
        }
    }
    return id=>{
        const index=dense ? (Number.isSafeInteger(id) && ids[id]) : ids.get(id);
        if (!index) throw Error("Broken sample stack");
        return index;
    };
}

export function aggregateProfile({nodes,samples},key,weights,self,proof) {
    const size=nodes.length+1, index=indexOf(nodes);
    const parents=new Uint32Array(size), hits=new Float64Array(size);
    const counts=new Map(), active=new Set(), owners=new Array(size);
    // When diagnostics were requested alongside method counts, share
    // only the graph. Keep independent metrics and recursion guards.
    const raw=proof && new Float64Array(size);
    const methods=proof && new Array(size), stackMethods=proof && new Set();
    for (let i=0;i<nodes.length;i++) {
        const children=nodes[i].children;
        if (children===undefined) continue;
        if (!Array.isArray(children)) throw Error("Invalid profile children");
        for (const id of children) {
            const child=index(id);
            if (parents[child]) throw Error("Ambiguous profile parent");
            parents[child]=i+1;
        }
    }
    for (let i=0;i<samples.length;i++) {
        const j=index(samples[i]);
        hits[j]+=weights ? weights[i] : 1;
        if (proof) raw[j]++;
    }
    // A positive index enters a node. A negative index exits it.
    // Unique parentage guarantees at most one stack entry per node.
    const stack=new Int32Array(size);
    let top=0,visited=0;
    for (let i=1;i<size;i++) if (!parents[i]) stack[top++]=i;
    while (top) {
        const j=stack[--top];
        if (j<0) {
            const i=-j, parent=parents[i], name=owners[i];
            hits[parent]+=hits[i];
            if (name) {
                active.delete(name);
                if (hits[i]) counts.set(name,(counts.get(name)||0)+hits[i]);
            }
            if (proof) {
                raw[parent]+=raw[i];
                const owner=methods[i];
                if (owner) {
                    stackMethods.delete(owner);
                    if (raw[i]) proof.counts.set(owner,(proof.counts.get(owner)||0)+raw[i]);
                }
            }
            continue;
        }
        visited++;
        const {callFrame,children}=nodes[j-1], name=key(callFrame);
        if (self && name && hits[j]) self.set(name,(self.get(name)||0)+hits[j]);
        if (name && !active.has(name)) {
            owners[j]=name;
            active.add(name);
        }
        if (proof) {
            const owner=method(callFrame,proof.names);
            if (owner && !stackMethods.has(owner)) {
                methods[j]=owner;
                stackMethods.add(owner);
            }
        }
        stack[top++]=-j;
        if (children) for (const id of children) stack[top++]=index(id);
    }
    if (visited!==nodes.length) throw Error("Broken sample stack");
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
