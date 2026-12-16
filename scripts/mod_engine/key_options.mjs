// Resolve the target in the visible options list and use normal mouse,
// wheel and keyboard events. The browser profile is private to this run.
import {screenProbe} from "./screen_probe.mjs";
import {menuPoint} from "./menus.mjs";

export function validKeys(choice) {
    const keys=Array.isArray(choice)?choice:[choice];
    return keys.length>=1 && keys.length<=26 && new Set(keys).size===keys.length &&
        Array.from(keys).every(k=>typeof k==="string" && /^[A-Z]$/.test(k));
}

// Options are in the frozen case, never supplied by the page. Select
// before driving the screen and independently repeat during the audit.
export function firstFreeKey(before,choice) {
    if (!validKeys(choice) || !Array.isArray(before)) throw Error("Invalid binding choices");
    const used=new Set(before.filter(m=>!m.unbound).map(m=>m.code));
    const key=(Array.isArray(choice)?choice:[choice]).find(k=>!used.has("key.keyboard."+k.toLowerCase()));
    if (!key) throw Error("All requested keys are already occupied");
    return key;
}

export function confirmAssignment(before,after,binding,letter) {
    if (!Array.isArray(before) || !Array.isArray(after) || before.length!==after.length ||
        typeof letter!=="string" || !/^[A-Z]$/.test(letter)) return false;
    const code="key.keyboard."+letter.toLowerCase();
    if (before.some(m=>!m.unbound && m.code===code) || before.filter(m=>m.name===binding).length!==1)
        return false;
    return after.every((v,i)=>v.name===before[i].name && (v.name===binding ?
        !v.unbound && v.code===code : v.code===before[i].code && v.unbound===before[i].unbound));
}

// Self-contained for use in the page. An off-screen row's button can
// retain its old coordinates, so use the row bounds to decide when to click.
export function bindRow(binding,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const root="net/minecraft/client/",mc=root+"Minecraft",gui=root+"gui/";
    const controls=gui+"screens/options/controls/",listClass=controls+"KeyBindsList",base=gui+"screens/Screen";
    const keyType=root+"KeyMapping",screenClass=controls+"KeyBindsScreen",entryClass=listClass+"$KeyEntry";
    const call=(o,m,d="()I",a=[])=>r.invokeVirtual(o,m,d,a);
    const client=r.invokeStatic(mc,"getInstance","()L"+mc+";",[]);
    const view=r.getField(client,mc,"gui","L"+gui+"Gui;");
    const screen=call(view,"screen","()L"+base+";");
    if (!screen || !r.isInstanceOf(screen,screenClass)) return null;
    const list=r.getField(screen,screenClass,"keyBindsList","L"+listClass+";");
    if (!list) return null;
    const selected=r.getField(screen,screenClass,"selectedKey","L"+keyType+";");
    const name=m=>String(call(m,"getName","()Ljava/lang/String;"));
    const rows=call(list,"children","()Ljava/util/List;");
    const size=r.invokeInterface(rows,"java/util/List","size","()I",[]);
    if (!Number.isInteger(size) || size<1 || size>2048) throw Error("Invalid key list size");
    const w=r.getField(screen,base,"width","I"),h=r.getField(screen,base,"height","I");
    const point=(x,y)=>[Math.round(x*innerWidth/w),Math.round(y*innerHeight/h)];
    const top=call(list,"getY"),bottom=top+call(list,"getHeight"),middle=(top+bottom)/2;
    let found;
    for (let i=0;i<size;i++) {
        const row=r.invokeInterface(rows,"java/util/List","get","(I)Ljava/lang/Object;",[i]);
        if (!r.isInstanceOf(row,entryClass)) continue;
        const key=r.getField(row,entryClass,"key","L"+keyType+";");
        if (name(key)!==binding) continue;
        if (found) throw Error("Duplicate key list row "+binding);
        const button=r.getField(row,entryClass,"changeButton","L"+gui+"components/Button;");
        const rowY=call(list,"getRowTop","(I)I",[i]);
        const x=call(button,"getX")+call(button,"getWidth")/2;
        const y=call(button,"getY"),height=call(button,"getHeight");
        const visible=rowY>=top && rowY+height<=bottom && y>=top && y+height<=bottom &&
            Math.abs(y-rowY)<height && x>0 && x<w && height>0 &&
            r.getField(button,gui+"components/AbstractWidget","visible","Z") &&
            r.getField(button,gui+"components/AbstractWidget","active","Z");
        found={index:i,rowY,scroll:point(w/2,middle),distance:rowY+height/2-middle,
            point:visible ? point(x,y+height/2) : null,selected:selected?name(selected):null};
    }
    return found || null;
}

export function scrollDelta(distance) {
    if (!Number.isFinite(distance) || !distance) throw Error("Invalid key row distance");
    return Math.sign(distance)*100*Math.min(16,Math.max(1,Math.floor(Math.abs(distance)/16)));
}

export async function assignKey(driver,binding,letter,index,record) {
    const {key,click,waitEv,sleep,move,scroll,shot,inWorld}=driver;
    const escape=()=>key("Escape","Escape",27);
    const inspect="("+screenProbe+")(\"actions\")";
    const screen=name=>"((v)=>v?.name==="+JSON.stringify(name)+"&&v)("+inspect+")";
    await escape();
    for (const [name,label] of [["PauseScreen","Options..."],["OptionsScreen","Controls..."],["ControlsScreen","Key Binds..."]]) {
        const s=await waitEv(screen(name),20000,name);
        await click(...menuPoint(s,{button:label}));
    }
    const read="("+bindRow+")("+JSON.stringify(binding)+")";
    record.path=[];
    for (let pass=0;pass<32;pass++) {
        await sleep(350);
        const row=await waitEv(read,20000,"key list entry for "+binding);
        record.path.push(row);
        if (row.selected) throw Error("A key was already being edited");
        if (row.point) {
            await shot("binding-"+index+"-before");
            await click(...row.point);
            record.selected=await waitEv("((v)=>v?.selected==="+JSON.stringify(binding)+"&&v)("+read+")",10000,"selected key");
            await key(letter.toLowerCase(),"Key"+letter,letter.charCodeAt(0));
            await waitEv("((v)=>v&&v.selected===null)("+read+")",10000,"accepted key");
            await sleep(500);
            await shot("binding-"+index+"-after");
            for (const name of ["ControlsScreen","OptionsScreen","PauseScreen"]) {
                await escape();
                await waitEv(screen(name),20000,"back to "+name);
            }
            await escape();
            await waitEv(inWorld,20000,"return from key bindings");
            return;
        }
        await move(...row.scroll);
        await scroll(...row.scroll,scrollDelta(row.distance));
    }
    throw Error("Key binding stayed outside the visible list");
}
