import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.util.HashSet;
import java.util.HexFormat;
import java.util.List;
import java.util.Set;
import java.util.TreeSet;
import java.util.zip.ZipEntry;
import java.util.zip.ZipInputStream;

import org.objectweb.asm.ClassReader;
import org.objectweb.asm.Type;
import org.objectweb.asm.tree.AnnotationNode;
import org.objectweb.asm.tree.ClassNode;
import org.objectweb.asm.tree.MethodNode;

/** Reads annotation metadata from local JARs. Never loads a mod class into the build JVM. */
public final class HookIndex {
    private final Set<String> rules = new TreeSet<>();
    private final Set<String> seen = new HashSet<>();
    private final Set<String> blocked = new HashSet<>();
    private final MessageDigest digest;
    private int classes;

    private HookIndex(Path config) throws Exception {
        digest = MessageDigest.getInstance("SHA-256");
        for (String line : Files.readAllLines(config)) {
            String[] p = line.strip().split("\\s+");
            if (p.length == 3 && p[0].equals("deny")) blocked.add(p[1] + "." + p[2]);
        }
    }

    private static List<AnnotationNode> annotations(List<AnnotationNode> a, List<AnnotationNode> b) {
        if (a == null) return b == null ? List.of() : b;
        if (b == null) return a;
        var result = new java.util.ArrayList<>(a);
        result.addAll(b);
        return result;
    }

    private static List<?> values(AnnotationNode a, String key) {
        if (a.values != null) {
            for (int i = 0; i < a.values.size(); i += 2) {
                if (key.equals(a.values.get(i))) {
                    Object value = a.values.get(i + 1);
                    return value instanceof List<?> list ? list : List.of(value);
                }
            }
        }
        return List.of();
    }

    private void add(String owner, String selector) {
        String s = selector.strip();
        if (s.startsWith("L" + owner + ";")) s = s.substring(owner.length() + 2);
        String name = s.split("\\(", 2)[0];
        if (!name.matches("(?:[\\w$]+|<init>|<clinit>)\\*?|\\*") || s.matches(".*\\s.*")) return;
        if (blocked.contains(owner + "." + name)) return;
        if (s.contains("com/mojang/authlib/") || s.contains("net/minecraft/client/User;")
                || s.contains("ProfileKeyPair") || s.contains("PrivateKey")) return;
        rules.add("mixin " + owner + " " + s);
    }

    private void inspect(byte[] bytes) {
        ClassReader reader = new ClassReader(bytes);
        ClassNode node = new ClassNode();
        reader.accept(node, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
        Set<String> targets = new HashSet<>();
        for (AnnotationNode a : annotations(node.visibleAnnotations, node.invisibleAnnotations)) {
            if (!a.desc.equals("Lorg/spongepowered/asm/mixin/Mixin;")) continue;
            for (Object v : values(a, "value")) if (v instanceof Type t) targets.add(t.getInternalName());
            for (Object v : values(a, "targets")) if (v instanceof String s) targets.add(s.replace('.', '/'));
        }
        if (targets.isEmpty()) return;
        classes++;
        for (String owner : targets) {
            if (!owner.matches("[\\w$/]+") || owner.startsWith("com/mojang/authlib/")
                    || owner.startsWith("net/minecraft/client/web/") || owner.contains("ProfileKeyPairManager")) continue;
            for (MethodNode m : node.methods) {
                for (AnnotationNode a : annotations(m.visibleAnnotations, m.invisibleAnnotations)) {
                    if (a.desc.equals("Lorg/spongepowered/asm/mixin/Overwrite;")) add(owner, m.name + m.desc);
                    for (Object v : values(a, "method")) if (v instanceof String s) add(owner, s);
                    for (Object v : values(a, "target")) {
                        if (v instanceof AnnotationNode desc && desc.desc.endsWith("/Desc;")) {
                            for (Object name : values(desc, "value")) if (name instanceof String s) add(owner, s);
                        }
                    }
                }
            }
        }
    }

    private void scan(InputStream stream, int depth) throws IOException {
        if (depth > 12) throw new IOException("Nested JAR depth exceeded");
        try (var zip = new ZipInputStream(stream)) {
            for (ZipEntry entry; (entry = zip.getNextEntry()) != null;) {
                String name = entry.getName();
                if (entry.isDirectory() || name.startsWith("META-INF/versions/")) continue;
                boolean jar = name.endsWith(".jar");
                if (!jar && !name.endsWith(".class")) continue;
                int limit = jar ? 128 << 20 : 16 << 20;
                byte[] bytes = zip.readNBytes(limit + 1);
                if (bytes.length > limit) throw new IOException("Entry too large: " + name);
                if (jar) {
                    if (seen.add(HexFormat.of().formatHex(digest.digest(bytes)))) {
                        scan(new ByteArrayInputStream(bytes), depth + 1);
                    }
                } else if (bytes.length > 8 && !name.endsWith("module-info.class")) {
                    inspect(bytes);
                }
            }
        }
    }

    public static void main(String[] args) throws Exception {
        HookIndex index = new HookIndex(Path.of(args[0]));
        for (String file : Files.readAllLines(Path.of(args[1]))) {
            if (!file.isBlank()) index.scan(Files.newInputStream(Path.of(file)), 0);
        }
        Files.write(Path.of(args[2]), index.rules);
        System.out.println(index.classes + " mixin classes, " + index.rules.size() + " distinct targets");
    }
}
