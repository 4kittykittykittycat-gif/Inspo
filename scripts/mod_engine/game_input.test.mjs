import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import vm from "node:vm";

const source = readFileSync(new URL("../../target_teavm_263/wasm-gc/minecraft-web-shell.js", import.meta.url), "utf8");
const entry = source.indexOf("T.setGameInput =");
const start = source.lastIndexOf("(function () {", entry);
const end = source.indexOf("})();", entry);
assert.ok(start >= 0 && entry > start && end > entry);
const bindings = new vm.Script(source.slice(start, end + 5));

function surface() {
    const notices = [], locks = [];
    const T = { toast: (title, text) => notices.push(text) };
    const window = new EventTarget(), document = new EventTarget();
    const navigator = { keyboard: {
        lock: codes => { locks.push([...codes]); return Promise.resolve(); },
        unlock: () => locks.push(null)
    } };
    let focused = true, requests = 0, exits = 0;
    document.hasFocus = () => focused;
    document.activeElement = document.body = {};
    document.fullscreenEnabled = true;
    document.documentElement = { requestFullscreen() { requests++; return Promise.resolve(); } };
    document.exitFullscreen = () => { exits++; return Promise.resolve(); };
    const canvas = {
        isConnected: true, hasAttribute: () => false,
        focus() { document.activeElement = canvas; document.dispatchEvent(new Event("focusin")); }
    };
    bindings.runInNewContext({ T, window, document, navigator });
    function key(code, flags = {}, type = "keydown") {
        const e = new Event(type, { cancelable: true });
        // Use the original DOM target when the window capture listener runs.
        Object.defineProperty(e, "target", { value: document.activeElement });
        Object.assign(e, { code, ctrlKey: true }, flags);
        window.dispatchEvent(e);
        return e.defaultPrevented;
    }
    function pointer(element = canvas) {
        document.pointerLockElement = element;
        document.dispatchEvent(new Event("pointerlockchange"));
    }
    function fullscreen(element = document.documentElement) {
        document.fullscreenElement = element;
        document.dispatchEvent(new Event("fullscreenchange"));
    }
    function focus(value) {
        focused = value;
        window.dispatchEvent(new Event(value ? "focus" : "blur"));
    }
    return { window, document, canvas, navigator, notices, locks, key, pointer, fullscreen, focus,
        enter: () => T.setGameInput(canvas, true), leave: () => T.setGameInput(canvas, false),
        requests: () => requests, exits: () => exits };
}

test("sprint keys reach the game without triggering browser defaults during play", () => {
    const s = surface();
    assert.equal(s.key("KeyD"), false);
    s.enter();
    s.pointer();
    assert.equal(s.document.activeElement, s.canvas);
    assert.match(s.notices[0], /Alt\+Enter/);
    assert.equal(s.locks.length, 0);
    let received = 0;
    for (const type of ["keydown", "keyup"]) {
        s.window.addEventListener(type, () => received++);
        for (const code of ["KeyW", "KeyA", "KeyS", "KeyD", "Digit1"])
            assert.ok(s.key(code, {}, type));
        assert.ok(s.key("KeyD", {repeat: true}, type));
    }
    assert.equal(received, 12);
    assert.equal(s.key("KeyD", { ctrlKey: false }), false);
    assert.equal(s.key("KeyD", { altKey: true }), false);
    assert.equal(s.key("KeyD", { metaKey: true }), false);
    assert.equal(s.key("KeyW", { isComposing: true }), false);
    for (const code of ["KeyC", "KeyV", "Escape", "F11"]) assert.equal(s.key(code), false);
    s.document.activeElement = { tagName: "INPUT" };
    assert.equal(s.key("KeyD"), false);
    s.document.activeElement = s.canvas;
    s.leave();
    assert.equal(s.key("KeyW"), false);
});

test("Alt+Enter uses the original key gesture, requires play and ignores repeats", () => {
    const s = surface(), alt = { altKey: true, ctrlKey: false };
    assert.equal(s.key("Enter", alt), false);
    s.enter();
    s.pointer();
    assert.ok(s.key("Enter", alt));
    assert.equal(s.requests(), 1);
    s.key("Enter", alt, "keyup");
    s.key("Enter", { ...alt, repeat: true });
    assert.equal(s.requests(), 1);
    s.fullscreen();
    assert.ok(s.key("Enter", alt));
    assert.equal(s.exits(), 1);
    s.document.fullscreenEnabled = false;
    assert.equal(s.key("Enter", alt), false);
    assert.equal(s.requests(), 1);
});

test("fullscreen locks only gameplay keys and releases them on focus or mode changes", () => {
    const s = surface();
    s.enter();
    s.fullscreen();
    assert.deepEqual(s.locks, []);
    s.pointer();
    s.pointer();
    assert.equal(s.locks.length, 1);
    const keys = s.locks[0];
    for (const code of ["KeyW", "KeyD", "Digit1"]) assert.ok(keys.includes(code));
    for (const code of ["Escape", "Tab", "F11", "ControlLeft"]) assert.ok(!keys.includes(code));
    s.focus(false);
    assert.equal(s.key("KeyW"), false);
    s.focus(true);
    s.document.hidden = true;
    s.document.dispatchEvent(new Event("visibilitychange"));
    assert.equal(s.key("KeyD"), false);
    s.document.hidden = false;
    s.document.dispatchEvent(new Event("visibilitychange"));
    s.pointer(null);
    s.pointer();
    s.fullscreen(null);
    s.fullscreen(s.canvas);
    s.leave();
    assert.deepEqual(s.locks, [keys, null, keys, null, keys, null, keys, null, keys, null]);
});

test("missing and rejected Keyboard Lock give a useful fallback, stale requests stay silent", async () => {
    const s = surface();
    delete s.navigator.keyboard;
    s.enter();
    s.pointer();
    s.pointer();
    assert.equal(s.notices.length, 1);
    assert.match(s.notices[0], /rebind Sprint/);
    const r = surface();
    r.navigator.keyboard.lock = () => Promise.reject(new Error("denied"));
    r.enter();
    r.fullscreen();
    r.pointer();
    r.leave();
    await Promise.resolve();
    assert.deepEqual(r.notices, []);
    r.enter();
    await Promise.resolve();
    assert.match(r.notices[0], /Ctrl\+W can close/);
    assert.equal(r.key("KeyD"), true);
});
