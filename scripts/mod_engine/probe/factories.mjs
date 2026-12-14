// Serialized into the live page or run against a real class pack in Node.
// No game state is mutated. The native half needs the attached Wasm engine.
export function checkFactories(rt=globalThis.__minecraftEngineSite.engine.runtime){
    const df="java/text/DecimalFormat",sy=df+"Symbols",util="net/minecraft/util/Util";
    const object="Ljava/lang/Object;",string="Ljava/lang/String;",symbol="L"+sy+";";
    const consumer="java/util/function/Consumer",supplier="java/util/function/Supplier";
    const create="(L"+supplier+";)"+object,init="("+object+"L"+consumer+";)"+object;
    const ensure=(ok,msg)=>{if(!ok) throw Error(msg);};
    const call=(o,name,desc,...args)=>rt.invokeVirtual(o,name,desc,args);
    const make=(name,key,f)=>({__cls:name,__interfaces:[name],__jsCallable:f,
        __samMethodMap:{[key]:f,__samArity:f.length}});
    const getter=o=>call(o,"getDecimalFormatSymbols","()"+symbol);
    const set=(o,s)=>call(o,"setDecimalFormatSymbols","("+symbol+")V",s);
    const sep=o=>call(o,"getDecimalSeparator","()C");
    const fmt=o=>rt.asJsString(call(o,"format","(D)"+string,1234.5));
    const format=s=>{
        const o=rt.newInstance(df);
        rt.invokeSpecial(o,df,"<init>","("+string+symbol+")V",["#,##0.00",s]);
        return o;
    };
    let supplied=0,consumed=0;
    const locale=rt.getStatic("java/util/Locale","ROOT","Ljava/util/Locale;");
    const symbols=rt.invokeStatic(sy,"getInstance","(Ljava/util/Locale;)"+symbol,[locale]);
    const values={DecimalSeparator:44,GroupingSeparator:95,MinusSign:126,PerMill:8250,
        Percent:38,ZeroDigit:48,Digit:35,PatternSeparator:59,MonetaryDecimalSeparator:58,
        NaN:"unset",Infinity:"unbounded",ExponentSeparator:"exp"};
    const check=o=>{
        for(const [key,value] of Object.entries(values)){
            const text=typeof value==="string";
            const actual=call(o,"get"+key,"()"+(text?string:"C"));
            ensure((text?rt.asJsString(actual):actual)===value,"Lost "+key+" in decimal symbols");
        }
    };
    const original=format(symbols);
    const made=rt.invokeStatic(util,"make",create,[make(supplier,"get()"+object,()=>{
        ++supplied;
        return original;
    })]);
    const result=rt.invokeStatic(util,"make",init,[made,make(consumer,"accept("+object+")V",o=>{
        ++consumed;
        ensure(o===original && o.__e===undefined,"Factory changed its argument");
        for(const [key,value] of Object.entries(values))
            call(symbols,"set"+key,"("+(typeof value==="string"?string:"C")+")V",value);
        set(o,symbols);
    })]);
    ensure(result===original && supplied===1 && consumed===1,"Factory identity or callback count");
    check(getter(result));
    const report={supplied,consumed,local:fmt(result)};
    ensure(report.local==="1_234,50","Incorrect local format "+report.local);
    const ref=rt._engine.toE(result);
    ensure(ref && ref===result.__e,"Missing native formatter");
    check(getter(result));
    set(result,symbols);
    ensure(symbols.__e!==undefined,"Missing native symbols");
    call(symbols,"setDecimalSeparator","(C)V",33);
    ensure(sep(symbols)===33 && sep(getter(result))===44,"Native formatter did not clone symbols");
    const returned=getter(result);
    check(returned);
    report.roundtrip=fmt(format(returned));
    ensure(report.roundtrip===report.local,"Incorrect round trip "+report.roundtrip);
    ensure(fmt(result)===report.local,"Wrong format on a native receiver");
    set(result,symbols);
    ensure(fmt(result)==="1_234!50","Formatter did not see updated native symbols");
    call(result,"applyPattern","("+string+")V","0.0");
    ensure(fmt(result)==="1234!5","Formatter did not see updated native pattern");
    report.nativeProperties=Object.keys(values).length;
    return report;
}
