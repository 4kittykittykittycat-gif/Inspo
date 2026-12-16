// Compare the same ImageIO service provider on the JDK and in the staged
// mod engine. Only explicitly named, trusted nested libraries go on the JVM
// class path. Neither successful decoding nor a match is a gameplay verdict.
import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {createHash} from "node:crypto";
import {mkdtempSync,readFileSync,rmSync,writeFileSync} from "node:fs";
import {tmpdir} from "node:os";
import {delimiter,join} from "node:path";
import {fileURLToPath} from "node:url";
import {parseArgs} from "node:util";
import {emitter} from "../translation_scan.mjs";
import {loadEngine} from "./native_engine.mjs";

const {values:{site,reader,provider,library,assets,suffix}}=parseArgs({options:{
    site:{type:"string"},reader:{type:"string"},provider:{type:"string"},
    library:{type:"string",multiple:true},assets:{type:"string"},suffix:{type:"string"}
}});
if (!site || !reader || !provider || !library || !assets || !suffix)
    throw Error("Pass --site PATH --reader SLUG --provider SPI --library FILE [--library ...] --assets SLUG --suffix .EXT");
const lock=JSON.parse(readFileSync(new URL("../corpus-26.3.lock.json",import.meta.url)));
const zip=emitter(readFileSync(join(site,"minecraft-web-jvm-translator.js"),"utf8"));
const target=slug=>{
    const row=Object.values(lock.targets).find(t=>t.slug===slug);
    if (!row) throw Error("Unknown target "+slug);
    return row.versions.map(v=>lock.files[v]);
};
function archive(file) {
    const bytes=readFileSync(join("build/mod-corpus/jars",file.sha1+".jar"));
    assert.equal(createHash("sha256").update(bytes).digest("hex"),file.sha256,file.filename);
    return {filename:file.filename,bytes};
}
const files=target(reader),archives=files.map(archive);
const folder=zip.classDirectory(archives[files.findIndex(f=>f.slug===reader)].bytes);
const images=zip.classDirectory(archive(target(assets).find(f=>f.slug===assets)).bytes);
const names=[...images.entries.keys()].filter(n=>n.startsWith("assets/") && n.endsWith(suffix)).sort();
assert.ok(names.length,"No matching textures");
const dir=mkdtempSync(join(tmpdir(),"webcraft-images-"));
try {
    const unpack=(source,name,file)=>{
        const path=join(dir,file);
        assert.ok(source.entries.has(name),"Missing "+name);
        writeFileSync(path,zip.extractZipEntry(source,source.entries.get(name)),{flag:"wx"});
        return path;
    };
    const jars=library.map((name,i)=>{
        if (!/^[\w.+-]+\.jar$/.test(name)) throw Error("Expected a nested JAR filename");
        return unpack(folder,"META-INF/jars/"+name,i+".jar");
    });
    const inputs=names.map((n,i)=>unpack(images,n,i+".img"));
    const source=fileURLToPath(new URL("ImageReference.java",import.meta.url));
    execFileSync("java",["-Djava.awt.headless=true","-cp",jars.join(delimiter),source,provider,...inputs],{stdio:"inherit"});
    const rt=await loadEngine(site,{archives,side:"client"});
    const make=(name,desc="()V",...args)=>{
        const obj=rt.newInstance(name);
        rt.invokeSpecial(obj,name,"<init>",desc,args);
        return obj;
    };
    const call=(obj,name,desc,...args)=>rt.invokeVirtual(obj,name,desc,args);
    let frames=0,pixels=0;
    for (const [i,name] of names.entries()) {
        const data=new Int8Array(readFileSync(inputs[i]));
        data.__cls="[B";
        data.__elemType="B";
        const input=make("java/io/ByteArrayInputStream","([B)V",data);
        const stream=rt.invokeStatic("javax/imageio/ImageIO","createImageInputStream",
            "(Ljava/lang/Object;)Ljavax/imageio/stream/ImageInputStream;",[input]);
        const spi=make(provider.replaceAll(".","/"));
        const decoder=call(spi,"createReaderInstance","()Ljavax/imageio/ImageReader;");
        const ref=readFileSync(inputs[i]+".argb");
        let offset=0;
        const next=()=>{const v=ref.readInt32BE(offset);offset+=4;return v;};
        try {
            call(decoder,"setInput","(Ljava/lang/Object;)V",stream);
            const count=call(decoder,"getNumImages","(Z)I",1);
            assert.equal(count,next(),name+" frame count");
            for (let j=0;j<count;j++) {
                const image=call(decoder,"read","(I)Ljava/awt/image/BufferedImage;",j);
                const w=next(),h=next(),type=next(),label=name+" frame "+j;
                assert.equal(call(image,"getWidth","()I"),w,label+" width");
                assert.equal(call(image,"getHeight","()I"),h,label+" height");
                assert.equal(call(image,"getType","()I"),type,label+" type");
                const rgb=call(image,"getRGB","(IIII[III)[I",0,0,w,h,null,0,w);
                assert.equal(rgb.length,w*h,label+" pixel count");
                for (let k=0;k<rgb.length;k++) {
                    const expected=next();
                    if (rgb[k]!==expected) assert.equal(rgb[k],expected,label+" pixel "+k%w+","+Math.floor(k/w));
                }
                pixels+=rgb.length;
                frames++;
            }
            assert.equal(offset,ref.length,name+" unread reference bytes");
        } finally {
            call(stream,"close","()V");
            call(decoder,"dispose","()V");
        }
    }
    console.log(names.length,"images,",frames,"frames,",pixels,"ARGB pixels matched");
} finally {
    rmSync(dir,{recursive:true,force:true});
}
