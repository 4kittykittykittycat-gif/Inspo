import {preparePlatform} from "./menus.mjs";
import {aim,selectInput,waitForClient} from "./workbench.mjs";
import {placementProbe} from "./travel.mjs";
import {reopenWorld} from "./storage.mjs";

// Read an actual server response. A successful command or an empty hand
// alone cannot establish that the stack reached this block entity.
export async function blockData(driver,at) {
    const mark = driver.log.length;
    await driver.chat("/data get block " + at.join(" "));
    const hit = await driver.waitLog(/\[CHAT\] .*has the following block data: /,30000,"block entity data",mark);
    return driver.log[hit].split("has the following block data: ")[1];
}

export function checkStack(nbt,item,quantity) {
    // The block stores the stack prototype and its bulk count separately.
    // Never accept an unrelated count (item stack size, upgrades or capacity).
    const name = item.replace(/[.*+?^${}()|[\]\\]/g,"\\$&");
    const id = new RegExp('(?:^|[,{ ])"?id"?\\s*:\\s*"' + name + '"(?=[,} ])');
    if (typeof nbt!=="string" || id.test(nbt)!==(quantity>0))
        throw Error("Unexpected stored item " + item);
    if (quantity>0) {
        const numbers = [...nbt.matchAll(/(?:^|[,{ ])"?Count"?\s*:\s*(\d+)(?=[,} ])/g)];
        if (numbers.length!==1 || Number(numbers[0][1])!==quantity)
            throw Error("Unexpected bulk count for " + item);
    }
}

export async function faceStorage(driver,block,result) {
    const {count,press,ask,waitEv,sleep,shot} = driver;
    await preparePlatform(driver,result);
    const [x,y,z] = result.platform;
    const at = result.at = [x,y,z+1];
    const isBlock = () => ask("block " + at.join(" ") + " " + block);
    const item = result.item = "minecraft:emerald";
    const quantity = result.quantity = 3;
    const total = id => count("entity @s container.* " + id);
    const front = async () => {
        // Hit the middle of the north face from 1.5 blocks away.
        const hit = await aim(driver,[x,y,z-1],0,37,at);
        if (hit.face!=="NORTH") throw Error("Missed the front of the container");
        return hit;
    };
    const check = async stored => {
        if (!await ask("entity @s[gamemode=survival]") || !await isBlock())
            throw Error("Expected the placed block in survival");
        const carried = await total(item);
        if (carried!==quantity-stored) throw Error("Wrong number of items carried after transfer");
        const nbt = await blockData(driver,at);
        checkStack(nbt,item,stored);
        return {stored,carried,nbt};
    };
    result.block = block;
    if (await total(item)) throw Error("Storage test item already present");
    await selectInput(driver,block);
    result.before = await total(block);
    result.floor = await aim(driver,result.platform,0,60,[x,y-1,z+1]);
    await press("right",90);
    result.placed = await isBlock();
    if (!result.placed || await total(block)!==result.before-1) throw Error("Failed survival placement of " + block);
    await waitForClient(at,block,waitEv);
    await waitEv(`(${placementProbe})(${at.join(",")}).layers`,45000,"rendered storage section");
    await selectInput(driver,item," "+quantity);
    if (await total(item)!==quantity) throw Error("Wrong original quantity");
    result.target = await front();
    await shot("face-empty");
    await press("right",90);
    result.deposit = await check(quantity);
    await sleep(750);
    await shot("face-stored");
    await reopenWorld({...driver,shot:name=>shot("face-"+name)},result);
    await waitForClient(at,block,waitEv);
    result.restored = await check(quantity);
    result.reloadedTarget = await front();
    await sleep(1000);
    await shot("face-restored");
    result.withdrawals = [];
    for (let i=1;i<=quantity;i++) {
        const hit = await front();
        await press("left",70);
        result.withdrawals.push({hit,...await check(quantity-i)});
    }
    await sleep(750);
    await shot("face-withdrawn");
}
