// Separate suites can reuse labels. Pair each value with its occurrence
// in JVM order, retaining independence between distinct test labels.
export function indexResults(lines) {
	const counts = new Map(), results = new Map();
	for (const line of lines) {
		const name = line.split(/[=!]/, 1)[0];
		const n = (counts.get(name) || 0) + 1;
		counts.set(name, n);
		// A raw label cannot contain "=". Synthetic keys cannot collide with one.
		results.set(n === 1 ? name : name + "=#" + n, line);
	}
	return results;
}
