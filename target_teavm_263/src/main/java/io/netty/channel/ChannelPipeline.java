// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.channel;

import java.util.Iterator;
import java.util.List;
import java.util.Map;

public interface ChannelPipeline extends Iterable<Map.Entry<String, ChannelHandler>> {
	Channel channel();

	ChannelPipeline addFirst(String name, ChannelHandler handler);

	ChannelPipeline addLast(String name, ChannelHandler handler);

	ChannelPipeline addLast(ChannelHandler... handlers);

	ChannelPipeline addBefore(String baseName, String name, ChannelHandler handler);

	ChannelPipeline addAfter(String baseName, String name, ChannelHandler handler);

	ChannelHandler get(String name);

	<T extends ChannelHandler> T get(Class<T> handlerType);

	ChannelHandler remove(String name);

	ChannelPipeline remove(ChannelHandler handler);

	ChannelHandler replace(String oldName, String newName, ChannelHandler newHandler);

	ChannelHandlerContext context(String name);

	ChannelHandlerContext context(ChannelHandler handler);

	ChannelHandlerContext context(Class<? extends ChannelHandler> handlerType);

	ChannelHandlerContext firstContext();

	ChannelHandlerContext lastContext();

	ChannelHandler first();

	ChannelHandler last();

	ChannelHandler removeFirst();

	ChannelHandler removeLast();

	List<String> names();

	Map<String, ChannelHandler> toMap();

	@Override
	default Iterator<Map.Entry<String, ChannelHandler>> iterator() {
		return this.toMap().entrySet().iterator();
	}

	ChannelPipeline fireUserEventTriggered(Object event);

	default ChannelFuture close() {
		return this.channel().close();
	}

	default ChannelFuture write(final Object msg) {
		return this.write(msg, this.channel().newPromise());
	}

	default ChannelFuture writeAndFlush(final Object msg) {
		return this.writeAndFlush(msg, this.channel().newPromise());
	}

	default ChannelPromise newPromise() {
		return this.channel().newPromise();
	}

	ChannelPipeline fireChannelActive();

	ChannelPipeline fireChannelInactive();

	ChannelPipeline fireChannelRead(Object msg);

	ChannelPipeline fireExceptionCaught(Throwable cause);

	ChannelPipeline read();

	ChannelPipeline flush();

	ChannelFuture write(Object msg, ChannelPromise promise);

	ChannelFuture writeAndFlush(Object msg, ChannelPromise promise);
}
