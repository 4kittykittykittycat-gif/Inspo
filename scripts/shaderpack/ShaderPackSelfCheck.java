package net.minecraft.client.web.shaderpack;

import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.Map;

/** Small synthetic shader pairs. Run with scripts/shaderpack/selfcheck.py. */
public final class ShaderPackSelfCheck {
	private static void require(boolean condition, String detail) {
		if (!condition) {
			throw new AssertionError(detail);
		}
	}

	private static String compact(String src) {
		return src.replaceAll("\\s+", "");
	}

	private static void numericConversions() {
		String src = """
			uint mask(uint bits) { return (bits >> 2u) & 7u; }
			void bump(inout uint bits) { bits += 1u; }
			float gain(uint arg) { return arg; }
			void main() {
				uint count = 8u;
				bump(count);
				vec3 rad = uvec3(count);
				float amount = 1.5 * count;
				amount *= mask(count);
				float factor = count > 0u ? 1.0 : count;
				uvec2 tile = uvec2(count) % 4u;
				ivec2 cell = 7 % ivec2(3);
				for (int i = 0; i < amount; i++) { rad *= gain(count); }
			}
			""";
		for (boolean gpu : new boolean[]{false, true}) {
			String out = compact(GlslTranslator.coerceIntFloat(src, "", "", gpu));
			for (String expected : new String[]{
				"return(bits>>2u)&7u;", "bump(count);", "bits+=1u;", "returnfloat(arg);",
				"rad=vec3(uvec3(count));", "1.5*float(count)", "amount*=float(mask(count));",
				"count>0u?1.0:float(count);", "gain(count);",
				gpu ? "uvec2(count)%uvec2(4u)" : "uvec2(count)%4u",
				gpu ? "ivec2(7)%ivec2(3)" : "7%ivec2(3)",
				gpu ? ";(float(i)<amount);" : ";float(i)<amount;"
			}) {
				require(out.contains(expected), "missing " + expected + " in " + out);
			}
		}
	}

	private static void globalMath() {
		String glsl = """
			const float n = length(vec3(1.0));
			const int N = 3;
			void main() { gl_FragColor = vec4(n); }
			""";
		for (boolean gpu : new boolean[]{false, true}) {
			var f = GlslTranslator.translate(glsl, false, 120, false, false, false, false, gpu, false);
			String s = compact(f.source);
			require(s.contains("constintN=3;"), s);
			require(s.contains("constfloatn=length(") == !gpu, s);
			if (gpu) {
				require(s.indexOf("n=length(") > s.indexOf("voidmain("), s);
				require(s.indexOf("n=length(") < s.indexOf("vec4(n);"), s);
			}
		}
	}

	private static GlslPreprocessor.Result preprocess(String src) {
		var result = new GlslPreprocessor(path -> src, Map.of(), Map.of()).process("/test");
		require(result.errors.isEmpty(), result.errors.toString());
		return result;
	}

	private static void interfaces() {
		String optional = "#if 0\nvarying vec3 surface;\nvoid ignored() {}\n#endif\n";
		String write = "void main() { surface = vec3(1.0); }\n";
		String read = "void main() { gl_FragColor = vec4(surface, 1.0); }\n";
		var v = preprocess(optional + write);
		var f = preprocess(optional + read);
		PackPrograms.restoreVaryings(v, f);
		for (var stage : new GlslPreprocessor.Result[]{v, f}) {
			require(stage.code.toString().startsWith("varying vec3 surface;"), stage.code.toString());
			require(stage.code.indexOf("ignored") < 0, "unrelated inactive function revived");
		}
		for (String[] pair : new String[][]{
			{optional + write, read},
			{optional + write, optional.replace("vec3", "float") + read},
			{optional + write, optional + "void main() { discard; }"},
			{optional + "void main() { vec3 surface = vec3(0); }", optional + read},
			{optional + "void main() { other_surface = vec3(1); }", optional + read},
			{optional + write, optional + optional.replace("vec3", "float") + read}
		}) {
			v = preprocess(pair[0]);
			f = preprocess(pair[1]);
			PackPrograms.restoreVaryings(v, f);
			require(v.code.indexOf("varying") < 0 && f.code.indexOf("varying") < 0, "ambiguous interface");
		}
	}

	private static void drawTargets() {
		String header = "#version 330\n/* RENDERTARGETS: 3,7,2 */\n";
		String name = "gbuffers_skybasic";
		for (String code : new String[]{"void main() { discard; }",
			"layout(location=1) out vec3 tone;\nvoid main() { tone = vec3(1.0); }"}) {
			var pack = ShaderPack.fromZipEntries("fixture", Map.of("shaders/" + name + ".fsh",
				(header + code).getBytes(StandardCharsets.UTF_8)));
			var p = new PackPrograms(pack, "minecraft:overworld", Map.of()).build(name, true, true);
			require(p.errors.isEmpty(), p.errors.toString());
			int[] expected = code.contains("discard") ? new int[0] : new int[]{-1, 7};
			require(Arrays.equals(p.drawBuffers, expected), Arrays.toString(p.drawBuffers));
		}
	}

	private static void stageTextures() {
		ShaderPack.StageWrites writes = new ShaderPack.StageWrites();
		int deferred = ShaderPack.postStage(ShaderPack.stageOf("deferred1"));
		int composite = ShaderPack.postStage(ShaderPack.stageOf("composite"));
		int last = ShaderPack.postStage(ShaderPack.stageOf("final"));
		int color = ShaderPack.colorTargetIndex("gaux1");
		int bit = 1 << color;
		require(color == ShaderPack.colorTargetIndex("colortex4"), "color alias");
		require(ShaderPack.isPostTexture("composite") && !ShaderPack.isPostTexture("final"), "explicit override");
		require(writes.initial(composite, color), "first sampler");
		writes.publish(deferred, bit, 0, 1, 0, 0);
		require(!writes.initial(deferred, color) && writes.initial(composite, color), "stage isolation");
		writes.publish(composite, bit, 0, 1, bit, 0);
		writes.publish(composite, bit, 1, 1, 0, 0);
		require(writes.initial(composite, color), "unpublished and absent outputs");
		writes.publish(composite, bit, 1, 2, 0, 0);
		require(!writes.initial(composite, color), "first published output");
		writes.publish(composite, bit, 0, 1, bit, bit);
		require(!writes.initial(last, color) && writes.initial(last, color + 1), "even flip count and final");
		writes.reset();
		require(writes.initial(deferred, color) && writes.initial(last, color), "new frame");
	}

	public static void main(String[] args) {
		numericConversions();
		globalMath();
		interfaces();
		drawTargets();
		stageTextures();
		System.out.println("Shader pack translation checks passed");
	}
}
