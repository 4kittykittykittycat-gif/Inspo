// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import com.llamalad7.mixinextras.MixinExtrasBootstrap;
import com.llamalad7.mixinextras.utils.ClassGenUtils;
import java.lang.reflect.Method;
import java.util.ArrayList;
import java.util.Collection;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.ClassWriter;
import org.objectweb.asm.tree.ClassNode;
import org.spongepowered.asm.launch.MixinBootstrap;
import org.spongepowered.asm.mixin.FabricUtil;
import org.spongepowered.asm.mixin.MixinEnvironment;
import org.spongepowered.asm.mixin.Mixins;
import org.spongepowered.asm.mixin.extensibility.IMixinConfig;
import org.spongepowered.asm.mixin.extensibility.IMixinErrorHandler;
import org.spongepowered.asm.mixin.extensibility.IMixinInfo;
import org.spongepowered.asm.mixin.transformer.Config;
import org.spongepowered.asm.mixin.transformer.IMixinTransformer;
import org.spongepowered.asm.mixin.transformer.throwables.InvalidMixinException;
import org.spongepowered.asm.transformers.MixinClassWriter;

/** Runs the Mixin library on class files: configurations in, transformed classes out. */
public final class WebMixin {
	/** What the page supplies: the class files and resources of the game, its libraries and the mods. */
	public interface Host {
		byte[] classBytes(String internalName);

		/** Stable native FabricLoader mode (0 or 1), or -1 if the loader or callback classes may change. */
		int developmentMode();

		/** Mojang's own class file of a class this port patches; null for any other class. */
		byte[] officialBytes(String internalName);

		/** The methods of such a class that have the port's body in classBytes, as name and descriptor. */
		String[] changed(String internalName);

		byte[] resource(String path);

		Class<?> load(String name, boolean initialize) throws ClassNotFoundException;

		void log(int level, String message, Throwable error);

		/** A mixin that did not fit its target and was left out; target is null when it failed before any was tried. */
		void failed(String target, String mixin, String config, Throwable error);
	}

	static Host host;
	static boolean client;
	static IMixinTransformer transformer;
	private static final Map<String, String> MODS = new HashMap<>();
	private static final Map<String, Integer> COMPATIBILITY = new HashMap<>();
	private static final List<IMixinConfig> CONFIGS = new ArrayList<>();
	private static String[] edits;
	private static byte[] base;
	private static String[] restored;

	private WebMixin() {
	}

	public static void start(Host host, boolean client) {
		WebMixin.host = host;
		WebMixin.client = client;
		System.setProperty("mixin.bootstrapService", WebMixinService.Bootstrap.class.getName());
		System.setProperty("mixin.service", WebMixinService.class.getName());
		MixinBootstrap.init();
		Mixins.registerErrorHandlerClass(Errors.class.getName());
	}

	public static void addConfig(String name, String modId, int compatibility) {
		Mixins.addConfiguration(name);
		MODS.put(name, modId);
		COMPATIBILITY.put(name, compatibility);
	}

	public static void finish() throws ReflectiveOperationException {
		for (Config config : Mixins.getConfigs()) {
			CONFIGS.add(config.getConfig());
			String mod = MODS.get(config.getName());
			if (mod != null) {
				config.getConfig().decorate(FabricUtil.KEY_MOD_ID, mod);
				config.getConfig().decorate(FabricUtil.KEY_COMPATIBILITY, COMPATIBILITY.get(config.getName()));
			}
		}
		Method gotoPhase = MixinEnvironment.class.getDeclaredMethod("gotoPhase", MixinEnvironment.Phase.class);
		gotoPhase.setAccessible(true);
		gotoPhase.invoke(null, MixinEnvironment.Phase.INIT);
		gotoPhase.invoke(null, MixinEnvironment.Phase.DEFAULT);
		MixinExtrasBootstrap.init();
	}

	/** The classes the configurations change; mixins may still add helper classes of their own. */
	public static String[] targets() {
		List<String> result = new ArrayList<>();
		for (IMixinConfig config : CONFIGS) {
			result.addAll(config.getTargets());
		}
		return result.stream().distinct().sorted().toArray(String[]::new);
	}

	/** The packages mixins live in. Classes there get their last touch from Mixin too: bodies for static accessors. */
	public static String[] packages() {
		return CONFIGS.stream().map(IMixinConfig::getMixinPackage).distinct().sorted().toArray(String[]::new);
	}

	/**
	 * Applies the mixins of one class; the same array comes back when there are none. A mixin that does not fit gets
	 * Mojang's bodies for the methods it names, and when that does not help either it is left out and reported, so it
	 * cannot take those of other mods with it.
	 */
	public static byte[] transform(String name, byte[] bytes) {
		edits = restored = null;
		base = null;
		Official official = null;
		byte[] from = bytes;
		for (boolean looked = false;;) {
			try {
				byte[] result = apply(name, from);
				if (result != from && from != bytes) {
					base = from;
					restored = official.bodies();
				}
				return result == from ? bytes : result;
			} catch (Error error) {
				List<List<IMixinInfo>> lists = mixinsFor(name);
				IMixinInfo culprit = culprit(lists, error);
				if (culprit == null) {
					culprit = search(lists, name, from);
				}
				if (culprit == null) {
					throw error;
				}
				if (!looked) {
					looked = true;
					official = Official.of(name, bytes);
				}
				byte[] other = official == null ? null : official.with(culprit, error);
				if (other == null) {
					for (List<IMixinInfo> list : lists) {
						list.remove(culprit);
					}
					host.failed(name, culprit.getClassName(), culprit.getConfig().getName(), error);
					other = official == null ? null : official.without(culprit);
				}
				if (other != null) {
					from = other;
				}
			}
		}
	}

	private static byte[] apply(String name, byte[] bytes) {
		MixinEnvironment environment = MixinEnvironment.getCurrentEnvironment();
		if (!transformer.couldTransformClass(environment, name)) {
			return bytes;
		}
		ClassNode node = new ClassNode();
		new ClassReader(bytes).accept(node, ClassReader.EXPAND_FRAMES);
		Edits before = new Edits(node);
		if (!transformer.transformClass(environment, name, node)) {
			return bytes;
		}
		edits = before.of(node);
		ClassWriter writer = new MixinClassWriter(ClassWriter.COMPUTE_MAXS);
		node.accept(writer);
		return writer.toByteArray();
	}

	/** What the last transform did to the methods of the class, see Edits. */
	public static String[] edits() {
		return edits;
	}

	/** What edits() compares with when it is not the class file transform was given: one with bodies of Mojang's. */
	public static byte[] base() {
		return base;
	}

	/** The methods that have Mojang's body in base(), and their lambdas: those with the method they belong to after a space. */
	public static String[] restored() {
		return restored;
	}

	/** Mixin's own lists of what applies to a class, one for each configuration. */
	@SuppressWarnings("unchecked")
	private static List<List<IMixinInfo>> mixinsFor(String name) {
		List<List<IMixinInfo>> result = new ArrayList<>();
		for (IMixinConfig config : CONFIGS) {
			if (!config.getTargets().contains(name)) {
				continue;
			}
			try {
				Method method = config.getClass().getMethod("getMixinsFor", String.class);
				method.setAccessible(true);
				result.add((List<IMixinInfo>) method.invoke(config, name));
			} catch (ReflectiveOperationException e) {
				throw new IllegalStateException(e);
			}
		}
		return result;
	}

	private static IMixinInfo culprit(List<List<IMixinInfo>> lists, Throwable error) {
		for (Throwable cause = error; cause != null; cause = cause.getCause()) {
			IMixinInfo named = cause instanceof InvalidMixinException invalid ? invalid.getMixin() : null;
			int length = 0;
			String message = String.valueOf(cause.getMessage());
			IMixinInfo found = null;
			for (List<IMixinInfo> list : lists) {
				for (IMixinInfo mixin : list) {
					if (mixin == named) {
						return mixin;
					}
					String text = mixin.getConfig().getName() + ":" + mixin.getName();
					if (text.length() > length && message.contains(text)) {
						length = text.length();
						found = mixin;
					}
				}
			}
			if (found != null) {
				return found;
			}
		}
		return null;
	}

	/** When an error does not say which mixin it is about: the first one the others do without. */
	private static IMixinInfo search(List<List<IMixinInfo>> lists, String name, byte[] bytes) {
		for (List<IMixinInfo> list : lists) {
			for (IMixinInfo mixin : new ArrayList<>(list)) {
				int index = list.indexOf(mixin);
				list.remove(index);
				try {
					apply(name, bytes);
					return mixin;
				} catch (Error e) {
					continue;
				} finally {
					list.add(index, mixin);
				}
			}
		}
		return null;
	}

	/** The classes MixinExtras wrote while transforming, by name. */
	public static Map<String, byte[]> extras() {
		return ClassGenUtils.getDefinitions();
	}

	/** A class the mixins made up themselves, such as an @Args holder; null when it is not one of those. */
	public static byte[] generate(String name) {
		return transformer.generateClass(MixinEnvironment.getCurrentEnvironment(), name);
	}

	static Collection<String> mods() {
		return MODS.values();
	}

	/** Lets Mixin go on without a mixin it cannot prepare; what goes wrong when applying is for transform to sort out. */
	public static final class Errors implements IMixinErrorHandler {
		@Override
		public ErrorAction onPrepareError(IMixinConfig config, Throwable error, IMixinInfo mixin, ErrorAction action) {
			host.failed(null, mixin == null ? null : mixin.getClassName(), config.getName(), error);
			return ErrorAction.WARN;
		}

		@Override
		public ErrorAction onApplyError(String target, Throwable error, IMixinInfo mixin, ErrorAction action) {
			return ErrorAction.ERROR;
		}
	}
}
