import {createHash} from "node:crypto";

// A full scan runs synchronously inside each VM. Time it there so the
// report distinguishes the pause from exporting the keys over DevTools.
export function registryExpression(items) {
    return `(() => {
        const start = performance.now();
        const keys = (${registryKeys})(globalThis.__minecraftEngineSite.engine.runtime,${JSON.stringify(items)});
        return {keys,scanMs:performance.now()-start};
    })()`;
}

// Runs independently on the client and integrated server after joining.
// Walk the actual numeric table used for packet values, never keySet order.
export function registryKeys(r,inspectItems=[]) {
    const result = {frozen:{}};
    // Chunks carry state IDs. A correct block table alone does not guarantee
    // that two variants of that block share the same numbers in both VMs.
    for (const key of ["ITEM","BLOCK","ENTITY_TYPE","BLOCK_STATE"]) {
        const states=key==="BLOCK_STATE";
        const registry = states ?
            r.getStatic("net/minecraft/world/level/block/Block","BLOCK_STATE_REGISTRY","Lnet/minecraft/core/IdMapper;") :
            r.getStatic("net/minecraft/core/registries/BuiltInRegistries",key,"Lnet/minecraft/core/DefaultedRegistry;");
        if (!states) {
            const frozen=r.getField(registry,"net/minecraft/core/MappedRegistry","frozen","Z");
            if (![0,1,true,false].includes(frozen)) throw Error("Unknown registry state "+key);
            result.frozen[key]=!!frozen;
        }
        const call = (name,desc,args=[])=>r.invokeVirtual(registry,name,desc,args);
        const n = call("size","()I");
        if (!Number.isSafeInteger(n) || n<=0 || n>1000000) throw Error("Invalid registry size "+key+" "+n);
        const keys = result[key] = [];
        for (let i=0;i<n;i++) {
            const value = call("byId","(I)Ljava/lang/Object;",[i]);
            if (!value || call("getId","(Ljava/lang/Object;)I",[value])!==i)
                throw Error("No reversible "+key+" mapping for "+i);
            const id = states ? value : call("getKey","(Ljava/lang/Object;)Lnet/minecraft/resources/Identifier;",[value]);
            keys.push(String(r.invokeVirtual(id,"toString","()Ljava/lang/String;",[])));
        }
    }
    if (inspectItems.length) {
        const items=r.getStatic("net/minecraft/core/registries/BuiltInRegistries","ITEM","Lnet/minecraft/core/DefaultedRegistry;");
        const blocks=r.getStatic("net/minecraft/core/registries/BuiltInRegistries","BLOCK","Lnet/minecraft/core/DefaultedRegistry;");
        const byId=(registry,i)=>r.invokeVirtual(registry,"byId","(I)Ljava/lang/Object;",[i]);
        const binding=b=>{
            const i=r.invokeVirtual(blocks,"getId","(Ljava/lang/Object;)I",[b]);
            if (!result.BLOCK[i] || byId(blocks,i)!==b) throw Error("Unregistered block for inspected item");
            return result.BLOCK[i];
        };
        // The item registry can stay unchanged when mods swap a block on tag reload.
        // Check both the field and virtual getter. Subclasses may override the latter.
        const type="net/minecraft/world/item/BlockItem",desc="Lnet/minecraft/world/level/block/Block;";
        result.bindings=inspectItems.map(item=>{
            const index=result.ITEM.indexOf(item);
            if (index<0) throw Error("Unregistered item "+item);
            const value=byId(items,index);
            if (!r.isInstanceOf(value,type)) throw Error("Expected BlockItem for "+item);
            const field=binding(r.getField(value,type,"block",desc));
            const getter=binding(r.invokeVirtual(value,"getBlock","()"+desc,[]));
            const path=item.split(":")[1];
            const related=result.BLOCK.filter(id=>id.endsWith(":"+path) || id.endsWith("/"+path));
            return {item,field,getter,related};
        });
    }
    return result;
}

export function compareRegistries(client,server) {
    const hash = keys=>createHash("sha256").update(JSON.stringify(keys)).digest("hex");
    const result = {matched:true,registries:{}};
    if (client?.frozen || server?.frozen) {
        result.frozen={client:client.frozen,server:server.frozen};
        for (const key of ["ITEM","BLOCK","ENTITY_TYPE"])
            if (client.frozen?.[key]!==true || server.frozen?.[key]!==true) result.matched=false;
    }
    if (client?.bindings || server?.bindings) {
        result.bindings={client:client.bindings,server:server.bindings};
        if (JSON.stringify(client.bindings)!==JSON.stringify(server.bindings)) result.matched=false;
    }
    for (const type of ["ITEM","BLOCK","ENTITY_TYPE","BLOCK_STATE"]) {
        const a=client?.[type],b=server?.[type];
        const valid = type==="BLOCK_STATE" ? /[a-z0-9_.-]+:[a-z0-9_./-]+/ : /^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
        for (const list of [a,b]) {
            if (!Array.isArray(list) || !list.length || new Set(list).size!==list.length ||
                    !list.every(s=>typeof s==="string" && valid.test(s)))
                throw Error("Missing, invalid or duplicate "+type+" keys");
        }
        const sample = [];
        let mismatches = 0;
        for (let i=0;i<Math.max(a.length,b.length);i++)
            if (a[i]!==b[i]) {
                mismatches++;
                if (sample.length<64) sample.push({index:i,client:a[i]??null,server:b[i]??null});
            }
        if (mismatches) result.matched=false;
        result.registries[type]={client:a.length,server:b.length,clientHash:hash(a),serverHash:hash(b),
            mismatches,sample};
    }
    return result;
}
