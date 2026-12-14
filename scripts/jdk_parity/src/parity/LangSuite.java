package parity;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.function.Consumer;
import java.util.function.IntUnaryOperator;

/**
 * java.lang Character / Integer / Long / Float / Double / Math / String as mods use them for text, chat,
 * names, config parsing and maths. Character functions are swept over every char (hashed per 4096 block)
 * and a sample of supplementary code points; parsing and formatting run edge lists plus seeded randoms.
 */
public final class LangSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static String esc(final String s) {
		final StringBuilder b = new StringBuilder();
		for (final char ch : s.toCharArray()) {
			if (ch == '\n') b.append("\\n");
			else if (ch < 32 || ch > 126) b.append(String.format("\\u%04x", (int) ch));
			else b.append(ch);
		}
		return b.toString();
	}

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static void p(final String name, final Object v) {
		emit(name + "=" + esc(String.valueOf(v)));
	}

	private interface Check {
		void run() throws Throwable;
	}

	private interface Op {
		Object get() throws Throwable;
	}

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + esc(String.valueOf(t.getMessage())));
		}
	}

	private static String t(final Op o) {
		try {
			final Object v = o.get();
			if (v instanceof String[] a) return Arrays.toString(a);
			return String.valueOf(v);
		} catch (Throwable e) {
			return "!" + e.getClass().getSimpleName() + ":" + e.getMessage();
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

	static List<String> run() {
		OUT.clear();
		charSweep();
		suppSweep();
		ints();
		floats();
		maths();
		strings();
		return OUT;
	}

	static final String[] CF = { "isDigit", "digit10", "digit16", "digit36", "numeric", "isLetter", "isLetterOrDigit", "isAlphabetic", "isUpperCase", "isLowerCase", "isTitleCase", "toUpperCase",
			"toLowerCase", "toTitleCase", "isWhitespace", "isSpaceChar", "isISOControl", "isDefined", "getType", "isJavaIdentifierStart", "isJavaIdentifierPart", "isUnicodeIdentifierStart",
			"isUnicodeIdentifierPart", "isIdentifierIgnorable", "isMirrored", "isIdeographic", "isSurrogate", "isEmoji", "isEmojiPresentation", "isExtendedPictographic", "strUpper", "strLower" };

	static int cf(final int k, final int cp) {
		switch (k) {
		case 0: return Character.isDigit(cp) ? 1 : 0;
		case 1: return Character.digit(cp, 10);
		case 2: return Character.digit(cp, 16);
		case 3: return Character.digit(cp, 36);
		case 4: return Character.getNumericValue(cp);
		case 5: return Character.isLetter(cp) ? 1 : 0;
		case 6: return Character.isLetterOrDigit(cp) ? 1 : 0;
		case 7: return Character.isAlphabetic(cp) ? 1 : 0;
		case 8: return Character.isUpperCase(cp) ? 1 : 0;
		case 9: return Character.isLowerCase(cp) ? 1 : 0;
		case 10: return Character.isTitleCase(cp) ? 1 : 0;
		case 11: return Character.toUpperCase(cp);
		case 12: return Character.toLowerCase(cp);
		case 13: return Character.toTitleCase(cp);
		case 14: return Character.isWhitespace(cp) ? 1 : 0;
		case 15: return Character.isSpaceChar(cp) ? 1 : 0;
		case 16: return Character.isISOControl(cp) ? 1 : 0;
		case 17: return Character.isDefined(cp) ? 1 : 0;
		case 18: return Character.getType(cp);
		case 19: return Character.isJavaIdentifierStart(cp) ? 1 : 0;
		case 20: return Character.isJavaIdentifierPart(cp) ? 1 : 0;
		case 21: return Character.isUnicodeIdentifierStart(cp) ? 1 : 0;
		case 22: return Character.isUnicodeIdentifierPart(cp) ? 1 : 0;
		case 23: return Character.isIdentifierIgnorable(cp) ? 1 : 0;
		case 24: return Character.isMirrored(cp) ? 1 : 0;
		case 25: return Character.isIdeographic(cp) ? 1 : 0;
		case 26: return cp < 0x10000 && Character.isSurrogate((char) cp) ? 1 : 0;
		case 27: return Character.isEmoji(cp) ? 1 : 0;
		case 28: return Character.isEmojiPresentation(cp) ? 1 : 0;
		case 29: return Character.isExtendedPictographic(cp) ? 1 : 0;
		case 30: return new String(Character.toChars(cp)).toUpperCase(Locale.ROOT).hashCode();
		default: return new String(Character.toChars(cp)).toLowerCase(Locale.ROOT).hashCode();
		}
	}

	/** The (char) overloads for the functions that have one, so both entry points are covered. */
	static int cfc(final int k, final char ch) {
		switch (k) {
		case 0: return Character.isDigit(ch) ? 1 : 0;
		case 1: return Character.digit(ch, 10);
		case 2: return Character.digit(ch, 16);
		case 3: return Character.digit(ch, 36);
		case 4: return Character.getNumericValue(ch);
		case 5: return Character.isLetter(ch) ? 1 : 0;
		case 6: return Character.isLetterOrDigit(ch) ? 1 : 0;
		case 8: return Character.isUpperCase(ch) ? 1 : 0;
		case 9: return Character.isLowerCase(ch) ? 1 : 0;
		case 10: return Character.isTitleCase(ch) ? 1 : 0;
		case 11: return Character.toUpperCase(ch);
		case 12: return Character.toLowerCase(ch);
		case 13: return Character.toTitleCase(ch);
		case 14: return Character.isWhitespace(ch) ? 1 : 0;
		case 15: return Character.isSpaceChar(ch) ? 1 : 0;
		case 16: return Character.isISOControl(ch) ? 1 : 0;
		case 17: return Character.isDefined(ch) ? 1 : 0;
		case 18: return Character.getType(ch);
		case 19: return Character.isJavaIdentifierStart(ch) ? 1 : 0;
		case 20: return Character.isJavaIdentifierPart(ch) ? 1 : 0;
		case 21: return Character.isUnicodeIdentifierStart(ch) ? 1 : 0;
		case 22: return Character.isUnicodeIdentifierPart(ch) ? 1 : 0;
		case 23: return Character.isIdentifierIgnorable(ch) ? 1 : 0;
		case 24: return Character.isMirrored(ch) ? 1 : 0;
		default: return cf(k, ch);
		}
	}

	static void charSweep() {
		for (int k = 0; k < CF.length; k++) {
			final int kk = k;
			c("ch." + CF[k], () -> {
				final int[] h = new int[16];
				final int[] hc = new int[16];
				for (int ch = 0; ch < 65536; ch++) {
					final int b = ch >> 12;
					h[b] = 31 * h[b] + cf(kk, ch);
					hc[b] = 31 * hc[b] + cfc(kk, (char) ch);
				}
				final StringBuilder o = new StringBuilder();
				for (int b = 0; b < 16; b++) o.append(Integer.toHexString(h[b])).append(h[b] == hc[b] ? "" : "/" + Integer.toHexString(hc[b])).append(' ');
				p("ch." + CF[kk], o);
			});
		}
	}

	static void suppSweep() {
		final int[] starts = { 0x10000, 0x1D400, 0x1F000, 0x20000, 0x2F800, 0x30000, 0xE0000, 0xF0000, 0x10FFF0 };
		for (int k = 0; k < CF.length; k++) {
			final int kk = k;
			c("cs." + CF[k], () -> {
				final StringBuilder o = new StringBuilder();
				for (final int s : starts) {
					int h = 0;
					for (int cp = s; cp < Math.min(s + 4096, 0x110000); cp += 3) h = 31 * h + cf(kk, cp);
					o.append(Integer.toHexString(h)).append(' ');
				}
				p("cs." + CF[kk], o);
			});
		}
		c("ch.misc", () -> p("ch.misc", Character.charCount(0x1F600) + " " + Character.toChars(0x1F600).length + " " + Character.highSurrogate(0x1F600) + Character.lowSurrogate(0x1F600) + " "
				+ Character.toCodePoint('\ud83d', '\ude00') + " " + Character.isValidCodePoint(0x110000) + " " + Character.isBmpCodePoint(0xFFFF) + " " + Character.isSupplementaryCodePoint(0x10000) + " "
				+ Character.reverseBytes('\u1234') + " " + Character.compare('a', 'b') + " " + Character.forDigit(11, 16)
				+ " " + Character.forDigit(5, 37) + " " + (int) Character.forDigit(20, 16) + " " + Character.isLetter(-1) + " " + Character.toUpperCase(-1) + " " + Character.digit(0x110000, 10) + " " + Character.getType(0x110000)));
		c("ch.name", () -> p("ch.name", Character.getName('a') + " " + Character.getName(0x1F600) + " " + Character.codePointOf("LATIN SMALL LETTER A")));
		// code points without their own UnicodeData name: block name plus hex, unassigned is null
		c("ch.nameFallback", () -> p("ch.nameFallback", Character.getName(0x4E00) + "|" + Character.getName(0xAC00) + "|" + Character.getName(0x378) + "|" + Character.getName(0xE000) + "|"
				+ Character.codePointOf("CJK UNIFIED IDEOGRAPHS 4E00") + "|" + Character.codePointOf("  cjk unified ideographs 4e01 ") + "|" + Character.getName(0x10FFFD)));
		c("ch.nameBad1", () -> p("ch.nameBad1", Character.getName(0x110000)));
		c("ch.nameBad2", () -> p("ch.nameBad2", Character.codePointOf("NO SUCH CHARACTER")));
		c("ch.block", () -> p("ch.block", Character.UnicodeBlock.of('a') + " " + Character.UnicodeBlock.of(0x4E2D) + " " + Character.UnicodeScript.of('a') + " " + Character.UnicodeScript.of(0x4E2D) + " "
				+ Character.UnicodeBlock.forName("Basic Latin") + " " + Character.UnicodeScript.forName("cyrillic") + " " + Character.UnicodeBlock.of(0x1F600) + " " + Character.UnicodeScript.of(0x0410)));
		c("ch.dir", () -> p("ch.dir", Character.getDirectionality('a') + " " + Character.getDirectionality('\u05d0') + " " + Character.getDirectionality('1') + " " + Character.getDirectionality(' ')));
		c("ch.toCharsBad", () -> Character.toChars(-1));
		c("ch.toCharsBad2", () -> Character.toChars(0x110000));
		c("ch.nameBad", () -> Character.getName(0x110000));
		c("ch.cpOfBad", () -> Character.codePointOf("NO SUCH CHARACTER NAME"));
		c("ch.boxing", () -> p("ch.boxing", (Character.valueOf('a') == Character.valueOf('a')) + " " + (Character.valueOf('\u0100') == Character.valueOf('\u0100')) + " " + Character.valueOf('x').hashCode() + " "
				+ Character.valueOf('x').compareTo('z') + " " + Character.valueOf('q').equals('q') + " " + Character.hashCode('\uffff') + " " + Character.toString(0x1F600) + " " + Character.toString('c')));
	}

	static final String[] ISTR = { "", "-", "+", "0", "-0", "+5", "7", "2147483647", "2147483648", "-2147483648", "-2147483649", "ff", "FF", "-ff", "zz", "Zz", "\u0661\u0662\u0663", "\uff11\uff12",
			" 1", "1 ", "1_0", "0x10", "00000000000000000000123", "99999999999", "9223372036854775807", "9223372036854775808", "-9223372036854775808", "-9223372036854775809", "+-1", "--1",
			"1a", "\u0967\u0966", "4294967295", "4294967296", "18446744073709551615", "18446744073709551616", "\uff21", "1L" };

	static void ints() {
		final int[] radices = { 10, 16, 2, 36, 8, 1, 37 };
		for (int i = 0; i < ISTR.length; i++) {
			final String s = ISTR[i];
			final StringBuilder o = new StringBuilder();
			for (final int r : radices) {
				o.append(t(() -> Integer.parseInt(s, r))).append('|').append(t(() -> Long.parseLong(s, r))).append('|').append(t(() -> Integer.parseUnsignedInt(s, r))).append('|')
						.append(t(() -> Long.parseUnsignedLong(s, r))).append(' ');
			}
			o.append(t(() -> Short.parseShort(s))).append(' ').append(t(() -> Byte.parseByte(s))).append(' ').append(t(() -> Integer.valueOf(s))).append(' ').append(t(() -> Long.valueOf(s)))
					.append(' ').append(t(() -> Integer.decode(s))).append(' ').append(t(() -> Long.decode(s))).append(' ').append(t(() -> Short.decode(s))).append(' ').append(t(() -> Byte.decode(s)));
			p("int.parse." + i, o);
		}
		final String[] dec = { "0x1F", "0X1f", "#ff", "-#ff", "010", "-010", "0", "-0", "+0x10", "0x", "#", "0x-1", "0x80000000", "-0x80000000", "08", "0x7fffffffffffffff", "-0x8000000000000000",
				"0x8000000000000000", "+#7F", "0128", "00", "-00", "0x+1" };
		for (int i = 0; i < dec.length; i++) {
			final String s = dec[i];
			p("int.decode." + i, t(() -> Integer.decode(s)) + " " + t(() -> Long.decode(s)) + " " + t(() -> Short.decode(s)) + " " + t(() -> Byte.decode(s)));
		}
		c("int.parseNull", () -> Integer.parseInt(null));
		c("int.parseNull2", () -> Long.parseLong(null, 16));
		c("int.decodeNull", () -> Integer.decode(null));
		c("int.valueOfNull", () -> Integer.valueOf((String) null));
		c("int.cs", () -> p("int.cs", Integer.parseInt("xx123yy", 2, 5, 10) + " " + Long.parseLong("ab-ffcd", 2, 5, 16) + " " + t(() -> Integer.parseInt("123", 1, 5, 10)) + " "
				+ t(() -> Integer.parseInt("123", 2, 2, 10)) + " " + t(() -> Integer.parseInt("1-3", 1, 3, 10)) + " " + Integer.parseUnsignedInt("ffffffff", 0, 8, 16)));
		final Random r = new Random(31337);
		for (int line = 0; line < 6; line++) {
			final StringBuilder o = new StringBuilder();
			for (int k = 0; k < 10; k++) {
				final int v = line < 2 ? r.nextInt() : r.nextInt(1 << (r.nextInt(30) + 1)) - (1 << 15);
				final long l = r.nextLong() >> r.nextInt(64);
				final int rad = 2 + r.nextInt(35);
				o.append(Integer.toString(v, rad)).append(',').append(Long.toString(l, rad)).append(',').append(Integer.toUnsignedString(v, rad)).append(',').append(Long.toUnsignedString(l, rad)).append(',')
						.append(Integer.toHexString(v)).append(',').append(Long.toOctalString(l)).append(',').append(Integer.toBinaryString(v >>> 20)).append(',').append(Integer.reverse(v)).append(',')
						.append(Long.reverse(l)).append(',').append(Integer.reverseBytes(v)).append(',').append(Long.reverseBytes(l)).append(',').append(Integer.bitCount(v)).append(',')
						.append(Long.bitCount(l)).append(',').append(Integer.highestOneBit(v)).append(',').append(Long.lowestOneBit(l)).append(',').append(Integer.numberOfLeadingZeros(v)).append(',')
						.append(Long.numberOfTrailingZeros(l)).append(',').append(Integer.rotateLeft(v, rad)).append(',').append(Long.rotateRight(l, rad)).append(',')
						.append(Integer.compareUnsigned(v, rad - 20)).append(',').append(Long.compareUnsigned(l, -rad)).append(',').append(t(() -> Integer.divideUnsigned(v, rad - 20))).append(',')
						.append(t(() -> Long.remainderUnsigned(l, rad - 20))).append(',').append(Integer.toUnsignedLong(v)).append(',').append(Long.hashCode(l)).append(',')
						.append(Integer.signum(v)).append(',').append(Integer.parseInt(Integer.toString(v, rad), rad) == v).append(',')
						.append(Long.parseUnsignedLong(Long.toUnsignedString(l, rad), rad) == l).append(',').append(Integer.compress(v, l > 0 ? 0x0F0F0F0F : -1)).append(',')
						.append(Integer.expand(v, 0x00FF00FF)).append(',').append(Long.compress(l, 0xFF00FF00FF00FF00L)).append(';');
			}
			p("int.rand." + line, o);
		}
		c("int.misc", () -> p("int.misc", Integer.toString(Integer.MIN_VALUE, 36) + " " + Long.toString(Long.MIN_VALUE, 2) + " " + Integer.toString(255, 99) + " " + Integer.toUnsignedString(-1) + " "
				+ Long.toUnsignedString(-1L) + " " + Long.divideUnsigned(-1L, 3) + " " + Long.remainderUnsigned(-1L, 7) + " " + Integer.MAX_VALUE / -1 + " " + Integer.MIN_VALUE / -1 + " " + Long.MIN_VALUE / -1
				+ " " + Integer.MIN_VALUE % -1 + " " + Math.abs(Integer.MIN_VALUE) + " " + Integer.hashCode(-5) + " " + Short.toUnsignedInt((short) -1) + " " + Byte.toUnsignedLong((byte) -1) + " "
				+ Short.reverseBytes((short) 0x1234) + " " + Integer.sum(1, 2) + " " + Long.max(3, -4) + " " + Short.compare((short) 1, (short) -1) + " " + Byte.compare((byte) -128, (byte) 127)));
	}

	static final String[] FSTR = { "1", "1.5f", "1.5d", "1.5F", "1.5D", " 1.5 ", "\t1.5\n", "1e10", "1e-400", "1e400", "-0", "+0.0", ".5", "5.", "0x1p3", "0x1.8p1", "0X1P-2", "0x.8p0", "0x1.fffffffffffffp1023",
			"NaN", "-NaN", "+Infinity", "-Infinity", "Infinity", "infinity", "", " ", "1e", "e1", "1.2.3", "0x1", "1_000", "\u0661", "1,5", "3.4028235e38", "3.4028236e38", "1.4e-45", "7e-46", "7.1e-46",
			"2.4703282292062327e-324", "2.4703282292062328e-324", "4.9e-324", "1.7976931348623157e308", "1.7976931348623159e308", "9007199254740993", "0.1", "123456789012345678901234567890", "1e-5",
			"0x1p-1074", "0x1p-1075", "0x1.0000000000001p-1075", "1.0E+2", "1.0e-2f", "0.0000001e7", ".e1", "+.5", "-.5e-2", "1e+", "0x1.p1", "0xp1", "1.5x", "\u00a01", "1\u2003" };

	static void floats() {
		for (int i = 0; i < FSTR.length; i++) {
			final String s = FSTR[i];
			p("flt.parse." + i, t(() -> Double.parseDouble(s)) + " " + t(() -> Float.parseFloat(s)) + " " + t(() -> Double.valueOf(s)) + " " + t(() -> Float.valueOf(s)));
		}
		c("flt.parseNull", () -> Double.parseDouble(null));
		c("flt.parseNull2", () -> Float.parseFloat(null));
		final Random r = new Random(2718);
		for (int line = 0; line < 8; line++) {
			final StringBuilder o = new StringBuilder();
			for (int k = 0; k < 12; k++) {
				final double d = line < 3 ? Double.longBitsToDouble(r.nextLong()) : (r.nextInt(2000000) - 1000000) / Math.pow(10, r.nextInt(12));
				final float f = line < 3 ? Float.intBitsToFloat(r.nextInt()) : (float) d;
				o.append(d).append(',').append(f).append(',').append(Double.toHexString(d)).append(',').append(Float.toHexString(f)).append(',').append(Double.doubleToLongBits(d)).append(',')
						.append(Float.floatToIntBits(f)).append(',').append(Double.hashCode(d)).append(',').append(Float.hashCode(f)).append(',').append(Double.compare(d, f)).append(',')
						.append(Double.parseDouble(Double.toString(d)) == d || Double.isNaN(d)).append(',').append(Float.parseFloat(Float.toString(f)) == f || Float.isNaN(f)).append(',')
						.append((int) d).append(',').append((long) d).append(',').append((int) f).append(',').append((short) d).append(',').append((char) d + 0).append(',').append((byte) f).append(',')
						.append((float) d).append(',').append(Math.round(d)).append(',').append(Math.round(f)).append(',').append(Math.getExponent(d)).append(',').append(Math.ulp(f)).append(',')
						.append(Math.nextUp(d)).append(',').append(Math.nextDown(f)).append(';');
			}
			p("flt.rand." + line, o);
		}
		c("flt.misc", () -> p("flt.misc", Double.toString(1e7) + " " + 1e-3 + " " + 9.999999e-4 + " " + 1.0E21 + " " + 123456789.0 + " " + 1e23 + " " + 2e-323 + " " + Float.MIN_VALUE + " " + Float.MAX_VALUE + " "
				+ 1.0E7f + " " + 9999999f + " " + 0.001f + " " + 1.0E-4f + " " + 3.0e10f + " " + (0.1f + 0.2f) + " " + (0.1 + 0.2) + " " + (float) 0.1 + " " + 100.0f / 3 + " " + Double.MIN_NORMAL + " "
				+ Float.MIN_NORMAL + " " + Double.toHexString(Double.MIN_VALUE) + " " + Double.toHexString(-0.0) + " " + Float.toHexString(Float.MIN_VALUE) + " " + Double.toHexString(1.0) + " "
				+ Double.doubleToLongBits(Double.NaN) + " " + Float.floatToIntBits(Float.NaN) + " " + Double.compare(0.0, -0.0) + " " + Double.valueOf(0.0).equals(-0.0) + " " + (0.0 == -0.0) + " "
				+ Double.valueOf(Double.NaN).equals(Double.NaN) + " " + Double.isFinite(1e308 * 10) + " " + Float.isInfinite(1e38f * 10) + " " + Double.sum(1, 2) + " " + Float.max(-0.0f, 0.0f) + " "
				+ Math.min(-0.0, 0.0) + " " + Math.max(Double.NaN, 1) + " " + (int) Double.NaN + " " + (long) Double.POSITIVE_INFINITY + " " + (int) -1e20 + " " + (char) -1.5 + 0 + " " + Float.float16ToFloat((short) 0x3c00)
				+ " " + Float.floatToFloat16(65504f) + " " + Float.floatToFloat16(1e-8f) + " " + Float.float16ToFloat((short) 0x7c01)));
	}

	static void maths() {
		final Random r = new Random(1618);
		for (int line = 0; line < 6; line++) {
			final StringBuilder o = new StringBuilder();
			for (int k = 0; k < 10; k++) {
				final int a = r.nextInt() >> r.nextInt(32), b = (r.nextInt() >> r.nextInt(32)) | (k == 0 ? 0 : 1);
				final long x = r.nextLong() >> r.nextInt(64), y = (r.nextLong() >> r.nextInt(64)) | 1;
				final double d = (r.nextDouble() - 0.5) * Math.pow(10, r.nextInt(20) - 8), e = (r.nextDouble() - 0.5) * 100;
				final float f = (float) d;
				o.append(t(() -> Math.floorDiv(a, b))).append(',').append(t(() -> Math.floorMod(a, b))).append(',').append(t(() -> Math.ceilDiv(a, b))).append(',').append(t(() -> Math.ceilMod(x, y))).append(',')
						.append(Math.floorDiv(x, y)).append(',').append(Math.floorMod(x, b == 0 ? 1 : b)).append(',').append(t(() -> Math.addExact(a, b))).append(',').append(t(() -> Math.multiplyExact(a, b)))
						.append(',').append(t(() -> Math.multiplyExact(x, y))).append(',').append(t(() -> Math.subtractExact(x, y))).append(',').append(t(() -> Math.toIntExact(x))).append(',')
						.append(Math.multiplyHigh(x, y)).append(',').append(Math.unsignedMultiplyHigh(x, y)).append(',').append(t(() -> Math.absExact(a))).append(',').append(Math.abs(d)).append(',')
						.append(Math.rint(d)).append(',').append(Math.round(d * 1000) / 1000.0).append(',').append(Math.floor(d)).append(',').append(Math.ceil(f)).append(',').append(Math.signum(d)).append(',')
						.append(Math.copySign(e, d)).append(',').append(Math.IEEEremainder(d, e)).append(',').append(d % e).append(',').append(f % (float) e).append(',').append(Math.scalb(d, a % 50)).append(',')
						.append(Math.fma(d, e, f)).append(',').append(Math.fma(f, (float) e, 1f)).append(',').append(Math.sqrt(Math.abs(d))).append(',').append(StrictMath.cbrt(d)).append(',')
						.append(Math.hypot(d, e)).append(',').append(Math.nextAfter(d, e)).append(',').append(Math.nextAfter(f, e)).append(',').append(t(() -> Math.clamp(x, a, a + 1000))).append(',')
						.append(Math.clamp(d, -1.0, 1.0)).append(',').append(StrictMath.floorMod(x, y)).append(',').append(Math.toDegrees(e)).append(',').append(Math.toRadians(e)).append(';');
			}
			p("math.rand." + line, o);
		}
		c("math.edge", () -> p("math.edge", Math.round(0.49999999999999994) + " " + Math.round(-0.5) + " " + Math.round(2.5) + " " + Math.round(-2.5f) + " " + Math.round(Double.NaN) + " " + Math.round(1e20) + " "
				+ Math.round(-1e20f) + " " + Math.rint(-0.5) + " " + Math.rint(0.5) + " " + Math.rint(1.5) + " " + Math.ceil(-0.4) + " " + Math.floor(-0.0) + " " + Math.abs(-0.0) + " " + Math.signum(-0.0)
				+ " " + Math.sqrt(-1) + " " + Math.pow(0, 0) + " " + Math.pow(-8, 1.0 / 3) + " " + Math.pow(2, 0.5) + " " + Math.pow(-2, 3) + " " + Math.pow(Double.NaN, 0) + " " + Math.pow(1, Double.NaN) + " "
				+ Math.pow(-1, Double.POSITIVE_INFINITY) + " " + Math.atan2(0.0, -0.0) + " " + Math.atan2(-0.0, -0.0) + " " + Math.hypot(Double.POSITIVE_INFINITY, Double.NaN) + " " + Math.ulp(0.0) + " "
				+ Math.ulp(Double.MAX_VALUE) + " " + Math.getExponent(0.0) + " " + Math.getExponent(Double.MIN_VALUE) + " " + Math.getExponent(Float.NaN) + " " + Math.IEEEremainder(5, 3) + " "
				+ Math.IEEEremainder(-5, 3) + " " + Math.IEEEremainder(3, 2) + " " + Math.IEEEremainder(5, 2) + " " + Math.floorMod(-7, 3) + " " + Math.floorMod(7, -3) + " " + Math.floorDiv(-7, 2) + " "
				+ Math.ceilDiv(7, 2) + " " + Math.ceilDiv(-7, 2) + " " + StrictMath.sin(Math.PI) + " " + StrictMath.cos(1e10) + " " + StrictMath.exp(1) + " " + StrictMath.log(10) + " " + StrictMath.log10(1000)
				+ " " + StrictMath.tan(1) + " " + StrictMath.atan(1) * 4 + " " + StrictMath.sinh(1) + " " + StrictMath.tanh(0.5) + " " + StrictMath.expm1(1e-10) + " " + StrictMath.log1p(1e-10) + " "
				+ StrictMath.asin(0.5) + " " + StrictMath.acos(-1) + " " + StrictMath.pow(10, -2) + " " + StrictMath.pow(2, 62) + " " + Math.scalb(1.0, -1075) + " " + Math.scalb(1.0f, 128)));
		c("math.exact1", () -> Math.addExact(Integer.MAX_VALUE, 1));
		c("math.exact2", () -> Math.multiplyExact(Long.MAX_VALUE, 2));
		c("math.exact3", () -> Math.toIntExact(1L << 32));
		c("math.exact4", () -> Math.negateExact(Integer.MIN_VALUE));
		c("math.exact5", () -> Math.incrementExact(Long.MAX_VALUE));
		c("math.exact6", () -> Math.absExact(Long.MIN_VALUE));
		c("math.exact7", () -> Math.floorDiv(1, 0));
		c("math.exact8", () -> Math.divideExact(Integer.MIN_VALUE, -1));
		c("math.exact9", () -> Math.clamp(5, 10, 1));
		c("math.exact10", () -> Math.floorMod(5L, 0L));
	}

	static void strings() {
		final String[] ss = { "\u00df", "\ufb01", "\u0130", "\u03a3\u0391\u03a3", "\u01c5", "\u0149", "Stra\u00dfe", "T\u0130TLE", "title", "\u1f80", "\u0390", "i\u0307", "\u0345", "\u03a3a",
				"a\u03a3", "a\u03a3 b", "\ud801\udc00", "\ud801\udc28", "\u2160", "\u24b6", "\u10a0", "\u13a0", "\uab70", "\u1e9e", "\u0131", "abc\ud800", "\u0587", "\u1fb3", "\u1ff3\u0301" };
		final Locale[] locs = { Locale.ROOT, Locale.ENGLISH, Locale.forLanguageTag("tr"), Locale.forLanguageTag("az"), Locale.forLanguageTag("lt"), Locale.forLanguageTag("el"), Locale.GERMAN };
		for (int i = 0; i < ss.length; i++) {
			final String s = ss[i];
			final StringBuilder o = new StringBuilder();
			o.append(s.toUpperCase()).append(' ').append(s.toLowerCase()).append(' ');
			for (final Locale l : locs) o.append(s.toUpperCase(l)).append('|').append(s.toLowerCase(l)).append(' ');
			o.append(s.length()).append(' ').append(s.codePointCount(0, s.length())).append(' ').append(s.hashCode()).append(' ').append(s.equalsIgnoreCase(s.toUpperCase())).append(' ')
					.append(s.compareToIgnoreCase(s.toLowerCase())).append(' ').append(s.isBlank()).append(' ').append(s.strip().length());
			p("str.case." + i, o);
		}
		c("str.ic", () -> p("str.ic", "\u00df".equalsIgnoreCase("SS") + " " + "\u01c5".equalsIgnoreCase("\u01c6") + " " + "\u0130".equalsIgnoreCase("i") + " " + "\u0131".equalsIgnoreCase("I") + " "
				+ "\u212a".equalsIgnoreCase("k") + " " + "\u03c2".equalsIgnoreCase("\u03a3") + " " + "abc".compareToIgnoreCase("ABD") + " " + "\u00e9".compareToIgnoreCase("\u00c9") + " "
				+ "a".compareToIgnoreCase("\u00e1") + " " + "Hello".regionMatches(true, 1, "XELLX", 1, 3) + " " + "\ud801\udc00x".equalsIgnoreCase("\ud801\udc28X") + " "
				+ String.CASE_INSENSITIVE_ORDER.compare("\u0130", "i") + " " + "TITLE".toLowerCase(Locale.forLanguageTag("tr")).equals("t\u0131tle")));
		c("str.ws", () -> p("str.ws", "[" + "\u2003x\u2003".strip() + "][" + "\u2003x\u2003".trim() + "][" + " \u0000x\u001f ".trim() + "][" + "\u00a0x".strip() + "][" + "\u00a0".isBlank() + "]["
				+ "\u2028".isBlank() + "][" + "\u0085x".strip() + "][" + " \t\n".isBlank() + "][" + "\u001cx\u001f".strip() + "][" + "  a  b  ".stripLeading() + "][" + "  a  b  ".stripTrailing() + "]"));
		c("str.split", () -> p("str.split", Arrays.toString("a,b,,".split(",")) + Arrays.toString(",a".split(",")) + Arrays.toString("".split(",")) + Arrays.toString("abc".split("")) + Arrays.toString("a,b,,".split(",", -1))
				+ Arrays.toString("a,b,c".split(",", 2)) + Arrays.toString("a1b22c333".split("\\d+")) + Arrays.toString(" a  b ".split(" ")) + Arrays.toString("a|b".split("|")) + Arrays.toString("a.b".split("\\."))
				+ Arrays.toString("x".split("x")) + Arrays.toString("xax".split("x")) + Arrays.toString("\ud83d\ude00a".split("")) + Arrays.toString("a:b:c".split(":", 0)) + Arrays.toString("boo:and:foo".split("o", -2))));
		// split results by length and element, so [""] and [] differ: no-match and empty input, capture groups
		// (never in the result), a zero-width match next to the previous one, limit<0 with an empty match at
		// the end, limit>0 with a zero-width match at index 0, and Pattern.split on empty input
		c("str.split.exact", () -> {
			final java.util.function.Function<String[], String> f = (a) -> a.length + "<" + String.join("|", a) + ">";
			p("str.split.exact", f.apply("".split(",")) + f.apply("".split("")) + f.apply("".split(",", -1)) + f.apply("a b".split("(\u00a7.)|[^\\w\u00a7]+"))
					+ f.apply("a\u00a7cb x".split("(\u00a7.)|[^\\w\u00a7]+")) + f.apply("a1b2".split("(\\d)")) + f.apply("a,b".split(",|(?=b)")) + f.apply("ab".split("", -1))
					+ f.apply("abc".split("", 2)) + f.apply("::a".split(":")) + f.apply("a,b,".split(",", -1)) + f.apply("camelCaseString".split("(?=[A-Z])", -1))
					+ f.apply("xyz".split("(?=y)|(?=z)", 5)) + f.apply("baaa".split("a*")) + f.apply("baaa".split("a*", -1)) + f.apply(",".split(","))
					+ f.apply(java.util.regex.Pattern.compile("").split("")) + f.apply(java.util.regex.Pattern.compile(",").split("", 0))
					+ f.apply(java.util.regex.Pattern.compile("(-)").split("1-2-3")) + f.apply(java.util.regex.Pattern.compile("x*").split("axbxx", -1)));
		});
		c("str.cp", () -> {
			final String s = "a\ud83d\ude00b\ud800c";
			p("str.cp", s.codePointAt(1) + " " + s.codePointAt(2) + " " + s.codePointBefore(3) + " " + s.codePointCount(0, s.length()) + " " + s.offsetByCodePoints(0, 3) + " " + Arrays.toString(s.codePoints().toArray()) + " "
					+ Arrays.toString(s.chars().toArray()) + " " + new String(new int[] { 0x1F600, 97, 0x10400 }, 0, 3) + " " + new StringBuilder(s).reverse() + " " + new StringBuilder("ab").appendCodePoint(0x1F600).length()
					+ " " + s.indexOf(0x1F600) + " " + s.lastIndexOf(0xD800) + " " + String.valueOf(Character.toChars(0x10FFFF)).codePointAt(0));
		});
		c("str.misc", () -> p("str.misc", "ab".repeat(3) + " " + String.join("-", "a", "b") + " " + "  x\n    y\n".stripIndent().replace("\n", "/") + " " + "a\nb".indent(2).replace("\n", "/") + " "
				+ "\\t\\101\\n".translateEscapes().replace("\n", "/") + " " + "%d-%s".formatted(5, "x") + " " + "Hello".chars().sum() + " " + "abc".contains("") + " " + "abc".indexOf("", 5) + " "
				+ "abc".lastIndexOf("", 10) + " " + "aaa".replace("aa", "b") + " " + "a.b.c".replaceAll(".", "x") + " " + "abc".replaceFirst("(b)", "[$1]") + " " + "AbC".chars().filter(Character::isUpperCase).count()
				+ " " + "x".compareTo("xyz") + " " + "\u00e9".compareTo("f") + " " + "\ud83d\ude00".compareTo("\uffff") + " " + String.valueOf((Object) null) + " " + "abc".matches("[a-c]+") + " "
				+ "A1".toLowerCase().equals("a1") + " " + "abc".describeConstable().get() ));
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
