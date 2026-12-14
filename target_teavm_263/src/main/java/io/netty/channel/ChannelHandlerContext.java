// minecraft-web by chiikabu (https://github.com/chiikabu)

package io.netty.channel;

import io.netty.buffer.ByteBufAllocator;
import io.netty.util.Attribute;
import io.netty.util.AttributeKey;
import io.netty.util.AttributeMap;

public interface ChannelHandlerContext extends AttributeMap {
	@Override
	<T> Attribute<T> attr(AttributeKey<T> key);

	@Override
	<T> boolean hasAttr(AttributeKey<T> key);

	Channel channel();

	ChannelPipeline pipeline();

	String name();

	ChannelHandler handler();

	boolean isRemoved();

	ChannelHandlerContext fireUserEventTriggered(Object event);

	ByteBufAllocator alloc();

	ChannelHandlerContext fireChannelRead(Object msg);

	ChannelHandlerContext fireChannelActive();

	ChannelHandlerContext fireChannelInactive();

	ChannelHandlerContext fireExceptionCaught(Throwable cause);

	ChannelHandlerContext read();

	ChannelHandlerContext flush();

	ChannelPromise newPromise();

	ChannelPromise voidPromise();

	ChannelFuture write(Object msg);

	ChannelFuture write(Object msg, ChannelPromise promise);

	ChannelFuture writeAndFlush(Object msg);

	ChannelFuture writeAndFlush(Object msg, ChannelPromise promise);

	ChannelFuture close();
}
