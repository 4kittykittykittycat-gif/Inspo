import {preparePlatform} from "./menus.mjs";
import {reopenWorld} from "./storage.mjs";
import {placementProbe} from "./travel.mjs";
import {aim,waitForClient} from "./workbench.mjs";

export function readUses(data) {
    if (!Array.isArray(data) || data.length < 1) throw Error("Expected a sequence of item uses");
    const id = value=>typeof value === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
    return data.map((step,index)=>{
        const {item,block,pitch=index===0 ? 60 : 48,consume=true,reload=false,state={}} = step;
        if (!id(item) || !id(block) || typeof consume !== "boolean" || typeof reload !== "boolean" ||
            !Number.isFinite(pitch) || pitch < 0 || pitch > 90 ||
            !state || typeof state !== "object" || Array.isArray(state) ||
            !Object.entries(state).every(([k,v])=>/^[a-z0-9_]+$/.test(k) &&
                typeof v === "string" && /^[a-z0-9_]+$/.test(v)) ||
            Object.keys(step).some(k=>!["item","block","pitch","consume","reload","state"].includes(k)))
            throw Error("Invalid item use at step " + (index+1));
        const properties = Object.entries(state).map(([k,v])=>k+"="+v);
        const predicate = block+(properties.length ? "[" + properties.join(",") + "]" : "");
        return {item,block,pitch,consume,reload,predicate};
    });
}

// Use items on one position in order. Command inputs are confined to setup
// and observation. A server block transition and survival costs are required.
export async function useSequence(driver,steps,report) {
    const {ask,chat,count,ev,inWorld,key,press,shot,sleep,waitEv,worldMs} = driver;
    await preparePlatform(driver,report);
    const [x,y,z] = report.platform;
    const at = report.at = [x,y,z+1];
    const is = id=>ask("block " + at.join(" ") + " " + id,worldMs);
    if (!await is("minecraft:air")) throw Error("Item use position is occupied");
    report.steps = [];
    for (const step of steps) {
        const {item,block,pitch,predicate,consume,reload} = step;
        const entry = {...step};
        report.steps.push(entry);
        const prefix = "use-" + report.steps.length;
        if (await is(predicate)) throw Error("Target already matches " + predicate);
        await chat("/item replace entity @s hotbar.6 with " + item);
        await key("7","Digit7",55);
        await waitEv(`((p)=>p.selectedHotbarSlot===6 && p.mainHand===${JSON.stringify(item)})(EaglerMods.getState().player)`,
            20000,"selecting " + item);
        if (!await ask("items entity @s weapon.mainhand " + item)) throw Error("Server hand mismatch");
        const total = ()=>count("entity @s container.* " + item);
        entry.before = await total();
        if (entry.before < 1) throw Error("Missing input stack");
        entry.aim = await aim(driver,report.platform,0,pitch,report.steps.length===1 ? [x,y-1,z+1] : at);
        await press("right",100);
        entry.confirmed = await is(predicate);
        if (!entry.confirmed) throw Error("No transition to " + predicate);
        entry.after = await total();
        if (entry.after !== entry.before - Number(consume)) throw Error("Item cost differs for " + item);
        if (!await ev(inWorld)) throw Error("Left gameplay after item use");
        const check = async label=>{
            await waitForClient(at,block,waitEv);
            const mesh = await waitEv(`((v)=>v.layers && v)((${placementProbe})(${at.join(",")}))`,
                45000,"render section for " + predicate);
            await sleep(1400);
            await shot(prefix+"-"+label);
            return mesh;
        };
        entry.render = await check("changed");
        if (reload) {
            await reopenWorld(driver,entry);
            entry.restored = await is(predicate);
            if (!entry.restored) throw Error("Lost " + predicate + " after rejoin");
            entry.reloadedRender = await check("restored");
        }
    }
}
