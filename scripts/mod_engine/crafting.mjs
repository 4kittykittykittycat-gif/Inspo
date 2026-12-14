import {screenProbe} from "./screen_probe.mjs";

export function readRecipes(data) {
    const id = value => typeof value === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(value);
    if (!Array.isArray(data) || !data.length) throw Error("Expected a list of crafting tests");
    return data.map(({grid,output,count=1,eat=false}) => {
        if (!id(output) || !Number.isInteger(count) || count <= 0 || count > 99 || typeof eat !== "boolean" ||
            !Array.isArray(grid) || grid.length < 1 || grid.length > 4 || !grid.some(id) ||
            !grid.every(i => i === null || id(i) && i !== output)) throw Error("Invalid 2x2 crafting test for " + output);
        return {grid,output,count,eat};
    });
}

export function clickPlan(menu, grid) {
    if (menu.carried) throw Error("Cursor already occupied");
    const empty = index => menu.slots.find(s => !s.player && s.index === index && !s.stack);
    if (!empty(0) || ![1,2,3,4].every(empty)) throw Error("Expected an empty 2x2 player crafting menu");
    const moves = [];
    for (const [i,ingredient] of grid.entries()) {
        if (!ingredient) continue;
        const from = menu.slots.find(s => s.player && s.slot === i+1);
        if (from?.stack?.id !== ingredient || from.stack.count !== 1)
            throw Error("Missing ingredient " + ingredient + " from hotbar slot " + (i+1));
        moves.push([from.point,empty(i+1).point]);
    }
    return moves;
}

export async function craftRecipes(driver,recipes,observations) {
    const {ev,chat,ask,count,key,click,shot,waitEv,sleep,press,screen,inWorld} = driver;
    const menu = () => ev(`(${screenProbe})("slots")`);
    const hunger = "EaglerMods.getState().player.food";
    for (const recipe of recipes) {
        const {grid,output,eat} = recipe;
        const report = {...recipe};
        observations.push(report);
        const sequence = observations.length;
        const total = () => count("entity @s container.* " + output);
        report.before = await total();
        for (const [i,id] of grid.entries()) {
            if (!id) continue;
            await chat("/item replace entity @s hotbar." + (i+1) + " with " + id);
            if (!await ask("items entity @s hotbar." + (i+1) + " " + id))
                throw Error("Missing server ingredient " + id);
        }
        await key("e","KeyE",69);
        await waitEv(`/InventoryScreen/.test(${screen} || "")`,15000,"survival inventory");
        await sleep(600);
        const start = await menu();
        for (const [from,to] of clickPlan(start,grid)) {
            await click(...from);
            await click(...to);
        }
        const end = Date.now()+15000;
        let prepared, result;
        do {
            await sleep(350);
            prepared = await menu();
            result = prepared.slots.find(s => s.index === 0 && !s.player);
            if (result?.stack?.id === output && result.stack.count === recipe.count) break;
        } while (Date.now() < end);
        report.preview = result?.stack;
        await shot("recipe-" + sequence);
        if (prepared.carried || result?.stack?.id !== output || result.stack.count !== recipe.count)
            throw Error("Wrong crafting result for " + output);
        const dest = prepared.slots.find(s => s.player && !s.stack && (eat ? s.slot === 5 : s.slot >= 9 && s.slot < 36));
        if (!dest) throw Error("No free destination for " + output);
        await click(...result.point);
        await click(...dest.point);
        await sleep(500);
        const finished = await menu();
        const received = finished.slots.find(s => s.index === dest.index)?.stack;
        if (finished.carried || received?.id !== output || received.count !== recipe.count)
            throw Error("Crafted stack did not arrive in inventory");
        await shot("crafted-" + sequence);
        await key("Escape","Escape",27);
        await waitEv(inWorld,15000,"return from crafting");
        report.after = await total();
        if (report.after !== report.before + recipe.count) throw Error("Server count did not increase for " + output);
        if (eat) {
            await key("6","Digit6",54);
            await waitEv(`EaglerMods.getState().player.mainHand === ${JSON.stringify(output)}`,15000,"holding crafted food");
            if (!await ask("items entity @s weapon.mainhand " + output)) throw Error("Server hand differs before eating");
            await chat("/effect give @s minecraft:hunger 12 255 true");
            await waitEv(hunger + " <= 14",20000,"hunger before eating");
            await chat("/effect clear @s minecraft:hunger");
            await sleep(500);
            report.foodBefore = await ev(hunger);
            await shot("hungry-" + sequence);
            await press("right",2300);
            report.foodAfter = await ev(hunger);
            report.remaining = await total();
            await shot("ate-" + sequence);
            if (report.foodAfter <= report.foodBefore || report.remaining !== report.after-1)
                throw Error("Expected to consume one " + output + " and restore hunger");
            await key("1","Digit1",49);
        }
    }
}
