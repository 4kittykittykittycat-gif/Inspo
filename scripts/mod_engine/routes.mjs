import {preparePlatform,menuPoint} from "./menus.mjs";
import {screenProbe} from "./screen_probe.mjs";
import {reopenWorld} from "./storage.mjs";
import {aim,waitForClient} from "./workbench.mjs";

export function readRoute(spec) {
    const simple = s=>typeof s==="string" && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(s);
    if (!spec || typeof spec.item!=="string" || !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(spec.item) ||
            !simple(spec.edit) || !simple(spec.select) || spec.edit===spec.select ||
            typeof spec.save!=="string" || !spec.save.trim() || !Array.isArray(spec.names) ||
            spec.names.length!==2 || spec.names[0]===spec.names[1] ||
            !spec.names.every(n=>typeof n==="string" && /^[a-z]{3,12}$/.test(n)) ||
            Object.keys(spec).some(k=>!["item","edit","select","save","names"].includes(k)))
        throw Error("Expected one block, two names, an editor, a save button and a selection screen");
    return spec;
}

export function withinEndpoint(pos,center) {
    return Array.isArray(pos) && pos.length===3 && pos.every(Number.isFinite) &&
        Math.hypot(...pos.map((x,i)=>x-center[i])) <= 3;
}

export function endpoint(player,name) {
    const [x,y,z] = player;
    const at = [x,y,z+1];
    const center = [x+.5,y,z+1.5];
    return {name,player,at,center,
        near:"entity @s[x="+center[0]+",y="+center[1]+",z="+center[2]+",distance=..3]"};
}

// Supply inputs and a safe landing floor. Both endpoints are placed and
// named by the survival player, then used through the destination list.
export async function travelRoute(driver,spec,report) {
    const {ask,chat,click,count,ev,inWorld,key,press,screen,shot,sleep,typeText,waitEv,worldMs} = driver;
    const {item,names} = spec;
    await preparePlatform(driver,report);
    const [x,y,z] = report.platform;
    const ends = report.ends = names.map((name,i)=>endpoint([x+i*16,y,z],name));
    const selected = "("+screenProbe+")";
    const menu = async (mode,expected,label)=>{
        await waitEv("!!"+screen,30000,expected);
        await sleep(1200);
        await shot(label);
        const data = await ev(selected+"("+JSON.stringify(mode)+")");
        if (data?.name!==expected) throw Error("Expected "+expected+", got "+data?.name);
        return data;
    };
    const sameBlock = end=>"block "+end.at.join(" ")+" "+item;
    const blockOnBoth = async end=>{
        if (!await ask(sameBlock(end))) throw Error("Missing block at "+end.name);
        await waitForClient(end.at,item,waitEv);
    };
    const total = ()=>count("entity @s container.* "+item);
    await chat("/fill "+(x+12)+" "+(y-1)+" "+(z-3)+" "+(x+20)+" "+(y-1)+" "+(z+5)+" minecraft:smooth_stone");
    await chat("/experience add @s 30 levels");
    for (const end of ends) {
        const [sx] = end.player;
        const floor = [sx,y-1,z+1];
        if (!await ask("block "+floor.join(" ")+" minecraft:smooth_stone") ||
                !await ask("block "+end.at.join(" ")+" minecraft:air")) throw Error("Missing clear landing pad");
        await waitForClient(floor,"minecraft:smooth_stone",waitEv);
        if (!await ask("entity @s[gamemode=survival]")) throw Error("Expected survival placement");
        await chat("/item replace entity @s hotbar.6 with "+item);
        await key("7","Digit7",55);
        const held = "((p)=>p.selectedHotbarSlot===6 && p.mainHand && p.mainHand!=='minecraft:air' && p.mainHand)(EaglerMods.getState().player)";
        end.clientHand = await waitEv(held,60000,"nonempty selected slot");
        if (!await ask("items entity @s weapon.mainhand "+item)) throw Error("Wrong server hand");
        if (end.clientHand!==item) {
            await shot("wrong-item-"+end.name);
            throw Error("Server has "+item+" but client has "+end.clientHand);
        }
        end.before = await total();
        end.floor = await aim(driver,end.player,0,60,floor);
        await press("right",100);
        const editor = end.editor = await menu("edit",spec.edit,"editor-"+end.name);
        if (editor.inputs.length!==1 || !editor.inputs[0].active || editor.inputs[0].value.length>128)
            throw Error("Expected one editable name");
        await click(...editor.inputs[0].point);
        await key("End","End",35);
        for (const c of editor.inputs[0].value) await key("Backspace","Backspace",8);
        await typeText(end.name);
        const named = end.named = await waitEv("((e)=>e?.inputs?.[0]?.value==="+JSON.stringify(end.name)+
            " && e)("+selected+"('edit'))",10000,"typed name");
        if (named.name!==spec.edit) throw Error("Editor changed");
        await shot("named-"+end.name);
        await click(...menuPoint(named,{button:spec.save}));
        await waitEv(inWorld,30000,"saved destination");
        await blockOnBoth(end);
        end.after = await total();
        if (end.before<1 || end.after!==end.before-1) throw Error("Missing survival placement cost");
        await shot("placed-"+end.name);
    }
    report.trips = [];
    const trip = async (from,to)=>{
        const record = {from:from.name,to:to.name};
        report.trips.push(record);
        await blockOnBoth(from);
        await blockOnBoth(to);
        await key("9","Digit9",57);
        // Reposition only at the departure block. There is no movement
        // command between checking the origin and confirming arrival.
        record.target = await aim(driver,from.player,0,48,from.at);
        if (!await ask(from.near) || await ask(to.near)) throw Error("Wrong departure point");
        const position = "((p)=>[p.x,p.y,p.z])(EaglerMods.getState().player)";
        record.before = await ev(position);
        if (!withinEndpoint(record.before,from.center)) throw Error("Client absent at departure");
        await press("right",100);
        record.list = await menu("destinations",spec.select,"choose-"+to.name);
        record.point = menuPoint(record.list,{button:to.name});
        await click(...record.point);
        await waitEv(inWorld,30000,"close destination list");
        record.after = await waitEv("((p)=>("+withinEndpoint+")(p,"+JSON.stringify(to.center)+
            ") && p)("+position+")",60000,"client arrival at "+to.name);
        record.arrived = await ask(to.near,worldMs);
        if (!record.arrived || await ask(from.near)) throw Error("Server did not confirm arrival at "+to.name);
        await sleep(1400);
        record.settled = await ev(position);
        if (!withinEndpoint(record.settled,to.center) || !await ask(to.near))
            throw Error("Arrival was corrected or unsafe");
        await shot("arrived-"+to.name);
    };
    await trip(ends[1],ends[0]);
    await reopenWorld(driver,report);
    await trip(ends[0],ends[1]);
}
