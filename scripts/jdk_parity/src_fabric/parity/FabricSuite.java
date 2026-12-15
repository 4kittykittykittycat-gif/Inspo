package parity;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;
import net.fabricmc.loader.api.LanguageAdapterException;
import net.fabricmc.loader.api.SemanticVersion;
import net.fabricmc.loader.api.Version;
import net.fabricmc.loader.api.VersionParsingException;
import net.fabricmc.loader.api.metadata.ModDependency;
import net.fabricmc.loader.api.metadata.version.VersionComparisonOperator;
import net.fabricmc.loader.api.metadata.version.VersionPredicate;
import net.fabricmc.loader.impl.game.minecraft.Hooks;
import net.fabricmc.loader.impl.metadata.ModDependencyImpl;

/**
 * Fabric Loader half of the differential parity suite. Mods compare versions and test dependency
 * ranges through the loader API, which the bridge provides; every line must match what the real
 * fabric-loader jar prints on a JVM.
 */
public final class FabricSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + String.valueOf(v));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + t.getMessage());
		}
	}

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	private static final String[] VERSIONS = {"1.0.0", "1.0", "1", "1.2.3-beta.1", "1.2.3-beta.11", "1.2.3-beta.2", "1.2.3-rc",
		"1.2.3+build.5", "1.2.3-alpha+b", "0.15.11", "1.20.4", "1.21-pre1", "26.3", "26.3-rc.1", "1.0.0-", "1..2", ".1", "1.",
		"a.b", "1.x", "x", "-1.0", "1.2.3-beta.01", "1.0.0-beta..1", "1.0.0-be$ta", "2147483648", "1.2.3.4.5", "+meta", "1.0.0-beta.x",
		" 1.0", "1.0 ", "01.002", "1.0.0-0.3.7", "1.0.0-x.7.z.92", "1.0.0-alpha.beta", "1.21.11"};

	private static String describe(final Version v) {
		StringBuilder sb = new StringBuilder(v.getClass().getSimpleName()).append(' ').append(v.getFriendlyString());
		if (v instanceof SemanticVersion) {
			SemanticVersion s = (SemanticVersion) v;
			sb.append(" n=").append(s.getVersionComponentCount()).append(" [");
			for (int i = 0; i < s.getVersionComponentCount() + 1; i++) sb.append(i == 0 ? "" : ",").append(s.getVersionComponent(i));
			sb.append("] pre=").append(s.getPrereleaseKey().orElse("-")).append(" build=").append(s.getBuildKey().orElse("-"))
				.append(" wild=").append(s.hasWildcard()).append(" hash=").append(s.hashCode());
		}
		return sb.toString();
	}

	private static int sign(final int v) {
		return Integer.signum(v);
	}

	public static List<String> run() {
		OUT.clear();
		for (int i = 0; i < VERSIONS.length; i++) {
			final String s = VERSIONS[i];
			final int idx = i;
			c("fv.parse." + idx, () -> p("fv.parse." + idx, describe(Version.parse(s))));
			c("fv.sem." + idx, () -> p("fv.sem." + idx, describe(SemanticVersion.parse(s))));
		}
		c("fv.empty", () -> p("fv.empty", Version.parse("")));
		c("fv.semEmpty", () -> p("fv.semEmpty", SemanticVersion.parse("")));
		c("fv.cmp", () -> {
			String[] order = {"1.0.0-alpha", "1.0.0-alpha.1", "1.0.0-alpha.beta", "1.0.0-beta", "1.0.0-beta.2", "1.0.0-beta.11", "1.0.0-rc.1", "1.0.0", "1.0.0+b", "1.0", "1", "1.0.1",
				"1.2.3-beta.01", "1.2.3-beta.1", "26.3", "26.3-rc.1", "1.20.4", "1.21.11", "foo", "Foo", "1.0.0-0.3.7", "1.0.0-x.7.z.92"};
			StringBuilder sb = new StringBuilder();
			for (String a : order) {
				Version va = Version.parse(a);
				for (String b : order) sb.append(sign(va.compareTo(Version.parse(b))) + 1);
				sb.append('|');
			}
			p("fv.cmp", sb);
		});
		c("fv.strCmp", () -> p("fv.strCmp", Version.parse("foo").compareTo(Version.parse("food")) + " " + Version.parse("1.0").compareTo(Version.parse("abc")) + " " + Version.parse("b").compareTo(Version.parse("1.0"))));
		c("fv.equals", () -> {
			Version a = Version.parse("1.2.3-pre+b"), b = Version.parse("1.2.3-pre+b"), c = Version.parse("1.2.3-pre"), d = Version.parse("1.2.3.0-pre+b");
			p("fv.equals", a.equals(b) + " " + (a.hashCode() == b.hashCode()) + " " + a.equals(c) + " " + a.equals(d) + " " + Version.parse("foo").equals(Version.parse("foo")) + " " + (Version.parse("foo").hashCode() == Version.parse("foo").hashCode()));
		});
		final String[] preds = {">=1.0.0", "<2", "~1.2.3", "^1.2.3", "1.x", "1.2.x", "*", "", ">=1.0 <2.0", "=1.2.3", ">1.0.0-beta", "1.x.x", "x", ">=1.x",
			"<=foo", ">foo", "foo", "~1.21-pre1", "^0.15", "1.2.x-beta", "  >=1.20   <1.22  ", ">=26.3-", "~26.3", "1.21.x", ">=0.15.0 <0.16.0", "=foo", "<1.0-", "^1"};
		final String[] probes = {"0.9", "1.0.0-beta", "1.0.0", "1.0.5", "1.2.2", "1.2.3", "1.2.3-beta", "1.2.9", "1.3.0", "1.9", "2.0.0-alpha", "2.0.0", "foo", "0.15.11",
			"0.16.0-beta", "1.20.4", "1.21-pre1", "1.21.11", "1.22", "26.3", "26.3-rc.1", "26.4", "1.x", "1.0.0+build"};
		for (int i = 0; i < preds.length; i++) {
			final String ps = preds[i];
			final int idx = i;
			c("fp." + idx, () -> {
				VersionPredicate pr = VersionPredicate.parse(ps);
				StringBuilder bits = new StringBuilder();
				for (String v : probes) {
					try {
						bits.append(pr.test(Version.parse(v)) ? '1' : '0');
					} catch (Throwable t) {
						bits.append('E');
					}
				}
				StringBuilder terms = new StringBuilder();
				for (VersionPredicate.PredicateTerm t : pr.getTerms()) terms.append(t.getOperator().name()).append(':').append(t.getReferenceVersion().getFriendlyString()).append(',');
				p("fp." + idx, pr + " | " + bits + " | " + terms);
			});
		}
		c("fp.multi", () -> p("fp.multi", VersionPredicate.parse(Arrays.asList(">=1.0", "<0.5")).size() + " " + VersionPredicate.parse(Arrays.asList("1.x")).iterator().next()));
		c("fp.null", () -> p("fp.null", VersionPredicate.parse("1.x").test((Version) null)));
		c("fop", () -> {
			StringBuilder sb = new StringBuilder();
			for (VersionComparisonOperator op : VersionComparisonOperator.values()) {
				SemanticVersion ref = SemanticVersion.parse("1.2.3");
				Version max = op.maxVersion(ref), min = op.minVersion(ref);
				sb.append(op.name()).append(op.ordinal()).append(op.getSerialized()).append(op.isMinInclusive() ? 'i' : 'x').append(op.isMaxInclusive() ? 'i' : 'x')
					.append(' ').append(min == null ? "-" : min.getFriendlyString()).append(' ').append(max == null ? "-" : max.getFriendlyString())
					.append(' ').append(op.test(Version.parse("1.2.9"), ref)).append(op.test(Version.parse("foo"), Version.parse("foo"))).append(';');
			}
			p("fop", sb + " " + VersionComparisonOperator.valueOf("SAME_TO_NEXT_MAJOR"));
		});
		c("fkind", () -> {
			StringBuilder sb = new StringBuilder();
			for (ModDependency.Kind k : ModDependency.Kind.values()) sb.append(k.name()).append(':').append(k.getKey()).append(k.isPositive() ? '+' : '-').append(k.isSoft() ? 's' : 'h').append(' ');
			p("fkind", sb + "" + ModDependency.Kind.parse("breaks") + " " + ModDependency.Kind.parse("nope"));
		});
		c("fd.type", () -> p("fd.type", ModDependency.class.isInterface()));
		c("fd.ranges", () -> {
			ModDependency d = new ModDependencyImpl(ModDependency.Kind.RECOMMENDS, "lib", Arrays.asList("1.x", ">=3 <4", "1.x"));
			p("fd.ranges", d + " " + d.getKind().isPositive() + " " + d.getModId() + " " + d.getVersionRequirements().size()
				+ " " + (d.getVersionRequirements() == d.getVersionRequirements()) + " " + d.matches(Version.parse("1.3"))
				+ " " + d.matches(Version.parse("2")) + " " + d.matches(Version.parse("3.1")) + " " + d.matches(Version.parse("4")));
		});
		c("fd.equals", () -> {
			ModDependencyImpl x = new ModDependencyImpl(ModDependency.Kind.BREAKS, "target", Arrays.asList(">=2 <3", "=1"));
			ModDependencyImpl y = new ModDependencyImpl(ModDependency.Kind.BREAKS, "target", Arrays.asList("1", ">=2 <3"));
			boolean same = x.equals(y) && x.hashCode() == y.hashCode();
			y.setKind(ModDependency.Kind.CONFLICTS);
			p("fd.equals", same + " " + x.equals(y) + " " + y.getKind().isSoft());
		});
		c("fd.stream", () -> {
			List<ModDependency> deps = Arrays.asList(
				new ModDependencyImpl(ModDependency.Kind.SUGGESTS, "lib", Arrays.asList("*")),
				new ModDependencyImpl(ModDependency.Kind.CONFLICTS, "other", Arrays.asList("*")));
			p("fd.stream", deps.stream().map(ModDependency::getModId).anyMatch("lib"::equals)
				+ " " + deps.stream().anyMatch(d -> d.getKind().isPositive() && "other".equals(d.getModId())));
		});
		c("fd.invalid", () -> p("fd.invalid", new ModDependencyImpl(ModDependency.Kind.BREAKS, "bad", Arrays.asList("*", ">1.x"))));
		c("fp.unique", () -> p("fp.unique", VersionPredicate.parse(Arrays.asList("1", "=1", ">=1 <2", ">=1 <2", "*", "*")).size()));
		c("fhooks", () -> p("fhooks", Hooks.insertBranding("vanilla") + " " + Hooks.insertBranding("forge") + " " + Hooks.FABRIC + " " + Hooks.INTERNAL_NAME));
		c("flae", () -> {
			Exception e = new LanguageAdapterException("bad adapter");
			p("flae", e.getMessage() + " " + (e instanceof Exception) + " " + new LanguageAdapterException(new IllegalStateException("x")).getMessage() + " " + e.getClass().getName());
		});
		c("fvpe", () -> {
			try {
				SemanticVersion.parse("1.x.2");
			} catch (VersionParsingException e) {
				p("fvpe", e.getClass().getName() + " " + e.getMessage() + " " + (e instanceof Exception));
			}
		});
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
