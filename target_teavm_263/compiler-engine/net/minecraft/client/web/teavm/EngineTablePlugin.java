// minecraft-web by chiikabu (https://github.com/chiikabu)
package net.minecraft.client.web.teavm;

import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.teavm.backend.wasm.gc.TeaVMWasmGCHost;
import org.teavm.backend.wasm.intrinsics.gc.WasmGCIntrinsic;
import org.teavm.backend.wasm.model.WasmType;
import org.teavm.backend.wasm.model.expression.WasmCall;
import org.teavm.backend.wasm.model.expression.WasmCast;
import org.teavm.backend.wasm.model.expression.WasmExternConversion;
import org.teavm.backend.wasm.model.expression.WasmExternConversionType;
import org.teavm.dependency.AbstractDependencyListener;
import org.teavm.dependency.DependencyAgent;
import org.teavm.diagnostics.ReflectionLinkageDiagnostics;
import org.teavm.model.ElementModifier;
import org.teavm.model.MethodDescriptor;
import org.teavm.model.MethodReference;
import org.teavm.model.ValueType;
import org.teavm.vm.TeaVM;
import org.teavm.vm.spi.TeaVMHost;
import org.teavm.vm.spi.TeaVMPlugin;

/** Links and exports the call table EngineWeaver generates, and supplies the bodies of Ref. */
public class EngineTablePlugin implements TeaVMPlugin {
	private static final String PKG = "net.minecraft.client.web.engine.";
	private static final String LIST = "META-INF/web-engine-table.txt";
	private static final String PEERS = "META-INF/web-engine-peers.txt";
	private static final ValueType OBJECT = ValueType.object("java.lang.Object");
	private static final ValueType STRING = ValueType.object("java.lang.String");
	private static final ValueType JS = ValueType.object("org.teavm.jso.JSObject");
	private static final String RUNTIME = "org.teavm.jso.impl.wasmgc.WasmGCJSRuntime";
	private static final MethodReference TO_JS = new MethodReference(RUNTIME, new MethodDescriptor("stringToJs", STRING, JS));
	private static final MethodReference FROM_JS = new MethodReference(RUNTIME, new MethodDescriptor("jsToString", JS, STRING));

	@Override
	public void install(TeaVMHost host) {
		TeaVMWasmGCHost gc = host.getExtension(TeaVMWasmGCHost.class);
		if (gc == null) {
			return;
		}
		if (host instanceof TeaVM vm && vm.getProblemProvider() instanceof ReflectionLinkageDiagnostics diagnostics) {
			diagnostics.setLazy(true);
		} else {
			throw new IllegalStateException("Compiler has no lazy linkage");
		}
		// Records keep Record above them, so it is Record that becomes a WebObject (see EngineWeaver).
		host.add((cls, context) -> {
			if (cls.getName().equals("java.lang.Record")) {
				cls.setParent(PKG + "WebObject");
			}
		});
		Set<String> exported = new HashSet<>();
		host.add(new AbstractDependencyListener() {
			@Override
			public void started(DependencyAgent agent) {
				for (String name : classes(agent.getClassLoader(), LIST)) {
					exported.add(name);
					link(agent, name);
				}
				// Nothing calls these in the program: the compiler puts the calls in (org.teavm.model.PeerMethods).
				for (String name : classes(agent.getClassLoader(), PEERS)) {
					link(agent, name);
				}
			}
		});
		gc.addIntrinsic(ref("out", OBJECT, JS), (call, context) -> new WasmExternConversion(WasmExternConversionType.ANY_TO_EXTERN,
			context.generate(call.getArguments().get(0))));
		gc.addIntrinsic(ref("in", JS, OBJECT), (call, context) -> new WasmCast(new WasmExternConversion(WasmExternConversionType.EXTERN_TO_ANY,
			context.generate(call.getArguments().get(0))), (WasmType.Reference) context.typeMapper().mapType(OBJECT)));
		gc.addIntrinsic(ref("outS", STRING, JS), convert(TO_JS));
		gc.addIntrinsic(ref("inS", JS, STRING), convert(FROM_JS));
		gc.addClassConsumer((context, name) -> {
			if (!exported.contains(name)) {
				return;
			}
			var cls = context.classes().get(name);
			for (var method : cls.getMethods()) {
				if (method.hasModifier(ElementModifier.STATIC) && !method.getName().startsWith("<") && method.getProgram() != null
						&& method.hasModifier(ElementModifier.STATIC) && isEntry(method.getName())) {
					context.functions().forStaticMethod(method.getReference()).setExportName(method.getName());
				}
			}
		});
	}

	private static void link(DependencyAgent agent, String name) {
		var cls = agent.getClassSource().get(name);
		if (cls == null) {
			throw new IllegalStateException("Engine class is missing: " + name);
		}
		for (var method : cls.getMethods()) {
			if (method.hasModifier(ElementModifier.STATIC) && !method.hasModifier(ElementModifier.NATIVE)
					&& !method.getName().startsWith("<")) {
				agent.linkMethod(method.getReference()).use();
			}
		}
	}

	private static boolean isEntry(String name) {
		return name.startsWith("t_") || name.startsWith("a_") || name.startsWith("c_") || name.startsWith("x_");
	}

	private static MethodReference ref(String name, ValueType... signature) {
		return new MethodReference(PKG + "Ref", new MethodDescriptor(name, signature));
	}

	private static WasmGCIntrinsic convert(MethodReference method) {
		return (call, context) -> new WasmCall(context.functions().forStaticMethod(method), context.generate(call.getArguments().get(0)));
	}

	private static List<String> classes(ClassLoader loader, String list) {
		List<String> result = new ArrayList<>();
		try (var in = loader.getResourceAsStream(list)) {
			if (in == null) {
				return result;
			}
			var reader = new BufferedReader(new InputStreamReader(in, StandardCharsets.UTF_8));
			for (String line; (line = reader.readLine()) != null;) {
				if (!line.isBlank()) {
					result.add(line.strip());
				}
			}
		} catch (IOException error) {
			throw new IllegalStateException(error);
		}
		return result;
	}
}
