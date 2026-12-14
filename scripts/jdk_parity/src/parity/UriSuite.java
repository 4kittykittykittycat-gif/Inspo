package parity;

import java.io.File;
import java.net.URI;
import java.net.URISyntaxException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.function.Consumer;

/**
 * java.net.URI the way mods use it for update checks, resource locations, config links and their own jar: parsing and the
 * exact URISyntaxException messages, every component raw and decoded (UTF-8 replacement included), the multi-argument
 * constructors' quoting, RFC 2396 resolve/normalize/relativize, equals/hashCode/compareTo, and the File, Path and URL
 * conversions.
 */
public final class UriSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;
	private static final char[] HEX = "0123456789abcdef".toCharArray();

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static String esc(final String s) {
		if (s == null) return "null";
		StringBuilder sb = null;
		for (int i = 0; i < s.length(); i++) {
			final char ch = s.charAt(i);
			if (ch < 0x20 || ch >= 0x7f || ch == '\\') {
				if (sb == null) {
					sb = new StringBuilder();
					sb.append(s, 0, i);
				}
				sb.append("\\u").append(HEX[(ch >> 12) & 15]).append(HEX[(ch >> 8) & 15]).append(HEX[(ch >> 4) & 15]).append(HEX[ch & 15]);
			} else if (sb != null) sb.append(ch);
		}
		return sb == null ? s : sb.toString();
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + esc(String.valueOf(v)));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private static String ex(final Throwable t) {
		String s = t.getClass().getName() + ": " + esc(t.getMessage());
		if (t instanceof URISyntaxException) {
			final URISyntaxException u = (URISyntaxException) t;
			s += " [" + esc(u.getInput()) + "|" + esc(u.getReason()) + "|" + u.getIndex() + "]";
		}
		if (t.getCause() != null) s += " <- " + t.getCause().getClass().getName() + ": " + esc(t.getCause().getMessage());
		return s;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + ex(t));
		}
	}

	private static String comps(final URI u) {
		return u.getScheme() + "|" + u.getRawSchemeSpecificPart() + "|" + u.getSchemeSpecificPart() + "|" + u.getRawAuthority() + "|" + u.getAuthority()
			+ "|" + u.getRawUserInfo() + "|" + u.getUserInfo() + "|" + u.getHost() + "|" + u.getPort() + "|" + u.getRawPath() + "|" + u.getPath()
			+ "|" + u.getRawQuery() + "|" + u.getQuery() + "|" + u.getRawFragment() + "|" + u.getFragment() + "|" + u.isAbsolute() + "|" + u.isOpaque()
			+ "|" + u + "|" + u.toASCIIString() + "|" + u.hashCode();
	}

	private static String cps(final String s) {
		if (s == null) return "null";
		final StringBuilder sb = new StringBuilder();
		for (int i = 0; i < s.length(); i++) {
			if (i > 0) sb.append(' ');
			sb.append(Integer.toHexString(s.charAt(i)));
		}
		return sb.toString();
	}

	private static String tail(final String s, final String from) {
		final int i = s.indexOf(from);
		return i < 0 ? "<" + esc(s) + ">" : s.substring(i);
	}

	private static final String[] PARSE = {
		"http://java.sun.com/j2se/1.3/", "docs/guide/collections/designfaq.html#28", "../../../demo/jfc/SwingSet2/src/SwingSet2.java",
		"file:///~/calendar", "mailto:java-net@java.sun.com", "news:comp.lang.java", "urn:isbn:096139210x",
		"http://user:pa%20ss@Example.COM:8080/a%2Fb/c%20d?q=1%26x&y=%E2%82%AC#frag%23x", "HTTP://example.com:/path", "http://[::1]:80/x",
		"http://[fe80::1%25eth0]/", "http://[fe80::1%eth0]/", "http://[FEDC:BA98:7654:3210:FEDC:BA98:7654:3210]:80/index.html",
		"http://[1080::8:800:200C:417A]/foo", "http://[::FFFF:129.144.52.38]:80/index.html", "http://[2010:836B:4179::836B:4179]",
		"http://192.168.0.1:65535/", "http://192.168.0.1:99999999999/", "http://256.1.1.1/", "http://1.2.3.4.5/", "http://1.2.3/",
		"http://01.02.03.004/", "http://0001.2.3.4/", "http://a_b.example.com/", "http://-bad.com/", "http://bad-.com/", "http://1abc.com/",
		"http://abc.1com/", "http://h.com.:1/", "http://u@h.com:1/p", "http://@host/", "http://user@/", "http:///path", "http://", "http:",
		"//host/path?q", "//host", "?q#f", "#f", "", "a:b:c", ":a", "1a:b", "a+b-c.d:x", "a b", "http://a b/", "http://host/a b",
		"http://host/%zz", "http://host/%4", "http://host/a#b#c", "http://host/a?b?c", "http://host:-1/", "http://host:x/", "http://[::1/",
		"http://[::12345]/", "http://[1:2:3:4:5:6:7:8:9]/", "http://[1:2:3:4:5:6:7]/", "http://[1::2::3]/", "http://[::1.2.3.4]/",
		"http://[::1.2.3.256]/", "http://[]/", "http://[v1.fe]/", "http://[fe80::1%]/", "file:/a/b", "file:a", "file://server/share/x",
		"jar:file:/x.jar!/a/b.class", "jar:file:/C:/mods/x%20y.jar!/assets/m/lang/en_us.json", "s3://bucket/key with space",
		"http://host/\u00fc\u00e9?\u00e4#\u00f6", "http://h\u00f4st/", "http://host/\u00a0", "http://host/\u2028", "http://host/\u0080",
		"http://host/\u0081x", "http://host/\u3000", "http://host/e\u0301", "x:/%41%2f", "mailto:a@b.com?subject=hi%20there",
		"tel:+1-816-555-1212", "ldap://[2001:db8::7]/c=GB?objectClass?one", "http://example.com/./a/../b/./c", "http://host/a//b///c",
		"http://host:80", "http://host?x", "http://host#y", "http://host/%E2%82%AC%C3%28%ED%A0%80%F0%9F%98%80%EF%BB%BFx",
		"http://host/%c3%a9%2F", "http://h/?a=%C3%A9&b=%5B%5D#%7e", "http://u%40x:p%3Ay@h/", "urn:uuid:123e4567-e89b-12d3-a456-426614174000",
		"data:text/plain;base64,SGVsbG8=", "git+ssh://git@github.com/user/repo.git", "minecraft:stone", "modid:textures/block/x.png",
		"http://host/a\\b", "http://host/a|b", "http://host/a^b", "http://host/a{b}", "http://host/a`b", "http://host/a\"b", "http://host/<a>",
		"http://host/a[b]", "  http://x/  ", "http://x/a  b", "http://h:8080", "http://h:/", "http://h:0080/", "h:", "http:#f", "http:?q",
		"http:/", "http://[::1]:x/", "http://[::1]x/", "http://u:p@[::1]:9/", "http://example.com:8080:9090/", "http://exa%41mple.com/",
		"http://exa%4mple.com/", "http://%41/", "https://www.curseforge.com/minecraft/mc-mods/jei/files/all?filter-game-version=2020709689%3A7498",
		"https://api.modrinth.com/v2/project/sodium/version?loaders=[\"fabric\"]", "https://raw.githubusercontent.com/user/repo/main/update.json",
		"ws://localhost:25565/ws?x=1", "\u0000", "a\u0000b", "http://h/\u00ad", "http://h/\ufeff", "http://h/\ud83d\ude00", "http://h/%41%42?%43#%44",
		"HTTPS://EXAMPLE.COM/A", "http://h/;a=b/c;d", "http://h/a@b:c", "foo://info.example.com?fred", "foo:/", "x://h:1/p?#", "x://[::]/",
		"x://[::ffff:1.2.3.4]/", "x://[1:2:3:4:5:6:1.2.3.4]/", "x://[1:2:3:4:5:6:7:1.2.3.4]/", "x://[12345::]/", "x://[::1:]/", "x://[:1]/",
		"x://h.-a/", "x://h.a-/", "x://9.9.9.9a/", "x://9.9.9.9:/", "x://a.b.c.d.e.f/", "x://a..b/", "x://.a/", "x://a./"
	};

	private static final String[] DECODE = {
		"%80", "%C0%80", "%C2", "%E2%82", "%E2%28%A1", "%F0%90%80", "%F0%80%80%80", "%F4%90%80%80", "%F5%80%80%80", "%F8%88%80%80%80", "%FF",
		"%ED%9F%BF", "%EE%80%80", "%E0%80%80", "%E0%A0%80", "%F0%8F%BF%BF", "%F4%8F%BF%BF", "%C3", "%C3%C3%A9", "%E2%82%E2%82%AC", "%F0%9F%98",
		"%F0%9F%98%E2%82%AC", "%ED%A0%80%ED%B0%80", "%C1%BF", "%E0%9F%BF", "%F0%90%28%BC", "%F0%28%8C%28", "%E2%82%AC%80x"
	};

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
		for (int i = 0; i < PARSE.length; i++) {
			final String s = PARSE[i];
			final String n = "uri.p" + i;
			c(n, () -> p(n, comps(new URI(s))));
		}
		for (int i = 0; i < DECODE.length; i++) {
			final String s = DECODE[i];
			final String n = "uri.dec" + i;
			c(n, () -> {
				final URI u = new URI("http://h/" + s + "?" + s + "#" + s);
				p(n, cps(u.getPath()) + "|" + cps(u.getQuery()) + "|" + cps(u.getFragment()) + "|" + cps(u.getSchemeSpecificPart()));
			});
		}

		// java.net.IDN: ASCII labels unchanged, others punycoded, the root and trailing dots kept
		final String[] IDN_IN = { "example.com", "B\u00fccher.example", "example.com.", "\u00e4\u00f6\u00fc", "\u4f8b\u3002\u30c6\u30b9\u30c8", "MiXeD.Case", ".", "", "xn--bcher-kva.example" };
		for (int i = 0; i < IDN_IN.length; i++) {
			final String s = IDN_IN[i];
			final String n = "idn.a" + i;
			c(n, () -> p(n, cps(java.net.IDN.toASCII(s)) + "|" + cps(java.net.IDN.toUnicode(s))));
		}
		c("idn.empty", () -> p("idn.empty", java.net.IDN.toASCII("a..b")));
		c("idn.std3", () -> p("idn.std3", java.net.IDN.toASCII("a_b.example", java.net.IDN.USE_STD3_ASCII_RULES)));
		c("idn.hyphen", () -> p("idn.hyphen", java.net.IDN.toASCII("-ab.example", java.net.IDN.USE_STD3_ASCII_RULES)));
		c("idn.long", () -> p("idn.long", java.net.IDN.toASCII("a".repeat(64) + ".example")));
		c("idn.roundtrip", () -> p("idn.roundtrip", cps(java.net.IDN.toUnicode(java.net.IDN.toASCII("\u0645\u062b\u0627\u0644.\u043f\u0440\u0438\u043c\u0435\u0440")))));
		c("uri.c7a", () -> p("uri.c7a", comps(new URI("http", "us er:p@ss", "host", 80, "/p a/th%", "q=a b&c=%", "f r#"))));
		c("uri.c7b", () -> p("uri.c7b", comps(new URI("http", null, "host", -1, "rel", null, null))));
		c("uri.c7c", () -> p("uri.c7c", comps(new URI("http", null, "::1", 80, "/x", null, null))));
		c("uri.c7d", () -> p("uri.c7d", comps(new URI("http", null, "a b", -1, null, null, null))));
		c("uri.c7e", () -> p("uri.c7e", comps(new URI("http", "u\u00a0v", "host", -1, "/\u0001\u00e9\u2028", "\u3000", "\u0085"))));
		c("uri.c7f", () -> p("uri.c7f", comps(new URI(null, null, null, -1, "a:b", null, null))));
		c("uri.c7g", () -> p("uri.c7g", comps(new URI("file", null, null, -1, "/C:/x y/", null, null))));
		c("uri.c7h", () -> p("uri.c7h", comps(new URI("http", null, "[::1]", 8080, "", "", ""))));
		c("uri.c7i", () -> p("uri.c7i", comps(new URI("http", null, "h_x", -1, "/", null, null))));
		c("uri.c7j", () -> p("uri.c7j", comps(new URI(null, "u", null, 5, null, null, null))));
		c("uri.c7k", () -> p("uri.c7k", comps(new URI("http", null, "h", 99, null, "q", null))));
		c("uri.c7l", () -> p("uri.c7l", comps(new URI(null, null, null, -1, null, null, "f"))));
		c("uri.c5a", () -> p("uri.c5a", comps(new URI("http", "auth ority", "/p", "q", "f"))));
		c("uri.c5b", () -> p("uri.c5b", comps(new URI("http", "h_x:1", "/p q", "a=%zz", "f%"))));
		c("uri.c5c", () -> p("uri.c5c", comps(new URI("s", "", "/p", null, null))));
		c("uri.c5d", () -> p("uri.c5d", comps(new URI("http", "[::1]:80", "/p", null, null))));
		c("uri.c5e", () -> p("uri.c5e", comps(new URI("http", "[::1]x y", "/p", null, null))));
		c("uri.c5f", () -> p("uri.c5f", comps(new URI(null, null, "a b/c", null, null))));
		c("uri.c5g", () -> p("uri.c5g", comps(new URI("x", null, "rel", null, null))));
		c("uri.c5h", () -> p("uri.c5h", comps(new URI("x", "a@b", null, null, null))));
		c("uri.c4a", () -> p("uri.c4a", comps(new URI("http", "host", "/p", "f"))));
		c("uri.c4b", () -> p("uri.c4b", comps(new URI("file", null, "/tmp/a b.txt", null))));
		c("uri.c4c", () -> p("uri.c4c", comps(new URI("file", null, "//srv/x", null))));
		c("uri.c3a", () -> p("uri.c3a", comps(new URI("mailto", "a@b.com", null))));
		c("uri.c3b", () -> p("uri.c3b", comps(new URI(null, "a b", "c d"))));
		c("uri.c3c", () -> p("uri.c3c", comps(new URI("http", null, null))));
		c("uri.c3d", () -> p("uri.c3d", comps(new URI("http", "//[::1]:80/x y", null))));
		c("uri.c3e", () -> p("uri.c3e", comps(new URI("http", "//[abc/x", null))));
		c("uri.c3f", () -> p("uri.c3f", comps(new URI("urn", "isbn:0-1 2", "frag ment"))));
		c("uri.c3g", () -> p("uri.c3g", comps(new URI("http", "//h/p?q#", null))));
		c("uri.c3h", () -> p("uri.c3h", comps(new URI("x", "\u00e9\u3000", "\u00a0"))));

		c("uri.null1", () -> p("uri.null1", new URI(null)));
		c("uri.null2", () -> p("uri.null2", URI.create(null)));
		c("uri.null3", () -> p("uri.null3", URI.create("http://a/").resolve((URI) null)));
		c("uri.null4", () -> p("uri.null4", URI.create("http://a/").resolve((String) null)));
		c("uri.null5", () -> p("uri.null5", URI.create("http://a/").relativize(null)));
		c("uri.null6", () -> p("uri.null6", URI.create("http://a/").compareTo(null)));
		c("uri.null7", () -> p("uri.null7", URI.create("http://a/").equals(null)));
		c("uri.null8", () -> p("uri.null8", new File((URI) null)));
		c("uri.create1", () -> p("uri.create1", URI.create("http://a b/")));
		c("uri.create2", () -> p("uri.create2", URI.create("::")));
		c("uri.useCtor", () -> {
			final URISyntaxException e = new URISyntaxException("in put", "why", 3);
			p("uri.useCtor", e.getMessage() + "|" + e.getInput() + "|" + e.getReason() + "|" + e.getIndex() + "|" + new URISyntaxException("x", "y").getMessage());
		});
		c("uri.useBad", () -> p("uri.useBad", new URISyntaxException("x", "y", -2)));
		c("uri.useNull", () -> p("uri.useNull", new URISyntaxException(null, "y")));

		final URI base = URI.create("http://a/b/c/d;p?q");
		final String[] res = {"g:h", "g", "./g", "g/", "/g", "//g", "?y", "g?y", "#s", "g#s", "g?y#s", ";x", "g;x", "g;x?y#s", ".", "./", "..", "../",
			"../g", "../..", "../../", "../../g", "../../../g", "../../../../g", "/./g", "/../g", "g.", ".g", "g..", "..g", "./../g", "./g/.", "g/./h",
			"g/../h", "g;x=1/./y", "g;x=1/../y", "g?y/./x", "g?y/../x", "g#s/./x", "g#s/../x", "http:g", "", "#", "?", "//", "a:b/../c", "./a:b",
			"x/../a:b", "%2e%2e/g", "g%20h", "//h2:9/x/../y", "///x"};
		for (int i = 0; i < res.length; i++) {
			final String r = res[i];
			final String n = "uri.res" + i;
			c(n, () -> p(n, comps(base.resolve(r))));
		}
		c("uri.resSame", () -> {
			final URI b = URI.create("http://a/b#f");
			p("uri.resSame", (b.resolve("#f") == b) + "|" + b.resolve("#g") + "|" + (URI.create("x").resolve("#f") == null));
		});
		c("uri.resOpq", () -> p("uri.resOpq", URI.create("mailto:a@b").resolve("x") + "|" + URI.create("http://a/b").resolve(URI.create("mailto:c@d"))));
		c("uri.resNoPath", () -> p("uri.resNoPath", comps(URI.create("http://a").resolve("b")) + "||" + comps(URI.create("http://a?q").resolve(""))));
		c("uri.resRel", () -> p("uri.resRel", comps(URI.create("a/b").resolve("c")) + "||" + comps(URI.create("b").resolve("c")) + "||"
			+ comps(URI.create("").resolve("c")) + "||" + comps(URI.create("/a/b").resolve("../../../c"))));
		c("uri.resAuth", () -> p("uri.resAuth", comps(URI.create("http://u@a:8/b/c").resolve("d")) + "||" + comps(URI.create("http://a_b/c/d").resolve("e"))));
		c("uri.resStr", () -> {
			final URI r = URI.create("http://a/b/c").resolve("d%20e?f%20g#h%20i");
			p("uri.resStr", r.getRawSchemeSpecificPart() + "|" + r.getSchemeSpecificPart() + "|" + r + "|" + r.getRawSchemeSpecificPart());
		});
		c("uri.resStr2", () -> {
			final URI r = URI.create("http://u%41@h/a/").resolve("%41%42");
			p("uri.resStr2", r.getRawSchemeSpecificPart() + "|" + r);
		});

		final String[] norm = {"a/b/../c", "./a:b/c", "a/../b:c", "a/../b:c/d", "http://host/a/./b/../c/", "../a", "/a/../../b", "a//b", "/a//b/", ".",
			"./", "..", "../", "a/..", "a/../", "/..", "/../..", "x/./y/./", "a/b/c/../../../..", "mailto:a@b", "", "http://h", "http://h/a/b/..",
			"%2e/a", "./.", "a:b/../c", "//h//a/./b", "a/./b/../../..", "./../a", "a/b/./../c/..", "/./a", "b/../a:c:d", "/a/.b/..c/../d"};
		for (int i = 0; i < norm.length; i++) {
			final String s = norm[i];
			final String n = "uri.norm" + i;
			c(n, () -> {
				final URI u = URI.create(s);
				final URI v = u.normalize();
				p(n, (u == v) + "|" + comps(v));
			});
		}

		final String[][] rel = {{"http://a/b/", "http://a/b/c/d"}, {"http://a/b", "http://a/b/c"}, {"http://a/b/", "http://a/b/"}, {"http://a/b/", "http://x/b/c"},
			{"HTTP://a/b/", "http://a/b/c?q#f"}, {"mailto:a", "mailto:a/b"}, {"http://a/b/", "mailto:x"}, {"a/b/", "a/b/c"}, {"/a/./b/", "/a/b/c/../d"},
			{"http://a/b/c", "http://a/b/cd"}, {"http://a/%7e/", "http://a/%7E/x"}, {"http://A/b/", "http://a/b/c"}, {"http://a/b/", "http://a/b"}, {"", "a"},
			{"http://a", "http://a/b"}, {"http://a/b/", "http://a/b/c:d"}};
		for (int i = 0; i < rel.length; i++) {
			final String[] pr = rel[i];
			final String n = "uri.rel" + i;
			c(n, () -> {
				final URI b = URI.create(pr[0]);
				final URI ch = URI.create(pr[1]);
				final URI r = b.relativize(ch);
				p(n, (r == ch) + "|" + comps(r));
			});
		}

		final String[][] eq = {{"http://A.com/x", "http://a.com/x"}, {"http://a.com/%7e", "http://a.com/%7E"}, {"http://a.com/%7e", "http://a.com/~"},
			{"HTTP://a/b", "http://a/b"}, {"http://a/b#f", "http://a/b"}, {"http://a/b", "mailto:a"}, {"mailto:a@b", "MAILTO:a@b"}, {"mailto:A@b", "mailto:a@b"},
			{"http://u@a:80/", "http://u@a:81/"}, {"http://U@a/", "http://u@a/"}, {"http://a_b/", "http://a.b/"}, {"http://a_b/", "http://A_B/"}, {"a/b", "a/b"},
			{"a/b", "a/c"}, {"http://a/b?q", "http://a/b?Q"}, {"http://a/b?%7e", "http://a/b?%7E"}, {"#a", "#b"}, {"http://[::1]/", "http://[::1]/"},
			{"http://[::A]/", "http://[::a]/"}, {"file:/a", "file:///a"}, {"http://a:80/", "http://a/"}, {"//a/b", "//a/b"}, {"x:/a", "x:/a/"},
			{"http://a/%41", "http://a/%61"}, {"http://a/%41b", "http://a/%41"}, {"mailto:x%7e", "mailto:x%7E"}, {"a", "ab"}, {"x:a", "x:/a"},
			{"http://a/b#%7e", "http://a/b#%7E"}, {"http://a?x", "http://a"}};
		for (int i = 0; i < eq.length; i++) {
			final String[] pr = eq[i];
			final String n = "uri.eq" + i;
			c(n, () -> {
				final URI a = URI.create(pr[0]);
				final URI b = URI.create(pr[1]);
				p(n, a.equals(b) + "|" + b.equals(a) + "|" + a.hashCode() + "|" + b.hashCode() + "|" + a.compareTo(b) + "|" + b.compareTo(a));
			});
		}
		c("uri.sort", () -> {
			final List<URI> l = new ArrayList<>();
			for (final String s : new String[] {"http://b/", "HTTP://a/", "mailto:z", "http://a/b", "a/b", "#f", "http://a/a", "ftp://x/", "http://a:1/",
				"http://u@a/", "http://a_b/", "mailto:a", "http://a/b?q", "http://a/b#f", "", "x:/"}) l.add(URI.create(s));
			Collections.sort(l);
			p("uri.sort", l);
		});
		c("uri.eqMisc", () -> {
			final URI a = URI.create("http://a/");
			p("uri.eqMisc", a.equals("http://a/") + "|" + a.equals(a) + "|" + a.equals(URI.create("http://a/")) + "|" + URI.create("http://h/%7e").hashCode()
				+ "|" + URI.create("http://h/%7E").hashCode() + "|" + URI.create("mailto:x@Y").hashCode() + "|" + URI.create("#f").hashCode());
		});

		c("uri.psa1", () -> p("uri.psa1", comps(URI.create("http://a_b/").parseServerAuthority())));
		c("uri.psa2", () -> p("uri.psa2", comps(URI.create("http://h:80/").parseServerAuthority())));
		c("uri.psa3", () -> p("uri.psa3", comps(URI.create("x:/p").parseServerAuthority())));
		c("uri.psa4", () -> p("uri.psa4", comps(URI.create("http://h:99999999999/").parseServerAuthority())));
		c("uri.psa5", () -> p("uri.psa5", comps(URI.create("http://a.b-/").parseServerAuthority())));
		c("uri.psa6", () -> p("uri.psa6", comps(URI.create("http://1.2.3.4.5/").parseServerAuthority())));

		c("uri.url1", () -> p("uri.url1", URI.create("a/b").toURL()));
		c("uri.url2", () -> p("uri.url2", URI.create("http://h:8/p?q#f").toURL()));
		c("uri.url3", () -> p("uri.url3", URI.create("https://h/p%20q").toURL().getPath()));
		c("uri.url4", () -> p("uri.url4", new java.net.URL("http://h/a b").toURI()));
		c("uri.url5", () -> p("uri.url5", new java.net.URL("http://h/a%20b?x#y").toURI().getPath()));
		c("uri.ascii", () -> p("uri.ascii", URI.create("http://h/e\u0301?\u00e9#\ud83d\ude00").toASCIIString() + "|" + URI.create("http://h/x").toASCIIString()));
		c("uri.loneSur", () -> p("uri.loneSur", new URI("http://h/\ud800").toASCIIString()));
		c("uri.loneSurPath", () -> p("uri.loneSurPath", cps(new URI("http://h/\ud800").getPath())));

		c("uri.file", () -> {
			final File d = new File("parity-uri");
			d.mkdirs();
			final File f = new File(d, "a b%#.txt");
			Files.write(f.toPath(), new byte[] {1});
			final File sub = new File(d, "sub");
			sub.mkdirs();
			final String fu = f.toURI().toString();
			final String du = sub.toURI().toString();
			final String pu = f.toPath().toUri().toString();
			final String pdu = sub.toPath().toUri().toString();
			p("uri.file", tail(fu, "parity-uri") + "|" + fu.startsWith("file:/") + "|" + fu.startsWith("file://") + "|" + tail(du, "parity-uri") + "|"
				+ tail(pu, "parity-uri") + "|" + pu.startsWith("file:///") + "|" + tail(pdu, "parity-uri") + "|" + new File(f.toURI()).getName() + "|"
				+ new File(f.toURI()).equals(f.getAbsoluteFile()) + "|" + new File(sub.toURI()).getName() + "|" + Paths.get(f.toURI()).getFileName() + "|"
				+ Paths.get(sub.toPath().toUri()).getFileName() + "|" + Paths.get(f.toURI()).equals(f.toPath().toAbsolutePath()));
		});
		final String[] fileBad = {"http://x/", "file:x", "x", "file:/x#f", "file:/x?q", "file:", "FILE:/a%20b"};
		for (int i = 0; i < fileBad.length; i++) {
			final String s = fileBad[i];
			final String n = "uri.fileUri" + i;
			c(n, () -> p(n, new File(URI.create(s)).getName()));
		}
		final String[] pathBad = {"a/b", "foo:/x", "file:x", "file:/x#f", "file:/x?q", "FILE:/a%20b/"};
		for (int i = 0; i < pathBad.length; i++) {
			final String s = pathBad[i];
			final String n = "uri.pathUri" + i;
			c(n, () -> {
				final Path q = Paths.get(URI.create(s));
				p(n, q.getFileName() + "|" + Path.of(URI.create(s)).getFileName());
			});
		}
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
