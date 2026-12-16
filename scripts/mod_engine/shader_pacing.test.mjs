import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";

const src = readFileSync(new URL(
    "../../target_teavm_263/src/main/java/net/minecraft/client/web/WebMain.java", import.meta.url), "utf8");
const end = src.indexOf("private static native JSObject createGlPacer(");
const start = src.lastIndexOf('script = """', end);
assert.ok(start >= 0 && end > start);
const body = src.slice(start + 'script = """'.length, src.lastIndexOf('"""', end));
const factory = new Function("gl", "resume", "window", "document", body);

function setup() {
    const queue = [], active = new Set(), document = {hidden:false};
    let scheduled = 0, id = 0;
    const gl = {
        SYNC_GPU_COMMANDS_COMPLETE: 1, TIMEOUT_EXPIRED: 2, CONDITION_SATISFIED: 3,
        flushes:0,
        flush() { this.flushes++; },
        fenceSync(type, flags) {
            assert.equal(type, 1);
            assert.equal(flags, 0);
            const fence = {id:++id, ready:false};
            active.add(fence);
            return fence;
        },
        clientWaitSync(fence, flags, timeout) {
            assert.equal(timeout, 0);
            assert.ok(active.has(fence));
            return fence.ready ? gl.CONDITION_SATISFIED : gl.TIMEOUT_EXPIRED;
        },
        deleteSync(fence) { assert.ok(active.delete(fence)); }
    };
    const window = {
        requestAnimationFrame: () => assert.fail("unpaced waits cannot depend on a display callback"),
        setTimeout: (f,ms) => queue.push([ms,f])
    };
    const submit = factory(gl, () => scheduled++, window, document);
    return { gl, submit, active, document, queue, count:() => scheduled };
}

test("slow WebGL frames yield to the browser until the oldest GPU command completes", () => {
    const s = setup();
    s.submit(); s.submit(); s.submit();
    assert.equal(s.count(), 2);
    assert.equal(s.active.size, 3);
    assert.equal(s.queue[0][0], 4);
    assert.equal(s.gl.flushes, 1);
    const [first,second] = s.active;
    second.ready = true;
    s.document.hidden = true;
    s.queue.shift()[1]();
    assert.equal(s.count(), 2);
    assert.equal(s.queue.length, 1);
    assert.equal(s.queue[0][0], 50);
    assert.equal(s.gl.flushes, 1);
    first.ready = true;
    s.queue.shift()[1]();
    assert.equal(s.count(), 3);
    assert.equal(s.queue.length, 0);
    assert.ok(!s.active.has(first));
    s.submit();
    assert.equal(s.count(), 4);
    assert.ok(!s.active.has(second));
});

test("a busy WebGL queue backs off, flushing once per stalled fence", () => {
    const s = setup();
    s.submit(); s.submit(); s.submit();
    for (const ms of [4,8,12,12]) {
        assert.equal(s.queue.length, 1);
        assert.equal(s.queue[0][0],ms);
        s.queue.shift()[1]();
    }
    assert.equal(s.gl.flushes,1);
    assert.equal(s.count(),2);
    [...s.active][0].ready=true;
    s.queue.shift()[1]();
    assert.equal(s.count(),3);
    s.submit();
    assert.equal(s.gl.flushes,2);
    assert.equal(s.queue[0][0],4);
});

test("completed frames continue immediately and fence errors do not strand the game", () => {
    const s = setup();
    for (let i = 0; i < 60; i++) {
        s.submit();
        for (const f of s.active) f.ready = true;
        assert.equal(s.count(), i + 1);
        assert.ok(s.active.size <= 2);
        assert.equal(s.gl.flushes, 0);
    }
    s.gl.clientWaitSync = () => 0x911d; // WAIT_FAILED
    s.gl.fenceSync = () => null;
    for (let i = 0; i < 3; i++) s.submit();
    assert.equal(s.count(), 63);
    assert.equal(s.active.size, 0);
    assert.equal(s.queue.length, 0);
});

test("missing WebGL sync support retains browser scheduling", () => {
    assert.equal(factory({}, () => assert.fail(), {}, {}), null);
});
