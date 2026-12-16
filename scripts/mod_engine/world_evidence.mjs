// Generation data must come from the server worker. Block interactions are
// recorded independently on both sides. A callback cannot prove placement.
// A live survey can poll the same long log hundreds of times. Keep
// parsed records per log, never per world name or seed. A rewritten
// prefix discards the whole index. Offline audits always start fresh.
const surveys=new WeakMap();
export function surveyWorld(lines) {
    if (!Array.isArray(lines)) throw Error("Expected a live log");
    let cache=surveys.get(lines);
    if (!cache || cache.prefix.length>lines.length ||
            cache.prefix.some((line,i)=>line!==lines[i])) {
        cache={raw:worldRecords(),prefix:[]};
        surveys.set(lines,cache);
    }
    const offset=cache.prefix.length;
    if (offset<lines.length) {
        try {
            if (readWorld(cache.raw,lines,offset)) cache.snapshot=undefined;
        } catch (error) {
            surveys.delete(lines);
            throw error;
        }
        for (let i=offset;i<lines.length;i++) cache.prefix.push(lines[i]);
    }
    return cache.snapshot??=immutable(summarizeWorld(cache.raw));
}

function immutable(value) {
    if (value && typeof value==="object" && !Object.isFrozen(value)) {
        for (const child of Object.values(value)) immutable(child);
        Object.freeze(value);
    }
    return value;
}

function worldRecords() {
    return {chunks:new Map(), starts:new Map(), piecesByStart:new Map(), links:new Map(),
        layouts:new Map(), invalid:[], ticking:[], uses:[]};
}

export function generatedWorld(lines) {
    const records=worldRecords();
    readWorld(records,Array.isArray(lines)?lines:[...lines],0);
    return summarizeWorld(records);
}

function readWorld(records,lines,offset) {
    const {chunks,starts,piecesByStart,links,layouts,invalid,ticking,uses}=records;
    const id = /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
    let changed=false;
    for (let i=offset;i<lines.length;i++) {
        const line=lines[i];
        if (!line.includes("WEBCRAFT_")) continue;
        const action = line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] (\{W\} )?(?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_USE (.+)$/);
        if (action) {
            changed=true;
            const fields = action[2].trim().split(/\s+/);
            const [side,dimension,gameTime,hand,item,x,y,z,face] = fields;
            const at = [x,y,z].map(Number), tick = Number(gameTime);
            if (fields.length!==9 || side!==(action[1]?"server":"client") || !id.test(dimension) ||
                    !id.test(item) || ![tick,...at].every(Number.isSafeInteger) || tick<0 ||
                    !["MAIN_HAND","OFF_HAND"].includes(hand) ||
                    !["UP","DOWN","NORTH","EAST","SOUTH","WEST"].includes(face)) invalid.push(line);
            else uses.push({side,dimension,tick,hand,item,at,face});
            continue;
        }
        const match = line.match(/^\d+(?:\.\d+)? \[(?:log|info)\] \{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?(WEBCRAFT_CHUNK|WEBCRAFT_START|WEBCRAFT_PIECE|WEBCRAFT_LINKS|WEBCRAFT_LAYOUT|WEBCRAFT_TICKING) (.+)$/);
        if (!match) continue;
        changed=true;
        const [dimension,cx,cz,key,...tail] = match[2].trim().split(/\s+/);
        const x = Number(cx), z = Number(cz);
        if (!id.test(dimension) || !Number.isSafeInteger(x) || !Number.isSafeInteger(z)) {
            invalid.push(line);
            continue;
        }
        if (match[1] === "WEBCRAFT_TICKING") {
            const [status,entities,spectator,loaded]=tail;
            const tick=Number(key);
            if ((tail.length!==3 && tail.length!==4) || !Number.isSafeInteger(tick) || tick<0 ||
                !["MISSING","INACCESSIBLE","FULL","BLOCK_TICKING","ENTITY_TICKING"].includes(status) ||
                !tail.slice(1).every(v=>v==="true" || v==="false")) invalid.push(line);
            else ticking.push({dimension,x,z,tick,status,entities:entities==="true",spectator:spectator==="true",
                ...(loaded===undefined?{}:{clientLoaded:loaded==="true"})});
            continue;
        }
        if (!id.test(key)) {
            invalid.push(line);
            continue;
        }
        const position = dimension + " " + x + " " + z;
        if (match[1] === "WEBCRAFT_CHUNK") {
            const [height, surface] = tail;
            if (tail.length !== 2 || !Number.isSafeInteger(Number(height)) || !id.test(surface)) {
                invalid.push(line);
                continue;
            }
            chunks.set(position, {dimension, x, z, biome:key, height:Number(height), surface});
        } else if (match[1] === "WEBCRAFT_LAYOUT") {
            const [named,pieces,...fields]=tail;
            const entries=fields.map(field=>field.split("="));
            const start=position+" "+key;
            const positive=v=>/^[1-9]\d*$/.test(v) && Number.isSafeInteger(Number(v));
            if (!positive(named) || !positive(pieces) || Number(named)>Number(pieces) ||
                entries.some(row=>row.length!==2 || !id.test(row[0]) || !positive(row[1])) ||
                new Set(entries.map(row=>row[0])).size!==entries.length ||
                entries.reduce((n,row)=>n+Number(row[1]),0)!==Number(named) || layouts.has(start)) {
                invalid.push(line);
                continue;
            }
            layouts.set(start,{named:Number(named),pieces:Number(pieces),
                counts:Object.fromEntries(entries.map(([name,count])=>[name,Number(count)]))});
        } else if (match[1] === "WEBCRAFT_LINKS") {
            const [template,...counts] = tail;
            const [total,resolved,populated] = counts.map(Number);
            if (!id.test(template) || counts.length !== 3 || ![total,resolved,populated].every(Number.isSafeInteger) ||
                populated < 0 || populated > resolved || resolved > total) {
                invalid.push(line);
                continue;
            }
            links.set(position + " " + key,{template,total,resolved,populated});
        } else if (match[1] === "WEBCRAFT_PIECE") {
            const [template,rotation] = tail;
            const direct = tail.length === 9;
            const origin = tail.slice(2,5).map(Number);
            const mirror = tail[5], pivot = tail.slice(6).map(Number);
            if ((!direct && tail.length !== 5) || !id.test(template) ||
                !["NONE","CLOCKWISE_90","CLOCKWISE_180","COUNTERCLOCKWISE_90"].includes(rotation) ||
                direct && !["NONE","FRONT_BACK","LEFT_RIGHT"].includes(mirror) ||
                ![...tail.slice(2,5),...tail.slice(6)].every(n=>/^-?\d+$/.test(n) && Number.isSafeInteger(Number(n)))) {
                invalid.push(line);
                continue;
            }
            const start = position + " " + key;
            if (!piecesByStart.has(start)) piecesByStart.set(start,new Map());
            piecesByStart.get(start).set(tail.join(" "),direct ? {template,rotation,origin,mirror,pivot} :
                {template,rotation,origin});
        } else {
            const [pieces,...bounds] = tail.map(Number);
            if (tail.length !== 7 || ![pieces,...bounds].every(Number.isSafeInteger) || pieces <= 0 ||
                bounds.slice(0,3).some((min,i) => min > bounds[3+i])) {
                invalid.push(line);
                continue;
            }
            starts.set(position + " " + key,{dimension,x,z,structure:key,pieces,bounds});
        }
    }
    return changed;
}

// A piece can arrive before its start, or a new piece can invalidate an
// earlier layout. Resolve relationships afresh without mutating old views.
function summarizeWorld(records) {
    const {chunks,piecesByStart,links,layouts}=records;
    const invalid=records.invalid.slice();
    const starts=new Map();
    for (const [key,value] of records.starts) starts.set(key,{...value});
    for (const [key,pieces] of piecesByStart) {
        const start = starts.get(key);
        if (!start || pieces.size > start.pieces) invalid.push("Unmatched pieces for " + key);
        else start.templates = [...pieces.values()];
    }
    for (const [key,link] of links) {
        const start = starts.get(key);
        if (start?.templates?.[0]?.template !== link.template) invalid.push("Unmatched connectors for " + key);
        else start.connectors = link;
    }
    // Diagnostic inventory only. Counts must never turn into block samples.
    for (const [key,layout] of layouts) {
        const start=starts.get(key);
        const remaining={...layout.counts};
        if (start?.pieces!==layout.pieces || !start.templates?.length ||
                start.templates.some(({template})=>!(remaining[template]-- > 0)))
            invalid.push("Unmatched template counts for " + key);
        else start.layout=layout;
    }
    const generated = [...chunks.values()];
    return {
        chunks:generated,
        biomes:[...new Set(generated.map(c => c.biome))].sort(),
        surfaces:[...new Set(generated.map(c => c.surface))].sort(),
        structures:[...starts.values()],
        ticking:records.ticking.slice(),uses:records.uses.slice(),
        invalid
    };
}

export function locateResult(line) {
    const match = line.match(/\[CHAT\] The nearest (.+?) is at \[(-?\d+),\s*(~|-?\d+),\s*(-?\d+)\]/);
    if (!match) throw Error("Locate did not find a destination: " + line);
    const key = match[1].match(/\(([a-z0-9_.-]+:[a-z0-9_./-]+)\)$/)?.[1] || match[1];
    if (!/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(key)) throw Error("Missing registry key in " + line);
    return {id:key,x:Number(match[2]),y:match[3] === "~" ? null : Number(match[3]),z:Number(match[4])};
}
