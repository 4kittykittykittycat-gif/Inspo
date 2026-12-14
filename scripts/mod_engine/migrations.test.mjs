import test from "node:test";
import assert from "node:assert/strict";
import {readMigrations} from "./probe/migrations.mjs";

test("migration cases bound versions and distinguish item, state and entity records",()=>{
    const item={kind:"item",input:"x:a",expected:"x:b",from:1,to:2};
    const palette={...item,kind:"structure",expected:item.input,to:1};
    const nested={...item,kind:"entity",entity:"minecraft:falling_block",field:"BlockState"};
    assert.deepEqual(readMigrations([item,palette,nested]),[item,palette,nested]);
    for (const invalid of [[],null,[{}],[null],[item,{...item,to:0}],[{...nested,field:"../path"}],
            [{...palette,field:"x"}],[{...nested,entity:"type"}],[{...nested,input:13}],[{...palette,to:2.5}],
            ...[{extra:1},{kind:"entity"},{kind:"unknown"},{from:-1},{to:2147483648},{from:0.5},
                {input:"a b"},{expected:""},{expected:undefined}].map(change=>[{...item,...change}])])
        assert.throws(()=>readMigrations(invalid),/migration/);
});
