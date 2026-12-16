import {entityProbe,validateAnimal} from "./animals.mjs";
import {preparePlatform} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {withdrawStation} from "./stations.mjs";
import {reopenWorld} from "./storage.mjs";
import {waitForTicking} from "./placement.mjs";
import {aim,aimAtShape,selectInput,waitForClient} from "./workbench.mjs";

const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const name=s=>typeof s==="string" && /^[A-Za-z_$][\w$]*$/.test(s);
const stack=s=>s && id(s.id) && Number.isInteger(s.count) && s.count>0 && s.count<=64 &&
    Object.keys(s).length===2;
const same=(a,b)=>a?.id===b?.id && a?.count===b?.count;

export function readMarket({job,profession,offers,post,refresh,named,...rest}) {
    if (!id(job) || !id(profession) || profession==="minecraft:none" || Object.keys(rest).length ||
        !Array.isArray(offers) || !offers.length || !offers.every(row=>row &&
            stack(row.cost) && stack(row.result) && row.cost.id!==row.result.id &&
            Number.isInteger(row.xp) && row.xp>0 && row.xp<10 && Object.keys(row).length===3))
        throw Error("Invalid profession or novice offer");
    if (post!==undefined && (!post || !id(post.block) || !name(post.screen) ||
            post.block===job || Object.keys(post).length!==2)) throw Error("Invalid trading station");
    if (refresh!==undefined && !name(refresh)) throw Error("Invalid refresh button");
    if (named!==undefined && named!==true) throw Error("Invalid merchant name requirement");
    return {job,profession,offers,post,refresh,...(named?{named}:{})};
}

export function tradeMatches(actual,expected,uses=0) {
    return !!actual && actual.uses===uses && actual.xp===expected.xp &&
        !actual.extra && same(actual.cost,expected.cost) && same(actual.result,expected.result);
}

export function noviceOffers(menu,cases) {
    if (!menu?.rows?.length || menu.xp!==0 ||
        !menu.rows.every(row=>cases.some(c=>tradeMatches(row,c)))) throw Error("Unexpected novice trades");
    return menu.rows;
}

// Both lists have already passed noviceOffers. Two offers may swap
// places on a real reroll. Only trade a newly available exchange.
export function newExchange(before,after) {
    return after.find(next=>!before.some(prev=>same(prev.cost,next.cost) && same(prev.result,next.result)));
}

// Opening a different merchant can reorder the offers. Select by identity
// in the newly opened menu and let the game's button send the selection.
export function tradeButton(menu,widgets,selected) {
    const index=menu.rows.findIndex(row=>tradeMatches(row,selected));
    if (index<0) throw Error("Trade missing on reopening");
    const visible=widgets.buttons.filter(b=>b.offerIndex===index && b.active);
    if (visible.length!==1) throw Error("Expected one active button for offer "+index);
    return visible[0];
}

export function tradePreview(menu,row) {
    if (!menu || menu.carried) return null;
    const slots=menu.slots.filter(s=>!s.player);
    const payment=slots.find(s=>s.index===0),extra=slots.find(s=>s.index===1);
    const out=slots.find(s=>s.index===2);
    if (!payment || !extra || !out || extra.stack || !payment.stack || !out.stack ||
        payment.stack.id!==row.cost.id || payment.stack.count!==row.cost.count ||
        out.stack.id!==row.result.id || out.stack.count!==row.result.count) return null;
    return {index:out.index,...out.stack};
}

export function entityInteractions(lines,uuid) {
    const events=[];
    for (const line of lines) {
        const m=line.match(/WEBCRAFT_INTERACT (client|server) (\S+) (\d+) MAIN_HAND minecraft:villager (\S+)$/);
        if (m && m[4]===uuid && (m[1]==="server")===line.includes("{W}"))
            events.push({side:m[1],dimension:m[2],tick:Number(m[3]),uuid:m[4]});
    }
    return events;
}

// Inventory can arrive before the worker has loaded any entities. Wait
// for the player's chunk and the actual rendered merchant before asking
// the server about that UUID. The stall may be in an adjacent chunk.
export async function rejoinMerchant(driver,report,view,waitTicking) {
    const [x,y,z]=report.platform;
    const restored=report.rejoin={};
    if (waitTicking) restored.active=await waitForTicking(driver,x,z,driver.log.length);
    restored.mob=await driver.waitEv(view,driver.worldMs,"saved merchant in render list");
    validateAnimal(restored.mob,report.first);
    restored.loaded=await driver.ask(`loaded ${x} ${y} ${z+2}`);
    if (!restored.loaded) throw Error("Merchant stall chunk not loaded");
    restored.present=await driver.ask("entity "+report.first.uuid);
    if (!restored.present) throw Error("Server missing restored villager");
    return restored;
}

export async function paymentSlot(ask) {
    for (let i=1;i<=5;i++) {
        const slot="hotbar."+i;
        if (!await ask("items entity @s "+slot+" *")) return slot;
    }
    throw Error("No empty payment slot");
}

export function merchantName(mob) {
    const s=mob?.name;
    if (typeof s!=="string" || !s.trim() || s.length>128 || /[\x00-\x1f\x7f]/.test(s))
        throw Error("Missing or invalid custom merchant name");
    return s;
}

export async function checkMarket(driver,spec,report,waitTicking=false) {
    const {chat,ask,count,ev,inWorld,key,press,click,screen,shot,sleep,waitEv,worldMs}=driver;
    const read=mode=>"("+screenProbe+")("+JSON.stringify(mode)+")";
    const slots=read("station");
    const villager="minecraft:villager";
    const close=async()=>{
        await key("Escape","Escape",27);
        await waitEv(inWorld,30000,"closing trade screen");
    };
    const emptyHand=async()=>{
        await key("9","Digit9",57);
        await waitEv("EaglerMods.getState().player.selectedHotbarSlot===8",20000,"selecting empty hand");
        if (await ask("items entity @s weapon.mainhand *")) throw Error("Occupied trading hand");
    };
    const open=async(name,mob)=>{
        const mark=driver.log.length;
        const interaction={name};
        (report.uses??=[]).push(interaction);
        await press("right",110);
        try {
            await waitEv("!!"+screen,30000,"opening market");
        } catch (error) {
            if (mob && await ev(inWorld)) {
                // Serializing a villager only writes Offers when the list
                // already exists. Never call getOffers on the server here.
                interaction.saved=await ask("data entity "+mob.uuid+" Offers");
                if (interaction.saved) {
                    await chat("/data get entity "+mob.uuid+" Offers");
                    const at=await driver.waitLog(/\[CHAT\].*has the following entity data:/,30000,
                        "server trade data",mark);
                    interaction.data=driver.log[at];
                }
            }
            throw error;
        } finally {
            if (mob) interaction.events=entityInteractions(driver.log.slice(mark),mob.uuid);
        }
        const info=await ev(read("summary"));
        if (info?.name!==name) throw Error("Expected "+name+", got "+info?.name);
        await waitEv("!document.pointerLockElement",15000,"pointer release for trade");
        const menu=await waitEv(read("offers"),30000,"merchant offers");
        return {...menu,name};
    };
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    const at=[x,y,z+1],center=[x+.5,y,z+2.5];
    const view="("+entityProbe+")("+JSON.stringify(villager)+","+JSON.stringify(center)+")";
    const region="type="+villager+",x="+center[0]+",y="+y+",z="+center[2]+",distance=..0.8";
    const profession=(id,xp)=>"entity @e["+region+",nbt={VillagerData:{profession:"+JSON.stringify(id)+
        ",level:1}"+(xp===undefined?"":",Xp:"+xp)+"}]";
    // Confine one villager within reach of the job block. The top of
    // the stall stops jumping while leaving a gap at the player's eyes.
    await chat("/time set 2500");
    await chat(`/fill ${x-1} ${y} ${z+2} ${x+1} ${y+2} ${z+3} minecraft:glass`);
    await chat(`/fill ${x} ${y} ${z+2} ${x} ${y+1} ${z+2} minecraft:air`);
    await chat(`/fill ${x} ${y+1} ${z+1} ${x} ${y+2} ${z+1} minecraft:glass`);
    if (await ask("entity @e["+region+"]")) throw Error("Occupied stall");
    await chat("/summon "+villager+" "+center.join(" ")+
        ' {VillagerData:{type:"minecraft:plains",profession:"minecraft:none",level:1},PersistenceRequired:1b}');
    if (!await ask(profession("minecraft:none"))) throw Error("Missing unemployed villager");
    report.first=await waitEv(view,30000,"villager in render list");
    validateAnimal(report.first);
    const place=async(block,pos,yaw)=>{
        await selectInput(driver,block);
        const hit=await aim(driver,report.platform,yaw,60,[pos[0],y-1,pos[2]]);
        if (hit.face!=="UP") throw Error("Missed market floor");
        await press("right",110);
        if (!await ask("block "+pos.join(" ")+" "+block) || await ask("items entity @s weapon.mainhand *"))
            throw Error("Failed survival placement "+block);
        await waitForClient(pos,block,waitEv);
        return {block,pos,hit};
    };
    report.job=await place(spec.job,at,0);
    await chat(`/setblock ${x} ${y+1} ${z+1} minecraft:air`);
    for (let i=0;!await ask(profession(spec.profession));i++) {
        if (i>=45) throw Error("No villager acquired "+spec.profession);
        await sleep(500);
    }
    const direct=async()=>{
        await emptyHand();
        await chat(`/tp @s ${x+.5} ${y} ${z+.5} 0 4`);
        if (!await ask(`entity @s[x=${x+.5},y=${y},z=${z+.5},distance=..0.25]`))
            throw Error("Trading position not confirmed");
        const mob=await waitEv("((v)=>v?.targeted&&v)("+view+")",20000,"targeting the villager");
        validateAnimal(mob,report.first);
        return {...await open("MerchantScreen",mob),mob};
    };
    const named=async previous=>{
        const mob=await waitEv("((v)=>v?.name&&v)("+view+")",15000,"custom villager name");
        validateAnimal(mob,report.first,previous?.name);
        const name=merchantName(mob);
        const selector="entity @e["+region+",name="+JSON.stringify(name)+"]";
        const server=await ask(selector);
        if (!server) throw Error("Server did not confirm the merchant name");
        return {mob,name,selector,server};
    };
    report.direct=await direct();
    const trades=noviceOffers(report.direct,spec.offers);
    let selected=trades[0];
    await shot("market-direct");
    if (spec.refresh) {
        const button=await waitEv("((v)=>v?.buttons.find(b=>b.active&&b.name==="+
            JSON.stringify(spec.refresh)+"))("+read("widgets")+")",15000,"refresh button");
        report.refresh={button,attempts:[]};
        // A random reroll can legitimately return the same offers.
        for (let n=0;n<4;n++) {
            await click(...button.point);
            await sleep(2000);
            const updated=await ev(read("offers"));
            report.refresh.attempts.push(updated);
            const next=noviceOffers(updated,spec.offers);
            selected=newExchange(trades,next);
            if (selected) break;
        }
        if (!selected) throw Error("No new exchange after four refreshes");
        await shot("market-refreshed");
    }
    await close();
    if (spec.named) report.named=await named();
    report.selected=selected;
    const {cost,result}=selected;
    // Villagers can reset uses at their workstation during the working
    // day. Test persistence outside work hours and record the actual
    // serialized offers on both sides of the save boundary.
    await chat("/time set 13000");
    const used=async()=>{
        const mark=driver.log.length;
        const owner="entity "+report.first.uuid+" Offers";
        if (!await ask("data "+owner)) throw Error("Merchant no longer has offers");
        await chat("/data get "+owner);
        const at=await driver.waitLog(/\[CHAT\].*has the following entity data:/,30000,
            "saved merchant offers",mark);
        const line=driver.log[at];
        const path=".Recipes[{uses:1,buy:{id:"+JSON.stringify(cost.id)+"},sell:{id:"+
            JSON.stringify(result.id)+"}}]";
        return {line,matched:await ask("data "+owner+path)};
    };
    const total=item=>count("entity @s container.* "+item.id);
    if (await total(cost) || await total(result)) throw Error("Trade needs unused inventory items");
    report.paymentSlot=await paymentSlot(ask);
    await chat("/item replace entity @s "+report.paymentSlot+" with "+cost.id+" "+cost.count);
    if (await total(cost)!==cost.count) throw Error("Wrong payment count");
    if (spec.post) {
        const pos=[x+1,y,z];
        report.post=await place(spec.post.block,pos,-90);
        await emptyHand();
        report.post.target=await aimAtShape(driver,report.platform,pos);
        report.opened=await open(spec.post.screen);
    } else report.opened=await direct();
    await shot("market-open");
    const before=report.beforeSelection=await ev(slots);
    if (before.carried || before.slots.some(s=>!s.player && s.stack) ||
            before.slots.filter(s=>s.player && same(s.stack,cost)).length!==1)
        throw Error("Expected one exact payment in inventory and an empty merchant menu");
    report.buttons=(await ev(read("widgets"))).buttons;
    const button=report.button=tradeButton(report.opened,{buttons:report.buttons},selected);
    await click(...button.point);
    const output=report.preview=await waitEv("("+tradePreview+")("+slots+","+JSON.stringify(selected)+")",
        30000,"trade preview");
    await shot("market-preview");
    await withdrawStation(driver,slots,output,report.transfers=[]);
    await shot("market-taken");
    await close();
    report.remainingPayment=await total(cost);
    report.received=await total(result);
    if (report.remainingPayment!==0 || report.received!==result.count || !await ask(profession(spec.profession,selected.xp)))
        throw Error("Server trade quantities or experience disagree");
    report.beforeSave=await used();
    await reopenWorld(driver,report);
    const rejoined=await rejoinMerchant(driver,report,view,waitTicking);
    if (spec.named) rejoined.named=await named(report.named);
    rejoined.remainingPayment=await total(cost);
    rejoined.received=await total(result);
    rejoined.professionAndXp=await ask(profession(spec.profession,selected.xp));
    if (rejoined.remainingPayment!==0 || rejoined.received!==result.count || !rejoined.professionAndXp)
        throw Error("Server lost the trade on reload");
    report.afterSave=await used();
    report.restored=await direct();
    if (!report.beforeSave.matched || !report.afterSave.matched)
        throw Error("Expected one server use of the selected offer before and after rejoining");
    if (!report.restored.rows.some(row=>tradeMatches(row,selected,1)) || report.restored.xp!==selected.xp)
        throw Error("Trade usage or villager experience changed after rejoining");
    await shot("market-restored");
    await close();
}
