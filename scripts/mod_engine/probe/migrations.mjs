// Execute the game's installed DataFixer on fresh NBT. The live probe never
// registers a fix, redirects a method or writes a save. Arguments and expected
// values come from the case file. Keep checkMigrations serializable for CDP.
export function readMigrations(rows) {
    if (!Array.isArray(rows) || !rows.length) throw Error("Missing migration cases");
    const id=/^[a-z0-9_.-]+:[a-z0-9_./-]+$/;
    return rows.map(row=>{
        const {kind,input,expected,from,to,entity,field}=row || {};
        const nested=kind==="entity";
        if (!["item","structure","entity"].includes(kind) || Object.keys(row).length!==(nested?7:5) ||
            nested && (typeof entity!=="string" || !id.test(entity) || typeof field!=="string" || !/^[a-zA-Z_]+$/.test(field)) ||
            ![input,expected].every(k=>typeof k==="string" && id.test(k)) ||
            ![from,to].every(v=>Number.isSafeInteger(v) && v>=0 && v<=0x7fffffff) || from>to)
            throw Error("Invalid migration case");
        return nested?{kind,input,expected,from,to,entity,field}:{kind,input,expected,from,to};
    });
}

export function checkMigrations(cases,rt=globalThis.__minecraftEngineSite.engine.runtime) {
    const df="net/minecraft/util/datafix/",fixers=df+"DataFixers",types=df+"DataFixTypes";
    const cm="com/mojang/datafixers/",fixer=cm+"DataFixer",ref=cm+"DSL$TypeReference";
    const dyn="com/mojang/serialization/Dynamic",nbt="net/minecraft/nbt/",tag=nbt+"CompoundTag";
    const list=nbt+"ListTag",str="Ljava/lang/String;";
    const call=(o,n,d,...a)=>rt.invokeVirtual(o,n,d,a);
    const make=(name,desc="()V",...a)=>{
        const o=rt.newInstance(name);
        rt.invokeSpecial(o,name,"<init>",desc,a);
        return o;
    };
    const get=()=>rt.invokeStatic(fixers,"getDataFixer","()L"+fixer+";",[]);
    const f=get();
    if (!f || get()!==f) throw Error("Inconsistent shared data fixer");
    const put=(o,k,v)=>call(o,"putString","("+str+str+")V",k,v);
    const text=(o,k)=>rt.asJsString(call(o,"getStringOr","("+str+str+")"+str,k,""));
    function item(input,from,to) {
        const type=rt.getStatic(df+"fixes/References","ITEM_STACK","L"+ref+";");
        const ops=rt.getStatic(nbt+"NbtOps","INSTANCE","L"+nbt+"NbtOps;");
        const src=make(tag);
        put(src,"id",input);
        const value=make(dyn,"(Lcom/mojang/serialization/DynamicOps;Ljava/lang/Object;)V",ops,src);
        const out=rt.invokeInterface(f,fixer,"update","(L"+ref+";L"+dyn+";II)L"+dyn+";",[type,value,from,to]);
        return text(call(out,"getValue","()Ljava/lang/Object;"),"id");
    }
    function structure({input,from,to,entity,field}) {
        const type=rt.getStatic(types,"STRUCTURE","L"+types+";");
        // Use the Wasm caller. The installed fixer must survive a round trip
        // through the native interface proxy and return real CompoundTags.
        const update=rt._engine.own(types,"update(L"+fixer+";L"+tag+";II)L"+tag+";");
        const compound=(o,k)=>call(o,"getCompoundOrEmpty","("+str+")L"+tag+";",k);
        const insert=(o,k,v)=>call(o,"put","("+str+"L"+nbt+"Tag;)L"+nbt+"Tag;",k,v);
        const src=make(tag),state=make(tag),entries=make(list);
        const name=v=>v<5006?"Name":"id",props=v=>v<5006?"Properties":"properties";
        put(state,name(from),input);
        let element=state;
        if (entity) {
            const data=make(tag),properties=make(tag);
            put(properties,"level","0");
            insert(state,props(from),properties);
            put(data,"id",entity);
            insert(data,field,state);
            element=make(tag);
            insert(element,"nbt",data);
        }
        const key=entity?"entities":"palette";
        call(entries,"add","(Ljava/lang/Object;)Z",element);
        insert(src,key,entries);
        const out=update(rt,type,f,src,from,to);
        const result=call(out,"getListOrEmpty","("+str+")L"+list+";",key);
        if (call(result,"size","()I")!==1) throw Error("Unexpected size of "+key);
        const first=call(result,"getCompoundOrEmpty","(I)L"+tag+";",0);
        const fixed=entity?compound(compound(first,"nbt"),field):first;
        if (entity && text(compound(fixed,props(to)),"level")!=="0") throw Error("Lost "+field+" properties");
        return text(fixed,name(to));
    }
    return cases.map(({expected,...row})=>{
        const {kind,input,from,to}=row;
        const actual=kind==="item"?item(input,from,to):structure(row);
        if (actual!==expected) throw Error(kind+" "+input+" "+from+" -> "+to+" gave "+actual+", expected "+expected);
        return {...row,actual};
    });
}
