import test from "node:test";
import assert from "node:assert/strict";
import {readGeneratedBlocks,checkGeneratedBlocks,fieldCondition} from "./generated_blocks.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

const spec={at:[-7,62,17],block:"sample:vessel",fields:{"decoration.side.id":"sample:blue"},
    slots:[{slot:2,item:"sample:gem",count:2}]};
test("the fixed seed probe requires real contents and validates positions, fields and slot selectors",()=>{
    assert.deepEqual(readGeneratedBlocks([spec]),[spec]);
    assert.equal(fieldCondition("decoration.side.id","sample:blue"),'{"decoration":{"side":{"id":"sample:blue"}}}');
    for (const overrides of [{at:[1,2]},{at:[0.1,2,3]},{block:"test:block run say hi"},{fields:{"a[0]":"test:key"}},
        {fields:{"a":"bad"}},{fields:null},{slots:[...spec.slots,...spec.slots]},{slots:[],fields:{}},
        {slots:[{...spec.slots[0],slot:54}]},{slots:[{...spec.slots[0],count:0}]},
        {slots:[{...spec.slots[0],item:"unknown"}]},{filter:2}])
        assert.throws(()=>readGeneratedBlocks([{...spec,...overrides}]));
    assert.throws(()=>readGeneratedBlocks([spec,spec]));
    assert.throws(()=>readGeneratedBlocks([]));
});

async function verify({match=true,itemCount=2,block=true}={}) {
    const log=[],checks=[],commands=[],shots=[],observations=[];
    const driver={
        log,worldMs:10000,waitEv:async()=>true,
        chat:async cmd=>{
            commands.push(cmd);
            if (cmd.startsWith("/data get block"))
                log.push("[CHAT] -7, 62, 17 has the following block data: {id:sample}");
        },
        waitLog:async()=>0,
        shot:async name=>shots.push(name),
        ask:async cmd=>{
            checks.push(cmd);
            return cmd.includes("{") ? match : cmd.startsWith("block ") ? block : true;
        },
        count:async cmd=>{checks.push(cmd);return itemCount;}
    };
    await checkGeneratedBlocks(driver,[spec],observations);
    assert.deepEqual(shots,["generated-1"]);
    assert.deepEqual(checks,["entity @s[gamemode=spectator]","loaded -7 63 17","block -7 62 17 sample:vessel",
        'block -7 62 17 sample:vessel{"decoration":{"side":{"id":"sample:blue"}}}',
        "block -7 62 17 container.2 sample:gem"]);
    assert.deepEqual(commands,["/gamemode spectator","/tp @s -6.5 63 17.5 0 90","/data get block -7 62 17"]);
    assert.equal(observations[0].client,true);
    assert.equal(observations[0].data,"{id:sample}");
    assert.equal(observations[0].slots[0].observed,2);
}

test("generated data inspection leaves the block untouched and rejects missing or misplaced items",async()=>{
    await verify();
    for (const options of [{match:false},{block:false},{itemCount:1},{itemCount:3}])
        await assert.rejects(verify(options),FeatureFailure);
});
