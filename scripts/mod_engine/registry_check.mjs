import {createHash} from "node:crypto";

// Runs independently on the client and integrated server after joining.
// Walk the actual numeric table used for packet values, never keySet order.
export function registryKeys(r) {
    const result = {};
    // Chunks carry state IDs. A correct block table alone does not guarantee
    // that two variants of that block share the same numbers in both VMs.
    for (const key of ["ITEM","BLOCK","ENTITY_TYPE","BLOCK_STATE"]) {
        const states=key==="BLOCK_STATE";
        const registry = states ?
            r.getStatic("net/minecraft/world/level/block/Block","BLOCK_STATE_REGISTRY","Lnet/minecraft/core/IdMapper;") :
            r.getStatic("net/minecraft/core/registries/BuiltInRegistries",key,"Lnet/minecraft/core/DefaultedRegistry;");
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
    return result;
}

export function compareRegistries(client,server) {
    const hash = keys=>createHash("sha256").update(JSON.stringify(keys)).digest("hex");
    const result = {matched:true,registries:{}};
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
