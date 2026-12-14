package parity;

import java.math.BigDecimal;
import java.math.BigInteger;
import java.math.RoundingMode;
import java.text.ChoiceFormat;
import java.text.DecimalFormat;
import java.text.DecimalFormatSymbols;
import java.text.FieldPosition;
import java.text.MessageFormat;
import java.text.NumberFormat;
import java.text.ParseException;
import java.text.ParsePosition;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Currency;
import java.util.List;
import java.util.Random;
import java.util.Locale;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicLong;
import java.util.function.Consumer;

/**
 * java.text.NumberFormat / DecimalFormat / DecimalFormatSymbols as mods use them for tooltips, HUD numbers,
 * config values and prices: patterns, rounding modes, exponent and negative subpatterns, locale symbols,
 * field positions and parsing. Non-ASCII output is escaped.
 */
public final class NumberSuite {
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

	private static void c(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName() + ": " + esc(String.valueOf(t.getMessage())));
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

	static final double[] VALUES = { 0, -0.0, 1, -1, 0.5, 1.005, 2.675, 0.125, 1234567.891, -1234.5, 0.001, -0.001, 1e20, 1.5e-7, 123456789012345678.0,
			Double.MAX_VALUE, Double.MIN_VALUE, Double.NaN, Double.POSITIVE_INFINITY, Double.NEGATIVE_INFINITY, 99.995, 0.045, 1e-300, 3.14159265358979 };

	static String fmtAll(final NumberFormat f) {
		final StringBuilder b = new StringBuilder();
		for (final double v : VALUES) {
			if (b.length() > 0) b.append(" | ");
			b.append(f.format(v));
		}
		return b.toString();
	}

	static String parse(final NumberFormat f, final String s) {
		final ParsePosition pp = new ParsePosition(0);
		final Number n = f.parse(s, pp);
		return (n == null ? "null" : n.getClass().getSimpleName() + ":" + n) + "@" + pp.getIndex() + "/" + pp.getErrorIndex();
	}

	static String digits(final NumberFormat f) {
		return f.getMinimumIntegerDigits() + "," + f.getMaximumIntegerDigits() + "," + f.getMinimumFractionDigits() + "," + f.getMaximumFractionDigits() + ","
				+ f.isGroupingUsed() + "," + f.isParseIntegerOnly();
	}

	static String syms(final DecimalFormatSymbols s) {
		return s.getZeroDigit() + " " + s.getGroupingSeparator() + " " + s.getDecimalSeparator() + " " + s.getPerMill() + " " + s.getPercent() + " "
				+ s.getDigit() + " " + s.getPatternSeparator() + " " + s.getMinusSign() + " " + s.getInfinity() + " " + s.getNaN() + " "
				+ s.getCurrencySymbol() + " " + s.getInternationalCurrencySymbol() + " " + s.getExponentSeparator() + " " + s.getMonetaryDecimalSeparator()
				+ " " + s.getMonetaryGroupingSeparator() + " " + s.getCurrency();
	}

	static final String[] PATTERNS = { "#.##", "0.00", "#,##0.00", "#,##0.###", "0.#", "00.00", "#", "0", "#.#", "0.0#", "#,###", "0.00%", "#%", "0.0‰",
			"¤#,##0.00", "'#'#", "0.###E0", "00.###E0", "##0.#####E0", "0.0E00", "#,##0.00;(#,##0.00)", "+0;-0", "0.00 'kg'", "#,##0.0 ¤¤", "000000",
			"#,##,###", "0000.0000", "#.", "##0.##E0", "0.##E0", "#E0", ".00", "#,##0.00;-#,##0.00", "'it''s' 0", "0.00 ¤", "#.##;neg#.##suf" };

	static void patterns() {
		for (final String pat : PATTERNS) {
			c("n.pat." + pat, () -> {
				final DecimalFormat f = new DecimalFormat(pat, DecimalFormatSymbols.getInstance(Locale.US));
				p("n.pat." + pat, fmtAll(f) + " || " + f.toPattern() + " " + digits(f) + " " + f.getGroupingSize() + " " + f.getMultiplier() + " "
						+ f.isDecimalSeparatorAlwaysShown() + " [" + f.getPositivePrefix() + "|" + f.getPositiveSuffix() + "|" + f.getNegativePrefix() + "|"
						+ f.getNegativeSuffix() + "]");
			});
		}
		for (final String bad : new String[] { "#.#.#", "0#", "#,##0.0#0", "0.0E", "E0", "0%%", "0%‰", "#;#;#", "'0", "0.0E0E0", "#,", "", ";#" }) {
			c("n.badpat." + bad, () -> p("n.badpat." + bad, new DecimalFormat(bad, DecimalFormatSymbols.getInstance(Locale.US)).toPattern()));
		}
	}

	static void rounding() {
		final double[] vals = { 0.5, 1.5, 2.5, -2.5, -0.5, 1.25, 1.35, 0.125, 1.005, 2.345, -1.115, 5.55, 0.0049, 1.0E-20 };
		for (final RoundingMode rm : RoundingMode.values()) {
			c("n.rm." + rm, () -> {
				final DecimalFormat f0 = new DecimalFormat("#", DecimalFormatSymbols.getInstance(Locale.US));
				final DecimalFormat f2 = new DecimalFormat("0.0#", DecimalFormatSymbols.getInstance(Locale.US));
				f0.setRoundingMode(rm);
				f2.setRoundingMode(rm);
				final StringBuilder b = new StringBuilder();
				for (final double v : vals) {
					String a, z;
					try {
						a = f0.format(v);
					} catch (ArithmeticException e) {
						a = "AE";
					}
					try {
						z = f2.format(v);
					} catch (ArithmeticException e) {
						z = "AE";
					}
					b.append(a).append('/').append(z).append(' ');
				}
				try {
					b.append(f2.format(new BigDecimal("2.345"))).append(' ').append(f0.format(new BigDecimal("-2.5"))).append(' ').append(f0.format(25L));
				} catch (ArithmeticException e) {
					b.append("AE:" + e.getMessage());
				}
				p("n.rm." + rm, b);
			});
		}
		c("n.rm.unnec", () -> {
			final DecimalFormat f = new DecimalFormat("0.0");
			f.setRoundingMode(RoundingMode.UNNECESSARY);
			p("n.rm.unnec", f.format(1.5) + " " + f.format(2.0));
			p("n.rm.unnec2", f.format(1.25));
		});
		c("n.rm.null", () -> new DecimalFormat().setRoundingMode(null));
	}

	static void setters() {
		c("n.set", () -> {
			final DecimalFormat f = new DecimalFormat("#,##0.00");
			f.setMaximumFractionDigits(4);
			f.setMinimumFractionDigits(1);
			f.setGroupingSize(4);
			p("n.set.a", f.format(12345678.123456) + " " + f.toPattern() + " " + digits(f));
			f.setGroupingUsed(false);
			f.setMinimumIntegerDigits(12);
			p("n.set.b", f.format(12345.5) + " " + f.toPattern() + " " + digits(f));
			f.setMaximumIntegerDigits(3);
			p("n.set.c", f.format(12345.5) + " " + f.toPattern() + " " + digits(f));
			f.setMultiplier(100);
			f.setPositivePrefix("+");
			f.setNegativeSuffix(" neg");
			f.setDecimalSeparatorAlwaysShown(true);
			p("n.set.d", f.format(1.23) + " " + f.format(-1.23) + " " + f.toPattern() + " " + f.getMultiplier());
			f.setMaximumFractionDigits(0);
			p("n.set.e", f.format(7) + " " + f.toPattern() + " " + digits(f));
			f.setMinimumFractionDigits(500);
			f.setMaximumIntegerDigits(Integer.MAX_VALUE);
			p("n.set.f", digits(f) + " " + f.format(1.5).length());
			f.setMinimumIntegerDigits(-5);
			f.setMaximumFractionDigits(-1);
			p("n.set.g", digits(f));
		});
		c("n.set.grp", () -> new DecimalFormat().setGroupingSize(200));
		c("n.set.grpNeg", () -> new DecimalFormat().setGroupingSize(-1));
		c("n.set.mult", () -> {
			final DecimalFormat f = new DecimalFormat("0.##");
			f.setMultiplier(-3);
			p("n.set.mult", f.format(2.5) + " " + f.format(-2.5) + " " + f.format(7L) + " " + f.format(Long.MIN_VALUE) + " " + f.format(Long.MAX_VALUE) + " " + f.toPattern());
			f.setMultiplier(0);
			p("n.set.mult0", f.format(2.5) + " " + f.format(Double.POSITIVE_INFINITY) + " " + f.format(5L));
		});
		c("n.set.syms", () -> {
			final DecimalFormat f = new DecimalFormat("#,##0.00‰;(#)", DecimalFormatSymbols.getInstance(Locale.US));
			final DecimalFormatSymbols s = f.getDecimalFormatSymbols();
			s.setDecimalSeparator(',');
			s.setGroupingSeparator(' ');
			s.setMinusSign('~');
			s.setPerMill('m');
			s.setNaN("nope");
			s.setInfinity("inf");
			s.setExponentSeparator("x10^");
			p("n.set.syms0", f.format(1234.5));
			f.setDecimalFormatSymbols(s);
			p("n.set.syms1", f.format(1234.5) + " " + f.format(-1234.5) + " " + f.format(Double.NaN) + " " + f.format(Double.NEGATIVE_INFINITY) + " " + f.toPattern() + " "
					+ f.toLocalizedPattern());
			f.applyPattern("0.0E0");
			p("n.set.syms2", f.format(-12345) + " " + f.format(0.00012));
		});
		c("n.set.affix", () -> {
			final DecimalFormat f = new DecimalFormat("'#'0.0' kg';-0.0 lb");
			p("n.set.affix", f.format(3) + " " + f.format(-3) + " " + f.toPattern() + " [" + f.getPositivePrefix() + "|" + f.getPositiveSuffix() + "|"
					+ f.getNegativePrefix() + "|" + f.getNegativeSuffix() + "]");
			f.setNegativePrefix("(");
			f.setNegativeSuffix(")");
			p("n.set.affix2", f.format(-3) + " " + f.toPattern());
			f.setPositivePrefix("100%");
			p("n.set.affix3", f.format(3) + " " + f.toPattern());
		});
		c("n.set.affixNull", () -> new DecimalFormat().setPositivePrefix(null));
		c("n.set.applyLoc", () -> {
			final DecimalFormat f = new DecimalFormat("0", DecimalFormatSymbols.getInstance(Locale.GERMANY));
			f.applyLocalizedPattern("#.##0,00;(#.##0,00)");
			p("n.set.applyLoc", f.format(-1234.5) + " " + f.toPattern() + " " + f.toLocalizedPattern());
		});
	}

	static void locales() {
		final Locale[] locs = { Locale.US, Locale.GERMANY, Locale.FRANCE, Locale.ITALY, Locale.UK, Locale.JAPAN, Locale.ROOT, Locale.CANADA_FRENCH, Locale.ENGLISH,
				Locale.forLanguageTag("es-ES"), Locale.forLanguageTag("pt-BR"), Locale.forLanguageTag("ru-RU"), Locale.forLanguageTag("sv-SE"),
				Locale.forLanguageTag("pl-PL"), Locale.forLanguageTag("nl-NL"), Locale.forLanguageTag("tr-TR"), Locale.KOREA, Locale.CHINA, Locale.forLanguageTag("de-AT") };
		for (final Locale l : locs) {
			final String k = l.toLanguageTag();
			c("n.loc." + k, () -> {
				final NumberFormat n = NumberFormat.getInstance(l), i = NumberFormat.getIntegerInstance(l), cu = NumberFormat.getCurrencyInstance(l),
						pc = NumberFormat.getPercentInstance(l);
				p("n.loc." + k + ".num", n.format(1234567.891) + " | " + n.format(-0.5) + " | " + ((DecimalFormat) n).toPattern() + " | " + digits(n));
				p("n.loc." + k + ".int", i.format(2.5) + " " + i.format(3.5) + " " + i.format(-1234567) + " " + ((DecimalFormat) i).toPattern() + " " + digits(i));
				p("n.loc." + k + ".cur", cu.format(1234.5) + " | " + cu.format(-1234.5) + " | " + ((DecimalFormat) cu).toPattern() + " | " + digits(cu) + " | "
						+ cu.getCurrency());
				p("n.loc." + k + ".pct", pc.format(0.256) + " | " + pc.format(-12.5) + " | " + ((DecimalFormat) pc).toPattern() + " | " + digits(pc));
				p("n.loc." + k + ".syms", syms(DecimalFormatSymbols.getInstance(l)));
				p("n.loc." + k + ".lpat", ((DecimalFormat) n).toLocalizedPattern() + " | " + ((DecimalFormat) cu).toLocalizedPattern());
			});
		}
		c("n.loc.default", () -> p("n.loc.default", NumberFormat.getInstance().format(1234.5678) + " " + NumberFormat.getNumberInstance().format(-1e9) + " "
				+ NumberFormat.getCurrencyInstance().format(3) + " " + NumberFormat.getPercentInstance().format(1) + " " + NumberFormat.getIntegerInstance().format(9.5)));
		c("n.loc.cls", () -> p("n.loc.cls", NumberFormat.getInstance().getClass().getName() + " " + new DecimalFormat().getDecimalFormatSymbols().getClass().getName()));
		c("n.loc.null", () -> NumberFormat.getInstance(null));
		c("n.loc.dfsNull", () -> DecimalFormatSymbols.getInstance(null));
		c("n.loc.dfsNull2", () -> new DecimalFormatSymbols(null));
		c("n.loc.curNull", () -> NumberFormat.getCurrencyInstance(null));
	}

	static void parsing() {
		final DecimalFormat f = new DecimalFormat("#,##0.###");
		for (final String s : new String[] { "1,234.56", "-1,234", "1.5E3", "abc", "12abc", "1,23,4", "", "-", "0", "-0", "-0.0", "9223372036854775807", "9223372036854775808",
				"-9223372036854775808", "-9223372036854775809", "1e400", "∞", "-∞", "NaN", "  12", "12.", ".5", "1,234,", "1.2.3", "00012", "1E-3", "1.5e3",
				"1E", "123456789012345678901234567890", "0.1E-400" }) {
			c("n.parse." + s, () -> p("n.parse." + s, parse(f, s)));
		}
		c("n.parse.neg", () -> {
			final DecimalFormat g = new DecimalFormat("#,##0.00;(#,##0.00)");
			p("n.parse.neg", parse(g, "(12.50)") + " " + parse(g, "12.50") + " " + parse(g, "(12.50") + " " + parse(g, "-12"));
		});
		c("n.parse.pct", () -> {
			final NumberFormat g = NumberFormat.getPercentInstance(Locale.US);
			p("n.parse.pct", parse(g, "50%") + " " + parse(g, "50") + " " + parse(g, "-12.5%") + " " + parse(g, "1,000%") + " " + parse(g, "3%"));
		});
		c("n.parse.int", () -> {
			final NumberFormat g = NumberFormat.getIntegerInstance(Locale.US);
			p("n.parse.int", parse(g, "12.7") + " " + parse(g, "-12.7") + " " + parse(g, "1,234.9xyz") + " " + parse(g, ".5"));
		});
		c("n.parse.bd", () -> {
			final DecimalFormat g = new DecimalFormat("#,##0.###");
			g.setParseBigDecimal(true);
			p("n.parse.bd", parse(g, "1,234.5600") + " " + parse(g, "-0") + " " + parse(g, "1E3") + " " + parse(g, "0.000") + " " + parse(g, "123456789012345678901234567890.5"));
			g.setMultiplier(100);
			p("n.parse.bdMul", parse(g, "1") + " " + parse(g, "250"));
		});
		c("n.parse.mult", () -> {
			final DecimalFormat g = new DecimalFormat("0.#");
			g.setMultiplier(3);
			p("n.parse.mult", parse(g, "9") + " " + parse(g, "10") + " " + parse(g, "-0"));
		});
		c("n.parse.cur", () -> {
			final NumberFormat g = NumberFormat.getCurrencyInstance(Locale.US);
			p("n.parse.cur", parse(g, "$1,234.50") + " " + parse(g, "-$3.00") + " " + parse(g, "1,234.50"));
			final NumberFormat d = NumberFormat.getInstance(Locale.GERMANY);
			p("n.parse.de", parse(d, "1.234,5") + " " + parse(d, "1,234.5") + " " + parse(d, "-0,25"));
			final NumberFormat fr = NumberFormat.getInstance(Locale.FRANCE);
			p("n.parse.fr", parse(fr, "1 234,5") + " " + parse(fr, "1 234,5") + " " + parse(fr, "1 234,5"));
		});
		c("n.parse.exc", () -> new DecimalFormat("#").parse("x1"));
		c("n.parse.exc2", () -> NumberFormat.getInstance(Locale.US).parse(""));
		c("n.parse.ok", () -> p("n.parse.ok", NumberFormat.getInstance(Locale.US).parse("3.25kg") + " " + NumberFormat.getInstance(Locale.US).parseObject("7")));
		c("n.parse.intOnly", () -> {
			final DecimalFormat g = new DecimalFormat("0.##");
			g.setParseIntegerOnly(true);
			p("n.parse.intOnly", parse(g, "3.75") + " " + parse(g, "-0.5") + " " + parse(g, "12E2") + " " + g.isParseIntegerOnly());
		});
		c("n.parse.exp", () -> {
			final DecimalFormat g = new DecimalFormat("0.###E0");
			p("n.parse.exp", parse(g, "1.5E3") + " " + parse(g, "1.5E-3") + " " + parse(g, "-2E+3") + " " + parse(g, "1E99999999999") + " " + parse(g, "1E-99999999999"));
		});
	}

	static String fp(final NumberFormat f, final Object v, final FieldPosition pos) {
		final StringBuffer sb = new StringBuffer("ab");
		f.format(v, sb, pos);
		return sb + "[" + pos.getBeginIndex() + "," + pos.getEndIndex() + "]";
	}

	static void fieldPositions() {
		c("n.fp", () -> {
			final DecimalFormat f = new DecimalFormat("#,##0.00;(#,##0.00)", DecimalFormatSymbols.getInstance(Locale.US));
			final StringBuilder b = new StringBuilder();
			for (final NumberFormat.Field fld : new NumberFormat.Field[] { NumberFormat.Field.INTEGER, NumberFormat.Field.FRACTION, NumberFormat.Field.GROUPING_SEPARATOR,
					NumberFormat.Field.DECIMAL_SEPARATOR, NumberFormat.Field.SIGN, NumberFormat.Field.PERCENT, NumberFormat.Field.EXPONENT }) {
				b.append(fld).append('=').append(fp(f, -1234.5, new FieldPosition(fld))).append(' ');
			}
			b.append(fp(f, 98765.4321, new FieldPosition(NumberFormat.INTEGER_FIELD))).append(' ').append(fp(f, 98765.4321, new FieldPosition(NumberFormat.FRACTION_FIELD)));
			b.append(' ').append(fp(f, 5L, new FieldPosition(7)));
			p("n.fp", b);
			final NumberFormat pc = NumberFormat.getPercentInstance(Locale.US);
			p("n.fp.pct", fp(pc, -0.5, new FieldPosition(NumberFormat.Field.PERCENT)) + " " + fp(pc, -0.5, new FieldPosition(NumberFormat.Field.SIGN)) + " "
					+ fp(pc, 0.5, new FieldPosition(NumberFormat.Field.INTEGER)));
			final DecimalFormat e = new DecimalFormat("0.00E00");
			p("n.fp.exp", fp(e, -0.00123, new FieldPosition(NumberFormat.Field.EXPONENT)) + " " + fp(e, -0.00123, new FieldPosition(NumberFormat.Field.EXPONENT_SIGN)) + " "
					+ fp(e, -0.00123, new FieldPosition(NumberFormat.Field.EXPONENT_SYMBOL)) + " " + fp(e, -0.00123, new FieldPosition(NumberFormat.Field.FRACTION)) + " "
					+ fp(e, -0.00123, new FieldPosition(NumberFormat.INTEGER_FIELD)));
			final NumberFormat cu = NumberFormat.getCurrencyInstance(Locale.US);
			p("n.fp.cur", fp(cu, -12.5, new FieldPosition(NumberFormat.Field.CURRENCY)) + " " + fp(cu, -12.5, new FieldPosition(NumberFormat.Field.SIGN)));
			p("n.fp.names", NumberFormat.Field.INTEGER + " " + NumberFormat.Field.PERMILLE + " " + NumberFormat.Field.EXPONENT_SIGN + " " + NumberFormat.Field.PREFIX + " "
					+ NumberFormat.INTEGER_FIELD + NumberFormat.FRACTION_FIELD);
		});
	}

	static void objects() {
		c("n.obj", () -> {
			final DecimalFormat f = new DecimalFormat("#,##0.##", DecimalFormatSymbols.getInstance(Locale.US));
			p("n.obj", f.format(Integer.valueOf(1234)) + " " + f.format(Long.valueOf(-5)) + " " + f.format(Short.valueOf((short) 7)) + " " + f.format(Byte.valueOf((byte) -8)) + " "
					+ f.format(new AtomicInteger(9)) + " " + f.format(new AtomicLong(10)) + " " + f.format(Float.valueOf(1.1f)) + " " + f.format(Double.valueOf(2.675)) + " "
					+ f.format(new BigInteger("123456789012345678901234567890")) + " " + f.format(BigInteger.valueOf(-42)) + " " + f.format(new BigDecimal("1.005")) + " "
					+ f.format(new BigDecimal("-0.0049")) + " " + f.format(new BigDecimal("1E+5")) + " " + f.format(new BigDecimal("12345678901234567890.125")));
		});
		c("n.obj.bad", () -> new DecimalFormat().format("12"));
		c("n.obj.null", () -> new DecimalFormat().format(null));
		c("n.obj.long", () -> {
			final DecimalFormat f = new DecimalFormat("#,##0.00");
			p("n.obj.long", f.format(Long.MIN_VALUE) + " " + f.format(Long.MAX_VALUE) + " " + f.format(0L) + " " + f.format(-0L));
			final DecimalFormat e = new DecimalFormat("0.##E0");
			p("n.obj.longE", e.format(Long.MAX_VALUE) + " " + e.format(123456L) + " " + e.format(-999L) + " " + e.format(new BigInteger("99999999999999999999999")));
		});
		c("n.obj.misc", () -> {
			final DecimalFormat a = new DecimalFormat("#.##"), b = new DecimalFormat("#.##"), cl = (DecimalFormat) a.clone();
			p("n.obj.eq", a.equals(b) + " " + a.equals(cl) + " " + (a.hashCode() == b.hashCode()) + " " + a.hashCode() + " " + a.equals(new DecimalFormat("#.#")) + " "
					+ a.equals(null));
			cl.setMaximumFractionDigits(5);
			p("n.obj.clone", a.format(1.23456) + " " + cl.format(1.23456) + " " + a.equals(cl));
			p("n.obj.str", a.toString() + new DecimalFormat("0.00E0;(0.00E0)", DecimalFormatSymbols.getInstance(Locale.GERMANY)));
			p("n.obj.rm", a.getRoundingMode() + " " + a.isParseBigDecimal() + " " + a.getCurrency());
		});
		c("n.obj.dfsEq", () -> {
			final DecimalFormatSymbols s1 = DecimalFormatSymbols.getInstance(Locale.US), s2 = new DecimalFormatSymbols(Locale.US);
			p("n.obj.dfsEq", s1.equals(s2) + " " + (s1.hashCode() == s2.hashCode()) + " " + s1.equals(DecimalFormatSymbols.getInstance(Locale.GERMANY)) + " "
					+ s1.getLocale() + " " + ((DecimalFormatSymbols) s1.clone()).equals(s1));
			s2.setCurrency(Currency.getInstance("EUR"));
			p("n.obj.dfsCur", s2.getCurrencySymbol() + " " + s2.getInternationalCurrencySymbol() + " " + s1.equals(s2));
			s2.setInternationalCurrencySymbol("JPY");
			p("n.obj.dfsCur2", s2.getCurrencySymbol() + " " + s2.getInternationalCurrencySymbol() + " " + s2.getCurrency());
		});
		c("n.obj.setCur", () -> {
			final NumberFormat cu = NumberFormat.getCurrencyInstance(Locale.US);
			cu.setCurrency(Currency.getInstance("EUR"));
			p("n.obj.setCur", cu.format(1.5) + " " + cu.getCurrency() + " " + ((DecimalFormat) cu).toPattern());
			cu.setCurrency(Currency.getInstance("JPY"));
			p("n.obj.setCur2", cu.format(1.5) + " " + digits(cu));
		});
	}

	static void messageFormat() {
		c("n.mf", () -> p("n.mf", MessageFormat.format("{0,number,#.##} {1,number,percent} {2,number,integer} {0} {3,number,currency} {4}", 1234.567, 0.5, 2.5, 9.99, 7L)));
		c("n.mf.de", () -> p("n.mf.de", new MessageFormat("{0} {0,number,#,##0.00}", Locale.GERMANY).format(new Object[] { 1234.5 })));
		c("n.mf.parse", () -> {
			final Object[] r = new MessageFormat("x={0,number,#.#} y={1}").parse("x=3.5 y=abc");
			p("n.mf.parse", r[0].getClass().getSimpleName() + ":" + r[0] + " " + r[1]);
		});
		c("n.mf.choice", () -> {
			final MessageFormat m = new MessageFormat("There {0,choice,0#are no files|1#is one file|1<are {0,number,integer} files}.");
			p("n.mf.choice", m.format(new Object[] { 0 }) + " " + m.format(new Object[] { 1 }) + " " + m.format(new Object[] { 1273 }) + " " + m.toPattern());
		});
		c("n.mf.types", () -> {
			final MessageFormat m = new MessageFormat("{0,number,#.##}|{1,number,percent}|{2,number,currency}|{3,number,integer}|{4,date,short}|{5,time,short}|{6}|{7,date,yyyy-MM-dd}|{8,number}|{9,date}|{9,time,long}", Locale.US);
			p("n.mf.types", m.toPattern() + " || " + m.getFormats().length + " " + m.getFormatsByArgumentIndex().length);
		});
		c("n.mf.quotes", () -> p("n.mf.quotes", MessageFormat.format("It''s {0} o''clock '{1}' '{'x'}' {1}", "5", "x") + " " + new MessageFormat("a'{'b{0}c''d}").toPattern()));
		c("n.mf.missing", () -> p("n.mf.missing", MessageFormat.format("{0} {1} {2}", "a") + " " + MessageFormat.format("{0}", (Object[]) null) + " " + MessageFormat.format("{1}{0}", null, 5)));
		c("n.mf.objs", () -> p("n.mf.objs", MessageFormat.format("{0}|{1}|{2}|{3}|{4}|{5}", 1234567, -0.5, new BigDecimal("1234.5678"), 'c', List.of(1, 2), 12345678901234L)));
		c("n.mf.bad1", () -> new MessageFormat("{0"));
		c("n.mf.bad2", () -> new MessageFormat("{x}"));
		c("n.mf.bad3", () -> new MessageFormat("{0,foo}"));
		c("n.mf.bad4", () -> new MessageFormat("{-1}"));
		c("n.mf.bad5", () -> new MessageFormat("{0,number,#.#.#}"));
		c("n.mf.bad6", () -> new MessageFormat("{0,date,qqq}"));
		c("n.mf.bad7", () -> new MessageFormat("{0,list,x}"));
		c("n.mf.eq", () -> {
			final MessageFormat a = new MessageFormat("x{0}y{1,number}"), b = new MessageFormat("x{0}y{1,number}");
			p("n.mf.eq", a.equals(b) + " " + (a.hashCode() == b.hashCode()) + " " + a.hashCode() + " " + a.equals(new MessageFormat("x{0}y{1}")) + " " + a.clone().equals(a) + " " + a);
		});
		c("n.mf.parse2", () -> {
			final MessageFormat m = new MessageFormat("{0}-{1,number,#}-{2}");
			final Object[] r = m.parse("ab-12-cd");
			p("n.mf.parse2", r.length + " " + r[0] + " " + r[1].getClass().getSimpleName() + ":" + r[1] + " " + r[2]);
			final ParsePosition pp = new ParsePosition(0);
			p("n.mf.parse3", Arrays.toString(m.parse("ab-x-cd", pp)) + " " + pp.getIndex() + "/" + pp.getErrorIndex());
		});
		c("n.mf.parseFail", () -> new MessageFormat("a{0,number}").parse("b1"));
		c("n.mf.setFormats", () -> {
			final MessageFormat m = new MessageFormat("{1} and {0}");
			m.setFormatByArgumentIndex(0, NumberFormat.getPercentInstance(Locale.US));
			m.setFormat(0, new DecimalFormat("0.0"));
			p("n.mf.setFormats", m.format(new Object[] { 0.25, 3 }) + " " + m.toPattern());
		});
		c("n.mf.fp", () -> {
			final FieldPosition fp = new FieldPosition(MessageFormat.Field.ARGUMENT);
			final StringBuffer sb = new StringBuffer(">");
			new MessageFormat("ab{0}cd{1}").format(new Object[] { "XYZ", 1 }, sb, fp);
			p("n.mf.fp", sb + " " + fp.getBeginIndex() + "," + fp.getEndIndex() + " " + MessageFormat.Field.ARGUMENT);
		});
		c("n.mf.notArr", () -> new MessageFormat("{0}").format("x"));
		c("n.mf.null", () -> new MessageFormat(null));
		c("n.mf.date", () -> p("n.mf.date", new MessageFormat("{0,date} {0,time} {0,date,long} {0,time,full} {0,date,full}", Locale.US).toPattern()));
		c("n.fmt.parseObj", () -> p("n.fmt.parseObj", NumberFormat.getInstance(Locale.US).parseObject("1,5") + " " + new ChoiceFormat("1#a|2#b").parseObject("b")));
		c("n.fmt.parseObjFail", () -> NumberFormat.getInstance(Locale.US).parseObject("x"));
	}

	static void choice() {
		c("n.cf", () -> {
			final ChoiceFormat f = new ChoiceFormat("-1#is negative| 0#is zero or fraction | 1#is one |1.0<is 1+ |2#is two |2<is more than 2.");
			final StringBuilder b = new StringBuilder();
			for (final double v : new double[] { Double.NEGATIVE_INFINITY, -1.0, -0.5, 0, 0.9, 1, 1.5, 2, 2.1, Double.NaN, Double.POSITIVE_INFINITY })
				b.append(f.format(v)).append('|');
			p("n.cf", b + " " + f.toPattern() + " " + f.getLimits().length + " " + Arrays.toString(f.getLimits()));
			p("n.cf.parse", parse(f, "is two ") + " " + parse(f, "xyz") + " " + parse(f, "is one "));
			final ChoiceFormat g = new ChoiceFormat(new double[] { 0, 1, ChoiceFormat.nextDouble(1) }, new String[] { "none", "one", "many" });
			p("n.cf.arr", g.format(0) + g.format(1) + g.format(1.0001) + g.format(-5) + " " + g.toPattern() + " " + g.equals(new ChoiceFormat(g.toPattern())) + " " + g.hashCode() + " " + g);
			p("n.cf.next", ChoiceFormat.nextDouble(1.0) + " " + ChoiceFormat.previousDouble(1.0) + " " + ChoiceFormat.nextDouble(0.0, false) + " " + ChoiceFormat.nextDouble(-0.0)
					+ " " + ChoiceFormat.nextDouble(Double.MAX_VALUE) + " " + ChoiceFormat.previousDouble(Double.NEGATIVE_INFINITY));
			p("n.cf.quote", new ChoiceFormat("0#a''b|1#'<'x|2#y|z").toPattern() + " " + new ChoiceFormat("0#a''b|1#'<'x|2#y|z").format(2) + " " + new ChoiceFormat("1#x|\u221e#inf").toPattern()
					+ " " + new ChoiceFormat("0.5#half|1.5<more").toPattern());
			p("n.cf.fmtObj", g.format(Long.valueOf(1)) + g.format(Integer.valueOf(0)) + " " + Arrays.toString(g.getFormats()));
		});
		c("n.cf.bad1", () -> new ChoiceFormat("#a"));
		c("n.cf.bad2", () -> new ChoiceFormat("2#a|1#b"));
		c("n.cf.bad3", () -> new ChoiceFormat("x#a"));
		c("n.cf.bad4", () -> new ChoiceFormat(new double[1], new String[2]));
		c("n.cf.empty", () -> new ChoiceFormat("").format(1));
		c("n.cf.strict", () -> new ChoiceFormat("1#a").isParseIntegerOnly());
		c("n.cf.null", () -> new ChoiceFormat((String) null));
	}

	static final double[] POW10 = new double[41];
	static {
		for (int i = 0; i <= 40; i++) POW10[i] = Double.parseDouble("1e" + (i - 20));
	}

	static void randomDoubles() {
		final Random r = new Random(12345);
		final DecimalFormat full = new DecimalFormat("0.################E0", DecimalFormatSymbols.getInstance(Locale.US));
		final DecimalFormat two = new DecimalFormat("#,##0.##", DecimalFormatSymbols.getInstance(Locale.US));
		final DecimalFormat up = new DecimalFormat("0.000", DecimalFormatSymbols.getInstance(Locale.US));
		up.setRoundingMode(RoundingMode.HALF_UP);
		final DecimalFormat eng = new DecimalFormat("##0.###E0", DecimalFormatSymbols.getInstance(Locale.US));
		for (int line = 0; line < 30; line++) {
			final StringBuilder b = new StringBuilder();
			for (int k = 0; k < 40; k++) {
				double v;
				switch (k % 4) {
					case 0 -> {
						do v = Double.longBitsToDouble(r.nextLong()); while (Double.isNaN(v) || Double.isInfinite(v));
					}
					case 1 -> v = r.nextInt(2000000) / 1000.0 - 1000;
					case 2 -> v = r.nextDouble() * POW10[r.nextInt(41)];
					default -> v = (r.nextInt(20000) + 0.5) / 1000.0;
				}
				b.append(full.format(v)).append(' ').append(two.format(v)).append(' ').append(up.format(v)).append(' ').append(eng.format(v)).append(';');
			}
			p("n.rand." + line, b);
		}
	}

	static void currency() {
		c("n.cur", () -> {
			final StringBuilder b = new StringBuilder();
			for (final String code : new String[] { "USD", "EUR", "GBP", "JPY", "CHF", "CAD", "BRL", "KRW", "XXX", "XAU", "BHD", "CLF" }) {
				final Currency cur = Currency.getInstance(code);
				b.append(code).append(':').append(cur.getDefaultFractionDigits()).append(',').append(cur.getNumericCodeAsString()).append(',').append(cur.getSymbol(Locale.US))
						.append(',').append(cur.getSymbol(Locale.FRANCE)).append(',').append(cur.getSymbol(Locale.UK)).append(',').append(cur.getDisplayName(Locale.US))
						.append(',').append(cur.getDisplayName(Locale.GERMANY)).append(' ');
			}
			p("n.cur", b);
			p("n.cur.loc", Currency.getInstance(Locale.US) + " " + Currency.getInstance(Locale.GERMANY) + " " + Currency.getInstance(Locale.JAPAN) + " "
					+ Currency.getInstance(Locale.forLanguageTag("es-AR")) + " " + Currency.getInstance(Locale.forLanguageTag("th-TH")) + " " + Currency.getInstance("USD").getSymbol()
					+ " " + Currency.getInstance("EUR").getDisplayName());
			p("n.cur.avail", Currency.getAvailableCurrencies().size() > 200);
		});
		c("n.cur.bad", () -> Currency.getInstance("ABC"));
		c("n.cur.badLoc", () -> Currency.getInstance(Locale.ENGLISH));
		c("n.cur.antarctica", () -> p("n.cur.antarctica", Currency.getInstance(Locale.forLanguageTag("en-AQ"))));
	}

	static void stringFormatInterop() {
		c("n.sf", () -> p("n.sf", String.format(Locale.US, "%,.2f|%.0f|%.3e|%,d|%s", 1234567.125, 2.5, 12345.6789, -1234567, new DecimalFormat("0.0").format(0.05))));
	}

	public static List<String> run() {
		OUT.clear();
		final Locale savedLocale = Locale.getDefault();
		c("n.setup", () -> {
			Locale.setDefault(Locale.US);
			p("n.setup", Locale.getDefault());
		});
		try {
			patterns();
			rounding();
			setters();
			locales();
			parsing();
			fieldPositions();
			objects();
			messageFormat();
			choice();
			randomDoubles();
			currency();
			stringFormatInterop();
		} finally {
			try {
				Locale.setDefault(savedLocale);
			} catch (Throwable t) {
				// ignore
			}
		}
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
