package parity;

import java.util.ArrayList;
import java.util.List;
import java.util.function.Consumer;
import org.apache.logging.log4j.message.AbstractMessageFactory;
import org.apache.logging.log4j.message.FormattedMessage;
import org.apache.logging.log4j.message.FormattedMessageFactory;
import org.apache.logging.log4j.message.Message;
import org.apache.logging.log4j.message.MessageFactory;
import org.apache.logging.log4j.message.MessageFactory2;
import org.apache.logging.log4j.message.MessageFormatMessage;
import org.apache.logging.log4j.message.ObjectMessage;
import org.apache.logging.log4j.message.ParameterizedMessage;
import org.apache.logging.log4j.message.ParameterizedMessageFactory;
import org.apache.logging.log4j.message.SimpleMessage;
import org.apache.logging.log4j.message.SimpleMessageFactory;
import org.apache.logging.log4j.message.StringFormattedMessage;
import org.apache.logging.log4j.message.StringFormatterMessageFactory;

/**
 * log4j-api half of the differential parity suite: the message classes and factories mods pass to
 * LogManager.getLogger(name, factory). The bridge provides them; every line must match what the
 * real log4j-api jar (the version the game ships) prints on a JVM.
 */
public final class Log4jSuite {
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

	private static String m(final Message msg) {
		final Throwable t = msg.getThrowable();
		final Object[] ps = msg.getParameters();
		return msg.getClass().getSimpleName() + "|" + msg.getFormattedMessage() + "|" + msg.getFormat() + "|" + (ps == null ? "null" : String.valueOf(ps.length))
			+ "|" + (t == null ? "-" : t.getClass().getName());
	}

	public static List<String> run() {
		OUT.clear();
		c("l.param", () -> {
			p("l.param1", m(new ParameterizedMessage("a {} b {} c", 1, "x")));
			p("l.param2", m(new ParameterizedMessage("only {} here", "one", new IllegalStateException("t"))));
			p("l.param3", m(new ParameterizedMessage("esc \\{} and {}", "v")));
			p("l.param4", m(new ParameterizedMessage("{} {}", (Object[]) null)));
			p("l.param5", m(new ParameterizedMessage("arr {}", (Object) new int[] {1, 2})));
			p("l.param6", m(new ParameterizedMessage("missing {} {}", "a")));
			p("l.param7", m(new ParameterizedMessage("nul {}", (Object) null)));
			p("l.param8", m(new ParameterizedMessage("t {}", new RuntimeException("only"))));
			p("l.esc1", m(new ParameterizedMessage("a\\\\b {}", 1)));
			p("l.esc2", m(new ParameterizedMessage("x \\\\{}", 2)));
			p("l.esc3", m(new ParameterizedMessage("q\\", 3)));
			p("l.esc4", m(new ParameterizedMessage("\\a{}", 4)));
			p("l.esc5", m(new ParameterizedMessage("\\\\\\{} {}", 5, 6)));
			p("l.nested", m(new ParameterizedMessage("n {} {}", new Object[] {new Object[] {1, "s", null}, java.util.Arrays.asList(new int[] {7}, "z")})));
			p("l.map", m(new ParameterizedMessage("mp {}", new java.util.TreeMap<>(java.util.Map.of("k", new long[] {3L})))));
			p("l.dbl", m(new ParameterizedMessage("d {} {} {} {}", 1.5f, 2.0d, 'c', (byte) 7)));
			p("l.param9", new ParameterizedMessage("x {}", 1).equals(new ParameterizedMessage("x {}", 1)) + " " + new ParameterizedMessage("s {}", 9));
		});
		c("l.simple", () -> p("l.simple", m(new SimpleMessage("plain {} %s")) + " " + new SimpleMessage("ts") + " " + m(new SimpleMessage((String) null))));
		c("l.object", () -> p("l.object", m(new ObjectMessage(List.of(1, 2))) + " " + m(new ObjectMessage(null)) + " " + new ObjectMessage("o")));
		c("l.strfmt", () -> {
			p("l.strfmt1", m(new StringFormattedMessage("n=%d s=%s", 5, "q")));
			p("l.strfmt2", m(new StringFormattedMessage("bad %d", "notnum")));
			p("l.strfmt3", m(new StringFormattedMessage("thr %s", "a", new IllegalArgumentException("ia"))));
		});
		c("l.msgfmt", () -> p("l.msgfmt", m(new MessageFormatMessage("v={0} w={1}", "a", 3))));
		c("l.formatted", () -> {
			p("l.fmt1", m(new FormattedMessage("x={0} y={1}", "a", 2)));
			p("l.fmt2", m(new FormattedMessage("n=%d", 7)));
			p("l.fmt3", m(new FormattedMessage("p={} q={}", "A", "B")));
			p("l.fmt4", m(new FormattedMessage("none", "z")));
			p("l.fmt5", m(new FormattedMessage("pct 100%", "z")));
		});
		c("l.factories", () -> {
			final MessageFactory2 pf = ParameterizedMessageFactory.INSTANCE;
			p("l.pf", m(pf.newMessage("v={}", 3)) + " " + m(pf.newMessage("s")) + " " + m(pf.newMessage((Object) 42)) + " " + m(pf.newMessage((CharSequence) new StringBuilder("cs"))));
			final FormattedMessageFactory ff = new FormattedMessageFactory();
			p("l.ff", m(ff.newMessage("%s-%s", "a", "b")) + " " + m(ff.newMessage("{0}!", "w")) + " " + m(ff.newMessage("{}?", "u")) + " " + m(ff.newMessage("plain")));
			p("l.sf", m(StringFormatterMessageFactory.INSTANCE.newMessage("%05d", 42)));
			p("l.simplef", m(SimpleMessageFactory.INSTANCE.newMessage("raw {}", 1)));
			final MessageFactory mf = ff;
			p("l.mfObj", m(mf.newMessage((Object) "obj")));
		});
		c("l.custom", () -> {
			final AbstractMessageFactory custom = new AbstractMessageFactory() {
				@Override
				public Message newMessage(final String message, final Object... params) {
					return new ParameterizedMessage("[mod] " + message, params);
				}
			};
			p("l.custom", m(custom.newMessage("hi {}", "there")) + " " + m(custom.newMessage("solo")) + " " + m(custom.newMessage("two {} {}", 1, 2)) + " " + m(custom.newMessage((Object) "obj")));
		});
		return new ArrayList<>(OUT);
	}

	public static void main(final String[] args) {
		for (String line : run()) System.out.println(line);
	}
}
