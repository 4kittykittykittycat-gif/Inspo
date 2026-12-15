import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {readSlabs,slabTrial,aimedAtHalf,pickupRoute,collectSlab} from "./slabs.mjs";

test("follow scattered drops in survival, stop on one pickup and reject count or position mismatches",async()=>{
    const trial=slabTrial([-3,220,-9],true);
    const run=async(totals,accepted=true)=>{
        const entry={block:"test:slab",trial,pickups:[],routes:[]};
        const commands=[];
        const driver={chat:async c=>commands.push(c),ask:async condition=>{
            assert.match(condition,/entity @s\[gamemode=survival,/);
            return accepted;
        },count:async condition=>{
            assert.equal(condition,"entity @s container.* test:slab");
            return totals.shift() ?? 0;
        },sleep:async()=>{}};
        await collectSlab(driver,entry,.5,1);
        return {entry,commands};
    };
    const {entry,commands}=await run([0,0,1,2]);
    assert.deepEqual(entry.pickups,[1]);
    assert.deepEqual(entry.routes[0].map(s=>s.total),[0,0,1]);
    assert.deepEqual(commands,["/tp @s -2.5 220.5 -6.5 0 60","/tp @s -3.5 220 -7.5 0 60",
        "/tp @s -3.5 220 -6.5 0 60"]);
    const path=pickupRoute(trial.at,1);
    assert.equal(path[0][1],221);
    assert.equal(new Set(path.map(v=>v.join())).size,17);
    assert.ok(path.slice(1).every(([,y])=>y===220));
    await assert.rejects(run([1],false),/position/);
    await assert.rejects(run([0,2,1]),/Unexpected slab/);
    await assert.rejects(run([0]),/Missing slab/);
});

test("only unambiguous slab and tool IDs make it into commands",()=>{
    const entry={block:"example:path/slab",tool:"example:tool"};
    assert.deepEqual(readSlabs([entry]),[entry]);
    for (const bad of [null,{},[],[null],[entry,{}],[{...entry,block:"a:b 3"}],
            [{...entry,tool:"a"}],[{...entry,tool:entry.block}],[{...entry,upper:true}]])
        assert.throws(()=>readSlabs(bad));
});

test("both side hits and both placement rays stay inside the selected half at negative coordinates",()=>{
    for (const upper of [true,false]) {
        const plan=slabTrial([-14,220,-18],upper);
        assert.deepEqual(plan.at,[-14,220,-16]);
        const slope=pitch=>Math.tan(pitch*Math.PI/180);
        for (const [i,pitch] of plan.place.entries())
            assert.ok(Math.abs((1.62-i*.5)/slope(pitch)-2)<1e-8);
        assert.equal(plan.remain,upper?"bottom":"top");
        const height=1.62-1.5*slope(plan.side);
        assert.ok(Math.abs(height-(upper ? .75 : .25))<1e-8);
        const hit={layers:true,face:"NORTH",target:plan.at,location:[-13.5,220+height,-16]};
        const run=hit=>runInNewContext("("+aimedAtHalf+")(hit,plan)",{hit,plan});
        assert.ok(run(hit));
        for (const other of [{face:"UP"},{target:[-14,220,-15]},{layers:false},{location:[]},
                {location:[-13.5,220.5,-16]},{location:[-13.5,221-height,-16]},{location:[-.5,NaN,-16]}])
            assert.equal(run({...hit,...other}),false);
    }
});
