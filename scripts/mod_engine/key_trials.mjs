// Read a real in-game binding, then drive Chrome's keyboard. The probe does
// not set an option, move the camera, manufacture key state or run a handler.
import {assignKey,confirmAssignment,firstFreeKey,validKeys} from "./key_options.mjs";
import {configure,settingEvidence,validSetting} from "./settings_trial.mjs";
import {preparePlatform} from "./menus.mjs";
import {travelLoaded} from "./visits.mjs";
import {waitForClient} from "./workbench.mjs";

export function readInputs(data) {
    if (!Array.isArray(data) || !data.length || data.length>16) throw Error("Expected 1 to 16 key trials");
    const names=new Set();
    for (const trial of data) {
        if (!trial || !["zoom","gamma","screen"].includes(trial.kind) ||
            typeof trial.binding!=="string" || !/^[a-zA-Z0-9_.:/-]+$/.test(trial.binding) ||
            names.has(trial.binding) || typeof trial.toggle!=="boolean" ||
            ("assign" in trial && !validKeys(trial.assign)) ||
            ("settings" in trial && (trial.kind!=="screen" || !validSetting(trial.settings))) ||
            Object.keys(trial).some(k=>!["kind","binding","toggle","screen","assign","settings"].includes(k)))
            throw Error("Invalid key trial");
        if (trial.kind==="screen" ? !trial.toggle || typeof trial.screen!=="string" ||
            !/^[a-zA-Z_$][a-zA-Z0-9_$]*$/.test(trial.screen) : Object.hasOwn(trial,"screen"))
            throw Error("Expected a named screen only for a screen trial");
        names.add(trial.binding);
    }
    return data;
}

// Self-contained functions are serialized into the page by the live driver.
export function readBindings(r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",opts="net/minecraft/client/Options";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const options=r.getField(client,mc,"options","L"+opts+";");
    const all=r.getField(options,opts,"keyMappings","[Lnet/minecraft/client/KeyMapping;");
    const text=(key,m)=>String(r.invokeVirtual(key,m,"()Ljava/lang/String;",[]));
    return Array.from(all,key=>({name:text(key,"getName"),code:text(key,"saveString"),
        unbound:!!r.invokeVirtual(key,"isUnbound","()Z",[])}));
}

export function physicalKey(mappings,name) {
    const rows=mappings.filter(m=>m.name===name);
    if (rows.length!==1 || rows[0].unbound) throw Error("Missing, duplicate or unbound key "+name);
    const code=rows[0].code;
    const match=/^key\.keyboard\.([a-z])$/.exec(code);
    if (!match) throw Error("Expected a letter binding for "+name+", found "+code);
    const conflicts=mappings.filter(m=>!m.unbound && m.code===code && m.name!==name).map(m=>m.name);
    if (conflicts.length) throw Error("Ambiguous input for "+name+" also bound to "+conflicts.join(", "));
    return match[1].toUpperCase();
}

export function measureView(kind,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft";
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const call=(v,name,desc)=>r.invokeVirtual(v,name,desc,[]);
    if(kind==="zoom") {
        const renderer=r.getField(client,mc,"gameRenderer","Lnet/minecraft/client/renderer/GameRenderer;");
        const camera=call(renderer,"mainCamera","()Lnet/minecraft/client/Camera;");
        return call(camera,"getFov","()F");
    }
    if(kind==="gamma") {
        const opts=r.getField(client,mc,"options","Lnet/minecraft/client/Options;");
        const option=call(opts,"gamma","()Lnet/minecraft/client/OptionInstance;");
        const boxed=call(option,"get","()Ljava/lang/Object;");
        return call(boxed,"doubleValue","()D");
    }
    const gui=r.getField(client,mc,"gui","Lnet/minecraft/client/gui/Gui;");
    const screen=call(gui,"screen","()Lnet/minecraft/client/gui/screens/Screen;");
    return screen ? r._getClassName(screen).split("/").pop() : null;
}

export function viewTransition(spec,before,now,active,factor) {
    if (spec.kind==="screen")
        return before===null && (active ? now===spec.screen : now===null);
    if (!Number.isFinite(before) || !Number.isFinite(now)) return false;
    if (spec.kind==="zoom") {
        if (before<30 || before>120 || now<=0) return false;
        if (!active) return Math.abs(now-before)<.05;
        // A configuration test knows both endpoints. A frame partway
        // through a transition can already meet the generic zoom test.
        return now<=before*.75 && (factor===undefined || Math.abs(before/factor-now)<.05);
    }
    return spec.kind==="gamma" && before>=0 && (active ? now>=before+1 : Math.abs(now-before)<1e-6);
}

export async function runInput(driver,spec,row,index,factor) {
    const {ev,key,chord,waitEv,shot,sleep,inWorld}=driver;
    const expr="("+measureView+")("+JSON.stringify(spec.kind)+")";
    const name="input-"+index;
    const press=()=>key(row.letter.toLowerCase(),"Key"+row.letter,row.letter.charCodeAt(0));
    const observed=async active=>{
        const stage=active?"active":"restored";
        await waitEv("("+viewTransition+")("+JSON.stringify(spec)+","+JSON.stringify(row.before)+","+expr+","+active+","+JSON.stringify(factor)+")",
            16000,spec.binding+" "+stage);
        // Check again after easing, a transient animation is not enough.
        await sleep(650);
        const value=row[stage]=await ev(expr);
        if (!viewTransition(spec,row.before,value,active,factor)) throw Error("Unstable "+spec.kind+" "+stage);
        if (!(active && spec.kind==="screen") && !await ev(inWorld)) throw Error("Lost world during "+name);
        await shot(name+"-"+stage);
    };
    row.before=await ev(expr);
    if (!await ev(inWorld) || !viewTransition(spec,row.before,row.before,false)) throw Error("Invalid baseline "+spec.kind);
    await shot(name+"-before");
    if (spec.toggle) {
        await press();
        await observed(true);
        if (spec.settings) await configure(driver,spec.settings,index,row.configuration={});
        if (spec.kind==="screen") await key("Escape","Escape",27);
        else await press();
    } else await chord([row.letter],()=>observed(true));
    await observed(false);
}

export async function checkInputs(driver,cases,record) {
    await preparePlatform(driver,record);
    const [x,y,z]=record.platform;
    // A fixed, patterned wall with a roof provides both scale and shade.
    await driver.sendCommands([
        `/fill ${x-6} ${y-1} ${z+6} ${x+6} ${y+5} ${z+6} minecraft:deepslate_bricks`,
        `/fill ${x-6} ${y+6} ${z-3} ${x+6} ${y+6} ${z+6} minecraft:deepslate_bricks`,
        `/fill ${x-2} ${y} ${z+6} ${x+2} ${y+3} ${z+6} minecraft:chiseled_stone_bricks`,
        `/setblock ${x} ${y+1} ${z+6} minecraft:target`
    ]);
    const center=`block ${x} ${y+1} ${z+6} minecraft:target`;
    if (!await driver.ask(center)) throw Error("Missing target on server");
    await waitForClient([x,y+1,z+6],"minecraft:target",driver.waitEv);
    await travelLoaded(driver,x,y,z,0);
    await driver.sleep(850);
    const read="("+readBindings+")()";
    let mappings=await driver.ev(read);
    record.mappingCount=mappings.length;
    record.bindings=mappings;
    record.trials=[];
    for(const [i,spec] of cases.entries()) {
        const row={...spec};
        record.trials.push(row);
        if (spec.assign) {
            const key=firstFreeKey(mappings,spec.assign);
            if (mappings.filter(m=>m.name===spec.binding).length!==1) throw Error("Missing or duplicate binding");
            const rebind=row.rebind={};
            await assignKey(driver,spec.binding,key,i+1,rebind);
            const changed=rebind.bindings=await driver.ev(read);
            if (!confirmAssignment(mappings,changed,spec.binding,key))
                throw Error("Other bindings changed or requested key not set");
            mappings=changed;
        }
        row.letter=physicalKey(mappings,spec.binding);
        const prior=record.trials[i-1];
        if (spec.settings && prior?.kind!=="zoom") throw Error("Settings need a preceding zoom measurement");
        await runInput(driver,spec,row,i+1,cases[i+1]?.settings?.initial);
        if (spec.settings) {
            if (physicalKey(mappings,prior.binding)!==prior.letter) throw Error("Zoom binding changed");
            const retest=row.configuration.retest={letter:prior.letter};
            await runInput(driver,cases[i-1],retest,(i+1)+"-configured",row.configuration.reopened.pending);
            if (!settingEvidence(spec.settings,row.configuration,prior))
                throw Error("Saved option did not match the measured view");
        }
        if (!await driver.ask(`entity @s[gamemode=survival,x=${x+.5},y=${y},z=${z+.5},distance=..0.1]`) ||
            !await driver.ask(center)) throw Error("Input changed test position or target");
        row.confirmed=true;
    }
}
