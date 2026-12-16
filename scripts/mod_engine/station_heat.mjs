// Persist all inputs in a cold station before supplying heat from below.
// The live menu and the server's serialized item slots are separate witnesses.
import {queryResults,validateQueries} from "./feature_checks.mjs";
import {waitForClient} from "./workbench.mjs";

const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v) && v!=="minecraft:air";
const stages=["loaded","restored","cooked","collected"];
const floor=([x,y,z])=>[x,y-1,z];

export function heatedStation(station,spec) {
    const {source,output,...rest}=spec||{};
    const {index,item,count=1,...extra}=output||{};
    const slots=[...station.inputs.map(s=>s.index),index];
    if (!id(source) || !id(item) || Object.keys(rest).length || Object.keys(extra).length ||
        !Number.isInteger(count) || count<1 || count>64 ||
        !slots.every(s=>Number.isInteger(s) && s>=0 && s<=127) || new Set(slots).size!==slots.length ||
        station.inputs.some(s=>s.item===item || s.damage))
        throw Error("Expected separate undamaged input slots, heat source and distinct output");
    const s={...station,heat:{source,output:{index,item,count}}};
    for (const stage of stages) validateQueries(heatQueries({...s,at:[-29999984,-63,-29999984]},stage).checks);
    return s;
}

export function heatQueries(s,stage) {
    if (!stages.includes(stage)) throw Error("Unknown heating phase");
    const {at,block,inputs,heat:{source,output}}=s;
    const checks=[],counts=[];
    const add=(condition,n)=>{checks.push(condition);counts.push(n);};
    const heated=stage==="cooked" || stage==="collected";
    const inPot=heated ? stage==="cooked"?[output]:[] : inputs;
    const where=at.join(" "),station="block "+where+" "+block;
    add("entity @s[gamemode=survival]",1);
    add("block "+floor(at).join(" ")+" "+source,heated);
    add(station,true);
    for (const {index,item,count} of inPot) {
        const stack="{Slot:"+index+"b,id:"+JSON.stringify(item)+",count:"+count+"}";
        add(station+"{Inventory:{Items:["+stack+"]}}",true);
    }
    // Block predicates use subset matching. Reject an additional stack,
    // including one in an unexpected slot, even if all required stacks match.
    add("data block "+where+" Inventory.Items["+inPot.length+"]",false);
    for (const id of new Set(inputs.map(s=>s.item))) add("items entity @s container.* "+id,0);
    add("items entity @s container.* "+output.item,stage==="collected"?output.count:0);
    return {checks,counts};
}

export async function checkHeat(driver,s,stage) {
    const plan=heatQueries(s,stage);
    const record=(s.heating??={})[stage]={checks:plan.checks,replies:await driver.query(plan.checks)};
    if (!queryResults(record,plan)) throw Error("Station accounting differs at "+stage);
}

export async function supplyHeat(driver,s) {
    const at=floor(s.at),block=s.heat.source;
    await driver.chat("/setblock "+at.join(" ")+" "+block);
    await waitForClient(at,block,driver.waitEv);
}

export function heatEvidence(s) {
    return stages.every(k=>queryResults(s.heating?.[k],heatQueries(s,k)));
}

// Container can retain the serving vessel template after withdrawal.
// Only an empty serialized inventory agrees with the empty menu and
// negative server check for Inventory.Items[0].
export function emptyInventory(data) {
    return typeof data==="string" && data.startsWith("{") && data.endsWith("}") &&
        (data.match(/[{,]\s*Inventory:/g)||[]).length===1 &&
        /[{,]\s*Inventory:\s*\{\s*(?:Items:\s*\[\s*\])?\s*\}\s*[,}]/.test(data);
}
