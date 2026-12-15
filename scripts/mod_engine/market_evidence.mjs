import {isDeepStrictEqual as same} from "node:util";
import {validateAnimal} from "./animals.mjs";
import {newExchange,noviceOffers,readMarket,tradeButton,tradeMatches} from "./market.mjs";
import {stationReceipts} from "./station_evidence.mjs";

// These novice trades use plain single-input stacks. Only accept the
// complete vanilla serialization for this case, including omitted defaults.
// Never combine a cost from one offer with the result or usage of another.
export function savedOffers(record) {
    const marker=" has the following entity data: {Recipes: [";
    const line=record?.line;
    if (record?.matched!==true || typeof line!=="string" || !line.includes("[CHAT] ") ||
        !line.includes(marker) || !line.endsWith("]}")) throw Error("Missing server offer data");
    return line.slice(line.indexOf(marker)+marker.length,-2).split(/, (?=\{maxUses: )/).map(raw=>{
        const fields=raw.match(/^\{maxUses: [1-9]\d*, sell: \{id: "([^"]+)", count: ([1-9]\d*)\}, buy: \{id: "([^"]+)", count: ([1-9]\d*)\}(?:, xp: (\d+))?, priceMultiplier: (?:0|[1-9]\d*)(?:\.\d+)?f(?:, uses: (\d+))?\}$/);
        if (!fields) throw Error("Nonstandard server offer");
        const [,sell,out,buy,n,xp,uses]=fields;
        return {cost:{id:buy,count:+n},result:{id:sell,count:+out},xp:+(xp??1),uses:+(uses??0)};
    });
}

// A post may reorder rows. Match every offer once and reject a change
// in any other use count, including when two costs have the same item.
function sameOffers(rows,expected) {
    if (!Array.isArray(rows) || rows.length!==expected.length) return false;
    const remaining=[...expected];
    for (const row of rows) {
        const i=remaining.findIndex(e=>tradeMatches(row,e,e.uses));
        if (i<0) return false;
        remaining.splice(i,1);
    }
    return true;
}

export function marketReview(observe,check,run) {
    const {row,need,image}=observe(1);
    for (const label of ["direct","open","preview","taken","restored"]) image("market-"+label);
    if (check.market?.refresh) image("market-refreshed");
    if (!run?.sharedSave) for (const key of ["pause","saved","world-list","reopened"]) image(key);
    try {
        const spec=readMarket(check.market),[x,y,z]=run.platform;
        const placed=(v,id,pos)=>v?.block===id && same(pos,v.pos) && v.hit?.face==="UP" &&
            same(v.hit.target,[pos[0],pos[1]-1,pos[2]]);
        need(placed(run.job,spec.job,[x,y,z+1]),"profession block placement");
        validateAnimal(run.first);
        for (const menu of [run.direct,run.restored]) {
            validateAnimal(menu.mob,run.first);
            need(menu.name==="MerchantScreen" && menu.mob.targeted===true,"direct merchant target");
        }
        need(run.first.id==="minecraft:villager" && run.disconnected===true && run.reopened===true &&
            !!run.world,"same merchant after reload");
        if (check.waitTicking || run.rejoin) {
            const back=run.rejoin;
            validateAnimal(back.mob,run.first);
            need(back.loaded===true && back.present===true && back.professionAndXp===true &&
                (!check.waitTicking || back.active?.entities===true && back.active?.clientLoaded===true),
                "rejoined stall, merchant and experience");
        }
        need(!!run.sharedSave===!!check.sharedSave?.includes("market"),"save mode");
        const initial=noviceOffers(run.direct,spec.offers);
        let offers=initial,chosen=initial[0];
        if (spec.refresh) {
            const {button,attempts}=run.refresh;
            need(button.active===true && button.name===spec.refresh && Array.isArray(attempts) &&
                attempts.length>=1 && attempts.length<=4,"refresh control and attempts");
            for (const [i,menu] of attempts.entries()) {
                offers=noviceOffers(menu,spec.offers);
                chosen=newExchange(initial,offers);
                need(!!chosen===(i===attempts.length-1),"stop on first new exchange");
            }
        } else need(!run.refresh,"unexpected reroll");
        const t=run.selected;
        need(!!chosen && tradeMatches(t,chosen) && offers.filter(o=>tradeMatches(o,t)).length===1,
            "selected unique exchange");
        if (spec.post) need(placed(run.post,spec.post.block,[x+1,y,z]) &&
            same(run.post.target?.target,run.post.pos) && run.opened.name===spec.post.screen,
            "trading post placement and screen");
        else {
            validateAnimal(run.opened.mob,run.first);
            need(!run.post && run.opened.name==="MerchantScreen","direct purchase");
        }
        need(sameOffers(noviceOffers(run.opened,spec.offers),offers) &&
            same(tradeButton(run.opened,run,t),run.button),"corresponding offer button");
        const before=run.beforeSelection;
        need(!before.carried && before.slots.filter(s=>!s.player).length===3 &&
            before.slots.every(s=>s.player || !s.stack) &&
            before.slots.filter(s=>s.player && s.stack?.id===t.cost.id)
                .reduce((total,s)=>total+s.stack.count,0)===t.cost.count &&
            !before.slots.some(s=>s.stack?.id===t.result.id),"exact initial payment");
        const deposits=run.transfers.flatMap(v=>v.deposits.map(d=>({
            item:t.result.id,damage:0,amount:d.amount,slot:d.slot})));
        need(run.preview.index===2 && run.preview.id===t.result.id && run.preview.count===t.result.count &&
            stationReceipts([run.preview],run.transfers,deposits),"offer preview and transfer");
        need([run,...(run.rejoin?[run.rejoin]:[])].every(s=>s.remainingPayment===0 &&
            s.received===t.result.count),"payment and result totals");
        const expected=offers.map(o=>({...o,uses:tradeMatches(o,t)?1:0}));
        need(sameOffers(savedOffers(run.beforeSave),expected) && sameOffers(savedOffers(run.afterSave),expected),
            "server offers before and after reload");
        need(run.restored.xp===t.xp && sameOffers(run.restored.rows,expected),"restored offers, uses and XP");
        if (!row.gaps.length) row.exchange={cost:t.cost,result:t.result,xp:t.xp,uses:1};
    } catch (error) {
        need(false,"market observations: "+error.message);
    }
    return row;
}
