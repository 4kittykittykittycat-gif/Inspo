// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import static org.objectweb.asm.Opcodes.*;

import java.lang.reflect.Proxy;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Label;
import org.objectweb.asm.tree.*;

/** Standalone ASM probe. Requires neither game classes nor mod archives. */
public final class CallbackOptimizerCheck {
    private static final String INFO = "org/spongepowered/asm/mixin/injection/callback/CallbackInfoReturnable";
    private static final String ENV = "net/fabricmc/loader/api/FabricLoader";
    private static final String CALL = "(JDIL" + INFO + ";)V";
    private static int mode, messages, checks;

    private final ClassNode owner = new ClassNode();
    private final MethodNode target;
    private final MethodNode handler;
    private final Edits before;
    private final AbstractInsnNode[] original;
    private final InsnList prefix;

    private CallbackOptimizerCheck() {
        owner.visit(V21, ACC_PUBLIC, "Example", null, "java/lang/Object", null);
        target = (MethodNode)owner.visitMethod(ACC_STATIC | ACC_PUBLIC, "name", "(JDI)Ljava/lang/String;", null, null);
        target.visitLdcInsn("original");
        target.visitInsn(ARETURN);
        target.visitMaxs(1, 5);
        original = Edits.instructions(target);
        before = new Edits(owner);

        handler = (MethodNode)owner.visitMethod(ACC_PRIVATE | ACC_STATIC, "callback", CALL, null, null);
        handler.visitAnnotation("Lorg/spongepowered/asm/mixin/transformer/meta/MixinMerged;", true).visitEnd();
        handler.visitMethodInsn(INVOKESTATIC, ENV, "getInstance", "()L" + ENV + ";", true);
        handler.visitMethodInsn(INVOKEINTERFACE, ENV, "isDevelopmentEnvironment", "()Z", true);
        Label end = new Label();
        handler.visitJumpInsn(IFEQ, end);
        handler.visitVarInsn(ALOAD, 5);
        handler.visitLdcInsn("development");
        handler.visitMethodInsn(INVOKEVIRTUAL, INFO, "setReturnValue", "(Ljava/lang/Object;)V", false);
        handler.visitLabel(end);
        handler.visitInsn(RETURN);
        handler.visitMaxs(2, 6);

        var entry = new MethodNode();
        entry.visitTypeInsn(NEW, INFO);
        entry.visitInsn(DUP);
        entry.visitLdcInsn("name");
        entry.visitInsn(ICONST_1);
        entry.visitMethodInsn(INVOKESPECIAL, INFO, "<init>", "(Ljava/lang/String;Z)V", false);
        entry.visitVarInsn(ASTORE, 5);
        entry.visitVarInsn(LLOAD, 0);
        entry.visitVarInsn(DLOAD, 2);
        entry.visitVarInsn(ILOAD, 4);
        entry.visitVarInsn(ALOAD, 5);
        entry.visitMethodInsn(INVOKESTATIC, owner.name, handler.name, CALL, false);
        entry.visitVarInsn(ALOAD, 5);
        entry.visitMethodInsn(INVOKEVIRTUAL, INFO, "isCancelled", "()Z", false);
        Label resume = new Label();
        entry.visitJumpInsn(IFEQ, resume);
        entry.visitVarInsn(ALOAD, 5);
        entry.visitMethodInsn(INVOKEVIRTUAL, INFO, "getReturnValue", "()Ljava/lang/Object;", false);
        entry.visitTypeInsn(CHECKCAST, "java/lang/String");
        entry.visitInsn(ARETURN);
        entry.visitLabel(resume);
        target.instructions.insert(entry.instructions);
        target.visitMaxs(6, 6);
        prefix = target.instructions;
    }

    private static void check(boolean condition) {
        if (!condition) throw new AssertionError("case " + checks);
    }

    private void apply(boolean expectFold) {
        checks++;
        messages = 0;
        var prior = prefix.toArray();
        var merged = handler.instructions.toArray();
        List<String> edits = Arrays.asList(before.of(owner));
        check(edits.contains(handler.name + CALL));
        check(Arrays.equals(handler.instructions.toArray(), merged));
        check(messages == (expectFold ? 1 : 0));
        check(edits.contains(target.name + target.desc) != expectFold);
        if (expectFold) check(Arrays.equals(Edits.instructions(target), original));
        else check(Arrays.equals(prefix.toArray(), prior));
    }

    private static void leaves(Consumer<CallbackOptimizerCheck> mutate) {
        var test = new CallbackOptimizerCheck();
        mutate.accept(test);
        test.apply(false);
    }

    private static void compareEdits() {
        var owner = new ClassNode();
        var method = new MethodNode(ACC_STATIC, "run", "()V", null, null);
        var list = method.instructions;
        owner.methods.add(method);
        var first = new InsnNode(NOP);
        var last = new InsnNode(RETURN);
        list.add(first);
        list.add(last);
        var before = new Edits(owner);
        var label = new LabelNode();
        list.insert(first, label);
        list.insert(label, new LineNumberNode(9, label));
        list.insert(last, new FrameNode(F_SAME, 0, null, 0, null));
        check(before.of(owner).length == 0);
        // Equal opcodes with different identities are still a replacement.
        var other = new InsnNode(NOP);
        list.set(first, other);
        check(before.of(owner).length == 3);
        list.set(other, first);
        list.remove(last);
        check(before.of(owner).length == 3);
        list.add(last);
        check(before.of(owner).length == 0);
        list.add(new InsnNode(RETURN));
        check(before.of(owner).length == 3);
        list.clear();
        check(before.of(owner).length == 3);
        check(new Edits(owner).of(owner).length == 0);
    }

    public static void main(String[] args) throws ReflectiveOperationException {
        compareEdits();
        WebMixin.host = (WebMixin.Host)Proxy.newProxyInstance(CallbackOptimizerCheck.class.getClassLoader(),
                new Class<?>[]{WebMixin.Host.class}, (proxy, method, values) -> switch (method.getName()) {
                    case "developmentMode" -> mode;
                    case "log" -> {
                        check(values[1].toString().contains("Example.callback"));
                        messages++;
                        yield null;
                    }
                    default -> throw new AssertionError(method);
                });
        var first = new CallbackOptimizerCheck();
        first.apply(true);
        var writer = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        first.owner.accept(writer);
        byte[] bytes = writer.toByteArray();
        Class<?> example = new ClassLoader() {
            Class<?> define() { return defineClass("Example", bytes, 0, bytes.length); }
        }.define();
        check("original".equals(example.getMethod("name", long.class, double.class, int.class)
                .invoke(null, 1L, 2D, 3)));

        mode = 1;
        leaves(t -> {});
        var opposite = new CallbackOptimizerCheck();
        ((JumpInsnNode)opposite.handler.instructions.get(2)).setOpcode(IFNE);
        opposite.apply(true);
        mode = -1;
        leaves(t -> {});
        mode = 0;
        leaves(t -> ((JumpInsnNode)t.handler.instructions.get(2)).setOpcode(IFNE));
        leaves(t -> t.handler.instructions.insert(new InsnNode(ATHROW)));
        leaves(t -> t.handler.instructions.insert(new FieldInsnNode(GETSTATIC, "Foo", "state", "I")));
        leaves(t -> t.handler.instructions.insert(new MethodInsnNode(INVOKESTATIC, "Foo", "log", "()V")));
        leaves(t -> t.handler.instructions.insertBefore(t.handler.instructions.getLast(), new VarInsnNode(ALOAD, 5)));
        leaves(t -> ((MethodInsnNode)t.handler.instructions.get(0)).owner = "my/Loader");
        leaves(t -> ((MethodInsnNode)t.handler.instructions.get(1)).itf = false);
        leaves(t -> t.handler.access |= ACC_SYNCHRONIZED);
        leaves(t -> t.handler.visibleAnnotations.clear());
        leaves(t -> t.handler.tryCatchBlocks.add(new TryCatchBlockNode(new LabelNode(), new LabelNode(), new LabelNode(), null)));
        leaves(t -> t.target.tryCatchBlocks.add(new TryCatchBlockNode(new LabelNode(), new LabelNode(), new LabelNode(), null)));
        leaves(t -> ((VarInsnNode)t.prefix.get(5)).var = 2);
        leaves(t -> ((VarInsnNode)t.prefix.get(7)).var = 1);
        leaves(t -> ((MethodInsnNode)t.prefix.get(10)).owner = "SomeoneElse");
        leaves(t -> ((MethodInsnNode)t.prefix.get(12)).name = "doSomething");
        leaves(t -> ((JumpInsnNode)t.prefix.get(13)).label = new LabelNode());
        leaves(t -> ((TypeInsnNode)t.prefix.get(16)).desc = "java/lang/Integer");
        leaves(t -> t.prefix.insert(t.prefix.getFirst(), new LabelNode()));
        leaves(t -> t.prefix.add(new InsnNode(NOP)));
        leaves(t -> {
            var loop = new LabelNode();
            t.handler.instructions.insert(new JumpInsnNode(GOTO, loop));
            t.handler.instructions.insert(loop);
        });
        var empty = new CallbackOptimizerCheck();
        empty.handler.instructions.clear();
        empty.handler.instructions.add(new InsnNode(RETURN));
        empty.apply(true);
        System.out.println("CALLBACK_OPTIMIZER_PASS " + checks);
    }
}
