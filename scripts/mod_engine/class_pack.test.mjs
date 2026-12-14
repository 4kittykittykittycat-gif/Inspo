import assert from "node:assert/strict";
import {execFileSync} from "node:child_process";
import {test} from "node:test";
import {fileURLToPath} from "node:url";
import {gzipSync} from "node:zlib";
import {reader,verify} from "./check_class_pack.mjs";

const api=reader();
const cwd=fileURLToPath(new URL(".",import.meta.url));
const script=String.raw`
import io, sys, zipfile, struct
sys.path.insert(0,".")
from class_pack import pack
f=io.BytesIO()
# Exercise two-slot constants, NUL in modified UTF-8, a long run, a class
# with a two-byte dictionary index, and a compressed ordinary ZIP entry.
def string(b):
    return b"\x01"+struct.pack(">H",len(b))+b
rows=[string(b"example/Test"),b"\x07\0\x01",string(b"java/lang/Object"),b"\x07\0\x03",
      b"\x05"+bytes(8),b"\x06"+bytes(8),string(b"A\xc0\x80B")]
rows += [b"\x03"+bytes(4)]*24
rows += [string(("constant-%d"%i).encode()) for i in range(250)]
rows.append(string(b"Z"*300))
c=struct.pack(">IHHH",0xcafebabe,0,69,len(rows)+3)+b"".join(rows)+struct.pack(">7H",33,2,4,0,0,0,0)
with zipfile.ZipFile(f,"w") as z:
    z.writestr("example/Test.class",c)
    z.writestr("port/example/Test.class",c,compress_type=8)
    z.writestr("port/classes.json",b"{}")
    z.writestr("metadata/empty","")
    z.writestr("data/test/nuage-\u00e9.json",b"42")
original=f.getvalue()
staged=pack(original)
assert pack(original)==staged
sys.stdout.buffer.write(struct.pack("<I",len(original))+original+staged)`;

const output=execFileSync("python3",["-I","-c",script],{cwd});
const boundary=4+output.readUInt32LE();
const zip=output.subarray(4,boundary);
const bytes=output.subarray(boundary);

test("staging preserves every class, literal, file name, empty file and lazy Mixin read",()=>{
    const result=verify(api,zip,bytes);
    assert.equal(result.entries,5);
    assert.equal(result.classes,2);
    assert.equal(result.dictionary,254);
    // Only ZIP compresses one of the fixture classes internally. Compare
    // both downloads with the gzip wrapper applied by the staging script.
    assert.ok(bytes.length<result.bytes);
    assert.ok(gzipSync(bytes).length<gzipSync(zip).length);
    const dir=api.classDirectory(bytes);
    const meta=dir.entries.get("example/Test.class");
    const data=api.materializeLazyBuffer({classPack:dir,meta});
    assert.equal(data[0],202);
    data[0]=1;
    assert.equal(api.extractZipEntry(dir,meta,false)[0],202);
});

test("invalid directory lengths, missing constants and truncated streams fail",()=>{
    const copy=()=>Buffer.from(bytes);
    for(const n of [0,4,11,12,26,bytes.length-1]) assert.throws(()=>api.classDirectory(bytes.subarray(0,n)));
    for(const offset of [4,8,14,18,22,26]) {
        const input=copy();
        input.writeUInt32LE(0xffffffff,offset);
        assert.throws(()=>api.classDirectory(input));
    }
    const broken=copy();
    broken[api.classDirectory(bytes).offsets[0]]=2;
    assert.throws(()=>api.classDirectory(broken),/constant/);
    const extra=Buffer.concat([bytes,Buffer.from([0])]);
    assert.throws(()=>api.classDirectory(extra),/size/);
});

test("out-of-range references, empty runs and truncated or overflowing tokens fail",()=>{
    for (const values of [[0],[255,127],[254,127],[128,128,128,128,16],[128,128,128,128,128,0]]) {
        const input=Buffer.from(bytes);
        const dir=api.classDirectory(input);
        const meta=dir.entries.get("example/Test.class");
        input.set(values,meta.opStart);
        assert.throws(()=>api.extractZipEntry(dir,meta,false),/class pack/i);
    }
    const dir=api.classDirectory(bytes);
    const entry=dir.entries.get("example/Test.class");
    assert.throws(()=>api.extractZipEntry(dir,{...entry,opEnd:entry.opStart+1}),/class pack/i);
    assert.throws(()=>api.materializeLazyBuffer({classPack:dir,meta:{...entry,uncompSize:10}}),/overflow/);
});
