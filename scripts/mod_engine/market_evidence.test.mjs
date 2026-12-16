import {strict as assert} from "node:assert";
import test from "node:test";
import {actionProblems,briefActions,inspectActions} from "./action_evidence.mjs";
import {savedOffers} from "./market_evidence.mjs";

const offer=(item,count,xp)=>({cost:{id:"test:coin",count},result:{id:"test:"+item,count:1},xp});
const a=offer("fruit",5,1),b=offer("bucket",2,2),c=offer("grain",4,3);
const market={job:"test:table",profession:"test:farmer",post:{block:"test:post",screen:"PostScreen"},
    offers:[a,b,c],refresh:"Reroll"};
const selected={...c,uses:0};
const images=["direct","refreshed","open","preview","taken","restored"].map(p=>"demo-market-"+p+".jpg")
    .concat(["pause","saved","world-list","reopened"].map(p=>"demo-"+p+".jpg"));
function sample() {
    const mob={id:"minecraft:villager",uuid:"01234567-89ab-cdef-0123-456789abcdef",targeted:true,
        health:20,alive:true,renderer:"Renderer",entity:"Villager",walk:0,ticks:348};
    const menu=(...rows)=>({rows:rows.map(o=>({...o,uses:0})),xp:0});
    const button={point:[11,35],offerIndex:1,active:true,name:"Select"};
    const preview={...c.result,index:2,max:64,damage:0};
    const saved={matched:true,line:"[CHAT] Farmer has the following entity data: {Recipes: ["+
        '{maxUses: 8, sell: {id: "test:grain", count: 1}, buy: {id: "test:coin", count: 4}, xp: 3, priceMultiplier: 0.05f, uses: 1}, '+
        '{maxUses: 12, sell: {id: "test:fruit", count: 1}, buy: {id: "test:coin", count: 5}, priceMultiplier: 0.05f}]}'};
    const clone=v=>structuredClone(v);
    return clone({first:mob,platform:[0,215,2],world:"Market",disconnected:true,reopened:true,
        job:{block:"test:table",pos:[0,215,3],hit:{face:"UP",target:[0,214,3]}},
        direct:{...menu(a,b),name:"MerchantScreen",mob:clone(mob)},selected,
        refresh:{button:{name:"Reroll",active:true},attempts:[menu(b,a),menu(c,a)]},
        post:{block:"test:post",pos:[1,215,2],hit:{face:"UP",target:[1,214,2]},target:{target:[1,215,2]}},
        opened:{...menu(a,c),name:"PostScreen"},buttons:[button],button:clone(button),
        beforeSelection:{slots:[{},{},{},{player:true,stack:clone(c.cost)}]},
        preview,transfers:[{index:2,item:"test:grain",damage:0,pickup:{left:0,carried:1},
            deposits:[{left:0,amount:1,slot:9,carried:0}]}],
        received:1,remainingPayment:0,beforeSave:saved,afterSave:clone(saved),
        rejoin:{mob:clone(mob),active:{entities:true,clientLoaded:true},received:1,remainingPayment:0,
            professionAndXp:true,loaded:true,present:true},
        restored:{name:"MerchantScreen",rows:[{...c,uses:1},{...a,uses:0}],mob:clone(mob),xp:3}});
}
const report=run=>({name:"demo",check:{market,waitTicking:true},interactions:{market:run}});
const inspect=(run,files=images)=>inspectActions(report(run),files);
test("compact exchange follows the selected row across reordered menus, server receipts and reload",()=>{
    const run=sample();
    assert.deepEqual(savedOffers(run.afterSave),run.restored.rows);
    const actions=inspect(run);
    assert.deepEqual(actions.market[0].gaps,[]);
    assert.deepEqual(actionProblems(report(run),images),[]);
    const brief=briefActions({...actions,attempt:{build:"run",slugs:["a"],elapsedMs:500}});
    assert.deepEqual(brief.exchange,{...c,uses:1});
    for (const missing of images) {
        const row=inspect(run,images.filter(p=>p!==missing)).market[0];
        assert.deepEqual(row.gaps,[missing]);
        assert.equal(row.exchange,undefined);
    }
});

test("reordered offers alone, mismatched amounts, replaced merchants and incomplete transfers leave gaps",()=>{
    for (const edit of [
        t=>t.refresh.attempts.pop(),t=>t.refresh.attempts.reverse(),t=>t.refresh.button.active=false,
        t=>t.opened.rows.pop(),t=>t.button.offerIndex=0,t=>t.beforeSelection.slots[3].stack.count=5,
        t=>t.preview.id="test:fruit",t=>t.transfers[0].deposits[0].amount=2,t=>t.afterSave.matched=false,
        t=>t.afterSave.line=t.afterSave.line.replace("count: 4","count: 5"),
        t=>t.beforeSave.line=t.beforeSave.line.replace("uses: 1","uses: 0"),
        t=>t.afterSave.line=t.afterSave.line.replace("test:grain","test:bucket"),
        t=>t.beforeSave.line=t.beforeSave.line.replace("xp: 3","xp: 2"),t=>t.rejoin=null,
        t=>t.rejoin.professionAndXp=false,t=>t.rejoin.received=0,t=>t.job.hit.target[1]++,
        t=>t.restored.mob.uuid="01234567-89ab-cdef-0123-456789abcdee",
        t=>t.restored.rows[1].uses=1,t=>t.restored.xp=1,t=>t.restored.rows.pop(),t=>t.post.target.target[0]++
    ]) {
        const run=sample();
        edit(run);
        assert.deepEqual(actionProblems(report(run),images),["market evidence"],String(edit));
        assert.equal(inspect(run).market[0].exchange,undefined);
    }
});
