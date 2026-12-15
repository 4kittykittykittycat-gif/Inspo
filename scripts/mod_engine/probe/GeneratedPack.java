import java.io.InputStream;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.Collections;
import java.util.Optional;
import java.util.Set;
import net.minecraft.network.chat.Component;
import net.minecraft.resources.Identifier;
import net.minecraft.server.packs.PackLocationInfo;
import net.minecraft.server.packs.PackResources;
import net.minecraft.server.packs.PackType;
import net.minecraft.server.packs.PathPackResources;
import net.minecraft.server.packs.repository.PackSource;
import net.minecraft.server.packs.resources.IoSupplier;

// A generated pack with overlapping IDs in two pack types, and an adjacent
// directory with a common prefix. No mods or game assets are copied.
public final class GeneratedPack {
    private static void file(Path root, String name, String value) throws IOException {
        Path path = root.resolve(name);
        Files.createDirectories(path.getParent());
        Files.writeString(path, value);
        if (!value.equals(Files.readString(path))) throw new IOException(name);
    }

    private static String read(IoSupplier<InputStream> supplier) {
        if (supplier == null) return "-";
        try (var in = supplier.get()) {
            return new String(in.readAllBytes(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            throw new IllegalStateException(e);
        }
    }

    public static String inspect() throws IOException {
        var root = Path.of("config/pack-check/generated");
        file(root,"pack.mcmeta","meta");
        file(root,"data/sample/enchantment/nested/one.json","data-one");
        file(root,"data/sample/enchantment/two.json","data-two");
        file(root,"data/sample/enchantments/unrelated.json","other");
        file(root,"data/example/recipe/item.json","recipe");
        file(root,"assets/sample/enchantment/two.json","asset");
        file(root.resolveSibling("generated-more"),"data/wrong/recipe/none.json","neighbor");

        var info = new PackLocationInfo("example",Component.literal("Example"),PackSource.BUILT_IN,Optional.empty());
        try (PackResources pack = new PathPackResources(info,root)) {
            var data = PackType.SERVER_DATA;
            var assets = PackType.CLIENT_RESOURCES;
            Set<String> namespaces = pack.getNamespaces(data);
            var result = new ArrayList<String>();
            result.add("data="+namespaces.size()+"/"+namespaces.contains("sample")+"/"+namespaces.contains("example"));
            result.add("assets="+pack.getNamespaces(assets).size()+"/"+pack.getNamespaces(assets).contains("sample"));
            result.add("meta="+read(pack.getRootResource("pack.mcmeta")));
            var id = Identifier.parse("sample:enchantment/two.json");
            result.add("server="+read(pack.getResource(data,id)));
            result.add("client="+read(pack.getResource(assets,id)));
            result.add("missing="+read(pack.getResource(data,Identifier.parse("sample:missing.json"))));
            pack.listResources(data,"sample","enchantment",(key,supplier)->result.add(key+"="+read(supplier)));
            pack.listResources(data,"example","recipe",(key,supplier)->result.add(key+"="+read(supplier)));
            pack.listResources(assets,"sample","enchantment",(key,supplier)->result.add("asset:"+key+"="+read(supplier)));
            Collections.sort(result);
            return String.join(" ",result);
        }
    }

    public static void main(String[] args) throws Exception {
        System.out.println(inspect());
    }
}
