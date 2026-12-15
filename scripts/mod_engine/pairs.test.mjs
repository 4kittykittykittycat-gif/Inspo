import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import {actionProblems} from "./action_evidence.mjs";
import {readPairs,pairLayout,clientProperty,pairConditions,pairReplies,verifyConnection} from "./pairs.mjs";

test("neighbor tests require two opposite fields or one shared switch",()=>{
    const item="minecraft:oak_fence",block="sample:fences/oak_fence";
    const diagonal=["north_west","south_east"];
    const [corner,doors]=readPairs([{item,block,diagonal},{item:"minecraft:oak_door",toggle:"open"}]);
    assert.equal(corner.block,block);
    assert.equal(doors.item,doors.block);
    for (const invalid of [null,[],[null],{},[{item}],...[{item:"bad",diagonal},{item,diagonal,unknown:true},
            {item,diagonal:[]},{item,diagonal:["a","a"]},{item,diagonal:["a"]},{item,diagonal:[1,"b"]},
            {item,diagonal,toggle:"open"},{item,block:"@s",toggle:"open"},{item,toggle:"open=true"}].map(x=>[x])])
        assert.throws(()=>readPairs(invalid));
    assert.deepEqual(pairLayout([-16,60,15],corner),[
        {position:[-15,60,16],at:[-15,60,17],property:"north_west"},
        {position:[-16,60,15],at:[-16,60,16],property:"south_east"}]);
    assert.deepEqual(pairLayout([0,220,0],doors),[
        {position:[1,220,0],at:[1,220,1],property:"open"},
        {position:[0,220,0],at:[0,220,1],property:"open"}]);
});

test("client property checks distinguish absent, false, unrelated and stale flags",()=>{
    const read=vm.runInNewContext("("+clientProperty+")");
    const at=[-13,220,2],level={},client={},state={},pos={};
    let desc="Block{sample:fence}[north_west=false,waterlogged=true,south_east=true]";
    const rt={
        invokeStatic(_,name,signature,args){
            if(name==="getInstance") return client;
            assert.equal(name,"containing"); assert.deepEqual(args,at);
            return pos;
        },
        getField(o,_,key){assert.equal(o,client);assert.equal(key,"level");return level;},
        invokeVirtual(o,name,signature,args){
            if(name==="getBlockState"){assert.equal(o,level);assert.equal(args[0],pos);return state;}
            assert.equal(o,state);assert.equal(name,"toString");return desc;
        }
    };
    assert.equal(read(at,"east",true,rt),false);
    assert.equal(read(at,"north_east",false,rt),false);
    assert.equal(read(at,"north_west",false,rt),desc);
    assert.equal(read(at,"south_east",true,rt),desc);
    assert.equal(read(at,"south_east",false,rt),false);
    desc="Block{minecraft:air}";
    assert.equal(read(at,"north_west",false,rt),false);
});

test("a joined pair requires two ordered server results and a single simultaneous client sample",async()=>{
    const block="sample:pane",sites=pairLayout([2,220,3],{diagonal:["nw","se"]});
    const pass="[CHAT] Test passed",fail="[CHAT] Test failed";
    const strings=["Block{sample:pane}[nw=true]","Block{sample:pane}[se=true]"];
    const ok=[],record={};
    let loaded=true,id=block;
    const runtime={
        invokeStatic(_,name,d,args){return name==="containing"?args[0]===3?0:1:{};},
        getField(){return {};},getStatic(){return {};},
        invokeVirtual(o,k,d,args){
            if(k==="getBlockState")return strings[args[0]];
            if(k==="getChunkSource")return {};
            if(k==="hasChunk")return loaded;
            if(k==="getBlock"||k==="toString")return o;
            throw Error(k);
        },
        invokeInterface(){return id;}
    };
    const query=async list=>{ok.push(list);return [pass,pass];};
    const waitEv=async code=>{
        const read=()=>vm.runInNewContext(code,{__minecraftEngineSite:{engine:{runtime}}});
        loaded=false;assert.equal(read(),false);loaded=true;
        id="sample:other";assert.equal(read(),false);id=block;
        const second=strings[1];
        strings[1]="Block{sample:pane}[se=false]";assert.equal(read(),false);
        strings[1]=second;
        return Array.from(read());
    };
    assert.deepEqual(await verifyConnection({query,waitEv},sites,block,true,record),strings);
    assert.deepEqual(ok,[["block 3 220 5 sample:pane[nw=true]","block 2 220 4 sample:pane[se=true]"]]);
    assert.equal(pairReplies(sites,block,true,record),true);
    assert.equal(pairReplies([...sites].reverse(),block,true,record),false);
    for(const replies of [[pass,fail],[pass],[fail,pass],[pass,pass,pass]]) {
        await assert.rejects(verifyConnection({query:async()=>replies,waitEv},sites,block,true,{}),/Pair did not match/);
    }
});

test("the compact audit rejects reversed placement, lost resets and incomplete connection records",()=>{
    const [spec]=readPairs([{item:"test:door",toggle:"open"}]);
    const platform=[5,220,3],sites=pairLayout(platform,spec);
    const hit=target=>({target,layers:true,face:"NORTH"});
    for (const [i,s] of sites.entries()) {
        s.remaining=1-i;
        s.floor={...hit([s.at[0],219,s.at[2]]),face:"UP"};
    }
    const closed="Block{test:door}[open=false]",shut=[closed,closed];
    const active=shut.map(s=>s.replace("false","true"));
    const record={...spec,platform,sites,before:2,initial:closed,separated:closed,joined:shut,activated:active,reset:shut,
        target:hit(sites[1].at),newTarget:hit(sites[1].at),removal:hit(sites[1].at),last:hit(sites[0].at),
        removed:true,reads:{}};
    for(const k of ["initial","joined","activated","reset","separated"]){
        const rows=["initial","separated"].includes(k)?sites.slice(0,1):sites;
        record.reads[k]={conditions:pairConditions(rows,spec.block,k==="activated"),replies:rows.map(()=>"[CHAT] Test passed")};
    }
    const shots=["joined","active","separated"].map(p=>"p-pair-1-"+p+".jpg");
    const audit=(r,pics=shots)=>actionProblems({name:"p",check:{pairs:[spec],pairReads:true},interactions:{pairs:[r]}},pics);
    assert.deepEqual(audit(record),[]);
    assert.deepEqual(audit(record,shots.slice(1)),["pairs evidence"]);
    for (const change of [r=>r.sites.reverse(),r=>r.sites[1].remaining++,r=>r.sites[0].floor.target[0]++,
            r=>r.activated.reverse().pop(),r=>r.initial="Block{test:door}[not_open=false]",r=>delete r.reset,
            r=>r.removed=false,r=>r.target.layers=false,r=>delete r.reads,r=>r.reads.reset.replies.pop(),
            r=>r.reads.joined.conditions.reverse(),r=>r.reads.activated.replies[0]="[CHAT] Test failed"]){
        const copy=structuredClone(record);
        change(copy);
        assert.deepEqual(audit(copy),["pairs evidence"],String(change));
    }
});
