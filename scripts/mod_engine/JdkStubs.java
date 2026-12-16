import java.io.*; import java.net.URI; import java.nio.file.*; import java.util.*; import java.util.zip.*;
import org.objectweb.asm.*;
/** Writes java.base signatures for Mixin's type checker. The optional second
 * archive contains real java.compiler APIs for the executable class path. */
public class JdkStubs {
	public static void main(String[] a) throws Exception {
		FileSystem fs = FileSystems.getFileSystem(URI.create("jrt:/")); Path root = fs.getPath("/modules/java.base/java"); int n = 0; long total = 0;
		try (ZipOutputStream out = new ZipOutputStream(new FileOutputStream(a[0])); var walk = Files.walk(root)) {
			for (Path p : (Iterable<Path>) walk.filter(x -> x.toString().endsWith(".class")).sorted()::iterator) {
				byte[] in = Files.readAllBytes(p); ClassWriter w = new ClassWriter(0);
				String name = p.toString().substring("/modules/java.base/".length());
				if (!name.matches("java/(io|lang|math|net|nio|text|time|util)/.*")
						|| name.startsWith("java/lang/classfile") || name.startsWith("java/lang/foreign") || name.startsWith("java/lang/module")) continue;
				new ClassReader(in).accept(new ClassVisitor(Opcodes.ASM9, w) {
					@Override public AnnotationVisitor visitAnnotation(String d, boolean v) { return d.equals("Ljava/lang/FunctionalInterface;") ? super.visitAnnotation(d, v) : null; }
					@Override public void visitNestMember(String m) {} @Override public void visitNestHost(String m) {} @Override public void visitPermittedSubclass(String s) {}
					@Override public void visitInnerClass(String x, String o, String i, int acc) { if (x.equals(name.substring(0, name.length() - 6))) super.visitInnerClass(x, o, i, acc); }
					@Override public FieldVisitor visitField(int acc, String f, String d, String s, Object v) { return (acc & (Opcodes.ACC_PRIVATE | Opcodes.ACC_SYNTHETIC)) != 0 ? null : super.visitField(acc, f, d, s, v); }
					@Override public MethodVisitor visitMethod(int acc, String m, String d, String s, String[] e) { if ((acc & (Opcodes.ACC_PRIVATE | Opcodes.ACC_SYNTHETIC)) != 0 && !m.equals("<init>")) return null; super.visitMethod(acc, m, d, null, e); return null; }
				}, ClassReader.SKIP_CODE | ClassReader.SKIP_DEBUG | ClassReader.SKIP_FRAMES);
				byte[] res = w.toByteArray(); total += res.length; out.putNextEntry(new ZipEntry(name)); out.write(res); n++;
			}
		}
		System.out.println(n + " classes, " + total + " bytes, zip " + new File(a[0]).length());
		if (a.length > 1) compilerApi(fs.getPath("/modules/java.compiler"), a[1]);
	}

	private static void compilerApi(Path root, String path) throws IOException {
		try (var out = new ZipOutputStream(new FileOutputStream(path));
				var walk = Files.walk(root.resolve("javax"))) {
			for (Path p : (Iterable<Path>) walk.filter(x -> x.toString().endsWith(".class")).sorted()::iterator) {
				out.putNextEntry(new ZipEntry(root.relativize(p).toString()));
				Files.copy(p, out);
				out.closeEntry();
			}
		}
	}
}
