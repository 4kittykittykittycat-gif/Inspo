import java.nio.file.Files;
import java.nio.file.Path;
import java.util.zip.ZipFile;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.Handle;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FieldInsnNode;
import org.objectweb.asm.tree.InvokeDynamicInsnNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;

/** Verify both routes to the session factory and the port's no-network behavior. */
public final class SessionHookCheck implements Opcodes {
    private static final String OWNER = "net/minecraft/client/telemetry/ClientTelemetryManager";
    private static final String SENDER = "net/minecraft/client/telemetry/TelemetryEventSender";
    private static final String FACTORY = "createEventSender";

    private static ClassNode read(byte[] bytes) {
        ClassNode cls = new ClassNode();
        new ClassReader(bytes).accept(cls, ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
        if (!OWNER.equals(cls.name)) throw new AssertionError("Wrong manager class");
        return cls;
    }

    private static MethodNode factory(ClassNode cls) {
        return cls.methods.stream().filter(m -> FACTORY.equals(m.name) && m.desc.equals("()L" + SENDER + ";"))
            .findFirst().orElseThrow();
    }

    public static void main(String[] args) throws Exception {
        Path source = Path.of(args[0]);
        ClassNode cls;
        if (Files.isDirectory(source)) {
            cls = read(Files.readAllBytes(source.resolve(OWNER + ".class")));
        } else try (ZipFile pack = new ZipFile(source.toFile())) {
            var port = pack.getEntry("port/" + OWNER + ".class");
            if (port == null) throw new AssertionError("Browser manager missing from class pack");
            cls = read(pack.getInputStream(port).readAllBytes());
        }
        MethodNode factory = factory(cls);
        if ((factory.access & ACC_PRIVATE) == 0 || factory.instructions.size() != 2
            || !(factory.instructions.getFirst() instanceof FieldInsnNode field)
            || field.getOpcode() != GETSTATIC || !field.owner.equals(SENDER) || !field.name.equals("DISABLED")
            || factory.instructions.getLast().getOpcode() != ARETURN)
            throw new AssertionError("Browser session factory must return the disabled sender");
        boolean inside = false, outside = false, memoized = false, readsSupplier = false;
        for (MethodNode method : cls.methods) for (AbstractInsnNode insn : method.instructions) {
            if (insn instanceof MethodInsnNode call) {
                if (call.owner.startsWith("com/mojang/authlib/") || call.owner.endsWith("/TelemetryLogManager"))
                    throw new AssertionError("Unexpected service or log access in " + method.name);
                if (method.name.equals("createWorldSessionManager") && call.owner.equals(OWNER)
                    && call.name.equals(FACTORY) && call.desc.equals(factory.desc)) inside = true;
                if (method.name.equals("<init>") && call.owner.equals("com/google/common/base/Suppliers")
                    && call.name.equals("memoize")) memoized = true;
                if (method.name.equals("getOutsideSessionSender") && call.owner.equals("java/util/function/Supplier")
                    && call.name.equals("get")) readsSupplier = true;
            }
            if (method.name.equals("<init>") && insn instanceof InvokeDynamicInsnNode link)
                for (Object arg : link.bsmArgs)
                    if (arg instanceof Handle h && OWNER.equals(h.getOwner()) && FACTORY.equals(h.getName())
                        && factory.desc.equals(h.getDesc())) outside = true;
        }
        if (!inside || !outside || !memoized || !readsSupplier) throw new AssertionError("Factory path missing");
        System.out.println("Private session factory, disabled sender and both routes passed");
        if (args.length > 1) try (ZipFile engine = new ZipFile(args[1])) {
            var entry = engine.getEntry(OWNER + ".class");
            if (entry == null) throw new AssertionError("Woven manager class missing");
            MethodNode woven = factory(read(engine.getInputStream(entry).readAllBytes()));
            for (AbstractInsnNode insn : woven.instructions) {
                if (insn instanceof MethodInsnNode call && call.owner.equals(EngineWeaver.IMPORTS)) {
                    System.out.println("Session factory has a live engine dispatch site");
                    return;
                }
            }
            throw new AssertionError("Factory outside the dispatch table");
        }
    }
}
