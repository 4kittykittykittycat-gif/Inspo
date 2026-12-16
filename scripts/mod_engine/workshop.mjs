// A recipe that changes an existing item and produces a separate output.
// Read-only probes observe the two actual menu clicks for each move.
import {preparePlatform,selectedComponents} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {portableEvidence,portableTransfer,readPortable} from "./portable.mjs";
import {reopenWorld} from "./storage.mjs";
import {aimAtShape,waitForClient} from "./workbench.mjs";

const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
const book="minecraft:book",result="minecraft:enchanted_book",block="minecraft:grindstone";
const levels=30;
export function readWorkshop(data) {
    const {grind,portable,...rest}=data||{};
    const {tool,enchantment,damage,cost,...extra}=grind||{};
    if (Object.keys(rest).length || Object.keys(extra).length || !id(tool) || !id(enchantment) ||
        [book,result,"minecraft:air"].includes(tool) || !Number.isSafeInteger(damage) || damage<1 ||
        damage>1000 || !Number.isSafeInteger(cost) || cost<1 || cost>levels)
        throw Error("Expected a damaged tool, enchantment and exact level cost");
    const spec={grind:{tool,enchantment,damage,cost}};
    if (portable!==undefined) {
        spec.portable=readPortable(portable);
        if ([portable.box,portable.item].some(id=>[tool,book,result].includes(id)))
            throw Error("Portable storage would share grinding inputs");
    }
    return spec;
}

// Return just the five relevant slots. Keep the cursor, levels and slot
// identity in the recording, including the empty slots at every step.
export function grindingView(menu) {
    const keys=["top","bottom","out","tool","book"];
    const row={levels:menu.levels,carried:menu.carried};
    const station=menu.slots.filter(s=>!s.player);
    if (station.length!==3) throw Error("Expected three grindstone slots");
    for (const [i,key] of keys.entries()) {
        const match=menu.slots.filter(s=>i<3 ? !s.player && s.index===i : s.player && s.slot===i+3);
        if (match.length!==1) throw Error("Missing or ambiguous grindstone slot "+key);
        row[key]=match[0];
    }
    return row;
}

// Executed by the browser while waiting and again on the recorded states.
export function grindingStep(r,spec,phase) {
    if (!r || !spec || !Number.isInteger(phase) || phase<0 || phase>4 || r.carried!==null ||
        r.levels!==30-(phase>=3?spec.cost:0)) return false;
    const keys=["top","bottom","out","tool","book"];
    if (new Set(keys.map(k=>r[k]?.index)).size!==5 || !keys.every((k,i)=>{
        const s=r[k];
        return s && Number.isInteger(s.index) && s.index>=0 && s.player===(i>=3) &&
            (i<3?s.index===i:s.slot===i+3);
    })) return false;
    const {tool,damage}=spec;
    const paper="minecraft:book",written="minecraft:enchanted_book";
    const expected=[
        [null,null,null,tool,paper],
        [tool,null,tool,null,paper],
        [tool,paper,written,null,null],
        [tool,null,null,null,written],
        [null,null,null,tool,written]
    ][phase];
    return keys.every((key,i)=>{
        const stack=r[key].stack,item=expected[i];
        if (item===null) return stack===null;
        return stack?.id===item && stack.count===1 && stack.damage===(item===tool ? damage : 0) &&
            (item!==tool || stack.enchanted===(phase<3 && key!=="out"));
    });
}

function toolSpec(s,enchanted) {
    return s.tool+"[minecraft:damage="+s.damage+",minecraft:enchantments="+
        (enchanted?JSON.stringify({[s.enchantment]:1}):"{}")+"]";
}
export function grindChecks(spec,at,paid) {
    const exact=result+"[minecraft:stored_enchantments="+JSON.stringify({[spec.enchantment]:1})+"]";
    return ["block "+at.join(" ")+" "+block,
        "entity @s[gamemode=survival,level="+(levels-(paid?spec.cost:0))+"]",
        "items entity @s hotbar.6 "+toolSpec(spec,!paid),
        "items entity @s hotbar.7 "+(paid?exact:book),
        "items entity @s container.* "+spec.tool,
        "items entity @s container.* "+book,
        "items entity @s container.* "+result];
}
export function grindReplies(lines,paid) {
    return Array.isArray(lines) && lines.length===7 && Array.from(lines).every((line,i)=>{
        const match=typeof line==="string" && line.match(/\[CHAT\] Test (failed|passed(?:\. Count: (\d+))?)$/);
        if (!match) return false;
        if (i===(paid?5:6)) return match[1]==="failed";
        return match[1]!=="failed" && (match[2]==="1" || i===0 && !match[2]);
    });
}
function finalInventory(spec,view) {
    const value=view?.components?.["minecraft:stored_enchantments"];
    // The server checks the exact component and level. Require a whole key in
    // the client component text, including when a holder wraps a resource key.
    return view?.item===result && typeof value==="string" &&
        !!value.match(/[a-z0-9_.-]+:[a-z0-9_./-]+/g)?.includes(spec.enchantment);
}
export function workshopEvidence(spec,r) {
    const s=spec.grind,g=r?.grind;
    if (!g || !Array.isArray(r.platform) || r.platform.length!==3 || !Array.from(r.platform).every(Number.isSafeInteger)) return false;
    const [x,y,z]=r.platform;
    const at=[x,y,z+1],same=a=>Array.isArray(a) && a.length===3 && at.every((v,i)=>a[i]===v);
    return same(g.at) && same(g.hit?.target) && typeof r.world==="string" && !!r.world.trim() &&
        g.screen==="GrindstoneScreen" && Array.isArray(g.steps) && g.steps.length===5 &&
        Array.from(g.steps).every((v,i)=>grindingStep(v,s,i)) && grindReplies(g.before,false) &&
        grindReplies(g.after,true) && finalInventory(s,g.held) && r.disconnected===true && r.reopened===true &&
        grindReplies(r.restored?.lines,true) && !!finalInventory(s,r.restored.held) &&
        (spec.portable ? portableEvidence(spec.portable,r.portable) : r.portable===undefined);
}

async function readBook({key,waitEv}) {
    await key("8","Digit8",56);
    const input="("+selectedComponents+")(['minecraft:stored_enchantments'])";
    return waitEv("((v)=>v?.item==='minecraft:enchanted_book'&&v.components['minecraft:stored_enchantments']&&v)("+input+")",
        20000,"held book with stored enchantments");
}
async function verifyInventory({query},spec,at,paid) {
    const lines=await query(grindChecks(spec,at,paid));
    if (!grindReplies(lines,paid))
        throw Error("Unexpected grindstone, levels or item counts "+lines.map(l=>l.split("[CHAT] ").pop()).join(", "));
    return lines;
}

async function grind(driver,platform,s,g) {
    const {ask,chat,click,ev,key,press,screen,shot,sleep,waitEv,inWorld}=driver;
    const [x,y,z]=platform;
    const at=g.at=[x,y,z+1];
    if (await ask("items entity @s hotbar.6 *") || await ask("items entity @s hotbar.7 *"))
        throw Error("Grinding inputs would replace other items");
    await chat("/setblock "+at.join(" ")+" "+block);
    await waitForClient(at,block,waitEv);
    await chat("/experience set @s "+levels+" levels");
    await chat("/item replace entity @s hotbar.6 with "+toolSpec(s,true));
    await chat("/item replace entity @s hotbar.7 with "+book);
    g.before=await verifyInventory(driver,s,at,false);
    await key("9","Digit9",57);
    g.hit=await aimAtShape(driver,platform,at);
    await press("right",80);
    await waitEv("("+screen+")==='GrindstoneScreen'",20000,"grindstone screen");
    const probe="("+screenProbe+")";
    g.screen=(await ev(probe+"('summary')")).name;
    const menu="("+grindingView+")("+probe+"('service'))";
    g.steps=[];
    const step=async i=>{
        try {
            const until="(m=>("+grindingStep+")(m,"+JSON.stringify(s)+","+i+") && m)("+menu+")";
            const state=await waitEv(until,20000,"grindstone transition "+i);
            g.steps.push(state);
            return state;
        } catch (e) {
            g.unexpected=await ev(menu);
            throw e;
        }
    };
    const move=async (from,to,i)=>{
        if (!from.stack || to.stack) throw Error("Invalid item transfer");
        await click(...from.point,from.index);
        await waitEv("((v)=>v?.id==="+JSON.stringify(from.stack.id)+"&&v.count===1)(("+menu+").carried)",
            15000,"holding "+from.stack.id);
        await click(...to.point,to.index);
        return step(i);
    };
    await sleep(300);
    const first=await step(0);
    const control=await move(first.tool,first.top,1);
    await shot("grind-control");
    const ready=await move(control.book,control.bottom,2);
    await shot("grind-transfer");
    const taken=await move(ready.out,ready.book,3);
    await shot("grind-paid");
    await move(taken.top,taken.tool,4);
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"grindstone closed");
    g.after=await verifyInventory(driver,s,at,true);
    g.held=await readBook(driver);
}

export async function runWorkshop(driver,spec,r) {
    await preparePlatform({...driver,saveFloor:212},r);
    await grind(driver,r.platform,spec.grind,r.grind={});
    if (spec.portable) await portableTransfer(driver,spec.portable,r.portable={},false);
    await reopenWorld({...driver,shot:s=>driver.shot("workshop-"+s)},r);
    const restored=r.restored={};
    restored.lines=await verifyInventory(driver,spec.grind,r.grind.at,true);
    restored.held=await readBook(driver);
    if (spec.portable) await portableTransfer(driver,spec.portable,r.portable,true);
    if (!workshopEvidence(spec,r)) throw Error("Incomplete grinding evidence");
}
