// minecraft-web by chiikabu (https://github.com/chiikabu)

package com.viaversion.viaversion.util;

import io.netty.buffer.ByteBuf;
import io.netty.channel.ChannelHandler;
import io.netty.channel.ChannelHandlerContext;
import io.netty.channel.ChannelPipeline;
import io.netty.handler.codec.ByteToMessageDecoder;
import io.netty.handler.codec.MessageToByteEncoder;
import io.netty.handler.codec.MessageToMessageDecoder;
import java.util.ArrayList;
import java.util.List;

/**
 * TeaVM-compatible reflection-free replacement for ViaVersion's {@code PipelineUtil}.
 */
public final class PipelineUtil {
	public static List<Object> callDecode(
		final ByteToMessageDecoder decoder,
		final ChannelHandlerContext ctx,
		final Object input
	) throws Exception {
		List<Object> output = new ArrayList<>();
		decoder.callDecodeDirectly(ctx, (ByteBuf)input, output);
		return output;
	}

	public static void callEncode(
		final MessageToByteEncoder<?> encoder,
		final ChannelHandlerContext ctx,
		final Object msg,
		final ByteBuf output
	) throws Exception {
		encoder.callEncodeDirectly(ctx, msg, output);
	}

	public static List<Object> callDecode(
		final MessageToMessageDecoder<?> decoder,
		final ChannelHandlerContext ctx,
		final Object msg
	) throws Exception {
		List<Object> output = new ArrayList<>();
		decoder.callDecodeDirectly(ctx, msg, output);
		return output;
	}

	public static boolean containsCause(Throwable t, final Class<?> cause) {
		while (t != null) {
			if (cause.isAssignableFrom(t.getClass())) {
				return true;
			}
			t = t.getCause();
		}
		return false;
	}

	@SuppressWarnings("unchecked")
	public static <T> T getCause(Throwable t, final Class<T> cause) {
		while (t != null) {
			if (cause.isAssignableFrom(t.getClass())) {
				return (T)t;
			}
			t = t.getCause();
		}
		return null;
	}

	public static ChannelHandlerContext getContextBefore(final String name, final ChannelPipeline pipeline) {
		boolean mark = false;
		for (String s : pipeline.names()) {
			if (mark) {
				ChannelHandler handler = pipeline.get(s);
				return handler != null ? pipeline.context(handler) : pipeline.context(s);
			}
			if (s.equalsIgnoreCase(name)) {
				mark = true;
			}
		}
		return null;
	}

	public static ChannelHandlerContext getPreviousContext(final String name, final ChannelPipeline pipeline) {
		String previous = null;
		for (String entry : pipeline.toMap().keySet()) {
			if (entry.equals(name)) {
				return previous != null ? pipeline.context(previous) : null;
			}
			previous = entry;
		}
		return null;
	}
}
