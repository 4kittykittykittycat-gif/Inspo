// minecraft-web by chiikabu (https://github.com/chiikabu)

import java.io.BufferedOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayDeque;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.function.Consumer;
import java.util.zip.ZipEntry;
import java.util.zip.ZipFile;
import java.util.zip.ZipOutputStream;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassVisitor;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.FieldVisitor;
import org.objectweb.asm.Handle;
import org.objectweb.asm.Label;
import org.objectweb.asm.MethodVisitor;
import org.objectweb.asm.Opcodes;
import org.objectweb.asm.Type;
import org.objectweb.asm.tree.AbstractInsnNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.FieldInsnNode;
import org.objectweb.asm.tree.FieldNode;
import org.objectweb.asm.tree.InnerClassNode;
import org.objectweb.asm.tree.InsnList;
import org.objectweb.asm.tree.InsnNode;
import org.objectweb.asm.tree.IntInsnNode;
import org.objectweb.asm.tree.JumpInsnNode;
import org.objectweb.asm.tree.LabelNode;
import org.objectweb.asm.tree.LdcInsnNode;
import org.objectweb.asm.tree.MethodInsnNode;
import org.objectweb.asm.tree.MethodNode;
import org.objectweb.asm.tree.TypeInsnNode;
import org.objectweb.asm.tree.VarInsnNode;

/**
 * Prepares the engine that runs mods. Every method, field and constructor of the configured classes gets a
 * numbered entry JavaScript can call, and every woven method starts with a check that hands the call to
 * JavaScript when a mod replaced the method or the object belongs to a mod class.
 *
 * <pre>EngineWeaver --config FILE --out JAR --table FILE [--lib JAR|DIR]... INPUT...</pre>
 *
 * INPUTs (directories or jars) are the program's classes, earlier ones shadowing later ones. JAR receives every
 * class of the inputs, changed or not, plus the generated ones. The output is for TeaVM only: it calls private
 * members from outside and touches objects before their constructor, which a JVM would refuse to load.
 */
public final class EngineWeaver {
    static final String PKG = "net/minecraft/client/web/engine/";
    static final String H = PKG + "H";
    static final String REF = PKG + "Ref";
    static final String PLAIN = PKG + "WebObject";
    static final String PEERABLE = PKG + "WebPeerable";
    static final String HOLDER = PKG + "WebHolder";
    static final String LPEER = "L" + PKG + "WebPeerClass;";
    static final String FALLBACKS = PKG + "peer/";
    static final String FLAGS = PKG + "F";
    static final String IMPORTS = PKG + "R";
    static final String MADE = PKG + "Made";
    static final String CONSTANT = PKG + "WebEnum";
    static final String WEBCLASS = PKG + "WebClass";
    static final String CLASS = "java/lang/Class";
    static final String LCLASS = "Ljava/lang/Class;";
    static final String JSO = "org/teavm/jso/JSObject";
    static final String LJSO = "L" + JSO + ";";
    static final String OBJ = "java/lang/Object";
    static final String RECORD = "java/lang/Record";
    static final String LOBJ = "Ljava/lang/Object;";
    static final String LSTR = "Ljava/lang/String;";
    static final String INIT = "web$init";
    static final String BEGUN = "web$made";
    static final String SITE = "web$site";
    static final int CHUNK = 256, TINY = 8;

    static final class Mth {
        Cls owner;
        String name, desc, args;
        char ret;
        int access, id = -1, size, returns;
        boolean table, woven, synthetic, calls, js, initializer, opened, above, local, counted, made, factory;
        Cls forwards;

        boolean isStatic() {
            return (access & Opcodes.ACC_STATIC) != 0;
        }

        boolean isAbstract() {
            return (access & Opcodes.ACC_ABSTRACT) != 0;
        }

        String key() {
            return name + desc;
        }
    }

    static final class Fld {
        String name, desc;
        int access;
        boolean get, set;
        Object value;
    }

    static final class Cls {
        String name, parent;
        List<String> interfaces = List.of();
        int access, index = -1;
        boolean program, table, jdk, peerable, family, open, narrow;
        Cls root;
        final Map<String, Mth> methods = new LinkedHashMap<>();
        final List<Fld> fields = new ArrayList<>();
        Source source;

        boolean isInterface() {
            return (access & Opcodes.ACC_INTERFACE) != 0;
        }

        boolean isAbstract() {
            return (access & Opcodes.ACC_ABSTRACT) != 0;
        }

        /** Whether the class can have WebObject above it: only a class under a JDK class with a body of its own cannot. */
        boolean isPlain() {
            return root != null && (OBJ.equals(root.parent) || RECORD.equals(root.parent));
        }

        /** The class that declares web$js and web$pc for objects of this one. */
        String links() {
            return !isPlain() ? root.name : root.family ? PEERABLE : PLAIN;
        }
    }

    record Source(Path dir, ZipFile zip) {
        byte[] read(String entry) throws IOException {
            if (dir != null) {
                Path file = dir.resolve(entry);
                return Files.isRegularFile(file) ? Files.readAllBytes(file) : null;
            }
            ZipEntry found = zip.getEntry(entry);
            if (found == null) {
                return null;
            }
            try (InputStream in = zip.getInputStream(found)) {
                return in.readAllBytes();
            }
        }

        List<String> entries() throws IOException {
            if (dir == null) {
                return zip.stream().filter(e -> !e.isDirectory()).map(ZipEntry::getName).toList();
            }
            try (var files = Files.walk(dir)) {
                return files.filter(Files::isRegularFile).map(p -> dir.relativize(p).toString().replace('\\', '/')).sorted()
                    .toList();
            }
        }
    }

    final List<Source> inputs = new ArrayList<>();
    final List<Source> libs = new ArrayList<>();
    final Map<String, Cls> classes = new HashMap<>();
    final Set<String> absent = new HashSet<>();
    final List<Cls> program = new ArrayList<>();
    final List<Cls> tableClasses = new ArrayList<>();
    final List<Mth> ids = new ArrayList<>();
    final Set<String> written = new HashSet<>();
    ZipOutputStream out;

    final List<String> tablePrefixes = new ArrayList<>(), skipPrefixes = new ArrayList<>(), keepPrefixes = new ArrayList<>(), noWeave = new ArrayList<>(),
        noPeer = new ArrayList<>(), noProxy = new ArrayList<>(), noRow = new ArrayList<>(), jdkInterfaces = new ArrayList<>();
    final Map<String, String> starts = new HashMap<>();
    /** Methods with places for mixins inside them, by class.name+desc: what each place is, in the order of its number. */
    final Map<String, List<String>> sites = new LinkedHashMap<>();
    /** The method each of them calls at its places, by the same key: its name and descriptor. */
    final Map<String, String[]> siteHooks = new HashMap<>();
    final Map<String, List<String>> siteClasses = new HashMap<>();
    final Map<String, List<Capture>> captures = new LinkedHashMap<>();
    final Set<String> captureClasses = new HashSet<>();
    final Map<String, Set<String>> only = new HashMap<>();
    final Set<String> readOnly = new HashSet<>();
    final Map<String, Integer> startKinds = new HashMap<>();
    final Set<String> denied = new HashSet<>(), locals = new HashSet<>(), opened = new HashSet<>(), mixinTargets = new HashSet<>(),
        mixinPrefixes = new HashSet<>(), mixinClasses = new HashSet<>();

    /** A rule names a class with its nested classes, a package ending in /, or any prefix ending in *. */
    static boolean matches(List<String> rules, String name) {
        for (String rule : rules) {
            boolean hit = rule.endsWith("/") ? name.startsWith(rule)
                : rule.endsWith("*") ? name.startsWith(rule.substring(0, rule.length() - 1))
                : name.equals(rule) || name.startsWith(rule + "$");
            if (hit) {
                return true;
            }
        }
        return false;
    }

    boolean skipped(String name) {
        if (matches(skipPrefixes, name) && !matches(keepPrefixes, name)) {
            return true;
        }
        for (int at = name.lastIndexOf('$'); at > 0 && !only.containsKey(name); at = name.lastIndexOf('$', at - 1)) {
            if (only.containsKey(name.substring(0, at))) {
                return true;
            }
        }
        return false;
    }

    void config(Path file) throws IOException {
        for (String raw : Files.readAllLines(file)) {
            String line = raw.strip();
            if (line.isEmpty() || line.startsWith("#")) {
                continue;
            }
            String[] part = line.split("\\s+");
            switch (part[0]) {
                case "table" -> tablePrefixes.add(part[1]);
                case "skip" -> skipPrefixes.add(part[1]);
                case "keep" -> keepPrefixes.add(part[1]);
                case "noweave" -> noWeave.add(part[1]);
                case "nopeer" -> noPeer.add(part[1]);
                case "noproxy" -> noProxy.add(part[1]);
                case "norow" -> noRow.add(part[1]);
                case "jdk" -> jdkInterfaces.add(part[1]);
                case "deny" -> denied.add(part[1] + "." + part[2]);
                case "only" -> only.computeIfAbsent(part[1], name -> new HashSet<>()).addAll(List.of(part).subList(2, part.length));
                case "readonly" -> readOnly.add(part[1]);
                case "local", "local-port" -> locals.add(part[1] + "." + part[2]);
                case "open" -> opened.add(part[1] + "." + part[2]);
                case "start" -> {
                    starts.put(part[1], part[2]);
                    startKinds.put(part[1], Integer.valueOf(part[3]));
                }
                case "mixin", "init-reader" -> {
                    (part[2].endsWith("*") ? mixinPrefixes : mixinTargets).add(part[1] + "." + part[2]);
                    mixinClasses.add(part[1]);
                }
                case "capture" -> {
                    if (part.length < 5) throw new IllegalArgumentException("Missing capture locals in " + line);
                    var list = captures.computeIfAbsent(part[1] + "." + part[2], k -> new ArrayList<>());
                    if (list.stream().anyMatch(c -> c.anchor.equals(part[3]))) {
                        throw new IllegalArgumentException("Duplicate capture in " + line);
                    }
                    list.add(new Capture(part[3], List.of(part).subList(4, part.length)));
                    captureClasses.add(part[1]);
                }
                case "sites" -> {
                    // The method called at each place takes what the method itself took, then the number of the place:
                    // what a mixin put there finds the parameters where they were.
                    List<String> ofClass = siteClasses.computeIfAbsent(part[1], k -> new ArrayList<>());
                    int from = part[2].indexOf('(');
                    String params = part[2].substring(from + 1, part[2].lastIndexOf(')'));
                    String key = part[1] + "." + part[2];
                    sites.put(key, new ArrayList<>());
                    siteHooks.put(key, new String[] {SITE + ofClass.size(), "(" + params + "I)V"});
                    ofClass.add(key);
                }
                case "include" -> config(file.resolveSibling(part[1]));
                default -> throw new IllegalArgumentException("Unknown rule in " + file + ": " + line);
            }
        }
    }

    // Class model.

    static char kind(Type type) {
        return switch (type.getSort()) {
            case Type.VOID -> 'V';
            case Type.BOOLEAN, Type.BYTE, Type.CHAR, Type.SHORT, Type.INT -> 'I';
            case Type.LONG -> 'J';
            case Type.FLOAT -> 'F';
            case Type.DOUBLE -> 'D';
            default -> type.getDescriptor().equals(LSTR) ? 'S' : 'L';
        };
    }

    static String kinds(String desc) {
        StringBuilder result = new StringBuilder();
        for (Type argument : Type.getArgumentTypes(desc)) {
            result.append(kind(argument));
        }
        return result.toString();
    }

    Cls load(String name) {
        if (name == null || absent.contains(name)) {
            return null;
        }
        Cls known = classes.get(name);
        if (known != null) {
            return known;
        }
        byte[] data = null;
        Source from = null;
        String entry = name + ".class";
        try {
            for (Source source : inputs) {
                data = source.read(entry);
                if (data != null) {
                    from = source;
                    break;
                }
            }
            for (Source source : libs) {
                if (data != null) {
                    break;
                }
                data = source.read(entry);
            }
            if (data == null) {
                try (InputStream in = ClassLoader.getSystemResourceAsStream(entry)) {
                    data = in == null ? null : in.readAllBytes();
                }
            }
        } catch (IOException error) {
            throw new IllegalStateException(name, error);
        }
        if (data == null) {
            absent.add(name);
            return null;
        }
        Cls cls = model(data);
        cls.source = from;
        cls.program = from != null;
        classes.put(name, cls);
        return cls;
    }

    /** Counts what decides whether a method is worth a check of its own. */
    static final class Weigh extends MethodVisitor {
        final Mth method;

        Weigh(Mth method) {
            super(Opcodes.ASM9);
            this.method = method;
        }

        @Override
        public void visitInsn(int opcode) {
            method.size++;
            method.returns += opcode >= Opcodes.IRETURN && opcode <= Opcodes.RETURN ? 1 : 0;
        }

        @Override
        public void visitIntInsn(int opcode, int operand) {
            method.size++;
        }

        @Override
        public void visitVarInsn(int opcode, int index) {
            method.size++;
        }

        @Override
        public void visitTypeInsn(int opcode, String type) {
            method.size++;
        }

        @Override
        public void visitFieldInsn(int opcode, String owner, String name, String desc) {
            method.size++;
        }

        @Override
        public void visitJumpInsn(int opcode, Label label) {
            method.size++;
        }

        @Override
        public void visitLdcInsn(Object value) {
            method.size++;
        }

        @Override
        public void visitMethodInsn(int opcode, String owner, String name, String desc, boolean itf) {
            method.size++;
            method.calls = true;
            method.above |= opcode == Opcodes.INVOKESPECIAL && (method.access & Opcodes.ACC_BRIDGE) != 0 && (name + desc).equals(method.key());
        }

        @Override
        public void visitInvokeDynamicInsn(String name, String desc, Handle handle, Object... args) {
            method.size++;
            method.calls = true;
        }
    }

    Cls model(byte[] data) {
        Cls cls = new Cls();
        new ClassReader(data).accept(new ClassVisitor(Opcodes.ASM9) {
            @Override
            public void visit(int version, int access, String name, String signature, String parent, String[] interfaces) {
                cls.name = name;
                cls.access = access;
                cls.parent = parent;
                cls.interfaces = interfaces == null ? List.of() : List.of(interfaces);
            }

            @Override
            public FieldVisitor visitField(int access, String name, String desc, String signature, Object value) {
                Fld field = new Fld();
                field.name = name;
                field.desc = desc;
                field.access = access;
                field.value = value;
                cls.fields.add(field);
                return null;
            }

            @Override
            public MethodVisitor visitMethod(int access, String name, String desc, String signature, String[] exceptions) {
                return new Weigh(method(cls, access, name, desc));
            }
        }, ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
        return cls;
    }

    static Mth method(Cls owner, int access, String name, String desc) {
        Mth method = new Mth();
        method.owner = owner;
        method.access = access;
        method.name = name;
        method.desc = desc;
        method.args = kinds(desc);
        method.ret = kind(Type.getReturnType(desc));
        owner.methods.put(method.key(), method);
        return method;
    }

    void interfaceClosure(Cls cls, Set<Cls> into) {
        for (String name : cls.interfaces) {
            Cls itf = load(name);
            if (itf != null && into.add(itf)) {
                interfaceClosure(itf, into);
            }
        }
    }

    Set<Cls> allInterfaces(Cls cls) {
        Set<Cls> result = new LinkedHashSet<>();
        for (Cls c = cls; c != null; c = load(c.parent)) {
            interfaceClosure(c, result);
        }
        return result;
    }

    Mth inChain(Cls cls, String key) {
        for (Cls c = cls; c != null; c = load(c.parent)) {
            Mth found = c.methods.get(key);
            if (found != null && !found.isStatic() && (found.access & Opcodes.ACC_PRIVATE) == 0) {
                return found;
            }
        }
        return null;
    }

    private final Map<String, Boolean> jsTypes = new HashMap<>();

    /** Whether the type names objects of JavaScript itself, or a plain address. Neither is an object to the engine. */
    boolean isJs(String name) {
        Boolean known = jsTypes.get(name);
        if (known == null) {
            jsTypes.put(name, false);
            known = name.startsWith("org/teavm/jso/") || name.startsWith("org/teavm/interop/");
            Cls cls = known || !matches(tablePrefixes, name) ? null : load(name);
            if (cls != null) {
                known = cls.parent != null && isJs(cls.parent) || cls.interfaces.stream().anyMatch(this::isJs);
            }
            jsTypes.put(name, known);
        }
        return known;
    }

    /** Whether a field type, or anything in a method descriptor, is such a type. Those members stay out of the table. */
    boolean hasJs(Type type) {
        if (type.getSort() == Type.METHOD) {
            return hasJs(type.getReturnType()) || java.util.Arrays.stream(type.getArgumentTypes()).anyMatch(this::hasJs);
        }
        Type item = type.getSort() == Type.ARRAY ? type.getElementType() : type;
        return item.getSort() == Type.OBJECT && isJs(item.getInternalName());
    }

    // Which classes and members take part.

    void collect() throws IOException {
        Set<String> seen = new HashSet<>();
        for (Source source : inputs) {
            for (String entry : source.entries()) {
                if (entry.endsWith(".class") && !entry.startsWith("META-INF/") && !entry.endsWith("module-info.class")
                        && seen.add(entry)) {
                    program.add(load(entry.substring(0, entry.length() - 6)));
                }
            }
        }
        program.sort((a, b) -> a.name.compareTo(b.name));
        for (Cls cls : program) {
            if (matches(tablePrefixes, cls.name) && !skipped(cls.name) && !cls.name.startsWith(PKG)
                    && !cls.name.endsWith("package-info") && !isJs(cls.name)) {
                cls.table = true;
                tableClasses.add(cls);
            }
        }
        for (int i = 0; i < tableClasses.size(); i++) {
            List<String> above = new ArrayList<>(tableClasses.get(i).interfaces);
            above.add(tableClasses.get(i).parent);
            for (String name : above) {
                Cls up = name == null ? null : load(name);
                if (up != null && up.program && !up.table && !skipped(name) && !name.startsWith(PKG)) {
                    up.table = true;
                    tableClasses.add(up);
                }
            }
        }
        // Classes left out that extend one of the table. Without a row of their own a call from JavaScript would run
        // the version of the class above. They get one with the methods they override, and nothing else.
        for (Cls cls : program) {
            if (!cls.table && !cls.isInterface() && !cls.name.startsWith(PKG) && !isJs(cls.name) && !matches(noRow, cls.name)
                    && (cls.name.startsWith("net/minecraft/") || cls.name.startsWith("com/mojang/"))) {
                Cls up = load(cls.parent);
                while (up != null && !up.table) {
                    up = load(up.parent);
                }
                if (up != null) {
                    cls.table = cls.narrow = true;
                    tableClasses.add(cls);
                }
            }
        }
        for (String name : jdkInterfaces) {
            Cls cls = load(name);
            if (cls == null) {
                throw new IllegalArgumentException("JDK class not found: " + name);
            }
            if (!cls.table) {
                cls.table = true;
                cls.jdk = !cls.program;
                tableClasses.add(cls);
            }
        }
    }

    private final Map<String, Map<String, Integer>> teaMethods = new HashMap<>();

    /** The method as declared by TeaVM's class library, which stands in for the JDK: its access bits, or null. */
    Integer teaAccess(Cls jdk, Mth method) {
        if (!jdk.name.startsWith("java/")) {
            return method.access;
        }
        return teaMethods.computeIfAbsent(jdk.name, name -> {
            Map<String, Integer> result = new HashMap<>();
            int slash = name.lastIndexOf('/');
            String folder = "org/teavm/classlib/" + name.substring(0, slash + 1) + "T", simple = name.substring(slash + 1);
            Cls cls = load(folder + simple.replace("$", "$T"));
            if (cls == null) {
                cls = load(folder + simple);
            }
            if (cls != null) {
                for (Mth m : cls.methods.values()) {
                    result.put(m.name + plainNames(m.desc), m.access);
                }
            }
            return result;
        }).get(method.key());
    }

    /** A descriptor of TeaVM's class library with its T names turned back into JDK names. */
    static String plainNames(String desc) {
        String prefix = "Lorg/teavm/classlib/";
        StringBuilder result = new StringBuilder();
        int i = 0;
        for (int at; (at = desc.indexOf(prefix, i)) >= 0;) {
            result.append(desc, i, at).append('L');
            int end = desc.indexOf(';', at);
            String name = desc.substring(at + prefix.length(), end);
            int slash = name.lastIndexOf('/');
            result.append(name, 0, slash + 1);
            String separator = "";
            for (String piece : name.substring(slash + 1).split("\\$")) {
                result.append(separator).append(piece.startsWith("T") ? piece.substring(1) : piece);
                separator = "$";
            }
            result.append(';');
            i = end + 1;
        }
        return result.append(desc, i, desc.length()).toString();
    }

    /**
     * Finds the classes mods can extend. Final classes and private constructors are no obstacle: access wideners
     * open them, as they open final and private methods.
     */
    void families() {
        for (Cls cls : tableClasses) {
            if (cls.jdk || cls.isInterface()) {
                continue;
            }
            Cls root = cls;
            for (Cls up = load(cls.parent); up != null && up.table && !up.jdk; up = load(up.parent)) {
                root = up;
            }
            cls.root = root;
            cls.peerable = (cls.access & (Opcodes.ACC_ENUM | Opcodes.ACC_SYNTHETIC)) == 0 && !RECORD.equals(cls.parent)
                && !"java/lang/Enum".equals(cls.parent) && !anonymous(cls.name) && !matches(noPeer, cls.name) && !cls.narrow;
        }
        for (Cls cls : tableClasses) {
            if (cls.peerable && !matches(noPeer, cls.root.name)) {
                cls.root.family = true;
            }
        }
        for (Cls cls : tableClasses) {
            if (cls.root != null && !cls.root.family) {
                cls.peerable = false;
            }
            for (Cls up = cls; cls.peerable && up != null && up.table && !up.jdk && !up.open; up = load(up.parent)) {
                up.open = true;
            }
        }
    }

    /** Whether only the source file around a class can name it. */
    static boolean anonymous(String name) {
        int at = name.lastIndexOf('$') + 1;
        return at > 0 && at < name.length() && Character.isDigit(name.charAt(at));
    }

    /** Gives every family root its own equals, hashCode and toString, so mod classes can replace them. */
    void objectMethods() {
        for (Cls cls : tableClasses) {
            if (cls.root != cls || !cls.family || !OBJ.equals(cls.parent)) {
                continue;
            }
            for (String[] each : new String[][] {{"equals", "(Ljava/lang/Object;)Z"}, {"hashCode", "()I"}, {"toString", "()Ljava/lang/String;"}}) {
                if (!cls.methods.containsKey(each[0] + each[1])) {
                    Mth added = method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, each[0], each[1]);
                    added.synthetic = true;
                    added.calls = true;
                }
            }
        }
    }

    /** The default method an object of this class runs for a key no class declares, by the JVM's selection rules. */
    Mth defaultFor(Set<Cls> interfaces, String key) {
        Mth best = null;
        for (Cls itf : interfaces) {
            Mth found = itf.methods.get(key);
            if (found == null || found.isStatic() || (found.access & Opcodes.ACC_PRIVATE) != 0) {
                continue;
            }
            if (best == null) {
                best = found;
                continue;
            }
            Set<Cls> above = new LinkedHashSet<>();
            interfaceClosure(itf, above);
            if (above.contains(best.owner)) {
                best = found;
            }
        }
        return best == null || best.isAbstract() ? null : best;
    }

    /**
     * Declares in each family class the default methods its interfaces bring in, forwarding to them. Mod classes
     * replace them there, so the default methods themselves need no look at the object they run on. A method added
     * further up would hide the default from this class, so such a class forwards to it even when mods cannot extend it.
     */
    void defaults(Cls cls, Set<Cls> done) {
        if (cls == null || cls.jdk || !cls.table || cls.isInterface() || !done.add(cls)) {
            return;
        }
        defaults(load(cls.parent), done);
        if (!cls.root.family) {
            return;
        }
        Set<Cls> interfaces = allInterfaces(cls);
        Set<String> keys = new LinkedHashSet<>();
        for (Cls itf : interfaces) {
            for (Mth method : itf.methods.values()) {
                if (!method.isAbstract() && !method.isStatic() && (method.access & Opcodes.ACC_PRIVATE) == 0) {
                    keys.add(method.key());
                }
            }
        }
        for (String key : keys) {
            Mth known = inChain(cls, key);
            if (known == null ? !cls.open : known.forwards == null && !(known.synthetic && known.isAbstract())) {
                continue;
            }
            Mth source = defaultFor(interfaces, key);
            if (source == null || !source.owner.table || source.owner.jdk || known != null && known.forwards == source.owner) {
                continue;
            }
            Mth added = method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, source.name, source.desc);
            added.synthetic = true;
            added.calls = true;
            added.forwards = source.owner;
        }
    }

    /** Declares the abstract methods an abstract class inherits from interfaces without naming them itself. */
    void mirandas(Cls cls, Set<Cls> done) {
        if (cls == null || cls.jdk || !cls.table || cls.isInterface() || !done.add(cls)) {
            return;
        }
        mirandas(load(cls.parent), done);
        if (!cls.isAbstract() || !cls.root.family) {
            return;
        }
        Set<Cls> interfaces = allInterfaces(cls);
        for (Cls itf : interfaces) {
            for (Mth method : List.copyOf(itf.methods.values())) {
                if (!method.isAbstract() || inChain(cls, method.key()) != null) {
                    continue;
                }
                boolean defaulted = false;
                for (Cls other : interfaces) {
                    Mth there = other.methods.get(method.key());
                    defaulted |= there != null && !there.isAbstract() && !there.isStatic();
                }
                if (!defaulted) {
                    method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_ABSTRACT | Opcodes.ACC_SYNTHETIC, method.name, method.desc).synthetic = true;
                }
            }
        }
    }

    /** Whether objects of mod classes can reach this method by virtual dispatch. */
    static boolean peerChecked(Mth method) {
        if (!method.owner.open || method.isStatic() || method.name.equals("<init>")) {
            return false;
        }
        return (method.access & (Opcodes.ACC_PRIVATE | Opcodes.ACC_FINAL)) == 0 || method.calls || method.size > TINY
            || method.opened;
    }

    /** Whether a class above has an entry for this method, or an interface in the table declares it. */
    boolean overrides(Cls cls, Mth method) {
        if (method.isStatic() || (method.access & Opcodes.ACC_PRIVATE) != 0 || method.name.startsWith("<")) {
            return false;
        }
        List<Cls> above = new ArrayList<>(allInterfaces(cls));
        for (Cls up = load(cls.parent); up != null; up = load(up.parent)) {
            above.add(up);
        }
        for (Cls up : above) {
            Mth there = up.table && !up.narrow ? up.methods.get(method.key()) : null;
            if (there != null && !there.isStatic() && (there.access & Opcodes.ACC_PRIVATE) == 0) {
                return !denied.contains(up.name + "." + method.name) && !locals.contains(up.name + "." + method.name);
            }
        }
        return false;
    }

    boolean requested(Cls cls, Mth method) {
        String full = cls.name + "." + method.name;
        return mixinTargets.contains(full) || mixinTargets.contains(full + method.desc)
            || mixinPrefixes.stream().anyMatch(rule -> full.startsWith(rule.substring(0, rule.length() - 1)));
    }

    void number() throws IOException {
        tableClasses.sort((a, b) -> a.name.compareTo(b.name));
        for (int i = 0; i < tableClasses.size(); i++) {
            tableClasses.get(i).index = i;
        }
        for (Cls cls : tableClasses) {
            boolean frozen = cls.jdk || cls.narrow || matches(noWeave, cls.name);
            Set<String> named = only.get(cls.name);
            // Bridges that only call the same method of the class above, as public classes under hidden ones have,
            // would stand between JavaScript and the method with the check.
            cls.methods.values().removeIf(method -> method.above);
            // A place after the constructor of the class above, where the initializers of fields a mixin adds run.
            if (!frozen && cls.program && !cls.isInterface() && cls.root.family && mixinClasses.contains(cls.name)
                    && cls.methods.values().stream().anyMatch(m -> m.name.equals("<init>"))) {
                Mth begun = method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, BEGUN, "()V");
                begun.synthetic = begun.made = begun.calls = true;
            }
            // Places inside a body that JavaScript cannot run in its place, where what mixins put there runs.
            if (!frozen && cls.program && !cls.isInterface()
                    && (siteClasses.containsKey(cls.name) || captureClasses.contains(cls.name))) {
                ClassNode original = new ClassNode();
                new ClassReader(cls.source.read(cls.name + ".class")).accept(original, ClassReader.SKIP_FRAMES);
                int count = 0;
                for (MethodNode body : original.methods) {
                    String key = cls.name + "." + body.name + body.desc;
                    List<Capture> list = captures.get(key);
                    if (list == null) continue;
                    if (sites.containsKey(key) || !cls.methods.containsKey(body.name + body.desc)) {
                        throw new IllegalStateException("Unsupported capture in " + key);
                    }
                    for (Capture capture : list) capture.register(cls, body, "web$capture" + count++);
                }
                for (String key : siteClasses.getOrDefault(cls.name, List.of())) {
                    String[] hook = siteHooks.get(key);
                    Mth site = method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, hook[0], hook[1]);
                    site.synthetic = site.made = site.calls = true;
                    for (MethodNode body : original.methods) {
                        if (key.equals(cls.name + "." + body.name + body.desc)) {
                            registerFactories(cls, body, hook[0]);
                        }
                    }
                }
            }
            boolean hooked = !cls.jdk && !cls.narrow && cls.program && (cls.access & Opcodes.ACC_SYNTHETIC) == 0
                && cls.methods.containsKey("<clinit>()V");
            if (hooked) {
                method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC | Opcodes.ACC_SYNTHETIC, INIT, "()V").initializer = true;
            }
            for (Mth method : cls.methods.values()) {
                if (method.name.equals("<clinit>")) {
                    continue;
                }
                boolean listed = requested(cls, method);
                // A narrow row normally carries only overrides. A declared mixin can
                // also target a static or non-overriding method on that class. Give
                // it a dispatch point without exposing a new callable table entry.
                boolean hookOnly = cls.narrow && !overrides(cls, method)
                    && (named == null || !named.contains(method.name));
                if (hookOnly && (!listed || named != null || method.isAbstract()
                        || denied.contains(cls.name + "." + method.name)
                        || locals.contains(cls.name + "." + method.name)
                        || (method.access & (Opcodes.ACC_NATIVE | Opcodes.ACC_BRIDGE)) != 0
                        || hasJs(Type.getMethodType(method.desc)))) {
                    continue;
                }
                if (cls.jdk) {
                    Integer tea = teaAccess(cls, method);
                    if ((method.access & Opcodes.ACC_PUBLIC) == 0 || (method.access & Opcodes.ACC_SYNTHETIC) != 0 || tea == null) {
                        continue;
                    }
                    // Some default methods of the JDK have no body there.
                    method.access |= tea & Opcodes.ACC_ABSTRACT;
                }
                method.id = ids.size();
                ids.add(method);
                if (method.factory) {
                    // Dispatch-only. There is no callable method behind this number.
                    method.local = method.woven = true;
                    continue;
                }
                method.js = hasJs(Type.getMethodType(method.desc));
                // The existing local bit tells the translator to run the class
                // file's body. A woven entry with neither a call nor a local
                // body is reserved for a method forbidden to mods.
                method.local = hookOnly || locals.contains(cls.name + "." + method.name);
                method.table = !hookOnly && !denied.contains(cls.name + "." + method.name) && !method.local && !method.js
                    && (named == null || cls.narrow ? (method.access & Opcodes.ACC_NATIVE) == 0
                        : named.contains(method.name) || method.initializer);
                // A native Collector is opaque to translated streams. Keep
                // all four callbacks in the runtime that consumes them.
                // Only substitute actual, otherwise callable factory bodies.
                if (method.table && !cls.jdk && method.isStatic() && !method.synthetic
                        && (method.access & (Opcodes.ACC_NATIVE | Opcodes.ACC_ABSTRACT)) == 0
                        && method.desc.endsWith(")Ljava/util/stream/Collector;")) {
                    method.local = true;
                    method.table = false;
                }
                if ((method.access & (Opcodes.ACC_NATIVE | Opcodes.ACC_BRIDGE)) != 0 || cls.jdk || method.js || method.initializer) {
                    continue;
                }
                if (method.isAbstract()) {
                    method.woven = !cls.isInterface() && cls.root.family;
                    continue;
                }
                String full = cls.name + "." + method.name;
                boolean tiny = !method.calls && method.size <= TINY;
                method.opened = opened.contains(full);
                method.woven = listed || peerChecked(method) || !frozen && !tiny;
                method.counted = listed && method.woven && method.returns > 1;
            }
            for (Fld field : cls.fields) {
                boolean isStatic = (field.access & Opcodes.ACC_STATIC) != 0, isFinal = (field.access & Opcodes.ACC_FINAL) != 0;
                field.get = !cls.jdk && !cls.narrow && !(isStatic && isFinal && field.value != null)
                    && !denied.contains(cls.name + "." + field.name) && (named == null || named.contains(field.name))
                    && !hasJs(Type.getType(field.desc));
                field.set = field.get && !readOnly.contains(cls.name) && (!(isStatic && isFinal) || hooked);
            }
        }
    }

    // Weaving.

    static void constant(MethodVisitor mv, int value) {
        if (value >= -1 && value <= 5) {
            mv.visitInsn(Opcodes.ICONST_0 + value);
        } else if (value >= Short.MIN_VALUE && value <= Short.MAX_VALUE) {
            mv.visitIntInsn(Opcodes.SIPUSH, value);
        } else {
            mv.visitLdcInsn(value);
        }
    }

    static String wide(char kind) {
        return kind == 'L' || kind == 'S' ? LJSO : String.valueOf(kind);
    }

    static String crossing(String args, char ret) {
        StringBuilder desc = new StringBuilder("(I").append(LJSO);
        for (int i = 0; i < args.length(); i++) {
            desc.append(wide(args.charAt(i)));
        }
        return desc.append(')').append(wide(ret)).toString();
    }

    /** Leaves what JavaScript gets for the value on the stack. */
    void toJs(MethodVisitor mv, Type type) {
        char kind = kind(type);
        if (kind == 'S') {
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "outS", "(" + LSTR + ")" + LJSO, false);
        } else if (kind == 'L') {
            Cls cls = type.getSort() == Type.OBJECT ? load(type.getInternalName()) : null;
            boolean known = cls != null && cls.table && cls.isPlain();
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, known ? "jsOf" : "js", "(" + (known ? "L" + PLAIN + ";" : LOBJ) + ")" + LJSO, false);
        }
    }

    /** Takes back what JavaScript passes: the engine's own reference. Interfaces need no cast, here as on a JVM. */
    void fromJs(MethodVisitor mv, Type type) {
        char kind = kind(type);
        if (kind == 'L') {
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "in", "(" + LJSO + ")" + LOBJ, false);
            Cls cls = type.getSort() == Type.OBJECT ? load(type.getInternalName()) : null;
            if (!type.getDescriptor().equals(LOBJ) && (cls == null || !cls.isInterface())) {
                mv.visitTypeInsn(Opcodes.CHECKCAST, type.getInternalName());
            }
        } else if (kind == 'S') {
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "inS", "(" + LJSO + ")" + LSTR, false);
        }
    }

    final Set<String> importShapes = new java.util.TreeSet<>();

    static String shapeName(String prefix, String args, char ret) {
        return prefix + "_" + args + "_" + ret;
    }

    /** Hands a call to JavaScript and returns what it answers: the arguments are in the local slots, the object first. */
    void dispatch(MethodVisitor mv, Mth method) {
        dispatch(mv, method, Integer.MAX_VALUE, 0);
        mv.visitInsn(Type.getReturnType(method.desc).getOpcode(Opcodes.IRETURN));
    }

    /** Site operands follow the enclosing parameters in the hook descriptor, but live in fresh slots in the body. */
    void dispatch(MethodVisitor mv, Mth method, int firstOperand, int scratch) {
        importShapes.add(method.args + ">" + method.ret);
        constant(mv, method.id);
        int slot = 0;
        if (method.isStatic()) {
            mv.visitInsn(Opcodes.ACONST_NULL);
        } else {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            toJs(mv, Type.getObjectType(method.owner.name));
            slot = 1;
        }
        for (Type argument : Type.getArgumentTypes(method.desc)) {
            mv.visitVarInsn(argument.getOpcode(Opcodes.ILOAD), slot < firstOperand ? slot : scratch + slot - firstOperand);
            slot += argument.getSize();
            toJs(mv, argument);
        }
        mv.visitMethodInsn(Opcodes.INVOKESTATIC, IMPORTS, shapeName("r", method.args, method.ret), crossing(method.args, method.ret), false);
        Type result = Type.getReturnType(method.desc);
        fromJs(mv, result);
        switch (result.getSort()) {
            case Type.BYTE -> mv.visitInsn(Opcodes.I2B);
            case Type.SHORT -> mv.visitInsn(Opcodes.I2S);
            case Type.CHAR -> mv.visitInsn(Opcodes.I2C);
            default -> { }
        }
    }

    static void flag(MethodVisitor mv, Cls cls) {
        mv.visitFieldInsn(Opcodes.GETSTATIC, FLAGS, "c" + cls.index, "Z");
    }

    void prologue(MethodNode node, Mth method) {
        Cls cls = method.owner;
        MethodNode code = new MethodNode(Opcodes.ASM9);
        Label body = new Label(), slow = new Label();
        if (peerChecked(method)) {
            code.visitVarInsn(Opcodes.ALOAD, 0);
            code.visitFieldInsn(Opcodes.GETFIELD, cls.links(), "web$pc", LPEER);
            code.visitJumpInsn(Opcodes.IFNONNULL, slow);
            flag(code, cls);
            code.visitJumpInsn(Opcodes.IFEQ, body);
            code.visitLabel(slow);
            constant(code, method.id);
            code.visitVarInsn(Opcodes.ALOAD, 0);
            code.visitFieldInsn(Opcodes.GETFIELD, cls.links(), "web$pc", LPEER);
            code.visitMethodInsn(Opcodes.INVOKESTATIC, H, "enterP", "(I" + LPEER + ")Z", false);
        } else {
            flag(code, cls);
            code.visitJumpInsn(Opcodes.IFEQ, body);
            constant(code, method.id);
            code.visitMethodInsn(Opcodes.INVOKESTATIC, H, "enterM", "(I)Z", false);
        }
        code.visitJumpInsn(Opcodes.IFEQ, body);
        dispatch(code, method);
        code.visitLabel(body);
        node.instructions.insert(code.instructions);
        node.maxStack += 12 + method.args.length() * 2;
    }

    static int locals(int access, String desc) {
        int size = (access & Opcodes.ACC_STATIC) != 0 ? 0 : 1;
        for (Type argument : Type.getArgumentTypes(desc)) {
            size += argument.getSize();
        }
        return size;
    }

    static void addMethod(ClassNode node, int access, String name, String desc, Consumer<MethodVisitor> emit) {
        MethodNode method = new MethodNode(access, name, desc, null, null);
        emit.accept(method);
        method.maxLocals = locals(access, desc);
        method.maxStack = 8 + method.maxLocals * 2;
        node.methods.add(method);
    }

    static final String TEA_CLASS = "org/teavm/classlib/java/lang/TClass";
    static final String LTEA_CLASS = "L" + TEA_CLASS + ";";
    final Set<String> started = new HashSet<>();

    static void query(MethodInsnNode call, String owner, String name, String desc) {
        call.setOpcode(Opcodes.INVOKESTATIC);
        call.itf = false;
        call.owner = owner;
        call.name = name;
        call.desc = desc;
    }

    /**
     * Starts the mods where a rule says: behind the field it names in a constructor, behind the call it names, or in
     * front of that call when the name begins with <, which is where Fabric Loader starts them in the client.
     */
    void start(Cls cls, MethodNode method) {
        String rule = starts.get(cls.name);
        if (rule == null) {
            return;
        }
        boolean front = rule.startsWith("<");
        String after = front ? rule.substring(1) : rule;
        for (AbstractInsnNode insn : method.instructions.toArray()) {
            boolean here = insn instanceof FieldInsnNode field && field.getOpcode() == Opcodes.PUTFIELD && field.name.equals(after)
                && method.name.equals("<init>") && !front || insn instanceof MethodInsnNode made && (made.owner + "." + made.name).equals(after);
            if (here) {
                InsnList start = new InsnList();
                start.add(method.name.equals("<init>") ? new VarInsnNode(Opcodes.ALOAD, 0) : new InsnNode(Opcodes.ACONST_NULL));
                start.add(new InsnNode(Opcodes.ICONST_0 + startKinds.get(cls.name)));
                start.add(new MethodInsnNode(Opcodes.INVOKESTATIC, H, "start", "(" + LOBJ + "I)V", false));
                if (front) {
                    method.instructions.insertBefore(insn, start);
                } else {
                    method.instructions.insert(insn, start);
                }
                method.maxStack += 2;
                started.add(cls.name);
                if (front) {
                    // Once: the first call of that name is the one.
                    return;
                }
            }
        }
    }

    /** Asks for the class of an object so that mod objects answer with their own. */
    void adapt(Cls cls, MethodNode method) {
        for (AbstractInsnNode insn : method.instructions.toArray()) {
            if (!(insn instanceof MethodInsnNode call) || call.owner.startsWith("[")) continue;
            // An interface-typed receiver can use invokeinterface even for Object.getClass().
            // In particular, SyncedDataHolder must identify the same class as the data key.
            if ((call.getOpcode() == Opcodes.INVOKEVIRTUAL || call.getOpcode() == Opcodes.INVOKEINTERFACE)
                    && call.name.equals("getClass") && call.desc.equals("()" + LCLASS)) {
                query(call, H, "classOf", "(" + LOBJ + ")" + LCLASS);
            } else if (call.getOpcode() == Opcodes.INVOKEVIRTUAL) {
                Cls owner = load(call.owner);
                if (call.name.equals("getSuperclass") && call.owner.equals(CLASS)) {
                    query(call, WEBCLASS, "superclassOf", "(" + LCLASS + ")" + LCLASS);
                } else if (call.name.equals("isAssignableFrom") && call.owner.equals(CLASS)) {
                    query(call, WEBCLASS, "assignable", "(" + LCLASS + LCLASS + ")Z");
                } else if (call.name.equals("getDeclaringClass") && owner != null
                        && (call.owner.equals("java/lang/Enum") || (owner.access & Opcodes.ACC_ENUM) != 0)) {
                    query(call, H, "enumOf", "(Ljava/lang/Enum;)" + LCLASS);
                }
            }
        }
    }

    /** Gives java.lang.Class, as TeaVM's library has it, a link to a mod class, whose answers come before its own. */
    byte[] weaveClass(byte[] data) {
        ClassNode node = new ClassNode();
        new ClassReader(data).accept(node, ClassReader.SKIP_FRAMES);
        node.fields.add(new FieldNode(Opcodes.ACC_PUBLIC, "web$mod", "L" + WEBCLASS + ";", null, null));
        Set<String> left = new HashSet<>(Set.of("getName", "getSimpleName", "isInterface", "isEnum", "getModifiers",
            "getEnumConstants", "getInterfaces", "isInstance", "cast", "getCanonicalName"));
        for (MethodNode method : node.methods) {
            if ((method.access & Opcodes.ACC_BRIDGE) != 0 || !left.contains(method.name)) {
                continue;
            }
            left.remove(method.name);
            MethodNode code = new MethodNode(Opcodes.ASM9);
            Label body = new Label();
            Type result = Type.getReturnType(method.desc);
            boolean asks = method.desc.indexOf(')') > 1;
            if (asks) {
                code.visitVarInsn(Opcodes.ALOAD, 0);
                code.visitVarInsn(Opcodes.ALOAD, 1);
                code.visitMethodInsn(Opcodes.INVOKESTATIC, WEBCLASS, "concerns", "(" + LCLASS + LOBJ + ")Z", false);
                code.visitJumpInsn(Opcodes.IFEQ, body);
                code.visitVarInsn(Opcodes.ALOAD, 0);
                code.visitVarInsn(Opcodes.ALOAD, 1);
                code.visitMethodInsn(Opcodes.INVOKESTATIC, WEBCLASS, method.name,
                    "(" + LCLASS + LOBJ + ")" + (method.name.equals("cast") ? LOBJ : "Z"), false);
            } else {
                code.visitVarInsn(Opcodes.ALOAD, 0);
                code.visitFieldInsn(Opcodes.GETFIELD, TEA_CLASS, "web$mod", "L" + WEBCLASS + ";");
                code.visitJumpInsn(Opcodes.IFNULL, body);
                code.visitVarInsn(Opcodes.ALOAD, 0);
                code.visitFieldInsn(Opcodes.GETFIELD, TEA_CLASS, "web$mod", "L" + WEBCLASS + ";");
                String desc = method.desc.replace("org/teavm/classlib/java/lang/T", "java/lang/");
                code.visitMethodInsn(Opcodes.INVOKEVIRTUAL, WEBCLASS, method.name, desc, false);
            }
            code.visitInsn(result.getOpcode(Opcodes.IRETURN));
            code.visitLabel(body);
            method.instructions.insert(code.instructions);
            method.maxStack += 4;
        }
        if (!left.isEmpty()) {
            throw new IllegalStateException("Class has no " + left);
        }
        ClassWriter writer = new ClassWriter(0);
        node.accept(writer);
        return writer.toByteArray();
    }

    /** What javac cannot write: classes and enum constants made while the game runs. */
    void made() throws IOException {
        String mod = "L" + WEBCLASS + ";", made = "(" + LSTR + "I" + LJSO + LPEER + ")Ljava/lang/Enum;";
        ClassWriter cw = start(MADE, OBJ);
        int access = Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC;
        generate(cw, access, "cls", "(" + mod + ")" + LCLASS, mv -> {
            mv.visitTypeInsn(Opcodes.NEW, CLASS);
            mv.visitInsn(Opcodes.DUP);
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitFieldInsn(Opcodes.PUTFIELD, CLASS, "web$mod", mod);
            mv.visitInsn(Opcodes.ARETURN);
        });
        generate(cw, access, "mod", "(" + LCLASS + ")" + mod, mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitFieldInsn(Opcodes.GETFIELD, CLASS, "web$mod", mod);
            mv.visitInsn(Opcodes.ARETURN);
        });
        generate(cw, access, "constant", made, mv -> {
            mv.visitTypeInsn(Opcodes.NEW, CONSTANT);
            mv.visitInsn(Opcodes.DUP);
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitVarInsn(Opcodes.ILOAD, 1);
            mv.visitVarInsn(Opcodes.ALOAD, 2);
            mv.visitVarInsn(Opcodes.ALOAD, 3);
            mv.visitMethodInsn(Opcodes.INVOKESPECIAL, CONSTANT, "<init>", "(" + LSTR + "I" + LJSO + LPEER + ")V", false);
            mv.visitInsn(Opcodes.ARETURN);
        });
        write(MADE, cw);
        ClassWriter en = start(CONSTANT, "java/lang/Enum", HOLDER);
        en.visitField(Opcodes.ACC_PUBLIC, "web$js", LJSO, null, null).visitEnd();
        en.visitField(Opcodes.ACC_PUBLIC, "web$pc", LPEER, null, null).visitEnd();
        generate(en, Opcodes.ACC_PUBLIC, "<init>", "(" + LSTR + "I" + LJSO + LPEER + ")V", mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitVarInsn(Opcodes.ALOAD, 1);
            mv.visitVarInsn(Opcodes.ILOAD, 2);
            mv.visitMethodInsn(Opcodes.INVOKESPECIAL, "java/lang/Enum", "<init>", "(" + LSTR + "I)V", false);
            for (int i = 0; i < 2; i++) {
                mv.visitVarInsn(Opcodes.ALOAD, 0);
                mv.visitVarInsn(Opcodes.ALOAD, 3 + i);
                mv.visitFieldInsn(Opcodes.PUTFIELD, CONSTANT, i == 0 ? "web$js" : "web$pc", i == 0 ? LJSO : LPEER);
            }
            mv.visitInsn(Opcodes.RETURN);
        });
        for (String[] each : new String[][] {{"web$js", LJSO}, {"web$pc", LPEER}}) {
            generate(en, Opcodes.ACC_PUBLIC, each[0], "()" + each[1], mv -> {
                mv.visitVarInsn(Opcodes.ALOAD, 0);
                mv.visitFieldInsn(Opcodes.GETFIELD, CONSTANT, each[0], each[1]);
                mv.visitInsn(Opcodes.ARETURN);
            });
        }
        generate(en, Opcodes.ACC_PUBLIC, "web$js", "(" + LJSO + ")V", mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitVarInsn(Opcodes.ALOAD, 1);
            mv.visitFieldInsn(Opcodes.PUTFIELD, CONSTANT, "web$js", LJSO);
            mv.visitInsn(Opcodes.RETURN);
        });
        generate(en, Opcodes.ACC_PUBLIC, "web$cls", "()I", mv -> {
            mv.visitIntInsn(Opcodes.BIPUSH, -99);
            mv.visitInsn(Opcodes.IRETURN);
        });
        generate(en, Opcodes.ACC_PUBLIC, "toString", "()" + LSTR, mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitFieldInsn(Opcodes.GETFIELD, CONSTANT, "web$js", LJSO);
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, PKG + "Host", "text", "(" + LJSO + ")" + LJSO, false);
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "inS", "(" + LJSO + ")" + LSTR, false);
            mv.visitInsn(Opcodes.ARETURN);
        });
        write(CONSTANT, en);
    }

    /** The java.lang.Class of every class in the table, by its number. */
    void literals() throws IOException {
        for (int low = 0; low < tableClasses.size(); low += CHUNK) {
            List<Entry> entries = new ArrayList<>();
            for (Cls cls : tableClasses.subList(low, Math.min(tableClasses.size(), low + CHUNK))) {
                entries.add((mv, scratch) -> {
                    mv.visitLdcInsn(Type.getObjectType(cls.name));
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "out", "(" + LOBJ + ")" + LJSO, false);
                    mv.visitInsn(Opcodes.ARETURN);
                });
            }
            String name = PKG + "C" + low / CHUNK;
            ClassWriter cw = start(name, OBJ);
            tableNames.add(name);
            table(cw, "c_" + low / CHUNK, "", 'L', entries);
            write(name, cw);
        }
    }

    byte[] startOnly(Cls cls, byte[] data) {
        ClassNode node = new ClassNode();
        new ClassReader(data).accept(node, ClassReader.SKIP_FRAMES);
        node.methods.forEach(method -> {
            start(cls, method);
            adapt(cls, method);
        });
        ClassWriter writer = new ClassWriter(0);
        node.accept(writer);
        return writer.toByteArray();
    }

    /** Notes which of a method's returns it takes: a mixin may ask for the last one only. */
    static void count(MethodNode method) {
        int no = 0;
        for (AbstractInsnNode insn : method.instructions.toArray()) {
            if (insn.getOpcode() >= Opcodes.IRETURN && insn.getOpcode() <= Opcodes.RETURN) {
                MethodNode code = new MethodNode(Opcodes.ASM9);
                constant(code, no++);
                code.visitFieldInsn(Opcodes.PUTSTATIC, H, "taken", "I");
                method.instructions.insertBefore(insn, code.instructions);
            }
        }
        method.maxStack++;
    }

    /** A read-only view of named locals at one call. Slots belong to the unmodified method. */
    static final class Capture {
        final String anchor;
        final List<String> names;
        final List<Integer> slots = new ArrayList<>();
        final List<Type> types = new ArrayList<>();
        int index = -1;
        Mth hook;
        boolean inserted;

        Capture(String anchor, List<String> names) {
            if (!anchor.startsWith("BM") && !anchor.startsWith("AM") || names.isEmpty()
                    || new HashSet<>(names).size() != names.size()) {
                throw new IllegalArgumentException("Invalid capture " + anchor + " " + names);
            }
            this.anchor = anchor;
            this.names = names;
        }

        private boolean matches(AbstractInsnNode insn) {
            return insn instanceof MethodInsnNode call && !call.name.startsWith("<")
                && anchor.substring(1).equals(siteKey(call));
        }

        // Resolve debug variable scopes on the exact class used to generate the engine.
        // Named values are required and the hook descriptor carries their actual types.
        void register(Cls cls, MethodNode body, String hookName) {
            if (index >= 0 || (body.access & Opcodes.ACC_STATIC) != 0 || body.name.startsWith("<")) {
                throw new IllegalArgumentException("Unsupported capture method " + body.name);
            }
            int offset = 0, at = -1;
            for (AbstractInsnNode insn : body.instructions) {
                if (matches(insn)) {
                    if (index >= 0) throw new IllegalArgumentException("Ambiguous capture " + anchor);
                    index = offset;
                    at = body.instructions.indexOf(insn);
                }
                if (insn.getOpcode() >= 0) offset++;
            }
            if (at < 0) throw new IllegalArgumentException("Missing call for " + anchor);
            int first = locals(body.access, body.desc);
            StringBuilder params = new StringBuilder(body.desc.substring(0, body.desc.indexOf(')')));
            for (String name : names) {
                int count = 0;
                for (var local : body.localVariables) {
                    if (!name.equals(local.name) || local.index < first ||
                            body.instructions.indexOf(local.start) > at || body.instructions.indexOf(local.end) <= at) continue;
                    if (slots.contains(local.index)) throw new IllegalArgumentException("Duplicate local " + name);
                    slots.add(local.index);
                    types.add(Type.getType(local.desc));
                    params.append(local.desc);
                    count++;
                }
                if (count != 1) throw new IllegalArgumentException("Expected one live " + name + " at " + anchor);
            }
            String desc = params.append(")V").toString();
            if (cls.methods.containsKey(hookName + desc) || locals(0, desc) > 255)
                throw new IllegalArgumentException("Invalid capture descriptor " + hookName + desc);
            hook = method(cls, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, hookName, desc);
            hook.synthetic = hook.made = hook.calls = true;
        }

        // Gather every anchor before inserting calls so offsets remain those of the input.
        AbstractInsnNode find(MethodNode body) {
            int at = 0;
            for (AbstractInsnNode insn : body.instructions) {
                if (insn.getOpcode() < 0) continue;
                if (at++ == index && matches(insn)) return insn;
            }
            throw new IllegalStateException("Moved capture " + anchor);
        }

        void insert(MethodNode body, AbstractInsnNode point) {
            var code = new InsnList();
            code.add(new VarInsnNode(Opcodes.ALOAD, 0));
            int slot = 1;
            for (Type arg : Type.getArgumentTypes(body.desc)) {
                code.add(new VarInsnNode(arg.getOpcode(Opcodes.ILOAD), slot));
                slot += arg.getSize();
            }
            for (int i = 0; i < slots.size(); i++)
                code.add(new VarInsnNode(types.get(i).getOpcode(Opcodes.ILOAD), slots.get(i)));
            code.add(new MethodInsnNode(Opcodes.INVOKESPECIAL, hook.owner.name, hook.name, hook.desc, false));
            if (anchor.charAt(0) == 'B') body.instructions.insertBefore(point, code);
            else body.instructions.insert(point, code);
            body.maxStack += locals(0, hook.desc);
            inserted = true;
        }
    }

    /** What a mixin can point at: a call, a field or a new object. Null for anything else. */
    static String siteKey(AbstractInsnNode insn) {
        if (insn instanceof MethodInsnNode call) {
            // Not the calls this tool put in.
            return call.owner.equals(H) ? null : "M" + call.owner + "." + call.name + call.desc;
        }
        if (insn instanceof FieldInsnNode field) {
            return "F" + field.owner + "." + field.name + ":" + field.desc;
        }
        if (insn instanceof TypeInsnNode type && type.getOpcode() == Opcodes.NEW) {
            return "N" + type.desc;
        }
        return null;
    }

    static boolean isStore(AbstractInsnNode insn) {
        return insn instanceof VarInsnNode store && store.getOpcode() >= Opcodes.ISTORE && store.getOpcode() <= Opcodes.ASTORE;
    }

    /** Pair javac's NEW DUP with its own constructor, including nested argument expressions.
     *  The ordinal is the position among NEW sites after the super call, as in the site table. */
    static Map<MethodInsnNode, Integer> constructions(MethodNode body) {
        record Allocation(String owner, int ordinal) { }
        Map<MethodInsnNode, Integer> result = new LinkedHashMap<>();
        ArrayDeque<Allocation> open = new ArrayDeque<>();
        boolean ready = !body.name.equals("<init>");
        int ordinal = 0;
        for (AbstractInsnNode insn : body.instructions) {
            if (insn instanceof TypeInsnNode type && type.getOpcode() == Opcodes.NEW) {
                AbstractInsnNode next = insn.getNext();
                while (next != null && next.getOpcode() < 0) next = next.getNext();
                boolean dup = next != null && next.getOpcode() == Opcodes.DUP;
                open.push(new Allocation(type.desc, ready && dup ? ordinal : -1));
                if (ready) ordinal++;
            } else if (insn instanceof MethodInsnNode call && call.getOpcode() == Opcodes.INVOKESPECIAL
                    && call.name.equals("<init>")) {
                if (open.isEmpty()) {
                    ready = true;
                } else {
                    Allocation creation = open.pop();
                    if (!creation.owner.equals(call.owner)) return Map.of();
                    if (creation.ordinal >= 0) result.put(call, creation.ordinal);
                }
            }
        }
        return open.isEmpty() ? result : Map.of();
    }

    static String factoryDescriptor(MethodNode body, MethodInsnNode call) {
        return body.desc.substring(0, body.desc.indexOf(')')) + call.desc.substring(1, call.desc.length() - 1)
            + "L" + call.owner + ";";
    }

    void registerFactories(Cls cls, MethodNode body, String hook) {
        for (var entry : constructions(body).entrySet()) {
            MethodInsnNode call = entry.getKey();
            Cls target = classes.get(call.owner);
            Set<String> named = only.get(call.owner);
            String desc = factoryDescriptor(body, call);
            if (target == null || !target.table || !target.program || target.narrow
                    || !target.methods.containsKey("<init>" + call.desc) || named != null && !named.contains("<init>")
                    || denied.contains(call.owner + ".<init>") || locals.contains(call.owner + ".<init>")
                    || hasJs(Type.getMethodType(desc)) || locals(0, desc) > 255) continue;
            String name = hook + "$new" + entry.getValue();
            if (cls.methods.containsKey(name + desc)) throw new IllegalStateException("Duplicate site " + name);
            Mth factory = method(cls, Opcodes.ACC_PRIVATE | Opcodes.ACC_SYNTHETIC, name, desc);
            factory.factory = factory.synthetic = true;
        }
    }

    /** A void site hook cannot wrap an allocation. Branch only for a replaced site, while its real operands
     *  are on the stack. The two uninitialized references never cross into JavaScript. The other path still
     *  runs the original constructor with the original arguments and does no conversions or boxing. */
    void wrapConstruction(Cls cls, MethodNode body, MethodInsnNode call, Mth factory, int scratch) {
        MethodNode code = new MethodNode(Opcodes.ASM9);
        LabelNode original = new LabelNode(), done = new LabelNode();
        flag(code, cls);
        code.instructions.add(new JumpInsnNode(Opcodes.IFEQ, original));
        constant(code, factory.id);
        code.visitMethodInsn(Opcodes.INVOKESTATIC, H, "enterM", "(I)Z", false);
        code.instructions.add(new JumpInsnNode(Opcodes.IFEQ, original));
        Type[] args = Type.getArgumentTypes(call.desc);
        int slot = scratch + locals(Opcodes.ACC_STATIC, call.desc);
        body.maxLocals = Math.max(body.maxLocals, slot);
        for (int i = args.length - 1; i >= 0; i--) {
            slot -= args[i].getSize();
            code.visitVarInsn(args[i].getOpcode(Opcodes.ISTORE), slot);
        }
        code.visitInsn(Opcodes.POP2);
        dispatch(code, factory, locals(body.access, body.desc), scratch);
        code.instructions.add(new JumpInsnNode(Opcodes.GOTO, done));
        code.instructions.add(original);
        body.instructions.insertBefore(call, code.instructions);
        body.instructions.insert(call, done);
    }

    /**
     * Calls the method for its places with a number before (B) and after (A) each call and field, before each new
     * object, and behind the variable a call's result goes to (S): the places where a mixin puts code that takes
     * nothing from the stack. In a constructor they begin behind the constructor of the class above. The keys tell
     * JavaScript which is which.
     */
    void sites(Cls cls, MethodNode method, String[] hook, List<String> keys) {
        if ((method.access & Opcodes.ACC_STATIC) != 0) {
            throw new IllegalArgumentException("No places in a static method: " + cls.name + "." + method.name);
        }
        Type[] params = Type.getArgumentTypes(method.desc);
        Map<MethodInsnNode, Integer> creations = constructions(method);
        int width = 2;
        for (Type param : params) {
            width += param.getSize();
        }
        boolean ready = !method.name.equals("<init>");
        int open = 0;
        for (AbstractInsnNode insn : method.instructions.toArray()) {
            if (!ready) {
                if (insn.getOpcode() == Opcodes.NEW) {
                    open++;
                } else if (insn instanceof MethodInsnNode call && call.name.equals("<init>") && --open < 0) {
                    ready = true;
                }
                continue;
            }
            String key = siteKey(insn);
            if (key == null) {
                continue;
            }
            method.instructions.insertBefore(insn, site(cls, params, hook, keys, "B" + key));
            if (key.charAt(0) == 'N') {
                continue;
            }
            AbstractInsnNode next = insn.getNext();
            while (next != null && next.getOpcode() < 0) {
                next = next.getNext();
            }
            if (key.charAt(0) == 'M' && next != null && isStore(next)) {
                method.instructions.insert(next, site(cls, params, hook, keys, "S" + key));
            }
            method.instructions.insert(insn, site(cls, params, hook, keys, "A" + key));
        }
        int scratch = method.maxLocals;
        for (var entry : creations.entrySet()) {
            MethodInsnNode call = entry.getKey();
            Mth factory = cls.methods.get(hook[0] + "$new" + entry.getValue() + factoryDescriptor(method, call));
            if (factory != null && factory.factory) {
                wrapConstruction(cls, method, call, factory, scratch);
            }
        }
        method.maxStack += width + 4;
    }

    static InsnList site(Cls cls, Type[] params, String[] hook, List<String> keys, String key) {
        InsnList code = new InsnList();
        int number = keys.size();
        keys.add(key);
        code.add(new VarInsnNode(Opcodes.ALOAD, 0));
        int slot = 1;
        for (Type param : params) {
            code.add(new VarInsnNode(param.getOpcode(Opcodes.ILOAD), slot));
            slot += param.getSize();
        }
        code.add(number <= Short.MAX_VALUE ? new IntInsnNode(Opcodes.SIPUSH, number) : new LdcInsnNode(number));
        code.add(new MethodInsnNode(Opcodes.INVOKESPECIAL, cls.name, hook[0], hook[1], false));
        return code;
    }

    /** Calls web$made after the constructor of the class above. */
    static void begin(Cls cls, MethodNode method) {
        int open = 0;
        for (AbstractInsnNode insn : method.instructions.toArray()) {
            if (insn.getOpcode() == Opcodes.NEW) {
                open++;
            } else if (insn instanceof MethodInsnNode call && call.name.equals("<init>") && --open < 0) {
                if (!call.owner.equals(cls.name)) {
                    InsnList code = new InsnList();
                    code.add(new VarInsnNode(Opcodes.ALOAD, 0));
                    code.add(new MethodInsnNode(Opcodes.INVOKESPECIAL, cls.name, BEGUN, "()V", false));
                    method.instructions.insert(insn, code);
                    method.maxStack++;
                }
                return;
            }
        }
    }

    /** Moves a static initializer into a method of its own and lets JavaScript run a changed one in its place. */
    void initializer(ClassNode node, MethodNode method, Mth info) {
        method.name = INIT;
        method.access = info.access;
        MethodNode code = new MethodNode(Opcodes.ACC_STATIC, "<clinit>", "()V", null, null);
        Label body = new Label();
        flag(code, info.owner);
        code.visitJumpInsn(Opcodes.IFEQ, body);
        constant(code, info.id);
        code.visitMethodInsn(Opcodes.INVOKESTATIC, H, "enterM", "(I)Z", false);
        code.visitJumpInsn(Opcodes.IFEQ, body);
        dispatch(code, info);
        code.visitLabel(body);
        code.visitMethodInsn(Opcodes.INVOKESTATIC, info.owner.name, INIT, "()V", info.owner.isInterface());
        code.visitInsn(Opcodes.RETURN);
        code.maxStack = 4;
        node.methods.add(code);
    }

    byte[] weave(Cls cls) throws IOException {
        byte[] data = cls.source.read(cls.name + ".class");
        if (cls.name.equals(TEA_CLASS)) {
            return weaveClass(data);
        }
        if (!cls.table) {
            return starts.containsKey(cls.name) ? startOnly(cls, data) : data;
        }
        ClassNode node = new ClassNode();
        new ClassReader(data).accept(node, ClassReader.SKIP_FRAMES);
        boolean game = cls.name.startsWith("net/minecraft/") || cls.name.startsWith("com/mojang/");
        boolean begun = cls.methods.containsKey(BEGUN + "()V");
        for (MethodNode method : List.copyOf(node.methods)) {
            List<Capture> views = captures.get(cls.name + "." + method.name + method.desc);
            if (views != null) {
                if (cls.methods.get(method.name + method.desc).id < 0) {
                    throw new IllegalStateException("Cannot capture an inaccessible method " + method.name);
                }
                var points = views.stream().map(v -> v.find(method)).toList();
                for (int i = 0; i < views.size(); i++) views.get(i).insert(method, points.get(i));
            }
            if (game) {
                start(cls, method);
            }
            // Before anything changes the calls: JavaScript finds the places in the class as it was. The start of the
            // mods is in already, so that a place at the same call comes behind it.
            List<String> places = sites.get(cls.name + "." + method.name + method.desc);
            if (places != null) {
                String[] hook = siteHooks.get(cls.name + "." + method.name + method.desc);
                if (!cls.methods.containsKey(hook[0] + hook[1])) {
                    throw new IllegalStateException("No places in " + cls.name + ": its methods are not woven");
                }
                sites(cls, method, hook, places);
            }
            if (game) {
                adapt(cls, method);
            }
            if (method.name.equals("<clinit>") && cls.methods.containsKey(INIT + "()V")) {
                initializer(node, method, cls.methods.get(INIT + "()V"));
                continue;
            }
            if (begun && method.name.equals("<init>")) {
                begin(cls, method);
            }
            Mth info = cls.methods.get(method.name + method.desc);
            if (info == null || !info.woven) {
                continue;
            }
            if (info.counted) {
                count(method);
            }
            if (info.isAbstract()) {
                method.access &= ~Opcodes.ACC_ABSTRACT;
                dispatch(method, info);
                method.maxLocals = locals(method.access, method.desc);
                method.maxStack = 8 + method.maxLocals * 2;
            } else {
                prologue(method, info);
            }
        }
        for (Mth method : cls.methods.values()) {
            if (method.initializer || method.factory) {
                continue;
            }
            if (method.synthetic && method.isAbstract()) {
                addMethod(node, Opcodes.ACC_PUBLIC | Opcodes.ACC_SYNTHETIC, method.name, method.desc, mv -> dispatch(mv, method));
            } else if (method.made) {
                addMethod(node, method.access, method.name, method.desc, mv -> mv.visitInsn(Opcodes.RETURN));
                prologue(node.methods.get(node.methods.size() - 1), method);
            } else if (method.synthetic && method.forwards == null && method.name.equals("toString") && OBJ.equals(cls.parent)) {
                // Object's own answer names the engine's class, which for an object of a mod is only its parent.
                addMethod(node, method.access, method.name, method.desc, mv -> {
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, "name", "(" + LOBJ + ")" + LSTR, false);
                    mv.visitInsn(Opcodes.ARETURN);
                });
                prologue(node.methods.get(node.methods.size() - 1), method);
            } else if (method.synthetic) {
                addMethod(node, method.access, method.name, method.desc, mv -> {
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    int slot = 1;
                    for (Type argument : Type.getArgumentTypes(method.desc)) {
                        mv.visitVarInsn(argument.getOpcode(Opcodes.ILOAD), slot);
                        slot += argument.getSize();
                    }
                    boolean itf = method.forwards != null;
                    mv.visitMethodInsn(Opcodes.INVOKESPECIAL, itf ? method.forwards.name : cls.parent, method.name, method.desc, itf);
                    mv.visitInsn(Type.getReturnType(method.desc).getOpcode(Opcodes.IRETURN));
                });
                prologue(node.methods.get(node.methods.size() - 1), method);
            }
        }
        if (!cls.isInterface()) {
            if (cls.root.family) {
                node.access &= ~Opcodes.ACC_ABSTRACT;
                // A nested class carries its flags a second time, and the compiler goes by those.
                for (InnerClassNode inner : node.innerClasses) {
                    if (inner.name.equals(cls.name)) {
                        inner.access &= ~Opcodes.ACC_ABSTRACT;
                    }
                }
            }
            if (cls.root == cls && RECORD.equals(cls.parent)) {
                // Record itself gets WebObject above it, from EngineTablePlugin: it is a type of its own in signatures.
            } else if (cls.root == cls && cls.isPlain()) {
                node.superName = cls.links();
            } else if (cls.root == cls) {
                node.interfaces = new ArrayList<>(node.interfaces);
                node.interfaces.add(HOLDER);
                node.fields.add(new FieldNode(Opcodes.ACC_PUBLIC, "web$js", LJSO, null, null));
                if (cls.family) {
                    node.fields.add(new FieldNode(Opcodes.ACC_PUBLIC, "web$pc", LPEER, null, null));
                }
                addMethod(node, Opcodes.ACC_PUBLIC | Opcodes.ACC_FINAL, "web$js", "()" + LJSO, mv -> {
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    mv.visitFieldInsn(Opcodes.GETFIELD, cls.name, "web$js", LJSO);
                    mv.visitInsn(Opcodes.ARETURN);
                });
                addMethod(node, Opcodes.ACC_PUBLIC | Opcodes.ACC_FINAL, "web$js", "(" + LJSO + ")V", mv -> {
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    mv.visitVarInsn(Opcodes.ALOAD, 1);
                    mv.visitFieldInsn(Opcodes.PUTFIELD, cls.name, "web$js", LJSO);
                    mv.visitInsn(Opcodes.RETURN);
                });
                addMethod(node, Opcodes.ACC_PUBLIC | Opcodes.ACC_FINAL, "web$pc", "()" + LPEER, mv -> {
                    if (cls.family) {
                        mv.visitVarInsn(Opcodes.ALOAD, 0);
                        mv.visitFieldInsn(Opcodes.GETFIELD, cls.name, "web$pc", LPEER);
                    } else {
                        mv.visitInsn(Opcodes.ACONST_NULL);
                    }
                    mv.visitInsn(Opcodes.ARETURN);
                });
            }
            addMethod(node, Opcodes.ACC_PUBLIC, "web$cls", "()I", mv -> {
                constant(mv, cls.index);
                mv.visitInsn(Opcodes.IRETURN);
            });
        }
        ClassWriter writer = new ClassWriter(0);
        node.accept(writer);
        return writer.toByteArray();
    }

    // Generated classes.

    void write(String entry, byte[] data) throws IOException {
        if (written.add(entry)) {
            ZipEntry item = new ZipEntry(entry);
            item.setTime(0);
            out.putNextEntry(item);
            out.write(data);
            out.closeEntry();
        }
    }

    void write(String name, ClassWriter writer) throws IOException {
        writer.visitEnd();
        write(name + ".class", writer.toByteArray());
    }

    static ClassWriter start(String name, String parent, String... interfaces) {
        ClassWriter writer = new ClassWriter(ClassWriter.COMPUTE_MAXS);
        writer.visit(Opcodes.V17, Opcodes.ACC_PUBLIC | Opcodes.ACC_FINAL | Opcodes.ACC_SUPER, name, null, parent, interfaces);
        return writer;
    }

    static void generate(ClassWriter cw, int access, String name, String desc, Consumer<MethodVisitor> emit) {
        MethodVisitor mv = cw.visitMethod(access, name, desc, null, null);
        mv.visitCode();
        emit.accept(mv);
        mv.visitMaxs(0, 0);
        mv.visitEnd();
    }

    /** A switch over the first argument; what falls through every case is emitted by rest. */
    static void choose(MethodVisitor mv, int low, int count, java.util.function.IntConsumer each, Runnable rest) {
        Label end = new Label();
        Label[] cases = new Label[count];
        for (int i = 0; i < count; i++) {
            cases[i] = new Label();
        }
        mv.visitTableSwitchInsn(low, low + count - 1, end, cases);
        for (int i = 0; i < count; i++) {
            mv.visitLabel(cases[i]);
            each.accept(low + i);
        }
        mv.visitLabel(end);
        rest.run();
    }

    void flags() throws IOException {
        ClassWriter cw = start(FLAGS, OBJ);
        int count = tableClasses.size(), parts = (count + CHUNK - 1) / CHUNK;
        for (int i = 0; i < count; i++) {
            cw.visitField(Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, "c" + i, "Z", null, null).visitEnd();
        }
        for (int part = 0; part < parts; part++) {
            int low = part * CHUNK, size = Math.min(CHUNK, count - low);
            generate(cw, Opcodes.ACC_STATIC, "set" + part, "(IZ)V", mv -> {
                mv.visitVarInsn(Opcodes.ILOAD, 0);
                choose(mv, low, size, i -> {
                    mv.visitVarInsn(Opcodes.ILOAD, 1);
                    mv.visitFieldInsn(Opcodes.PUTSTATIC, FLAGS, "c" + i, "Z");
                    mv.visitInsn(Opcodes.RETURN);
                }, () -> mv.visitInsn(Opcodes.RETURN));
            });
        }
        generate(cw, Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, "set", "(IZ)V", mv -> {
            mv.visitVarInsn(Opcodes.ILOAD, 0);
            constant(mv, CHUNK);
            mv.visitInsn(Opcodes.IDIV);
            choose(mv, 0, parts, i -> {
                mv.visitVarInsn(Opcodes.ILOAD, 0);
                mv.visitVarInsn(Opcodes.ILOAD, 1);
                mv.visitMethodInsn(Opcodes.INVOKESTATIC, FLAGS, "set" + i, "(IZ)V", false);
                mv.visitInsn(Opcodes.RETURN);
            }, () -> mv.visitInsn(Opcodes.RETURN));
        });
        write(FLAGS, cw);
    }

    void imports() throws IOException {
        ClassWriter cw = start(IMPORTS, OBJ);
        for (String shape : importShapes) {
            int at = shape.indexOf('>');
            String args = shape.substring(0, at);
            char ret = shape.charAt(at + 1);
            MethodVisitor mv = cw.visitMethod(Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC | Opcodes.ACC_NATIVE, shapeName("r", args, ret),
                crossing(args, ret), null, null);
            var annotation = mv.visitAnnotation("Lorg/teavm/interop/Import;", true);
            annotation.visit("name", shapeName("r", args, ret));
            annotation.visit("module", "webeng");
            annotation.visitEnd();
            mv.visitEnd();
        }
        write(IMPORTS, cw);
    }

    /** One numbered entry of the call table; scratch is a free local slot. */
    interface Entry {
        void emit(MethodVisitor mv, int scratch);
    }

    final Map<String, List<Entry>> groups = new LinkedHashMap<>();
    final List<String> tableNames = new ArrayList<>();

    void entry(String args, char ret, Entry entry) {
        groups.computeIfAbsent(args + ">" + ret, key -> new ArrayList<>()).add(entry);
    }

    void receiver(MethodVisitor mv, String type) {
        mv.visitVarInsn(Opcodes.ALOAD, 1);
        fromJs(mv, Type.getObjectType(type));
    }

    void answer(MethodVisitor mv, Type type) {
        char kind = kind(type);
        toJs(mv, type);
        mv.visitInsn(kind == 'L' || kind == 'S' ? Opcodes.ARETURN : type.getOpcode(Opcodes.IRETURN));
    }

    void call(MethodVisitor mv, int scratch, Mth method) {
        Cls cls = method.owner;
        boolean guarded = method.woven && !method.isAbstract();
        if (!method.isStatic()) {
            receiver(mv, cls.name);
            if (guarded) {
                mv.visitInsn(Opcodes.DUP);
                mv.visitVarInsn(Opcodes.ASTORE, scratch);
            }
        }
        int slot = 2;
        for (Type argument : Type.getArgumentTypes(method.desc)) {
            char kind = kind(argument);
            mv.visitVarInsn(kind == 'L' || kind == 'S' ? Opcodes.ALOAD : argument.getOpcode(Opcodes.ILOAD), slot);
            fromJs(mv, argument);
            slot += argument.getSize();
        }
        if (guarded) {
            // Same condition as the method's own check, so the request to skip it is always consumed by it.
            String arm = "armM", desc = "(ZI)V";
            if (peerChecked(method)) {
                arm = "armP";
                desc = "(" + LPEER + "ZI)V";
                mv.visitVarInsn(Opcodes.ALOAD, scratch);
                mv.visitFieldInsn(Opcodes.GETFIELD, cls.links(), "web$pc", LPEER);
            }
            flag(mv, cls);
            constant(mv, method.id);
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, arm, desc, false);
        }
        boolean virtual = method.isAbstract() || cls.jdk && !method.name.equals("<init>");
        int opcode = method.isStatic() ? Opcodes.INVOKESTATIC : !virtual ? Opcodes.INVOKESPECIAL
            : cls.isInterface() ? Opcodes.INVOKEINTERFACE : Opcodes.INVOKEVIRTUAL;
        mv.visitMethodInsn(opcode, cls.name, method.name, method.desc, cls.isInterface());
        answer(mv, Type.getReturnType(method.desc));
    }

    void entries() {
        for (Cls cls : tableClasses) {
            for (Mth method : cls.methods.values()) {
                if (method.table) {
                    entry(method.args, method.ret, (mv, scratch) -> call(mv, scratch, method));
                }
            }
            for (Fld field : cls.fields) {
                boolean isStatic = (field.access & Opcodes.ACC_STATIC) != 0;
                Type type = Type.getType(field.desc);
                char kind = kind(type);
                if (field.get) {
                    entry("", kind, (mv, scratch) -> {
                        if (!isStatic) {
                            receiver(mv, cls.name);
                        }
                        mv.visitFieldInsn(isStatic ? Opcodes.GETSTATIC : Opcodes.GETFIELD, cls.name, field.name, field.desc);
                        answer(mv, type);
                    });
                }
                if (field.set) {
                    entry(String.valueOf(kind), 'V', (mv, scratch) -> {
                        if (!isStatic) {
                            receiver(mv, cls.name);
                        }
                        mv.visitVarInsn(kind == 'L' || kind == 'S' ? Opcodes.ALOAD : type.getOpcode(Opcodes.ILOAD), 2);
                        fromJs(mv, type);
                        mv.visitFieldInsn(isStatic ? Opcodes.PUTSTATIC : Opcodes.PUTFIELD, cls.name, field.name, field.desc);
                        mv.visitInsn(Opcodes.RETURN);
                    });
                }
            }
        }
    }

    static void nothing(MethodVisitor mv, char ret) {
        switch (ret) {
            case 'V' -> mv.visitInsn(Opcodes.RETURN);
            case 'I' -> {
                mv.visitInsn(Opcodes.ICONST_0);
                mv.visitInsn(Opcodes.IRETURN);
            }
            case 'J' -> {
                mv.visitInsn(Opcodes.LCONST_0);
                mv.visitInsn(Opcodes.LRETURN);
            }
            case 'F' -> {
                mv.visitInsn(Opcodes.FCONST_0);
                mv.visitInsn(Opcodes.FRETURN);
            }
            case 'D' -> {
                mv.visitInsn(Opcodes.DCONST_0);
                mv.visitInsn(Opcodes.DRETURN);
            }
            default -> {
                mv.visitInsn(Opcodes.ACONST_NULL);
                mv.visitInsn(Opcodes.ARETURN);
            }
        }
    }

    static void table(ClassWriter cw, String name, String args, char ret, List<Entry> entries) {
        int free = 2;
        for (int i = 0; i < args.length(); i++) {
            free += args.charAt(i) == 'J' || args.charAt(i) == 'D' ? 2 : 1;
        }
        int scratch = free;
        generate(cw, Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, name, crossing(args, ret), mv -> {
            mv.visitVarInsn(Opcodes.ILOAD, 0);
            choose(mv, 0, entries.size(), i -> entries.get(i).emit(mv, scratch), () -> nothing(mv, ret));
        });
    }

    void tables() throws IOException {
        int inFile = 0;
        ClassWriter cw = null;
        for (var group : groups.entrySet()) {
            String shape = group.getKey(), args = shape.substring(0, shape.indexOf('>'));
            char ret = shape.charAt(shape.length() - 1);
            List<Entry> entries = group.getValue();
            for (int low = 0; low < entries.size(); low += CHUNK) {
                int size = Math.min(CHUNK, entries.size() - low);
                if (cw == null || inFile + size > 5000) {
                    if (cw != null) {
                        write(tableNames.get(tableNames.size() - 1), cw);
                    }
                    tableNames.add(PKG + "T" + tableNames.size());
                    cw = start(tableNames.get(tableNames.size() - 1), OBJ);
                    inFile = 0;
                }
                inFile += size;
                table(cw, shapeName("t", args, ret) + "_" + low / CHUNK, args, ret, entries.subList(low, low + size));
            }
        }
        if (cw != null) {
            write(tableNames.get(tableNames.size() - 1), cw);
        }
    }

    // Answers of JavaScript objects to calls through an interface their engine class does not implement.

    final Set<String> skippedFallbacks = new java.util.TreeSet<>();
    int fallbacks;

    /** One class per interface, which the compiler finds by name (org.teavm.model.PeerMethods). */
    void fallback(Cls itf) throws IOException {
        Set<String> objects = Set.of("equals(Ljava/lang/Object;)Z", "hashCode()I", "toString()Ljava/lang/String;", "getClass()Ljava/lang/Class;");
        ClassWriter cw = start(FALLBACKS + itf.name.replace('/', '_'), OBJ);
        int access = Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC;
        generate(cw, access, "is", "(" + LOBJ + ")Z", mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            constant(mv, itf.index);
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, "is", "(" + LOBJ + "I)Z", false);
            mv.visitInsn(Opcodes.IRETURN);
        });
        for (Mth method : itf.methods.values()) {
            if (method.isStatic() || (method.access & Opcodes.ACC_PRIVATE) != 0 || objects.contains(method.key())) {
                continue;
            }
            if (method.id < 0 || method.js) {
                skippedFallbacks.add(itf.name + "." + method.name);
                continue;
            }
            fallbacks++;
            generate(cw, access, "js$" + method.name, "(" + LOBJ + method.desc.substring(1), mv -> {
                Label body = new Label();
                if (!method.isAbstract()) {
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    constant(mv, method.id);
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, "replaces", "(" + LOBJ + "I)Z", false);
                    mv.visitJumpInsn(Opcodes.IFEQ, body);
                }
                dispatch(mv, method);
                if (!method.isAbstract()) {
                    mv.visitLabel(body);
                    mv.visitVarInsn(Opcodes.ALOAD, 0);
                    int slot = 1;
                    for (Type argument : Type.getArgumentTypes(method.desc)) {
                        mv.visitVarInsn(argument.getOpcode(Opcodes.ILOAD), slot);
                        slot += argument.getSize();
                    }
                    mv.visitMethodInsn(Opcodes.INVOKESPECIAL, itf.name, method.name, method.desc, true);
                    mv.visitInsn(Type.getReturnType(method.desc).getOpcode(Opcodes.IRETURN));
                }
            });
        }
        write(FALLBACKS + itf.name.replace('/', '_'), cw);
    }

    void fallbacks() throws IOException {
        List<String> names = new ArrayList<>();
        for (Cls cls : tableClasses) {
            if (cls.isInterface() && (cls.access & Opcodes.ACC_ANNOTATION) == 0 && !matches(noProxy, cls.name)) {
                fallback(cls);
                names.add(FALLBACKS + cls.name.replace('/', '_'));
            }
        }
        ClassWriter cw = start(FALLBACKS + "Peers", OBJ);
        generate(cw, Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, "present", "()V", mv -> mv.visitInsn(Opcodes.RETURN));
        write(FALLBACKS + "Peers", cw);
        names.add(FALLBACKS + "Peers");
        write("META-INF/web-engine-peers.txt", (String.join("\n", names).replace('/', '.') + "\n").getBytes(StandardCharsets.UTF_8));
    }

    // Objects without a constructor call.

    final List<Cls> allocs = new ArrayList<>();

    void allocations() throws IOException {
        for (Cls cls : tableClasses) {
            if (!cls.isInterface() && ((cls.access & Opcodes.ACC_ENUM) == 0 || !anonymous(cls.name))
                    && (!cls.isAbstract() || !cls.jdk && cls.root.family)
                    && cls.methods.values().stream().anyMatch(m -> m.name.equals("<init>") && m.table)) {
                allocs.add(cls);
            }
        }
        for (int low = 0; low < allocs.size(); low += CHUNK) {
            List<Entry> entries = new ArrayList<>();
            for (Cls cls : allocs.subList(low, Math.min(allocs.size(), low + CHUNK))) {
                entries.add((mv, scratch) -> {
                    mv.visitTypeInsn(Opcodes.NEW, cls.name);
                    if (!cls.jdk) {
                        mv.visitInsn(Opcodes.DUP);
                        mv.visitVarInsn(Opcodes.ALOAD, 1);
                        mv.visitFieldInsn(Opcodes.PUTFIELD, cls.links(), "web$js", LJSO);
                    }
                    if (!cls.jdk && cls.root.family) {
                        mv.visitInsn(Opcodes.DUP);
                        mv.visitVarInsn(Opcodes.ALOAD, 2);
                        mv.visitMethodInsn(Opcodes.INVOKESTATIC, H, "peer", "(" + LJSO + ")" + LPEER, false);
                        mv.visitFieldInsn(Opcodes.PUTFIELD, cls.links(), "web$pc", LPEER);
                    }
                    mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "out", "(" + LOBJ + ")" + LJSO, false);
                    mv.visitInsn(Opcodes.ARETURN);
                });
            }
            String name = PKG + "A" + low / CHUNK;
            ClassWriter cw = start(name, OBJ);
            tableNames.add(name);
            table(cw, "a_" + low / CHUNK, "L", 'L', entries);
            write(name, cw);
        }
    }

    // A translated subclass may initialize before any compiled constructor
    // or field access. Invoke the same one-time initializer used by Wasm.
    // TeaVM supplies this method on java.lang.Class. Referencing TClass
    // directly from application code would miss the classlib intrinsics.
    void classInitializer() throws IOException {
        String name = PKG + "ClassInitExports";
        ClassWriter cw = start(name, OBJ);
        generate(cw, Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC, "x_initializeClass", "(" + LJSO + ")V", mv -> {
            mv.visitVarInsn(Opcodes.ALOAD, 0);
            mv.visitMethodInsn(Opcodes.INVOKESTATIC, REF, "in", "(" + LJSO + ")" + LOBJ, false);
            mv.visitTypeInsn(Opcodes.CHECKCAST, CLASS);
            mv.visitMethodInsn(Opcodes.INVOKEVIRTUAL, CLASS, "initialize", "()V", false);
            mv.visitInsn(Opcodes.RETURN);
        });
        tableNames.add(name);
        write(name, cw);
    }

    // Table description for JavaScript.

    final Map<String, Integer> strings = new LinkedHashMap<>();

    int string(String value) {
        Integer known = strings.get(value);
        if (known == null) {
            known = strings.size();
            strings.put(value, known);
        }
        return known;
    }

    static void quote(StringBuilder text, String value) {
        text.append('"');
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (c == '"' || c == '\\') {
                text.append('\\').append(c);
            } else if (c < 32 || c > 126) {
                text.append(String.format("\\u%04x", (int) c));
            } else {
                text.append(c);
            }
        }
        text.append('"');
    }

    /**
     * Rows [name, parent, access, kind, [interfaces], [method name, desc, access, bits...], [field name, desc, access, bits...]],
     * strings as indexes. Method bits: 1 callable, 2 checks for mods, 4 added here, 8 for JavaScript to run itself, and from
     * 16 on the number of returns in a method that notes which one it takes. Field bits: 1 readable, 2 writable.
     * Entry numbers are not stored: they count up per shape in this order, methods then fields, getter before setter.
     */
    void describe(Path file) throws IOException {
        StringBuilder rows = new StringBuilder();
        for (Cls cls : tableClasses) {
            // Mods know nothing of the port's own classes: one without entries is passed over, what it implements counts.
            String parent = cls.parent;
            Set<String> interfaces = new LinkedHashSet<>(cls.interfaces);
            for (Cls up; parent != null && parent.startsWith("net/minecraft/client/web/") && !(up = load(parent)).table; parent = up.parent) {
                interfaces.addAll(up.interfaces);
            }
            rows.append(cls.index == 0 ? "" : ",\n").append('[').append(string(cls.name)).append(',')
                .append(parent == null ? -1 : string(parent)).append(',').append(cls.access & 0x1ffff).append(',')
                .append(cls.jdk ? 1 : cls.peerable ? 2 : 0).append(",[");
            String comma = "";
            for (String itf : interfaces) {
                rows.append(comma).append(string(itf));
                comma = ",";
            }
            rows.append("],[");
            comma = "";
            for (Mth method : cls.methods.values()) {
                if (method.id >= 0) {
                    rows.append(comma).append(string(method.name)).append(',').append(string(method.desc)).append(',')
                        .append(method.access & 0xffff).append(',')
                        .append((method.table ? 1 : 0) | (method.woven || method.initializer ? 2 : 0)
                            | (method.synthetic || method.initializer ? 4 : 0) | (method.local ? 8 : 0) | (method.counted ? method.returns << 4 : 0));
                    comma = ",";
                }
            }
            rows.append("],[");
            comma = "";
            for (Fld field : cls.jdk || cls.narrow ? List.<Fld>of() : cls.fields) {
                rows.append(comma).append(string(field.name)).append(',').append(string(field.desc)).append(',')
                    .append(field.access & 0xffff).append(',').append((field.get ? 1 : 0) | (field.set ? 2 : 0));
                comma = ",";
            }
            rows.append("]]");
        }
        StringBuilder text = new StringBuilder("{\"chunk\":" + CHUNK + ",\"strings\":[");
        String comma = "";
        for (String value : strings.keySet()) {
            text.append(comma);
            quote(text, value);
            comma = ",";
        }
        text.append("],\"allocs\":[");
        comma = "";
        for (Cls cls : allocs) {
            text.append(comma).append(cls.index);
            comma = ",";
        }
        text.append("],\"sites\":{");
        comma = "";
        for (Map.Entry<String, List<String>> entry : sites.entrySet()) {
            if (entry.getValue().isEmpty()) {
                throw new IllegalStateException("No places found in " + entry.getKey());
            }
            text.append(comma);
            quote(text, entry.getKey());
            text.append(":[");
            String[] hook = siteHooks.get(entry.getKey());
            quote(text, hook[0] + hook[1]);
            String inner = ",";
            for (String key : entry.getValue()) {
                text.append(inner);
                quote(text, key);
                inner = ",";
            }
            text.append(']');
            comma = ",";
        }
        text.append("},\"captures\":{");
        comma = "";
        for (var entry : captures.entrySet()) {
            text.append(comma);
            quote(text, entry.getKey());
            text.append(":[");
            String inner = "";
            for (Capture capture : entry.getValue()) {
                if (!capture.inserted || capture.hook.id < 0 || !capture.hook.woven) {
                    throw new IllegalStateException("Missing capture in " + entry.getKey());
                }
                text.append(inner).append('[').append(capture.index).append(',');
                quote(text, capture.anchor);
                text.append(',');
                quote(text, capture.hook.key());
                text.append(',').append(capture.slots).append(']');
                inner = ",";
            }
            text.append(']');
            comma = ",";
        }
        // Classes supplied only by the browser may have no class file in the
        // pack. Their compile-time constants have no callable field getter.
        text.append("},\"constants\":{");
        comma = "";
        for (Cls cls : tableClasses) {
            if (cls.jdk || cls.narrow) continue;
            var named = only.get(cls.name);
            int mask = Opcodes.ACC_PUBLIC | Opcodes.ACC_STATIC | Opcodes.ACC_FINAL;
            boolean first = true;
            int index = 0;
            for (Fld field : cls.fields) {
                if ((field.access & mask) == mask && field.value != null
                        && !denied.contains(cls.name + "." + field.name)
                        && (named == null || named.contains(field.name))) {
                    if (first) {
                        text.append(comma).append('"').append(cls.index).append("\":{");
                        first = false;
                        comma = ",";
                    } else {
                        text.append(',');
                    }
                    text.append('"').append(index).append("\":");
                    quote(text, String.valueOf(field.value));
                }
                index += 4;
            }
            if (!first) text.append('}');
        }
        text.append("},\"classes\":[\n").append(rows).append("\n]}\n");
        Files.createDirectories(file.toAbsolutePath().getParent());
        Files.writeString(file, text);
    }

    void run(Path table) throws IOException {
        collect();
        families();
        objectMethods();
        Set<Cls> done = new HashSet<>(), doneToo = new HashSet<>();
        for (Cls cls : tableClasses) {
            mirandas(cls, done);
            defaults(cls, doneToo);
        }
        number();
        for (Cls cls : program) {
            if (!cls.name.equals(FLAGS) && !cls.name.equals(MADE)) {
                write(cls.name + ".class", weave(cls));
            }
        }
        for (Source source : inputs) {
            for (String entry : source.entries()) {
                if (!entry.endsWith(".class") && !entry.startsWith("META-INF/MANIFEST") && !written.contains(entry)) {
                    write(entry, source.read(entry));
                }
            }
        }
        flags();
        entries();
        tables();
        allocations();
        literals();
        classInitializer();
        fallbacks();
        imports();
        made();
        if (!started.equals(starts.keySet())) {
            throw new IllegalStateException("No place to start the mods in " + starts);
        }
        for (String name : List.of("EngineExports", "ArrayExports", "BufferExports", "ValueExports", "LibraryExports", "FileExports")) {
            tableNames.add(PKG + name);
        }
        write("META-INF/web-engine-table.txt", (String.join("\n", tableNames).replace('/', '.') + "\n").getBytes(StandardCharsets.UTF_8));
        describe(table);
        System.out.printf("ENGINE_WEAVER classes %d, methods %d (%d checked), entries %d in %d shapes, interface fallbacks %d (%d skipped), hook shapes %d%n",
            tableClasses.size(), ids.size(), ids.stream().filter(m -> m.woven).count(),
            groups.values().stream().mapToInt(List::size).sum(), groups.size(), fallbacks, skippedFallbacks.size(), importShapes.size());
        if (!skippedFallbacks.isEmpty()) {
            System.out.println("NO_FALLBACK " + String.join(" ", skippedFallbacks));
        }
    }

    static Source source(String path) throws IOException {
        Path file = Path.of(path);
        return Files.isDirectory(file) ? new Source(file, null) : new Source(null, new ZipFile(file.toFile()));
    }

    public static void main(String[] args) throws IOException {
        EngineWeaver tool = new EngineWeaver();
        Path table = null, target = null;
        for (int i = 0; i < args.length; i++) {
            switch (args[i]) {
                case "--config" -> tool.config(Path.of(args[++i]));
                case "--out" -> target = Path.of(args[++i]);
                case "--table" -> table = Path.of(args[++i]);
                case "--lib" -> tool.libs.add(source(args[++i]));
                default -> tool.inputs.add(source(args[i]));
            }
        }
        if (target == null || table == null || tool.inputs.isEmpty()) {
            throw new IllegalArgumentException("usage: EngineWeaver --config FILE --out JAR --table FILE [--lib JAR|DIR]... INPUT...");
        }
        Files.createDirectories(target.toAbsolutePath().getParent());
        try (ZipOutputStream out = new ZipOutputStream(new BufferedOutputStream(Files.newOutputStream(target), 1 << 20))) {
            out.setLevel(1);
            tool.out = out;
            tool.run(table);
        }
    }
}
