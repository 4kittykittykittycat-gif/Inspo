import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import vm from "node:vm";

const file=new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-bridge.js",import.meta.url);
const context=vm.createContext({TextEncoder,TextDecoder});
vm.runInContext(readFileSync(file,"utf8"),context);
const {normalize}=context.EaglerJvmBridge.fs;

test("canonical resource paths and directory traversal retain virtual root semantics",()=>{
    const paths=[
        [null,"/"],[undefined,"/"],["","/"],[" / ","/"],["././//","/"],[0,"/0"],
        ["dir/sub/name.json","/dir/sub/name.json"],["/a.../b_c","/a.../b_c"],
        ["foo/..//../bar/./x///","/bar/x"],["\t\\dir\\..\\other\\  ","/other"],
        ["/dir/.hidden/../..hidden/foo..","/dir/..hidden/foo.."],["..","/"],
        ["\uFEFF/  / 日本語 /x.txt\u2029","/  / 日本語 /x.txt"],["a/../","/"],
        ["/files/%2e%2e/mod:key","/files/%2e%2e/mod:key"]
    ];
    for (const [raw,expected] of paths) assert.equal(normalize(raw),expected);
    let calls=0;
    assert.equal(normalize({toString(){calls++;return "/x/..";}}),"/");
    assert.equal(calls,1);
});

test("both path routes agree with segment reduction across short mixed inputs",()=>{
    const tokens=["a","/",".","\\"," ","Ω","\u00A0"];
    const reduce=value=>{
        const out=[];
        for(const part of value.trim().split(/[\\/]/)){
            if(part==="..")out.pop();
            else if(part && part!==".")out.push(part);
        }
        return "/"+out.join("/");
    };
    function visit(raw,left) {
        assert.equal(normalize(raw),reduce(raw),JSON.stringify(raw));
        if(left>0)for(const token of tokens)visit(raw+token,left-1);
    }
    visit("",5);
});
