// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.InsnList;
import org.objectweb.asm.tree.MethodNode;

/** Which instructions of a class the mixins kept, put in and took out. */
final class Edits {
	private final List<MethodNode> methods;
	private final List<String> keys = new ArrayList<>();
	private final List<AbstractInsnNode[]> bodies = new ArrayList<>();

	Edits(ClassNode node) {
		methods = new ArrayList<>(node.methods);
		for (MethodNode method : methods) {
			keys.add(method.name + method.desc);
			bodies.add(instructions(method));
		}
	}

	/** The instructions without labels, frames and line numbers. */
	static AbstractInsnNode[] instructions(MethodNode method) {
		InsnList list = method.instructions;
		int count = 0;
		for (AbstractInsnNode insn = list.getFirst(); insn != null; insn = insn.getNext()) {
			if (insn.getOpcode() >= 0) {
				count++;
			}
		}
		AbstractInsnNode[] result = new AbstractInsnNode[count];
		count = 0;
		for (AbstractInsnNode insn = list.getFirst(); insn != null; insn = insn.getNext()) {
			if (insn.getOpcode() >= 0) {
				result[count++] = insn;
			}
		}
		return result;
	}

	/**
	 * Three strings for every method that is not as it was: its name and descriptor, those of the method its old
	 * instructions come from or null, and what happened to them in order: =n kept, +n put in, -n taken out. The last
	 * is null when the old instructions are not in their old order.
	 */
	String[] of(ClassNode node) {
		Map<MethodNode, Integer> known = new IdentityHashMap<>();
		for (int i = 0; i < methods.size(); i++) {
			known.put(methods.get(i), i);
		}
		List<MethodNode> changed = new ArrayList<>();
		List<AbstractInsnNode[]> now = new ArrayList<>();
		Map<AbstractInsnNode, int[]> places = new IdentityHashMap<>();
		for (MethodNode method : node.methods) {
			Integer index = known.remove(method);
			AbstractInsnNode[] before = index == null ? null : bodies.get(index);
			if (before != null && same(before, method.instructions)) {
				continue;
			}
			AbstractInsnNode[] insns = instructions(method);
			if (index != null) {
				if (CallbackOptimizer.fold(node, method, before, insns, keys)) {
					continue;
				}
				remember(places, index);
			}
			changed.add(method);
			now.add(insns);
		}
		for (int index : known.values()) {
			remember(places, index);
		}
		String[] result = new String[changed.size() * 3];
		for (int i = 0; i < changed.size(); i++) {
			describe(changed.get(i), now.get(i), places, result, i * 3);
		}
		return result;
	}

	// Compare the same sequence as instructions(), without allocating a second
	// snapshot for every untouched method. A moved or replaced node still counts.
	private static boolean same(AbstractInsnNode[] before, InsnList list) {
		int i = 0;
		for (AbstractInsnNode insn = list.getFirst(); insn != null; insn = insn.getNext()) {
			if (insn.getOpcode() >= 0 && (i == before.length || before[i++] != insn)) {
				return false;
			}
		}
		return i == before.length;
	}

	private void remember(Map<AbstractInsnNode, int[]> places, int method) {
		AbstractInsnNode[] insns = bodies.get(method);
		for (int i = 0; i < insns.length; i++) {
			places.put(insns[i], new int[] { method, i });
		}
	}

	private void describe(MethodNode method, AbstractInsnNode[] insns, Map<AbstractInsnNode, int[]> places, String[] result, int at) {
		StringBuilder text = new StringBuilder();
		int origin = -1, next = 0, run = 0;
		char kind = 0;
		boolean ordered = true;
		for (AbstractInsnNode insn : insns) {
			int[] place = places.get(insn);
			char now = '+';
			if (place != null) {
				if (origin < 0) {
					origin = place[0];
				}
				if (place[0] != origin || place[1] < next) {
					ordered = false;
					break;
				}
				if (place[1] > next) {
					if (run > 0) {
						text.append(kind).append(run);
					}
					text.append('-').append(place[1] - next);
					run = 0;
				}
				next = place[1] + 1;
				now = '=';
			}
			if (now != kind && run > 0) {
				text.append(kind).append(run);
				run = 0;
			}
			kind = now;
			run++;
		}
		if (run > 0) {
			text.append(kind).append(run);
		}
		if (origin >= 0 && next < bodies.get(origin).length) {
			text.append('-').append(bodies.get(origin).length - next);
		}
		result[at] = method.name + method.desc;
		result[at + 1] = origin < 0 ? null : keys.get(origin);
		result[at + 2] = ordered ? text.toString() : null;
	}
}
