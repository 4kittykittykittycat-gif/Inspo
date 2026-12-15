import test from "node:test";
import assert from "node:assert/strict";
import {blockSlotSnapshot,readGeneratedBlocks,checkGeneratedBlocks,fieldCondition} from "./generated_blocks.mjs";
import {FeatureFailure,trackReplies,ServerReplyError} from "./feature_checks.mjs";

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

test("a negative field query requires a readable, correctly identified block entity and a second check after reload",async()=>{
    const block={at:[2,51,7],block:"test:stone",fields:{id:"test:container"},absent:["item"],reopen:true};
    for(const changes of [{fields:{foo:"test:id"}},{reopen:"false"},{absent:["item","item"]},
            {absent:["item.id"]},{absent:["item run say hi"]},{absent:["id"]},{absent:null}])
        assert.throws(()=>readGeneratedBlocks([{...block,...changes}]));
    async function run(fault) {
        const log=[],observations=[],shots=[];
        let step=0;
        const driver={worldMs:30000,log,waitEv:async()=>true,screen:"screen",inWorld:"world",
            shot:async name=>shots.push(name),key:async()=>{},click:async()=>{},sleep:async()=>{},
            ev:async expr=>{
                if (expr==="world") return true;
                if (expr.endsWith('("pause")')) return {disconnect:{active:true,point:[1,2]}};
                if (expr.endsWith('("worlds")')) return {size:1,first:"Archive",point:[1,2],play:{active:true,point:[3,4]}};
                throw Error("Unexpected evaluation");
            },
            waitLog:async()=>log.length-1,
            chat:async c=>{if(c.startsWith("/data get block ")) {
                step++;
                log.push("[CHAT] 2, 51, 7 has the following block data: {id:test:container}");
            }},
            ask:async c=>{
                if(c.endsWith(" id")) return fault!=="unreadable";
                if(c.includes('{"id"')) return fault!=="wrong";
                if(c.endsWith(" item")) return fault==="present" || step===2 && fault==="returned";
                return true;
            }};
        await checkGeneratedBlocks(driver,readGeneratedBlocks([block]),observations);
        const [row]=observations;
        assert.equal(row.absent.item,true);
        assert.equal(row.save.reopened,true);
        assert.equal(row.restored.absent.item,true);
        assert.equal(row.restored.client,true);
        assert.deepEqual(shots,["generated-1","pause","saved","world-list","reopened","generated-1-restored"]);
    }
    await run();
    for (const fault of ["unreadable","wrong","present","returned"]) await assert.rejects(run(fault),FeatureFailure);
});

const coords=[137,-1,151],chain="minecraft:iron_chain";
const pair=[0,2].map(slot=>({slot,item:chain,count:2}));
const payload='{Items: [{id: "minecraft:iron_chain", Slot: 0b, count: 2}]}';
const read="[CHAT] 137, -1, 151 has the following block data: "+payload;
const pass="[CHAT] Test passed. Count: 2";
function snapshotDriver(lines) {
    const log=[read],batches=[];
    const waitLog=async(pattern,timeout,label,mark)=>{
        assert.ok(timeout>0);
        const i=log.findIndex((line,i)=>i>=mark&&pattern.test(line));
        if (i===-1) throw Error("timeout "+label);
        return i;
    };
    // An old data reply must not satisfy the new request.
    const audit=trackReplies(log,waitLog);
    return {log,batches,waitLog,waitReply:audit.waitReply,verify:audit.verify,worldMs:5000,
        sendCommands:async commands=>{batches.push(commands);log.push(...lines);}};
}

test("read full NBT and independent generated slots in a single audited burst",async()=>{
    const d=snapshotDriver([read,pass,pass]);
    const r=await blockSlotSnapshot(d,coords,pair);
    assert.equal(r.data,payload);
    assert.deepEqual(d.batches,[["/data get block 137 -1 151",
        "/execute if items block 137 -1 151 container.0 minecraft:iron_chain",
        "/execute if items block 137 -1 151 container.2 minecraft:iron_chain"]]);
    assert.deepEqual(r.counts,[2,2]);
    assert.deepEqual(r.group.replies,[pass,pass]);
    assert.equal(d.verify(),2);
    const empty=await blockSlotSnapshot(snapshotDriver([read,pass,"[CHAT] Test failed"]),coords,pair);
    assert.deepEqual(empty.counts,[2,0]);
});

test("a block snapshot rejects late, wrong, repeated, incomplete or ambiguous observations",async()=>{
    for (const lines of [[pass,pass],[pass,read,pass],[read,pass],[read,pass,pass,pass],
        [read,read,pass,pass],[read,pass,"[CHAT] That position is not loaded"],
        [read.replace("137","136"),pass,pass],[read.slice(0,-1),pass,pass],
        [read,"[CHAT] Test passed",pass]])
        await assert.rejects(blockSlotSnapshot(snapshotDriver(lines),coords,pair),ServerReplyError);
    const closed=snapshotDriver([read,pass,pass]);
    await blockSlotSnapshot(closed,coords,pair);
    closed.log.push(pass);
    assert.throws(closed.verify,ServerReplyError);
});

test("block snapshot commands require a bounded list of unique slots with simple item IDs",async()=>{
    const d=snapshotDriver([]);
    for (const slots of [[],[pair[0],pair[0]],Array.from({length:9},(_,slot)=>({slot,item:chain})),
        [{slot:54,item:chain}],[{slot:0,item:chain+" run say unexpected"}]])
        await assert.rejects(blockSlotSnapshot(d,coords,slots),/Invalid/);
    await assert.rejects(blockSlotSnapshot(d,["1 run say no",1,2],pair),/Invalid/);
    assert.equal(d.batches.length,0);
});
