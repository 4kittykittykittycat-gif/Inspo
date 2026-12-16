package parity;

import com.google.gson.FormattingStyle;
import com.google.gson.Gson;
import com.google.gson.GsonBuilder;
import com.google.gson.JsonArray;
import com.google.gson.JsonDeserializationContext;
import com.google.gson.JsonDeserializer;
import com.google.gson.JsonElement;
import com.google.gson.JsonIOException;
import com.google.gson.JsonNull;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.google.gson.JsonPrimitive;
import com.google.gson.JsonSerializationContext;
import com.google.gson.JsonSerializer;
import com.google.gson.Strictness;
import com.google.gson.TypeAdapter;
import com.google.gson.TypeAdapterFactory;
import com.google.gson.annotations.Expose;
import com.google.gson.annotations.JsonAdapter;
import com.google.gson.annotations.SerializedName;
import com.google.gson.reflect.TypeToken;
import com.google.gson.stream.JsonReader;
import com.google.gson.stream.JsonToken;
import com.google.gson.stream.JsonWriter;
import java.io.BufferedWriter;
import java.io.IOException;
import java.io.StringReader;
import java.io.StringWriter;
import java.io.Writer;
import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.lang.reflect.Type;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.function.Consumer;

/**
 * Gson half of the differential parity suite: the JSON streams, adapters and annotations mods use
 * for configs and data files. The bridge provides Gson; every line must match what the real Gson
 * jar (the version the game ships) prints on a JVM.
 */
public final class GsonSuite {
	private static final List<String> OUT = new ArrayList<>();
	private static Consumer<String> live;

	private static void emit(final String line) {
		OUT.add(line);
		if (live != null) live.accept(line);
	}

	private static final String HEX = "0123456789abcdef";

	/** Keeps one check on one output line: control and non-ASCII characters are written as \\uXXXX. */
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

	public static List<String> run(final Consumer<String> sink) {
		live = sink;
		try {
			return run();
		} finally {
			live = null;
		}
	}

	// ---- types the checks read and write ----

	static final class Point {
		int x;
		int y;

		Point() {}

		Point(final int x, final int y) {
			this.x = x;
			this.y = y;
		}

		@Override
		public String toString() {
			return "P(" + x + "," + y + ")";
		}
	}

	/** Writes a Point as "x,y"; handles null itself. */
	static final class PointAdapter extends TypeAdapter<Point> {
		@Override
		public void write(final JsonWriter out, final Point p) throws IOException {
			if (p == null) {
				out.nullValue();
				return;
			}
			out.value(p.x + "," + p.y);
		}

		@Override
		public Point read(final JsonReader in) throws IOException {
			if (in.peek() == JsonToken.NULL) {
				in.nextNull();
				return null;
			}
			final String[] parts = in.nextString().split(",");
			return new Point(Integer.parseInt(parts[0].trim()), Integer.parseInt(parts[1].trim()));
		}
	}

	/** Same format, no null handling: only usable through nullSafe(). */
	static final class StrictPointAdapter extends TypeAdapter<Point> {
		@Override
		public void write(final JsonWriter out, final Point p) throws IOException {
			out.beginArray().value(p.x).value(p.y).endArray();
		}

		@Override
		public Point read(final JsonReader in) throws IOException {
			in.beginArray();
			final Point p = new Point(in.nextInt(), in.nextInt());
			in.endArray();
			return p;
		}
	}

	/** A string or an array of strings, written back as a string when there is one. */
	static final class StringsAdapter extends TypeAdapter<String[]> {
		@Override
		public void write(final JsonWriter out, final String[] v) throws IOException {
			if (v == null) {
				out.nullValue();
			} else if (v.length == 1) {
				out.value(v[0]);
			} else {
				out.beginArray();
				for (String s : v) out.value(s);
				out.endArray();
			}
		}

		@Override
		public String[] read(final JsonReader in) throws IOException {
			final JsonToken t = in.peek();
			if (t == JsonToken.NULL) {
				in.nextNull();
				return null;
			}
			if (t == JsonToken.STRING) return new String[] {in.nextString()};
			final List<String> all = new ArrayList<>();
			in.beginArray();
			while (in.hasNext()) all.add(in.nextString());
			in.endArray();
			return all.toArray(new String[0]);
		}
	}

	static final class Sound {
		String name;

		@JsonAdapter(StringsAdapter.class)
		String[] category;

		double volume = 1.0;
		transient int cache = 7;
	}

	@JsonAdapter(Shape.Serializer.class)
	abstract static class Shape {
		abstract double area();

		static final class Serializer implements JsonDeserializer<Shape>, JsonSerializer<Shape> {
			@Override
			public Shape deserialize(final JsonElement json, final Type type, final JsonDeserializationContext ctx) {
				final JsonObject o = json.getAsJsonObject();
				final String kind = o.get("type").getAsString();
				if (kind.equals("circle")) return new Circle(o.get("r").getAsDouble());
				return new Square(o.get("side").getAsDouble());
			}

			@Override
			public JsonElement serialize(final Shape src, final Type type, final JsonSerializationContext ctx) {
				final JsonObject o = new JsonObject();
				if (src instanceof Circle) {
					o.addProperty("type", "circle");
					o.addProperty("r", ((Circle) src).r);
				} else {
					o.addProperty("type", "square");
					o.addProperty("side", ((Square) src).side);
				}
				return o;
			}
		}
	}

	static final class Circle extends Shape {
		final double r;

		Circle(final double r) {
			this.r = r;
		}

		@Override
		double area() {
			return 3.0 * r * r;
		}
	}

	static final class Square extends Shape {
		final double side;

		Square(final double side) {
			this.side = side;
		}

		@Override
		double area() {
			return side * side;
		}
	}

	static final class Holder {
		Shape shape;
		List<Shape> shapes;
	}

	@JsonAdapter(Tag.Adapter.class)
	static final class Tag {
		final String id;

		Tag(final String id) {
			this.id = id;
		}

		static final class Adapter extends TypeAdapter<Tag> {
			@Override
			public void write(final JsonWriter out, final Tag t) throws IOException {
				out.value("#" + t.id);
			}

			@Override
			public Tag read(final JsonReader in) throws IOException {
				return new Tag(in.nextString().substring(1));
			}
		}
	}

	enum Mode {
		@SerializedName("fast")
		FAST,
		SLOW
	}

	static final class Config {
		@SerializedName(value = "max_count", alternate = {"maxCount", "count"})
		int maxCount = 5;

		Mode mode = Mode.SLOW;
		List<String> tags = new ArrayList<>();
		Map<String, Integer> weights = new LinkedHashMap<>();
		Point origin;
		Tag tag;
		float ratio = 0.5f;
		long big = 1L << 40;
		Boolean flag;
		char letter = 'q';
		double[] scales = {1.0, 2.5};
	}

	static final class Simple {
		String a = "hi";
		int b = 2;
		List<String> c = Arrays.asList("x", "y");
	}

	static final class Exposed {
		@Expose
		int shown = 1;

		int hidden = 2;
	}

	static final class Versioned {
		int version;
		String name;
	}

	/** Wraps the reflective adapter for Versioned, as config libraries do for post-processing. */
	static final class VersionFactory implements TypeAdapterFactory {
		@Override
		@SuppressWarnings("unchecked")
		public <T> TypeAdapter<T> create(final Gson gson, final TypeToken<T> type) {
			if (type.getRawType() != Versioned.class) return null;
			final TypeAdapter<T> delegate = gson.getDelegateAdapter(this, type);
			return new TypeAdapter<T>() {
				@Override
				public void write(final JsonWriter out, final T value) throws IOException {
					delegate.write(out, value);
				}

				@Override
				public T read(final JsonReader in) throws IOException {
					final T v = delegate.read(in);
					((Versioned) v).version += 100;
					return v;
				}
			};
		}
	}

	/** Upper-cases every string value written through it; names stay as they are. */
	static final class UpperWriter extends JsonWriter {
		UpperWriter(final Writer w) {
			super(w);
		}

		@Override
		public JsonWriter value(final String v) throws IOException {
			return super.value(v == null ? null : v.toUpperCase());
		}
	}

	/** A Writer that implements only the char-array write, like most hand-written sinks. */
	static final class CharSink extends Writer {
		final StringBuilder sb = new StringBuilder();

		@Override
		public void write(final char[] cbuf, final int off, final int len) {
			sb.append(cbuf, off, len);
		}

		@Override
		public void flush() {}

		@Override
		public void close() {}
	}

	static final class BadNumber extends Number {
		@Override
		public int intValue() {
			return 1;
		}

		@Override
		public long longValue() {
			return 1;
		}

		@Override
		public float floatValue() {
			return 1;
		}

		@Override
		public double doubleValue() {
			return 1;
		}

		@Override
		public String toString() {
			return "1.2.3";
		}
	}

	private interface WriterBody {
		void write(JsonWriter w) throws IOException;
	}

	private static String write(final WriterBody body, final WriterBody setup) throws IOException {
		final StringWriter sw = new StringWriter();
		final JsonWriter w = new JsonWriter(sw);
		if (setup != null) setup.write(w);
		body.write(w);
		w.close();
		return sw.toString();
	}

	private static void sample(final JsonWriter w) throws IOException {
		w.beginObject();
		w.name("s").value("q\"b\\s/\n\t\u0001\u001f<>&=' é");
		w.name("i").value(42);
		w.name("neg").value(-7L);
		w.name("d").value(1.0);
		w.name("d2").value(0.1 + 0.2);
		w.name("d3").value(1e21);
		w.name("d4").value(1.5e-7);
		w.name("f").value(0.1f);
		w.name("t").value(true);
		w.name("B").value((Boolean) null);
		w.name("bx").value(Boolean.FALSE);
		w.name("n").value((Number) Integer.valueOf(7));
		w.name("nd").value((Number) Double.valueOf(2.0));
		w.name("nl").value((Number) Long.valueOf(Long.MIN_VALUE));
		w.name("arr").beginArray().value(1).value("x").nullValue().beginArray().endArray().beginObject().endObject().endArray();
		w.name("raw").jsonValue("{\"x\": [1,2]}");
		w.name("empty").beginObject().endObject();
		w.endObject();
	}

	private static Config sampleConfig() {
		final Config cfg = new Config();
		cfg.maxCount = 9;
		cfg.mode = Mode.FAST;
		cfg.tags.add("a");
		cfg.tags.add("b\"c");
		cfg.weights.put("z", 1);
		cfg.weights.put("10", 2);
		cfg.weights.put("2", 3);
		cfg.origin = new Point(3, -4);
		cfg.tag = new Tag("stone");
		return cfg;
	}

	private static String describe(final Config c) {
		return c.maxCount + "|" + c.mode + "|" + c.tags + "|" + c.weights + "|" + c.origin + "|" + (c.tag == null ? "null" : c.tag.id)
				+ "|" + c.ratio + "|" + c.big + "|" + c.flag + "|" + c.letter + "|" + Arrays.toString(c.scales);
	}

	/** Every token of a document with its path, values read as strings. */
	private static String walk(final JsonReader r) throws IOException {
		final StringBuilder b = new StringBuilder();
		while (true) {
			final JsonToken t = r.peek();
			b.append(t).append('@').append(r.getPath());
			switch (t) {
				case BEGIN_ARRAY: r.beginArray(); break;
				case END_ARRAY: r.endArray(); break;
				case BEGIN_OBJECT: r.beginObject(); break;
				case END_OBJECT: r.endObject(); break;
				case NAME: b.append(':').append(r.nextName()); break;
				case STRING:
				case NUMBER: b.append(':').append(r.nextString()); break;
				case BOOLEAN: b.append(':').append(r.nextBoolean()); break;
				case NULL: r.nextNull(); break;
				case END_DOCUMENT: return b.toString();
				default: break;
			}
			b.append(' ');
		}
	}

	private static List<String> run() {
		OUT.clear();

		// ---- JsonWriter ----
		c("jw.compact", () -> p("jw.compact", write(GsonSuite::sample, null)));
		c("jw.pretty", () -> p("jw.pretty", write(GsonSuite::sample, w -> w.setIndent("  "))));
		c("jw.tab", () -> p("jw.tab", write(GsonSuite::sample, w -> w.setIndent("\t"))));
		c("jw.spaced", () -> p("jw.spaced", write(GsonSuite::sample, w -> w.setFormattingStyle(FormattingStyle.COMPACT.withSpaceAfterSeparators(true)))));
		c("jw.crlf", () -> p("jw.crlf", write(GsonSuite::sample, w -> w.setFormattingStyle(FormattingStyle.PRETTY.withNewline("\r\n").withIndent(" ")))));
		c("jw.html", () -> p("jw.html", write(GsonSuite::sample, w -> w.setHtmlSafe(true))));
		c("jw.nonulls", () -> p("jw.nonulls", write(w -> w.beginObject().name("a").nullValue().name("b").value((String) null).name("c").value(1).endObject(), w -> w.setSerializeNulls(false))));
		c("jw.flags", () -> {
			final JsonWriter w = new JsonWriter(new StringWriter());
			p("jw.flags", w.isLenient() + "," + w.isHtmlSafe() + "," + w.getSerializeNulls() + "," + w.getStrictness());
			w.setLenient(true);
			p("jw.flags2", w.isLenient() + "," + w.getStrictness());
		});
		c("jw.scalar", () -> p("jw.scalar", write(w -> w.value("only"), null)));
		c("jw.lenient", () -> p("jw.lenient", write(w -> w.beginArray().value(Double.NaN).value(Float.NEGATIVE_INFINITY).value((Number) Double.valueOf(Double.POSITIVE_INFINITY)).endArray(), w -> w.setLenient(true))));
		c("jw.twoTopLenient", () -> p("jw.twoTopLenient", write(w -> w.value(1).value(2), w -> w.setStrictness(Strictness.LENIENT))));
		c("jw.err.name", () -> write(w -> w.name("x"), null));
		c("jw.err.nesting", () -> write(w -> w.beginObject().endArray(), null));
		c("jw.err.nan", () -> write(w -> w.value(Double.NaN), null));
		c("jw.err.inf", () -> write(w -> w.value(Float.POSITIVE_INFINITY), null));
		c("jw.err.numNan", () -> write(w -> w.value((Number) Double.valueOf(Double.NaN)), null));
		c("jw.err.twoTop", () -> write(w -> w.value(1).value(2), null));
		c("jw.err.dangling", () -> write(w -> w.beginObject().name("x").endObject(), null));
		c("jw.err.twoNames", () -> write(w -> w.beginObject().name("a").name("b"), null));
		c("jw.err.incomplete", () -> write(w -> w.beginObject(), null));
		c("jw.err.nullName", () -> write(w -> w.beginObject().name(null), null));
		c("jw.err.badNumber", () -> write(w -> w.value(new BadNumber()), null));
		c("jw.err.closed", () -> {
			final JsonWriter w = new JsonWriter(new StringWriter());
			w.value(1);
			w.close();
			w.beginArray();
		});
		c("jw.charSink", () -> {
			final CharSink sink = new CharSink();
			final JsonWriter w = new JsonWriter(sink);
			w.setIndent(" ");
			sample(w);
			w.close();
			p("jw.charSink", sink.sb);
		});
		c("jw.subclass", () -> {
			final StringWriter sw = new StringWriter();
			new Gson().toJson(new Simple(), Simple.class, new UpperWriter(sw));
			p("jw.subclass", sw);
		});
		c("jw.appendable", () -> {
			final Gson g = new Gson();
			final StringBuilder dest = new StringBuilder();
			g.toJson("🌿\n漢字\u0000", dest);
			g.toJson((Object) null, dest);
			g.toJson("typed", String.class, dest);
			g.toJson(JsonParser.parseString("{\"n\":2}"), dest);
			p("jw.appendable", dest);
		});
		c("jw.buffered", () -> {
			final Gson g = new Gson();
			final StringWriter out = new StringWriter();
			final BufferedWriter writer = new BufferedWriter(out);
			g.toJson("first", writer);
			final int pending = out.getBuffer().length();
			writer.flush();
			final String first = out.toString();
			g.toJson("second", writer);
			writer.close();
			p("jw.buffered", pending + "|" + first + "|" + out);
		});
		c("jw.closed", () -> {
			final BufferedWriter writer = new BufferedWriter(new StringWriter());
			writer.close();
			try {
				new Gson().toJson("late", writer);
				p("jw.closed", "no exception");
			} catch (JsonIOException error) {
				p("jw.closed", error.getCause().getClass().getName());
			}
		});
		c("jw.treeToWriter", () -> {
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new JsonWriter(sw);
			w.setIndent("  ");
			new Gson().toJson(JsonParser.parseString("{\"a\":[1,true,null,\"s\"],\"b\":{}}"), w);
			p("jw.treeToWriter", sw);
		});
		c("jw.newJsonWriter", () -> {
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new GsonBuilder().setPrettyPrinting().serializeNulls().create().newJsonWriter(sw);
			w.beginObject().name("a").nullValue().name("b").beginArray().value(1).endArray().endObject();
			w.close();
			p("jw.newJsonWriter", sw + "|" + w.getSerializeNulls() + "|" + w.isHtmlSafe());
		});
		c("jw.privateHandles", () -> {
			final MethodHandles.Lookup lk = MethodHandles.privateLookupIn(JsonWriter.class, MethodHandles.lookup());
			final MethodHandle peek = lk.findSpecial(JsonWriter.class, "peek", MethodType.methodType(int.class), JsonWriter.class);
			final MethodHandle replaceTop = lk.findSpecial(JsonWriter.class, "replaceTop", MethodType.methodType(void.class, int.class), JsonWriter.class);
			final StringWriter sw = new StringWriter();
			final JsonWriter w = new JsonWriter(sw);
			w.beginObject();
			final int before = (int) peek.invoke(w);
			replaceTop.invoke(w, 5);
			w.name("a").value(1).endObject();
			w.close();
			p("jw.privateHandles", before + "|" + sw);
		});

		// ---- TypeAdapter ----
		c("ta.toJson", () -> p("ta.toJson", new PointAdapter().toJson(new Point(1, 2))));
		c("ta.fromJson", () -> p("ta.fromJson", new PointAdapter().fromJson("\"3, 4\"")));
		c("ta.toJsonTree", () -> p("ta.toJsonTree", new PointAdapter().toJsonTree(new Point(5, 6))));
		c("ta.fromJsonTree", () -> p("ta.fromJsonTree", new PointAdapter().fromJsonTree(new JsonPrimitive("7,8"))));
		c("ta.toJsonWriter", () -> {
			final StringWriter sw = new StringWriter();
			new StrictPointAdapter().toJson(sw, new Point(9, 10));
			p("ta.toJsonWriter", sw);
		});
		c("ta.nullSafe", () -> {
			final TypeAdapter<Point> ns = new StrictPointAdapter().nullSafe();
			p("ta.nullSafe", ns.toJson(null) + "|" + ns.fromJson("null") + "|" + ns.toJson(new Point(1, 1)) + "|" + ns.fromJson("[2,3]"));
		});
		ck("ta.err.notNullSafe", () -> new StrictPointAdapter().toJson(null));

		// ---- Gson with adapters, factories and annotations ----
		final Gson gson = new GsonBuilder().registerTypeAdapter(Point.class, new PointAdapter()).registerTypeAdapterFactory(new VersionFactory()).create();
		c("g.config", () -> p("g.config", gson.toJson(sampleConfig())));
		c("g.configDefault", () -> p("g.configDefault", gson.toJson(new Config())));
		c("g.configPretty", () -> p("g.configPretty", new GsonBuilder().registerTypeAdapter(Point.class, new PointAdapter()).setPrettyPrinting().create().toJson(sampleConfig())));
		c("g.configNulls", () -> p("g.configNulls", new GsonBuilder().serializeNulls().create().toJson(new Config())));
		c("g.configRead", () -> p("g.configRead", describe(gson.fromJson(
				"{\"count\":12,\"mode\":\"fast\",\"tags\":[\"x\"],\"weights\":{\"b\":2,\"1\":1},\"origin\":\"1,2\",\"tag\":\"#dirt\",\"ratio\":0.25,\"big\":1099511627777,\"flag\":true,\"letter\":\"z\",\"scales\":[3,4.5]}",
				Config.class))));
		c("g.configAlt", () -> p("g.configAlt", gson.fromJson("{\"maxCount\":3,\"mode\":\"SLOW\"}", Config.class).maxCount));
		c("g.configRoundTrip", () -> p("g.configRoundTrip", describe(gson.fromJson(gson.toJson(sampleConfig()), Config.class))));
		c("g.listToken", () -> p("g.listToken", gson.<List<Point>>fromJson("[\"1,2\",\"3,4\",null]", new TypeToken<List<Point>>() {}.getType())));
		c("g.mapToken", () -> p("g.mapToken", gson.<Map<String, List<Integer>>>fromJson("{\"b\":[1,2],\"a\":[]}", new TypeToken<Map<String, List<Integer>>>() {}.getType())));
		c("g.soundOne", () -> {
			final Sound s = gson.fromJson("{\"name\":\"wind\",\"category\":\"bird_day\",\"cache\":3}", Sound.class);
			p("g.soundOne", s.name + "|" + Arrays.toString(s.category) + "|" + s.volume + "|" + s.cache);
		});
		c("g.soundMany", () -> {
			final Sound s = gson.fromJson("{\"name\":\"rain\",\"category\":[\"a\",\"b\"],\"volume\":0.5}", Sound.class);
			p("g.soundMany", s.name + "|" + Arrays.toString(s.category) + "|" + s.volume);
		});
		c("g.soundWrite", () -> {
			final Sound s = new Sound();
			s.name = "n";
			s.category = new String[] {"one"};
			final Sound t = new Sound();
			t.category = new String[] {"x", "y"};
			p("g.soundWrite", gson.toJson(s) + "|" + gson.toJson(t));
		});
		c("g.shapes", () -> {
			final Holder h = gson.fromJson("{\"shape\":{\"type\":\"circle\",\"r\":2},\"shapes\":[{\"type\":\"square\",\"side\":3},{\"type\":\"circle\",\"r\":1}]}", Holder.class);
			p("g.shapes", h.shape.area() + "|" + h.shapes.get(0).area() + "|" + h.shapes.get(1).area() + "|" + h.shapes.get(1).getClass().getSimpleName());
			p("g.shapesWrite", gson.toJson(h));
		});
		c("g.shapeTop", () -> p("g.shapeTop", gson.fromJson("{\"type\":\"square\",\"side\":4}", Shape.class).area()));
		c("g.tagTop", () -> p("g.tagTop", gson.fromJson("\"#log\"", Tag.class).id + "|" + gson.toJson(new Tag("leaf"))));
		c("g.factory", () -> {
			final Versioned v = gson.fromJson("{\"version\":2,\"name\":\"cfg\"}", Versioned.class);
			p("g.factory", v.version + "|" + v.name + "|" + gson.toJson(v));
		});
		c("g.adapterRegistered", () -> p("g.adapterRegistered", gson.getAdapter(Point.class).toJson(new Point(9, 9))));
		c("g.adapterReflective", () -> p("g.adapterReflective", gson.getAdapter(Simple.class).toJson(new Simple()) + "|" + gson.getAdapter(Simple.class).fromJson("{\"a\":\"r\",\"b\":5}").b));
		c("g.adapterAnnotated", () -> p("g.adapterAnnotated", gson.getAdapter(Tag.class).toJson(new Tag("t"))));
		c("g.expose", () -> p("g.expose", new GsonBuilder().excludeFieldsWithoutExposeAnnotation().create().toJson(new Exposed()) + "|" + new Gson().toJson(new Exposed())));
		c("g.tree", () -> {
			final JsonObject o = gson.toJsonTree(sampleConfig()).getAsJsonObject();
			p("g.tree", o.get("max_count") + "|" + o.get("origin") + "|" + o.get("tag") + "|" + o.get("ratio") + "|" + o.keySet());
		});
		c("g.primitives", () -> p("g.primitives", gson.toJson(1.0) + "|" + gson.toJson(2) + "|" + gson.toJson(0.1f) + "|" + gson.toJson("s") + "|" + gson.toJson(null) + "|" + gson.toJson('c') + "|" + gson.toJson(new int[] {1, 2}) + "|" + gson.toJson(Long.MAX_VALUE)));
		c("g.err.syntax", () -> gson.fromJson("{\"a\":", Simple.class));
		ck("g.err.type", () -> gson.fromJson("{\"b\":\"notanint\"}", Simple.class));

		// ---- JsonReader ----
		c("jr.walk", () -> p("jr.walk", walk(new JsonReader(new StringReader("{\"a\":[1,2.50,\"x\",true,null,{\"b\":-3e2}],\"c\":{},\"d\":[]}")))));
		c("jr.lenient", () -> {
			final JsonReader r = new JsonReader(new StringReader("{a:1, // note\n 'b':'x' /* c */, c: plain, \"d\":[1;2]}"));
			r.setLenient(true);
			p("jr.lenient", walk(r));
		});
		c("jr.numbers", () -> {
			final JsonReader r = new JsonReader(new StringReader("[1, -0, 1.0, 1e3, 12345678901234567890, 9007199254740993, \"42\", 2.5]"));
			r.beginArray();
			final String a = r.nextInt() + "|" + r.nextDouble() + "|" + r.nextString() + "|" + r.nextLong() + "|" + r.nextString() + "|" + r.nextLong() + "|" + r.nextInt();
			ck("jr.numbers.err", () -> r.nextInt());
			p("jr.numbers", a);
		});
		c("jr.skip", () -> {
			final JsonReader r = new JsonReader(new StringReader("{\"skip\":{\"deep\":[1,{\"x\":2}]},\"keep\":7}"));
			r.beginObject();
			r.nextName();
			r.skipValue();
			p("jr.skip", r.nextName() + "=" + r.nextInt() + "|" + r.hasNext() + "|" + r.getPath());
			r.endObject();
			p("jr.end", r.peek());
		});
		ck("jr.err.strict", () -> walk(new JsonReader(new StringReader("{a:1}"))));
		ck("jr.err.type", () -> {
			final JsonReader r = new JsonReader(new StringReader("[\"abc\"]"));
			r.beginArray();
			r.nextInt();
		});
		ck("jr.err.state", () -> new JsonReader(new StringReader("[1]")).beginObject());

		// ---- JsonParser and JsonElement ----
		c("je.numbers", () -> {
			final JsonObject o = JsonParser.parseString("{\"i\":1,\"d\":1.50,\"e\":1e3,\"big\":12345678901234567890,\"seed\":-4172144997902289642}").getAsJsonObject();
			p("je.numbers", o + "|" + o.get("seed").getAsLong() + "|" + o.get("e").getAsDouble() + "|" + o.get("i").getAsInt() + "|" + o.get("big").getAsBigInteger() + "|" + o.get("d").getAsString());
		});
		c("je.order", () -> p("je.order", JsonParser.parseString("{\"b\":1,\"2\":2,\"a\":3,\"1\":4}").getAsJsonObject().keySet()));
		c("je.build", () -> {
			final JsonObject o = new JsonObject();
			o.addProperty("d", 1.0);
			o.addProperty("f", 0.5f);
			o.addProperty("l", 10L);
			o.addProperty("c", 'x');
			o.addProperty("s", "str");
			o.addProperty("b", false);
			final JsonArray a = new JsonArray();
			a.add(1);
			a.add(2.5);
			a.add("s");
			a.add(JsonNull.INSTANCE);
			a.add((String) null);
			o.add("arr", a);
			o.add("n", null);
			p("je.build", o + "|" + o.size() + "|" + a.size());
			p("je.pretty", new GsonBuilder().setPrettyPrinting().create().toJson(o));
			p("je.prettyNulls", new GsonBuilder().setPrettyPrinting().serializeNulls().create().toJson(o));
		});
		c("je.equality", () -> p("je.equality", new JsonPrimitive(1).equals(new JsonPrimitive(1.0)) + "|" + new JsonPrimitive(1).equals(new JsonPrimitive(1L)) + "|"
				+ new JsonPrimitive("1").equals(new JsonPrimitive(1)) + "|" + JsonParser.parseString("{\"a\":[1]}").equals(JsonParser.parseString("{\"a\":[1.0]}"))));
		c("je.asString", () -> p("je.asString", new JsonPrimitive(1.0).getAsString() + "|" + new JsonPrimitive(3).getAsString() + "|" + JsonParser.parseString("1.50").getAsString() + "|" + new JsonPrimitive(true).getAsString()));
		c("je.deepCopy", () -> {
			final JsonObject o = JsonParser.parseString("{\"a\":{\"b\":[1,2]}}").getAsJsonObject();
			final JsonObject cp = o.deepCopy();
			cp.getAsJsonObject("a").getAsJsonArray("b").add(3);
			p("je.deepCopy", o + "|" + cp);
		});
		ck("je.err.notObject", () -> JsonParser.parseString("[1]").getAsJsonObject());
		ck("je.err.syntax", () -> JsonParser.parseString("{\"a\" 1}"));
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
