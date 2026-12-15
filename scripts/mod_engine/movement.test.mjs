import {test} from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {atStop,jumpPeak,recordJump,motionPlan,movementStops,obstacleChecks,stopCondition} from "./movement.mjs";
import {inspectActions} from "./action_evidence.mjs";

const platform=[-3,220,10];
const spec={inventory:true,fence:true,crawl:{binding:"key.crawl",assign:"J",pose:"CRAWLING"}};
const trace=active=>[[.4,.7],[.8,1.05],[active?1.6:1.25,1.45],[1.2,2],[.7,2.4],[0,2.7]]
    .map(([dy,dz])=>({x:-2.5,y:220+dy,z:10+dz,ground:dy===0}));

test("movement plan rejects ambiguous or injected bindings",()=>{
    assert.equal(motionPlan(spec),spec);
    for(const invalid of [{},["inventory"],{inventory:0},{crawl:null},{fence:true,extra:true},
        {crawl:{...spec.crawl,assign:"w"}},{crawl:{...spec.crawl,pose:"*"}},
        {crawl:{...spec.crawl,binding:";"}},{crawl:{...spec.crawl,distance:0}}])
        assert.throws(()=>motionPlan(invalid),/Invalid/);
});

test("jump proof requires a normal baseline and a high crossing, not only a landing",()=>{
    const normal=trace(false),high=trace(true);
    assert.equal(jumpPeak(normal,platform,false),1.25);
    assert.ok(jumpPeak(high,platform,true)>1.59);
    assert.equal(jumpPeak(normal,platform,true),undefined);
    assert.equal(jumpPeak(high,platform,false),undefined);
    for (const change of [p=>p.pop(),p=>p[2].z=12,p=>p[2].x=-1,p=>p[3].z=9,
        p=>p[2].y=Infinity,p=>p[0].ground=true,p=>p[5].ground=false]) {
        const p=trace(true); change(p);
        assert.equal(jumpPeak(p,platform,true),undefined);
    }
});

function jumpDriver(jump) {
    let callback,timeout,removed=0;
    const scope={EaglerMods:{onTick(fn){
        callback=fn;
        return ()=>{removed++; callback=null;};
    }},setTimeout(fn){timeout=fn;return 1;},clearTimeout(){timeout=null;}};
    const driver={
        ev:expression=>runInNewContext(expression,scope),
        chord:async(keys,action,settle)=>{
            assert.deepEqual(keys,["Space"]);
            assert.equal(settle,false);
            assert.ok(callback);
            jump((state,tick)=>callback(state,tick),()=>timeout());
            await action();
        }
    };
    return {driver,clean:()=>{
        assert.equal(callback,null);
        assert.equal(timeout,null);
        assert.equal(removed,1);
        assert.equal(driver.ev("typeof globalThis[Symbol.for('webcraft.probe.jump')]"),"undefined");
    }};
}

test("a single slow frame can include every tick of a jump and the landing",async()=>{
    for (const cross of [false,true]) {
        const path=trace(cross);
        const {driver,clean}=jumpDriver(sample=>{
            const player={x:-2.5,y:220,z:10.5,onGround:true};
            sample({player},9);
            for (const [i,{ground:onGround,...p}] of path.entries()) {
                Object.assign(player,p,{onGround});
                sample({player},10+i);
            }
        });
        const observed=await recordJump(driver,220);
        clean();
        assert.deepEqual(JSON.parse(JSON.stringify(observed)),path.map((p,i)=>({...p,tick:i+10})));
        assert.ok(jumpPeak(observed,platform,cross));
        observed[1].tick++;
        assert.equal(jumpPeak(observed,platform,cross),undefined);
    }
});

test("missing takeoff, failed input and a stalled jump all detach the observer",async()=>{
    for (const jump of [(_,expire)=>expire(),()=>{throw Error("key failure");}]) {
        const {driver,clean}=jumpDriver(jump);
        await assert.rejects(recordJump(driver,220),/Missing jump takeoff|key failure/);
        clean();
    }
    const {driver,clean}=jumpDriver((sample,expire)=>{
        sample({player:{x:-2.5,y:220.4,z:10.7,onGround:false}},2);
        expire();
    });
    assert.equal(jumpPeak(await recordJump(driver,220),platform,false),undefined);
    clean();
});

function sample() {
    const bindings=code=>[{name:"key.crawl",code,unbound:code==="key.keyboard.unknown"}];
    const shots=["binding-crawl-before.jpg","binding-crawl-after.jpg"];
    const stops=movementStops(spec).map(([name,dz,low,inv])=>{
        shots.push("motion-"+name+".jpg");
        return {name,condition:stopCondition(platform,dz),server:true,
            player:{x:-2.5,y:220,z:10+dz,eye:low ? .42 : 1.62,ground:true,
                pose:low?"CRAWLING":"STANDING",screen:inv?"InventoryScreen":null}};
    });
    return [{platform,stops,blocks:obstacleChecks(platform,spec),before:bindings("key.keyboard.unknown"),
        after:bindings("key.keyboard.j"),assignment:{selected:{selected:"key.crawl"},path:[{point:[1,2]}]},
        jumps:[false,true].map(cross=>({cross,path:trace(cross),peak:jumpPeak(trace(cross),platform,cross)}))},
        shots.map(file=>"trial-"+file)];
}

test("occupied and available controls are distinguished again during the crawl audit",()=>{
    const [movement,shots]=sample();
    const other={name:"palette",code:"key.keyboard.j",unbound:false};
    movement.before.push(other);
    movement.after.push({...other});
    movement.after[0].code="key.keyboard.m";
    const crawl={...spec.crawl,assign:["J","M"]};
    const audit=()=>inspectActions({name:"trial",check:{movement:{...spec,crawl}},
        interactions:{movement}},shots).movement[0].gaps;
    assert.deepEqual(audit(),[]);
    crawl.assign=["K","M"];
    assert.deepEqual(audit(),["crawl controls"]);
    crawl.assign=["J"];
    assert.ok(audit().length);
});

test("inventory, obstacle and pose claims recheck each client stop, server condition and image",()=>{
    const audit=(movement,shots)=>inspectActions({name:"trial",check:{movement:spec},interactions:{movement}},shots)
        .movement[0].gaps;
    assert.deepEqual(audit(...sample()),[]);
    assert.ok(!atStop(sample()[0].stops[1].player,platform,5.7,false,false));
    for(const change of [v=>v.stops[0].server=false,v=>v.stops[1].player.screen=null,v=>v.stops.shift(),
        v=>v.stops[5].condition="entity @s",v=>v.stops[10].player.eye=1.62,
        v=>v.stops[11].player.pose="CRAWLING",v=>v.jumps[0].path=trace(true),v=>v.blocks.pop(),
        v=>v.after[0].code="key.keyboard.y",v=>v.assignment.selected=null,(v,shots)=>shots.pop()]) {
        const [run,shots]=sample();
        change(run,shots);
        assert.ok(audit(run,shots).length,String(change));
    }
});
