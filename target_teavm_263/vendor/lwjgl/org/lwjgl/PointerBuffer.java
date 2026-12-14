// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl;

import java.nio.Buffer;
import java.nio.ByteBuffer;
import java.nio.LongBuffer;

import org.lwjgl.system.CustomBuffer;
import org.lwjgl.system.MemoryUtil;
import org.lwjgl.system.Pointer;

public final class PointerBuffer extends CustomBuffer {
	private final LongBuffer buffer;

	public PointerBuffer(LongBuffer buffer) {
		this.buffer = buffer;
	}

	public long get() {
		return buffer.get();
	}

	public long get(int index) {
		return buffer.get(index);
	}

	public PointerBuffer put(long value) {
		buffer.put(value);
		return this;
	}

	public PointerBuffer put(ByteBuffer value) {
		return put(MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(int index, long value) {
		buffer.put(index, value);
		return this;
	}

	public int capacity() {
		return buffer.capacity();
	}

	public int limit() {
		return buffer.limit();
	}

	public int remaining() {
		return buffer.remaining();
	}

	public int position() {
		return buffer.position();
	}

	public PointerBuffer position(int newPosition) {
		((Buffer) buffer).position(newPosition);
		return this;
	}

	public long address() {
		return MemoryUtil.memAddress(buffer);
	}

	public long address0() {
		return address() - (long) buffer.position() * Long.BYTES;
	}

	// What follows the game does not use. Mods do.

	public static PointerBuffer allocateDirect(int capacity) {
		return MemoryUtil.memCallocPointer(capacity);
	}

	public static PointerBuffer create(long address, int capacity) {
		return MemoryUtil.memPointerBuffer(address, capacity);
	}

	public static PointerBuffer create(ByteBuffer source) {
		return MemoryUtil.memPointerBuffer(MemoryUtil.memAddress(source), source.remaining() / Long.BYTES);
	}

	public int sizeof() {
		return Long.BYTES;
	}

	public boolean hasRemaining() {
		return buffer.hasRemaining();
	}

	public PointerBuffer limit(int newLimit) {
		((Buffer) buffer).limit(newLimit);
		return this;
	}

	public PointerBuffer clear() {
		((Buffer) buffer).clear();
		return this;
	}

	public PointerBuffer flip() {
		((Buffer) buffer).flip();
		return this;
	}

	public PointerBuffer rewind() {
		((Buffer) buffer).rewind();
		return this;
	}

	public void free() {
		MemoryUtil.nmemFree(address0());
	}

	public PointerBuffer put(Pointer value) {
		return put(value.address());
	}

	public PointerBuffer put(int index, Pointer value) {
		return put(index, value.address());
	}

	public PointerBuffer put(int index, ByteBuffer value) {
		return put(index, MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(java.nio.IntBuffer value) {
		return put(MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(int index, java.nio.IntBuffer value) {
		return put(index, MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(java.nio.FloatBuffer value) {
		return put(MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(int index, java.nio.FloatBuffer value) {
		return put(index, MemoryUtil.memAddress(value));
	}

	public PointerBuffer put(long[] values) {
		buffer.put(values);
		return this;
	}

	public PointerBuffer get(long[] values) {
		buffer.get(values);
		return this;
	}

	public ByteBuffer getByteBuffer(int size) {
		return MemoryUtil.memByteBuffer(get(), size);
	}

	public ByteBuffer getByteBuffer(int index, int size) {
		return MemoryUtil.memByteBuffer(get(index), size);
	}

	public java.nio.IntBuffer getIntBuffer(int size) {
		return MemoryUtil.memIntBuffer(get(), size);
	}

	public java.nio.IntBuffer getIntBuffer(int index, int size) {
		return MemoryUtil.memIntBuffer(get(index), size);
	}

	public java.nio.FloatBuffer getFloatBuffer(int size) {
		return MemoryUtil.memFloatBuffer(get(), size);
	}

	public java.nio.FloatBuffer getFloatBuffer(int index, int size) {
		return MemoryUtil.memFloatBuffer(get(index), size);
	}

	public PointerBuffer getPointerBuffer(int size) {
		return MemoryUtil.memPointerBuffer(get(), size);
	}

	public PointerBuffer getPointerBuffer(int index, int size) {
		return MemoryUtil.memPointerBuffer(get(index), size);
	}

	public String getStringASCII() {
		return MemoryUtil.memASCII(get());
	}

	public String getStringASCII(int index) {
		return MemoryUtil.memASCII(get(index));
	}

	public String getStringUTF8() {
		return MemoryUtil.memUTF8(get());
	}

	public String getStringUTF8(int index) {
		return MemoryUtil.memUTF8(get(index));
	}

	public String getStringUTF16() {
		return MemoryUtil.memUTF16(get());
	}

	public String getStringUTF16(int index) {
		return MemoryUtil.memUTF16(get(index));
	}
}
