// Check the actual lazy runtime in a fresh realm, including compressed WCP and
// uncompressed ZIP packs. The digest covers the complete JDK 25 name sequence.
import assert from "node:assert/strict";
import {createHash} from "node:crypto";
import {readFileSync} from "node:fs";
import {parseArgs} from "node:util";
import vm from "node:vm";

const {values:{translator,pack}}=parseArgs({options:{translator:{type:"string"},pack:{type:"string"}}});
if (!pack) throw Error("Supply --pack <engine-classes.zip or engine-classes.wcp.gz>");
const context=vm.createContext({console,Uint8Array,TextEncoder,TextDecoder,URL,URLSearchParams,
    performance,setTimeout,clearTimeout,atob,btoa,crypto:globalThis.crypto});
context.self=context.window=context;
const source=name=>new URL("../../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+name+".js",import.meta.url);
for (const path of [translator || source("translator"),source("bridge")])
    vm.runInContext(readFileSync(path,"utf8"),context,{filename:String(path)});
const rt=context.EaglerJvmTranslator.getSharedRuntime();
const methods=rt.nativeClasses.get("java/lang/Character").staticMethods;
const read=methods["getName(I)Ljava/lang/String;"];
const lookup=methods["codePointOf(Ljava/lang/String;)I"];
// Looking up a synthesized name before the pack arrives must not cache a miss.
assert.equal(read(0xe000),"PRIVATE USE AREA E000");
context.__minecraftMcClassPack=new Uint8Array(readFileSync(pack));
assert.equal(lookup(" \tlAtin SMALL letter a\n"),97);
assert.equal(lookup("NULL"),0);
assert.equal(read(0x378),null);
assert.equal(lookup("grinning face"),0x1f600);
assert.equal(rt.invokeStatic("java/util/regex/Pattern","matches","(Ljava/lang/String;Ljava/lang/CharSequence;)Z",
    ["\\N{GRINNING FACE}","\u{1f600}"])|0,1);
for (const name of ["UNKNOWN LETTER","","LATIN  SMALL LETTER A","BASIC LATIN 41","PRIVATE USE AREA 0E000"])
    assert.throws(()=>lookup(name),/Unrecognized character name/);
assert.throws(()=>lookup(null));
for (const cp of [-1,0x110000]) assert.throws(()=>read(cp));

// SHA-256 of Character.getName(cp) (empty for null) followed by one LF,
// encoded in UTF-8, for every cp in 0..0x10ffff in ascending order.
const hash=createHash("sha256");
let batch="",assigned=0;
for (let cp=0;cp<=0x10ffff;cp++) {
    const name=read(cp);
    if (name!==null) {
        assert.equal(lookup(name),cp);
        ++assigned;
        batch+=name;
    }
    batch+="\n";
    if ((cp&4095)===4095) { hash.update(batch); batch=""; }
}
assert.equal(hash.update(batch).digest("hex"),"4459a85d4a6694ce0625b22c49e6058e01ca1cf542d8a14ccafbc6b1a11222e5");
assert.equal(assigned,294579);
console.log("Matched JDK 25 for 1114112 code points and",assigned,"reverse lookups");
