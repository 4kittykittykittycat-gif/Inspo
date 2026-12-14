import com.sun.source.tree.*;
import com.sun.source.util.*;
import java.io.*;
import java.nio.file.*;
import java.util.*;
import java.util.zip.*;
import javax.tools.*;
import org.objectweb.asm.*;

/** Which methods of the classes the port patches it really changed: args = list file (class TAB patched source TAB ranges), jars or folders with the compiled classes... */
public class Ported {
	record Member(int from, int to, boolean changed, int firstLine, int lastLine) {}

	public static void main(String[] a) throws Exception {
		JavaCompiler compiler = ToolProvider.getSystemJavaCompiler();
		StandardJavaFileManager files = compiler.getStandardFileManager(null, null, null);
		List<Path> roots = new ArrayList<>();
		List<ZipFile> zips = new ArrayList<>();
		for (int i = 1; i < a.length; i++) if (Files.isDirectory(Path.of(a[i]))) roots.add(Path.of(a[i])); else zips.add(new ZipFile(a[i]));
		Map<String, List<String>> nested = new HashMap<>();
		for (ZipFile z : zips) z.stream().map(ZipEntry::getName).filter(n -> n.endsWith(".class")).forEach(n -> nested.computeIfAbsent(top(n), k -> new ArrayList<>()).add(n));
		for (Path r : roots) try (var s = Files.walk(r)) { s.filter(p -> p.toString().endsWith(".class")).map(p -> r.relativize(p).toString().replace('\\', '/')).forEach(n -> nested.computeIfAbsent(top(n), k -> new ArrayList<>()).add(n)); }
		PrintStream out = new PrintStream(new FileOutputStream(FileDescriptor.out), false, "UTF-8");
		for (String line : Files.readAllLines(Path.of(a[0]))) {
			String[] p = line.split("\t", -1);
			String source = Files.readString(Path.of(p[1])).replace("\r\n", "\n");
			List<int[]> ranges = new ArrayList<>();
			if (!p[2].isEmpty()) for (String r : p[2].split(",")) { String[] q = r.split("-"); ranges.add(new int[] {Integer.parseInt(q[0]), Integer.parseInt(q[1])}); }
			JavacTask task = (JavacTask) compiler.getTask(null, files, d -> {}, List.of("-proc:none"), null, files.getJavaFileObjects(Path.of(p[1])));
			String raw = Files.readString(Path.of(p[1]));
			// Positions are the file's own; ranges are counted without carriage returns.
			int[] plain = new int[raw.length() + 1];
			int n = 0;
			for (int i = 0; i < raw.length(); i++) { plain[i] = n; if (!(raw.charAt(i) == '\r' && i + 1 < raw.length() && raw.charAt(i + 1) == '\n')) n++; }
			plain[raw.length()] = n;
			List<Member> members = new ArrayList<>();
			for (CompilationUnitTree unit : task.parse()) {
				SourcePositions pos = Trees.instance(task).getSourcePositions();
				LineMap lines = unit.getLineMap();
				new TreeScanner<Void, Void>() {
					@Override public Void visitClass(ClassTree c, Void v) {
						for (Tree m : c.getMembers()) {
							if (m instanceof ClassTree) continue;
							int from = (int) pos.getStartPosition(unit, m), to = (int) pos.getEndPosition(unit, m);
							if (from < 0 || to < 0) continue;
							members.add(new Member(plain[from], plain[to], false, (int) lines.getLineNumber(from), (int) lines.getLineNumber(to)));
						}
						return super.visitClass(c, v);
					}
				}.scan(unit, null);
			}
			// A change belongs to the innermost member around it.
			Set<Integer> hit = new HashSet<>();
			for (int[] r : ranges) {
				int best = -1;
				for (int i = 0; i < members.size(); i++) { Member m = members.get(i); if (m.from <= r[0] && r[1] <= m.to && (best < 0 || m.to - m.from < members.get(best).to - members.get(best).from)) best = i; }
				if (best >= 0) hit.add(best);
				else for (int i = 0; i < members.size(); i++) { Member m = members.get(i); if (m.from < r[1] && r[0] < m.to) hit.add(i); }
			}
			List<String> changed = new ArrayList<>(), all = new ArrayList<>();
			for (String n0 : nested.getOrDefault(p[0], List.of())) {
				byte[] b = null;
				for (Path r : roots) if (Files.exists(r.resolve(n0))) { b = Files.readAllBytes(r.resolve(n0)); break; }
				if (b == null) for (ZipFile z : zips) { ZipEntry e = z.getEntry(n0); if (e != null) { b = z.getInputStream(e).readAllBytes(); break; } }
				String cn = n0.substring(0, n0.length() - 6);
				new ClassReader(b).accept(new ClassVisitor(Opcodes.ASM9) {
					@Override public MethodVisitor visitMethod(int acc, String name, String desc, String sig, String[] ex) {
						return new MethodVisitor(Opcodes.ASM9) {
							boolean is, any;
							@Override public void visitLineNumber(int l, Label at) {
								any = true;
								int best = -1;
								for (int i = 0; i < members.size(); i++) { Member m = members.get(i); if (m.firstLine <= l && l <= m.lastLine && (best < 0 || m.to - m.from < members.get(best).to - members.get(best).from)) best = i; }
								if (best >= 0 && hit.contains(best)) is = true;
							}
							@Override public void visitEnd() { if (any) { all.add(name); if (is) changed.add(cn + "." + name + desc); } }
						};
					}
				}, 0);
			}
			out.println("C\t" + p[0] + "\t" + changed.size() + "\t" + all.size());
			for (String c : changed) out.println("M\t" + c);
		}
		out.flush();
	}

	static String top(String n) { n = n.substring(0, n.length() - 6); int i = n.indexOf('$', n.lastIndexOf('/') + 2); return i < 0 ? n : n.substring(0, i); }
}
