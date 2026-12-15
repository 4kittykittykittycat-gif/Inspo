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

// These counts cover the entire inventory. Avoid every offered currency
// and result during a shared save, including trades selected after a reroll.
export function drawerItem(market) {
    const reserved=new Set((market?.offers||[]).flatMap(({cost,result})=>[cost.id,result.id]));
    const item=["minecraft:emerald","minecraft:prismarine_crystals","minecraft:raw_copper"]
        .find(id=>!reserved.has(id));
    if (!item) throw Error("No independent drawer stack for these offers");
    return item;
}

// Batch only read-only conditions. All predicate and count replies must
// correspond to the current inventory before a transfer can proceed.
export function storageCounts(replies,blocks,counts) {
    if (!Array.isArray(replies) || replies.length!==1+blocks+counts ||
            !/\[CHAT\] Test passed\. Count: 1$/.test(replies[0]) ||
            !replies.slice(1,1+blocks).every(r=>/\[CHAT\] Test passed$/.test(r)))
        throw Error("Expected the survival player and all placed storage blocks");
    return replies.slice(1+blocks).map(line=>{
        if (/\[CHAT\] Test failed$/.test(line)) return 0;
        const digits=/\[CHAT\] Test passed\. Count: ([1-9]\d*)$/.exec(line)?.[1];
        if (!digits || !Number.isSafeInteger(+digits)) throw Error("Missing server stack count");
        return Number(digits);
    });
}

export async function storageSnapshot({query},blocks,counts) {
    const conditions=["entity @s[gamemode=survival]",
        ...blocks.map(([at,id])=>"block "+at.join(" ")+" "+id),
        ...counts.map(s=>"items "+s)];
    const replies=await query(conditions);
    return {replies,counts:storageCounts(replies,blocks.length,counts.length)};
}

export async function faceStorage(driver,block,result,item=drawerItem()) {
    const {count,press,ask,waitEv,sleep,shot} = driver;
    await preparePlatform(driver,result);
    const [x,y,z] = result.platform;
    const at = result.at = [x,y,z+1];
    const isBlock = () => ask("block " + at.join(" ") + " " + block);
    result.item = item;
    const quantity = result.quantity = 3;
    const total = id => count("entity @s container.* " + id);
    const front = async () => {
        // Hit the middle of the north face from 1.5 blocks away.
        const hit = await aim(driver,[x,y,z-1],0,37,at);
        if (hit.face!=="NORTH") throw Error("Missed the front of the container");
        return hit;
    };
    const check = async stored => {
        const {replies,counts:[carried]}=await storageSnapshot(driver,[[at,block]],["entity @s container.* "+item]);
        if (carried!==quantity-stored)
            throw Error("Expected "+(quantity-stored)+" carried "+item+", found "+carried);
        const nbt = await blockData(driver,at);
        checkStack(nbt,item,stored);
        return {stored,carried,nbt,replies};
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
