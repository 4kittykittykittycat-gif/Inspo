// Capture only from trusted, locked mods. Initialize a declared Java field
// in the staged client and record the registrations it actually makes.
// Keep this output local. It includes original shader source from the JARs.
import {createHash} from "node:crypto";
import {readFileSync,writeFileSync} from "node:fs";
import {join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {emitter} from "../translation_scan.mjs";
import {loadEngine} from "./native_engine.mjs";

const sha256=bytes=>createHash("sha256").update(bytes).digest("hex");
const type="com/mojang/renderpearl/api/pipeline/RenderPipeline";
const shaderFile={VERTEX:"vsh",FRAGMENT:"fsh"};

export function captureSources(pipelines,read) {
    const sources=new Map(),locations=new Set();
    for (const {location,shaders} of pipelines) {
        if (!location || locations.has(location)) throw Error("Duplicate or missing pipeline location "+location);
        locations.add(location);
        if (!shaders?.VERTEX || !shaders.FRAGMENT) throw Error("Expected a shader pair for "+location);
        for (const [stage,id] of Object.entries(shaders)) {
            if (!Object.hasOwn(shaderFile,stage) || typeof id!=="string" ||
                !/^[a-z0-9_.-]+:[a-z0-9_./-]+$/.test(id) || id.includes("..") || /(?:^|[:/])\.?($|\/)/.test(id)) throw Error("Unsupported stage "+stage+" "+id);
            const key=id+"|"+stage;
            if (sources.has(key)) continue;
            const [space,name]=id.split(":");
            const entry="assets/"+space+"/shaders/"+name+"."+shaderFile[stage];
            const bytes=read(entry);
            if (!bytes && space==="minecraft") continue;
            if (!bytes?.length) throw Error("Missing shader "+entry);
            const source=new TextDecoder("utf-8",{fatal:true,ignoreBOM:true}).decode(bytes);
            if (!source.trim()) throw Error("Empty shader "+entry);
            sources.set(key,source);
        }
    }
    if (!locations.size) throw Error("No new render pipeline registrations");
    return Object.fromEntries([...sources].sort(([a],[b])=>a.localeCompare(b)));
}

export function captureField(symbol,parse,read) {
    if (!/^[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*#[A-Za-z_$][\w$]*$/.test(symbol))
        throw Error("Expected a fully qualified class and static pipeline field separated by #");
    const [name,field]=symbol.split("#"),owner=name.replaceAll(".","/");
    const file=read(owner+".class");
    if (!file) throw Error("No class in selected archives for "+name);
    const cls=parse(file);
    if (cls.name!==owner || !cls.fields.some(f=>f.name===field && f.descriptor==="L"+type+";" && (f.accessFlags&8)))
        throw Error("Not a declared static render pipeline "+symbol);
    return {owner,field};
}

// A field that aliases an existing pipeline is not a new registration.
// Compare by location since wrapped JVM references can differ across calls.
export function registrations(before,after,requested,location) {
    const old=new Set(before.map(location)),current=new Set();
    const added=after.filter(item=>{
        const key=location(item);
        if (!key || current.has(key)) throw Error("Duplicate or missing registration "+key);
        current.add(key);
        return !old.has(key);
    });
    for (const key of old) if (!current.has(key)) throw Error("Lost pipeline "+key);
    for (const item of requested) {
        const key=location(item);
        if (!current.has(key) || old.has(key)) throw Error("No new registration for "+key);
    }
    return added;
}

export function describePipeline(rt,o) {
    const call=(obj,name,desc,...args)=>rt.invokeVirtual(obj,name,desc,args);
    const val=(s)=>s==null?null:typeof s==='string'?s:call(s,"toString","()Ljava/lang/String;");
    const collect=a=>Array.from(call(a,"toArray","()[Ljava/lang/Object;"));
    const prop=(obj,name,type)=>call(obj,name,"()L"+type+";");
    const arr=(obj,name)=>collect(prop(obj,name,"java/util/List"));
    const map=m=>Object.fromEntries(collect(prop(m,"entrySet","java/util/Set")).map(e=>
        [val(prop(e,"getKey","java/lang/Object")),val(prop(e,"getValue","java/lang/Object"))]));
    const enums="com/mojang/renderpearl/api/",p=enums+"pipeline/";
    const d=prop(o,"getShaderDefines","net/minecraft/client/renderer/ShaderDefines");
    return {
        location:val(prop(o,"getLocation","net/minecraft/resources/Identifier")),
        shaders:map(prop(o,"getShaders","java/util/Map")),
        defines:map(prop(d,"values","java/util/Map")),
        flags:collect(prop(d,"flags","java/util/Set")).map(val).sort(),
        layouts:arr(o,"getBindGroupLayouts").map(g=>arr(g,"uniforms").map(u=>({
            name:val(prop(u,"name","java/lang/String")),type:val(prop(u,"type",p+"UniformType")),
            format:val(prop(u,"gpuFormat",enums+"GpuFormat"))
        }))),
        formats:arr(o,"getVertexFormatBindings").flatMap((v,index)=>v==null?[]:[{
            index,step:call(v,"getStepRate","()I"),size:call(v,"getVertexSize","()I"),
            elements:arr(v,"getElements").map(e=>({
                name:val(prop(e,"name","java/lang/String")),offset:call(e,"offset","()I"),
                format:val(prop(e,"format",enums+"GpuFormat"))
            }))
        }]),
        colors:arr(o,"getColorTargetStates").map(val),
        depth:val(prop(o,"getDepthStencilState",p+"DepthStencilState")),
        topology:val(prop(o,"getPrimitiveTopology",p+"PrimitiveTopology")),
        mode:val(prop(o,"getPolygonMode",p+"PolygonMode")),
        cull:!!call(o,"isCull","()Z"),
        push:call(o,"pushConstantSize","()I")
    };
}

async function main() {
    const {values:{site,target,field,out}}=parseArgs({options:{
        site:{type:"string"},target:{type:"string",multiple:true},field:{type:"string",multiple:true},out:{type:"string"}
    }});
    if (!site || !target?.length || !field?.length || !out)
        throw Error("Pass --site DIR --target SLUG --field 'package.Holder#FIELD' --out build/capture.json");
    const raw=readFileSync(new URL("../corpus-26.3.lock.json",import.meta.url)),lock=JSON.parse(raw);
    const files=new Map();
    for (const slug of target) {
        const row=Object.values(lock.targets).find(t=>t.slug===slug);
        if (!row) throw Error("Unknown locked target "+slug);
        for (const version of row.versions) {
            const f=lock.files[version],prev=files.get(f.projectId);
            if (prev && f.sha256!==prev.sha256) throw Error("Conflicting versions of "+f.slug);
            files.set(f.projectId,f);
        }
    }
    const archives=[...files.values()].map(f=>{
        const bytes=readFileSync(join("build/mod-corpus/jars",f.sha1+".jar"));
        if (sha256(bytes)!==f.sha256) throw Error("Archive digest mismatch "+f.filename);
        return {filename:f.filename,bytes};
    });
    const zip=emitter(readFileSync(join(site,"minecraft-web-jvm-translator.js"),"utf8"));
    const dirs=archives.map(a=>zip.classDirectory(a.bytes));
    function read(name) {
        let found;
        for (const dir of dirs) {
            const entry=dir.entries.get(name);
            if (!entry) continue;
            const bytes=zip.extractZipEntry(dir,entry);
            if (found && sha256(bytes)!==sha256(found)) throw Error("Conflicting resource "+name);
            found=bytes;
        }
        return found;
    }
    const fields=field.map(s=>captureField(s,zip.parse,read));
    const rt=await loadEngine(site,{archives,assets:true});
    const call=(o,n,d)=>rt.invokeVirtual(o,n,d,[]);
    const registered=()=>["requiredPipelines","optionalPipelines"].flatMap(n=>{
        const values=rt.invokeStatic("net/minecraft/client/renderer/RenderPipelines",n,"()Ljava/util/List;",[]);
        return Array.from(call(values,"toArray","()[Ljava/lang/Object;"));
    });
    const location=p=>call(call(p,"getLocation","()Lnet/minecraft/resources/Identifier;"),"toString","()Ljava/lang/String;");
    const before=registered();
    const requested=fields.map(({owner,field})=>{
        const pipeline=rt.getStatic(owner,field,"L"+type+";");
        if (pipeline==null) throw Error("Uninitialized pipeline "+owner+"."+field);
        return pipeline;
    });
    const pipelines=registrations(before,registered(),requested,location).map(p=>describePipeline(rt,p))
        .sort((a,b)=>a.location.localeCompare(b.location));
    const sources=captureSources(pipelines,read);
    const capture={schema:1,corpus:sha256(raw),archives:[...files.values()].map(f=>f.sha256),field,pipelines,sources};
    writeFileSync(out,JSON.stringify(capture,null,2)+"\n",{flag:"wx"});
    console.log(pipelines.length,"pipelines,",Object.keys(sources).length,"additional shader sources");
}

if (process.argv[1]===fileURLToPath(import.meta.url)) await main();
