// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.mixin;

import java.io.ByteArrayInputStream;
import java.io.InputStream;
import java.net.URL;
import java.util.Collection;
import java.util.Collections;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.objectweb.asm.ClassReader;
import org.objectweb.asm.tree.ClassNode;
import org.spongepowered.asm.launch.platform.container.ContainerHandleVirtual;
import org.spongepowered.asm.launch.platform.container.IContainerHandle;
import org.spongepowered.asm.logging.ILogger;
import org.spongepowered.asm.logging.Level;
import org.spongepowered.asm.logging.LoggerAdapterAbstract;
import org.spongepowered.asm.mixin.MixinEnvironment.CompatibilityLevel;
import org.spongepowered.asm.mixin.MixinEnvironment.Phase;
import org.spongepowered.asm.mixin.transformer.IMixinTransformerFactory;
import org.spongepowered.asm.service.IAdviceProvider;
import org.spongepowered.asm.service.IClassBytecodeProvider;
import org.spongepowered.asm.service.IClassProvider;
import org.spongepowered.asm.service.IClassTracker;
import org.spongepowered.asm.service.IFeatureValidator;
import org.spongepowered.asm.service.IGlobalPropertyService;
import org.spongepowered.asm.service.IMixinAuditTrail;
import org.spongepowered.asm.service.IMixinInternal;
import org.spongepowered.asm.service.IMixinService;
import org.spongepowered.asm.service.IMixinServiceBootstrap;
import org.spongepowered.asm.service.IPropertyKey;
import org.spongepowered.asm.service.ITransformer;
import org.spongepowered.asm.service.ITransformerProvider;
import org.spongepowered.asm.util.ReEntranceLock;

/** The service Mixin asks for class files, the same answers Fabric Loader gives it. */
public final class WebMixinService implements IMixinService, IClassProvider, IClassBytecodeProvider, ITransformerProvider, IClassTracker {
	private final ReEntranceLock lock = new ReEntranceLock(1);

	@Override
	public ClassNode getClassNode(String name) throws ClassNotFoundException {
		return getClassNode(name, true);
	}

	@Override
	public ClassNode getClassNode(String name, boolean runTransformers) throws ClassNotFoundException {
		return getClassNode(name, runTransformers, 0);
	}

	@Override
	public ClassNode getClassNode(String name, boolean runTransformers, int readerFlags) throws ClassNotFoundException {
		byte[] bytes = WebMixin.host.classBytes(name.replace('.', '/'));
		if (bytes == null) {
			throw new ClassNotFoundException(name);
		}
		ClassNode node = new ClassNode();
		new ClassReader(bytes).accept(node, readerFlags);
		return node;
	}

	@Override
	public URL[] getClassPath() {
		return new URL[0];
	}

	@Override
	public Class<?> findClass(String name) throws ClassNotFoundException {
		return WebMixin.host.load(name, true);
	}

	@Override
	public Class<?> findClass(String name, boolean initialize) throws ClassNotFoundException {
		return WebMixin.host.load(name, initialize);
	}

	@Override
	public Class<?> findAgentClass(String name, boolean initialize) throws ClassNotFoundException {
		return WebMixin.host.load(name, initialize);
	}

	@Override
	public String getName() {
		return "Knot/Fabric";
	}

	@Override
	public boolean isValid() {
		return true;
	}

	@Override
	public void prepare() {
	}

	@Override
	public Phase getInitialPhase() {
		return Phase.PREINIT;
	}

	@Override
	public void offer(IMixinInternal internal) {
		if (internal instanceof IMixinTransformerFactory factory) {
			WebMixin.transformer = factory.createTransformer();
		}
	}

	@Override
	public void init() {
	}

	@Override
	public void beginPhase() {
	}

	@Override
	public void checkEnv(Object bootSource) {
	}

	@Override
	public ReEntranceLock getReEntranceLock() {
		return lock;
	}

	@Override
	public IClassProvider getClassProvider() {
		return this;
	}

	@Override
	public IClassBytecodeProvider getBytecodeProvider() {
		return this;
	}

	@Override
	public ITransformerProvider getTransformerProvider() {
		return this;
	}

	@Override
	public IClassTracker getClassTracker() {
		return this;
	}

	@Override
	public IMixinAuditTrail getAuditTrail() {
		return null;
	}

	@Override
	public IFeatureValidator getFeatureValidator() {
		return IFeatureValidator.ALLOW_ALL;
	}

	@Override
	public IAdviceProvider getAdviceProvider() {
		return null;
	}

	@Override
	public Collection<String> getPlatformAgents() {
		return List.of("org.spongepowered.asm.launch.platform.MixinPlatformAgentDefault");
	}

	@Override
	public IContainerHandle getPrimaryContainer() {
		return new ContainerHandleVirtual("minecraft-web");
	}

	@Override
	public Collection<IContainerHandle> getMixinContainers() {
		return Collections.emptyList();
	}

	@Override
	public InputStream getResourceAsStream(String name) {
		byte[] bytes = WebMixin.host.resource(name);
		return bytes == null ? null : new ByteArrayInputStream(bytes);
	}

	@Override
	public String getSideName() {
		return WebMixin.client ? "CLIENT" : "SERVER";
	}

	@Override
	public CompatibilityLevel getMinCompatibilityLevel() {
		return CompatibilityLevel.JAVA_8;
	}

	@Override
	public CompatibilityLevel getMaxCompatibilityLevel() {
		return CompatibilityLevel.JAVA_25;
	}

	@Override
	public ILogger getLogger(String name) {
		return new Log(name);
	}

	@Override
	public void registerInvalidClass(String className) {
	}

	@Override
	public boolean isClassLoaded(String className) {
		return false;
	}

	@Override
	public String getClassRestrictions(String className) {
		return "";
	}

	@Override
	public Collection<ITransformer> getTransformers() {
		return Collections.emptyList();
	}

	@Override
	public Collection<ITransformer> getDelegatedTransformers() {
		return Collections.emptyList();
	}

	@Override
	public void addTransformerExclusion(String name) {
	}

	/** Names this service to Mixin. */
	public static final class Bootstrap implements IMixinServiceBootstrap {
		@Override
		public String getName() {
			return "Knot";
		}

		@Override
		public String getServiceClassName() {
			return WebMixinService.class.getName();
		}

		@Override
		public void bootstrap() {
		}
	}

	private static final class Log extends LoggerAdapterAbstract {
		Log(String name) {
			super(name);
		}

		@Override
		public String getType() {
			return "Fabric Mixin Logger";
		}

		@Override
		public void catching(Level level, Throwable error) {
			log(level, "Catching " + error, error);
		}

		@Override
		public void log(Level level, String message, Object... params) {
			FormattedMessage formatted = new FormattedMessage(message, params);
			WebMixin.host.log(level.ordinal(), formatted.getMessage(), formatted.hasThrowable() ? formatted.getThrowable() : null);
		}

		@Override
		public void log(Level level, String message, Throwable error) {
			WebMixin.host.log(level.ordinal(), message, error);
		}

		@Override
		public <T extends Throwable> T throwing(T error) {
			log(Level.WARN, "Throwing " + error, error);
			return error;
		}
	}

	/** Mixin's shared key and value store. */
	public static final class Properties implements IGlobalPropertyService {
		private record Key(String name) implements IPropertyKey {
		}

		private final Map<String, Object> values = new HashMap<>();

		@Override
		public IPropertyKey resolveKey(String name) {
			return new Key(name);
		}

		@Override
		@SuppressWarnings("unchecked")
		public <T> T getProperty(IPropertyKey key) {
			return (T) values.get(((Key) key).name());
		}

		@Override
		public void setProperty(IPropertyKey key, Object value) {
			values.put(((Key) key).name(), value);
		}

		@Override
		@SuppressWarnings("unchecked")
		public <T> T getProperty(IPropertyKey key, T defaultValue) {
			return (T) values.getOrDefault(((Key) key).name(), defaultValue);
		}

		@Override
		public String getPropertyString(IPropertyKey key, String defaultValue) {
			Object value = values.get(((Key) key).name());
			return value != null ? value.toString() : defaultValue;
		}
	}
}
