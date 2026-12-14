// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.engine;

import java.io.IOException;
import org.teavm.jso.JSObject;
import org.teavm.runtime.fs.VirtualFile;
import org.teavm.runtime.fs.VirtualFileAccessor;
import org.teavm.runtime.fs.VirtualFileSystem;
import org.teavm.runtime.fs.VirtualFileSystemProvider;

/**
 * The files inside mod jars, which JavaScript keeps. A mod hands the game paths into its jar (a resource pack, a
 * model, a data file) and the game opens them like any other path, so they have a place in its file system. Nothing
 * there can be written.
 */
final class ModJarFs implements VirtualFileSystem {
	static final String ROOT = "/_modjar";

	private final VirtualFileSystem under;

	private ModJarFs(VirtualFileSystem under) {
		this.under = under;
	}

	static boolean inside(String key) {
		return key.startsWith(ROOT) && (key.length() == ROOT.length() || key.charAt(ROOT.length()) == '/');
	}

	/** Before the game starts, so that whatever it wraps its file system in later sits on top of this. */
	static void install() {
		VirtualFileSystem now = VirtualFileSystemProvider.getInstance();
		if (!(now instanceof ModJarFs)) {
			VirtualFileSystemProvider.setInstance(new ModJarFs(now));
		}
	}

	@Override
	public String getUserDir() {
		return under.getUserDir();
	}

	@Override
	public VirtualFile getFile(String path) {
		if (path != null && inside(path)) {
			String key = path;
			while (key.length() > ROOT.length() && key.charAt(key.length() - 1) == '/') {
				key = key.substring(0, key.length() - 1);
			}
			return new Entry(key);
		}
		return under.getFile(path);
	}

	@Override
	public boolean isWindows() {
		return under.isWindows();
	}

	@Override
	public String canonicalize(String path) {
		return under.canonicalize(path);
	}

	private static final class Entry implements VirtualFile {
		private final String key;

		Entry(String key) {
			this.key = key;
		}

		@Override
		public String getName() {
			return key.substring(key.lastIndexOf('/') + 1);
		}

		@Override
		public boolean isDirectory() {
			return Host.fileKind(Ref.outS(key)) == 2;
		}

		@Override
		public boolean isFile() {
			return Host.fileKind(Ref.outS(key)) == 1;
		}

		@Override
		public String[] listFiles() {
			JSObject names = Host.fileList(Ref.outS(key));
			if (names == null) {
				return null;
			}
			String all = Ref.inS(names);
			return all.isEmpty() ? new String[0] : all.split("\n");
		}

		@Override
		public VirtualFileAccessor createAccessor(boolean readable, boolean writable, boolean append) {
			if (writable) {
				return null;
			}
			JSObject bytes = Host.fileRead(Ref.outS(key));
			return bytes == null ? null : new Reading((byte[]) Ref.in(bytes));
		}

		@Override
		public boolean createFile(String name) throws IOException {
			throw new IOException("a mod's own files cannot be changed: " + key + "/" + name);
		}

		@Override
		public boolean createDirectory(String name) {
			return false;
		}

		@Override
		public boolean delete() {
			return false;
		}

		@Override
		public boolean adopt(VirtualFile file, String name) {
			return false;
		}

		@Override
		public boolean canRead() {
			return true;
		}

		@Override
		public boolean canWrite() {
			return false;
		}

		@Override
		public long lastModified() {
			return 0;
		}

		@Override
		public boolean setLastModified(long time) {
			return false;
		}

		@Override
		public boolean setReadOnly(boolean readOnly) {
			return readOnly;
		}

		@Override
		public int length() {
			return Math.max(0, Host.fileSize(Ref.outS(key)));
		}
	}

	private static final class Reading implements VirtualFileAccessor {
		private final byte[] data;
		private int at;

		Reading(byte[] data) {
			this.data = data;
		}

		@Override
		public int read(byte[] buffer, int offset, int limit) {
			int count = Math.max(0, Math.min(data.length - at, limit));
			if (count > 0) {
				System.arraycopy(data, at, buffer, offset, count);
				at += count;
			}
			return count;
		}

		@Override
		public void write(byte[] buffer, int offset, int limit) throws IOException {
			throw new IOException("a mod's own files cannot be changed");
		}

		@Override
		public int tell() {
			return at;
		}

		@Override
		public void seek(int target) {
			at = target;
		}

		@Override
		public void skip(int amount) {
			at += amount;
		}

		@Override
		public int size() {
			return data.length;
		}

		@Override
		public void resize(int size) throws IOException {
			throw new IOException("a mod's own files cannot be changed");
		}

		@Override
		public void close() {
		}

		@Override
		public void flush() {
		}
	}
}
