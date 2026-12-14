// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.IOException;
import java.util.Arrays;
import net.minecraft.client.web.WebSaves;
import org.teavm.classlib.java.nio.file.TVfs;
import org.teavm.jso.JSObject;
import org.teavm.runtime.fs.VirtualFile;
import org.teavm.runtime.fs.VirtualFileAccessor;

/**
 * The game's files for mods. A mod's file calls run in JavaScript and end here, so that the mod and the game see the
 * same files: a config a mod writes is the one the game reads, a world folder the game made is there for the mod.
 * The x_ prefix marks the exports. Paths arrive absolute and normalized; anything else is refused.
 */
public final class FileExports {
	private FileExports() {
	}

	/** Where the page keeps secrets. Never opened for a mod; JavaScript refuses the same names before it asks. */
	private static final String[] BLOCKED = {"auth-vault", "auth_vault", "webcraft_vault", "ms_token", "microsoft_token",
		"launcher_accounts"};

	static boolean blocked(String key) {
		String low = key.toLowerCase();
		for (String part : BLOCKED) {
			if (low.contains(part)) {
				return true;
			}
		}
		return false;
	}

	private static String clean(JSObject path) {
		String key = path == null ? null : Ref.inS(path);
		if (key == null || key.isEmpty() || key.charAt(0) != '/' || key.contains("//") || key.contains("/../")
				|| key.endsWith("/..") || key.contains("/./") || key.endsWith("/.") || key.indexOf('\\') >= 0
				|| blocked(key) || ModJarFs.inside(key)) {
			return null;
		}
		return key.length() > 1 && key.endsWith("/") ? key.substring(0, key.length() - 1) : key;
	}

	private static int kind(String key) {
		try {
			VirtualFile file = TVfs.at(key);
			return file.isDirectory() ? 2 : file.isFile() ? 1 : 0;
		} catch (RuntimeException belowAFile) {
			return 0;
		}
	}

	/** Makes a folder and the folders above it; false if a file is in the way. */
	private static boolean folders(String key) {
		if (key.equals("/")) {
			return true;
		}
		int have = kind(key);
		if (have != 0) {
			return have == 2;
		}
		String parent = TVfs.parentKey(key);
		if (!folders(parent)) {
			return false;
		}
		try {
			TVfs.at(parent).createDirectory(TVfs.nameOf(key));
		} catch (RuntimeException error) {
			return false;
		}
		return kind(key) == 2;
	}

	/** The mod jars get their place in the file system. Called once, before the game starts. */
	public static void x_fsMount() {
		ModJarFs.install();
		WebSaves.trackGameData(FileExports::gameData);
	}

	// Persistent root data for mod settings written through Files or
	// NbtIo. Only plain filenames in the virtual game directory qualify.
	static boolean gameData(String key) {
		if (key.length() < 6 || key.charAt(0) != '/' || key.charAt(1) == '.'
				|| !(key.endsWith(".dat") || key.endsWith(".nbt")) || blocked(key)) return false;
		for (int i = 1; i < key.length(); i++) {
			char ch = key.charAt(i);
			if (ch != '-' && ch != '_' && ch != '.' && !(ch >= 'a' && ch <= 'z')
					&& !(ch >= 'A' && ch <= 'Z') && !(ch >= '0' && ch <= '9')) return false;
		}
		return true;
	}

	/** 0 nothing there, 1 a file, 2 a folder. */
	public static int x_fsKind(JSObject path) {
		String key = clean(path);
		return key == null ? 0 : kind(key);
	}

	/** The bytes of a file, or null. */
	public static JSObject x_fsRead(JSObject path) {
		String key = clean(path);
		if (key == null || kind(key) != 1) {
			return null;
		}
		try {
			VirtualFileAccessor in = TVfs.at(key).createAccessor(true, false, false);
			if (in == null) {
				return null;
			}
			try {
				byte[] out = new byte[in.size()];
				int at = 0;
				while (at < out.length) {
					int count = in.read(out, at, out.length - at);
					if (count <= 0) {
						break;
					}
					at += count;
				}
				return Ref.out(at == out.length ? out : Arrays.copyOf(out, at));
			} finally {
				in.close();
			}
		} catch (IOException | RuntimeException error) {
			return null;
		}
	}

	/**
	 * Writes a file whole, or adds to its end; the folders above it are made. 1 done, 0 refused, -1 the path belongs
	 * to the other realm (the page's or the server worker's).
	 */
	public static int x_fsWrite(JSObject path, JSObject bytes, int append) {
		String key = clean(path);
		if (key == null || key.equals("/")) {
			return 0;
		}
		if (!TVfs.owns(key)) {
			return -1;
		}
		byte[] data = (byte[]) Ref.in(bytes);
		try {
			String parent = TVfs.parentKey(key);
			if (!folders(parent)) {
				return 0;
			}
			int have = kind(key);
			if (have == 2) {
				return 0;
			}
			if (have == 0) {
				TVfs.at(parent).createFile(TVfs.nameOf(key));
			}
			VirtualFileAccessor out = TVfs.at(key).createAccessor(false, true, append != 0);
			if (out == null) {
				return 0;
			}
			try {
				out.write(data, 0, data.length);
			} finally {
				out.close();
			}
			return 1;
		} catch (IOException | RuntimeException error) {
			return 0;
		}
	}

	/** The names in a folder, one to a line; null if it is no folder. */
	public static JSObject x_fsList(JSObject path) {
		String key = clean(path);
		if (key == null || kind(key) != 2) {
			return null;
		}
		String[] names = TVfs.children(TVfs.at(key));
		StringBuilder all = new StringBuilder();
		for (String name : names) {
			if (blocked(name)) {
				continue;
			}
			if (all.length() > 0) {
				all.append('\n');
			}
			all.append(name);
		}
		return Ref.outS(all.toString());
	}

	/** 1 done, 0 nothing happened, -1 the other realm's. */
	public static int x_fsMkdirs(JSObject path) {
		String key = clean(path);
		if (key == null) {
			return 0;
		}
		if (!TVfs.owns(key)) {
			return -1;
		}
		return folders(key) ? 1 : 0;
	}

	/** Deletes a file or an empty folder. 1 done, 0 nothing happened, -1 the other realm's. */
	public static int x_fsDelete(JSObject path) {
		String key = clean(path);
		if (key == null || key.equals("/") || kind(key) == 0) {
			return 0;
		}
		if (!TVfs.owns(key)) {
			return -1;
		}
		try {
			VirtualFile file = TVfs.at(key);
			if (file.isDirectory()) {
				String[] names = file.listFiles();
				if (names != null && names.length > 0) {
					return 0;
				}
			}
			return file.delete() ? 1 : 0;
		} catch (RuntimeException error) {
			return 0;
		}
	}

	/** Moves a file or folder; what is at the new place is replaced if it is a file. 1 done, 0 not, -1 other realm. */
	public static int x_fsMove(JSObject from, JSObject to) {
		String a = clean(from);
		String b = clean(to);
		if (a == null || b == null || a.equals("/") || b.equals("/") || kind(a) == 0) {
			return 0;
		}
		if (a.equals(b)) {
			return 1;
		}
		if (!TVfs.owns(a) || !TVfs.owns(b)) {
			return -1;
		}
		try {
			String parent = TVfs.parentKey(b);
			if (!folders(parent)) {
				return 0;
			}
			int there = kind(b);
			if (there == 2 || there == 1 && !TVfs.at(b).delete()) {
				return 0;
			}
			return TVfs.at(parent).adopt(TVfs.at(a), TVfs.nameOf(b)) ? 1 : 0;
		} catch (RuntimeException error) {
			return 0;
		}
	}

	/** The length of a file, -1 if there is none. */
	public static int x_fsSize(JSObject path) {
		String key = clean(path);
		return key == null || kind(key) != 1 ? -1 : TVfs.at(key).length();
	}

	/** When a file or folder last changed, in milliseconds; 0 if there is none. */
	public static double x_fsModified(JSObject path) {
		String key = clean(path);
		return key == null || kind(key) == 0 ? 0 : (double) TVfs.at(key).lastModified();
	}

	/** Whether this realm may write there: in worker mode the page and the server each own part of the tree. */
	public static int x_fsOwned(JSObject path) {
		String key = clean(path);
		return key != null && TVfs.owns(key) ? 1 : 0;
	}
}
