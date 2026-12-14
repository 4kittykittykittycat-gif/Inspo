import {screenProbe, transferSlots} from "./screen_probe.mjs";

export async function openWorldList(driver) {
    const {ev,click,waitEv,sleep,screen} = driver;
    await sleep(1500);
    await click(512,366);
    await waitEv(`/SelectWorld/.test(${screen} || "")`,60000,"saved worlds screen");
    const until = Date.now()+30000;
    let worlds;
    do {
        worlds = await ev(`(${screenProbe})("worlds")`);
        if (worlds) break;
        await sleep(500);
    } while (Date.now() < until);
    if (worlds?.size !== 1 || !worlds.first) throw Error("Expected one named world after saving");
    return worlds;
}

// The local profile starts empty. Use the one world that we just left. Exercise
// the normal save and selection flows, including their worker shutdown/startup.
export async function reopenWorld(driver, evidence) {
    const {ev, key, click, shot, waitEv, sleep, screen, inWorld, worldMs} = driver;
    const read = mode => ev(`(${screenProbe})(${JSON.stringify(mode)})`);
    await key("Escape","Escape",27);
    await waitEv(`/PauseScreen/.test(${screen} || "")`,15000,"pause menu");
    const pause = await read("pause");
    if (!pause?.disconnect?.active) throw Error("Save and quit button missing");
    await shot("pause");
    await click(...pause.disconnect.point);
    await waitEv(`/TitleScreen/.test(${screen} || "")`,worldMs,"return to title after saving");
    evidence.disconnected = true;
    await shot("saved");
    let worlds = await openWorldList(driver);
    evidence.world = worlds.first;
    if (driver.worldSelection) worlds = await driver.worldSelection(worlds);
    if (worlds.first !== evidence.world) throw Error("Selected world changed");
    await click(...worlds.point);
    await sleep(500);
    const selected = await read("worlds");
    if (selected?.first !== worlds.first || !selected?.play?.active) throw Error("Could not select saved world");
    await shot("world-list");
    await click(...selected.play.point);
    await waitEv(inWorld,worldMs,"reopened world");
    await sleep(2000);
    if (!await ev(inWorld)) throw Error("Disconnected on reopen");
    evidence.reopened = true;
    await shot("reopened");
}

// Click on both ends of the transfer. The source, cursor and destination must
// all agree before the caller can check authority on the integrated server.
export async function transferStack(driver, item, quantity, withdraw, prefix="") {
    const {ev, click, sleep, shot, key, waitEv, inWorld} = driver;
    const read = () => ev(`(${screenProbe})("slots")`);
    const before = await read();
    const {from,to} = transferSlots(before,item,withdraw);
    if (from.stack.count !== quantity) throw Error("Unexpected stack size before transfer");
    await click(...from.point);
    await sleep(300);
    const cursor = await read();
    if (cursor?.carried?.id !== item || cursor.carried.count !== quantity)
        throw Error("Cursor did not pick up " + item);
    await click(...to.point);
    await sleep(600);
    const after = await read();
    const source = after.slots.find(s => s.index === from.index);
    const dest = after.slots.find(s => s.index === to.index);
    if (!source || source.stack || after.carried || dest?.stack?.id !== item || dest.stack.count !== quantity)
        throw Error("Transfer did not update both slots and clear cursor");
    await shot(prefix + (withdraw ? "withdrawn" : "deposited"));
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"closing container");
    return {title:before.title, from:from.index, to:to.index};
}

export async function storageRoundTrip(driver, position, block, evidence) {
    const {ask, count, shot, waitEv, sleep, press, screen} = driver;
    const at = position.join(" ");
    const inv = "entity @s container.*";
    const box = "block " + at + " container.*";
    const {item, quantity, control} = evidence;
    async function assertCounts(stored) {
        const checks = [[box,item,stored], [inv,item,quantity-stored], [inv,control,1]];
        const result = [];
        for (const [where,id,expected] of checks) {
            const actual = await count(where + " " + id);
            if (actual !== expected) throw Error(`Expected ${expected} of ${id} in ${where}, got ${actual}`);
            result.push(actual);
        }
        return {stored:result[0], carried:result[1], control:result[2]};
    }
    async function transfer(withdraw) {
        const result = await transferStack(driver,item,quantity,withdraw);
        return {...result, server:await assertCounts(withdraw ? 0 : quantity)};
    }
    evidence.deposit = await transfer(false);
    await reopenWorld(driver,evidence);
    evidence.blockRestored = await ask("block " + at + " " + block);
    if (!evidence.blockRestored) throw Error("Missing container after reload");
    evidence.restored = await assertCounts(quantity);
    await press("right",100);
    await waitEv(`!!${screen}`,15000,"reopening the saved container");
    await sleep(600);
    await shot("storage-reopened");
    evidence.withdraw = await transfer(true);
}
