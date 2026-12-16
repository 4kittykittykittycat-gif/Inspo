import java.util.Map;
import java.util.List;
import java.util.zip.ZipFile;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.Label;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.analysis.Analyzer;
import org.objectweb.asm.tree.analysis.BasicVerifier;

/** Checks the generated stack and local layout. Run with EngineWeaver, ASM tree and ASM analysis on the classpath. */
public final class WeaverCheck implements Opcodes {
    private static void require(boolean condition, String message) {
        if (!condition) throw new AssertionError(message);
    }

    private static void verify(String owner, MethodNode body) throws Exception {
        new Analyzer<>(new BasicVerifier()).analyze(owner, body);
    }

    private static void checkClassLookup(EngineWeaver tool, EngineWeaver.Cls cls) throws Exception {
        String type = "()Ljava/lang/Class;";
        for (int opcode : new int[]{INVOKEVIRTUAL, INVOKEINTERFACE}) {
            MethodNode lookup = new MethodNode(ACC_PUBLIC, "lookup", type, null, null);
            lookup.visitVarInsn(ALOAD, 0);
            lookup.visitMethodInsn(opcode, cls.name, "getClass", type, opcode == INVOKEINTERFACE);
            lookup.visitInsn(ARETURN);
            lookup.visitMaxs(1, 1);
            tool.adapt(cls, lookup);
            verify(cls.name, lookup);
            MethodInsnNode call = (MethodInsnNode) lookup.instructions.get(1);
            require(call.getOpcode() == INVOKESTATIC && !call.itf && call.owner.equals(EngineWeaver.H)
                && call.name.equals("classOf") && call.desc.equals("(Ljava/lang/Object;)Ljava/lang/Class;"),
                "unadapted object class query, opcode " + opcode);
        }
        MethodNode overload = new MethodNode(ACC_PUBLIC, "lookup", type, null, null);
        overload.visitMethodInsn(INVOKEINTERFACE, cls.name, "getClass", "(I)Ljava/lang/Class;", true);
        tool.adapt(cls, overload);
        MethodInsnNode call = (MethodInsnNode) overload.instructions.getFirst();
        require(call.getOpcode() == INVOKEINTERFACE && call.itf, "rewrote an unrelated overload");
        System.out.println("Virtual and interface class lookups passed");
    }

    public static void exercise(boolean fail) {
        trace.append('X');
        if (fail) throw new IllegalStateException("callback");
    }

    static final StringBuilder trace = new StringBuilder();

    public static void checkValues(Object self, long number, boolean fail, Object value, double decimal, String hook) {
        require(self == value && decimal == 1.0 && number == 1234567890123L, "incorrect local values");
        trace.append(hook);
        if (fail && hook.equals("A")) throw new IllegalStateException("after");
    }

    /** Include a nonempty operand stack, wide values and a catch around the insertion point. */
    private static void checkCaptures() throws Exception {
        var cls = new EngineWeaver.Cls();
        cls.name = "example/Probe";
        var c = new ClassWriter(ClassWriter.COMPUTE_FRAMES);
        c.visit(V17, ACC_PUBLIC, cls.name, null, "java/lang/Object", null);
        MethodVisitor init = c.visitMethod(ACC_PUBLIC, "<init>", "()V", null, null);
        init.visitCode();
        init.visitVarInsn(ALOAD, 0);
        init.visitMethodInsn(INVOKESPECIAL, "java/lang/Object", "<init>", "()V", false);
        init.visitInsn(RETURN);
        init.visitMaxs(1, 1);
        init.visitEnd();
        var body = new MethodNode(ACC_PUBLIC, "work", "(JZ)I", null, null);
        Label start = new Label(), end = new Label(), handler = new Label();
        body.visitVarInsn(ALOAD, 0);
        body.visitVarInsn(ASTORE, 5);
        body.visitInsn(DCONST_1);
        body.visitVarInsn(DSTORE, 7);
        body.visitLabel(start);
        body.visitInsn(ICONST_3);
        body.visitInsn(ICONST_0);
        body.visitMethodInsn(INVOKESTATIC, "WeaverCheck", "exercise", "(Z)V", false);
        body.visitLabel(end);
        body.visitInsn(IRETURN);
        body.visitLabel(handler);
        body.visitInsn(POP);
        body.visitInsn(ICONST_2);
        body.visitInsn(IRETURN);
        body.visitTryCatchBlock(start, end, handler, "java/lang/IllegalStateException");
        body.visitLocalVariable("item", "Ljava/lang/Object;", null, start, end, 5);
        body.visitLocalVariable("decimal", "D", null, start, end, 7);
        body.visitMaxs(2, 9);

        String call = "MWeaverCheck.exercise(Z)V";
        var before = new EngineWeaver.Capture("B" + call, List.of("item", "decimal"));
        var after = new EngineWeaver.Capture("A" + call, List.of("item", "decimal"));
        for (var capture : List.of(before, after)) {
            String name = capture == before ? "B" : "A";
            capture.register(cls, body, name);
            require(capture.slots.equals(List.of(5, 7)) && capture.index == 6, "wrong capture offsets");
            require(capture.hook.desc.equals("(JZLjava/lang/Object;D)V"), "wrong capture signature");
            MethodVisitor hook = c.visitMethod(ACC_PUBLIC, name, capture.hook.desc, null, null);
            hook.visitCode();
            hook.visitVarInsn(ALOAD, 0);
            hook.visitVarInsn(LLOAD, 1);
            hook.visitVarInsn(ILOAD, 3);
            hook.visitVarInsn(ALOAD, 4);
            hook.visitVarInsn(DLOAD, 5);
            hook.visitLdcInsn(name);
            hook.visitMethodInsn(INVOKESTATIC, "WeaverCheck", "checkValues",
                    "(Ljava/lang/Object;JZLjava/lang/Object;DLjava/lang/String;)V", false);
            hook.visitInsn(RETURN);
            hook.visitMaxs(8, 7);
            hook.visitEnd();
        }
        for (var invalid : List.of(new EngineWeaver.Capture("B" + call, List.of("missing")),
                new EngineWeaver.Capture("AMWeaverCheck.other(Z)V", List.of("item")))) {
            try {
                invalid.register(cls, body, "bad");
                throw new AssertionError("unresolved capture registered");
            } catch (IllegalArgumentException expected) {
                require(invalid.hook == null, "bad hook exposed");
            }
        }
        AbstractInsnNode anchor = before.find(body);
        require(anchor == after.find(body), "different call boundaries");
        before.insert(body, anchor);
        after.insert(body, anchor);
        verify(cls.name, body);
        body.accept(c);
        c.visitEnd();
        byte[] bytes = c.toByteArray();
        Class<?> type = new ClassLoader() {
            Class<?> define() { return defineClass("example.Probe", bytes, 0, bytes.length); }
        }.define();
        Object instance = type.getConstructor().newInstance();
        var method = type.getMethod("work", long.class, boolean.class);
        trace.setLength(0);
        require(method.invoke(instance, 1234567890123L, false).equals(3), "changed original result");
        require(method.invoke(instance, 1234567890123L, true).equals(2), "escaped original exception region");
        require(trace.toString().equals("BXABXA"), "duplicated or misplaced local callback");
        System.out.println("Local value capture, ordering and catch boundaries passed");
    }

    public static void main(String[] args) throws Exception {
        checkCaptures();
        EngineWeaver tool = new EngineWeaver();
        EngineWeaver.Cls cls = new EngineWeaver.Cls();
        cls.name = "example/Host";
        tool.classes.put(cls.name, cls);
        checkClassLookup(tool,cls);
        EngineWeaver.Cls box = new EngineWeaver.Cls();
        box.name = "example/Box";
        box.table = box.program = true;
        tool.classes.put(box.name, box);
        String inner = "([Ljava/lang/Object;)V";
        String outer = "(JDLexample/Box;)V";
        EngineWeaver.method(box, ACC_PUBLIC, "<init>", inner);
        EngineWeaver.method(box, ACC_PUBLIC, "<init>", outer);
        MethodNode body = new MethodNode(ACC_PUBLIC,"make","(I)Lexample/Box;",null,null);
        body.visitTypeInsn(NEW, box.name);
        body.visitInsn(DUP);
        body.visitInsn(LCONST_1);
        body.visitInsn(DCONST_0);
        body.visitTypeInsn(NEW, box.name);
        body.visitInsn(DUP);
        body.visitVarInsn(ILOAD, 1);
        body.visitTypeInsn(ANEWARRAY, "java/lang/Object");
        body.visitMethodInsn(INVOKESPECIAL, box.name, "<init>", inner, false);
        body.visitMethodInsn(INVOKESPECIAL, box.name, "<init>", outer, false);
        body.visitInsn(ARETURN);
        body.visitMaxs(10, 8);
        verify(cls.name, body);
        Map<MethodInsnNode,Integer> pairs = EngineWeaver.constructions(body);
        require(pairs.size() == 2, "nested allocation pair missing");
        tool.registerFactories(cls, body, "site");
        require(cls.methods.size() == 2, "nested hooks missing");
        int scratch = body.maxLocals;
        for (var entry : pairs.entrySet()) {
            MethodInsnNode call = entry.getKey();
            int index = entry.getValue();
            require(call.desc.equals(index == 0 ? outer : inner), "wrong NEW ordinal");
            String desc = index == 0 ? "(IJDLexample/Box;)Lexample/Box;" : "(I[Ljava/lang/Object;)Lexample/Box;";
            EngineWeaver.Mth factory = cls.methods.get("site$new" + index + desc);
            require(factory != null && factory.factory, "wrong factory descriptor");
            factory.id = index;
            tool.wrapConstruction(cls, body, call, factory, scratch);
        }
        verify(cls.name, body);
        require(body.maxLocals == scratch + 5, "wide argument slots overlap or leak");
        int calls = 0, original = 0;
        for (AbstractInsnNode instruction : body.instructions) {
            if (instruction instanceof MethodInsnNode call) {
                if (call.owner.equals(EngineWeaver.IMPORTS)) calls++;
                if (call.owner.equals(box.name) && call.name.equals("<init>")) original++;
            }
        }
        require(calls == 2 && original == 2, "missing dispatched or original path");
        tool.denied.add(box.name + ".<init>");
        tool.registerFactories(cls, body, "forbidden");
        require(cls.methods.size() == 2, "denied constructor exposed");
        System.out.println("Nested, wide and restricted construction checks passed");
        if (args.length == 1) {
            try (ZipFile jar = new ZipFile(args[0])) {
                ClassNode tags = new ClassNode();
                new ClassReader(jar.getInputStream(jar.getEntry("net/minecraft/tags/TagLoader.class")))
                    .accept(tags, ClassReader.SKIP_FRAMES);
                int captures = 0;
                for (MethodNode m : tags.methods) if (m.name.equals("load")) {
                    verify(tags.name, m);
                    for (var insn : m.instructions) {
                        if (insn instanceof MethodInsnNode invoke && invoke.name.startsWith("web$capture")) captures++;
                    }
                }
                require(captures == 2, "missing or repeated tag callback sites");
                ClassNode init = new ClassNode();
                new ClassReader(jar.getInputStream(jar.getEntry(EngineWeaver.PKG + "ClassInitExports.class")))
                    .accept(init, ClassReader.SKIP_FRAMES);
                boolean initializes = false;
                for (MethodNode m : init.methods) if (m.name.equals("x_initializeClass")) {
                    verify(init.name, m);
                    require(m.desc.equals("(" + EngineWeaver.LJSO + ")V"), "unexpected initialization signature");
                    for (AbstractInsnNode insn : m.instructions) {
                        if (insn instanceof MethodInsnNode call && call.name.equals("initialize")) {
                            require(!initializes && call.owner.equals("java/lang/Class") &&
                                call.getOpcode() == INVOKEVIRTUAL && call.desc.equals("()V"), "wrong initializer");
                            initializes = true;
                        }
                    }
                }
                require(initializes, "missing class initialization export");
                System.out.println("Engine class initialization data flow passed");
                ClassNode client = new ClassNode();
                new ClassReader(jar.getInputStream(jar.getEntry("net/minecraft/client/Minecraft.class")))
                    .accept(client, ClassReader.SKIP_FRAMES);
                int verified = 0;
                for (MethodNode m : client.methods) if (m.name.equals("<init>")) {
                    verify(client.name,m);
                    verified++;
                }
                require(verified > 0, "no client constructors");
                System.out.println("Client constructor data flow passed");
                ClassNode builder = new ClassNode();
                new ClassReader(jar.getInputStream(jar.getEntry("net/minecraft/network/syncher/SynchedEntityData$Builder.class")))
                    .accept(builder, ClassReader.SKIP_FRAMES);
                boolean counted = false;
                for (MethodNode m : builder.methods) if (m.name.equals("<init>")) {
                    verify(builder.name, m);
                    for (AbstractInsnNode insn : m.instructions) {
                        if (!(insn instanceof MethodInsnNode call) || !call.name.equals("getCount")
                                || !call.owner.equals("net/minecraft/util/ClassTreeIdRegistry")) continue;
                        require(call.getPrevious() instanceof MethodInsnNode lookup &&
                            lookup.getOpcode() == INVOKESTATIC && !lookup.itf &&
                            lookup.owner.equals(EngineWeaver.H) && lookup.name.equals("classOf"),
                            "entity data sized by the host class");
                        counted = true;
                    }
                }
                require(counted, "no entity data count");
                System.out.println("Entity data class lookup passed");
            }
        }
    }
}
