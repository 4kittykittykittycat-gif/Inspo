// Compare growth, removals and iteration with JDK 25 on the same hashes.
import assert from "node:assert/strict";
import {readFileSync,mkdtempSync,rmSync} from "node:fs";
import {execFileSync} from "node:child_process";
import {tmpdir} from "node:os";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import vm from "node:vm";

const {values:{translator}}=parseArgs({options:{translator:{type:"string"}}});
const ctx=vm.createContext({console,Uint8Array,TextEncoder,TextDecoder,URL,URLSearchParams,
    performance,setTimeout,clearTimeout,atob,btoa,crypto:globalThis.crypto});
ctx.self=ctx.window=ctx;
const source=name=>new URL("../../../target_teavm_263/wasm-gc/minecraft-web-jvm-"+name+".js",import.meta.url);
for (const path of [translator || source("translator"),source("bridge")])
    vm.runInContext(readFileSync(path,"utf8"),ctx,{filename:String(path)});
const api=ctx.EaglerJvmTranslator;
const rt=api.getSharedRuntime();
const dir=mkdtempSync(join(tmpdir(),"collection-probe-"));
try {
    const fixture=fileURLToPath(new URL("CollectionProbe.java",import.meta.url));
    execFileSync("javac",["--release","25","-proc:none","-g:none","-d",dir,fixture]);
    const rows=execFileSync("java",["-cp",dir,"CollectionProbe"],{encoding:"utf8"}).trim().split(/\r?\n/);
    for (const name of ["CollectionProbe","CollectionProbe$Cursor","CollectionProbe$Query"])
        rt.defineClass(api.parseClass(new Uint8Array(readFileSync(join(dir,name+".class")))));
    for (const row of rows) {
        const [n,mode,reference]=row.split(" ").map(Number);
        const result=rt.invokeStatic("CollectionProbe","probe","(II)I",[n,mode]);
        assert.equal(result,reference,"mode "+mode+" size "+n);
    }
    console.log("JDK collection checks passed",rows.length);
} finally {
    rmSync(dir,{recursive:true,force:true});
}

// Force each collection through the transition twice. Reading the flat view
// before removal must not keep the obsolete array in the single-array slot.
for (const name of ["HashMap","LinkedHashMap","HashSet","LinkedHashSet"]) {
    const c=rt.newInstance("java/util/"+name,[]);
    const isSet=name.endsWith("Set");
    const remove=isSet?"(Ljava/lang/Object;)Z":"(Ljava/lang/Object;)Ljava/lang/Object;";
    const flat=()=>isSet?c._items:c._entries;
    const size=()=>rt.invokeVirtual(c,"size","()I",[]);
    for (let cycle=0;cycle<2;cycle++) {
        for (let i=0;i<1300;i++) {
            const key="k"+i;
            if (isSet) rt.invokeVirtual(c,"add","(Ljava/lang/Object;)Z",[key]);
            else rt.invokeVirtual(c,"put","(Ljava/lang/Object;Ljava/lang/Object;)Ljava/lang/Object;",[key,i]);
        }
        assert.ok(c._js && flat().length===1300,name+" segmented");
        for (let i=0;i<1250;i++) rt.invokeVirtual(c,"remove",remove,["k"+i]);
        assert.equal(size(),50);
        assert.equal(c._je,null,name+" retained old entries");
        assert.equal(flat().length,50);
        for (let i=1250;i<1300;i++) rt.invokeVirtual(c,"remove",remove,["k"+i]);
        assert.equal(size(),0);
        assert.equal(flat().length,0);
    }
    console.log(name,"released old storage on both transitions");
}
