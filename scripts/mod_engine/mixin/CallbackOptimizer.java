// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import static org.objectweb.asm.Opcodes.*;

import java.util.List;
import org.objectweb.asm.Type;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.AnnotationNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.JumpInsnNode;
import org.objectweb.asm.tree.LdcInsnNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.TypeInsnNode;
import org.objectweb.asm.tree.VarInsnNode;

/**
 * Remove a fresh, unobservable callback allocation only after Mixin has
 * resolved, validated and applied all injections. An ordinary invocation
 * of the merged method is still possible and must keep the original code.
 */
final class CallbackOptimizer {
	private static final String CIR = "org/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable";
	private static final String LOADER = "net/fabricmc/loader/api/FabricLoader";
	private static final String MERGED = "Lorg/spongepowered/asm/mixin/transformer/meta/MixinMerged;";

	private CallbackOptimizer() {
	}

	// A static HEAD injection with no receiver, captured locals, exception
	// handlers or other instruction edits. The original suffix is immutable
	// here. No new jumps may enter the middle of this straight-line prefix.
	static boolean fold(ClassNode owner, MethodNode target, AbstractInsnNode[] original,
			AbstractInsnNode[] body, List<String> oldKeys) {
		int end = body.length - original.length;
		if (end < 15 || original.length == 0 || body[0].getOpcode() != NEW ||
				(target.access & ACC_STATIC) == 0 || (owner.access & ACC_INTERFACE) != 0 ||
				!target.tryCatchBlocks.isEmpty() || !oldKeys.contains(target.name + target.desc)) {
			return false;
		}
		Type result = Type.getReturnType(target.desc);
		if (result.getSort() != Type.OBJECT && result.getSort() != Type.ARRAY) return false;
		Type[] args = Type.getArgumentTypes(target.desc);
		if (end != 15 + args.length) return false;
		for (int i = 0; i < original.length; i++) {
			if (body[end + i] != original[i]) return false;
		}
		for (int i = 1; i < end; i++) {
			if (body[i - 1].getNext() != body[i]) return false;
		}
		if (!((TypeInsnNode)body[0]).desc.equals(CIR) || body[1].getOpcode() != DUP ||
				!(body[2] instanceof LdcInsnNode id && id.cst instanceof String) ||
				body[3].getOpcode() != ICONST_1 ||
				!call(body[4], INVOKESPECIAL, CIR, "<init>", "(Ljava/lang/String;Z)V", false) ||
				body[5].getOpcode() != ASTORE) return false;

		int scratch = ((VarInsnNode)body[5]).var;
		int at = 6, slot = 0;
		for (Type arg : args) {
			if (!load(body[at++], arg.getOpcode(ILOAD), slot)) return false;
			slot += arg.getSize();
		}
		if (slot != scratch || !load(body[at++], ALOAD, scratch)) return false;
		String descriptor = target.desc.substring(0, target.desc.indexOf(')')) + "L" + CIR + ";)V";
		if (!(body[at++] instanceof MethodInsnNode invoke) || invoke.getOpcode() != INVOKESTATIC ||
				invoke.itf || !invoke.owner.equals(owner.name) || !invoke.desc.equals(descriptor) ||
				oldKeys.contains(invoke.name + invoke.desc)) return false;

		if (!load(body[at++], ALOAD, scratch) ||
				!call(body[at++], INVOKEVIRTUAL, CIR, "isCancelled", "()Z", false) ||
				body[at].getOpcode() != IFEQ || next(((JumpInsnNode)body[at++]).label) != original[0] ||
				!load(body[at++], ALOAD, scratch) ||
				!call(body[at++], INVOKEVIRTUAL, CIR, "getReturnValue", "()Ljava/lang/Object;", false) ||
				body[at].getOpcode() != CHECKCAST || !((TypeInsnNode)body[at++]).desc.equals(result.getInternalName()) ||
				body[at].getOpcode() != ARETURN) return false;

		MethodNode handler = null;
		for (MethodNode candidate : owner.methods) {
			if (invoke.name.equals(candidate.name) && invoke.desc.equals(candidate.desc)) {
				if (handler != null) return false;
				handler = candidate;
			}
		}
		if (handler == null || !merged(handler)) return false;
		int mode = WebMixin.host.developmentMode();
		if ((mode != 0 && mode != 1) || !returnsImmediately(handler, mode)) return false;

		for (int i = 0; i < end; i++) target.instructions.remove(body[i]);
		WebMixin.host.log(1, "Folded side-effect-free callback " + owner.name + "." + invoke.name +
				" at " + target.name + target.desc + " with developmentMode=" + mode, null);
		return true;
	}

	private static boolean merged(MethodNode handler) {
		int mask = ACC_PRIVATE | ACC_STATIC | ACC_SYNCHRONIZED | ACC_NATIVE | ACC_ABSTRACT;
		if ((handler.access & mask) != (ACC_PRIVATE | ACC_STATIC) ||
				handler.visibleAnnotations == null || !handler.tryCatchBlocks.isEmpty()) return false;
		for (AnnotationNode annotation : handler.visibleAnnotations) {
			if (MERGED.equals(annotation.desc)) return true;
		}
		return false;
	}

	private static boolean load(AbstractInsnNode insn, int opcode, int slot) {
		return insn.getOpcode() == opcode && insn instanceof VarInsnNode var && var.var == slot;
	}

	private static boolean call(AbstractInsnNode insn, int opcode, String owner, String name,
			String desc, boolean itf) {
		return insn instanceof MethodInsnNode method && insn.getOpcode() == opcode && method.itf == itf &&
				method.owner.equals(owner) && method.name.equals(name) && method.desc.equals(desc);
	}

	private static AbstractInsnNode next(AbstractInsnNode insn) {
		while (insn != null && insn.getOpcode() < 0) insn = insn.getNext();
		return insn;
	}

	// Each step consumes the whole guard and leaves an empty operand stack.
	// Unknown calls, reads (including the callback), writes and cycles all
	// fail the proof. Only the selected branch need be free of side effects.
	private static boolean returnsImmediately(MethodNode handler, int mode) {
		AbstractInsnNode pc = next(handler.instructions.getFirst());
		for (int steps = 0; steps < 32 && pc != null; steps++) {
			int opcode = pc.getOpcode();
			if (opcode == RETURN) return true;
			if (opcode == GOTO) {
				pc = next(((JumpInsnNode)pc).label);
				continue;
			}
			if (opcode == NOP) {
				pc = next(pc.getNext());
				continue;
			}
			int value;
			if (opcode >= ICONST_M1 && opcode <= ICONST_5) {
				value = opcode - ICONST_0;
			} else if (call(pc, INVOKESTATIC, LOADER, "getInstance", "()L" + LOADER + ";", true)) {
				pc = next(pc.getNext());
				if (!call(pc, INVOKEINTERFACE, LOADER, "isDevelopmentEnvironment", "()Z", true)) return false;
				value = mode;
			} else return false;

			pc = next(pc.getNext());
			if (!(pc instanceof JumpInsnNode jump) || (pc.getOpcode() != IFEQ && pc.getOpcode() != IFNE)) return false;
			pc = next((value == 0) == (pc.getOpcode() == IFEQ) ? jump.label : pc.getNext());
		}
		return false;
	}
}
