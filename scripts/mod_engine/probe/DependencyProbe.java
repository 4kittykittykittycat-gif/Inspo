import java.io.InputStream;
import java.nio.file.Path;
import java.util.Collection;
import java.util.List;
import java.util.zip.ZipFile;
import net.fabricmc.loader.api.FabricLoader;
import net.fabricmc.loader.api.Version;
import net.fabricmc.loader.api.metadata.ModDependency;
import net.fabricmc.loader.api.metadata.ModMetadata;
import net.fabricmc.loader.impl.metadata.DependencyOverrides;
import net.fabricmc.loader.impl.metadata.ModMetadataParser;
import net.fabricmc.loader.impl.metadata.VersionOverrides;

/** Compare a loaded Fabric mod's dependency view to Fabric's parser on the same jar. */
public final class DependencyProbe {
    public static String loaded(String id) throws Exception {
        return describe(FabricLoader.getInstance().getModContainer(id).orElseThrow().getMetadata());
    }

    private static String describe(ModMetadata meta) throws Exception {
        Collection<ModDependency> deps = meta.getDependencies();
        if (deps != meta.getDependencies()) throw new AssertionError("unstable metadata");
        StringBuilder value = new StringBuilder(meta.getId());
        value.append('/').append(deps.stream().map(ModDependency::getModId).distinct().count());
        value.append('/').append(deps.stream().anyMatch(d -> d.getKind().isPositive() && "minecraft".equals(d.getModId())));
        Version low = Version.parse("1.2.3"), high = Version.parse("26.3");
        for (ModDependency d : deps) {
            value.append('|').append(d).append('/').append(d.getVersionRequirements().size())
                .append(d.matches(low) ? '+' : '-').append(d.matches(high) ? '+' : '-');
        }
        try {
            deps.clear();
            throw new AssertionError("mutable metadata");
        } catch (UnsupportedOperationException expected) {
            return value.toString();
        }
    }

    public static void main(String[] args) throws Exception {
        VersionOverrides versions = new VersionOverrides();
        DependencyOverrides overrides = new DependencyOverrides(Path.of(args[0]));
        for (int i = 1; i < args.length; i++) {
            try (ZipFile jar = new ZipFile(args[i]); InputStream in = jar.getInputStream(jar.getEntry("fabric.mod.json"))) {
                ModMetadata meta = ModMetadataParser.parseMetadata(in, args[i], List.of(), versions, overrides, false);
                System.out.println("DEPENDENCIES " + describe(meta));
            }
        }
    }
}
