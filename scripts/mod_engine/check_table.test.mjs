import assert from "node:assert/strict";
import test from "node:test";
import {callShape,checkSlots} from "./check_table.mjs";

test("call shapes keep strings distinct from references and arrays",()=>{
    assert.equal(callShape("()V"),"_V");
    assert.equal(callShape("(ZBCSIJFD)D"),"IIIIIJFD_D");
    assert.equal(callShape("(Ljava/lang/String;[Ljava/lang/String;[[D[[[J)Ljava/lang/String;"),"SLLL_S");
    assert.equal(callShape("([B)[Ljava/lang/String;"),"L_L");
    for (const desc of ["","I","(V)V","(I)","([V)V","(Ljava/lang/String)V","()II","(II)X"])
        assert.throws(()=>callShape(desc),/Invalid method descriptor/);
});

test("method and field access use the same numbering within one shape",()=>{
    const table={chunk:256,strings:["()I","I","(I)V"],classes:[
        [0,0,0,0,[],[0,0,0,1,0,2,0,1],[0,1,0,3]],
        [0,0,0,0,[],[0,0,0,0,0,0,0,1],[0,1,0,1]]]};
    const slots={shapeNames:["_I","I_V"],mShape:[0,1,-1,0],mSlot:[0,0,0,2],fGet:[1,3],fSet:[1,-1]};
    const exports=["t__I_0","t_I_V_0"].map(name=>({name,kind:"function"}));
    assert.deepEqual(checkSlots(table,slots,exports),
        {classes:2,methods:4,callable:3,fields:2,reads:2,writes:1,shapes:2,exports:2});
    assert.throws(()=>checkSlots(table,{...slots,fGet:[1,2]},exports),/Bad slot/);
    assert.throws(()=>checkSlots(table,{...slots,mShape:[0,0,-1,0]},exports));
    assert.throws(()=>checkSlots(table,{...slots,mShape:[0,1,0,0]},exports));
    assert.throws(()=>checkSlots(table,slots,exports.slice(1)));
});

test("an export group crossing slot 255 must have a following function",()=>{
    const ids=Array.from({length:257},(_,i)=>i);
    const table={chunk:256,strings:["()V"],classes:[[0,0,0,0,[],ids.flatMap(()=>[0,0,0,1]),[]]]};
    const slots={shapeNames:["_V"],mShape:ids.map(()=>0),mSlot:ids,fGet:[],fSet:[]};
    const exports=["t__V_0","t__V_1"].map(name=>({name,kind:"function"}));
    assert.equal(checkSlots(table,slots,exports).exports,2);
    exports[1].kind="global";
    assert.throws(()=>checkSlots(table,slots,exports));
});
