import test from "node:test";
import assert from "node:assert/strict";
import {readRecipes,clickPlan} from "./crafting.mjs";

test("crafting uses the actual hotbar and preserves shaped ingredient positions", () => {
    const example = {grid:["test:bean",null,"test:fruit"],output:"test:pie"};
    const [recipe] = readRecipes([example]);
    assert.equal(recipe.count,1);
    const slots = [0,1,2,3,4].map(index => ({index,point:[index,0],player:false}));
    slots.push({player:true,slot:3,point:[3,1],stack:{id:"test:fruit",count:1}},
        {player:true,slot:1,point:[1,1],stack:{id:"test:bean",count:1}});
    assert.deepEqual(clickPlan({slots},recipe.grid),[[[1,1],[1,0]],[[3,1],[3,0]]]);
    slots[3].stack = {id:"test:extra",count:1};
    assert.throws(() => clickPlan({slots},recipe.grid),/empty/);
    for (const grid of [[null],[],["test:pie"],["test:bean 20"],[...example.grid,null,null]])
        assert.throws(() => readRecipes([{...example,grid}]));
});
