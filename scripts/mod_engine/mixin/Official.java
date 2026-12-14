// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Handle;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.AnnotationNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FieldInsnNode;
import org.objectweb.asm.tree.FieldNode;
import org.objectweb.asm.tree.IincInsnNode;
import org.objectweb.asm.tree.InsnList;
import org.objectweb.asm.tree.InvokeDynamicInsnNode;
import org.objectweb.asm.tree.JumpInsnNode;
import org.objectweb.asm.tree.LabelNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.VarInsnNode;
import org.objectweb.asm.tree.analysis.Analyzer;
import org.objectweb.asm.tree.analysis.AnalyzerException;
import org.objectweb.asm.tree.analysis.BasicInterpreter;
import org.objectweb.asm.tree.analysis.BasicValue;
import org.objectweb.asm.tree.analysis.Frame;
import org.spongepowered.asm.mixin.extensibility.IMixinInfo;
import org.spongepowered.asm.mixin.injection.selectors.ElementNode;
import org.spongepowered.asm.mixin.injection.selectors.ITargetSelector;
import org.spongepowered.asm.mixin.injection.selectors.TargetSelector;
import org.spongepowered.asm.mixin.injection.struct.MemberInfo;

/**
 * Mojang's bodies for methods this port changed. Mixins normally see the port's, so that nothing of the port is lost;
 * one that looks for a place only Mojang's body has gets that body back, in the methods it names.
 */
final class Official {
	private final byte[] port;
	private final ClassNode theirs = new ClassNode();
	private final Map<String, MethodNode> methods = new LinkedHashMap<>();
	private final List<String> changed;
	/** The method whose body makes a lambda, directly or through another lambda. */
	private final Map<String, String> makers = new HashMap<>();
	private final Map<IMixinInfo, Set<String>> back = new IdentityHashMap<>();
	private final Map<IMixinInfo, Set<String>> collisions = new IdentityHashMap<>();

	private Official(byte[] port, byte[] official, String[] changed) {
		this.port = port;
		this.changed = Arrays.asList(changed);
		new ClassReader(official).accept(theirs, ClassReader.EXPAND_FRAMES);
		for (MethodNode method : theirs.methods) {
			methods.put(method.name + method.desc, method);
		}
		for (MethodNode method : theirs.methods) {
			if (!method.name.startsWith("lambda$")) {
				made(method, method.name + method.desc);
			}
		}
	}

	/** Null for a class the port left as it was. */
	static Official of(String name, byte[] port) {
		String internal = name.replace('.', '/');
		byte[] official = WebMixin.host.officialBytes(internal);
		String[] changed = official == null ? null : WebMixin.host.changed(internal);
		return changed == null ? null : new Official(port, official, changed);
	}

	private void made(MethodNode method, String maker) {
		for (Handle handle : lambdas(method)) {
			String key = handle.getName() + handle.getDesc();
			if (methods.containsKey(key) && makers.putIfAbsent(key, maker) == null) {
				made(methods.get(key), maker);
			}
		}
	}

	private List<Handle> lambdas(MethodNode method) {
		List<Handle> result = new ArrayList<>();
		for (AbstractInsnNode insn : method.instructions) {
			if (insn instanceof InvokeDynamicInsnNode dynamic) {
				for (Object argument : dynamic.bsmArgs) {
					if (argument instanceof Handle handle && handle.getOwner().equals(theirs.name) && handle.getName().startsWith("lambda$")) {
						result.add(handle);
					}
				}
			}
		}
		return result;
	}

	/** The class with the bodies this mixin asks for too; null when it has them already or names none the port changed. */
	byte[] with(IMixinInfo mixin, Throwable error) {
		Set<String> had = back.computeIfAbsent(mixin, key -> new LinkedHashSet<>());
		StringBuilder text = new StringBuilder();
		for (Throwable cause = error; cause != null; cause = cause.getCause()) {
			text.append(cause.getMessage()).append('\n');
		}
		ClassNode node = mixin.getClassNode(ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
		// A mod implementing an inherited method is not overwriting a declared
		// method in the original target. The port may have supplied an override.
		// Show Mixin the original declaration set for this exact collision only.
		if (text.indexOf("cannot overwrite method") >= 0 && text.indexOf("@Overwrite is required") >= 0) {
			ClassNode ported = new ClassNode();
			new ClassReader(port).accept(ported, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
			for (MethodNode method : node.methods) {
				String key = method.name + method.desc;
				if (method.name.startsWith("<") || methods.containsKey(key) || text.indexOf(key + " in ") < 0
						|| (method.access & (Opcodes.ACC_STATIC | Opcodes.ACC_PRIVATE | Opcodes.ACC_ABSTRACT)) != 0) continue;
				for (MethodNode member : ported.methods) {
					if (key.equals(member.name + member.desc)
							&& (member.access & (Opcodes.ACC_STATIC | Opcodes.ACC_PRIVATE | Opcodes.ACC_NATIVE)) == 0
							&& collisions.computeIfAbsent(mixin, ignored -> new LinkedHashSet<>()).add(key)) {
						return build();
					}
				}
			}
		}
		return had.addAll(named(node, text.toString())) || had.addAll(named(node, null)) ? build() : null;
	}

	/** The class without the bodies only this mixin asked for. */
	byte[] without(IMixinInfo mixin) {
		Set<String> had = back.remove(mixin);
		return collisions.remove(mixin) != null || had != null && !had.isEmpty() ? build() : null;
	}

	/** Every method that has Mojang's body now. */
	Set<String> all() {
		Set<String> result = new LinkedHashSet<>();
		back.values().forEach(result::addAll);
		return result;
	}

	/** The same with the lambdas their bodies make; after a space the method a lambda belongs to. */
	String[] bodies() {
		Set<String> result = all();
		List<String> lambdas = new ArrayList<>();
		makers.forEach((lambda, maker) -> {
			if (result.contains(maker)) {
				lambdas.add(lambda + " " + maker);
			}
		});
		result.addAll(lambdas);
		return result.toArray(String[]::new);
	}

	/** The changed methods a mixin's handlers aim at: those of the handlers an error is about, or of all of them. */
	private Set<String> named(ClassNode mixin, String error) {
		Set<String> result = new LinkedHashSet<>();
		for (MethodNode handler : mixin.methods) {
			if (error != null && !error.contains(handler.name + "(") && !error.contains(" " + handler.name + " ")) {
				continue;
			}
			for (List<AnnotationNode> annotations : Arrays.asList(handler.visibleAnnotations, handler.invisibleAnnotations)) {
				if (annotations != null) {
					annotations.forEach(annotation -> targets(annotation, result));
				}
			}
		}
		return result;
	}

	/** MixinExtras puts annotations inside others of its own when a handler takes local variables. */
	private void targets(AnnotationNode annotation, Set<String> into) {
		for (int i = 0; annotation.values != null && i < annotation.values.size(); i += 2) {
			Object value = annotation.values.get(i + 1);
			for (Object item : value instanceof List<?> list ? list : List.of(value)) {
				if (item instanceof AnnotationNode inner) {
					targets(inner, into);
				} else if (item instanceof String selector && annotation.values.get(i).equals("method")) {
					match(selector, into);
				}
			}
		}
	}

	private void match(String selector, Set<String> into) {
		// A selector is a name with or without owner and descriptor, or a pattern between slashes.
		ITargetSelector member;
		try {
			member = TargetSelector.parse(selector, null);
		} catch (RuntimeException e) {
			return;
		}
		for (Map.Entry<String, MethodNode> entry : methods.entrySet()) {
			String key = entry.getKey();
			int at = key.indexOf('(');
			boolean fits;
			try {
				fits = member instanceof MemberInfo info ? info.matches(null, key.substring(0, at), key.substring(at)).isMatch()
						: member.match(ElementNode.of(theirs, entry.getValue())).isMatch();
			} catch (RuntimeException e) {
				return;
			}
			if (fits) {
				String method = makers.getOrDefault(key, key);
				if (changed.contains(method)) {
					into.add(method);
				}
			}
		}
	}

	private byte[] build() {
		ClassNode node = new ClassNode();
		new ClassReader(port).accept(node, ClassReader.EXPAND_FRAMES);
		for (Set<String> keys : collisions.values()) {
			node.methods.removeIf(method -> keys.contains(method.name + method.desc));
		}
		Set<String> added = new HashSet<>();
		node.fields.forEach(field -> added.add(field.name + field.desc));
		for (FieldNode field : theirs.fields) {
			added.remove(field.name + field.desc);
		}
		for (String key : all()) {
			MethodNode mine = copy(methods.get(key)), ours = put(node, mine);
			makers.forEach((lambda, maker) -> {
				if (maker.equals(key)) {
					put(node, copy(methods.get(lambda)));
				}
			});
			if (mine.name.startsWith("<") && ours != null && !added.isEmpty()) {
				initialize(node.name, ours, mine, added);
			} else if (ours != null && !mine.name.startsWith("<")) {
				keepPortEpilogue(node.name, ours, mine, added);
			}
		}
		ClassWriter writer = new ClassWriter(0);
		node.accept(writer);
		return writer.toByteArray();
	}

	/**
	 * Restoring the bytecode an injector expects must not discard independent setup the
	 * port appended, e.g. registering browser controls. Only move complete, unconditional
	 * statements. They have to use the receiver or constants, involve a port member and
	 * leave an empty stack. Never copy a branch, a lambda or a local from another body.
	 */
	private void keepPortEpilogue(String owner, MethodNode port, MethodNode mine, Set<String> added) {
		if (!mine.desc.endsWith(")V") || (mine.access & Opcodes.ACC_STATIC) != 0
				|| !port.tryCatchBlocks.isEmpty() || !mine.tryCatchBlocks.isEmpty()) {
			return;
		}
		AbstractInsnNode end = singleReturn(mine);
		if (end == null || singleReturn(port) == null) {
			return;
		}
		AbstractInsnNode[] insns = port.instructions.toArray();
		int last = insns.length - 1;
		while (last >= 0 && insns[last].getOpcode() < 0) last--;
		if (last <= 0 || insns[last].getOpcode() != Opcodes.RETURN) return;
		Set<LabelNode> targets = new HashSet<>();
		for (AbstractInsnNode insn : insns) {
			if (insn instanceof JumpInsnNode jump) targets.add(jump.label);
			if (insn instanceof org.objectweb.asm.tree.TableSwitchInsnNode
					|| insn instanceof org.objectweb.asm.tree.LookupSwitchInsnNode) return;
		}
		Frame<BasicValue>[] frames;
		try {
			frames = new Analyzer<>(new BasicInterpreter()).analyze(owner, port);
		} catch (AnalyzerException e) {
			return;
		}
		int start = last;
		boolean extension = false;
		for (int i = last - 1; i >= 0; i--) {
			AbstractInsnNode insn = insns[i];
			if (targets.contains(insn)) break;
			if (insn.getOpcode() < 0) continue;
			if (frames[i] == null || insn instanceof JumpInsnNode || insn instanceof InvokeDynamicInsnNode
					|| insn instanceof IincInsnNode || insn instanceof VarInsnNode local
					&& (local.var != 0 || local.getOpcode() != Opcodes.ALOAD)) break;
			if (insn instanceof MethodInsnNode call) {
				extension |= call.owner.startsWith("net/minecraft/client/web/")
						|| call.owner.equals(owner) && !methods.containsKey(call.name + call.desc);
			}
			if (insn instanceof FieldInsnNode field && field.owner.equals(owner)) {
				extension |= added.contains(field.name + field.desc);
			}
			if (frames[i].getStackSize() == 0) {
				if (!extension) break;
				start = i;
				extension = false;
			}
		}
		if (start == last) return;
		for (int i = start; i < last; i++) {
			if (insns[i].getOpcode() >= 0) mine.instructions.insertBefore(end, insns[i].clone(Map.of()));
		}
		mine.maxStack = Math.max(mine.maxStack, port.maxStack);
	}

	private static AbstractInsnNode singleReturn(MethodNode method) {
		AbstractInsnNode result = null;
		for (AbstractInsnNode insn : method.instructions) {
			if (insn.getOpcode() == Opcodes.RETURN) {
				if (result != null) return null;
				result = insn;
			}
		}
		return result;
	}

	private static MethodNode copy(MethodNode method) {
		MethodNode result = new MethodNode(Opcodes.ASM9, method.access, method.name, method.desc, method.signature, method.exceptions.toArray(String[]::new));
		method.accept(result);
		return result;
	}

	/** Puts a method in the place of the one of that name, which is returned. */
	private static MethodNode put(ClassNode node, MethodNode method) {
		for (int i = 0; i < node.methods.size(); i++) {
			MethodNode old = node.methods.get(i);
			if (old.name.equals(method.name) && old.desc.equals(method.desc)) {
				method.access = old.access;
				node.methods.set(i, method);
				return old;
			}
		}
		node.methods.add(method);
		return null;
	}

	/** Mojang's constructor knows nothing of the fields the port added: gives them the values they are declared with. */
	private static void initialize(String owner, MethodNode port, MethodNode mine, Set<String> added) {
		boolean statics = mine.name.equals("<clinit>");
		AbstractInsnNode above = statics ? null : superCall(owner, mine);
		if (!statics && above == null) {
			return;
		}
		Frame<BasicValue>[] frames;
		try {
			frames = new Analyzer<>(new BasicInterpreter()).analyze(owner, port);
		} catch (AnalyzerException e) {
			throw new IllegalStateException(owner + "." + port.name + port.desc, e);
		}
		InsnList early = new InsnList(), late = new InsnList();
		AbstractInsnNode[] insns = port.instructions.toArray();
		Set<String> done = new HashSet<>();
		for (int i = 0, start = 0; i < insns.length; i++) {
			if (insns[i].getOpcode() >= 0 && frames[i] != null && frames[i].getStackSize() == 0) {
				start = i;
			}
			if (insns[i] instanceof FieldInsnNode put && put.getOpcode() == (statics ? Opcodes.PUTSTATIC : Opcodes.PUTFIELD)
					&& put.owner.equals(owner) && added.contains(put.name + put.desc) && done.add(put.name + put.desc)) {
				int how = value(owner, insns, start, i, statics, added);
				if (how == 0) {
					WebMixin.host.log(2, "No value for " + owner + "." + put.name + " when " + mine.name + mine.desc + " is Mojang's", null);
					continue;
				}
				Map<LabelNode, LabelNode> labels = new HashMap<>();
				for (int j = start; j <= i; j++) {
					if (insns[j] instanceof LabelNode label) {
						labels.put(label, new LabelNode());
					}
				}
				for (int j = start; j <= i; j++) {
					if (insns[j].getType() != AbstractInsnNode.LINE) {
						(how == 1 ? early : late).add(insns[j].clone(labels));
					}
				}
			}
		}
		for (AbstractInsnNode insn : mine.instructions.toArray()) {
			if (insn.getOpcode() == Opcodes.RETURN && late.size() > 0) {
				Map<LabelNode, LabelNode> labels = new HashMap<>();
				InsnList again = new InsnList();
				for (AbstractInsnNode item : late) {
					if (item instanceof LabelNode label) {
						labels.put(label, new LabelNode());
					}
				}
				for (AbstractInsnNode item : late) {
					again.add(item.clone(labels));
				}
				mine.instructions.insertBefore(insn, again);
			}
		}
		if (above != null) {
			mine.instructions.insert(above, early);
		} else {
			mine.instructions.insert(early);
		}
		mine.maxStack = Math.max(mine.maxStack, port.maxStack);
		mine.maxLocals = Math.max(mine.maxLocals, port.maxLocals);
	}

	/** Whether a statement can move: 0 no, 1 to the start, 2 only to the end because it reads what Mojang's part sets. */
	private static int value(String owner, AbstractInsnNode[] insns, int start, int end, boolean statics, Set<String> added) {
		int result = 1;
		for (int i = start; i < end; i++) {
			AbstractInsnNode insn = insns[i];
			if (insn instanceof VarInsnNode local && (statics || local.var != 0 || local.getOpcode() != Opcodes.ALOAD) || insn instanceof IincInsnNode
					|| insn instanceof JumpInsnNode jump && !Arrays.asList(insns).subList(start, end).contains(jump.label)) {
				return 0;
			}
			if (insn instanceof FieldInsnNode field && field.owner.equals(owner) && !added.contains(field.name + field.desc)
					|| insn instanceof MethodInsnNode call && call.owner.equals(owner) && (statics || call.getOpcode() != Opcodes.INVOKESTATIC)) {
				result = 2;
			}
		}
		return result;
	}

	/** The call of the parent's constructor; null in a constructor that calls another one of its own class. */
	private static AbstractInsnNode superCall(String owner, MethodNode constructor) {
		int made = 0;
		for (AbstractInsnNode insn : constructor.instructions) {
			if (insn.getOpcode() == Opcodes.NEW) {
				made++;
			} else if (insn instanceof MethodInsnNode call && call.getOpcode() == Opcodes.INVOKESPECIAL && call.name.equals("<init>") && made-- == 0) {
				return call.owner.equals(owner) ? null : call;
			}
		}
		return null;
	}
}
