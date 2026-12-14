// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.util.Arrays;

/** What a mod class brings: the numbers of the engine methods it replaces and of the interfaces it implements. */
public final class WebPeerClass {
	/** What getClass answers for objects of this class; made when first asked for. */
	Class<?> cls;
	private int[] slots;
	private int mask;
	private int used;

	WebPeerClass(int expected) {
		int size = 8;
		while (size < expected * 2) {
			size <<= 1;
		}
		slots = new int[size];
		Arrays.fill(slots, -1);
		mask = size - 1;
	}

	/** Interfaces share the set with methods, as numbers below -1. */
	static int ofInterface(int cls) {
		return -2 - cls;
	}

	public boolean has(int id) {
		int[] table = slots;
		for (int at = id * 0x9E3779B1 >>> 7 & mask;; at = at + 1 & mask) {
			int found = table[at];
			if (found == id) {
				return true;
			}
			if (found == -1) {
				return false;
			}
		}
	}

	void add(int id) {
		if (has(id)) {
			return;
		}
		if ((used + 1) * 2 > slots.length) {
			int[] old = slots;
			slots = new int[old.length * 2];
			Arrays.fill(slots, -1);
			mask = slots.length - 1;
			used = 0;
			for (int value : old) {
				if (value != -1) {
					add(value);
				}
			}
		}
		int at = id * 0x9E3779B1 >>> 7 & mask;
		while (slots[at] != -1) {
			at = at + 1 & mask;
		}
		slots[at] = id;
		used++;
	}
}
