import assert from "node:assert/strict";
import test from "node:test";
import {runInNewContext} from "node:vm";
import {motionPlan,obstacleChecks} from "./movement.mjs";
import {ladderPlan,ladderStop,ladderRates,traceLadder,climbingEvidence} from "./ladder.mjs";
import {inspectActions} from "./action_evidence.mjs";

const at=[9,220,-10],spec=motionPlan({ladder:true});
const block="[CHAT] Test passed",entity=block+". Count: 1";
function trace(up,pitch) {
    const rows=[];
    let h=up?0:22.2;
    for (let tick=17;tick<350;tick++) {
        const n=tick-17,rate=up ? .18+Math.min(60,n)*.004 : pitch===0 ? .15 : .4+Math.min(60,n)*.003;
        h=up ? Math.min(22.2,h+rate) : Math.max(0,h-rate);
        rows.push({tick,x:9.5,y:220+h,z:-9.49,ground:h===0,pitch});
        if (up?h>=22.1:!h) break;
    }
    return rows;
}

function sample() {
    const {cells,ids,states}=ladderPlan(at);
    const scan=()=>({blocks:[...ids],expected:[...ids],states:[...states],replies:Array(9).fill(block)});
    return {cells,before:scan(),after:scan(),trials:[0,89].map(pitch=>{
        const ascent=trace(true,pitch),descent=trace(false,pitch);
        const stops=[false,true,false].map(high=>({command:ladderStop(at,high),reply:entity}));
        return {stops,key:"W",pitch,ascent,descent,up:ladderRates(ascent,at,pitch,true),
            down:ladderRates(descent,at,pitch,false)};
    })};
}

test("ladder checks cover the floor, cap, support and five heights in the same column",()=>{
    assert.throws(()=>motionPlan({ladder:1}));
    assert.throws(()=>motionPlan({ladder:false}));
    const {cells,states}=ladderPlan(at);
    assert.deepEqual(cells[0],[9,219,-10]);
    assert.deepEqual(cells[6],[9,244,-10]);
    assert.deepEqual(cells[8],[9,243,-9]);
    assert.deepEqual(states.slice(1,6),Array(5).fill("minecraft:ladder[facing=north]"));
    assert.equal(ladderStop(at,true),"entity @s[gamemode=survival,x=9.5,y=242.2,z=-9.5,distance=..0.35]");
});

test("trace copies the live player on every tick and unsubscribes after reaching the endpoint",async()=>{
    for (const [up,pitch] of [[true,0],[false,0],[true,89],[false,89]]) {
        let sample,timer,removed=0;
        const scope={EaglerMods:{onTick(fn){sample=fn;return ()=>removed++;}},
            setTimeout(fn){timer=fn;return 1;},clearTimeout(){timer=null;}};
        const session=runInNewContext("("+traceLadder+")("+up+",220)",scope);
        const path=trace(up,pitch),player={y:up?220:242.2};
        sample({player},16);
        for (const {tick,ground,...row} of path) {
            Object.assign(player,row,{onGround:ground});
            sample({player},tick);
        }
        player.y=999;
        assert.deepEqual(JSON.parse(JSON.stringify(await session.complete)),path);
        session.stop();
        assert.equal(removed,1);
        assert.equal(timer,null);
    }
});

test("check both ascent accelerations and the contrast in descent at the same tick rate",()=>{
    assert.ok(climbingEvidence(at,sample()));
    for (const alter of [r=>r.trials.reverse(),r=>r.trials.pop(),r=>r.trials[0].key="Space",
        r=>r.trials[0].ascent.splice(12,1),r=>r.trials[0].ascent[12].x++,
        r=>r.trials[1].descent[7].pitch=0,r=>r.trials[1].ascent[7].y+=2,
        r=>r.trials[0].descent.at(-1).ground=false,r=>r.trials[1].up.high++,
        r=>r.trials[1].stops[1].reply=block,r=>r.trials[0].stops[0].command=ladderStop(at,true),
        r=>r.after.states[1]="minecraft:ladder",r=>r.before.blocks[5]="minecraft:air",
        r=>r.after.replies.pop(),r=>r.cells[1][2]++,r=>r.before.clientTimeout="slow"]) {
        const r=sample();
        alter(r);
        assert.ok(!climbingEvidence(at,r),String(alter));
    }
    const r=sample(),v=r.trials[1];
    v.descent=trace(false,0).map(p=>({...p,pitch:89}));
    v.down=ladderRates(v.descent,at,89,false);
    assert.ok(!climbingEvidence(at,r));
});

test("the movement review requires all five images and the trace even when no other lane ran",()=>{
    const motion={platform:at,stops:[],blocks:obstacleChecks(at,spec),ladder:sample()};
    const report={name:"c",check:{movement:spec},interactions:{movement:motion}};
    const shots=["lane","top-0","ground-0","top-89","ground-89"].map(k=>"c-ladder-"+k+".jpg");
    const gaps=()=>inspectActions(report,shots).movement[0].gaps;
    assert.deepEqual(gaps(),[]);
    const last=shots.pop();
    assert.deepEqual(gaps(),[last]);
    delete motion.ladder;
    assert.equal(gaps().length,2);
});
