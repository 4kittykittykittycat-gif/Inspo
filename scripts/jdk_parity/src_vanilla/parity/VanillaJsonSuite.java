package parity;

import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import com.google.gson.reflect.TypeToken;
import com.google.gson.stream.JsonWriter;
import java.io.StringReader;
import java.io.StringWriter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;
import net.minecraft.util.GsonHelper;
import net.minecraft.util.LenientJsonParser;
import net.minecraft.util.StrictJsonParser;

/**
 * Vanilla JSON half of the differential parity suite: GsonHelper, StrictJsonParser and
 * LenientJsonParser, the game's own JSON helpers that mods call for configs, recipes and data files.
 * Every line must match what the 26.3 classes print on a JVM.
 */
public final class VanillaJsonSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static final String HEX = "0123456789abcdef";

	private static String esc(final String s) {
		if (s == null) return "null";
		final StringBuilder b = new StringBuilder();
		for (int i = 0; i < s.length(); i++) {
			final char c = s.charAt(i);
			if (c == '\n') b.append("\\n");
			else if (c == '\r') b.append("\\r");
			else if (c == '\t') b.append("\\t");
			else if (c < 0x20 || c > 0x7e) {
				b.append("\\u").append(HEX.charAt((c >> 12) & 15)).append(HEX.charAt((c >> 8) & 15))
						.append(HEX.charAt((c >> 4) & 15)).append(HEX.charAt(c & 15));
			} else b.append(c);
		}
		return b.toString();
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
			emit(name + "!" + t.getClass().getName() + ": " + esc(t.getMessage()));
		}
	}

	/** For readers, whose messages carry a line and column: only the exception class is compared. */
	private static void ck(final String name, final Check body) {
		try {
			body.run();
		} catch (Throwable t) {
			emit(name + "!" + t.getClass().getName());
		}
	}

	public static final class Point {
		int x;
		int y;
		String label;

		@Override
		public String toString() {
			return "Point(" + x + "," + y + "," + label + ")";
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

	public static List<String> run() {
		OUT.clear();
		final String doc = "{\"s\":\"str\",\"i\":7,\"l\":-4172144997902289642,\"f\":0.1,\"d\":2.50,\"b\":true,\"bs\":\"TRUE\","
				+ "\"c\":\"x\",\"o\":{\"z\":1,\"10\":2,\"a\":3},\"a\":[1,\"two\",null],\"n\":null,\"big\":12345678901234567890}";

		// ---- parsing ----
		c("gh.parse", () -> p("gh.parse", GsonHelper.parse(doc)));
		c("gh.parseReader", () -> p("gh.parseReader", GsonHelper.parse(new StringReader("{\"k\":[1.0,2e3]}"))));
		c("gh.parseArray", () -> p("gh.parseArray", GsonHelper.parseArray("[1,{\"x\":true},\"s\"]")));
		ck("gh.err.lenientName", () -> p("gh.err.lenientName", GsonHelper.parse("{a:1}")));
		ck("gh.err.comment", () -> p("gh.err.comment", GsonHelper.parse("{\"a\":1 /* c */}")));
		c("gh.err.notObject", () -> p("gh.err.notObject", GsonHelper.parse("[1]")));
		c("gh.err.null", () -> p("gh.err.null", GsonHelper.parse("null")));
		c("gh.err.empty", () -> p("gh.err.empty", GsonHelper.parse("")));
		c("gh.trailing", () -> p("gh.trailing", GsonHelper.parse("{\"a\":1} {\"b\":2}")));

		// ---- typed getters ----
		c("gh.getters", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			p("gh.getters", GsonHelper.getAsString(o, "s") + "|" + GsonHelper.getAsInt(o, "i") + "|" + GsonHelper.getAsLong(o, "l") + "|"
					+ GsonHelper.getAsFloat(o, "f") + "|" + GsonHelper.getAsDouble(o, "d") + "|" + GsonHelper.getAsBoolean(o, "b") + "|"
					+ GsonHelper.getAsByte(o, "i") + "|" + GsonHelper.getAsShort(o, "i") + "|"
					+ GsonHelper.getAsBigDecimal(o, "d") + "|" + GsonHelper.getAsBigInteger(o, "big") + "|" + GsonHelper.getAsString(o, "i"));
		});
		c("gh.defaults", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			p("gh.defaults", GsonHelper.getAsString(o, "zz", "def") + "|" + GsonHelper.getAsInt(o, "zz", 5) + "|" + GsonHelper.getAsLong(o, "zz", 6L) + "|"
					+ GsonHelper.getAsFloat(o, "zz", 1.5f) + "|" + GsonHelper.getAsDouble(o, "zz", 2.5) + "|" + GsonHelper.getAsBoolean(o, "zz", true) + "|"
					+ GsonHelper.getAsJsonObject(o, "zz", null) + "|" + GsonHelper.getAsJsonArray(o, "zz", null) + "|"
					+ GsonHelper.getAsInt(o, "i", 99));
		});
		c("gh.nested", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			p("gh.nested", GsonHelper.getAsJsonObject(o, "o") + "|" + GsonHelper.getAsJsonObject(o, "o").keySet() + "|" + GsonHelper.getAsJsonArray(o, "a") + "|"
					+ GsonHelper.getNonNull(o, "a") + "|" + GsonHelper.convertToJsonObject(o.get("o"), "o").size());
		});
		c("gh.err.missingString", () -> GsonHelper.getAsString(GsonHelper.parse(doc), "zz"));
		c("gh.err.missingInt", () -> GsonHelper.getAsInt(GsonHelper.parse(doc), "zz"));
		c("gh.err.missingObject", () -> GsonHelper.getAsJsonObject(GsonHelper.parse(doc), "zz"));
		c("gh.err.missingArray", () -> GsonHelper.getAsJsonArray(GsonHelper.parse(doc), "zz"));
		c("gh.err.nullString", () -> GsonHelper.getAsString(GsonHelper.parse(doc), "n"));
		c("gh.err.intFromString", () -> GsonHelper.getAsInt(GsonHelper.parse(doc), "s"));
		c("gh.err.boolFromString", () -> p("gh.err.boolFromString", GsonHelper.getAsBoolean(GsonHelper.parse(doc), "bs")));
		c("gh.err.stringFromObject", () -> GsonHelper.getAsString(GsonHelper.parse(doc), "o"));
		c("gh.err.objectFromArray", () -> GsonHelper.getAsJsonObject(GsonHelper.parse(doc), "a"));
		c("gh.err.arrayFromObject", () -> GsonHelper.getAsJsonArray(GsonHelper.parse(doc), "o"));
		c("gh.err.nonNull", () -> GsonHelper.getNonNull(GsonHelper.parse(doc), "n"));
		c("gh.err.char", () -> GsonHelper.convertToCharacter(new JsonPrimitive(""), "c"));
		c("gh.err.bigInt", () -> GsonHelper.getAsBigInteger(GsonHelper.parse(doc), "d"));

		// ---- predicates and type names ----
		c("gh.predicates", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			final StringBuilder b = new StringBuilder();
			for (final String k : new String[] {"s", "i", "b", "o", "a", "n", "zz"}) {
				b.append(k).append(':').append(GsonHelper.isStringValue(o, k) ? 'S' : '-').append(GsonHelper.isNumberValue(o, k) ? 'N' : '-')
						.append(GsonHelper.isBooleanValue(o, k) ? 'B' : '-').append(GsonHelper.isArrayNode(o, k) ? 'A' : '-')
						.append(GsonHelper.isObjectNode(o, k) ? 'O' : '-').append(GsonHelper.isValidPrimitive(o, k) ? 'P' : '-')
						.append(GsonHelper.isValidNode(o, k) ? 'V' : '-').append(' ');
			}
			p("gh.predicates", b.toString().trim());
		});
		c("gh.getType", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			p("gh.getType", GsonHelper.getType(o.get("s")) + "|" + GsonHelper.getType(o.get("i")) + "|" + GsonHelper.getType(o.get("b")) + "|"
					+ GsonHelper.getType(o.get("o")) + "|" + GsonHelper.getType(o.get("a")) + "|" + GsonHelper.getType(o.get("n")) + "|"
					+ GsonHelper.getType(null) + "|" + GsonHelper.getType(JsonNull.INSTANCE));
		});

		// ---- object binding ----
		final Gson gson = new GsonBuilder().create();
		c("gh.fromJson", () -> p("gh.fromJson", GsonHelper.fromJson(gson, "{\"x\":1,\"y\":2,\"label\":\"p\"}", Point.class)));
		c("gh.fromJsonReader", () -> p("gh.fromJsonReader", GsonHelper.fromJson(gson, new StringReader("{\"x\":3}"), Point.class)));
		c("gh.fromJsonToken", () -> p("gh.fromJsonToken", GsonHelper.fromJson(gson, new StringReader("[{\"x\":4},{\"y\":5}]"), new TypeToken<List<Point>>() {})));
		c("gh.fromNullable", () -> p("gh.fromNullable", GsonHelper.fromNullableJson(gson, "null", TypeToken.get(Point.class))));
		c("gh.fromNullableMap", () -> p("gh.fromNullableMap", GsonHelper.fromNullableJson(gson, "{\"b\":1,\"a\":2}", new TypeToken<Map<String, Integer>>() {})));
		c("gh.err.fromJsonNull", () -> GsonHelper.fromJson(gson, "null", Point.class));
		ck("gh.err.fromJsonLenient", () -> GsonHelper.fromJson(gson, "{x:1}", Point.class));
		ck("gh.err.fromJsonType", () -> GsonHelper.fromJson(gson, "{\"x\":\"nope\"}", Point.class));

		// ---- writing ----
		c("gh.stable", () -> p("gh.stable", GsonHelper.toStableString(GsonHelper.parse("{\"b\":1,\"a\":{\"d\":[2,{\"z\":0,\"y\":1}],\"c\":3.0},\"10\":null}"))));
		c("gh.writeValue", () -> {
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new JsonWriter(sw);
			w.setIndent("  ");
			GsonHelper.writeValue(w, GsonHelper.parse("{\"b\":1,\"a\":[true,null,\"q\"],\"c\":{}}"), null);
			p("gh.writeValue", sw);
		});
		c("gh.writeValueSorted", () -> {
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new JsonWriter(sw);
			GsonHelper.writeValue(w, GsonHelper.parse("{\"b\":1,\"a\":2,\"c\":{\"y\":1,\"x\":2}}"), Comparator.reverseOrder());
			p("gh.writeValueSorted", sw);
		});
		c("gh.writeValueNull", () -> {
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new JsonWriter(sw);
			w.setSerializeNulls(false);
			GsonHelper.writeValue(w, GsonHelper.parse("{\"a\":null,\"b\":[null]}"), null);
			p("gh.writeValueNull", sw);
		});
		c("gh.encodesLongerThan", () -> {
			final JsonElement e = GsonHelper.parse("{\"key\":\"value\",\"list\":[1,2,3]}");
			p("gh.encodesLongerThan", GsonHelper.encodesLongerThan(e, 10) + "|" + GsonHelper.encodesLongerThan(e, 1000) + "|" + GsonHelper.encodesLongerThan(e, 33) + "|" + GsonHelper.encodesLongerThan(e, 34));
		});

		// ---- StrictJsonParser and LenientJsonParser ----
		c("sjp.ok", () -> p("sjp.ok", StrictJsonParser.parse("{\"a\":[1,2.0],\"b\":\"x\"}")));
		c("sjp.null", () -> p("sjp.null", StrictJsonParser.parse("null")));
		c("sjp.scalar", () -> p("sjp.scalar", StrictJsonParser.parse("1.50")));
		c("sjp.err.trailing", () -> StrictJsonParser.parse("{} {}"));
		ck("sjp.err.comment", () -> StrictJsonParser.parse("{\"a\":1 // c\n}"));
		ck("sjp.err.single", () -> StrictJsonParser.parse("{'a':1}"));
		c("sjp.reader", () -> p("sjp.reader", StrictJsonParser.parse(new StringReader("[true,false]"))));
		c("ljp.ok", () -> p("ljp.ok", LenientJsonParser.parse("{a:1, // c\n b:'x', c:[1,2,]}")));
		c("ljp.scalar", () -> p("ljp.scalar", LenientJsonParser.parse("NaN")));
		c("ljp.reader", () -> p("ljp.reader", LenientJsonParser.parse(new StringReader("{'k':v}"))));

		// ---- tree values the helpers hand back ----
		c("je.mixed", () -> {
			final JsonObject o = GsonHelper.parse(doc);
			final JsonArray a = GsonHelper.getAsJsonArray(o, "a");
			p("je.mixed", a.get(0).getAsInt() + "|" + a.get(1).getAsString() + "|" + a.get(2).isJsonNull() + "|" + o.get("l").getAsLong() + "|"
					+ o.get("f").getAsFloat() + "|" + o.get("f").getAsDouble() + "|" + o.get("d").getAsString() + "|" + o.get("d").getAsNumber() + "|"
					+ JsonParser.parseString("{\"x\":1}").equals(GsonHelper.parse("{\"x\":1.0}")));
		});
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
