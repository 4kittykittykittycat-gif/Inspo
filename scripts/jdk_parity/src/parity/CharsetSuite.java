package parity;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.InputStreamReader;
import java.nio.ByteBuffer;
import java.nio.CharBuffer;
import java.nio.charset.Charset;
import java.nio.charset.CharsetDecoder;
import java.nio.charset.CharsetEncoder;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.Paths;
import java.util.ArrayList;
import java.util.List;
import java.util.TreeSet;
import java.util.function.Consumer;

/**
 * Text encoding the way mods read configs, lang files and network strings: UTF-8 decoding keeps a BOM and replaces
 * malformed input exactly like the JDK decoder, encoding turns unpaired surrogates and unmappable characters into '?',
 * the strict file readers throw MalformedInputException, and charset lookup knows the JDK names and aliases.
 */
public final class CharsetSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;
	private static final char[] HEX = "0123456789abcdef".toCharArray();

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static String cps(final String s) {
		if (s == null) return "null";
		final StringBuilder sb = new StringBuilder();
		for (int i = 0; i < s.length(); i++) {
			if (i > 0) sb.append(' ');
			final char ch = s.charAt(i);
			sb.append(HEX[(ch >> 12) & 15]).append(HEX[(ch >> 8) & 15]).append(HEX[(ch >> 4) & 15]).append(HEX[ch & 15]);
		}
		return sb.toString();
	}

	private static String hex(final byte[] b) {
		final StringBuilder sb = new StringBuilder();
		for (int i = 0; i < b.length; i++) {
			if (i > 0) sb.append(' ');
			sb.append(HEX[(b[i] >> 4) & 15]).append(HEX[b[i] & 15]);
		}
		return sb.toString();
	}

	private static byte[] bytes(final int... v) {
		final byte[] b = new byte[v.length];
		for (int i = 0; i < v.length; i++) b[i] = (byte) v[i];
		return b;
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + v);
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

	private static final int[][] UTF8 = {
		{0xEF, 0xBB, 0xBF, 0x61}, {0x80}, {0xC0, 0x80}, {0xC2}, {0xE2, 0x82}, {0xE2, 0x28, 0xA1}, {0xF0, 0x90, 0x80}, {0xF0, 0x80, 0x80, 0x80},
		{0xF4, 0x90, 0x80, 0x80}, {0xF5, 0x80, 0x80, 0x80}, {0xF8, 0x88, 0x80, 0x80, 0x80}, {0xFF}, {0xED, 0x9F, 0xBF}, {0xED, 0xA0, 0x80},
		{0xED, 0xA0, 0x80, 0xED, 0xB0, 0x80}, {0xE0, 0x80, 0x80}, {0xE0, 0xA0, 0x80}, {0xF0, 0x8F, 0xBF, 0xBF}, {0xF4, 0x8F, 0xBF, 0xBF}, {0xC3},
		{0xC3, 0xC3, 0xA9}, {0xE2, 0x82, 0xE2, 0x82, 0xAC}, {0xF0, 0x9F, 0x98}, {0xF0, 0x9F, 0x98, 0xE2, 0x82, 0xAC}, {0xC1, 0xBF}, {0xE0, 0x9F, 0xBF},
		{0xF0, 0x90, 0x28, 0xBC}, {0xF0, 0x28, 0x8C, 0x28}, {0x61, 0xEF, 0xBB, 0xBF, 0x62}, {0xF0, 0x9F, 0x98, 0x80}, {0xE2, 0x82, 0xAC, 0x80, 0x78},
		{0x41, 0x00, 0x42}, {0xCE, 0xBA, 0xE1, 0xBD, 0xB9, 0xCF, 0x83, 0xCE, 0xBC, 0xCE, 0xB5}, {0xF7, 0xBF, 0xBF, 0xBF}, {0xEF, 0xBF, 0xBE}
	};

	private static final String[] ENC = {"a\ud800b", "\udc00", "😀", "\ud83d", "x\ude00\ud83d", "é€", "﻿hi", "\u0000"};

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
		final Charset U = StandardCharsets.UTF_8;
		for (int i = 0; i < UTF8.length; i++) {
			final byte[] b = bytes(UTF8[i]);
			final String n = "cs.u8d" + i;
			c(n, () -> {
				final String viaStr = new String(b, U);
				final String viaReader = new BufferedReader(new InputStreamReader(new ByteArrayInputStream(b), U)).readLine();
				final String viaDec = U.decode(ByteBuffer.wrap(b)).toString();
				p(n, cps(viaStr) + "|" + cps(viaReader) + "|" + cps(viaDec) + "|" + cps(new String(b, 0, b.length, "UTF-8")));
			});
			final String m = "cs.u8strict" + i;
			c(m, () -> p(m, cps(U.newDecoder().onMalformedInput(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(b)).toString())));
			final String g = "cs.u8ignore" + i;
			c(g, () -> p(g, cps(U.newDecoder().onMalformedInput(CodingErrorAction.IGNORE).decode(ByteBuffer.wrap(b)).toString())));
		}
		for (int i = 0; i < ENC.length; i++) {
			final String s = ENC[i];
			final String n = "cs.enc" + i;
			c(n, () -> p(n, hex(s.getBytes(U)) + "|" + hex(s.getBytes(StandardCharsets.ISO_8859_1)) + "|" + hex(s.getBytes(StandardCharsets.US_ASCII)) + "|"
				+ hex(s.getBytes(StandardCharsets.UTF_16)) + "|" + hex(s.getBytes(StandardCharsets.UTF_16LE)) + "|" + hex(U.encode(s).array().length > 0 ? java.util.Arrays.copyOf(U.encode(s).array(), U.encode(s).limit()) : new byte[0])));
			final String m = "cs.encStrict" + i;
			c(m, () -> {
				final CharsetEncoder e = U.newEncoder();
				p(m, e.canEncode(s) + "|" + hex(java.util.Arrays.copyOf(e.encode(CharBuffer.wrap(s)).array(), e.encode(CharBuffer.wrap(s)).limit())));
			});
		}
		c("cs.latin1", () -> {
			final byte[] all = new byte[256];
			for (int i = 0; i < 256; i++) all[i] = (byte) i;
			final String s = new String(all, StandardCharsets.ISO_8859_1);
			int sum = 0;
			for (int i = 0; i < s.length(); i++) sum = sum * 31 + s.charAt(i);
			p("cs.latin1", s.length() + "|" + sum + "|" + cps(new String(bytes(0x80, 0xFF, 0x41), StandardCharsets.US_ASCII)) + "|"
				+ hex("Āÿ€".getBytes(StandardCharsets.ISO_8859_1)) + "|" + hex("ÿ\u0080".getBytes(StandardCharsets.US_ASCII)));
		});
		c("cs.utf16", () -> p("cs.utf16", cps(new String(bytes(0xFE, 0xFF, 0, 0x61), StandardCharsets.UTF_16)) + "|" + cps(new String(bytes(0xFF, 0xFE, 0x61, 0), StandardCharsets.UTF_16))
			+ "|" + cps(new String(bytes(0, 0x61, 0, 0x62), StandardCharsets.UTF_16)) + "|" + cps(new String(bytes(0, 0x61, 0), StandardCharsets.UTF_16)) + "|"
			+ cps(new String(bytes(0xD8, 0, 0, 0x61), StandardCharsets.UTF_16BE)) + "|" + cps(new String(bytes(0, 0xDC, 0x61, 0), StandardCharsets.UTF_16LE)) + "|"
			+ cps(new String(bytes(0xFE, 0xFF, 0, 0x61), StandardCharsets.UTF_16BE)) + "|" + cps(new String(bytes(0xFF, 0xFE, 0x61, 0), StandardCharsets.UTF_16LE))));
		c("cs.names", () -> {
			final StringBuilder sb = new StringBuilder();
			for (final String n : new String[] {"utf8", "UTF8", "utf-8", "latin1", "ISO-8859-1", "iso8859_1", "cp1252", "windows-1252", "US-ASCII", "ascii", "UTF-16LE",
				"utf-16", "UnicodeBig", "x-UTF-16LE-BOM", "ISO646-US", "8859_1", "Cp1252", "UTF_8", "csUTF8"}) {
				try {
					final Charset cs = Charset.forName(n);
					sb.append(n).append('>').append(cs.name()).append(',').append(cs.displayName()).append(',').append(cs.canEncode()).append(',').append(cs.isRegistered()).append(';');
				} catch (Exception e) {
					sb.append(n).append('!').append(e.getClass().getSimpleName()).append(':').append(e.getMessage()).append(';');
				}
			}
			p("cs.names", sb);
		});
		c("cs.aliases", () -> p("cs.aliases", new TreeSet<>(U.aliases()) + "|" + new TreeSet<>(StandardCharsets.ISO_8859_1.aliases()) + "|" + new TreeSet<>(StandardCharsets.US_ASCII.aliases())));
		c("cs.bad1", () -> p("cs.bad1", Charset.forName("x-foo")));
		c("cs.bad2", () -> p("cs.bad2", Charset.forName("")));
		c("cs.bad3", () -> p("cs.bad3", Charset.forName(null)));
		c("cs.bad4", () -> p("cs.bad4", Charset.forName("a b")));
		c("cs.bad5", () -> p("cs.bad5", new String(new byte[] {65}, "x-foo")));
		c("cs.bad6", () -> p("cs.bad6", "a".getBytes("x-foo").length));
		c("cs.supported", () -> p("cs.supported", Charset.isSupported("UTF-8") + "|" + Charset.isSupported("x-foo") + "|" + Charset.isSupported("latin1") + "|" + Charset.defaultCharset()));
		c("cs.fwd", () -> p("cs.fwd", Charset.forName("x-foo", U) + "|" + Charset.forName("utf8", StandardCharsets.US_ASCII)));
		c("cs.eqh", () -> p("cs.eqh", U.equals(Charset.forName("utf8")) + "|" + U.hashCode() + "|" + U.compareTo(StandardCharsets.US_ASCII) + "|" + U.contains(StandardCharsets.US_ASCII) + "|" + U));
		c("cs.decoder", () -> {
			final CharsetDecoder d = U.newDecoder();
			p("cs.decoder", d.averageCharsPerByte() + "|" + d.maxCharsPerByte() + "|" + d.replacement() + "|" + d.malformedInputAction() + "|" + d.unmappableCharacterAction()
				+ "|" + U.newEncoder().averageBytesPerChar() + "|" + U.newEncoder().maxBytesPerChar() + "|" + hex(U.newEncoder().replacement()) + "|" + U.newEncoder().malformedInputAction());
		});
		c("cs.files", () -> {
			final Path dir = Paths.get("parity-cs");
			Files.createDirectories(dir);
			final Path good = dir.resolve("good.txt");
			Files.write(good, bytes(0xEF, 0xBB, 0xBF, 0x68, 0x69, 0x0A, 0xC3, 0xA9));
			p("cs.files", cps(Files.readString(good)) + "|" + Files.readAllLines(good).size() + "|" + cps(Files.readAllLines(good).get(0)) + "|"
				+ cps(new String(Files.readAllBytes(good), U)) + "|" + cps(Files.newBufferedReader(good).readLine()));
		});
		final String[] strict = {"readString", "readAllLines", "readLine", "lines", "readStringLatin1"};
		for (final String how : strict) {
			final String n = "cs.strict." + how;
			c(n, () -> {
				final Path bad = Paths.get("parity-cs", "bad.txt");
				Files.createDirectories(bad.getParent());
				Files.write(bad, bytes(0x61, 0x0A, 0xC3, 0x28, 0x0A, 0x62));
				switch (how) {
					case "readString": p(n, cps(Files.readString(bad))); break;
					case "readAllLines": p(n, Files.readAllLines(bad)); break;
					case "readLine": {
						final BufferedReader r = Files.newBufferedReader(bad);
						p(n, r.readLine() + "|" + r.readLine());
						break;
					}
					case "lines": p(n, Files.lines(bad).count()); break;
					default: p(n, cps(Files.readString(bad, StandardCharsets.ISO_8859_1)));
				}
			});
		}
		c("cs.writeBad", () -> {
			final Path w = Paths.get("parity-cs", "w.txt");
			Files.createDirectories(w.getParent());
			Files.writeString(w, "a\ud800b");
			p("cs.writeBad", hex(Files.readAllBytes(w)));
		});
		c("cs.writeBad2", () -> {
			final Path w = Paths.get("parity-cs", "w2.txt");
			Files.createDirectories(w.getParent());
			Files.write(w, java.util.Collections.singletonList("x\udc00"));
			p("cs.writeBad2", hex(Files.readAllBytes(w)));
		});
		c("cs.writer", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			try (java.io.Writer wr = new java.io.OutputStreamWriter(bo, U)) {
				wr.write("a\ud800b😀");
			}
			p("cs.writer", hex(bo.toByteArray()));
		});
		c("cs.modUtf", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			final java.io.DataOutputStream dos = new java.io.DataOutputStream(bo);
			dos.writeUTF("a\u0000😀\ud800");
			final byte[] b = bo.toByteArray();
			p("cs.modUtf", hex(b) + "|" + cps(new java.io.DataInputStream(new ByteArrayInputStream(b)).readUTF()));
		});
		more(U);
		return new ArrayList<>(OUT);
	}

	// the line separator is the platform's; the translated runtime reports Linux
	private static String ls(final String h) {
		return h.replace(hex(System.lineSeparator().getBytes(StandardCharsets.ISO_8859_1)), "LS");
	}

	private static String bbStr(final ByteBuffer bb) {
		final byte[] b = new byte[bb.remaining()];
		bb.duplicate().get(b);
		return hex(b);
	}

	private static void more(final Charset U) {
		final Charset L1 = StandardCharsets.ISO_8859_1, A = StandardCharsets.US_ASCII;
		// Files.readString uses String's own no-replacement decoder, whose lengths differ from CharsetDecoder's
		for (int i = 0; i < UTF8.length; i++) {
			final byte[] b = bytes(UTF8[i]);
			final String n = "cs.norepl" + i;
			final String fn = "nr" + i + ".txt";
			c(n, () -> {
				final Path f = Paths.get("parity-cs", fn);
				Files.createDirectories(f.getParent());
				Files.write(f, b);
				p(n, cps(Files.readString(f)));
			});
		}
		c("cs.str.null", () -> p("cs.str.null", new String((byte[]) null).length()));
		c("cs.str.nullOff", () -> p("cs.str.nullOff", new String((byte[]) null, 0, 1).length()));
		c("cs.str.bounds", () -> p("cs.str.bounds", new String(bytes(1, 2, 3), 2, 5)));
		c("cs.str.bounds2", () -> p("cs.str.bounds2", new String(bytes(1, 2, 3), -1, 1, U)));
		c("cs.str.nullCs", () -> p("cs.str.nullCs", new String(bytes(65), (Charset) null)));
		c("cs.str.nullCsn", () -> p("cs.str.nullCsn", new String(bytes(65), (String) null)));
		c("cs.str.emptyCsn", () -> p("cs.str.emptyCsn", new String(bytes(65), "")));
		c("cs.str.badCsn", () -> p("cs.str.badCsn", new String(bytes(65), "a b")));
		c("cs.str.getNull", () -> p("cs.str.getNull", "a".getBytes((String) null).length));
		c("cs.str.getNullCs", () -> p("cs.str.getNullCs", "a".getBytes((Charset) null).length));
		c("cs.utf32", () -> {
			final StringBuilder sb = new StringBuilder();
			final int[][] in = {{0, 0, 0xFE, 0xFF, 0, 0, 0, 0x61}, {0xFF, 0xFE, 0, 0, 0x61, 0, 0, 0}, {0, 0, 0, 0x61, 0, 1, 0xF6, 0x00}, {0, 0x11, 0, 0}, {0, 0, 0, 0x61, 0, 0},
				{0, 0, 0xD8, 0x00}, {0xFF, 0xFE, 0, 0}};
			for (final String cn : new String[] {"UTF-32", "UTF-32BE", "UTF-32LE", "X-UTF-32BE-BOM", "X-UTF-32LE-BOM"}) {
				for (final int[] v : in) sb.append(cps(new String(bytes(v), cn))).append(',');
				sb.append(hex("a😀".getBytes(cn))).append(',').append(hex("x\ud800".getBytes(cn))).append(',').append(hex("".getBytes(cn))).append(';');
			}
			p("cs.utf32", sb);
		});
		c("cs.utf16more", () -> {
			final StringBuilder sb = new StringBuilder();
			for (final String cn : new String[] {"UTF-16", "UTF-16BE", "UTF-16LE", "x-UTF-16LE-BOM"}) {
				sb.append(hex("a😀".getBytes(cn))).append(',').append(hex("\udc00x".getBytes(cn))).append(',').append(hex("".getBytes(cn))).append(',')
					.append(cps(new String(bytes(0xFF, 0xFE, 0xFF, 0xFE), cn))).append(',').append(cps(new String(bytes(0xD8, 0x3D, 0xDE, 0x00, 0xDC, 0x00), cn))).append(';');
			}
			p("cs.utf16more", sb);
		});
		c("cs.cp1252", () -> {
			final Charset W = Charset.forName("windows-1252");
			final byte[] all = new byte[256];
			for (int i = 0; i < 256; i++) all[i] = (byte) i;
			final String s = new String(all, W);
			p("cs.cp1252", cps(s.substring(0x80, 0xA0)) + "|" + s.length() + "|" + hex("€‚ƒŒŽ™āÿ😀\ud800".getBytes(W)) + "|" + W.aliases().size());
		});
		c("cs.cp1252strict", () -> p("cs.cp1252strict", Charset.forName("windows-1252").newDecoder().decode(ByteBuffer.wrap(bytes(0x41, 0x81))).toString()));
		c("cs.cp1252enc", () -> p("cs.cp1252enc", hex(java.util.Arrays.copyOf(Charset.forName("windows-1252").newEncoder().encode(CharBuffer.wrap("aā")).array(), 2))));
		c("cs.sb", () -> {
			final StringBuilder sb = new StringBuilder();
			final byte[] hi = new byte[128];
			for (int i = 0; i < 128; i++) hi[i] = (byte) (0x80 + i);
			for (final String cn : new String[] {"IBM437", "KOI8-R", "ISO-8859-2", "ISO-8859-15", "windows-1251", "IBM850", "x-IBM737", "ISO-8859-7", "windows-1250", "KOI8-U", "IBM866", "x-mac-roman"}) {
				try {
					final Charset cs = Charset.forName(cn);
					final String s = new String(hi, cs);
					int h = 0;
					for (int i = 0; i < s.length(); i++) h = h * 31 + s.charAt(i);
					sb.append(cs.name()).append(':').append(h).append(':').append(hex(s.getBytes(cs)).hashCode()).append(':').append(hex("éЖ─€".getBytes(cs))).append(';');
				} catch (Exception e) {
					sb.append(cn).append('!').append(e.getClass().getSimpleName()).append(';');
				}
			}
			p("cs.sb", sb);
		});
		c("cs.stream", () -> {
			final StringBuilder sb = new StringBuilder();
			final CharsetDecoder d = U.newDecoder();
			final ByteBuffer in = ByteBuffer.wrap("é€😀z".getBytes(U));
			final CharBuffer out = CharBuffer.allocate(1);
			for (int guard = 0; guard < 20; guard++) {
				final java.nio.charset.CoderResult cr = d.decode(in, out, true);
				out.flip();
				sb.append(cr).append('@').append(in.position()).append(':').append(cps(out.toString())).append(',');
				out.clear();
				if (cr.isUnderflow()) break;
			}
			sb.append(d.flush(out)).append('|');
			final CharsetEncoder e = U.newEncoder();
			final CharBuffer ci = CharBuffer.wrap("aé€😀");
			final ByteBuffer bo = ByteBuffer.allocate(2);
			for (int guard = 0; guard < 20; guard++) {
				final java.nio.charset.CoderResult cr = e.encode(ci, bo, true);
				bo.flip();
				sb.append(cr).append('@').append(ci.position()).append(':').append(bbStr(bo)).append(',');
				bo.clear();
				if (cr.isUnderflow()) break;
			}
			p("cs.stream", sb);
		});
		c("cs.streamSplit", () -> {
			final StringBuilder sb = new StringBuilder();
			final CharsetDecoder d = U.newDecoder();
			final CharBuffer out = CharBuffer.allocate(16);
			final byte[] all = "x€😀".getBytes(U);
			for (int i = 0; i < all.length; i++) {
				final ByteBuffer in = ByteBuffer.allocate(8);
				in.put(all[i]);
				in.flip();
				final java.nio.charset.CoderResult cr = d.decode(in, out, false);
				sb.append(cr).append(in.remaining()).append(',');
			}
			sb.append(d.decode(ByteBuffer.allocate(0), out, true)).append(d.flush(out));
			out.flip();
			p("cs.streamSplit", sb + "|" + cps(out.toString()));
		});
		c("cs.cr", () -> {
			final java.nio.charset.CoderResult m = java.nio.charset.CoderResult.malformedForLength(3);
			p("cs.cr", m + "|" + m.length() + "|" + java.nio.charset.CoderResult.unmappableForLength(2) + "|" + java.nio.charset.CoderResult.UNDERFLOW + "|" + java.nio.charset.CoderResult.OVERFLOW
				+ "|" + (m == java.nio.charset.CoderResult.malformedForLength(3)) + "|" + m.isError() + m.isMalformed() + m.isUnmappable() + m.isOverflow());
		});
		c("cs.cr.len", () -> p("cs.cr.len", java.nio.charset.CoderResult.UNDERFLOW.length()));
		c("cs.cr.zero", () -> p("cs.cr.zero", java.nio.charset.CoderResult.malformedForLength(0)));
		c("cs.cr.throwM", () -> java.nio.charset.CoderResult.malformedForLength(2).throwException());
		c("cs.cr.throwU", () -> java.nio.charset.CoderResult.unmappableForLength(1).throwException());
		c("cs.cr.throwO", () -> java.nio.charset.CoderResult.OVERFLOW.throwException());
		c("cs.ise1", () -> {
			final CharsetDecoder d = U.newDecoder();
			d.decode(ByteBuffer.wrap(bytes(0x61)), CharBuffer.allocate(4), true);
			d.decode(ByteBuffer.wrap(bytes(0x61)), CharBuffer.allocate(4), false);
		});
		c("cs.ise2", () -> U.newDecoder().flush(CharBuffer.allocate(4)));
		c("cs.ise3", () -> {
			final CharsetEncoder e = U.newEncoder();
			e.encode(CharBuffer.wrap("a"), ByteBuffer.allocate(4), false);
			p("cs.ise3", e.canEncode("b"));
		});
		c("cs.ise4", () -> {
			final CharsetDecoder d = U.newDecoder();
			d.decode(ByteBuffer.wrap(bytes(0x61)), CharBuffer.allocate(4), true);
			d.flush(CharBuffer.allocate(4));
			p("cs.ise4", d.flush(CharBuffer.allocate(4)) + "|" + d.reset().decode(ByteBuffer.wrap(bytes(0x62)), CharBuffer.allocate(4), false));
		});
		final int[][] mutf = {{0, 2, 0xC3, 0x28}, {0, 1, 0xC3}, {0, 3, 0xE2, 0x82, 0x41}, {0, 1, 0x80}, {0, 2, 0xE2, 0x82}, {0, 4, 0x61, 0xF0, 0x9F, 0x98}, {0, 3, 0x61}};
		for (int i = 0; i < mutf.length; i++) {
			final byte[] b = bytes(mutf[i]);
			final String n = "cs.readUTF" + i;
			c(n, () -> p(n, cps(new java.io.DataInputStream(new ByteArrayInputStream(b)).readUTF())));
		}
		c("cs.writeUTFlong", () -> {
			final StringBuilder sb = new StringBuilder();
			for (int i = 0; i < 70000; i++) sb.append((char) ('a' + i % 26));
			new java.io.DataOutputStream(new java.io.ByteArrayOutputStream()).writeUTF(sb.toString());
		});
		c("cs.writeUTFlong2", () -> {
			final StringBuilder sb = new StringBuilder();
			for (int i = 0; i < 30000; i++) sb.append('€');
			new java.io.DataOutputStream(new java.io.ByteArrayOutputStream()).writeUTF(sb.toString());
		});
		final Object[][] ws = {{"é", L1}, {"é€", L1}, {"é", A}, {"€", A}, {"a\ud800", A}, {"😀", L1}, {"€ā", Charset.forName("windows-1252")},
			{"\ud800", Charset.forName("windows-1252")}, {"a\ud800", StandardCharsets.UTF_16}, {"ab", StandardCharsets.UTF_16LE}};
		for (int i = 0; i < ws.length; i++) {
			final String s = (String) ws[i][0];
			final Charset cs = (Charset) ws[i][1];
			final String n = "cs.writeStr" + i;
			final String fn = "ws" + i + ".txt";
			c(n, () -> {
				final Path f = Paths.get("parity-cs", fn);
				Files.createDirectories(f.getParent());
				Files.writeString(f, s, cs);
				p(n, hex(Files.readAllBytes(f)));
			});
		}
		final Object[][] rs = {{bytes(0x61, 0x80), A}, {bytes(0x61, 0x81, 0x80), Charset.forName("windows-1252")}, {bytes(0xD8, 0x00, 0x00, 0x61), StandardCharsets.UTF_16},
			{bytes(0x00, 0x61, 0x00), StandardCharsets.UTF_16BE}, {bytes(0xED, 0xA0, 0xBD, 0xED, 0xB8, 0x80, 0xC3), Charset.forName("CESU-8")}, {bytes(0x80, 0xFF), L1},
			{bytes(0, 0, 0, 0x61, 0, 0x11, 0, 0), Charset.forName("UTF-32")}, {bytes(0xFE, 0xFF, 0x00, 0x61), StandardCharsets.UTF_16}};
		for (int i = 0; i < rs.length; i++) {
			final byte[] b = (byte[]) rs[i][0];
			final Charset cs = (Charset) rs[i][1];
			final String n = "cs.readStr" + i;
			final String fn = "rs" + i + ".txt";
			c(n, () -> {
				final Path f = Paths.get("parity-cs", fn);
				Files.createDirectories(f.getParent());
				Files.write(f, b);
				p(n, cps(Files.readString(f, cs)));
			});
			final String m = "cs.readLines" + i;
			c(m, () -> p(m, Files.readAllLines(Paths.get("parity-cs", fn), cs).size()));
		}
		c("cs.writeBad3", () -> {
			final Path w = Paths.get("parity-cs", "w3.txt");
			Files.createDirectories(w.getParent());
			try {
				Files.write(w, java.util.Arrays.asList("ok", "x\udc00", "never"));
			} catch (java.io.IOException e) {
				p("cs.writeBad3", e.getClass().getName() + ":" + e.getMessage() + "|" + ls(hex(Files.readAllBytes(w))));
			}
		});
		c("cs.writeLatin1Lines", () -> {
			final Path w = Paths.get("parity-cs", "w4.txt");
			Files.createDirectories(w.getParent());
			Files.write(w, java.util.Arrays.asList("é", "b"), L1);
			p("cs.writeLatin1Lines", ls(hex(Files.readAllBytes(w))));
		});
		c("cs.avail", () -> {
			final java.util.SortedMap<String, Charset> m = Charset.availableCharsets();
			final StringBuilder sb = new StringBuilder();
			int k = 0;
			for (final String key : m.keySet()) {
				if (k++ < 6) sb.append(key).append(',');
			}
			p("cs.avail", m.size() + "|" + sb + "|" + m.lastKey() + "|" + m.containsKey("utf-8") + "|" + m.get("UTF-8") + "|" + (m.get("utf-8") == U));
		});
		c("cs.avail.ro", () -> Charset.availableCharsets().put("x", U));
		c("cs.aliases2", () -> p("cs.aliases2", new TreeSet<>(Charset.forName("windows-1252").aliases()) + "|" + new TreeSet<>(StandardCharsets.UTF_16.aliases()) + "|"
			+ new TreeSet<>(Charset.forName("IBM437").aliases()) + "|" + new TreeSet<>(Charset.forName("UTF-32").aliases())));
		c("cs.aliases.ro", () -> U.aliases().add("x"));
		c("cs.contains", () -> p("cs.contains", U.contains(StandardCharsets.UTF_16) + "|" + L1.contains(A) + "|" + A.contains(L1) + "|" + Charset.forName("windows-1252").contains(L1) + "|"
			+ StandardCharsets.UTF_16.contains(U) + "|" + A.contains(A) + "|" + Charset.forName("IBM437").contains(A) + "|" + Charset.forName("KOI8-R").contains(Charset.forName("windows-1251"))));
		c("cs.canEncode", () -> p("cs.canEncode", L1.newEncoder().canEncode('ÿ') + "|" + L1.newEncoder().canEncode('Ā') + "|" + A.newEncoder().canEncode('é') + "|"
			+ U.newEncoder().canEncode('\ud800') + "|" + Charset.forName("windows-1252").newEncoder().canEncode('€') + "|" + U.newEncoder().canEncode("a😀") + "|"
			+ StandardCharsets.UTF_16.newEncoder().canEncode('\ud800') + "|" + Charset.forName("UTF-32").newEncoder().canEncode('\ud800') + "|" + Charset.forName("UTF-32").newEncoder().canEncode('a')
			+ "|" + A.newEncoder().canEncode("a😀") + "|" + Charset.forName("windows-1252").newEncoder().canEncode("ā")));
		c("cs.legal", () -> {
			final CharsetEncoder e = U.newEncoder();
			final String a = e.isLegalReplacement(bytes(0xFF)) + "|" + e.isLegalReplacement(bytes(0x3F)) + "|" + e.isLegalReplacement(bytes(0xC3)) + "|" + e.isLegalReplacement(bytes(0xC3, 0xA9));
			e.replaceWith(bytes(0x21));
			e.onMalformedInput(CodingErrorAction.REPLACE);
			final ByteBuffer bb = e.encode(CharBuffer.wrap("a\ud800b"));
			p("cs.legal", a + "|" + bbStr(bb) + "|" + hex(e.replacement()));
		});
		c("cs.legalBad", () -> U.newEncoder().replaceWith(bytes(0xFF)));
		c("cs.replTooLong", () -> U.newDecoder().replaceWith("ab"));
		c("cs.replEmpty", () -> U.newDecoder().replaceWith(""));
		c("cs.nullAction", () -> U.newDecoder().onMalformedInput(null));
		c("cs.decRepl", () -> p("cs.decRepl", U.newDecoder().replaceWith("?").onMalformedInput(CodingErrorAction.REPLACE).decode(ByteBuffer.wrap(bytes(0x61, 0xC3, 0x28, 0xF0, 0x9F))).toString()));
		c("cs.isrEnc", () -> {
			final byte[] e = new byte[0];
			p("cs.isrEnc", new InputStreamReader(new ByteArrayInputStream(e)).getEncoding() + "|" + new InputStreamReader(new ByteArrayInputStream(e), "latin1").getEncoding() + "|"
				+ new InputStreamReader(new ByteArrayInputStream(e), StandardCharsets.UTF_16).getEncoding() + "|" + new InputStreamReader(new ByteArrayInputStream(e), "windows-1252").getEncoding()
				+ "|" + new java.io.OutputStreamWriter(new java.io.ByteArrayOutputStream(), "ISO-8859-1").getEncoding() + "|" + new java.io.OutputStreamWriter(new java.io.ByteArrayOutputStream()).getEncoding()
				+ "|" + new InputStreamReader(new ByteArrayInputStream(e), U.newDecoder()).getEncoding() + "|" + new InputStreamReader(new ByteArrayInputStream(e), "UTF-32LE").getEncoding());
		});
		c("cs.isrBad", () -> new InputStreamReader(new ByteArrayInputStream(new byte[0]), "x-foo"));
		c("cs.isrBad2", () -> new InputStreamReader(new ByteArrayInputStream(new byte[0]), "a b"));
		c("cs.isrNull", () -> new InputStreamReader(new ByteArrayInputStream(new byte[0]), (String) null));
		c("cs.isrNull2", () -> new InputStreamReader(new ByteArrayInputStream(new byte[0]), (Charset) null));
		c("cs.isrNull3", () -> new InputStreamReader(null, U));
		c("cs.isrLatin1", () -> {
			final java.io.Reader r = new InputStreamReader(new ByteArrayInputStream(bytes(0xE9, 0x41, 0x0A, 0xFF)), L1);
			final char[] buf = new char[8];
			final int n = r.read(buf);
			p("cs.isrLatin1", n + "|" + cps(new String(buf, 0, n)) + "|" + r.read());
		});
		c("cs.isrStrict", () -> {
			final CharsetDecoder d = U.newDecoder().onMalformedInput(CodingErrorAction.REPORT);
			final java.io.Reader r = new InputStreamReader(new ByteArrayInputStream(bytes(0x61, 0xC3)), d);
			p("cs.isrStrict", r.read());
		});
		c("cs.isrIgnore", () -> {
			final CharsetDecoder d = U.newDecoder().onMalformedInput(CodingErrorAction.IGNORE);
			final BufferedReader r = new BufferedReader(new InputStreamReader(new ByteArrayInputStream(bytes(0x61, 0xC3, 0x62, 0x0A, 0x63)), d));
			p("cs.isrIgnore", r.readLine() + "|" + r.readLine() + "|" + r.readLine());
		});
		c("cs.baos", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			bo.write(bytes(0xEF, 0xBB, 0xBF, 0x61, 0xC3, 0xA9, 0xC3));
			p("cs.baos", cps(bo.toString()) + "|" + cps(bo.toString("ISO-8859-1")) + "|" + cps(bo.toString(StandardCharsets.UTF_16BE)) + "|" + cps(bo.toString(U)));
		});
		c("cs.baosBad", () -> new java.io.ByteArrayOutputStream().toString("x-foo"));
		c("cs.cesu", () -> p("cs.cesu", cps(new String(bytes(0xED, 0xA0, 0xBD, 0xED, 0xB8, 0x80, 0x61), "CESU-8")) + "|" + hex("😀é".getBytes("CESU-8")) + "|"
			+ cps(new String(bytes(0xF0, 0x9F, 0x98, 0x80), "CESU-8")) + "|" + hex("a\ud800".getBytes("CESU-8"))));
		c("cs.osw16", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			final java.io.Writer w = new java.io.OutputStreamWriter(bo, StandardCharsets.UTF_16);
			w.write("ab");
			w.flush();
			w.write("c");
			w.close();
			p("cs.osw16", hex(bo.toByteArray()));
		});
		c("cs.oswLatin1", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			try (java.io.Writer w = new java.io.OutputStreamWriter(bo, "ISO-8859-1")) {
				w.write("é€😀z");
			}
			p("cs.oswLatin1", hex(bo.toByteArray()));
		});
		c("cs.oswStrict", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			final java.io.Writer w = new java.io.OutputStreamWriter(bo, U.newEncoder());
			w.write("ok\udc00");
			w.flush();
			p("cs.oswStrict", hex(bo.toByteArray()));
		});
		c("cs.encode16", () -> {
			final ByteBuffer bb = StandardCharsets.UTF_16.encode("a");
			p("cs.encode16", bbStr(bb) + "|" + bb.capacity() + "|" + bb.position() + "|" + bb.limit());
		});
		c("cs.decodeCap", () -> {
			final CharBuffer cb = U.decode(ByteBuffer.wrap(bytes(0x61, 0x62, 0x63)));
			final ByteBuffer eb = U.encode("é€");
			p("cs.decodeCap", cb.capacity() + "|" + cb.limit() + "|" + cb.position() + "|" + eb.capacity() + "|" + eb.limit() + "|" + StandardCharsets.UTF_16.decode(ByteBuffer.wrap(bytes(0, 0x61, 0xD8))).capacity());
		});
		c("cs.decodeErrPos", () -> {
			final ByteBuffer bb = ByteBuffer.wrap(bytes(0x61, 0x62, 0xC3, 0x28));
			try {
				U.newDecoder().decode(bb);
			} catch (java.nio.charset.CharacterCodingException e) {
				p("cs.decodeErrPos", e.getClass().getSimpleName() + ":" + e.getMessage() + "|" + bb.position() + "|" + ((java.nio.charset.MalformedInputException) e).getInputLength());
			}
		});
		c("cs.encodeErrPos", () -> {
			final CharBuffer cb = CharBuffer.wrap("abĀc");
			try {
				L1.newEncoder().encode(cb);
			} catch (java.nio.charset.CharacterCodingException e) {
				p("cs.encodeErrPos", e.getClass().getSimpleName() + ":" + e.getMessage() + "|" + cb.position());
			}
		});
		c("cs.u16strict", () -> p("cs.u16strict", StandardCharsets.UTF_16.newDecoder().decode(ByteBuffer.wrap(bytes(0, 0x61, 0xDC, 0x00))).toString()));
		c("cs.u16odd", () -> p("cs.u16odd", StandardCharsets.UTF_16LE.newDecoder().decode(ByteBuffer.wrap(bytes(0x61, 0, 0x62))).toString()));
		c("cs.excs", () -> {
			final StringBuilder sb = new StringBuilder();
			try {
				Charset.forName("a b");
			} catch (java.nio.charset.IllegalCharsetNameException e) {
				sb.append(e.getCharsetName()).append(',');
			}
			try {
				Charset.forName("x-nope");
			} catch (java.nio.charset.UnsupportedCharsetException e) {
				sb.append(e.getCharsetName()).append(',').append(e);
			}
			p("cs.excs", sb);
		});
		c("cs.names2", () -> {
			final StringBuilder sb = new StringBuilder();
			for (final String n : new String[] {"UTF-32", "x-utf-32be-bom", "IBM00858", "cp437", "koi8_r", "MacRoman", "x-MacRoman", "Big5", "Shift_JIS", "GBK", "EUC-KR", "EUC-JP", "GB18030",
				"ISO-2022-JP", "UTF_16", "unicode", "UnicodeLittle", "X-UTF-16LE-BOM", "default", "csIBM037", "CESU8", "IBM-Thai", "x-JISAutoDetect", "iso-ir-6", "ISO_8859-1:1987", "latin2", "ibm-1252"}) {
				try {
					final Charset cs = Charset.forName(n);
					sb.append(n).append('>').append(cs.name()).append(',').append(cs.canEncode()).append(',').append(cs.isRegistered()).append(';');
				} catch (Exception e) {
					sb.append(n).append('!').append(e.getClass().getSimpleName()).append(';');
				}
			}
			p("cs.names2", sb);
		});
		c("cs.cjk", () -> p("cs.cjk", cps(new String(bytes(0x82, 0xA0, 0x88, 0x9F, 0x41), "Shift_JIS")) + "|" + cps(new String(bytes(0xC4, 0xE3, 0xBA, 0xC3), "GBK")) + "|"
			+ cps(new String(bytes(0xB0, 0xA1), "EUC-KR")) + "|" + hex("あ一A".getBytes("Shift_JIS")) + "|" + hex("你好".getBytes("GBK"))));
		c("cs.kotlinLike", () -> {
			final byte[] b = bytes(0xEF, 0xBB, 0xBF, 0x61, 0xFF);
			p("cs.kotlinLike", cps(new String(b, 0, b.length, U)) + "|" + hex("\ud800x".getBytes(U)));
		});
		c("cs.fileReader", () -> {
			final Path f = Paths.get("parity-cs", "fr.txt");
			Files.createDirectories(f.getParent());
			Files.write(f, bytes(0xEF, 0xBB, 0xBF, 0x61, 0xC3, 0x28, 0x0A, 0x62));
			final BufferedReader r = new BufferedReader(new java.io.FileReader(f.toFile()));
			final BufferedReader r2 = new BufferedReader(new java.io.FileReader(f.toFile(), L1));
			p("cs.fileReader", cps(r.readLine()) + "|" + r.readLine() + "|" + cps(r2.readLine()));
			r.close();
			r2.close();
		});
		c("cs.fileWriter", () -> {
			final Path f = Paths.get("parity-cs", "fw.txt");
			Files.createDirectories(f.getParent());
			try (java.io.Writer w = new java.io.FileWriter(f.toFile())) {
				w.write("a\ud800é");
			}
			final Path g = Paths.get("parity-cs", "fw2.txt");
			try (java.io.Writer w = new java.io.FileWriter(g.toFile(), L1)) {
				w.write("é€");
			}
			p("cs.fileWriter", hex(Files.readAllBytes(f)) + "|" + hex(Files.readAllBytes(g)));
		});
		c("cs.bufWriter", () -> {
			final Path f = Paths.get("parity-cs", "bw.txt");
			Files.createDirectories(f.getParent());
			try (BufferedWriterHolder h = new BufferedWriterHolder(Files.newBufferedWriter(f, L1))) {
				h.w.write("éx");
			}
			p("cs.bufWriter", hex(Files.readAllBytes(f)));
		});
		c("cs.bufWriterBad", () -> {
			final Path f = Paths.get("parity-cs", "bw2.txt");
			Files.createDirectories(f.getParent());
			final java.io.BufferedWriter w = Files.newBufferedWriter(f);
			w.write("a\ud800");
			w.close();
		});
		c("cs.printWriter", () -> {
			final java.io.ByteArrayOutputStream bo = new java.io.ByteArrayOutputStream();
			final java.io.PrintWriter pw = new java.io.PrintWriter(new java.io.OutputStreamWriter(bo, U));
			pw.print("a\ud800b");
			pw.flush();
			p("cs.printWriter", hex(bo.toByteArray()));
		});
	}

	private static final class BufferedWriterHolder implements AutoCloseable {
		final java.io.BufferedWriter w;

		BufferedWriterHolder(final java.io.BufferedWriter w) {
			this.w = w;
		}

		@Override
		public void close() throws java.io.IOException {
			w.close();
		}
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
