// Triage a mod_parity_harness report: buckets every problem, then shows which buckets block the
// most targets on their own. Usage: node scripts/mod_parity_triage.mjs build/mod-parity/report.json
import fs from "node:fs";

const file = process.argv[2] || "build/mod-parity/report.json";
const rep = JSON.parse(fs.readFileSync(file, "utf8"));

function bucket(p) {
	if (/FATAL: Script execution timed out/.test(p)) return "timeout";
	if (/FATAL/.test(p)) return "fatal";
	if (/needs native 3D renderer/.test(p)) return "native3d";
	if (/unsupported mixins/.test(p)) return "unsupported-mixin";
	if (/stubbed classes/.test(p)) return "stub-class";
	if (/stubbed calls/.test(p)) return "stub-call";
	if (/hook skips/.test(p)) return "hook-skip";
	if (/ load failed/.test(p)) return "load-failed";
	if (/ error: /.test(p)) return "mod-error";
	if (/ console: /.test(p)) return "console";
	if (/lifecycle/.test(p)) return "lifecycle";
	if (/^content: .* item/.test(p)) return "missing-items";
	if (/^content: .* block/.test(p)) return "missing-blocks";
	if (/^assets:/.test(p)) return "assets";
	if (/command .* not handled/.test(p)) return "server-command";
	return "other";
}

const failed = rep.results.filter((r) => !r.verdict.pass);
const per = new Map();
const sole = new Map();
const any = new Map();
for (const r of failed) {
	const bs = new Set(r.verdict.problems.map(bucket));
	per.set(r.slug, bs);
	for (const b of bs) any.set(b, (any.get(b) || 0) + 1);
	if (bs.size === 1) { const b = [...bs][0]; sole.set(b, (sole.get(b) || 0) + 1); }
}
console.log(`${rep.passed}/${rep.targets} pass; ${failed.length} fail`);
console.log("bucket: targets-with-bucket / targets-where-it-is-the-only-bucket");
for (const [b, n] of [...any.entries()].sort((a, b) => b[1] - a[1])) console.log(`  ${b.padEnd(18)} ${String(n).padStart(4)} / ${sole.get(b) || 0}`);

const want = process.argv[3];
if (want) {
	console.log(`\n--- problems in bucket ${want} ---`);
	const cnt = new Map();
	for (const r of failed) for (const p of r.verdict.problems) if (bucket(p) === want) {
		const k = p.replace(/\[dep [^\]]+\]/, "[dep]").replace(/\(\d+\)/g, "(n)").slice(0, 300);
		if (!cnt.has(k)) cnt.set(k, []);
		cnt.get(k).push(r.slug);
	}
	for (const [k, v] of [...cnt.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, Number(process.argv[4] || 60))) console.log(`(${v.length}) ${k}\n      ${v.slice(0, 8).join(", ")}`);
}
