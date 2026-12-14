import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {test} from "node:test";
import vm from "node:vm";

const source = new URL("../../target_teavm_263/wasm-gc/minecraft-web-jvm-translator.js", import.meta.url);
const ctx = vm.createContext({console, TextEncoder, TextDecoder, URL, URLSearchParams, performance,
    setTimeout, clearTimeout, atob, btoa, Uint8Array});
ctx.self = ctx.window = ctx;
vm.runInContext(readFileSync(source, "utf8"), ctx);

function fixture() {
    const rt = ctx.EaglerJvmTranslator.createRuntime({});
    function declare(name, superName, types, annotations = []) {
        const fields = types.map(descriptor => ({name: "count", descriptor, accessFlags: 1}));
        return rt.defineClass({name, superName, annotations, fields, accessFlags: 1,
            interfaces: [], methods: [], cp: []});
    }
    declare("pkg/Base", "java/lang/Object", ["I"]);
    declare("pkg/Child", "pkg/Base", ["I", "J"]);
    declare("pkg/Other", "pkg/Base", []);
    const slot = (owner, type, receiver) => rt._resolveFieldSlot(owner, "count", type, receiver);
    return {rt, slot, declare};
}

test("slot lookup separates inherited, hidden and same-name fields by descriptor", () => {
    const {slot, declare} = fixture();
    declare("pkg/Leaf", "pkg/Child", []);
    for (let i = 0; i < 3; i++) {
        assert.equal(slot("pkg/Base", "I", "pkg/Leaf"), "count");
        assert.equal(slot("pkg/Child", "J", "pkg/Leaf"), "count\0pkg/Child\0J");
        assert.equal(slot("pkg/Child", "I", "pkg/Leaf"), "count\0pkg/Child");
        assert.equal(slot("pkg/Leaf", "I", "pkg/Leaf"), "count\0pkg/Child");
        assert.equal(slot("pkg/Other", "I", "pkg/Other"), "count");
    }
});

test("a Mixin can address unrelated receivers and descriptors in any order", () => {
    const {slot, declare} = fixture();
    declare("pkg/Both", "java/lang/Object", [], [{
        internalName: "org/spongepowered/asm/mixin/Mixin",
        values: {targets: ["pkg.Other", "pkg.Child"]}
    }]);
    for (let i = 0; i < 3; i++) {
        assert.equal(slot("pkg/Both", "I", "pkg/Other"), "count");
        assert.equal(slot("pkg/Both", "I", "pkg/Child"), "count\0pkg/Child");
        assert.equal(slot("pkg/Both", "J", "pkg/Child"), "count\0pkg/Child\0J");
        assert.equal(slot("pkg/Both", "J", "pkg/Other"), "count");
    }
});

test("changing aliases and defining classes invalidate cached field layouts", () => {
    const {rt, slot, declare} = fixture();
    rt.registerAlias("pkg/Owner", "pkg/Child");
    assert.equal(slot("pkg/Owner", "I", "pkg/Child"), "count\0pkg/Child");
    assert.equal(slot("pkg/Owner", "J", "pkg/Child"), "count\0pkg/Child\0J");
    rt.registerAlias("pkg/Owner", "pkg/Other");
    assert.equal(slot("pkg/Owner", "I", "pkg/Child"), "count");
    assert.equal(slot("pkg/Owner", "J", "pkg/Child"), "count");
    declare("pkg/Other", "pkg/Base", ["I", "J"]);
    assert.equal(slot("pkg/Owner", "I", "pkg/Child"), "count\0pkg/Other");
    assert.equal(slot("pkg/Owner", "J", "pkg/Child"), "count\0pkg/Other\0J");
});

test("the slot cap covers secondary receivers and resets on a layout change", () => {
    const {rt, slot, declare} = fixture();
    const original = rt._resolveClassNoInit;
    let calls = 0;
    rt._resolveClassNoInit = function(name) {
        calls++;
        return original.call(this, name);
    };
    for (let i = 0; i < 16384; i++) {
        assert.equal(slot("pkg/Child", "I", "pkg/Type" + i), "count\0pkg/Child");
    }
    calls = 0;
    slot("pkg/Child", "I", "pkg/Type16383");
    assert.equal(calls, 0);
    slot("pkg/Child", "I", "pkg/Child");
    calls = 0;
    assert.equal(slot("pkg/Child", "I", "pkg/Child"), "count\0pkg/Child");
    assert.ok(calls > 0);
    declare("pkg/Child", "pkg/Base", []);
    assert.equal(slot("pkg/Child", "I", "pkg/Child"), "count");
    calls = 0;
    slot("pkg/Child", "I", "pkg/Child");
    assert.equal(calls, 0);
});
