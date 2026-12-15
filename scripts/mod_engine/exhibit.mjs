import {entityProbe,lookAt,validateAnimal} from "./animals.mjs";
import {preparePlatform} from "./menus.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,alignCamera,selectInput} from "./workbench.mjs";

export function readExhibit(spec) {
    const id=v=>typeof v==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(v);
    if (!spec || Object.keys(spec).length!==3 || !id(spec.type) || !id(spec.item) ||
            typeof spec.field!=="string" || !/^[a-zA-Z_][a-zA-Z0-9_]{0,63}$/.test(spec.field))
        throw Error("Invalid equipment display case");
    return spec;
}

export const exhibitPhases=["placed","equipped","restored","retrieved"];

export function exhibitEvidence(recipe,r) {
    try {
        const spec=readExhibit(recipe.exhibit);
        if (recipe.outputSlot!==5 || recipe.count!==1 || recipe.before!==0 || recipe.after!==1 ||
                !Array.isArray(r?.platform) || r.platform.length!==3 || !r.platform.every(Number.isInteger) ||
                r.hand!==true || r.absent!==true || r.afterPlacement!==0 || r.beforeEquip!==1 ||
                r.disconnected!==true || !r.world || r.reopened!==true ||
                r.emptyHand!==true || r.returned!==true) return false;
        const [x,y,z]=r.platform;
        if (r.hit?.target?.join(",")!==[x,y-1,z+2].join(",")) return false;
        for (const name of exhibitPhases) {
            const row=r[name], mob=row.mob;
            validateAnimal(mob,r.placed.mob);
            if (mob.id!==spec.type || mob.targeted!==true || !Array.isArray(mob.position) || mob.position.length!==3 ||
                    !mob.position.every(Number.isFinite) ||
                    Math.hypot(mob.position[0]-x-.5,mob.position[1]-y,mob.position[2]-z-2.5)>.15 ||
                    row.server!==true || row.survival!==true) return false;
            const worn=name==="equipped" || name==="restored";
            if (row.saved!==worn || row.inventory!==(name==="retrieved"?1:0) ||
                    (worn ? mob.head?.id!==spec.item || mob.head.count!==1 : mob.head!==null)) return false;
        }
        return true;
    } catch { return false; }
}

// The display is the single crafted output in slot 5. Only the wearable
// item is supplied by a command. Placement and both transfers use clicks.
export async function exhibitCraft(driver,recipe,i,total) {
    const {ask,count,ev,key,press,shot,sleep,waitEv}=driver;
    const {type,item,field}=recipe.exhibit;
    if (recipe.outputSlot!==5 || recipe.before!==0 || recipe.after!==1)
        throw Error("Expected a single crafted display");
    const r=recipe.showcase={}, label="exhibit-"+i+"-";
    await preparePlatform(driver,r);
    const [x,y,z]=r.platform, center=[x+.5,y,z+2.5],player=[x+.5,y,z+.5];
    const inspect="("+entityProbe+")("+JSON.stringify(type)+","+JSON.stringify(center)+",undefined,false,false,undefined,true)";
    const held=()=>count("entity @s container.* "+item);
    r.absent=!await ev(inspect) && !await ask("entity @e[type="+type+",distance=..5]") && await held()===0;
    if (!r.absent) throw Error("Display area or wearable inventory was not empty");
    await key("6","Digit6",54);
    await waitEv("EaglerMods.getState().player.mainHand==="+JSON.stringify(recipe.output),10000,"holding crafted display");
    r.hand=await ask("items entity @s weapon.mainhand "+recipe.output);
    if (!r.hand) throw Error("Missing crafted display in hand");
    r.hit=await aim(driver,r.platform,0,39,[x,y-1,z+2]);
    await press("right",80);
    const spawned=await waitEv(inspect,30000,"display spawn");
    validateAnimal(spawned);
    r.afterPlacement=await total();
    if (r.afterPlacement!==0) throw Error("Crafted display was not consumed");
    const observe=async name=>{
        const row=r[name]={};
        const equipped=name==="equipped" || name==="restored";
        const near=await waitEv(inspect,30000,"display in client world");
        validateAnimal(near,spawned);
        await alignCamera(driver,r.platform,...lookAt(player,near));
        const condition=equipped?"p.head?.id==="+JSON.stringify(item)+"&&p.head.count===1":"p.head===null";
        row.mob=await waitEv("((p)=>p?.targeted&&"+condition+"&&p)("+inspect+")",20000,"display state "+name);
        validateAnimal(row.mob,spawned);
        row.server=await ask("entity "+spawned.uuid);
        row.survival=await ask("entity @s[gamemode=survival]");
        row.saved=await ask("data entity "+spawned.uuid+" "+field+'[{id:"'+item+'"}]');
        row.inventory=await held();
        if (!row.server || !row.survival || row.saved!==equipped || row.inventory!==(name==="retrieved"?1:0))
            throw Error("Server equipment or player inventory mismatch at "+name);
        await sleep(400);
        await shot(label+name);
    };
    await observe("placed");
    await selectInput(driver,item);
    r.beforeEquip=await held();
    if (r.beforeEquip!==1) throw Error("Expected one wearable");
    await press("right",80);
    await observe("equipped");
    await reopenWorld({...driver,shot:s=>shot(label+s)},r);
    await observe("restored");
    await key("7","Digit7",55);
    r.emptyHand=!await ask("items entity @s weapon.mainhand *");
    if (!r.emptyHand) throw Error("Expected empty hand before retrieving wearable");
    await press("right",80);
    await observe("retrieved");
    r.returned=await ask("items entity @s weapon.mainhand "+item);
    if (!exhibitEvidence(recipe,r)) throw Error("Incomplete display transfer evidence");
    await key("1","Digit1",49);
}
