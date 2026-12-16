import {screenProbe} from "./screen_probe.mjs";

const widget=s=>typeof s==="string" && /^[\w$]+$/.test(s);
const id=s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);

// A paid service modifies the original item in its own slot. Only
// immutable case data defines the expected enchantment and repair cost.
export function readService(spec,inputs) {
    const {repair,enchant,...rest}=spec||{};
    if (inputs.length!==1 || inputs[0].count!==1 || Object.keys(rest).length ||
            (!repair && !enchant) || !!inputs[0].damage!==!!repair)
        throw Error("Expected a single item for a paid service");
    if (repair!==undefined && (!repair || !widget(repair.button) ||
            !Number.isSafeInteger(repair.levels) || repair.levels<1 || repair.levels>30 ||
            Object.keys(repair).length!==2)) throw Error("Expected repair button and cost");
    if (enchant!==undefined && (!enchant || !widget(enchant.add) || !widget(enchant.button) ||
            enchant.add===enchant.button || !id(enchant.id) || typeof enchant.search!=="string" ||
            !/^[A-Za-z][A-Za-z '()-]{0,39}$/.test(enchant.search) || Object.keys(enchant).length!==4))
        throw Error("Expected a searchable enchantment and two distinct buttons");
    return {repair,enchant};
}

// Use an exact component predicate on the final server slot. A glint
// cannot distinguish the chosen enchantment from any other enchantment.
export function serviceComponents({enchant}) {
    const parts=["minecraft:damage=0"];
    if (enchant) parts.push("minecraft:enchantments={"+JSON.stringify(enchant.id)+":1}");
    return "["+parts.join(",")+"]";
}

export function serviceButton(controls,name) {
    const active=controls?.buttons?.filter(b=>b.active && b.name===name) || [];
    if (active.length>1) throw Error("Ambiguous service control "+name);
    return active[0] || null;
}

export function serviceOutput(menu,input,enchanted) {
    if (!menu || menu.carried) return null;
    const filled=menu.slots.filter(s=>!s.player && s.stack);
    if (filled.length!==1) return null;
    const [{index,stack}]=filled;
    if (index!==input.index || stack.id!==input.item || stack.count!==1 ||
            stack.damage!==0 || stack.enchanted!==enchanted) return null;
    return [{index,...stack}];
}

export async function payForService(driver,s,prefix,slots) {
    const {click,ev,shot,sleep,typeText,waitEv}=driver;
    const {repair,enchant}=s.service;
    const [input]=s.inputs;
    const view="("+screenProbe+")('actions')";
    const level="("+slots+").levels";
    const report=s.payment={before:await ev(level)};
    if (s.loaded[0].enchanted!==false || !Number.isSafeInteger(report.before) || report.before<1)
        throw Error("Expected unenchanted input and player levels");
    const press=async name=>{
        const control=await waitEv("("+serviceButton+")("+view+","+JSON.stringify(name)+")",15000,
            "active service control "+name);
        await click(...control.point);
        return control;
    };
    const result=async enchanted=>waitEv("("+serviceOutput+")("+slots+","+JSON.stringify(input)+
        ","+enchanted+")",30000,"paid service output");
    const previous=async n=>waitEv("((v)=>Number.isSafeInteger(v)&&v>=0&&v<"+n+"&&({level:v}))("+level+")",
        30000,"service level cost");
    let remaining=report.before;
    if (repair) {
        report.repair=await press(repair.button);
        report.repaired=await result(false);
        report.afterRepair=(await previous(remaining)).level;
        if (remaining-report.afterRepair!==repair.levels) throw Error("Wrong repair cost");
        remaining=report.afterRepair;
        await shot(prefix+"-repaired");
    }
    if (enchant) {
        const fields=report.fields=(await ev(view)).inputs;
        if (fields.length!==1 || !fields[0].active || fields[0].value)
            throw Error("Expected one empty station search field");
        await click(...fields[0].point);
        await typeText(enchant.search);
        await waitEv("("+view+").inputs[0].value==="+JSON.stringify(enchant.search),15000,"enchantment filter");
        await sleep(500);
        report.filtered=await ev(view);
        await shot(prefix+"-filtered");
        report.add=await press(enchant.add);
        report.enchant=await press(enchant.button);
        report.enchanted=await result(true);
        report.afterEnchant=(await previous(remaining)).level;
        remaining=report.afterEnchant;
        await shot(prefix+"-enchanted");
    }
    report.remaining=remaining;
    return report.enchanted||report.repaired;
}
