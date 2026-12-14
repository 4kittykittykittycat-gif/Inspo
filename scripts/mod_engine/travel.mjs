// Block -1 spans [-1, 0), so its center is -0.5.
export function travelTarget(x, y, z) {
    if (![x,y,z].every(Number.isSafeInteger)) throw Error("Invalid block position");
    const center = [x + 0.5, y, z + 0.5];
    const position = center.join(" ");
    return {
        teleport: pitch => `/tp @s ${position} 0 ${pitch}`,
        // Pass numbers as arguments instead of splicing signed literals into subtraction.
        arrived: `((p,x,z) => !!p && Math.abs(p.x-x)<2 && Math.abs(p.z-z)<2)(EaglerMods.getState().player,${center[0]},${center[2]})`,
        atBlock: `entity @s[x=${center[0]},y=${y},z=${center[2]},distance=..0.25]`
    };
}
