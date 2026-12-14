import java.util.Map;
import java.util.zip.ZipFile;
import org.objectweb.asm.ClassReader;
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

    public static void main(String[] args) throws Exception {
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
