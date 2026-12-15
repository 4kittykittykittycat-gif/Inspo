import {preparePlatform} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,aimAtShape,selectInput,waitForClient} from "./workbench.mjs";
import {blockData,storageSnapshot} from "./face_storage.mjs";
import {clientBlocks} from "./template_evidence.mjs";

// Terminals often render a virtual grid, outside the vanilla slot list.
// The fixture names one cell in GUI units relative to the menu origin.
export function readTerminal(spec) {
    if (!spec || typeof spec!=="object" || Object.keys(spec).some(k=>!["block","connector","screen","cell","reserve"].includes(k))
            || ![spec.block,spec.connector].every(s=>typeof s==="string" && /^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(s))
            || spec.block===spec.connector || typeof spec.screen!=="string" || !/^[a-zA-Z_$][\w$]*$/.test(spec.screen)
            || !Array.isArray(spec.cell) || spec.cell.length!==2 || !spec.cell.every(n=>Number.isSafeInteger(n) && n>=0))
        throw Error("Expected terminal block, connector, screen and cell coordinates");
    if ("reserve" in spec) {
        const r=spec.reserve;
        if (!r || Object.keys(r).length!==4 || typeof r.item!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(r.item)
                || typeof r.screen!=="string" || !/^[a-zA-Z_$][\w$]*$/.test(r.screen)
                || typeof r.field!=="string" || !/^[a-z0-9_]+$/.test(r.field)
                || !Array.isArray(r.button) || r.button.length!==2 || !r.button.every(Number.isSafeInteger))
            throw Error("Expected a reserve item, menu, saved flag and toggle point");
    }
    return spec;
}

export function terminalCell(menu,cell) {
    if (!menu || menu.carried || !menu.area || !(menu.area.w>0 && menu.area.h>0))
        throw Error("Missing terminal or occupied cursor");
    const {x,y,w,h,scale}=menu.area;
    const [u,v]=cell;
    if (!(u>=0 && u<w && v>=0 && v<h && x+u>=0 && x+u<menu.width && y+v>=0 && y+v<menu.height))
        throw Error("Terminal cell is outside the visible menu");
    return [Math.round((x+u)*scale[0]),Math.round((y+v)*scale[1])];
}

export async function mountTerminal(driver,result) {
    // The face used for placement determines which neighbor is queried.
    // Sneak to place against interactive blocks without opening them.
    const face=()=>aim(driver,result.platform,0,22,result.link);
    await face();
    await driver.chord(["Shift"],async ()=>{
        result.mount=await face();
        if (result.mount.face!=="NORTH") throw Error("Missed connector face");
        await driver.press("right",90);
    });
}

// Sidebars can extend beyond the slot grid. Only use the nearest active
// control when its center matches the case, including on scaled screens.
export function reserveControl(menu,widgets,[u,v]) {
    if (!menu?.area || menu.carried) throw Error("Invalid configuration menu");
    const {x,y,scale}=menu.area;
    if (x+u<0 || x+u>=menu.width || y+v<0 || y+v>=menu.height)
        throw Error("Reserve toggle outside viewport");
    const buttons=widgets.buttons.filter(b=>b.active && b.point?.length===2 &&
        Math.abs(b.point[0]/scale[0]-x-u)<3 && Math.abs(b.point[1]/scale[1]-y-v)<3);
    if (buttons.length!==1) throw Error("No unique active reserve toggle");
    return buttons[0];
}

export function hasReserveFlag(nbt,field) {
    if (typeof nbt!=="string" || !/^[a-z0-9_]+$/.test(field)) throw Error("Invalid reserve check");
    const pattern=new RegExp('(?:^|[,{ ])"?'+field+'"?\\s*:\\s*([^,} ]+)','g');
    const hits=[...nbt.matchAll(pattern)];
    if (!hits.length) return false;
    if (hits.length!==1 || !/^(true|false|[01]b)$/.test(hits[0][1])) throw Error("Ambiguous reserve flag");
    return /^(true|1b)$/.test(hits[0][1]);
}

// Change a setting on the backing inventory using its own in-game tool.
// Proof requires server block data and a changed transfer after rejoining.
async function configureReserve(driver,result,spec,entry) {
    const {ev,waitEv,screen,press,sleep,shot,move,click,key,inWorld}=driver;
    const [x,y,z]=result.platform;
    const read=mode=>ev("("+screenProbe+")("+JSON.stringify(mode)+")");
    entry.before=await blockData(driver,result.chest);
    if (hasReserveFlag(entry.before,spec.field)) throw Error("Reserve already enabled");
    await selectInput(driver,spec.item);
    entry.hit=await aim(driver,[x+1,y,z],0,27,result.chest);
    await press("right",90);
    await waitEv("!!"+screen,30000,"configuration screen");
    entry.menu=await read("summary");
    if (entry.menu?.name!==spec.screen) throw Error("Wrong configuration menu "+entry.menu?.name);
    await sleep(900);
    entry.widgets=await read("widgets");
    entry.control=reserveControl(await read("slots"),entry.widgets,spec.button);
    const point=entry.control.point;
    await move(...point);
    await sleep(900);
    await shot("reserve-before");
    await click(...point);
    await sleep(1200);
    await shot("reserve-enabled");
    await key("Escape","Escape",27);
    await waitEv(inWorld,15000,"closing configuration");
    entry.enabled=await blockData(driver,result.chest);
    if (!hasReserveFlag(entry.enabled,spec.field)) throw Error("Reserve not saved on server");
    await aim(driver,result.platform,0,45,result.terminal);
}

export async function terminalStorage(driver,spec,result) {
    const {ev,chat,count,ask,waitEv,sleep,click,shot,screen,key,press,inWorld}=driver;
    const {block,connector}=spec;
    const item=result.item="minecraft:amethyst_shard";
    const quantity=result.quantity=7;
    const reserve=spec.reserve ? 1 : 0;
    const carried=id=>count("entity @s container.* "+id);
    await preparePlatform(driver,result);
    const [x,y,z]=result.platform;
    const at=result.terminal=[x,y,z+1];
    const link=result.link=[x,y,z+2];
    const chest=result.chest=[x+1,y,z+2];
    const expect=async (pos,id)=>{
        if(!await ask("block "+pos.join(" ")+" "+id)) throw Error("Missing "+id+" on the server");
        await waitForClient(pos,id,waitEv);
    };
    const check=async stored=>{
        const blocks=[[at,block],[link,connector],[chest,"minecraft:chest"]];
        const {replies,counts:[inChest,inPlayer]}=await storageSnapshot(driver,blocks,
            ["block "+chest.join(" ")+" container.* "+item,"entity @s container.* "+item]);
        const samples=JSON.stringify(blocks.map(([at])=>({at})));
        const ids=JSON.stringify(blocks.map(([,id])=>id));
        await waitEv(`((b)=>b.every((v,i)=>v===${ids}[i]))((${clientBlocks})(${samples}))`,
            30000,"all terminal blocks");
        if(inChest!==stored || inPlayer!==quantity-stored)
            throw Error("Server found "+inChest+" in the chest and "+inPlayer+" on the player, expected "+stored+" stored");
        return {inChest,inPlayer,replies};
    };

    // Keep the chest off the terminal's axes. Only the connector touches it.
    if (await carried(item)) throw Error("Test stack already present");
    for (const [pos,id] of [[chest,"minecraft:chest"],[link,connector]]) {
        await chat("/setblock "+pos.join(" ")+" "+id);
        await expect(pos,id);
    }
    await selectInput(driver,block);
    const before=await carried(block);
    await mountTerminal(driver,result);
    await expect(at,block);
    if(await carried(block)!==before-1) throw Error("Terminal placement did not consume one item");
    await selectInput(driver,item," "+quantity);
    result.initial=await check(0);

    async function transfer(withdraw,prefix,report) {
        const amount=withdraw ? quantity-reserve : quantity;
        await key("9","Digit9",57);
        report.hit=await aimAtShape(driver,result.platform,at);
        await sleep(1000);
        await shot(prefix+"-network");
        await press("right",100);
        await waitEv("!!"+screen,30000,"terminal screen");
        const read=mode=>ev(`(${screenProbe})("${mode}")`);
        report.menu=await read("summary");
        if (report.menu?.name!==spec.screen) throw Error("Wrong terminal menu "+report.menu?.name);
        await sleep(2500);
        const original=await read("slots");
        const cell=report.cell=terminalCell(original,spec.cell);
        const player=report.slot=original.slots.find(s=>s.player && (withdraw ? !s.stack :
            s.stack?.id===item && s.stack.count===quantity));
        if(!player) throw Error("No suitable inventory slot");
        await shot(prefix+"-open");
        await click(...(withdraw?cell:player.point));
        const wait=async (what,condition)=>{
            const end=Date.now()+15000;
            do {
                const slots=await read("slots");
                if(slots) {
                    const selected=slots.slots.find(s=>s.index===player.index);
                    if(condition(slots,selected)) return slots;
                    report.last={carried:slots.carried,player:selected};
                }
                await sleep(250);
            } while(Date.now()<end);
            throw Error("Terminal did not "+what);
        };
        const cursor=await wait("pick up the stack",(s,p)=>p && !p.stack && s.carried?.id===item && s.carried.count===amount);
        report.carried=cursor.carried;
        await click(...(withdraw?player.point:cell));
        const after=await wait("finish the transfer",(s,p)=>!s.carried && p && (withdraw ?
            p.stack?.id===item && p.stack.count===amount : !p.stack));
        report.after=after.slots.find(s=>s.index===player.index);
        delete report.last;
        await sleep(1500);
        await shot(prefix+"-transferred");
        await key("Escape","Escape",27);
        await waitEv(inWorld,15000,"closing terminal");
        report.inventory=await check(withdraw ? reserve : quantity);
    }
    await transfer(false,"terminal-deposit",result.deposit={});
    if (spec.reserve) await configureReserve(driver,result,spec.reserve,result.reserve={});
    await reopenWorld({...driver,shot:name=>shot("terminal-"+name)},result);
    result.restored=await check(quantity);
    if (spec.reserve) {
        result.reserve.restored=await blockData(driver,chest);
        if (!hasReserveFlag(result.reserve.restored,spec.reserve.field)) throw Error("Reserve disappeared on rejoin");
    }
    await transfer(true,"terminal-withdraw",result.withdraw={});
}
