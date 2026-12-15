import {isDeepStrictEqual as same} from "node:util";
import {preparePlatform,selectedComponents} from "./menus.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {checkPlane,plane,planeAgrees} from "./area_tools.mjs";
import {readBindings,physicalKey} from "./key_trials.mjs";
import {travelLoaded} from "./visits.mjs";

const pick="minecraft:diamond_pickaxe",ore="minecraft:diamond_ore",stone="minecraft:stone",air="minecraft:air";
const damage="minecraft:damage",enchants="minecraft:enchantments";
const layout=[ore,air,ore,ore,ore,ore,stone,air,stone];

// One centre hit. The crosshair never points at the four other ore blocks.
// Compare a released key, an unenchanted pick, the combination and a
// second released-key control (a stuck toggle must fail).
export function veinTrials(spec) {
    if (!spec || typeof spec!=="object" || Array.isArray(spec) ||
        !Object.keys(spec).every(k=>k==="binding" || k==="enchantment") ||
        typeof spec.binding!=="string" || !/^[a-zA-Z0-9_.:/-]+$/.test(spec.binding) ||
        ("enchantment" in spec && (typeof spec.enchantment!=="string" ||
            !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(spec.enchantment)))) throw Error("Invalid vein test");
    const magic=!!spec.enchantment;
    return [[false,magic],...(magic?[[true,false]]:[]),[true,magic],[false,magic]].map(([held,enchanted])=>{
        const active=held && enchanted===magic;
        return {held,enchanted,expected:layout.map((id,i)=>i===4 || (id===ore && active) ? air : id),cost:active?5:1};
    });
}

export function keyState(name,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",opts="net/minecraft/client/Options";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const options=r.getField(client,mc,"options","L"+opts+";");
    const all=r.getField(options,opts,"keyMappings","[Lnet/minecraft/client/KeyMapping;");
    const rows=Array.from(all).filter(k=>String(r.invokeVirtual(k,"getName","()Ljava/lang/String;",[]))===name);
    return rows.length===1 ? !!r.invokeVirtual(rows[0],"isDown","()Z",[]) : null;
}

export function veinTool(spec,trial,used) {
    const enchant=trial.enchanted ? enchants+"={"+JSON.stringify(spec.enchantment)+":1}" : "";
    const components=[damage+"="+(used?trial.cost:0),...(enchant?[enchant]:[])];
    return pick+"["+components.join(",")+"]";
}

export function toolAgrees(record,spec,trial,used) {
    const stack=record?.client;
    return stack?.item===pick && stack.components?.[damage]===String(used?trial.cost:0) &&
        (!spec.enchantment || (stack.components?.[enchants]??"").includes(spec.enchantment)===trial.enchanted) &&
        record.server===true && record.tool===veinTool(spec,trial,used);
}

export function verifyVeinRow(row,cells,spec,trial,stock) {
    if (!row || row.held!==trial.held || row.enchanted!==trial.enchanted ||
        row.pressed!==trial.held || row.released!==false || row.hits!==1 ||
        row.hit?.face!=="NORTH" || !same(row.hit?.target,cells[4]) || row.survival!==true ||
        row.before!==stock || row.after!==stock+trial.cost || row.guardBefore!==true || row.guardAfter!==true ||
        !toolAgrees(row.newTool,spec,trial,false) || !toolAgrees(row.usedTool,spec,trial,true)) return false;
    return [[row.initial,layout],[row.mined,trial.expected]].every(([v,expected])=>
        v && !v.clientTimeout && same(v.expected,expected) && planeAgrees(v.blocks,expected,v.replies));
}

export async function mineVein(driver,spec,report) {
    const {chat,ask,sendCommands,ev,waitEv,sleep,shot,press,chord,count}=driver;
    const trials=veinTrials(spec);
    await preparePlatform(driver,report);
    const [x,y,z]=report.platform;
    const cells=report.cells=plane(report.platform,3);
    // Catch drops behind the wall. A detached ore remains outside the
    // search radius as a guard against removing every block of this type.
    const guard=report.guard=[x+3,y+1,z+3];
    const detached=async()=>{
        await waitForClient(guard,ore,waitEv,15000);
        return ask("block "+guard.join(" ")+" "+ore);
    };
    const stock=()=>count("entity @s container.* minecraft:diamond");
    await sendCommands([
        "/fill "+[x-3,y-1,z+4,x+3,y-1,z+5].join(" ")+" minecraft:smooth_stone",
        "/fill "+[x-2,y,z+4,x+2,y+3,z+4].join(" ")+" minecraft:glass",
        "/setblock "+guard.join(" ")+" "+ore
    ]);
    const bindings=report.bindings=await ev("("+readBindings+")()");
    const key=report.letter=physicalKey(bindings,spec.binding);
    const state="("+keyState+")("+JSON.stringify(spec.binding)+")";
    const tool="("+selectedComponents+")("+JSON.stringify([damage,enchants])+")";
    const results=report.trials=[];
    let total=report.initial=await stock();
    for (const [j,trial] of trials.entries()) {
        const label="vein-"+(j+1);
        const row={held:trial.held,enchanted:trial.enchanted,hits:0};
        results.push(row);
        await travelLoaded(driver,x,y,z,0);
        await sendCommands(cells.map((at,i)=>"/setblock "+at.join(" ")+" "+layout[i]));
        await checkPlane(driver,cells,layout,row.initial={});
        row.guardBefore=await detached();
        row.survival=await ask("entity @s[gamemode=survival]");
        row.before=await stock();
        if (!row.guardBefore || !row.survival || row.before!==total) throw Error("Incorrect mining setup");
        const checkTool=async used=>{
            const entry=row[used?"usedTool":"newTool"]={tool:veinTool(spec,trial,used)};
            entry.server=await ask("items entity @s weapon.mainhand "+entry.tool);
            if (!entry.server) throw Error("Server pickaxe mismatch at "+label);
            // Inventory packets may follow the command acknowledgement.
            for (let attempt=0;attempt<20;attempt++) {
                entry.client=await ev(tool);
                if (toolAgrees(entry,spec,trial,used)) return;
                await sleep(250);
            }
            throw Error("Client pickaxe mismatch at "+label);
        };
        await selectInput(driver,pick,veinTool(spec,trial,false).slice(pick.length));
        await checkTool(false);
        row.hit=await aim(driver,report.platform,0,0,cells[4]);
        if (row.hit.face!=="NORTH") throw Error("Wrong mining face");
        await chord(trial.held?[key]:[],async()=>{
            await waitEv(state+"==="+trial.held,10000,label+" key");
            await sleep(900);
            row.pressed=await ev(state);
            await shot(label+"-before");
            row.hits++;
            await press("left",()=>waitForClient(cells[4],air,waitEv,20000));
        });
        await waitEv(state+"===false",10000,label+" key release");
        row.released=await ev(state);
        await checkPlane(driver,cells,trial.expected,row.mined={});
        await sleep(700);
        await checkTool(true);
        row.guardAfter=await detached();
        await shot(label+"-after");
        await travelLoaded(driver,x,y,z+3,0);
        for (let n=0;n<16;n++) {
            await sleep(500);
            row.after=await stock();
            if (row.after>=total+trial.cost) break;
        }
        if (!verifyVeinRow(row,cells,spec,trial,total)) throw Error("Unconfirmed mining result "+label);
        total=row.after;
    }
}
