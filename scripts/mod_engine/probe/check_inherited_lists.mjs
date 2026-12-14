// Exercise an engine-owned subclass through JVM virtual calls, erased List
// methods, and the subclass's compiled Wasm copy loop. A JS shadow list can
// acknowledge add() without changing either the native size or the copy.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,translator}}=parseArgs({options:{site:{type:"string"},translator:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const rt=await loadEngine(site,{translator,assets:true});
const call=(o,name,d,...a)=>rt.invokeVirtual(o,name,d,a);
const list=(o,name,d,...a)=>rt.invokeInterface(o,"java/util/List",name,d,a);
function init(c,d,...args) {
    const o=rt.newInstance(c);
    rt.invokeSpecial(o,c,"<init>",d,args);
    return o;
}

function check() {
    const mc="net/minecraft/",items=mc+"world/item/",trading=items+"trading/";
    const offer=trading+"MerchantOffer",offers=offer+"s",cost=trading+"ItemCost",stack=items+"ItemStack";
    const predicate=mc+"core/component/DataComponentExactPredicate";
    const object="Ljava/lang/Object;";
    rt.putStatic(mc+"SharedConstants","CHECK_DATA_FIXER_SCHEMA","Z",0);
    rt.invokeStatic(mc+"SharedConstants","tryDetectVersion","()V",[]);
    rt.invokeStatic(mc+"server/Bootstrap","bootStrap","()V",[]);
    // No pack reload in this isolated engine. Pass an explicit stack to
    // the canonical record constructor to avoid unbound item components.
    const emerald=rt.getStatic(items+"Items","EMERALD","L"+items+"Item;");
    const holder=call(emerald,"builtInRegistryHolder","()Lnet/minecraft/core/Holder$Reference;");
    const empty=rt.getStatic(stack,"EMPTY","L"+stack+";");
    const filter=rt.getStatic(predicate,"EMPTY","L"+predicate+";");
    const price=init(cost,"(Lnet/minecraft/core/Holder;IL"+predicate+";L"+stack+";)V",holder,2,filter,empty);
    const sale=xp=>init(offer,"(L"+cost+";L"+stack+";IIF)V",price,empty,8,xp,0.05);
    const a=init(offers,"()V"),one=sale(1),two=sale(2);
    const size=(o,n)=>{
        assert.ok(o.__e);
        assert.equal(call(o,"size","()I"),n);
        assert.equal(list(o,"size","()I"),n);
        assert.equal(!!call(o,"isEmpty","()Z"),n===0);
    };
    size(a,0);
    assert.ok(call(a,"add","("+object+")Z",one));
    size(a,1);
    list(a,"add","(I"+object+")V",0,two);
    size(a,2);
    assert.equal(call(a,"get","(I)"+object,0),two);
    const copy=call(a,"copy","()L"+offers+";");
    size(copy,2);
    assert.equal(call(list(copy,"get","(I)"+object,0),"getXp","()I"),2);
    assert.equal(call(list(copy,"get","(I)"+object,1),"getXp","()I"),1);
    assert.equal(call(a,"remove","(I)"+object,0),two);
    size(a,1);
    assert.equal(list(a,"get","(I)"+object,0),one);
    list(a,"clear","()V");
    size(a,0);
    size(copy,2);
}
try {
    check();
    console.log("Native list subclass mutation, interface dispatch and copy passed");
} catch (e) {
    if (e?.__cls) throw Error(e.__cls+" "+(e.detailMessage || ""));
    throw e;
}
