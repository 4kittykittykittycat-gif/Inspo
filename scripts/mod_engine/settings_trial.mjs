// Read-only inspection of a searchable mod list and an integer option.
// The driver uses Chrome input to select, edit and save. It never calls
// a screen handler or a configuration setter.
export function readSettings(spec,r=globalThis.__minecraftEngineSite.engine.runtime) {
    const mc="net/minecraft/client/Minecraft",gui="net/minecraft/client/gui/";
    const base=gui+"screens/Screen",widgets=gui+"components/",abstract=widgets+"AbstractWidget";
    const mods="com/terraformersmc/modmenu/",listScreen=mods+"gui/ModsScreen";
    const entry=mods+"gui/widget/entries/ModListEntry",modType=mods+"util/mod/Mod";
    const api="dev/isxander/yacl3/",ui=api+"gui/",config=ui+"YACLScreen",tabClass=config+"$CategoryTab";
    const ref=name=>"L"+name+";";
    const get=(o,c,k,t)=>r.getField(o,c,k,ref(t));
    const call=(o,k,d="()I",a=[])=>r.invokeVirtual(o,k,d,a);
    const read=(o,k,t)=>call(o,k,"()"+ref(t));
    const iface=(o,c,k,d,a=[])=>r.invokeInterface(o,c,k,d,a);
    const text=c=>String(call(c,"getString","()Ljava/lang/String;"));
    const client=r.invokeStatic(mc,"getInstance","()"+ref(mc),[]);
    const screen=read(get(client,mc,"gui",gui+"Gui"),"screen",base);
    if (!screen) return null;
    const w=r.getField(screen,base,"width","I"),h=r.getField(screen,base,"height","I");
    const point=(x,y)=>x>=0 && y>=0 && x<w && y<h ?
        [Math.round(x*innerWidth/w),Math.round(y*innerHeight/h)] : null;
    const button=b=>b && r.getField(b,abstract,"visible","Z") && r.getField(b,abstract,"active","Z") ?
        point(call(b,"getX")+call(b,"getWidth")/2,call(b,"getY")+call(b,"getHeight")/2) : null;
    function rows(list) {
        const all=read(list,"children","java/util/List");
        const n=iface(all,"java/util/List","size","()I");
        if (!Number.isInteger(n) || n<0 || n>4096) throw Error("Invalid settings list size");
        return Array.from({length:n},(_,i)=>iface(all,"java/util/List","get","(I)Ljava/lang/Object;",[i]));
    }
    if (r.isInstanceOf(screen,listScreen)) {
        const field=k=>get(screen,listScreen,k,widgets+(k==="searchBox"?"EditBox":"SpriteIconButton"));
        const list=get(screen,listScreen,"modList",mods+"gui/widget/ModListWidget");
        const name=e=>e && String(iface(read(e,"getMod",modType),modType,"getId","()Ljava/lang/String;"));
        const box=field("searchBox");
        if (!box || !list) return null;
        const selected=name(read(screen,"getSelectedEntry",entry));
        const ids=rows(list).map(e=>r.isInstanceOf(e,entry)?name(e):null);
        let choose=null;
        if (ids.length===1 && ids[0]===spec.provider) {
            const y=call(list,"getRowTop","(I)I",[0])+9;
            if (y>=call(list,"getY") && y<call(list,"getY")+call(list,"getHeight"))
                choose=point(call(list,"getRowLeft")+call(list,"getRowWidth")/2,y);
        }
        return {view:"list",query:String(call(box,"getValue","()Ljava/lang/String;")),search:button(box),
            ids,selected,choose,configure:button(field("configureButton"))};
    }
    if (!r.isInstanceOf(screen,config)) return {view:r._getClassName(screen)};
    const tabs=widgets+"tabs/",manager=get(screen,config,"tabManager",tabs+"TabManager");
    const tab=manager && read(manager,"getCurrentTab",tabs+"Tab");
    if (!tab || !r.isInstanceOf(tab,tabClass)) return null;
    const holder=get(tab,tabClass,"optionList",ui+"WidgetAndType");
    if (!holder) return null;
    const list=iface(holder,ui+"WidgetAndType","getType","()Ljava/lang/Object;");
    const optionEntry=ui+"OptionListWidget$OptionEntry",optionType=api+"api/Option";
    const labels=[];
    let selected;
    for (const item of rows(list)) {
        if (!r.isInstanceOf(item,optionEntry)) continue;
        const option=get(item,optionEntry,"option",optionType);
        const query=(k,d)=>iface(option,optionType,k,"()"+d);
        const label=text(query("name","Lnet/minecraft/network/chat/Component;"));
        labels.push(label);
        if (label!==spec.option) continue;
        if (selected) throw Error("Duplicate settings option");
        const widget=get(item,optionEntry,"widget",ui+"AbstractWidget");
        const slider=ui+"controllers/slider/SliderControllerElement",dimension=api+"api/utils/Dimension";
        if (!r.isInstanceOf(widget,slider)) throw Error("Expected a numeric slider");
        const bounds=get(widget,slider,"sliderBounds",dimension);
        if (!bounds) return null;
        const number=k=>call(iface(bounds,dimension,k,"()Ljava/lang/Number;"),"intValue");
        const x=number("x"),y=number("y"),width=number("width"),height=number("height");
        const pending=call(query("pendingValue","Ljava/lang/Object;"),"intValue");
        const save=get(tab,tabClass,"saveFinishedButton",widgets+"Button");
        selected={label,pending,changed:!!query("changed","Z"),enabled:!!query("available","Z"),
            slider:width>2 && height>1 ? point(x+width*spec.fraction,y+height/2) : null,
            save:button(save),saveLabel:save && text(read(save,"getMessage","net/minecraft/network/chat/Component"))};
    }
    return {view:"settings",labels,...selected};
}

export function validSetting(s) {
    return s && typeof s==="object" && Object.keys(s).length===5 &&
        typeof s.provider==="string" && /^[a-z][a-z0-9_-]{1,63}$/.test(s.provider) &&
        typeof s.search==="string" && /^[a-z0-9 ]{1,48}$/.test(s.search) &&
        typeof s.option==="string" && s.option.trim().length>0 && s.option.length<=100 &&
        Number.isInteger(s.initial) && s.initial>=2 && s.initial<=100 &&
        Number.isFinite(s.fraction) && s.fraction>=0.05 && s.fraction<=0.95;
}

export async function configure(driver,spec,index,out) {
    const {waitEv,click,typeText,sleep,shot,key}=driver;
    const expr="("+readSettings+")("+JSON.stringify(spec)+")";
    const wait=(fn,label)=>waitEv("((s)=>s&&("+fn+")(s)&&s)("+expr+")",25000,label);
    const list=s=>s.view==="list" && s.search;
    const unique=s=>s.view==="list" && s.ids.length===1 && s.choose;
    const setting=s=>s.view==="settings" && s.enabled && s.slider && !s.changed;
    const prefix="option-"+index+"-";
    const initial=out.initial=await wait(list,"mod list search");
    if (initial.query || initial.ids.length<2) throw Error("Expected an unfiltered mod list");
    await click(...initial.search);
    await typeText(spec.search);
    const filtered=out.filtered=await wait(unique,"one filtered mod");
    if (filtered.query!==spec.search) throw Error("Incomplete search");
    await click(...filtered.choose);
    const selected=out.selected=await wait(s=>s.view==="list" && s.selected===s.ids[0] && s.configure,"configurable result");
    await shot(prefix+"selection");
    await click(...selected.configure);
    const before=out.before=await wait(setting,"visible option");
    if (before.pending!==spec.initial) throw Error("Unexpected initial value");
    await shot(prefix+"before");
    await click(...before.slider);
    const changed=out.changed=await wait(s=>s.view==="settings" && s.changed && s.save,"unsaved option");
    if (changed.pending===before.pending || changed.pending<2) throw Error("Ineffective option change");
    await shot(prefix+"changed");
    await click(...changed.save);
    const saved=out.saved=await wait(s=>s.view==="settings" && s.enabled && !s.changed && s.save,
        "committed settings with Done button");
    if (saved.pending!==changed.pending || saved.label!==spec.option || saved.saveLabel!==before.saveLabel ||
        saved.saveLabel===changed.saveLabel) throw Error("Unconfirmed settings save");
    await shot(prefix+"saved");
    await click(...saved.save);
    const returned=out.returned=await wait(list,"return to mod list");
    if (returned.selected!==spec.provider || !returned.configure) throw Error("Lost configured selection");
    await click(...returned.configure);
    out.reopened=await wait(setting,"reopened option");
    if (out.reopened.pending!==changed.pending) throw Error("Saved value differs");
    await sleep(500);
    await shot(prefix+"reopened");
    await key("Escape","Escape",27);
    await wait(list,"return after confirming option");
}

// Match the configured factor against the independent camera measurement,
// including the return to an unchanged baseline on release.
export function settingEvidence(spec,out,prior) {
    if (!validSetting(spec) || !out || prior?.kind!=="zoom" || prior.confirmed!==true) return false;
    const {initial,filtered,selected,before,changed,saved,returned,reopened,retest}=out;
    const point=p=>Array.isArray(p) && p.length===2 && p.every(n=>Number.isInteger(n) && n>=0);
    const visible=s=>s?.view==="list" && Array.isArray(s.ids) && s.ids.includes(spec.provider);
    const narrowed=s=>visible(s) && s.ids.length===1 && s.query===spec.search && point(s.choose);
    const configured=s=>visible(s) && s.selected===spec.provider && point(s.configure);
    const option=(s,dirty)=>s?.view==="settings" && s.enabled===true && s.label===spec.option &&
        Number.isInteger(s.pending) && s.pending>=2 && s.changed===dirty && point(s.slider);
    const matches=(r,factor)=>r && [r.before,r.active,r.restored].every(Number.isFinite) && r.before>=30 && r.before<=120 && r.active>0 &&
        Math.abs(r.before/factor-r.active)<.05 && Math.abs(r.restored-r.before)<.05;
    return !!(visible(initial) && initial.ids.length>=2 && initial.query==="" && point(initial.search) &&
        narrowed(filtered) && narrowed(selected) && configured(selected) && configured(returned) &&
        option(before,false) && before.pending===spec.initial && option(changed,true) && point(changed.save) &&
        changed.pending!==spec.initial && option(saved,false) && saved.pending===changed.pending &&
        point(saved.save) && typeof saved.saveLabel==="string" && saved.saveLabel.length>0 &&
        saved.saveLabel===before.saveLabel && typeof changed.saveLabel==="string" &&
        changed.saveLabel.length>0 && saved.saveLabel!==changed.saveLabel && option(reopened,false) && reopened.pending===changed.pending &&
        matches(prior,spec.initial) && matches(retest,changed.pending) && retest.letter===prior.letter &&
        retest.before===prior.before && Math.abs(retest.active-prior.active)>.1);
}
