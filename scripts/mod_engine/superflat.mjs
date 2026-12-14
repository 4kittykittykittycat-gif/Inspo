import {screenProbe} from "./screen_probe.mjs";
import {generatedWorld} from "./world_evidence.mjs";

// The World tab is centred at the top at the driver's fixed 1024x768 size.
// A pack can add presets. Cycle by label and stop if we come back around.
export async function selectSuperflat({click,waitEv,shot},report) {
    await click(512,40);
    report.presets=[];
    const view="("+screenProbe+")('buttons')";
    while (report.presets.length<32) {
        const last=JSON.stringify(report.presets.at(-1) ?? null);
        const buttons=await waitEv(`(v=>{
            const b=v?.buttons.filter(b=>/^World Type: /.test(b.label));
            return b?.length && b[0].label!==${last} && b;
        })(${view})`,15000,"world type button");
        const [{label,active,point}]=buttons;
        if (buttons.length!==1 || !active || !Array.isArray(point) || point.length!==2 ||
            !point.every(Number.isFinite)) throw Error("No unique active world type control");
        if (report.presets.includes(label)) break;
        report.presets.push(label);
        if (label==="World Type: Superflat") {
            await shot("superflat");
            return;
        }
        await click(...point);
    }
    throw Error("No Superflat preset");
}

// Independent of the creation screen. Reject ignored presets, including a
// server that fell back to a normal world after it failed to resolve a key.
export function checkSuperflat(log) {
    const samples=generatedWorld(log).chunks.filter(c=>c.dimension==="minecraft:overworld" &&
        c.biome==="minecraft:plains" && c.height===-61 && c.surface==="minecraft:grass_block");
    if (samples.length<3) throw Error("Missing Superflat terrain on the server");
    return samples.slice(0,3);
}
