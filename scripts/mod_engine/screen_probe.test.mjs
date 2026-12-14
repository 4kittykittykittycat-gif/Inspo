import test from "node:test";
import assert from "node:assert/strict";
import {runInNewContext} from "node:vm";
import {screenProbe,transferSlots} from "./screen_probe.mjs";

test("transfers use the real slot origin, ownership and current window size", () => {
    const inventory = {};
    const stack = {id:"minecraft:clay_ball",count:3};
    const contents = [{x:8, y:18, slot:0, container:{}, stack:null},
        {x:134, y:143, slot:7, container:inventory, stack}];
    const screen = {width:340, height:256, leftPos:82, topPos:45};
    const menu = {slots:contents};
    const client = {gui:{},player:{}};
    const r = {
        isInstanceOf:obj => obj === screen,
        invokeStatic:() => client,
        getField:(o,c,key) => o[key],
        invokeVirtual(obj,name,desc,args) {
            switch (name) {
                case "getTitle": return "Container";
                case "screen": return screen;
                case "getMenu": return menu;
                case "getInventory": return inventory;
                case "getSlot": return contents[args[0]];
                case "getContainerSlot": return obj.slot;
                case "getItem": return obj.id || obj.stack;
                case "isActive": return true;
                case "size": return obj.length;
                case "getCarried": return null;
                case "isEmpty": return !obj;
                case "toString": return obj;
                case "getCount": return obj.count;
                default: throw Error(name);
            }
        },
        invokeInterface:(o,c,name) => {assert.equal(name,"getString");return o;}
    };
    const probe = () => runInNewContext(`(${screenProbe})("slots",r)`, {r,innerWidth:1020,innerHeight:768});
    const result = probe();
    const {from,to} = transferSlots(result, stack.id);
    assert.deepEqual([...from.point], [672,588]);
    assert.deepEqual([...to.point], [294,213]);
    assert.equal(from.stack.count,3);
    assert.throws(() => transferSlots(result, stack.id,true), /source/);
    assert.throws(() => transferSlots({...result, carried:stack}, stack.id), /Cursor/);
    contents[0].stack = stack;
    assert.throws(() => transferSlots(probe(), stack.id), /destination/);
    contents[1].stack = null;
    assert.equal(transferSlots(probe(), stack.id,true).to.slot,7);
});
