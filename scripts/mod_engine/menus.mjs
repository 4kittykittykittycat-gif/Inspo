import {createHash} from "node:crypto";
import {FeatureFailure,ServerReplyError} from "./feature_checks.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld,transferStack} from "./storage.mjs";
import {travelLoaded} from "./visits.mjs";
import {travelTarget} from "./travel.mjs";
import {clientBlocks} from "./template_evidence.mjs";

const id = s => typeof s === "string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s);
const object = o => o && typeof o === "object" && !Array.isArray(o);
const payload = "minecraft:lapis_lazuli", control = "minecraft:amethyst_shard";
const validStep = step => {
    if (!object(step) || Object.keys(step).length !== 1) return false;
    if ("text" in step) return typeof step.text === "string" && /^[a-z0-9 ]{1,64}$/.test(step.text);
    if ("escape" in step) return step.escape===true;
    if ("button" in step) return typeof step.button === "string" && step.button.trim().length > 0;
    if ("minEntries" in step) return Number.isSafeInteger(step.minEntries) && step.minEntries > 0;
    if ("entries" in step) return Number.isSafeInteger(step.entries) && step.entries > 0;
    return Array.isArray(step.click) && step.click.length === 2 &&
        step.click.every(n=>Number.isInteger(n) && n >= 0);
};

export function itemCondition(item,components) {
    if (!id(item) || !object(components) || !Object.keys(components).length)
        throw Error("Expected an item and component checks");
    const checks = Object.entries(components).map(([name,value]) => {
        if (!id(name) || !(value === null || id(value) || Number.isSafeInteger(value) || typeof value === "boolean"))
            throw Error("Invalid item component");
        return value === null ? name : name + "=" + JSON.stringify(value);
    });
    return "items entity @s weapon.mainhand " + item + "[" + checks.join(",") + "]";
}

// Read the selected stack from the client after the server has confirmed
// the change. A successful /execute may arrive before the inventory packet.
export function selectedComponents(keys, r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft", resource="net/minecraft/resources/Identifier";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const player=r.getField(client,mc,"player","Lnet/minecraft/client/player/LocalPlayer;");
    const call=(target,name,type,args=[])=>r.invokeVirtual(target,name,type,args);
    const text=value=>typeof value==="object" ?
        String(call(value,"toString","()Ljava/lang/String;")) : String(value);
    if (!player) return null;
    const stack=call(player,"getMainHandItem","()Lnet/minecraft/world/item/ItemStack;");
    if (call(stack,"isEmpty","()Z")) return null;
    const item=text(call(stack,"getItem","()Lnet/minecraft/world/item/Item;"));
    const types=r.getStatic("net/minecraft/core/registries/BuiltInRegistries","DATA_COMPONENT_TYPE",
        "Lnet/minecraft/core/Registry;");
    const components={};
    for (const key of keys) {
        const id=r.invokeStatic(resource,"parse","(Ljava/lang/String;)L"+resource+";",[key]);
        const type=call(types,"getValue","(L"+resource+";)Ljava/lang/Object;",[id]);
        if (!type) throw Error("Unregistered client component "+key);
        const value=call(stack,"get","(Lnet/minecraft/core/component/DataComponentType;)Ljava/lang/Object;",[type]);
        if (value!=null) components[key]=text(value);
    }
    return {item,components};
}

export function matchingComponents(stack,item,expected) {
    if (stack?.item!==item) return false;
    for (const [key,value] of Object.entries(expected)) {
        if (!Object.hasOwn(stack.components,key) || (value!==null && stack.components[key]!==String(value))) return false;
    }
    return stack;
}

export function screenDeadline(worldMs) {
    return Math.min(worldMs,90000);
}


// A search can generate terrain synchronously on the server. Use one world
// deadline, even for the first acknowledgement, and never overlap requests.
export async function waitForItemChange({ask,sleep,worldMs},condition,now=Date.now) {
    const end=now()+worldMs;
    while (now()<end) {
        await sleep(1500);
        const remaining=end-now();
        if (remaining<=0) break;
        if (await ask(condition,remaining)) return true;
    }
    return false;
}

export function readMenus(text) {
    const cases = JSON.parse(text);
    if (!Array.isArray(cases) || !cases.length) throw Error("Expected menu cases");
    for (const c of cases) {
        if (!object(c) || !id(c.item) || typeof c.screen !== "string" || !/^[A-Za-z_$][A-Za-z0-9_$]*$/.test(c.screen)
            || Object.keys(c).some(k=>!["item","screen","actions","components","inventoryKey","storage"].includes(k))
            || ("actions" in c && !(Array.isArray(c.actions) && c.actions.every(validStep) &&
                !c.actions.slice(0,-1).some(step=>step.escape)))
            || ("storage" in c && (c.storage !== true || c.actions || c.components || c.inventoryKey || [payload,control].includes(c.item)))
            || ("inventoryKey" in c && !(typeof c.inventoryKey === "string" && /^[A-Z]$/.test(c.inventoryKey))))
            throw Error("Invalid menu case");
        if ("components" in c) itemCondition(c.item,c.components);
    }
    return {cases,sha256:createHash("sha256").update(text).digest("hex")};
}

export function menuPoint(screen,action,viewport) {
    if (action.button) {
        const matches = screen.buttons.filter(b=>b.active && b.label === action.button);
        if (matches.length !== 1) throw Error("Expected one active button named " + action.button);
        return matches[0].point;
    }
    const [x,y] = action.click;
    if (!(x >= 0 && x < screen.width && y >= 0 && y < screen.height))
        throw Error("Menu action is outside the screen");
    return [Math.round(x*viewport[0]/screen.width),Math.round(y*viewport[1]/screen.height)];
}

export async function preparePlatform(driver,results,align) {
    const {ev,chat,ask,click,sleep,waitEv,worldMs} = driver;
    const pos = await ev("(({x,z})=>[Math.floor(x),Math.floor(z)])(EaglerMods.getState().player)");
    const [x,z] = align ? align(...pos) : pos;
    await chat("/gamemode creative");
    // The first client inventory can open while the server is still busy
    // generating spawn. Require its acknowledgement before building here.
    if (!await ask("entity @s[gamemode=creative]",worldMs)) throw Error("Server rejected creative mode");
    const y = driver.saveFloor ?? 220;
    const target = travelTarget(x,y,z);
    // This is the player's current chunk. Build the floor and wait for the
    // client to see it before moving up. Creative players can still fall.
    await chat(`/fill ${x-3} ${y-1} ${z-3} ${x+3} ${y-1} ${z+3} minecraft:smooth_stone`);
    await chat(`/fill ${x-2} ${y} ${z-2} ${x+2} ${y+3} ${z+2} minecraft:air`);
    if (!await ask(`block ${x} ${y-1} ${z} minecraft:smooth_stone`,worldMs)) throw Error("Missing menu platform");
    await waitEv(`(${clientBlocks})([{at:[${x},${y-1},${z}]}])[0]==="minecraft:smooth_stone"`,
        worldMs,"menu platform block on client");
    results.platform = await travelLoaded(driver,x,y,z,-90);
    const standing = `((p,x,y,z)=>Math.hypot(p.x-x,p.y-y,p.z-z)<0.2 && p.pitch < -88)
        (EaglerMods.getState().player,${x+.5},${y},${z+.5})`;
    await waitEv(standing,15000,"arrival on menu platform");
    if (!await ask(target.atBlock)) throw Error("Server did not reach menu platform");
    await chat("/gamemode survival");
    if (!await ask("entity @s[gamemode=survival]")) throw Error("Server rejected survival mode");
    await sleep(1000);
    if (!await ev(standing) || !await ask(target.atBlock)) throw Error("Left platform before menu test");
    await click(512,384);
}

// A successful command only sets up the test. The GUI must open from actual
// input, then the server must acknowledge any expected item changes.
async function openItem(driver,spec,record,prefix,restore=false) {
    const {ev,ask,key,press,move,shot,chord,screen,waitEv,sleep} = driver;
    const read = mode=>ev(`(${screenProbe})(${JSON.stringify(mode)})`);
    await key("1","Digit1",49);
    await waitEv(`EaglerMods.getState().player.mainHand === ${JSON.stringify(spec.item)}`,15000,"held " + spec.item);
    if (!await ask("items entity @s weapon.mainhand " + spec.item)) throw Error("Server held item mismatch");
    if (spec.inventoryKey) {
        await key("e","KeyE",69);
        // Use the initial inventory deadline here too. The server can
        // still be loading chunks from the preceding compass search.
        await waitEv(`/Inventory/.test(${screen} || "")`,screenDeadline(driver.worldMs),"opening inventory for menu");
        const inventory = await read("slots");
        const slot = inventory.slots.find(s=>s.player && s.stack?.id === spec.item);
        if (!slot) throw Error("Missing hovered item");
        record.hover = slot;
        await move(...slot.point);
        await sleep(900);
        await shot(prefix+"hover");
        await chord([spec.inventoryKey]);
    } else {
        await press("right",100);
    }
    // Server-backed screens can spend longer than a local inventory on
    // chunk generation, a network round trip and first-time class loading.
    await waitEv(`!!${screen}`,screenDeadline(driver.worldMs),"opening " + spec.screen);
    await sleep(950);
    const summary = await read("summary");
    record[restore ? "restoredMenu" : "menu"] = summary;
    await shot(prefix+(restore ? "reopened" : "open"));
    if (summary?.name !== spec.screen) throw Error("Expected " + spec.screen + ", got " + summary?.name);
}

async function portableStorage(driver,spec,record,prefix) {
    const {count,chat} = driver;
    async function check(expected) {
        const carried = await count("entity @s container.* " + payload);
        const retained = await count("entity @s container.* " + control);
        const bags = await count("entity @s container.* " + spec.item);
        if (carried !== expected || retained !== 1 || bags !== 1)
            throw Error(`Server counts differ, carried ${carried}, control ${retained}, containers ${bags}`);
        return {carried,control:retained,containers:bags};
    }
    // Keep a distinct control stack in another slot. Nothing is written or
    // granted after the initial counts until withdrawal has been verified.
    await chat("/item replace entity @s hotbar.7 with " + payload + " 3");
    await chat("/item replace entity @s hotbar.6 with " + control);
    record.initial = await check(3);
    await openItem(driver,spec,record,prefix);
    record.deposit = await transferStack(driver,payload,3,false,prefix);
    record.afterDeposit = await check(0);
    await reopenWorld(driver,record);
    record.afterReload = await check(0);
    await openItem(driver,spec,record,prefix,true);
    record.withdraw = await transferStack(driver,payload,3,true,prefix);
    record.final = await check(3);
}

async function runMenu(driver,spec,record,prefix) {
    const {ask,ev,chat,waitEv,click,typeText,sleep,screen,shot,inWorld,log,waitLog} = driver;
    await chat("/item replace entity @s hotbar.0 with " + spec.item);
    if (spec.storage) return portableStorage(driver,spec,record,prefix);
    const condition = spec.components && itemCondition(spec.item,spec.components);
    if (condition && await ask(condition)) throw Error("Item already satisfied component checks before use");
    await openItem(driver,spec,record,prefix);
    const viewport = await ev("[innerWidth,innerHeight]");
    record.actions = [];
    for (const action of spec.actions || []) {
        const summary = await ev(`(${screenProbe})("summary")`);
        if (summary?.name !== spec.screen) throw Error("GUI changed before " + JSON.stringify(action));
        const step = {...action};
        record.actions.push(step);
        if (action.minEntries || action.entries) {
            const check = action.entries ? "===" + action.entries : ">=" + action.minEntries;
            step.observed = await waitEv(`((v)=>v && v.lists.length===1 && v.lists[0]${check} && v.lists[0])((${screenProbe})("controls"))`,
                60000,"selection list length " + check);
        } else if (action.escape) {
            await driver.key("Escape","Escape",27);
            await waitEv(inWorld,15000,"close item screen");
        } else if (action.text) {
            await typeText(action.text);
        } else {
            const view = action.button ? await ev(`(${screenProbe})("controls")`) : summary;
            if (view.buttons) step.buttons = view.buttons;
            step.point = menuPoint(view,action,viewport);
            await click(...step.point);
        }
        await sleep(650);
        await shot(prefix + "step-" + record.actions.length);
    }
    if (condition) {
        await waitEv(inWorld,15000,"return from item menu");
        record.confirmed = await waitForItemChange(driver,condition);
        const mark = log.length;
        await chat("/data get entity @s SelectedItem");
        const index = await waitLog(/\[CHAT\] (?:.* has the following entity data: |Found no elements|.*does not have)/,
            20000,"selected stack data",mark);
        record.itemData = log[index];
        if (record.confirmed) {
            const keys = JSON.stringify(Object.keys(spec.components));
            const selected = `(${selectedComponents})(${keys})`;
            record.clientItem = await waitEv(
                `(${matchingComponents})(${selected},${JSON.stringify(spec.item)},${JSON.stringify(spec.components)})`,
                screenDeadline(driver.worldMs),"client item components after using " + spec.item);
            await ev("new Promise(done=>requestAnimationFrame(()=>requestAnimationFrame(()=>done(true))))");
        }
        await shot(prefix+"result");
        if (!record.confirmed) throw Error("Missing expected item changes on the server");
    } else if (!await ev(screen)) throw Error("Unexpectedly closed " + spec.screen);
}

export async function runMenus(driver,menus,results) {
    const {ev,shot,sleep,inWorld,screen,key,waitEv} = driver;
    await preparePlatform(driver,results);
    results.cases = [];
    for (const spec of menus.cases) {
        const record = {item:spec.item,screen:spec.screen};
        results.cases.push(record);
        const prefix = "menu-" + results.cases.length + "-";
        try {
            await runMenu(driver,spec,record,prefix);
            record.ok = true;
        } catch (e) {
            record.ok = false;
            record.error = e.message;
            if (e instanceof ServerReplyError) throw e;
            await shot(prefix+"failure");
        }
        // A child menu can return to the inventory. Only send Escape while a
        // screen is present and the player is still in the disposable world.
        for (let i=0; i<3 && await ev(`EaglerMods.getState().inWorld && !!${screen}`); ++i) {
            await key("Escape","Escape",27);
            await sleep(800);
        }
        await waitEv(inWorld,15000,"return from " + spec.screen);
    }
    const failed = results.cases.filter(c=>!c.ok);
    if (failed.length) throw new FeatureFailure(failed.map(c=>c.item + " " + c.error).join(", "));
}
