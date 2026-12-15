import {readExhibit,exhibitCraft} from "./exhibit.mjs";
import {readComputer} from "./computer.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {prepareWorkbench,openWorkbench,useCraftedBlock} from "./workbench.mjs";
import {FeatureFailure} from "./feature_checks.mjs";
import {isDeepStrictEqual} from "node:util";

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
export function gridProgress(menu,grid,table,last,holding,trace=false) {
    if (!menu || !Number.isInteger(last) || !grid[last]) return false;
    const same=(stack,id)=>id ? stack?.id===id && stack.count===1 : !stack;
    if(!same(menu.carried,holding ? grid[last] : null)) return false;
    const cells=[],inputs=[],read=s=>s?[s.id,s.count]:null;
    for(let i=0;i<(table?9:4);i++){
        const dest=menu.slots.find(s=>!s.player && s.index===i+1);
        const filled=i<last || (i===last && !holding);
        if(!dest || !same(dest.stack,filled ? grid[i] : null)) return false;
        if(trace) cells.push(read(dest.stack));
        if(!grid[i]) continue;
        const source=menu.slots.find(s=>s.player && s.slot===i+(table?9:1));
        if(!source || !same(source.stack,i>last ? grid[i] : null)) return false;
        if(trace) inputs.push(read(source.stack));
    }
    return trace?[read(menu.carried),cells,inputs]:true;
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

// Gate the next move on the previous observation. The driver samples the
// cursor, every grid cell, every ingredient source and pointer release in
// one evaluation. It does not send a move or click on an unfinished grid.
export async function fillGrid({click,waitEv},moves,recipe,report,probe) {
    const {grid,table,output}=recipe;
    const trace=report.gridSteps=[];
    const record=state=>trace.push(state);
    let gate;
    for (const {from,to} of moves) {
        const step=holding=>({
            expression:"("+gridProgress+")("+probe+","+JSON.stringify(grid)+","+!!table+","+
                (to.index-1)+","+holding+",true)",
            what:(holding?"picking up":"depositing")+" ingredient for "+output+" slot "+to.index,
            record
        });
        await click(...from.point,from.index,"left",gate);
        await click(...to.point,to.index,"left",step(true));
        gate=step(false);
    }
    record(await waitEv(gate.expression,20000,gate.what));
    if (!validGridSteps(grid,trace,table)) throw Error("Incomplete ingredient transitions for "+output);
}

// Construct the expected sequence independently of the browser's slot
// reader. Each cell records [item,count] or null. Gaps stay in the grid.
export function validGridSteps(grid,trace,table) {
    if (!Array.isArray(grid) || !Array.isArray(trace) || !grid.some(Boolean)) return false;
    const stack=id=>id?[id,1]:null;
    const inputs=grid.filter(Boolean).map(stack);
    let k=0;
    const cells=Array(table?9:4).fill(null);
    for (const [j,id] of grid.entries()) {
        if (!id) continue;
        inputs[k++]=null;
        const matches=cursor=>isDeepStrictEqual(trace[(k-1)*2+(cursor?0:1)],[cursor,cells,inputs]);
        if (!matches(stack(id))) return false;
        cells[j]=stack(id);
        if (!matches(null)) return false;
    }
    return trace.length===2*k;
}

export async function supplyIngredients(driver,recipe,report) {
    const {grid,table,output,eat,place}=recipe;
    const commands=[],conditions=[];
    if (table) {
        commands.push("/item replace entity @s hotbar.8 with minecraft:air");
        if (eat || place) commands.push("/item replace entity @s hotbar.5 with minecraft:air");
    }
    for (const [i,id] of grid.entries()) {
        if (!id) continue;
        const slot=table ? "inventory."+i : "hotbar."+(i+1);
        commands.push("/item replace entity @s "+slot+" with "+id);
        conditions.push("items entity @s "+slot+" "+id);
    }
    const total="entity @s container.* "+output;
    // The condition transport accepts at most nine independent replies.
    // A full table needs a separate total. Never drop an ingredient.
    const combined=conditions.length<9;
    const start=Date.now();
    const replies=await driver.prepareRecipe(commands,combined?[...conditions,"items "+total]:conditions);
    const before=combined ? replies.pop() : undefined;
    report.ingredientChecks={conditions,replies,ms:Date.now()-start};
    if (replies.length!==conditions.length) throw Error("Missing ingredient checks");
    for (const [i,condition] of conditions.entries())
        if (!/\[CHAT\] Test passed\. Count: 1$/.test(replies[i]))
            throw Error("Expected one server ingredient for "+condition);
    if (combined) {
        report.beforeReply=before;
        const match=before?.match(/\[CHAT\] Test (failed|passed\. Count: ([1-9]\d*))$/);
        if (!match) throw Error("Missing initial output count for "+output);
        report.before=Number(match[2]||0);
    } else report.before=await driver.count(total);
}

export async function craftRecipes(driver,recipes,observations) {
    const {ev,ask,count,key,click,move,shot,waitEv,sleep,screen,inWorld} = driver;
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
        }
        await supplyIngredients(driver,recipe,report);
        if (table) await openWorkbench(driver,station,report);
        else {
            await key("e","KeyE",69);
            await waitEv(`/InventoryScreen/.test(${screen} || "")`,15000,"survival inventory");
        }
        const moves=await readyGrid(menu,sleep,grid,table);
        await fillGrid(driver,moves,recipe,report,probe);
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
