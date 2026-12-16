import test from "node:test";
import assert from "node:assert/strict";
import { indexResults } from "./results.mjs";

test("an identical final value cannot conceal missing, extra or changed earlier results", () => {
	const rows = ["a=first", "b=x=y", "a!exception", "a=last", "a#2=z"];
	const expected = indexResults(rows);
	assert.equal(expected.size, rows.length);
	assert.equal(expected.get("a"), "a=first");
	assert.equal(expected.get("a=#2"), "a!exception");
	assert.equal(expected.get("a#2"), "a#2=z");
	assert.deepEqual(expected, indexResults([rows[1], rows[0], ...rows.slice(2)]));
	for (const changed of [rows.slice(1), rows.with(0, "a=bad"), [...rows, "a=last"],
			[rows[2], rows[1], rows[0], ...rows.slice(3)]])
		assert.notDeepEqual(indexResults(changed), expected);
});
