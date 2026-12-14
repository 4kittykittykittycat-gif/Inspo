// minecraft-web by chiikabu (https://github.com/chiikabu)

package org.lwjgl.sdl;

import org.lwjgl.system.Callback;

public abstract class SDL_DialogFileCallback extends Callback implements SDL_DialogFileCallbackI {
	protected SDL_DialogFileCallback() {
	}

	public static SDL_DialogFileCallback create(SDL_DialogFileCallbackI callback) {
		return callback instanceof SDL_DialogFileCallback made ? made : new Container(callback);
	}

	private static final class Container extends SDL_DialogFileCallback {
		private final SDL_DialogFileCallbackI callback;

		Container(SDL_DialogFileCallbackI callback) {
			this.callback = callback;
		}

		@Override
		public void invoke(long userdata, long files, int filter) {
			callback.invoke(userdata, files, filter);
		}
	}
}
