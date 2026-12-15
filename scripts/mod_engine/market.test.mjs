import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {entityInteractions,newExchange,noviceOffers,readMarket,rejoinMerchant,tradeButton,tradeMatches,tradePreview} from "./market.mjs";

test("wait for a fresh ticking event and the original merchant across the chunk edge",async()=>{
    const first={id:"minecraft:villager",uuid:"01234567-89ab-cdef-0123-456789abcdef",
        health:20,alive:true,renderer:"Renderer",entity:"Villager",walk:0,ticks:348};
    const run=async fault=>{
        const report={first,platform:[-1,220,15]};
        const calls=[],driver={
            log:["0 [log] {W} WEBCRAFT_TICKING minecraft:overworld -1 0 32 ENTITY_TICKING true false true"],
            worldMs:10000,ev:async()=>"minecraft:overworld",
            async waitLog(pattern,remaining,reason,after) {
                assert.equal(after,driver.log.length);
                const suffix=["64 MISSING false false true","80 ENTITY_TICKING true false false",
                    "112 ENTITY_TICKING true false true"][after-1];
                calls.push("tick "+after);
                assert.ok(suffix);
                driver.log.push(after+" [log] {W} WEBCRAFT_TICKING minecraft:overworld -1 0 "+suffix);
                return after;
            },
            async waitEv(view) {
                calls.push(view);
                return {...first,ticks:4,uuid:fault==="other"?"11111111-1111-1111-1111-111111111111":first.uuid};
            },
            async ask(q) {
                calls.push(q);
                return !q.startsWith(fault+" ");
            }
        };
        await rejoinMerchant(driver,report,"merchant",true);
        assert.deepEqual(calls,["tick 1","tick 2","tick 3","merchant","loaded -1 220 17","entity "+first.uuid]);
        assert.equal(report.rejoin.active.tick,112);
    };
    await run();
    await assert.rejects(run("other"),/changed/);
    await assert.rejects(run("loaded"),/chunk/);
    await assert.rejects(run("entity"),/missing/);
});

const cost={id:"minecraft:emerald",count:3},result={id:"sample:product",count:1};
const recipe={cost,result,xp:2};
const offer={...recipe,extra:null,uses:0};
const spec={job:"sample:table",profession:"sample:vendor",offers:[recipe]};

test("reroll evidence requires trading an exchange absent from the original offers",()=>{
    const other={...offer,result:{id:"sample:another",count:1}};
    const old=[offer,other];
    for (const same of [old,[other,offer],[other],[offer,offer],[{...offer,xp:4}],structuredClone(old)])
        assert.equal(newExchange(old,same),undefined);
    for (const row of [
        {...offer,result:{...result,count:2}},
        {...offer,result:{...result,id:"sample:third"}},
        {...offer,cost:{...cost,count:5}},
        {...offer,cost:{...cost,id:"sample:other_currency"}}
    ]) assert.equal(newExchange(old,[other,row]),row);
});

test("interaction events identify the correct hand, side and villager",()=>{
    const line="WEBCRAFT_INTERACT client minecraft:overworld 92 MAIN_HAND minecraft:villager a";
    const server="{W} "+line.replace("client","server");
    const rows=entityInteractions([line,server,line.replace("MAIN","OFF"),line+"b",
        line.replace("villager","cow"),"{W} "+line,server.slice(4)],"a");
    assert.deepEqual(rows.map(r=>r.side),["client","server"]);
});

test("the profession and offers must come from a complete case",()=>{
    const post={block:"other:post",screen:"PostScreen"};
    const input={...spec,post,refresh:"RefreshButton"};
    assert.deepEqual(readMarket(input),input);
    for (const change of [{profession:"minecraft:none"},{job:"example:bad name"},{job:"table"},
            {offers:[]},{offers:[{...recipe,xp:0}]},{offers:[{...recipe,result:cost}]},
            {offers:[{...recipe,cost:{...cost,count:65}}]},{post:{...post,block:spec.job}},
            {post:{...post,screen:"other.Post"}},{refresh:true},{noAI:true}])
        assert.throws(()=>readMarket({...spec,...change}),/Invalid/);
});

test("a known trade requires the price, output, use count and experience to match",()=>{
    const rows=noviceOffers({xp:0,rows:[offer]},spec.offers);
    assert.deepEqual(rows,[offer]);
    const used={...offer,uses:1};
    assert.ok(tradeMatches(used,recipe,1));
    assert.ok(!tradeMatches(used,recipe));
    for (const change of [{cost:result},{extra:cost},{xp:1},{result:cost},{uses:1},
            {cost:{...cost,count:4}},{result:{...result,count:2}}]) {
        assert.throws(()=>noviceOffers({xp:0,rows:[offer,{...offer,...change}]},spec.offers));
        assert.ok(!tradeMatches({...offer,...change},recipe));
    }
    assert.throws(()=>noviceOffers({xp:2,rows:[offer]},spec.offers));
    assert.throws(()=>noviceOffers({xp:0,rows:[]},spec.offers));
});

test("select the active button for the offer after the display order changes",()=>{
    const other={...offer,xp:1};
    const menu={rows:[other,offer]};
    const match={offerIndex:1,active:true,point:[24,60]};
    const others=[{active:true},{offerIndex:0,active:true},{...match,active:false}];
    assert.equal(tradeButton(menu,{buttons:[match,...others]},recipe),match);
    assert.throws(()=>tradeButton(menu,{buttons:others},recipe),/active button/);
    assert.throws(()=>tradeButton(menu,{buttons:[match,match]},recipe),/active button/);
    assert.throws(()=>tradeButton({rows:[other]},{buttons:[match]},recipe),/missing/);
});

test("merchant previews cannot come from the cursor, extra cost or a player slot",()=>{
    const check=runInNewContext("("+tradePreview+")");
    const menu={slots:[{index:0,stack:cost},{index:1},{index:2,stack:result}]};
    assert.deepEqual({...check(menu,recipe)},{index:2,...result});
    assert.equal(check({...menu,carried:cost},recipe),null);
    for (const [index,change] of [[0,{stack:null}],[0,{stack:result}],[1,{stack:cost}],[2,{player:true}],
            [2,{stack:{...result,count:2}}],[2,{stack:null}]]) {
        const slots=menu.slots.map(s=>s.index===index ? {...s,...change} : s);
        assert.equal(check({slots},recipe),null);
    }
});
