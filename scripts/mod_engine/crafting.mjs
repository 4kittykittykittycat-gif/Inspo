import {readExhibit,exhibitCraft} from "./exhibit.mjs";
import {readComputer} from "./computer.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {prepareWorkbench,openWorkbench,useCraftedBlock} from "./workbench.mjs";
import {FeatureFailure} from "./feature_checks.mjs";

export function readRecipes(data) {
    const id = value => typeof value === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
    if (!Array.isArray(data) || !data.length) throw Error("Expected a list of crafting tests");
    const safe = s => typeof s === "string" && /^[a-z0-9_]+$/.test(s);
    return data.map(recipe => {
        const {grid,output,count=1,eat=false,table=false,place=false,toggle,pair,computer,exhibit} = recipe;
        if (!id(output) || !Number.isInteger(count) || count <= 0 || count > 99 || typeof eat !== "boolean" ||
            typeof table !== "boolean" || typeof place !== "boolean" || (place && (!table || eat)) ||
            Object.keys(recipe).some(k=>!["grid","output","count","eat","table","place","toggle","pair","computer","exhibit"].includes(k)) ||
            !Array.isArray(grid) || grid.length < 1 || grid.length > (table ? 9 : 4) || !grid.some(id) ||
            !grid.every(i => i === null || id(i) && i !== output)) throw Error("Invalid crafting test for " + output);
        if (toggle !== undefined && (!place || !toggle || !safe(toggle.property) || !safe(toggle.before) ||
            !safe(toggle.after) || toggle.before===toggle.after || Object.keys(toggle).length!==3))
            throw Error("Invalid block toggle for " + output);
        if (pair !== undefined && (pair !== true || !place || count<2 || toggle))
            throw Error("Invalid block pair for "+output);
        if (computer!==undefined && (!place || toggle || pair || count!==1))
            throw Error("A terminal needs a single placed computer");
        if (exhibit!==undefined && (place || eat || count!==1 || exhibit?.item===output))
            throw Error("A display needs one crafted item and a separate wearable");
        return {grid,output,count,eat,...(exhibit!==undefined?{exhibit:readExhibit(exhibit)}:{}),...(table ? {table,place,toggle} : {}),...(pair ? {pair} : {}),
            ...(computer!==undefined ? {computer:readComputer(computer)} : {})};
    });
}

export function clickPlan(menu, grid, table=false) {
    if (menu.carried) throw Error("Cursor already occupied");
    const empty = index => menu.slots.find(s => !s.player && s.index === index && !s.stack);
    const size = table ? 9 : 4;
    for (let i=0;i<=size;i++) {
        if (!empty(i)) throw Error("Expected an empty crafting grid and result");
    }
    if (grid.length>size) throw Error("Grid does not fit menu");
    const moves = [];
    for (const [i,ingredient] of grid.entries()) {
        if (!ingredient) continue;
        const slot = table ? i+9 : i+1;
        const from = menu.slots.find(s => s.player && s.slot === slot);
        if (from?.stack?.id !== ingredient || from.stack.count !== 1)
            throw Error("Missing ingredient " + ingredient + " from inventory slot " + slot);
        moves.push({from,to:empty(i+1)});
    }
    return moves;
}

// Serialized into the page. Require every prior move, empty gaps and the
// expected cursor. A late packet or a missed click can undo a previous move.
export function gridProgress(menu,grid,table,last,holding) {
    if (!menu || !Number.isInteger(last) || !grid[last]) return false;
    const same=(stack,id)=>id ? stack?.id===id && stack.count===1 : !stack;
    if(!same(menu.carried,holding ? grid[last] : null)) return false;
    for(let i=0;i<(table?9:4);i++){
        const dest=menu.slots.find(s=>!s.player && s.index===i+1);
        const filled=i<last || (i===last && !holding);
        if(!dest || !same(dest.stack,filled ? grid[i] : null)) return false;
        if(!grid[i]) continue;
        const source=menu.slots.find(s=>s.player && s.slot===i+(table?9:1));
        if(!source || !same(source.stack,i>last ? grid[i] : null)) return false;
    }
    return true;
}

// A delivered inventory command may precede its menu packet. Only the
// sources can be pending. The cursor and full grid must still start empty.
export async function readyGrid(menu,sleep,grid,table) {
    const end=Date.now()+20000;
    for (let delay=25;;delay=Math.min(250,delay*2)) {
        const state=await menu();
        if (state?.slots && grid.every((id,i)=>!id ||
            state.slots.some(s=>s.player && s.slot===i+(table?9:1) && s.stack?.id===id && s.stack.count===1)))
            return clickPlan(state,grid,table);
        if (Date.now()>=end) throw Error("Timed out waiting for crafting ingredients");
        await sleep(delay);
    }
}

// Read-only polling. The result and destination clicks are each sent once.
export async function waitForStack(menu,sleep,dest,recipe) {
    const end = Date.now()+30000;
    do {
        const state = await menu();
        const slot = state.slots.find(s=>s.index===dest.index);
        if (!slot?.player || slot.slot!==dest.slot) throw Error("Crafting destination changed");
        const matches = stack=>stack.id===recipe.output && stack.count===recipe.count;
        if (slot.stack && !matches(slot.stack)) throw Error("Wrong crafted stack at destination");
        if (state.carried && !matches(state.carried)) throw Error("Unexpected crafting cursor");
        if (!state.carried && slot.stack) return slot.stack;
        await sleep(100);
    } while (Date.now()<end);
    throw Error("Crafted stack did not arrive in inventory");
}

export async function craftRecipes(driver,recipes,observations) {
    const {ev,chat,ask,count,key,click,move,shot,waitEv,sleep,screen,inWorld} = driver;
    const probe = `(${screenProbe})("slots")`;
    const menu = () => ev(probe);
    const clickSlot = slot=>click(...slot.point,slot.index);
    let station;
    for (const recipe of recipes) {
        const {grid,output,eat,table,place} = recipe;
        const report = {...recipe};
        observations.push(report);
        const sequence = observations.length;
        const total = () => count("entity @s container.* " + output);
        if (table) {
            station ||= await prepareWorkbench(driver,report);
            // Keep a free hand for opening the station and interacting with
            // the finished block. Supply no output items in setup.
            await chat("/item replace entity @s hotbar.8 with minecraft:air");
            if (eat || place) await chat("/item replace entity @s hotbar.5 with minecraft:air");
        }
        const commands=[],conditions=[];
        for (const [i,id] of grid.entries()) {
            if (!id) continue;
            const slot = table ? "inventory."+i : "hotbar."+(i+1);
            commands.push("/item replace entity @s " + slot + " with " + id);
            conditions.push("items entity @s " + slot + " " + id);
        }
        await driver.sendCommands(commands);
        const startQuery=Date.now();
        const replies=await driver.query(conditions);
        report.ingredientChecks={conditions,replies,ms:Date.now()-startQuery};
        for (const [i,condition] of conditions.entries())
            if (!/\[CHAT\] Test passed\. Count: 1$/.test(replies[i]))
                throw Error("Expected one server ingredient for "+condition);
        report.before = await total();
        if (table) await openWorkbench(driver,station,report);
        else {
            await key("e","KeyE",69);
            await waitEv(`/InventoryScreen/.test(${screen} || "")`,15000,"survival inventory");
        }
        const moves=await readyGrid(menu,sleep,grid,table);
        for (const {from,to} of moves) {
            const progress=`(${gridProgress})(${probe},${JSON.stringify(grid)},${!!table},${to.index-1},`;
            await clickSlot(from);
            await waitEv(progress+"true)",20000,"picking up ingredient for "+output+" slot "+to.index);
            await clickSlot(to);
            await waitEv(progress+"false)",20000,"depositing ingredient for "+output+" slot "+to.index);
        }
        const end = Date.now()+15000;
        let prepared, result;
        do {
            prepared = await menu();
            result = prepared.slots.find(s => s.index === 0 && !s.player);
            if (result?.stack?.id === output && result.stack.count === recipe.count) break;
            await sleep(150);
        } while (Date.now() < end);
        report.preview = result?.stack;
        if (result) {
            await move(...result.point);
            await waitEv(`!document.pointerLockElement && (${screenProbe})("pointer")===0`,
                15000,"result slot hover");
        }
        await shot("recipe-" + sequence);
        if (prepared.carried) throw Error("Cursor occupied after filling the grid for " + output);
        if (!gridProgress(prepared,grid,table,moves.at(-1).to.index-1,false))
            throw Error("Ingredient grid changed before crafting "+output);
        report.ingredients=prepared.slots.filter(s=>!s.player && s.index>0 && s.stack)
            .map(s=>({index:s.index,id:s.stack.id,count:s.stack.count}));
        if (result?.stack?.id !== output || result.stack.count !== recipe.count) {
            // Two installed recipes can have the same pattern. Never claim or
            // take the other output. Closing the empty-cursor menu returns the
            // ingredients, leaving the next recipe an independent test.
            report.error = "Expected " + recipe.count + " " + output + ", got " +
                (result?.stack ? result.stack.count + " " + result.stack.id : "no result");
            await key("Escape","Escape",27);
            await waitEv(inWorld,15000,"return without crafting");
            report.after = await total();
            if (report.after !== report.before) throw Error("Unexpected inventory change for " + output);
            continue;
        }
        const dest = prepared.slots.find(s => s.player && !s.stack &&
            (eat || place || recipe.exhibit ? s.slot === 5 : s.slot >= (table ? 18 : 9) && s.slot < 36));
        if (!dest) throw Error("No free destination for " + output);
        report.outputSlot = dest.slot;
        await clickSlot(result);
        await waitEv(`((s)=>s?.id===${JSON.stringify(output)}&&s.count===${recipe.count})((${probe}).carried)`,
            20000,"picking up "+output);
        await clickSlot(dest);
        report.received = await waitForStack(menu,sleep,dest,recipe);
        await shot("crafted-" + sequence);
        await key("Escape","Escape",27);
        await waitEv(inWorld,15000,"return from crafting");
        report.after = await total();
        if (report.after !== report.before + recipe.count) throw Error("Server count did not increase for " + output);
        if (recipe.exhibit) await exhibitCraft(driver,report,sequence,total);
        if (place) await useCraftedBlock(driver,station,report,sequence,total);
        if (eat) {
            await key("6","Digit6",54);
            await waitEv(`EaglerMods.getState().player.mainHand === ${JSON.stringify(output)}`,15000,"holding crafted food");
            if (!await ask("items entity @s weapon.mainhand " + output)) throw Error("Server hand differs before eating");
            await eatFood(driver,report,sequence,total);
            if (report.foodAfter <= report.foodBefore || report.remaining !== report.after-1)
                throw Error("Expected to consume one " + output + " and restore hunger");
            await key("1","Digit1",49);
        }
    }
    const failed = observations.filter(r=>r.error);
    if (failed.length) throw new FeatureFailure(failed.map(r=>r.error).join(", "));
}

// Start in survival, facing away from usable blocks. The first click after
// closing the inventory can be consumed by the browser grabbing the pointer.
// A fixed wall-clock delay may also be shorter than a full eating animation.
export async function eatFood(driver,report,sequence,total) {
    const {chat,waitEv,click,ev,sleep,shot,press} = driver;
    const hunger = "EaglerMods.getState().player.food";
    const held = `(() => {
        const {gameTime,player:p} = EaglerMods.getState();
        return {gameTime,item:p.mainHand,food:p.food,remaining:p.useItemRemainingTicks,
            using:p.isUsingItem,nutrition:p.mainHandFood?.nutrition,saturation:p.saturation};
    })()`;
    await chat("/tp @s ~ ~ ~ 0 -90");
    await waitEv("EaglerMods.getState().player.pitch < -85",15000,"looking up");
    await click(512,384);
    await sleep(350);
    await chat("/effect give @s minecraft:hunger 12 255 true");
    await waitEv(hunger + " <= 14",20000,"hunger before eating");
    await chat("/effect clear @s minecraft:hunger");
    await sleep(700);
    report.beforeUse = await ev(held);
    report.foodBefore = report.beforeUse.food;
    await shot("hungry-" + sequence);
    await press("right",async () => {
        const end = Date.now()+30000;
        do {
            await sleep(250);
            const current = await ev(held);
            if (current.using && !report.duringUse) {
                report.duringUse = current;
                await shot("eating-" + sequence);
            }
            if (current.food > report.foodBefore || current.item !== report.output) break;
        } while (Date.now()<end);
    });
    report.remaining = await total();
    report.afterUse = await ev(held);
    report.foodAfter = report.afterUse.food;
    await shot("ate-" + sequence);
}
