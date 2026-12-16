// Confirm both clicks separately. On a busy client multiple CDP events can
// arrive during the same frame, or a packet can change the slot under us.
export async function waitSlotClick(read,sleep,from,dest,pickup) {
    const item=from.stack.id;
    const until=Date.now()+15000;
    do {
        await sleep(150);
        const {slots,carried}=await read();
        const input=slots.find(s=>s.index===from.index);
        const output=slots.find(s=>s.index===dest.index);
        if (!input?.player || input.slot!==from.slot || !output?.player || output.slot!==dest.slot)
            throw Error("Inventory slots changed");
        for (const stack of [input.stack,output.stack,carried])
            if (stack && (stack.id!==item || stack.count!==1)) throw Error("Unexpected stack moving "+item);
        if (!input.stack && (pickup ? carried && !output.stack : !carried && output.stack)) return;
    } while (Date.now()<until);
    throw Error("Timed out "+(pickup?"picking up ":"moving ")+item);
}

export function inputSlot(piece,recipes,index) {
    if (!piece.crafted) return index+1;
    const made=recipes.filter(r=>r.output===piece.item && !r.error &&
        r.received?.id===piece.item && r.received.count===1 && r.after===r.before+1 &&
        Number.isInteger(r.outputSlot) && r.outputSlot>=9 && r.outputSlot<36);
    if (made.length!==1) throw Error("No unique crafting result for "+piece.item);
    return made[0].outputSlot;
}
