package parity;

import java.io.File;
import java.nio.file.DirectoryStream;
import java.nio.file.FileVisitOption;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;
import java.util.stream.Collectors;
import java.util.stream.Stream;

/**
 * java.io.File and java.nio.file.Files directory listing, walking and searching, the way mods scan their config,
 * data and schematic folders: child paths stay relative to a relative start, walks are depth-first pre-order and
 * honour maxDepth, globs and filters select entries, and failures throw the JDK's exceptions.
 */
public final class IoSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;
	private static Path root;
	private static String rs;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static String fix(final String s) {
		return s == null ? null : s.replace('\\', '/');
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + fix(String.valueOf(v)));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + fix(t.getMessage()));
		}
	}

	private static String rel(final Path q) {
		return fix(q.toString()).substring(rs.length());
	}

	private static String rel(final File f) {
		return fix(f.getPath()).substring(rs.length());
	}

	private static List<String> sorted(final Stream<String> s) {
		return s.sorted().collect(Collectors.toList());
	}

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	public static List<String> run() {
		OUT.clear();
		c("io.setup", () -> {
			root = Paths.get("parity-io", "ls");
			rs = fix(root.toString());
			Files.createDirectories(root.resolve("sub").resolve("deeper"));
			Files.createDirectories(root.resolve("empty"));
			Files.writeString(root.resolve("a.json"), "1");
			Files.writeString(root.resolve("b.txt"), "22");
			Files.writeString(root.resolve("sub").resolve("c.json"), "333");
			Files.writeString(root.resolve("sub").resolve("deeper").resolve("d.json"), "4444");
		});
		c("io.list", () -> {
			final List<Path> l;
			try (Stream<Path> s = Files.list(root)) {
				l = s.collect(Collectors.toList());
			}
			p("io.list", sorted(l.stream().map(IoSuite::rel)) + " " + l.get(0).isAbsolute() + " " + l.get(0).getParent().equals(root) + " " + l.get(0).startsWith(root));
		});
		c("io.walk", () -> {
			final List<Path> l;
			try (Stream<Path> s = Files.walk(root)) {
				l = s.collect(Collectors.toList());
			}
			boolean pre = true;
			for (int i = 1; i < l.size(); i++) if (l.indexOf(l.get(i).getParent()) >= i) pre = false;
			p("io.walk", sorted(l.stream().map(IoSuite::rel)) + " first=" + l.get(0).equals(root) + " preorder=" + pre);
		});
		c("io.walkDepth", () -> {
			try (Stream<Path> s1 = Files.walk(root, 1); Stream<Path> s0 = Files.walk(root, 0); Stream<Path> s2 = Files.walk(root, 2, FileVisitOption.FOLLOW_LINKS)) {
				p("io.walkDepth", sorted(s1.map(IoSuite::rel)) + " " + sorted(s0.map(IoSuite::rel)) + " " + sorted(s2.map(IoSuite::rel)));
			}
		});
		c("io.walkNeg", () -> {
			try (Stream<Path> s = Files.walk(root, -1)) {
				p("io.walkNeg", s.count());
			}
		});
		c("io.walkMissing", () -> {
			try (Stream<Path> s = Files.walk(Paths.get("parity-io", "nope"))) {
				p("io.walkMissing", s.count());
			}
		});
		c("io.walkFile", () -> {
			try (Stream<Path> s = Files.walk(root.resolve("a.json"))) {
				p("io.walkFile", sorted(s.map(IoSuite::rel)));
			}
		});
		c("io.find", () -> {
			try (Stream<Path> s1 = Files.find(root, 10, (q, a) -> q.toString().endsWith(".json")); Stream<Path> s2 = Files.find(root, 10, (q, a) -> a.isRegularFile() && a.size() > 2);
					Stream<Path> s3 = Files.find(root, 1, (q, a) -> a.isDirectory())) {
				p("io.find", sorted(s1.map(IoSuite::rel)) + " " + sorted(s2.map(IoSuite::rel)) + " " + sorted(s3.map(IoSuite::rel)));
			}
		});
		c("io.ds", () -> {
			final List<String> all = new ArrayList<>(), js = new ArrayList<>(), two = new ArrayList<>(), dirs = new ArrayList<>();
			try (DirectoryStream<Path> d = Files.newDirectoryStream(root)) {
				for (final Path q : d) all.add(rel(q));
			}
			try (DirectoryStream<Path> d = Files.newDirectoryStream(root, "*.json")) {
				for (final Path q : d) js.add(rel(q));
			}
			try (DirectoryStream<Path> d = Files.newDirectoryStream(root, "*.{json,txt}")) {
				for (final Path q : d) two.add(rel(q));
			}
			try (DirectoryStream<Path> d = Files.newDirectoryStream(root, Files::isDirectory)) {
				for (final Path q : d) dirs.add(rel(q));
			}
			Collections.sort(all);
			Collections.sort(js);
			Collections.sort(two);
			Collections.sort(dirs);
			p("io.ds", all + " " + js + " " + two + " " + dirs);
		});
		c("io.dsGlob", () -> {
			final List<String> out = new ArrayList<>();
			for (final String g : new String[] { "?.json", "[ab].*", "*", "**", "b*", "{a,sub}*", "*.{json}", "[!a]*", "su?" }) {
				final List<String> l = new ArrayList<>();
				try (DirectoryStream<Path> d = Files.newDirectoryStream(root, g)) {
					for (final Path q : d) l.add(q.getFileName().toString());
				}
				Collections.sort(l);
				out.add(g + "=" + l);
			}
			p("io.dsGlob", out);
		});
		c("io.dsTwice", () -> {
			try (DirectoryStream<Path> d = Files.newDirectoryStream(root)) {
				d.iterator();
				d.iterator();
				p("io.dsTwice", "ok");
			}
		});
		c("io.listMissing", () -> {
			try (Stream<Path> s = Files.list(Paths.get("parity-io", "nope"))) {
				p("io.listMissing", s.count());
			}
		});
		c("io.listFile", () -> {
			try (Stream<Path> s = Files.list(root.resolve("a.json"))) {
				p("io.listFile", s.count());
			}
		});
		c("io.dsMissing", () -> {
			try (DirectoryStream<Path> d = Files.newDirectoryStream(Paths.get("parity-io", "nope"))) {
				p("io.dsMissing", "opened");
			}
		});
		c("io.file", () -> {
			final File r = new File(rs);
			final String[] names = r.list();
			Arrays.sort(names);
			final File[] fs = r.listFiles();
			final List<String> fn = new ArrayList<>();
			for (final File f : fs) fn.add(rel(f));
			Collections.sort(fn);
			final String[] js = r.list((dir, n) -> n.endsWith(".json"));
			Arrays.sort(js);
			final File[] ds = r.listFiles(File::isDirectory);
			final List<String> dn = new ArrayList<>();
			for (final File f : ds) dn.add(f.getName());
			Collections.sort(dn);
			final File[] fs2 = r.listFiles((dir, n) -> n.startsWith("b"));
			p("io.file", Arrays.toString(names) + " " + fn + " " + Arrays.toString(js) + " " + dn + " " + fs2.length + " " + fs2[0].getName() + " " + new File(rs, "a.json").list() + " "
					+ new File(rs, "nope").listFiles() + " " + fs[0].isAbsolute() + " " + fix(fs[0].getParent()).equals(rs));
		});
		c("io.fileFilterThrows", () -> {
			new File(rs).listFiles(f -> {
				throw new IllegalStateException("boom");
			});
			p("io.fileFilterThrows", "swallowed");
		});
		c("io.filePath", () -> {
			final File f = new File("parity-io/x/../y.txt");
			p("io.filePath", f.getPath() + "|" + f.getName() + "|" + f.getParent() + "|" + new File("rel").isAbsolute() + "|" + new File("parity-io", "z").getPath() + "|" + new File("a//b/").getPath() + "|"
					+ new File("").getPath() + "|" + new File(new File("q"), "r") + "|" + new File("q").getParent() + "|" + new File("parity-io/../parity-io/ls").toPath().normalize() + "|"
					+ new File("parity-io", "ls").equals(new File("parity-io/ls")) + "|" + new File("parity-io/ls").compareTo(new File("parity-io/lt")));
		});
		c("io.pathRel", () -> {
			final Path a = Paths.get("parity-io", "ls"), b = a.resolve("sub/c.json");
			p("io.pathRel", a.relativize(b) + "|" + b.getParent() + "|" + b.startsWith(a) + "|" + b.getNameCount() + "|" + b.subpath(1, 3) + "|" + a.resolveSibling("x") + "|" + a.isAbsolute() + "|"
					+ Paths.get("a/./b/../c").normalize() + "|" + b.getFileName() + "|" + b.endsWith("c.json") + "|" + b.toFile().getPath());
		});
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
