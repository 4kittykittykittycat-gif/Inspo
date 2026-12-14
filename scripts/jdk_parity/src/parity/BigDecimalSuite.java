package parity;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.MathContext;
import java.math.RoundingMode;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import java.util.function.Consumer;

/**
 * java.math.BigDecimal / MathContext / RoundingMode as mods use them for money, economy and config maths:
 * parsing, layout, every arithmetic family with MathContext and RoundingMode, conversions, exceptions and
 * Formatter %e %f %g. Randomised operands come from a fixed seed so both sides see the same values.
 */
public final class BigDecimalSuite {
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
			if (v instanceof BigDecimal[] a) return Arrays.toString(a);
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

	static final RoundingMode[] RMS = RoundingMode.values();
	static final MathContext[] MCS = { MathContext.UNLIMITED, MathContext.DECIMAL32, MathContext.DECIMAL64, MathContext.DECIMAL128, new MathContext(1, RoundingMode.HALF_UP),
			new MathContext(3, RoundingMode.HALF_EVEN), new MathContext(5, RoundingMode.DOWN), new MathContext(7, RoundingMode.CEILING), new MathContext(2, RoundingMode.FLOOR),
			new MathContext(4, RoundingMode.UP), new MathContext(6, RoundingMode.HALF_DOWN), new MathContext(20, RoundingMode.HALF_EVEN) };

	static BigDecimal rnd(final Random r) {
		final int kind = r.nextInt(6);
		final int digits = 1 + r.nextInt(kind == 0 ? 40 : 18);
		final StringBuilder b = new StringBuilder();
		if (r.nextBoolean()) b.append('-');
		b.append(1 + r.nextInt(9));
		for (int i = 1; i < digits; i++) b.append(r.nextInt(10));
		BigInteger u = new BigInteger(b.toString());
		if (r.nextInt(8) == 0) u = u.multiply(BigInteger.TEN.pow(r.nextInt(6)));
		if (r.nextInt(15) == 0) u = BigInteger.ZERO;
		return new BigDecimal(u, r.nextInt(50) - 15);
	}

	static final String[] PARSE = { "0", "-0", "+1", "00012.3400", ".5", "5.", "1e3", "1E+3", "1e-3", "-1.23E-10", "123456789012345678901234567890.123456789", "0.000", "0E-10",
			"0e+5", "12345678901234567", "123456789012345678", "1234567890123456789", "-123456789012345678", "-1234567890123456789", "1e2147483647", "1e2147483648",
			"1e-2147483648", "1e-2147483649", "1e9999999999", "1e99999999999", "1e00000000001", "1e+", "1e", "", "-", "+", ".", "1..2", "1.2.3", "abc", "1a",
			"12345678901234567890a", "1e1.5", "\u0661\u0662", "1\u06f0", "1e\u0662", " 1", "1 ", "0x10", "NaN", "Infinity", "1_000", "--1", "+-1", "1e--1", "000000000000000000000000",
			"0.00000000000000000000001", "1234567890123456789.e5", "9223372036854775807", "-9223372036854775808", "9223372036854775808", "1E-6", "1E-7", "123E-9",
			"12345678901234567890123E+5", "\uff11\uff12\uff13", "1e00000000000000000000005" };

	static List<String> run() {
		OUT.clear();
		parsing();
		layout();
		doubles();
		floats();
		roundingTable();
		arithmetic();
		mathContext();
		errors();
		formatter();
		misc();
		return OUT;
	}

	static String desc(final BigDecimal x) {
		return x + "|" + x.scale() + "|" + x.precision() + "|" + x.unscaledValue();
	}

	static void parsing() {
		for (int i = 0; i < PARSE.length; i++) {
			final String s = PARSE[i];
			final String key = "bd.parse." + i;
			c(key, () -> p(key, desc(new BigDecimal(s))));
		}
		c("bd.chars", () -> {
			final char[] a = "xx123.45yy".toCharArray();
			p("bd.chars", desc(new BigDecimal(a, 2, 6)) + " " + desc(new BigDecimal(a, 2, 3)) + " " + desc(new BigDecimal("9.87".toCharArray())) + " "
					+ desc(new BigDecimal("123.456".toCharArray(), 0, 7, new MathContext(4))) + " " + desc(new BigDecimal("98765".toCharArray(), new MathContext(2, RoundingMode.DOWN))));
		});
		c("bd.charsBad1", () -> new BigDecimal("12".toCharArray(), 1, 5));
		c("bd.charsBad2", () -> new BigDecimal("12".toCharArray(), -1, 1));
		c("bd.charsBad3", () -> new BigDecimal("12".toCharArray(), 1, 0));
		c("bd.charsExp", () -> new BigDecimal("1e+5".toCharArray(), 0, 3));
		c("bd.charsExp2", () -> p("bd.charsExp2", desc(new BigDecimal("1e5x".toCharArray(), 0, 3))));
		final String[] mcIn = { "123.456789", "9999.5", "0.000123456", "-98765.4321", "1E+10", "123456789012345678901234567890", "5", "15", "25", "-25", "0.00" };
		for (int i = 0; i < mcIn.length; i++) {
			final String s = mcIn[i];
			final String key = "bd.parseMc." + i;
			c(key, () -> {
				final StringBuilder b = new StringBuilder();
				for (final MathContext mc : MCS) b.append(t(() -> desc(new BigDecimal(s, mc)))).append(' ');
				p(key, b);
			});
		}
		c("bd.ctors", () -> p("bd.ctors", desc(new BigDecimal(123456789, new MathContext(3))) + " " + desc(new BigDecimal(-98765432109876543L, new MathContext(5, RoundingMode.CEILING))) + " "
				+ desc(new BigDecimal(new BigInteger("123456789012345678901234567890"), 7, new MathContext(10))) + " " + desc(new BigDecimal(new BigInteger("-5555"), new MathContext(2, RoundingMode.HALF_EVEN)))
				+ " " + desc(new BigDecimal(Integer.MIN_VALUE)) + " " + desc(new BigDecimal(Long.MIN_VALUE)) + " " + desc(new BigDecimal(new BigInteger("42"), -3)) + " " + desc(new BigDecimal(0.1, MathContext.DECIMAL64))
				+ " " + desc(new BigDecimal(-2.5e-300, new MathContext(3)))));
	}

	static void layout() {
		final String[] us = { "0", "1", "-1", "7", "12", "123", "1234567", "-98765432109876543210" };
		for (final String u : us) {
			final BigInteger bi = new BigInteger(u);
			final StringBuilder b = new StringBuilder();
			for (int sc = -14; sc <= 14; sc++) {
				final BigDecimal x = new BigDecimal(bi, sc);
				b.append(x).append('/').append(x.toEngineeringString()).append('/').append(x.toPlainString()).append(' ');
			}
			for (final int sc : new int[] { 100, -100, Integer.MAX_VALUE, Integer.MIN_VALUE, -Integer.MAX_VALUE }) {
				final BigDecimal x = new BigDecimal(bi, sc);
				b.append(x).append('/').append(x.toEngineeringString()).append(' ');
			}
			p("bd.layout." + u, b);
		}
	}

	static final double[] DV = { 0, -0.0, 1, -1, 0.1, 0.5, 1.005, 2.675, 0.125, 1234567.891, -1234.5, 0.001, 1e20, 1.5e-7, 123456789012345678.0, Double.MAX_VALUE, Double.MIN_VALUE,
			Double.MIN_NORMAL, 99.995, 0.045, 1e-300, 3.14159265358979, 100, 1e7, 1e-3, 1e-4, 123456.0, 1234567.0, 9.999999999999999e22, 1e23, 4.35, 0.3 };

	static void doubles() {
		for (int i = 0; i < DV.length; i++) {
			final double d = DV[i];
			final String key = "bd.dbl." + i;
			c(key, () -> p(key, desc(BigDecimal.valueOf(d)) + " " + (Math.abs(d) < 1e30 && Math.abs(d) > 1e-30 || d == 0 ? desc(new BigDecimal(d)) : new BigDecimal(d).precision() + "/" + new BigDecimal(d).scale())));
		}
		final Random r = new Random(77);
		for (int line = 0; line < 8; line++) {
			final StringBuilder b = new StringBuilder();
			for (int k = 0; k < 12; k++) {
				double d;
				do d = Double.longBitsToDouble(r.nextLong()); while (Double.isNaN(d) || Double.isInfinite(d));
				if (k % 2 == 1) d = r.nextInt(100000) / 1000.0;
				final BigDecimal v = BigDecimal.valueOf(d);
				final BigDecimal e = new BigDecimal(d);
				b.append(v).append(' ').append(e.precision()).append('/').append(e.scale()).append('/').append(e.unscaledValue().hashCode()).append(' ').append(v.doubleValue() == d).append(' ')
						.append(e.doubleValue() == d).append(';');
			}
			p("bd.dblr." + line, b);
		}
		c("bd.dblNaN", () -> BigDecimal.valueOf(Double.NaN));
		c("bd.dblInf", () -> new BigDecimal(Double.POSITIVE_INFINITY));
	}

	static void floats() {
		final Random r = new Random(99);
		final StringBuilder b = new StringBuilder();
		for (int k = 0; k < 60; k++) {
			float f;
			do f = Float.intBitsToFloat(r.nextInt()); while (Float.isNaN(f) || Float.isInfinite(f) || f == Float.MAX_VALUE || f == -Float.MAX_VALUE);
			final BigDecimal lo = new BigDecimal(f), hi = new BigDecimal(Math.nextUp(f));
			final BigDecimal mid = lo.add(hi).divide(BigDecimal.valueOf(2));
			final BigDecimal eps = mid.ulp().max(new BigDecimal("1E-60"));
			for (final BigDecimal v : new BigDecimal[] { mid, mid.add(eps), mid.subtract(eps), lo, mid.round(MathContext.DECIMAL64) })
				b.append(Integer.toHexString(Float.floatToIntBits(v.floatValue()))).append(',').append(Double.toString(v.doubleValue())).append(' ');
			if (k % 10 == 9) {
				p("bd.flt." + k / 10, b);
				b.setLength(0);
			}
		}
		final BigDecimal fmaxMid = new BigDecimal(Float.MAX_VALUE).add(new BigDecimal(Math.ulp(Float.MAX_VALUE)).divide(BigDecimal.valueOf(2)));
		final BigDecimal tiny = new BigDecimal(Float.MIN_VALUE).divide(BigDecimal.valueOf(2));
		p("bd.fltEdge", Float.floatToIntBits(fmaxMid.floatValue()) + " " + Float.floatToIntBits(fmaxMid.subtract(new BigDecimal("1E-30")).floatValue()) + " "
				+ Float.floatToIntBits(fmaxMid.add(BigDecimal.ONE).floatValue()) + " " + Float.floatToIntBits(tiny.floatValue()) + " " + Float.floatToIntBits(tiny.add(new BigDecimal("1E-80")).floatValue()) + " "
				+ Float.floatToIntBits(tiny.negate().subtract(new BigDecimal("1E-80")).floatValue()) + " " + new BigDecimal("1E-400").doubleValue() + " " + new BigDecimal("-1E400").doubleValue() + " "
				+ new BigDecimal("1E400").floatValue() + " " + new BigDecimal("2.4703282292062327e-324").doubleValue() + " " + new BigDecimal("2.4703282292062328e-324").doubleValue() + " "
				+ new BigDecimal("0.1").floatValue() + " " + new BigDecimal("16777217").floatValue() + " " + new BigDecimal("33554435").floatValue());
	}

	static void roundingTable() {
		final String[] vs = { "5.5", "2.5", "1.6", "1.1", "1.0", "-1.0", "-1.1", "-1.6", "-2.5", "-5.5", "0.5", "-0.5", "0.05", "9.95", "-9.95", "0.0000", "123.4500" };
		for (final String v : vs) {
			final BigDecimal x = new BigDecimal(v);
			final StringBuilder b = new StringBuilder();
			for (final RoundingMode rm : RMS) {
				b.append(rm.name()).append(':').append(t(() -> x.setScale(0, rm))).append('/').append(t(() -> x.round(new MathContext(1, rm)))).append('/').append(t(() -> x.setScale(1, rm)))
						.append('/').append(t(() -> x.divide(BigDecimal.valueOf(3), 2, rm))).append(' ');
			}
			p("bd.rm." + v, b);
		}
	}

	static void arithmetic() {
		final Random r = new Random(4242);
		for (int i = 0; i < 160; i++) {
			final BigDecimal a = rnd(r), b = rnd(r);
			final MathContext mc = MCS[r.nextInt(MCS.length)];
			final RoundingMode rm = RMS[r.nextInt(RMS.length)];
			final int sc = r.nextInt(30) - 8;
			final int n = r.nextInt(7);
			final int mv = r.nextInt(21) - 10;
			final StringBuilder o = new StringBuilder();
			o.append(a).append(' ').append(b).append(' ').append(mc).append(' ').append(rm).append(" | ");
			o.append(t(() -> a.add(b))).append(' ').append(t(() -> a.subtract(b))).append(' ').append(t(() -> a.multiply(b))).append(' ');
			o.append(t(() -> a.add(b, mc))).append(' ').append(t(() -> a.subtract(b, mc))).append(' ').append(t(() -> a.multiply(b, mc))).append(' ');
			o.append(t(() -> a.divide(b, mc))).append(' ').append(t(() -> a.divide(b, sc, rm))).append(' ').append(t(() -> a.divide(b, rm))).append(' ').append(t(() -> a.divide(b))).append(' ');
			o.append(t(() -> a.divideToIntegralValue(b))).append(' ').append(t(() -> a.divideToIntegralValue(b, mc))).append(' ').append(t(() -> a.remainder(b))).append(' ')
					.append(t(() -> a.remainder(b, mc))).append(' ').append(t(() -> a.divideAndRemainder(b, mc))).append(' ');
			o.append(a.compareTo(b)).append(' ').append(a.equals(b)).append(' ').append(a.hashCode()).append(' ').append(a.min(b)).append(' ').append(a.max(b)).append(' ');
			o.append(t(() -> a.setScale(sc, rm))).append(' ').append(t(() -> a.round(mc))).append(' ').append(t(() -> a.stripTrailingZeros())).append(' ').append(t(() -> a.movePointLeft(mv))).append(' ')
					.append(t(() -> a.movePointRight(mv))).append(' ').append(t(() -> a.scaleByPowerOfTen(mv))).append(' ');
			o.append(t(() -> a.pow(n))).append(' ').append(t(() -> a.pow(n - 3, mc.getPrecision() == 0 ? MathContext.DECIMAL64 : mc))).append(' ').append(t(() -> a.abs().sqrt(mc))).append(' ')
					.append(t(() -> a.abs(mc))).append(' ').append(t(() -> a.negate(mc))).append(' ').append(t(() -> a.plus(mc))).append(' ');
			o.append(a.ulp()).append(' ').append(a.precision()).append(' ').append(a.signum()).append(' ').append(a.longValue()).append(' ').append(a.intValue()).append(' ').append(t(() -> a.longValueExact()))
					.append(' ').append(t(() -> a.intValueExact())).append(' ').append(t(() -> a.toBigInteger())).append(' ').append(t(() -> a.toBigIntegerExact())).append(' ').append(a.doubleValue())
					.append(' ').append(a.floatValue()).append(' ').append(a.toEngineeringString()).append(' ').append(a.toPlainString().length() > 80 ? a.toPlainString().length() : a.toPlainString());
			p("bd.ar." + i, o);
		}
		final String[][] pairs = { { "10", "3" }, { "1", "3" }, { "2", "3" }, { "1", "8" }, { "100", "0.25" }, { "-7", "2" }, { "7", "-2" }, { "0.0", "3" }, { "0", "0.000" }, { "1E+5", "1E-5" },
				{ "123.456", "0.001" }, { "19", "4" }, { "1", "7" }, { "355", "113" }, { "9000000000000000000", "95" }, { "9500000000000000000", "95" }, { "1E-30", "3E+30" }, { "6", "2.0" },
				{ "6.00", "2" }, { "1.000", "0.5" } };
		for (final String[] pr : pairs) {
			final BigDecimal a = new BigDecimal(pr[0]), b = new BigDecimal(pr[1]);
			final StringBuilder o = new StringBuilder();
			for (final MathContext mc : MCS) o.append(t(() -> a.divide(b, mc))).append(' ').append(t(() -> a.divideToIntegralValue(b, mc))).append(' ').append(t(() -> a.remainder(b, mc))).append(' ');
			o.append(t(() -> a.divide(b))).append(' ').append(t(() -> a.divideToIntegralValue(b))).append(' ').append(t(() -> a.remainder(b))).append(' ').append(t(() -> a.divide(b, 5, RoundingMode.HALF_EVEN)));
			p("bd.div." + pr[0] + "/" + pr[1], o);
		}
		final String[] sq = { "2", "4", "0.04", "100", "1E+4", "1E+3", "0.0", "0E-7", "1E-7", "123456789", "0.5", "2.25", "1E+101", "9", "99" };
		for (final String s : sq) {
			final BigDecimal x = new BigDecimal(s);
			final StringBuilder o = new StringBuilder();
			for (final MathContext mc : MCS) o.append(t(() -> x.sqrt(mc))).append(' ');
			for (final RoundingMode rm : RMS) o.append(t(() -> x.sqrt(new MathContext(3, rm)))).append(' ');
			p("bd.sqrt." + s, o);
		}
		final String[] pw = { "2", "1.1", "-3", "0.5", "10", "0", "-0.0", "1.0001" };
		for (final String s : pw) {
			final BigDecimal x = new BigDecimal(s);
			final StringBuilder o = new StringBuilder();
			for (final int k : new int[] { 0, 1, 2, 3, 10, 25, -1, -2, -5 }) o.append(t(() -> x.pow(k))).append('/').append(t(() -> x.pow(k, MathContext.DECIMAL32))).append('/').append(t(() -> x.pow(k, new MathContext(3, RoundingMode.DOWN)))).append(' ');
			p("bd.pow." + s, o);
		}
		final String[] addMc = { "1E+10", "1E-10", "0.000", "0", "-1E+10", "12345.678", "9.99999", "1E+30", "-0.5" };
		for (final String s1 : addMc) {
			final BigDecimal a = new BigDecimal(s1);
			final StringBuilder o = new StringBuilder();
			for (final String s2 : addMc) {
				final BigDecimal b = new BigDecimal(s2);
				o.append(t(() -> a.add(b, new MathContext(5)))).append('/').append(t(() -> a.add(b, new MathContext(2, RoundingMode.DOWN)))).append('/').append(t(() -> a.subtract(b, MathContext.DECIMAL32))).append(' ');
			}
			p("bd.addMc." + s1, o);
		}
	}

	static void mathContext() {
		c("bd.mc", () -> p("bd.mc", MathContext.UNLIMITED + "|" + MathContext.DECIMAL32 + "|" + MathContext.DECIMAL64 + "|" + MathContext.DECIMAL128 + "|" + new MathContext(5) + "|"
				+ new MathContext("precision=7 roundingMode=HALF_EVEN").equals(MathContext.DECIMAL32) + "|" + new MathContext(3, RoundingMode.FLOOR).getRoundingMode() + "|" + new MathContext(0).getPrecision()
				+ "|" + new MathContext(5).equals(new MathContext(5, RoundingMode.HALF_UP)) + "|" + new MathContext(5).equals(new MathContext(5, RoundingMode.HALF_EVEN))));
		c("bd.mcBad1", () -> new MathContext(-1));
		c("bd.mcBad2", () -> new MathContext(5, null));
		c("bd.mcBad3", () -> new MathContext("precision=7"));
		c("bd.mcBad4", () -> new MathContext("precision=x roundingMode=UP"));
		c("bd.mcBad5", () -> new MathContext("precision=7 roundingMode=SIDEWAYS"));
		c("bd.mcBad6", () -> new MathContext("precision=-1 roundingMode=UP"));
		c("bd.mcBad7", () -> new MathContext((String) null));
		c("bd.mcBad8", () -> new MathContext("Precision=7 roundingMode=UP"));
		c("bd.rmv", () -> p("bd.rmv", RoundingMode.valueOf("HALF_EVEN") + " " + RoundingMode.valueOf(4) + " " + Arrays.toString(RoundingMode.values()) + " " + RoundingMode.CEILING.ordinal()));
		c("bd.rmvBad1", () -> RoundingMode.valueOf("half_up"));
		c("bd.rmvBad2", () -> RoundingMode.valueOf(8));
		c("bd.rmvBad3", () -> RoundingMode.valueOf((String) null));
	}

	static void errors() {
		final BigDecimal x = new BigDecimal("12.5"), z = BigDecimal.ZERO;
		c("bd.e.div0", () -> x.divide(z));
		c("bd.e.div00", () -> z.divide(z));
		c("bd.e.div0mc", () -> x.divide(z, MathContext.DECIMAL32));
		c("bd.e.div0sc", () -> x.divide(z, 2, RoundingMode.HALF_UP));
		c("bd.e.div0rm", () -> x.divide(z, RoundingMode.HALF_UP));
		c("bd.e.div0big", () -> new BigDecimal("123456789012345678901234567890").divide(z, 2, RoundingMode.HALF_UP));
		c("bd.e.div0raise", () -> new BigDecimal("1").divide(z, 25, RoundingMode.HALF_UP));
		c("bd.e.dti0", () -> x.divideToIntegralValue(z));
		c("bd.e.rem0", () -> x.remainder(z));
		c("bd.e.nonterm", () -> BigDecimal.ONE.divide(BigDecimal.valueOf(3)));
		c("bd.e.unnec", () -> x.setScale(0, RoundingMode.UNNECESSARY));
		c("bd.e.unnecDiv", () -> BigDecimal.ONE.divide(BigDecimal.valueOf(3), 5, RoundingMode.UNNECESSARY));
		c("bd.e.badRm", () -> x.setScale(1, 99));
		c("bd.e.badRm2", () -> x.divide(x, 2, -1));
		c("bd.e.pow", () -> x.pow(-1));
		c("bd.e.pow2", () -> x.pow(1000000000));
		c("bd.e.pow3", () -> x.pow(1000000000, MathContext.DECIMAL32));
		c("bd.e.pow4", () -> x.pow(123456789, new MathContext(3)));
		c("bd.e.sqrtNeg", () -> x.negate().sqrt(MathContext.DECIMAL64));
		c("bd.e.sqrtInexact", () -> BigDecimal.valueOf(2).sqrt(MathContext.UNLIMITED));
		c("bd.e.sqrtUnnec", () -> BigDecimal.valueOf(2).sqrt(new MathContext(5, RoundingMode.UNNECESSARY)));
		c("bd.e.longEx", () -> new BigDecimal("9223372036854775808").longValueExact());
		c("bd.e.longEx2", () -> new BigDecimal("12345678901234567890.5").longValueExact());
		c("bd.e.longEx3", () -> new BigDecimal("0.5").longValueExact());
		c("bd.e.longEx4", () -> new BigDecimal("1.5").longValueExact());
		c("bd.e.intEx", () -> new BigDecimal("2147483648").intValueExact());
		c("bd.e.shortEx", () -> new BigDecimal("32768").shortValueExact());
		c("bd.e.byteEx", () -> new BigDecimal("-129").byteValueExact());
		c("bd.e.biEx", () -> new BigDecimal("1.5").toBigIntegerExact());
		c("bd.e.scaleOv", () -> new BigDecimal("1E-2147483647").multiply(new BigDecimal("1E-10")));
		c("bd.e.scaleOv2", () -> new BigDecimal("1E+2147483647").multiply(new BigDecimal("1E+10")));
		c("bd.e.scaleOv3", () -> p("bd.e.scaleOv3", new BigDecimal("0E-2147483647").multiply(new BigDecimal("1E-10")).scale()));
		c("bd.e.scaleOv4", () -> new BigDecimal("1E+2147483647").movePointRight(5));
		c("bd.e.scaleOv5", () -> new BigDecimal("5").scaleByPowerOfTen(Integer.MIN_VALUE).scaleByPowerOfTen(5));
		c("bd.e.divImpossible", () -> new BigDecimal("1E+10").divideToIntegralValue(new BigDecimal("3"), new MathContext(3)));
		c("bd.e.npeAdd", () -> x.add(null));
		c("bd.e.npeSub", () -> x.subtract(null));
		c("bd.e.npeMul", () -> x.multiply(null));
		c("bd.e.npeDiv", () -> x.divide((BigDecimal) null));
		c("bd.e.npeDivMc", () -> x.divide(null, MathContext.DECIMAL32));
		c("bd.e.npeDivSc", () -> x.divide(null, 2, RoundingMode.UP));
		c("bd.e.npeCmp", () -> x.compareTo(null));
		c("bd.e.npeStr", () -> new BigDecimal((String) null));
		c("bd.e.npeBi", () -> new BigDecimal((BigInteger) null));
		c("bd.e.npeRm", () -> x.setScale(1, (RoundingMode) null));
		c("bd.e.npeMc", () -> x.divide(x, (MathContext) null));
		c("bd.e.npeRound", () -> x.round(null));
		c("bd.e.npeSqrt", () -> x.sqrt(null));
		c("bd.e.npeAddMc", () -> x.add(x, null));
		c("bd.e.npeMin", () -> x.min(null));
		c("bd.e.npeChars", () -> new BigDecimal((char[]) null));
		c("bd.e.eq", () -> p("bd.e.eq", x.equals(null) + " " + x.equals("12.5") + " " + x.equals(new BigDecimal("12.50")) + " " + x.equals(new BigDecimal("12.5"))));
	}

	static void formatter() {
		final String[] vals = { "0", "0.00", "1", "-1", "0.5", "0.125", "1.005", "2.675", "-2.5", "1234567.891", "123456789012345678901234567890.123456789", "0.000123456", "1E+10", "-1E-10",
				"9.9995", "99999.95", "999999.5", "0.00009999", "1.23456789012345678901234567890", "5E-5", "0.0001", "100000" };
		final String[] fmts = { "%f", "%.2f", "%.0f", "%.10f", "%e", "%.3e", "%.0e", "%g", "%.3g", "%.10g", "%,.2f", "%010.3f", "%-14.4e|", "%+.1f", "%(.2f", "%#.0f", "%#.0e", "%E", "%G", "% .2f",
				"%15.6g|", "%.1g", "%.0g" };
		for (final String v : vals) {
			final BigDecimal x = new BigDecimal(v);
			final StringBuilder o = new StringBuilder();
			for (final String f : fmts) o.append(t(() -> String.format(Locale.ROOT, f, x))).append(' ');
			p("bd.fmt." + v, o);
		}
	}

	static void misc() {
		c("bd.identity", () -> p("bd.identity", (BigDecimal.valueOf(0) == BigDecimal.ZERO) + " " + (BigDecimal.valueOf(10) == BigDecimal.TEN) + " " + (new BigDecimal("0.000").stripTrailingZeros() == BigDecimal.ZERO)
				+ " " + (BigDecimal.valueOf(1, 0) == BigDecimal.ONE) + " " + BigDecimal.TWO + " " + BigDecimal.valueOf(5, -3) + " " + BigDecimal.valueOf(0, 7) + " " + BigDecimal.valueOf(-5, 2)));
		c("bd.cmp", () -> p("bd.cmp", new BigDecimal("1.0").compareTo(new BigDecimal("1.00")) + " " + new BigDecimal("1.0").equals(new BigDecimal("1.00")) + " " + new BigDecimal("1.0").hashCode() + " "
				+ new BigDecimal("1.00").hashCode() + " " + new BigDecimal("-0.0").hashCode() + " " + new BigDecimal("123456789012345678901234567890").hashCode() + " "
				+ new BigDecimal("-123456789012345678901234567890.5").hashCode() + " " + new BigDecimal("-9223372036854775808").hashCode() + " " + new BigDecimal("1E+3").compareTo(new BigDecimal("999.9999"))
				+ " " + new BigDecimal("-1E-3").compareTo(new BigDecimal("-0.00099")) + " " + new BigDecimal("0E+5").compareTo(BigDecimal.ZERO)));
		c("bd.conv", () -> p("bd.conv", new BigDecimal("1E+20").longValue() + " " + new BigDecimal("1E+20").intValue() + " " + new BigDecimal("-123.99").longValue() + " " + new BigDecimal("-123.99").intValue()
				+ " " + new BigDecimal("1E+64").longValue() + " " + new BigDecimal("1E+63").longValue() + " " + new BigDecimal("98765432109876543210.5").intValue() + " " + new BigDecimal("98765432109876543210.5").shortValue()
				+ " " + new BigDecimal("98765432109876543210.5").byteValue() + " " + new BigDecimal("0.999").intValue() + " " + new BigDecimal("1E-5").longValue() + " "
				+ new BigDecimal("123.456").toBigInteger() + " " + new BigDecimal("-1E+3").toBigIntegerExact() + " " + new BigDecimal("9223372036854775807").longValueExact() + " "
				+ new BigDecimal("-9223372036854775808.000").longValueExact() + " " + new BigDecimal("1E+2").intValueExact() + " " + new BigDecimal("127.0").byteValueExact()));
		c("bd.move", () -> p("bd.move", new BigDecimal("123.45").movePointLeft(2) + " " + new BigDecimal("123.45").movePointRight(4) + " " + new BigDecimal("1E+5").movePointLeft(0) + " "
				+ new BigDecimal("1E+5").movePointRight(0) + " " + new BigDecimal("1.5").movePointLeft(-3) + " " + new BigDecimal("12E+3").scaleByPowerOfTen(-5) + " " + new BigDecimal("0.000").movePointLeft(2)
				+ " " + new BigDecimal("0.000").movePointRight(5) + " " + new BigDecimal("100").stripTrailingZeros() + " " + new BigDecimal("0.0100").stripTrailingZeros() + " " + new BigDecimal("-1.2300E+7").stripTrailingZeros()));
		c("bd.scale", () -> p("bd.scale", new BigDecimal("1.5").setScale(3) + " " + new BigDecimal("0").setScale(-3) + " " + new BigDecimal("1.50").setScale(1) + " " + new BigDecimal("12345").setScale(-2, RoundingMode.HALF_UP)
				+ " " + new BigDecimal("-12345").setScale(-2, RoundingMode.CEILING) + " " + new BigDecimal("1.5").setScale(0, BigDecimal.ROUND_HALF_EVEN) + " " + new BigDecimal("2.5").divide(new BigDecimal("1"), BigDecimal.ROUND_HALF_EVEN)));
		c("bd.ulp", () -> p("bd.ulp", new BigDecimal("123.45").ulp() + " " + new BigDecimal("1E+5").ulp() + " " + BigDecimal.ZERO.ulp() + " " + new BigDecimal("0.000").ulp() + " " + new BigDecimal("1.0").precision()
				+ " " + new BigDecimal("0.00").precision() + " " + new BigDecimal("-0.001").precision() + " " + new BigDecimal("1E+100").precision()));
		c("bd.num", () -> {
			final Number n = new BigDecimal("42.75");
			final Comparable<BigDecimal> cmp = new BigDecimal("1");
			p("bd.num", n.intValue() + " " + n.longValue() + " " + n.doubleValue() + " " + n.floatValue() + " " + n.shortValue() + " " + n.byteValue() + " " + cmp.compareTo(BigDecimal.TEN) + " "
					+ String.valueOf(new BigDecimal("1E-7")) + " " + ("" + new BigDecimal("-0.0000001")) + " " + new BigDecimal("12.50").toString().length());
		});
		c("bd.sum", () -> {
			BigDecimal s = BigDecimal.ZERO;
			for (int i = 1; i <= 100; i++) s = s.add(BigDecimal.ONE.divide(BigDecimal.valueOf(i), MathContext.DECIMAL128));
			BigDecimal money = new BigDecimal("0.00");
			for (int i = 0; i < 1000; i++) money = money.add(new BigDecimal("0.10"));
			p("bd.sum", s + " " + money + " " + money.multiply(new BigDecimal("1.0725")).setScale(2, RoundingMode.HALF_EVEN) + " " + new BigDecimal("19.99").multiply(BigDecimal.valueOf(3)).subtract(new BigDecimal("0.01")));
		});
		c("bd.sort", () -> {
			final List<BigDecimal> l = new ArrayList<>(List.of(new BigDecimal("2.0"), new BigDecimal("-1"), new BigDecimal("2"), new BigDecimal("1E+1"), new BigDecimal("0.5"), new BigDecimal("1.99999")));
			l.sort(null);
			p("bd.sort", l + " " + new java.util.TreeSet<>(l) + " " + new java.util.HashSet<>(List.of(new BigDecimal("1.0"), new BigDecimal("1.00"))).size());
		});
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
