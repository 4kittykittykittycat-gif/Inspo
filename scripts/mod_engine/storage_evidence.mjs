import {isDeepStrictEqual as same} from "node:util";
import {checkStack,drawerItem,storageCounts} from "./face_storage.mjs";
import {hasReserveFlag,readTerminal} from "./terminal.mjs";

const point=p=>Array.isArray(p) && p.length===2 && p.every(Number.isSafeInteger);
const hit=(h,at)=>same(h?.target,at) && h.layers===true &&
    ["NORTH","SOUTH","EAST","WEST","UP","DOWN"].includes(h.face);

function saved(need,image,prefix,check,run) {
    const shared=!!check.sharedSave;
    need(shared===!!run.sharedSave && run.disconnected===true && !!run.world && run.reopened===true,"rejoined");
    if (!shared) for (const phase of ["pause","saved","world-list","reopened"]) image(prefix+"-"+phase);
    need(run.platform.length===3 && run.platform.every(Number.isSafeInteger),"platform");
}

export function drawerReview(observe,check,run) {
    const {row,need,image}=observe(1);
    for(const stage of ["empty","stored","restored","withdrawn"]) image("face-"+stage);
    try {
        saved(need,image,"face",check,run);
        const [x,y,z]=run.platform,at=[x,y,z+1];
        const aim=h=>hit(h,at) && h.face==="NORTH";
        const item=check.storageReplies?drawerItem(check.sharedSave?.includes("market")?check.market:null):"minecraft:emerald";
        need(run.block===check.faceBlock && run.quantity===3 && run.item===item &&
            (!check.storageReplies || check.faceItem===item),"planned block and stack");
        need(same(run.at,at) && hit(run.floor,[x,y-1,z+1]) && run.floor.face==="UP" &&
            Number.isSafeInteger(run.before) && run.before>0 && run.placed===true,"survival placement");
        need(aim(run.target) && aim(run.reloadedTarget),"front on both visits");
        const verify=(state,stored)=>{
            if (!state || state.stored!==stored || state.carried!==3-stored) return false;
            checkStack(state.nbt,item,stored);
            return !(check.storageReplies||state.replies) ||
                storageCounts(state.replies,1,1)[0]===state.carried;
        };
        need(verify(run.deposit,3) && verify(run.restored,3),"deposited and restored counts");
        need(Array.isArray(run.withdrawals) && run.withdrawals.length===3 &&
            run.withdrawals.every((r,i)=>aim(r.hit)&&verify(r,2-i)),"three front withdrawals");
    } catch { need(false,"valid drawer observations"); }
    return row;
}

export function terminalReview(observe,check,run) {
    const {row,need,image}=observe(1);
    for (const dir of ["deposit","withdraw"]) for (const stage of ["network","open","transferred"])
        image("terminal-"+dir+"-"+stage);
    try {
        saved(need,image,"terminal",check,run);
        const spec=readTerminal(check.terminal),reserve=spec.reserve?1:0;
        const [x,y,z]=run.platform,at=[x,y,z+1],link=[x,y,z+2],chest=[x+1,y,z+2];
        need(run.item==="minecraft:amethyst_shard" && run.quantity===7 && same(at,run.terminal) &&
            same(link,run.link) && same(chest,run.chest) && hit(run.mount,link) && run.mount.face==="NORTH","mounted network");
        const inventory=(v,n)=>v?.inChest===n && v.inPlayer===7-n &&
            (!(check.storageReplies||v.replies) || same(storageCounts(v.replies,3,2),[n,7-n]));
        need(inventory(run.initial,0) && inventory(run.restored,7),"initial and rejoined inventories");
        for (const key of ["deposit","withdraw"]) {
            const state=run[key],receive=key==="withdraw",amount=receive?7-reserve:7;
            const stack=v=>v?.id===run.item && v.count===amount;
            const {slot,after}=state;
            need(hit(state.hit,at) && state.menu.name===spec.screen && point(state.cell),key+" from terminal");
            need(slot.player && after.player && point(slot.point) && same(slot.point,after.point) &&
                Number.isSafeInteger(slot.index) && slot.index===after.index && Number.isSafeInteger(slot.slot) &&
                slot.slot===after.slot && stack(state.carried) && (receive?
                    !slot.stack && stack(after.stack):stack(slot.stack) && !after.stack),key+" slot and cursor");
            need(inventory(state.inventory,receive?reserve:7),key+" server counts");
        }
        if (reserve) {
            image("reserve-before");
            image("reserve-enabled");
            const r=run.reserve,flag=n=>hasReserveFlag(n,spec.reserve.field);
            need(hit(r.hit,chest) && r.menu.name===spec.reserve.screen &&
                r.control.active && point(r.control.point),"configuration control");
            need(!flag(r.before) && flag(r.enabled) && flag(r.restored),"saved reserve");
        }
    } catch { need(false,"valid terminal observations"); }
    return row;
}
