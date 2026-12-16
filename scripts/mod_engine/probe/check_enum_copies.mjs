// Probe real static fields and Wasm-backed constants in an isolated Node runtime.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site}}=parseArgs({options:{site:{type:"string"}}});
if (!site) throw Error("Pass --site PATH");
const rt=await loadEngine(site);
const types=["core/Direction","client/renderer/chunk/ChunkSectionLayer","core/Direction$Axis",
    "world/InteractionHand","ChatFormatting","world/entity/EquipmentSlot","world/item/Rarity"];
for (const type of types) {
    const name="net/minecraft/"+type,desc="[L"+name+";";
    const values=()=>rt.invokeStatic(name,"values","()"+desc,[]);
    const x=values(),y=values();
    assert.ok(x.length>1);
    assert.equal(x.length,y.length);
    assert.notStrictEqual(x,y);
    assert.equal(x.__cls,desc);
    assert.equal(x.__elemType,name);
    for (let j=0;j<x.length;j++) {
        assert.strictEqual(x[j],y[j]);
        assert.equal(y[j]._ordinal,j);
    }
    x[0]=null;
    assert.strictEqual(values()[0],y[0]);

    // Mutate the live backing through the same write barrier as aastore.
    // A cached snapshot would miss both updates. A view would corrupt y.
    const backing=rt.getStatic(name,"$VALUES",desc);
    assert.ok(backing.__e!==undefined);
    const store=value=>{
        backing[0]=value;
        rt._engine.arraySet(backing,0);
    };
    const first=y[0];
    try {
        store(y[1]);
        assert.strictEqual(values()[0],y[1]);
        assert.strictEqual(y[0],first);
        store(null);
        assert.strictEqual(values()[0],null);
    } finally {
        store(first);
    }
    assert.strictEqual(values()[0],first);
    const copy=rt.invokeStatic("java/util/Arrays","copyOf",
        "([Ljava/lang/Object;I)[Ljava/lang/Object;",[values(),y.length]);
    for (let j=0;j<y.length;j++) assert.strictEqual(copy[j],y[j]);
}
console.log("Verified independent live values arrays on",types.length,"engine enum types");
