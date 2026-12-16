package parity;

import java.text.DateFormat;
import java.text.DateFormatSymbols;
import java.text.FieldPosition;
import java.text.ParseException;
import java.text.SimpleDateFormat;
import java.time.Duration;
import java.time.Instant;
import java.time.LocalDate;
import java.time.LocalDateTime;
import java.time.LocalTime;
import java.time.MonthDay;
import java.time.OffsetDateTime;
import java.time.OffsetTime;
import java.time.Year;
import java.time.YearMonth;
import java.time.ZoneId;
import java.time.ZoneOffset;
import java.time.ZonedDateTime;
import java.time.format.DateTimeFormatter;
import java.time.temporal.ChronoField;
import java.time.temporal.ChronoUnit;
import java.time.temporal.TemporalQueries;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Calendar;
import java.util.Date;
import java.util.GregorianCalendar;
import java.util.List;
import java.util.Locale;
import java.util.TimeZone;
import java.util.TreeMap;
import java.util.TreeSet;
import java.util.function.Consumer;

/**
 * java.util.Calendar / Date / TimeZone and java.text date formatting, as mods use them for timestamps,
 * schedules and config dates. Runs in a fixed default zone and locale with fixed instants so the JVM
 * output is deterministic; non-ASCII output is escaped.
 */
public final class TimeSuite {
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

	static final TimeZone LA = TimeZone.getTimeZone("America/Los_Angeles");
	static final TimeZone UTC = TimeZone.getTimeZone("UTC");
	static final TimeZone NY = TimeZone.getTimeZone("America/New_York");
	/** 2021-07-04T22:05:09.123Z, 15:05:09.123 PDT, a Sunday. */
	static final long T0 = 1625436309123L;
	/** 2021-01-01T00:00:00Z. */
	static final long T1 = 1609459200000L;

	static GregorianCalendar cal(final TimeZone tz, final int y, final int m, final int d) {
		final GregorianCalendar c = new GregorianCalendar(tz, Locale.US);
		c.clear();
		c.set(y, m, d);
		return c;
	}

	static String all(final Calendar c) {
		final StringBuilder b = new StringBuilder();
		for (int i = 0; i < Calendar.FIELD_COUNT; i++) {
			if (i > 0) b.append(',');
			b.append(c.get(i));
		}
		return c.getTimeInMillis() + "[" + b + "]";
	}

	static String ymd(final Calendar c) {
		return c.get(Calendar.YEAR) + "-" + (c.get(Calendar.MONTH) + 1) + "-" + c.get(Calendar.DAY_OF_MONTH) + " " + c.get(Calendar.HOUR_OF_DAY) + ":" + c.get(Calendar.MINUTE)
			+ ":" + c.get(Calendar.SECOND) + "." + c.get(Calendar.MILLISECOND) + (c.get(Calendar.ERA) == GregorianCalendar.BC ? " BC" : "");
	}

	public static List<String> run() {
		OUT.clear();
		final TimeZone savedZone = TimeZone.getDefault();
		final Locale savedLocale = Locale.getDefault();
		c("t.setup", () -> {
			TimeZone.setDefault(LA);
			Locale.setDefault(Locale.US);
			p("t.setup", TimeZone.getDefault().getID() + " " + Locale.getDefault());
		});
		try {
			calendar();
			dates();
			formats();
			zones();
			javaTime();
		} finally {
			c("t.restore", () -> {
				TimeZone.setDefault(savedZone);
				Locale.setDefault(savedLocale);
			});
		}
		return OUT;
	}

	static void calendar() {
		c("t.cal.fields", () -> {
			final GregorianCalendar g = new GregorianCalendar(LA, Locale.US);
			g.setTimeInMillis(T0);
			p("t.cal.fields", all(g));
		});
		c("t.cal.fieldsUtc", () -> {
			final Calendar g = Calendar.getInstance(UTC, Locale.US);
			g.setTimeInMillis(T1);
			p("t.cal.fieldsUtc", all(g));
		});
		c("t.cal.lazySet", () -> {
			final GregorianCalendar g = cal(LA, 2021, 0, 31);
			g.set(Calendar.MONTH, 1);
			g.set(Calendar.DAY_OF_MONTH, 1);
			final GregorianCalendar h = cal(LA, 2021, 0, 31);
			h.set(Calendar.MONTH, 1);
			p("t.cal.lazySet", ymd(g) + " | " + ymd(h));
		});
		c("t.cal.add", () -> {
			final GregorianCalendar g = cal(LA, 2021, 0, 31);
			g.add(Calendar.MONTH, 1);
			final GregorianCalendar h = cal(LA, 2020, 0, 31);
			h.add(Calendar.MONTH, 1);
			final GregorianCalendar k = cal(LA, 2020, 1, 29);
			k.add(Calendar.YEAR, 1);
			final GregorianCalendar m = cal(LA, 2021, 2, 1);
			m.add(Calendar.DAY_OF_MONTH, -1);
			m.add(Calendar.HOUR, -25);
			m.add(Calendar.MINUTE, 1500);
			m.add(Calendar.WEEK_OF_YEAR, -60);
			m.add(Calendar.MILLISECOND, -1);
			p("t.cal.add", ymd(g) + " | " + ymd(h) + " | " + ymd(k) + " | " + ymd(m));
		});
		c("t.cal.dst", () -> {
			final GregorianCalendar g = new GregorianCalendar(LA, Locale.US);
			g.clear();
			g.set(2021, 2, 13, 2, 30);
			g.add(Calendar.DAY_OF_MONTH, 1);
			final GregorianCalendar h = new GregorianCalendar(LA, Locale.US);
			h.clear();
			h.set(2021, 2, 14, 1, 30);
			h.add(Calendar.HOUR_OF_DAY, 1);
			final GregorianCalendar k = new GregorianCalendar(LA, Locale.US);
			k.clear();
			k.set(2021, 2, 14, 2, 30);
			final GregorianCalendar m = new GregorianCalendar(LA, Locale.US);
			m.clear();
			m.set(2021, 10, 7, 1, 30);
			p("t.cal.dst", g.getTimeInMillis() + " " + ymd(g) + " | " + h.getTimeInMillis() + " " + ymd(h) + " | " + k.getTimeInMillis() + " " + ymd(k) + " | " + m.getTimeInMillis() + " "
				+ ymd(m) + " dst=" + m.get(Calendar.DST_OFFSET));
		});
		c("t.cal.roll", () -> {
			final GregorianCalendar g = cal(LA, 2021, 0, 31);
			g.roll(Calendar.MONTH, 1);
			final GregorianCalendar h = cal(LA, 2021, 0, 30);
			h.roll(Calendar.DAY_OF_MONTH, 5);
			final GregorianCalendar k = cal(LA, 2021, 11, 31);
			k.roll(Calendar.DAY_OF_YEAR, true);
			final GregorianCalendar m = cal(LA, 2021, 5, 15);
			m.set(Calendar.HOUR_OF_DAY, 23);
			m.roll(Calendar.HOUR_OF_DAY, 3);
			final GregorianCalendar n = cal(LA, 2020, 1, 29);
			n.roll(Calendar.YEAR, 1);
			final GregorianCalendar q = cal(LA, 2021, 5, 15);
			q.roll(Calendar.AM_PM, true);
			q.roll(Calendar.HOUR, 13);
			p("t.cal.roll", ymd(g) + " | " + ymd(h) + " | " + ymd(k) + " | " + ymd(m) + " | " + ymd(n) + " | " + ymd(q));
		});
		c("t.cal.rollWeek", () -> {
			final GregorianCalendar g = cal(LA, 2021, 0, 2);
			g.roll(Calendar.WEEK_OF_YEAR, -1);
			final GregorianCalendar h = cal(LA, 2021, 4, 31);
			h.roll(Calendar.WEEK_OF_MONTH, 1);
			final GregorianCalendar k = cal(LA, 2021, 4, 31);
			k.roll(Calendar.DAY_OF_WEEK, 3);
			final GregorianCalendar m = cal(LA, 2021, 4, 31);
			m.roll(Calendar.DAY_OF_WEEK_IN_MONTH, 2);
			p("t.cal.rollWeek", ymd(g) + " | " + ymd(h) + " | " + ymd(k) + " | " + ymd(m));
		});
		final int[][] weekDates = {{2021, 0, 1}, {2020, 11, 31}, {2024, 11, 31}, {2022, 0, 1}, {2021, 11, 26}, {2016, 0, 1}, {2015, 11, 31}};
		c("t.cal.weeksUS", () -> {
			final StringBuilder b = new StringBuilder();
			for (final int[] d : weekDates) {
				final GregorianCalendar g = cal(LA, d[0], d[1], d[2]);
				b.append(g.get(Calendar.WEEK_OF_YEAR)).append('/').append(g.get(Calendar.WEEK_OF_MONTH)).append('/').append(g.get(Calendar.DAY_OF_WEEK_IN_MONTH)).append('/')
					.append(g.getWeekYear()).append('/').append(g.getWeeksInWeekYear()).append(' ');
			}
			p("t.cal.weeksUS", b);
		});
		c("t.cal.weeksISO", () -> {
			final StringBuilder b = new StringBuilder();
			for (final int[] d : weekDates) {
				final GregorianCalendar g = cal(LA, d[0], d[1], d[2]);
				g.setFirstDayOfWeek(Calendar.MONDAY);
				g.setMinimalDaysInFirstWeek(4);
				b.append(g.get(Calendar.WEEK_OF_YEAR)).append('/').append(g.get(Calendar.WEEK_OF_MONTH)).append('/').append(g.getWeekYear()).append('/').append(g.getWeeksInWeekYear()).append(' ');
			}
			p("t.cal.weeksISO", b);
		});
		c("t.cal.weekLocale", () -> {
			final StringBuilder b = new StringBuilder();
			for (final Locale l : new Locale[] {Locale.GERMANY, Locale.US, Locale.UK, Locale.FRANCE, new Locale("ar", "EG"), new Locale("pt", "BR"), Locale.JAPAN, Locale.ENGLISH}) {
				final Calendar g = Calendar.getInstance(UTC, l);
				b.append(g.getFirstDayOfWeek()).append(',').append(g.getMinimalDaysInFirstWeek()).append(' ');
			}
			p("t.cal.weekLocale", b);
		});
		c("t.cal.setWeekDate", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.clear();
			g.setWeekDate(2021, 1, Calendar.SUNDAY);
			final GregorianCalendar h = new GregorianCalendar(UTC, Locale.US);
			h.clear();
			h.setFirstDayOfWeek(Calendar.MONDAY);
			h.setMinimalDaysInFirstWeek(4);
			h.setWeekDate(2020, 53, Calendar.FRIDAY);
			p("t.cal.setWeekDate", ymd(g) + " | " + ymd(h));
		});
		c("t.cal.actualMax", () -> {
			final StringBuilder b = new StringBuilder();
			for (final int y : new int[] {2020, 2021, 1900, 2000}) {
				for (final int m : new int[] {1, 3, 11}) {
					final GregorianCalendar g = cal(UTC, y, m, 1);
					b.append(g.getActualMaximum(Calendar.DAY_OF_MONTH)).append('/').append(g.getActualMaximum(Calendar.DAY_OF_YEAR)).append('/').append(g.getActualMaximum(Calendar.WEEK_OF_YEAR))
						.append('/').append(g.getActualMaximum(Calendar.WEEK_OF_MONTH)).append('/').append(g.getActualMaximum(Calendar.DAY_OF_WEEK_IN_MONTH)).append(' ');
				}
			}
			p("t.cal.actualMax", b);
		});
		c("t.cal.limits", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			final StringBuilder b = new StringBuilder();
			for (int i = 0; i < Calendar.FIELD_COUNT; i++) {
				b.append(g.getMinimum(i)).append(':').append(g.getGreatestMinimum(i)).append(':').append(g.getLeastMaximum(i)).append(':').append(g.getMaximum(i)).append(' ');
			}
			p("t.cal.limits", b);
		});
		c("t.cal.actualMin", () -> {
			final GregorianCalendar g = cal(UTC, 2021, 4, 1);
			final StringBuilder b = new StringBuilder();
			for (int i = 0; i < Calendar.FIELD_COUNT; i++) b.append(g.getActualMinimum(i)).append(' ');
			p("t.cal.actualMin", b);
		});
		c("t.cal.strict", () -> {
			final GregorianCalendar g = cal(UTC, 2021, 1, 1);
			g.setLenient(false);
			g.set(Calendar.DAY_OF_MONTH, 30);
			p("t.cal.strict", g.getTimeInMillis());
		});
		c("t.cal.strict2", () -> {
			final GregorianCalendar g = cal(UTC, 2021, 1, 1);
			g.setLenient(false);
			g.set(Calendar.MONTH, 12);
			p("t.cal.strict2", g.getTime().getTime());
		});
		c("t.cal.strict3", () -> {
			final GregorianCalendar g = cal(UTC, 2021, 1, 1);
			g.setLenient(false);
			g.set(Calendar.HOUR_OF_DAY, 24);
			p("t.cal.strict3", g.getTime().getTime());
		});
		c("t.cal.strictOk", () -> {
			final GregorianCalendar g = cal(UTC, 2020, 1, 29);
			g.setLenient(false);
			p("t.cal.strictOk", g.getTimeInMillis() + " " + g.isLenient());
		});
		c("t.cal.julian", () -> {
			final GregorianCalendar g = cal(UTC, 1582, 9, 4);
			g.add(Calendar.DAY_OF_MONTH, 1);
			final GregorianCalendar h = cal(UTC, 1000, 1, 29);
			final GregorianCalendar k = cal(UTC, 1582, 9, 10);
			p("t.cal.julian", ymd(g) + " | " + h.getTimeInMillis() + " " + ymd(h) + " dow=" + h.get(Calendar.DAY_OF_WEEK) + " | " + ymd(k) + " " + k.getTimeInMillis() + " max="
				+ cal(UTC, 1582, 9, 1).getActualMaximum(Calendar.DAY_OF_MONTH) + " doy=" + cal(UTC, 1582, 0, 1).getActualMaximum(Calendar.DAY_OF_YEAR));
		});
		c("t.cal.bc", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.clear();
			g.set(Calendar.ERA, GregorianCalendar.BC);
			g.set(1, 0, 1);
			final GregorianCalendar h = (GregorianCalendar) g.clone();
			h.add(Calendar.DAY_OF_MONTH, -1);
			final GregorianCalendar k = (GregorianCalendar) g.clone();
			k.add(Calendar.YEAR, 2);
			p("t.cal.bc", g.getTimeInMillis() + " " + ymd(g) + " | " + ymd(h) + " | " + ymd(k) + " leap=" + g.isLeapYear(-4) + g.isLeapYear(1700) + g.isLeapYear(1500));
		});
		c("t.cal.change", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.setGregorianChange(new Date(Long.MIN_VALUE));
			g.clear();
			g.set(1000, 1, 29);
			final GregorianCalendar h = new GregorianCalendar(UTC, Locale.US);
			h.setGregorianChange(new Date(Long.MAX_VALUE));
			h.clear();
			h.set(2021, 6, 4);
			p("t.cal.change", g.getTimeInMillis() + " " + ymd(g) + " | " + h.getTimeInMillis() + " " + ymd(h) + " " + g.getGregorianChange().getTime());
		});
		c("t.cal.clearIsSet", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.setTimeInMillis(T0);
			g.clear(Calendar.HOUR_OF_DAY);
			g.clear(Calendar.HOUR);
			p("t.cal.clearIsSet", g.isSet(Calendar.HOUR_OF_DAY) + " " + g.isSet(Calendar.MINUTE) + " " + g.getTimeInMillis() + " " + g.isSet(Calendar.HOUR_OF_DAY));
		});
		c("t.cal.resolve", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.clear();
			g.set(Calendar.YEAR, 2021);
			g.set(Calendar.WEEK_OF_YEAR, 10);
			g.set(Calendar.DAY_OF_WEEK, Calendar.WEDNESDAY);
			final GregorianCalendar h = new GregorianCalendar(UTC, Locale.US);
			h.clear();
			h.set(Calendar.YEAR, 2021);
			h.set(Calendar.DAY_OF_YEAR, 200);
			final GregorianCalendar k = new GregorianCalendar(UTC, Locale.US);
			k.clear();
			k.set(Calendar.YEAR, 2021);
			k.set(Calendar.MONTH, 4);
			k.set(Calendar.DAY_OF_WEEK_IN_MONTH, -1);
			k.set(Calendar.DAY_OF_WEEK, Calendar.FRIDAY);
			final GregorianCalendar m = new GregorianCalendar(UTC, Locale.US);
			m.clear();
			m.set(Calendar.YEAR, 2021);
			m.set(Calendar.MONTH, 4);
			m.set(Calendar.WEEK_OF_MONTH, 2);
			m.set(Calendar.DAY_OF_WEEK, Calendar.MONDAY);
			m.set(Calendar.HOUR, 5);
			m.set(Calendar.AM_PM, Calendar.PM);
			p("t.cal.resolve", ymd(g) + " | " + ymd(h) + " | " + ymd(k) + " | " + ymd(m));
		});
		c("t.cal.display", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			g.setTimeInMillis(T0);
			p("t.cal.display", g.getDisplayName(Calendar.MONTH, Calendar.LONG, Locale.US) + "," + g.getDisplayName(Calendar.MONTH, Calendar.SHORT, Locale.US) + ","
				+ g.getDisplayName(Calendar.MONTH, Calendar.NARROW_FORMAT, Locale.US) + "," + g.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.LONG, Locale.US) + ","
				+ g.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.SHORT_STANDALONE, Locale.US) + "," + g.getDisplayName(Calendar.AM_PM, Calendar.SHORT, Locale.US) + ","
				+ g.getDisplayName(Calendar.ERA, Calendar.LONG, Locale.US) + "," + g.getDisplayName(Calendar.YEAR, Calendar.LONG, Locale.US));
		});
		c("t.cal.displayNames", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.US);
			p("t.cal.displayNames", new TreeMap<>(g.getDisplayNames(Calendar.DAY_OF_WEEK, Calendar.ALL_STYLES, Locale.US)) + " " + new TreeMap<>(g.getDisplayNames(Calendar.MONTH, Calendar.SHORT, Locale.US))
				+ " " + new TreeMap<>(g.getDisplayNames(Calendar.ERA, Calendar.LONG, Locale.US)) + " " + g.getDisplayNames(Calendar.YEAR, Calendar.LONG, Locale.US));
		});
		c("t.cal.displayFr", () -> {
			final GregorianCalendar g = new GregorianCalendar(UTC, Locale.FRANCE);
			g.setTimeInMillis(T0);
			p("t.cal.displayFr", g.getDisplayName(Calendar.MONTH, Calendar.LONG, Locale.FRANCE) + "," + g.getDisplayName(Calendar.DAY_OF_WEEK, Calendar.LONG, Locale.GERMANY) + ","
				+ g.getDisplayName(Calendar.MONTH, Calendar.SHORT, Locale.GERMANY));
		});
		c("t.cal.cmp", () -> {
			final Calendar a = Calendar.getInstance(UTC);
			a.setTimeInMillis(T0);
			final Calendar b = (Calendar) a.clone();
			b.add(Calendar.SECOND, 1);
			final Calendar d = Calendar.getInstance(LA);
			d.setTimeInMillis(T0);
			p("t.cal.cmp", a.compareTo(b) + " " + b.compareTo(a) + " " + a.before(b) + " " + a.after(b) + " " + a.equals(b) + " " + a.equals(a.clone()) + " " + a.equals(d) + " " + a.before("x") + " "
				+ a.getTime().getTime());
		});
		c("t.cal.builder", () -> {
			final Calendar b = new Calendar.Builder().setDate(2021, 6, 4).setTimeOfDay(15, 5, 9, 123).setTimeZone(LA).build();
			final Calendar w = new Calendar.Builder().setWeekDate(2021, 10, Calendar.MONDAY).setTimeZone(UTC).build();
			final Calendar i = new Calendar.Builder().setInstant(T0).setTimeZone(UTC).setLocale(Locale.GERMANY).build();
			p("t.cal.builder", b.getTimeInMillis() + " " + b.getClass().getName() + " " + w.getTimeInMillis() + " " + i.get(Calendar.HOUR_OF_DAY) + " " + i.getFirstDayOfWeek());
		});
		c("t.cal.zdt", () -> {
			final GregorianCalendar g = GregorianCalendar.from(ZonedDateTime.of(2021, 7, 4, 15, 5, 9, 123_000_000, ZoneId.of("America/New_York")));
			p("t.cal.zdt", g.getTimeInMillis() + " " + g.getTimeZone().getID() + " " + g.toZonedDateTime() + " " + g.toInstant() + " " + g.getFirstDayOfWeek() + "," + g.getMinimalDaysInFirstWeek());
		});
		c("t.cal.setTz", () -> {
			final Calendar g = Calendar.getInstance(UTC);
			g.setTimeInMillis(T0);
			final int h1 = g.get(Calendar.HOUR_OF_DAY);
			g.setTimeZone(NY);
			final int h2 = g.get(Calendar.HOUR_OF_DAY);
			g.set(Calendar.HOUR_OF_DAY, 3);
			p("t.cal.setTz", h1 + " " + h2 + " " + g.getTimeInMillis() + " " + g.getTimeZone().getID());
		});
		c("t.cal.zoneOffset", () -> {
			final Calendar g = Calendar.getInstance(UTC);
			g.setTimeInMillis(T0);
			g.set(Calendar.ZONE_OFFSET, 3600000);
			g.set(Calendar.DST_OFFSET, 0);
			p("t.cal.zoneOffset", g.getTimeInMillis() + " " + g.get(Calendar.HOUR_OF_DAY));
		});
		c("t.cal.set6", () -> {
			final Calendar g = Calendar.getInstance(LA);
			g.set(2021, 6, 4, 15, 5, 9);
			g.set(Calendar.MILLISECOND, 0);
			p("t.cal.set6", g.getTimeInMillis());
		});
		c("t.cal.badField", () -> p("t.cal.badField", Calendar.getInstance().get(17)));
		c("t.cal.badStyle", () -> p("t.cal.badStyle", Calendar.getInstance().getDisplayName(Calendar.MONTH, 3, Locale.US)));
		c("t.cal.types", () -> p("t.cal.types", new TreeSet<>(Calendar.getAvailableCalendarTypes()) + " " + Calendar.getInstance().getCalendarType() + " " + Calendar.getInstance(UTC).getClass().getName()));
		c("t.cal.weekYearAdd", () -> {
			final GregorianCalendar g = cal(UTC, 2020, 11, 31);
			g.add(Calendar.WEEK_OF_YEAR, 1);
			p("t.cal.weekYearAdd", ymd(g) + " " + g.get(Calendar.WEEK_OF_YEAR) + " " + g.getWeekYear());
		});
	}

	@SuppressWarnings("deprecation")
	static void dates() {
		c("t.date.ctor", () -> {
			final Date d = new Date(121, 6, 4);
			final Date e = new Date(121, 6, 4, 15, 5);
			final Date f = new Date(121, 6, 4, 15, 5, 9);
			final Date g = new Date(121, 13, 32, 25, 61, 61);
			p("t.date.ctor", d.getTime() + " " + e.getTime() + " " + f.getTime() + " " + g.getTime());
		});
		c("t.date.getters", () -> {
			final Date d = new Date(T0);
			p("t.date.getters", d.getYear() + " " + d.getMonth() + " " + d.getDate() + " " + d.getDay() + " " + d.getHours() + " " + d.getMinutes() + " " + d.getSeconds() + " " + d.getTimezoneOffset());
		});
		c("t.date.toString", () -> p("t.date.toString", new Date(T0) + " | " + new Date(T1) + " | " + new Date(-62135769600000L) + " | " + new Date(-62198755200000L) + " | " + new Date(253402300800000L)));
		c("t.date.gmt", () -> p("t.date.gmt", new Date(T0).toGMTString() + " | " + new Date(-1).toGMTString() + " | " + new Date(T0).toLocaleString()));
		c("t.date.pending", () -> {
			final Date d = new Date(121, 0, 31);
			d.setMonth(1);
			d.setDate(15);
			final Date e = new Date(121, 0, 31);
			e.setMonth(1);
			final int day = e.getDate();
			final Date f = new Date(121, 0, 31);
			f.setMonth(1);
			final long t = f.getTime();
			f.setDate(15);
			p("t.date.pending", d.getTime() + " " + day + " " + e.getTime() + " " + t + " " + f.getTime());
		});
		c("t.date.setters", () -> {
			final Date d = new Date(T0);
			d.setYear(99);
			d.setMonth(13);
			d.setHours(-1);
			d.setMinutes(75);
			d.setSeconds(3600);
			p("t.date.setters", d.getTime() + " " + d);
		});
		c("t.date.setYearBC", () -> {
			final Date d = new Date(T0);
			d.setYear(-1905);
			p("t.date.setYearBC", d.getTime() + " " + d.getYear());
		});
		c("t.date.parse", () -> p("t.date.parse", Date.parse("Sat, 12 Aug 1995 13:30:00 GMT") + " " + Date.parse("12/25/2021 10:30 PM") + " " + Date.parse("Jul 4 2021 3:05:09 pm PDT") + " "
			+ Date.parse("4 July 2021 15:05 GMT+0430") + " " + Date.parse("2021/7/4") + " " + Date.parse("1/2/03") + " " + Date.parse("Wed (comment (nested)) Jan 06 1999 EST") + " "
			+ Date.parse("12 jan 2021 12:00 am UT")));
		c("t.date.parseBad", () -> p("t.date.parseBad", Date.parse("abc")));
		c("t.date.parseBad2", () -> p("t.date.parseBad2", Date.parse("13:00 PM 1/1/2000")));
		c("t.date.strCtor", () -> p("t.date.strCtor", new Date("Mon, 1 Feb 2021 00:00:00 -0800").getTime()));
		c("t.date.utc", () -> p("t.date.utc", Date.UTC(121, 6, 4, 22, 5, 9) + " " + Date.UTC(-1, 0, 1, 0, 0, 0) + " " + Date.UTC(121, 12, 0, 24, 0, 0)));
		c("t.date.hash", () -> p("t.date.hash", new Date(T0).hashCode() + " " + new Date(-1).hashCode() + " " + new Date(Long.MIN_VALUE).hashCode() + " " + new Date(1L << 40).hashCode()));
		c("t.date.cmp", () -> {
			final Date a = new Date(5);
			final Date b = new Date(7);
			p("t.date.cmp", a.compareTo(b) + " " + b.compareTo(a) + " " + a.compareTo(new Date(5)) + " " + a.before(b) + " " + a.after(b) + " " + a.equals(new Date(5)) + " " + a.equals("5"));
		});
		c("t.date.beforeNull", () -> p("t.date.beforeNull", new Date(5).before(null)));
		c("t.date.instant", () -> p("t.date.instant", new Date(-1).toInstant() + " " + Date.from(Instant.ofEpochSecond(-1, 500_000_000)).getTime() + " "
			+ Date.from(Instant.parse("2021-07-04T22:05:09.123456Z")).getTime() + " " + new Date(T0).toInstant()));
		c("t.date.fromNull", () -> p("t.date.fromNull", Date.from(null)));
		c("t.date.fromHuge", () -> p("t.date.fromHuge", Date.from(Instant.MAX)));
		c("t.date.clone", () -> {
			final Date d = new Date(121, 0, 31);
			d.setMonth(1);
			final Date e = (Date) d.clone();
			e.setDate(10);
			p("t.date.clone", d.getTime() + " " + e.getTime());
		});
	}

	static void formats() {
		final Date d = new Date(T0);
		final String[] pats = {"yyyy-MM-dd'T'HH:mm:ss.SSSZ", "EEE, d MMM yyyy HH:mm:ss Z", "yyyyy.MMMMM.dd GGG hh:mm aaa", "h:mm a, z", "K:mm a, zzzz", "yy MM dd", "u uu F W w D", "XXX X XX",
			"z zzzz Z", "L LL LLL LLLL", "''", "'o''clock' h", "k K H h S SS SSSS", "EEEEE MMMMM GGGGG", "Y YY YYYY", "d/M/y", "yyyy-MM-dd HH:mm:ss.SSS zzz"};
		for (int i = 0; i < pats.length; i++) {
			final int k = i;
			c("t.fmt.la" + k, () -> p("t.fmt.la" + k, new SimpleDateFormat(pats[k], Locale.US).format(d)));
			c("t.fmt.utc" + k, () -> {
				final SimpleDateFormat f = new SimpleDateFormat(pats[k], Locale.US);
				f.setTimeZone(UTC);
				p("t.fmt.utc" + k, f.format(new Date(-62198755200000L - 86400000L * 400)) + " | " + f.format(new Date(T1)));
			});
		}
		c("t.fmt.zones", () -> {
			final SimpleDateFormat f = new SimpleDateFormat("z zzzz Z XXX", Locale.US);
			f.setTimeZone(TimeZone.getTimeZone("Asia/Tokyo"));
			final SimpleDateFormat g = new SimpleDateFormat("z zzzz Z XXX", Locale.US);
			g.setTimeZone(TimeZone.getTimeZone("GMT+05:30"));
			final SimpleDateFormat h = new SimpleDateFormat("z zzzz", Locale.US);
			h.setTimeZone(TimeZone.getTimeZone("Europe/Paris"));
			p("t.fmt.zones", f.format(d) + " | " + g.format(d) + " | " + h.format(d) + " | " + h.format(new Date(T1)));
		});
		c("t.fmt.styles", () -> {
			final StringBuilder b = new StringBuilder();
			for (final int s : new int[] {DateFormat.SHORT, DateFormat.MEDIUM, DateFormat.LONG, DateFormat.FULL}) {
				b.append(DateFormat.getDateInstance(s, Locale.US).format(d)).append(" | ").append(DateFormat.getTimeInstance(s, Locale.US).format(d)).append(" | ")
					.append(((SimpleDateFormat) DateFormat.getDateTimeInstance(s, s, Locale.US)).toPattern()).append(" || ");
			}
			p("t.fmt.styles", b);
		});
		c("t.fmt.default", () -> {
			final SimpleDateFormat f = new SimpleDateFormat();
			p("t.fmt.default", f.toPattern() + " | " + f.format(d) + " | " + DateFormat.getInstance().format(d) + " | " + DateFormat.getDateInstance().format(d) + " | "
				+ DateFormat.getTimeInstance().format(d));
		});
		c("t.fmt.intl", () -> p("t.fmt.intl", new SimpleDateFormat("EEEE d MMMM yyyy", Locale.FRANCE).format(d) + " | " + new SimpleDateFormat("EEE d MMM yyyy", Locale.GERMANY).format(d) + " | "
			+ new SimpleDateFormat("EEEE d MMMM", new Locale("es", "ES")).format(d)));
		c("t.fmt.toString", () -> p("t.fmt.toString", new SimpleDateFormat("yyyy-MM-dd", Locale.US).toString() + "|" + new SimpleDateFormat("yyyy", Locale.FRANCE)));
		c("t.fmt.equals", () -> {
			final SimpleDateFormat a = new SimpleDateFormat("yyyy", Locale.US);
			final SimpleDateFormat b = new SimpleDateFormat("yyyy", Locale.US);
			final SimpleDateFormat c2 = (SimpleDateFormat) a.clone();
			c2.setTimeZone(UTC);
			p("t.fmt.equals", a.equals(b) + " " + a.equals(c2) + " " + (a.hashCode() == "yyyy".hashCode()) + " " + a.equals(new SimpleDateFormat("yyyy", Locale.FRANCE)));
		});
		c("t.fmt.badPattern", () -> p("t.fmt.badPattern", new SimpleDateFormat("yyyy-cc", Locale.US)));
		c("t.fmt.badQuote", () -> p("t.fmt.badQuote", new SimpleDateFormat("yyyy 'x", Locale.US)));
		c("t.fmt.parseEx", () -> p("t.fmt.parseEx", new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse("2021/07/04")));
		c("t.fmt.parseExOff", () -> {
			try {
				new SimpleDateFormat("yyyy-MM-dd", Locale.US).parse("2021-07-x");
				p("t.fmt.parseExOff", "parsed");
			} catch (ParseException e) {
				p("t.fmt.parseExOff", e.getErrorOffset() + " " + e.getMessage());
			}
		});
		c("t.fmt.parseObj", () -> p("t.fmt.parseObj", ((Date) new SimpleDateFormat("yyyy-MM-dd", Locale.US).parseObject("2021-07-04")).getTime()));
		c("t.fmt.fieldPos", () -> {
			final SimpleDateFormat f = new SimpleDateFormat("EEE, d MMM yyyy HH:mm", Locale.US);
			final FieldPosition fp = new FieldPosition(DateFormat.YEAR_FIELD);
			final StringBuffer sb = f.format(d, new StringBuffer("> "), fp);
			final FieldPosition fp2 = new FieldPosition(DateFormat.Field.MONTH);
			f.format(d, new StringBuffer(), fp2);
			p("t.fmt.fieldPos", sb + " " + fp.getBeginIndex() + "-" + fp.getEndIndex() + " " + fp2.getBeginIndex() + "-" + fp2.getEndIndex());
		});
		c("t.fmt.formatObj", () -> p("t.fmt.formatObj", new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US).format(T0) + " " + new SimpleDateFormat("yyyy", Locale.US).format((Object) d)));
		c("t.fmt.formatBad", () -> p("t.fmt.formatBad", new SimpleDateFormat("yyyy", Locale.US).format("nope")));
		c("t.fmt.localized", () -> {
			final SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
			f.applyLocalizedPattern("dd.MM.yyyy");
			p("t.fmt.localized", f.toPattern() + " " + f.toLocalizedPattern() + " " + f.format(d));
		});
		c("t.fmt.2digit", () -> {
			final SimpleDateFormat f = new SimpleDateFormat("MM/dd/yy", Locale.US);
			f.set2DigitYearStart(new Date(-1000000000000L));
			p("t.fmt.2digit", f.get2DigitYearStart().getTime() + " " + f.parse("01/02/03").getTime() + " " + f.parse("01/02/99").getTime());
		});
		c("t.fmt.cal", () -> {
			final SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd HH:mm", Locale.US);
			final Calendar c3 = f.getCalendar();
			p("t.fmt.cal", c3.getClass().getName() + " " + c3.getTimeZone().getID() + " " + f.getNumberFormat().getClass().getName() + " " + f.isLenient() + " " + f.getTimeZone().getID());
		});
		c("t.fmt.dfs", () -> {
			final DateFormatSymbols s = DateFormatSymbols.getInstance(Locale.US);
			p("t.fmt.dfs", Arrays.toString(s.getMonths()) + " " + Arrays.toString(s.getShortWeekdays()) + " " + Arrays.toString(s.getAmPmStrings()) + " " + Arrays.toString(s.getEras()) + " "
				+ s.getLocalPatternChars() + " " + s.getZoneStrings().length + " " + Arrays.toString(s.getZoneStrings()[0]));
		});
		c("t.fmt.dfsCustom", () -> {
			final DateFormatSymbols s = new DateFormatSymbols(Locale.US);
			s.setShortMonths(new String[] {"a", "b", "c", "d", "e", "f", "g", "h", "i", "j", "k", "l", ""});
			s.setAmPmStrings(new String[] {"morn", "eve"});
			final SimpleDateFormat f = new SimpleDateFormat("MMM d a", s);
			p("t.fmt.dfsCustom", f.format(d) + " " + f.parse("g 4 eve").getTime() + " " + s.equals(DateFormatSymbols.getInstance(Locale.US)));
		});
		c("t.fmt.dfsFr", () -> {
			final DateFormatSymbols s = DateFormatSymbols.getInstance(Locale.FRANCE);
			p("t.fmt.dfsFr", Arrays.toString(s.getMonths()) + " " + Arrays.toString(s.getShortWeekdays()));
		});
		c("t.fmt.strf", () -> {
			final Calendar g = Calendar.getInstance(LA, Locale.US);
			g.setTimeInMillis(T0);
			p("t.fmt.strf", String.format("%tY-%<tm-%<td %<tH:%<tM:%<tS %<tZ %<tA %<tB %<tj %<tp %<tL %<ts %<tQ", g) + " | " + String.format("%tF %<tT %<tD %<tr %<tc", new Date(T0)) + " | "
				+ String.format("%tF", T0));
		});
	}

	static void zones() {
		c("t.tz.la", () -> p("t.tz.la", LA.getID() + " " + LA.getRawOffset() + " " + LA.getDSTSavings() + " " + LA.useDaylightTime() + " " + LA.observesDaylightTime() + " " + LA.getOffset(T0) + " "
			+ LA.getOffset(T1) + " " + LA.inDaylightTime(new Date(T0)) + " " + LA.inDaylightTime(new Date(T1))));
		c("t.tz.names", () -> {
			final StringBuilder b = new StringBuilder();
			for (final String id : new String[] {"America/Los_Angeles", "Europe/Paris", "Asia/Tokyo", "Asia/Kolkata", "Australia/Sydney", "UTC", "GMT", "GMT+05:30", "Etc/GMT-3", "America/Phoenix", "PST", "EST"}) {
				final TimeZone z = TimeZone.getTimeZone(id);
				b.append(z.getID()).append(':').append(z.getDisplayName(false, TimeZone.SHORT, Locale.US)).append('/').append(z.getDisplayName(true, TimeZone.SHORT, Locale.US)).append('/')
					.append(z.getDisplayName(false, TimeZone.LONG, Locale.US)).append('/').append(z.getDisplayName(true, TimeZone.LONG, Locale.US)).append('/').append(z.getRawOffset()).append('/')
					.append(z.getDSTSavings()).append(' ');
			}
			p("t.tz.names", b);
		});
		c("t.tz.custom", () -> p("t.tz.custom", TimeZone.getTimeZone("GMT+5").getID() + " " + TimeZone.getTimeZone("GMT-0130").getID() + " " + TimeZone.getTimeZone("Nowhere/City").getID() + " "
			+ TimeZone.getTimeZone("GMT+24:00").getID() + " " + TimeZone.getTimeZone(ZoneId.of("Europe/Berlin")).getID() + " " + TimeZone.getTimeZone(ZoneOffset.ofHours(3)).getID()));
		c("t.tz.offsetFields", () -> p("t.tz.offsetFields", LA.getOffset(GregorianCalendar.AD, 2021, 6, 4, Calendar.SUNDAY, 54309000) + " " + LA.getOffset(GregorianCalendar.AD, 2021, 0, 4, Calendar.MONDAY, 0)));
		c("t.tz.badStyle", () -> p("t.tz.badStyle", LA.getDisplayName(false, 2, Locale.US)));
		c("t.tz.toZoneId", () -> p("t.tz.toZoneId", LA.toZoneId() + " " + TimeZone.getTimeZone("PST").toZoneId() + " " + TimeZone.getTimeZone("GMT+05:30").toZoneId()));
		c("t.tz.hasSame", () -> p("t.tz.hasSame", LA.hasSameRules(TimeZone.getTimeZone("US/Pacific")) + " " + LA.hasSameRules(NY)));
	}

	static void javaTime() {
		c("t.jt.durNegative", () -> {
			Duration d = Duration.ofMillis(-1);
			p("t.jt.durNegative", d + " " + d.getSeconds() + " " + d.getNano() + " " + d.equals(Duration.parse("PT-0.001S")));
		});
		c("t.jt.durCompare", () -> p("t.jt.durCompare", Duration.ofNanos(1).compareTo(Duration.ofNanos(987654321))));
		c("t.jt.durBetween", () -> {
			Instant a = Instant.ofEpochSecond(-1, 999999999);
			Instant b = Instant.ofEpochSecond(0, 2);
			p("t.jt.durBetween", Duration.between(a, b) + " " + Duration.between(b, a).toNanos());
		});
		c("t.jt.durLarge", () -> p("t.jt.durLarge", Duration.between(Instant.MIN, Instant.MAX)));
		c("t.jt.durNormalize", () -> p("t.jt.durNormalize", Duration.ofSeconds(-61, -1) + " " + Duration.ofSeconds(60, -123456789).getNano()));
		c("t.jt.ymStr", () -> p("t.jt.ymStr", YearMonth.of(10000, 1) + " " + YearMonth.of(-1, 12) + " " + YearMonth.of(999, 5) + " " + LocalDate.of(10000, 1, 1) + " " + Year.of(-5)));
		c("t.jt.range", () -> p("t.jt.range", Year.of(-5).range(ChronoField.YEAR_OF_ERA) + " " + Year.of(5).range(ChronoField.YEAR_OF_ERA) + " " + YearMonth.of(0, 1).range(ChronoField.YEAR_OF_ERA) + " "
			+ MonthDay.of(2, 1).range(ChronoField.DAY_OF_MONTH) + " " + MonthDay.of(4, 1).range(ChronoField.DAY_OF_MONTH) + " " + MonthDay.of(4, 1).range(ChronoField.MONTH_OF_YEAR) + " "
			+ OffsetTime.of(1, 2, 3, 4, ZoneOffset.UTC).range(ChronoField.OFFSET_SECONDS)));
		c("t.jt.rangeBad", () -> p("t.jt.rangeBad", Year.of(5).range(ChronoField.MONTH_OF_YEAR)));
		c("t.jt.query", () -> p("t.jt.query", Year.of(2021).query(TemporalQueries.precision()) + " " + YearMonth.of(2021, 1).query(TemporalQueries.precision()) + " "
			+ MonthDay.of(1, 1).query(TemporalQueries.chronology()) + " " + MonthDay.of(1, 1).query(TemporalQueries.precision()) + " "
			+ OffsetTime.of(1, 2, 3, 4, ZoneOffset.ofHours(2)).query(TemporalQueries.zone()) + " " + Year.of(2021).query(TemporalQueries.localDate())));
		c("t.jt.otParse", () -> p("t.jt.otParse", OffsetTime.parse("15:05 +02:00", DateTimeFormatter.ofPattern("HH:mm XXX")) + " "
			+ OffsetTime.from(OffsetDateTime.of(2021, 7, 4, 15, 5, 9, 0, ZoneOffset.ofHours(-7)))));
		c("t.jt.otFromBad", () -> p("t.jt.otFromBad", OffsetTime.from(LocalTime.NOON)));
		c("t.jt.instFrom", () -> p("t.jt.instFrom", Instant.from(DateTimeFormatter.ISO_OFFSET_DATE_TIME.parse("2021-07-04T15:05:09-07:00")) + " "
			+ Instant.from(ZonedDateTime.of(2021, 7, 4, 15, 5, 9, 1, ZoneId.of("UTC"))) + " " + Instant.EPOCH.until(OffsetDateTime.parse("2021-07-04T15:05:09Z"), ChronoUnit.HOURS)));
		c("t.jt.instFromBad", () -> p("t.jt.instFromBad", Instant.from(LocalDateTime.of(2021, 1, 1, 0, 0))));
		c("t.jt.dayPeriod", () -> p("t.jt.dayPeriod", DateTimeFormatter.ofPattern("h:mm B", Locale.US).format(LocalTime.of(3, 0)) + " " + DateTimeFormatter.ofPattern("h:mm B", Locale.US).format(LocalTime.of(22, 0))
			+ " " + LocalTime.parse("in the morning", DateTimeFormatter.ofPattern("B", Locale.US)) + " " + LocalTime.parse("PM", DateTimeFormatter.ofPattern("B", Locale.US))));
		c("t.jt.wbyStrict", () -> p("t.jt.wbyStrict", LocalDate.parse("2021 53 1", DateTimeFormatter.ofPattern("YYYY ww e", Locale.US))));
		c("t.jt.calZdt", () -> {
			final Calendar g = Calendar.getInstance(LA, Locale.US);
			g.setTimeInMillis(T0);
			p("t.jt.calZdt", g.toInstant() + " " + ((GregorianCalendar) g).toZonedDateTime() + " " + LocalDateTime.ofInstant(g.toInstant(), g.getTimeZone().toZoneId()));
		});
	}

	public static void main(final String[] args) {
		for (final String line : run()) System.out.println(line);
	}
}
