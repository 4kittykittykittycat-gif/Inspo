import test from "node:test";
import assert from "node:assert/strict";
import {blockData,checkStack} from "./face_storage.mjs";

const item = "game:blue.gem";
const stored = '{id:"game:box",Drawers:[{Item:{id:"game:blue.gem",count:1},Count:3}]}';
test("bulk inventory evidence distinguishes the stored count from the prototype count",()=>{
    checkStack(stored,item,3);
    checkStack(stored.replace("Count:3",'"Count": 3'),item,3);
    checkStack('{Drawers:[{}]}',item,0);
    for (const wrong of [1,2,4,0]) assert.throws(()=>checkStack(stored,item,wrong));
    for (const wrong of [null,'{}',stored.replace("blue.gem","blueXgem"),stored.replace("Count:3","Count:31"),
        stored.replace("Count:3","Count:3,Count:2"),stored.replace("Count:3","count:3")])
        assert.throws(()=>checkStack(wrong,item,3));
});

test("block data reads only the response to this request",async()=>{
    const log = ["[CHAT] Old block has the following block data: {}"];
    const result = await blockData({
        log,
        chat:cmd=>{
            assert.equal(cmd,"/data get block -5 222 16");
            log.push("[debug] request","[CHAT] Block has the following block data: "+stored);
        },
        waitLog:(pattern,timeout,name,mark)=>log.findIndex((s,i)=>i>=mark && pattern.test(s))
    },[-5,222,16]);
    assert.equal(result,stored);
});
