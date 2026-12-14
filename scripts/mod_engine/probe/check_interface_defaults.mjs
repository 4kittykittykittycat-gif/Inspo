// The native BlockState implementation calls an interface on a translated
// subclass. Neither a JavaScript-only lookup nor registration alone can
// prove the synthetic forwarder used the most specific implementation.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,translator}}=parseArgs({options:{site:{type:"string"},translator:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const rt=await loadEngine(site,{translator});
const e=rt._engine;
const block="net/minecraft/world/level/block/",base=block+"BaseEntityBlock",parent=block+"EntityBlock";
const state=block+"state/",bs=state+"BlockState",bc=state+"BlockBehaviour$BlockStateBase",sh=state+"StateHolder";
const level="Lnet/minecraft/world/level/Level;",type="L"+block+"entity/BlockEntityType;";
const ticker="L"+block+"entity/BlockEntityTicker;";
const desc="("+level+"L"+bs+";"+type+")"+ticker;
const call=e.own(bc,"getTicker("+level+type+")"+ticker);
const seen="fixture/Calls";
function define(name,superName,interfaces,tag,isInterface=false) {
    const methods=[];
    // Java bytecode for Calls.last = tag followed by a null return value.
    if (tag!==undefined) methods.push({name:"getTicker",descriptor:desc,accessFlags:1,annotations:[],
        code:{bytes:new Uint8Array([3+tag,179,0,1,1,176]),exceptionTable:[],maxLocals:4,maxStack:1}});
    const fields=name===seen?[{name:"last",descriptor:"I",accessFlags:9,annotations:[]}]:[];
    return rt.defineClass({name,superName,interfaces,accessFlags:isInterface?0x601:1,fields,methods,
        cp:[null,{tag:9,owner:seen,name:"last",descriptor:"I"}],bootstrapMethods:[],annotations:[]});
}
const iface=(name,parents,tag)=>define(name,"java/lang/Object",parents,tag,true);
function check(name,sup,interfaces,tag,expected) {
    const c=define(name,sup,interfaces,tag);
    const o=e.allocFor(c)();
    // The getter only uses the owner field. No world or game registry
    // bootstrap is involved in setting up this otherwise empty state.
    const obj=e.allocFor(rt._resolveClassNoInit(bs))();
    rt.putField(obj,sh,"owner","Ljava/lang/Object;",o);
    const invokes=[
        ()=>rt.invokeInterface(o,parent,"getTicker",desc,[null,obj,null]),
        ()=>call(rt,obj,null,null)
    ];
    for (const run of invokes) {
        rt.putStatic(seen,"last","I",0);
        if (expected==="conflict") assert.throws(run,e=>e.__cls==="java/lang/IncompatibleClassChangeError");
        else {
            assert.equal(run(),null);
            assert.equal(rt.getStatic(seen,"last","I"),expected,name+" via "+run);
        }
    }
}

try {
    define(seen,"java/lang/Object",[]);
    const a="fixture/First",b="fixture/Second",c="fixture/Other";
    iface(a,[parent],1);
    iface(b,[a],2);
    iface(c,[parent],3);
    check("fixture/Plain",base,[],undefined,0);
    check("fixture/One",base,[a],undefined,1);
    check("fixture/Two",base,[a,b],undefined,2);
    check("fixture/Three","fixture/One",[b],undefined,2);
    check("fixture/Direct",base,[a,b],4,4);
    check("fixture/Inherit","fixture/Direct",[c],undefined,4);
    check("fixture/Conflict",base,[a,c],undefined,"conflict");
    console.log("Translated defaults match direct and Wasm dispatch in seven class hierarchies");
} catch (e) {
    if (e?.__cls) throw Error(e.__cls+" "+(e.detailMessage || ""));
    throw e;
}
