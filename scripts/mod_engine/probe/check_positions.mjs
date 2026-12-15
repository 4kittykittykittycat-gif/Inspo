// Check native BlockPos streams against the translated collection table.
// This is a runtime regression. It cannot verify that a tool works in play.
import assert from "node:assert/strict";
import {parseArgs} from "node:util";
import {loadEngine} from "./native_engine.mjs";

const {values:{site}}=parseArgs({options:{site:{type:"string"}}});
if (!site) throw Error("Pass --site STAGED_SITE");
const pos="net/minecraft/core/BlockPos";
const bounds="net/minecraft/world/level/levelgen/structure/BoundingBox";
const stream="java/util/stream/Stream",iterator="java/util/Iterator",set="java/util/Set";
const rt=await loadEngine(site,{side:"server"});
for (const [x,y,z,dx,dy,dz] of [[-4,220,5,3,3,1],[452,81,-38,1,3,3],[1,-53,6,3,1,3]]) {
    const box=rt._engine.allocFor(rt._resolveClassNoInit(bounds))();
    rt.invokeSpecial(box,bounds,"<init>","(IIIIII)V",[x,y,z,x+dx-1,y+dy-1,z+dz-1]);
    const points=rt.invokeStatic(pos,"betweenClosedStream","(L"+bounds+";)L"+stream+";",[box]);
    const it=rt.invokeInterface(points,stream,"iterator","()L"+iterator+";",[]);
    const seen=rt.newInstance("java/util/HashSet",[]);
    const test=(method,value)=>!!rt.invokeInterface(seen,set,method,"(Ljava/lang/Object;)Z",[value]);
    const expected=new Set();
    for (let a=x;a<x+dx;a++) for (let b=y;b<y+dy;b++) for (let c=z;c<z+dz;c++) expected.add([a,b,c].join(","));
    while (rt.invokeInterface(it,iterator,"hasNext","()Z",[])) {
        const point=rt.invokeInterface(it,iterator,"next","()Ljava/lang/Object;",[]);
        const xyz=["getX","getY","getZ"].map(method=>rt.invokeVirtual(point,method,"()I",[])).join(",");
        assert.ok(expected.delete(xyz),"Unexpected position "+xyz);
        assert.equal(test("contains",point),false,"Already present "+xyz);
        assert.equal(test("add",point),true);
        assert.equal(test("contains",point),true);
        assert.equal(test("add",point),false);
    }
    assert.equal(expected.size,0);
    assert.equal(rt.invokeInterface(seen,set,"size","()I",[]),dx*dy*dz);
}
console.log("All 27 native positions visited exactly once across three planes");
