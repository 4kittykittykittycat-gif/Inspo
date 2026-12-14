import {createHash} from "node:crypto";
import {screenProbe} from "./screen_probe.mjs";
import {openWorldList,reopenWorld} from "./storage.mjs";

const object = v => v && typeof v === "object" && !Array.isArray(v);
const string = s => typeof s === "string" && s.trim() !== "";
const configName = key => string(key) && /^[a-zA-Z0-9_-][a-zA-Z0-9_.-]*\.(?:toml|json|json5|properties|cfg)$/.test(key)
    && !/vault|token|launcher_accounts/i.test(key);
const point = p => Array.isArray(p) && p.length === 2 && p.every(Number.isFinite);

export function readScenario(source) {
    const spec = JSON.parse(source);
    if (!object(spec) || Object.keys(spec).some(k => !["clockRate","files","hotkeys","worldToggle"].includes(k)))
        throw Error("Unknown scenario setting");
    const {clockRate, files={}, hotkeys=[], worldToggle} = spec;
    if (!object(files) || Object.entries(files).some(([key,v]) =>
        !configName(key) || !string(v) || Buffer.byteLength(v) > 8388608))
        throw Error("Use small, local test configuration files");
    if (clockRate !== undefined && (!Number.isFinite(clockRate) || clockRate < 0))
        throw Error("Invalid clockRate");
    if (!Array.isArray(hotkeys) || hotkeys.some(h => !object(h) || !string(h.screen) ||
            !Array.isArray(h.keys) || !h.keys.length || h.keys.some(k => !string(k) || !/^[A-Z]$/.test(k)) ||
            new Set(h.keys).size !== h.keys.length))
        throw Error("Expected hotkeys with a screen name and unique letter keys");
    for (const {edit} of hotkeys) if (edit !== undefined && (!object(edit) || !point(edit.point) ||
            !configName(edit.file) || !edit.file.endsWith(".json") || !Array.isArray(edit.path) ||
            !edit.path.length || !edit.path.every(string) || typeof edit.expected !== "boolean"))
        throw Error("Expected a toggle position, JSON config path and boolean result");
    if (worldToggle !== undefined && (!object(worldToggle) || !point(worldToggle.offset) ||
            worldToggle.reload !== undefined && typeof worldToggle.reload !== "boolean" ||
            !string(worldToggle.before) || !string(worldToggle.after) || worldToggle.before === worldToggle.after))
        throw Error("Expected a world toggle with distinct tooltips and a GUI offset");
    if (!worldToggle && !hotkeys.length && clockRate === undefined) throw Error("No scenario checks requested");
    return {clockRate,files,hotkeys,worldToggle,sha256:createHash("sha256").update(source).digest("hex")};
}

export function serverTimes(lines) {
    const pairs = [];
    for (const line of lines) {
        const event = line.match(/\{W\} (?:\[INFO\] minecraft - \[STDOUT\]: |\[JVM\] )?WEBCRAFT_TIME (\d+) (-?\d+)$/);
        if (event) pairs.push(event.slice(1).map(Number));
    }
    return pairs;
}

export function clockDelta(points) {
    if (points.length < 2 || !points.every(p => p.length === 2 && p.every(Number.isSafeInteger)))
        throw Error("Missing clock readings");
    const [tick,day] = points[0], last = points.at(-1);
    if (points.some(([t],i) => i && t < points[i-1][0]) || last[0]-tick < 80)
        throw Error("Need 80 consecutive ticks in the same session");
    return {first:points[0],last,rate:(last[1]-day)/(last[0]-tick)};
}

async function measureClock(driver,target,results) {
    const {ev,log,sleep} = driver;
    const start = log.length;
    const end = Date.now()+90000;
    const client = [];
    let server;
    results.expected = target;
    do {
        client.push(await ev("(({gameTime,dayTime}) => [gameTime,dayTime])(EaglerMods.getState())"));
        server = serverTimes(log.slice(start));
        if (client.at(-1)[0]-client[0][0] >= 100 && server.length > 2 &&
            server.at(-1)[0] - server[0][0] >= 80) break;
        await sleep(600);
    } while (Date.now() < end);
    results.client = clockDelta(client);
    results.server = clockDelta(server);
    for (const side of ["client","server"]) {
        const {first,last,rate} = results[side];
        // One rounding tick at each endpoint for fractional rates.
        if (Math.abs(rate-target)*(last[0]-first[0]) > 2)
            throw Error(side + " clock rate " + rate + " differs from " + target);
    }
}

async function toggleWorld(driver,worlds,spec,result) {
    const {ev,move,click,shot,sleep} = driver;
    const point = () => worlds.entry.map((v,i) => Math.round((v+spec.offset[i])*worlds.scale[i]));
    async function inspect(label,expected) {
        await move(8,8);
        await sleep(500);
        await move(...point());
        await sleep(1400);
        await shot("world-" + label);
        const current = await ev("(" + screenProbe + ')("tooltips")');
        result[label] = current.tooltips;
        if (!result[label].includes(expected)) throw Error("Missing " + label + " tooltip " + expected);
    }
    result.point = point();
    await inspect("before",spec.before);
    await click(...point());
    await sleep(600);
    await inspect("after",spec.after);
    if (spec.reload) {
        await driver.reloadProfile();
        worlds = await openWorldList(driver);
        await inspect("restored",spec.after);
    }
    return worlds;
}

async function readSavedToggle(driver,edit) {
    return driver.ev(`(async () => {
        const file = (await EaglerJvmTranslator.storedConfigs()).find(f=>f.path===${JSON.stringify(edit.file)});
        if (!file) return null;
        let value = JSON.parse(new TextDecoder().decode(file.bytes));
        for (const key of ${JSON.stringify(edit.path)}) {
            if (!value || !Object.hasOwn(value,key)) return null;
            value = value[key];
        }
        return typeof value === "boolean" ? value : null;
    })()`);
}

// Keep independent observations, including errors. A successful later feature
// must never turn an earlier mismatch into a passing run.
export async function runScenario(driver,spec,results) {
    const {ev,key,chord,screen,waitEv,inWorld,sleep,shot} = driver;
    const errors = [];
    async function attempt(record,work) {
        try {
            await work();
            record.ok = true;
        } catch (e) {
            record.ok = false;
            record.error = String(e.message || e);
            errors.push(record.error);
            await shot("scenario-failure-" + errors.length);
            if (!await ev(inWorld)) {
                await key("Escape","Escape",27);
                await waitEv(inWorld,15000,"return after scenario error");
            }
        }
    }
    if (spec.clockRate !== undefined) {
        const clock = results.clock = {};
        await attempt(clock,()=>measureClock(driver,spec.clockRate,clock));
    }
    results.hotkeys = [];
    for (const hotkey of spec.hotkeys) {
        const record = {...hotkey};
        results.hotkeys.push(record);
        await attempt(record,async () => {
            await chord(hotkey.keys);
            await waitEv("!!" + screen,15000,"screen after " + hotkey.keys.join("+"));
            await sleep(900);
            record.opened = await ev(screen);
            await shot("hotkey-" + results.hotkeys.length);
            record.ui = await ev("(" + screenProbe + ')("buttons")');
            if (record.opened !== hotkey.screen) throw Error("Unexpected screen " + record.opened);
            const {edit} = hotkey;
            if (edit) {
                record.before = await readSavedToggle(driver,edit);
                if (record.before === edit.expected) throw Error("Requested value already set");
                const [x,y] = edit.point;
                await driver.click(Math.round(x*1024/record.ui.width),Math.round(y*768/record.ui.height));
                await sleep(800);
                await shot("edited-" + results.hotkeys.length);
            }
            await key("Escape","Escape",27);
            await waitEv(inWorld,15000,"closing " + hotkey.screen);
            if (edit) {
                const until = Date.now()+20000;
                do {
                    await sleep(600);
                    record.saved = await readSavedToggle(driver,edit);
                } while (record.saved !== edit.expected && Date.now()<until);
                if (record.saved !== edit.expected) throw Error("Config change missing from " + edit.file);
            }
        });
    }
    if (spec.worldToggle) {
        const world = results.world = {};
        await reopenWorld({...driver,worldSelection:worlds=>toggleWorld(driver,worlds,spec.worldToggle,world)},world);
        if (spec.worldToggle.reload) for (const record of results.hotkeys) {
            if (!record.edit || !record.ok) continue;
            await attempt(record,async () => {
                record.restored = await readSavedToggle(driver,record.edit);
                if (record.restored !== record.edit.expected) throw Error("Config lost after reload");
                await chord(record.keys);
                await waitEv(screen + "===" + JSON.stringify(record.screen),15000,"reopened config");
                await sleep(900);
                await shot("restored-" + (results.hotkeys.indexOf(record)+1));
                await key("Escape","Escape",27);
                await waitEv(inWorld,15000,"closing restored config");
            });
        }
    }
    if (errors.length) throw Error(errors.join(" / "));
}
