import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";

const dir=process.env.MOD_HARNESS_JS_DIR;
const script="minecraft-web-jvm-translator.js";
const ctx=vm.createContext({console,TextEncoder,TextDecoder,URL,atob,btoa,performance,setTimeout,clearTimeout});
ctx.window=ctx.self=ctx;
vm.runInContext(readFileSync(dir?join(dir,script):new URL("../../target_teavm_263/wasm-gc/"+script,import.meta.url),"utf8"),ctx);
const rt=ctx.EaglerJvmTranslator.getSharedRuntime();
const cls={name:"example/Arithmetic",cp:[null]};
const receiver={__cls:cls.name};

function compile(descriptor,maxLocals,bytes,exceptionTable=[],accessFlags=1) {
    const code={bytes:Uint8Array.from(bytes),maxLocals,maxStack:4,exceptionTable};
    return rt.compileMethod(cls,{name:"evaluate",descriptor,accessFlags,code});
}

test("instance wrappers check the receiver at each direct arity and across the array boundary",()=>{
    for (const n of [0,1,2,3,4,5,16,17,18,19,100]){
        const desc="("+"I".repeat(n)+")I";
        // Add one to the last argument. Multiple instructions keep the
        // compiler on its general path even for a zero-argument instance.
        const fn=compile(desc,n+1,[...(n?[0x15,n]:[0x03]),0x04,0x60,0xac]);
        const args=[receiver,...Array.from({length:n},(_,i)=>i+1)];
        assert.equal(fn(rt,args),n+1);
        assert.equal(fn(null,args),n+1);
        for(const bad of [null,[],[null,...args.slice(1)]]){
            assert.throws(()=>fn(null,bad),e=>e.__cls==="java/lang/NullPointerException" &&
                e.detailMessage==="Cannot invoke "+cls.name+".evaluate"+desc+" on null");
        }
        if(n<18){
            assert.equal(fn.__directArity,n+1);
            assert.equal(fn.__direct(rt,...args),n+1);
        } else {
            assert.equal(fn.__direct,null);
            assert.equal(fn.__arrayDirect(rt,args),n+1);
        }
        assert.equal(fn(rt,args),n+1);
    }
});

test("a static null argument is never treated as a receiver",()=>{
    for (const n of [0,1,17,18,19]){
        const fn=compile("(Ljava/lang/Object;"+"I".repeat(n)+")I",n+1,
            [0x2a,0xc6,0,5,0x03,0xac,0x04,0xac],[],9);
        assert.equal(fn(rt,[null,...new Array(n).fill(3)]),1);
        assert.equal(fn(rt,[receiver,...new Array(n).fill(3)]),0);
    }
});

test("the handler gets exactly one exception and control can return to the same compiled method",()=>{
    // 12 / arg or -1 when idiv throws. Two entries share the same handler.
    const fn=compile("(I)I",2,[0x10,12,0x1b,0x6c,0xac,0x57,0x02,0xac],
        ["java/lang/NullPointerException","java/lang/ArithmeticException"].map(catchType=>
            ({startPc:0,endPc:4,handlerPc:5,catchType})));
    assert.equal(fn(rt,[receiver,3]),4);
    assert.equal(fn(rt,[receiver,0]),-1);
    assert.equal(fn(rt,[receiver,-4]),-3);
});

test("loop back edges and both arms of a branch retain stack values",()=>{
    // Accumulate the sum of 1..n, then add 7 or 13 on the operand stack.
    const fn=compile("(I)I",3,[
        0x03,0x3d, 0x1b,0x9e,0,13, 0x1c,0x1b,0x60,0x3d, 0x84,1,255, 0xa7,255,245,
        0x1c,0x1c,0x99,0,8, 0x10,7,0xa7,0,5, 0x10,13,0x60,0xac
    ]);
    assert.equal(fn(rt,[receiver,0]),13);
    assert.equal(fn(rt,[receiver,1]),8);
    assert.equal(fn(rt,[receiver,100]),5057);
});
