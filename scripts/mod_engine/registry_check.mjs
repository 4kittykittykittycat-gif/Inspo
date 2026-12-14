import {createHash} from "node:crypto";

// Runs independently on the client and integrated server after joining.
// Walk the actual numeric table used for packet values, never keySet order.
export function registryKeys(r) {
    const result = {};
    for (const key of ["ITEM","BLOCK","ENTITY_TYPE"]) {
        const registry = r.getStatic("net/minecraft/core/registries/BuiltInRegistries",
            key,"Lnet/minecraft/core/DefaultedRegistry;");
        const call = (name,desc,args=[])=>r.invokeVirtual(registry,name,desc,args);
        const n = call("size","()I");
        if (!Number.isSafeInteger(n) || n<=0 || n>1000000) throw Error("Invalid registry size "+key+" "+n);
        const keys = result[key] = [];
        for (let i=0;i<n;i++) {
            const value = call("byId","(I)Ljava/lang/Object;",[i]);
            if (!value || call("getId","(Ljava/lang/Object;)I",[value])!==i)
                throw Error("No reversible "+key+" mapping for "+i);
            const id = call("getKey","(Ljava/lang/Object;)Lnet/minecraft/resources/Identifier;",[value]);
            keys.push(String(r.invokeVirtual(id,"toString","()Ljava/lang/String;",[])));
        }
    }
    return result;
}

export function compareRegistries(client,server) {
    const hash = keys=>createHash("sha256").update(JSON.stringify(keys)).digest("hex");
    const result = {matched:true,registries:{}};
    for (const type of ["ITEM","BLOCK","ENTITY_TYPE"]) {
        const a=client?.[type],b=server?.[type];
        for (const list of [a,b]) {
            if (!Array.isArray(list) || !list.length || new Set(list).size!==list.length ||
                    !list.every(s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_.\/-]+$/.test(s)))
                throw Error("Missing, invalid or duplicate "+type+" keys");
        }
        const differences = [];
        for (let i=0;i<Math.max(a.length,b.length);i++)
            if (a[i]!==b[i]) differences.push({index:i,client:a[i]??null,server:b[i]??null});
        if (differences.length) result.matched=false;
        result.registries[type]={client:a.length,server:b.length,clientHash:hash(a),serverHash:hash(b),
            mismatches:differences.length,sample:differences.slice(0,64)};
    }
    return result;
}
