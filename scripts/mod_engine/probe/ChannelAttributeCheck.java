package org.webcraft.probe;

import io.netty.channel.Channel;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelInboundHandlerAdapter;
import io.netty.channel.local.LocalChannel;
import io.netty.util.Attribute;
import io.netty.util.AttributeKey;
import io.netty.util.AttributeMap;

/** Run unchanged against both the game libraries and the port. No channel is connected. */
@SuppressWarnings("deprecation")
public final class ChannelAttributeCheck {
    private static int checks;

    private static void check(boolean actual) {
        if (!actual) throw new AssertionError("Failed at " + (checks + 1));
        checks++;
    }

    private static void fails(Class<? extends RuntimeException> type, Runnable action) {
        try {
            action.run();
        } catch (RuntimeException ex) {
            check(type.isInstance(ex));
            return;
        }
        throw new AssertionError("Expected " + type);
    }

    private static ChannelHandlerContext add(Channel channel, String name) {
        channel.pipeline().addLast(name, new ChannelInboundHandlerAdapter());
        return channel.pipeline().context(name);
    }

    public static void main(String[] args) {
        Channel first = new LocalChannel(), other = new LocalChannel();
        ChannelHandlerContext a = add(first, "in"), b = add(first, "out"), c = add(other, "in");
        check(a != b && a.channel() == first && b.channel() == first && c.channel() == other);
        check(a instanceof AttributeMap);
        String name = "test:stage";
        check(!AttributeKey.exists(name));
        AttributeKey<Object> key = AttributeKey.newInstance(name);
        check(AttributeKey.exists(name));
        check(AttributeKey.valueOf(name) == key);
        fails(IllegalArgumentException.class, () -> AttributeKey.newInstance(name));
        fails(IllegalArgumentException.class, () -> AttributeKey.valueOf(""));
        fails(IllegalArgumentException.class, () -> AttributeKey.exists(""));
        fails(NullPointerException.class, () -> AttributeKey.newInstance(null));
        fails(NullPointerException.class, () -> AttributeKey.valueOf(ChannelAttributeCheck.class, null));
        AttributeKey<String> scoped = AttributeKey.valueOf(ChannelAttributeCheck.class, name);
        check(scoped.name().equals(ChannelAttributeCheck.class.getName()+"#"+name));
        check(scoped == AttributeKey.<String>valueOf(scoped.name()));
        fails(NullPointerException.class, () -> a.attr(null));
        fails(NullPointerException.class, () -> c.hasAttr(null));
        check(!a.hasAttr(key) && !first.hasAttr(key));
        Attribute<Object> attribute = a.attr(key);
        check(attribute != null && attribute.key() == key && attribute.get() == null);
        check(first.hasAttr(key) && b.hasAttr(key) && !c.hasAttr(key));
        check(attribute == b.attr(key) && attribute == first.attr(key));
        Object old = new String("ready"), update = new Object();
        attribute.set(old);
        check(first.attr(key).get() == old && b.attr(key).get() == old);
        check(c.attr(key).get() == null && c.attr(key) != attribute);
        c.attr(key).set(update);
        check(attribute.setIfAbsent(update) == old);
        check(!attribute.compareAndSet(new String("ready"), update));
        check(attribute.compareAndSet(old, update) && attribute.get() == update);
        check(b.attr(key).getAndSet(null) == update && a.hasAttr(key));
        check(attribute.setIfAbsent(old) == null && b.attr(key).get() == old);
        check(first.attr(key).getAndRemove() == old);
        check(!a.hasAttr(key) && !b.hasAttr(key) && attribute.get() == null);
        Attribute<Object> replacement = b.attr(key);
        check(replacement != attribute && replacement.get() == null);
        replacement.set(old);
        attribute.remove();
        check(a.attr(key) == replacement && first.attr(key).get() == old);
        replacement.remove();
        check(!a.hasAttr(key) && c.attr(key).get() == update);
        System.out.println("Channel attribute checks passed " + checks);
    }
}
