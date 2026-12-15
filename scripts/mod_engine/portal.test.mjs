import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {confirmInsert,readPortal,portalPlan} from "./portal.mjs";

const spec=readPortal(JSON.parse(readFileSync(new URL("cases/portal.json",import.meta.url),"utf8")));

test("require distinct serialized eye names, a property and a modded frame",()=>{
    for (const bad of [{frame:"minecraft:end_portal_frame"},{frame:"minecraft:end_portal"},
            {field:"eye:1"},{field:""},{extra:3},{items:spec.items.slice(1)},
            {items:spec.items.with(1,spec.items[0])},{items:spec.items.with(1,"other:exotic_eye")},
            {items:spec.items.with(1,"a:x 2")},{items:spec.items.with(1,"x")},{items:null}])
        assert.throws(()=>readPortal({...spec,...bad}),/twelve/);
});

test("all twelve inward faces have an exterior stance and leave a three by three center",()=>{
    const {frames,center}=portalPlan([-3,220,5],spec);
    assert.equal(new Set([...center,...frames].map(b=>b.at.join())).size,21);
    assert.equal(center.length,9);
    assert.deepEqual(frames.map(f=>f.item),spec.items);
    const axes={north:[0,-1],south:[0,1],east:[1,0],west:[-1,0]};
    const middle=new Set(center.map(p=>p.at.join()));
    for (const f of frames) {
        const [x,y,z]=f.at,[dx,dz]=axes[f.facing];
        assert.equal(y,220);
        assert.deepEqual(f.stand,[x-dx,y,z-dz]);
        assert.ok(middle.has([x+dx,y,z+dz].join()));
        assert.ok(Math.abs(Math.sin(f.yaw*Math.PI/180)+dx)<1e-5);
        assert.ok(Math.abs(Math.cos(f.yaw*Math.PI/180)-dz)<1e-5);
        assert.equal(f.initial,"minecraft:end_portal_frame[eye=false,facing="+f.facing+"]");
        assert.equal(f.final,spec.frame+"[eye=true,facing="+f.facing+"]{eye_inside:"+JSON.stringify(f.item.slice(7))+"}");
    }
});

test("a duplicate item must still generate one real hit on each side",()=>{
    const {frames}=portalPlan([7,220,-9],spec),item=spec.items[0],at=frames.at(-1).at;
    const a={side:"server",item,at,dimension:"minecraft:overworld",hand:"MAIN_HAND",face:"UP"};
    const b={...a,side:"client"};
    confirmInsert([a,b],{at,item},"UP");
    for (const events of [[a],[b],[a,b,a],[a,a],[a,{...b,item:spec.items.at(-1)}],
        [a,{...b,hand:"OFF_HAND"}],[a,{...b,dimension:"minecraft:the_end"}],
        [a,{...b,face:"NORTH"}],[a,{...b,at:frames[0].at}]])
        assert.throws(()=>confirmInsert(events,{at,item},"UP"),/Missing or repeated/);
});

import {inspectActions,briefActions} from "./inspect_actions.mjs";

test("audit all frame transitions, duplicate, rejoin, center and screenshots against the plan",()=>{
    const platform=[-4,220,15],{frames,center}=portalPlan(platform,spec);
    function snapshot(list,filled,id) {
        const rows=list.map(({at,initial,final},i)=>"block "+at.join(" ")+" "+(id || (i<filled?final:initial)));
        const server=[];
        while (rows.length) {
            const conditions=rows.splice(0,9);
            server.push({conditions,replies:conditions.map(()=>"1.2 [log] [CHAT] Test passed")});
        }
        return {server,client:list.map(({initial,final},i)=>id ||
            (i<filled?final:initial).replace(/^(.+?)\[(.+?)\].*$/,"Block{$1}[$2]"))};
    }
    const air=()=>snapshot(center,0,"minecraft:air");
    const uses=[...frames.slice(0,11),{...frames.at(-1),item:frames[0].item},frames.at(-1)].map((f,i)=>{
        const {at,item}=f,accepted=i!==11;
        const events=["client","server"].map(side=>({side,item,at,dimension:"minecraft:overworld",hand:"MAIN_HAND",face:"UP"}));
        return {at,item,accepted,events,before:1,after:accepted?0:1,hit:{face:"UP",target:at},state:snapshot([f],Number(accepted))};
    });
    const run={platform,initial:snapshot(frames,0),empty:air(),uses,before:snapshot(frames,11),inactive:air(),
        disconnected:true,world:"A",reopened:true,restored:snapshot(frames,11),closed:air(),
        activeChunk:{status:"ENTITY_TICKING",entities:true,spectator:false,clientLoaded:true},
        completed:snapshot(frames,12),portal:snapshot(center,0,"minecraft:end_portal")};
    const files=["portal-duplicate","pause","saved","world-list","reopened","portal-restored","portal-complete"]
        .map(id=>"test-"+id+".jpg");
    const inspect=(change,shots=files)=>{
        const portal=structuredClone(run);
        if(change) change(portal);
        return inspectActions({name:"test",check:{portal:spec},interactions:{portal}},shots);
    };
    assert.deepEqual(inspect().portal[0].gaps,[]);
    for(const mutate of [p=>p.before.server[1].conditions.pop(),p=>p.uses[0].events.pop(),
        p=>p.initial.client[0]=true,p=>p.restored.client.reverse(),p=>p.uses[11].after=0,p=>p.uses[11].state.client[0]=false,p=>p.uses[12].item=spec.items[0],
        p=>p.restored.server[0].replies[0]="[CHAT] Test failed",p=>p.activeChunk.entities=false,
        p=>p.closed.client[1]="minecraft:end_portal",p=>p.portal.client.pop(),p=>p.reopened=false,
        p=>p.uses.pop(),p=>p.completed.server=[]]){
        const report=briefActions({...inspect(mutate),attempt:{slugs:[],elapsedMs:1}});
        assert.ok(report.gaps>0);
        assert.equal(report.firstGap.name,"portal");
    }
    assert.deepEqual(inspect(null,files.slice(1)).portal[0].gaps,[files[0]]);
});
