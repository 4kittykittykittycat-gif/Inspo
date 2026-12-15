import java.io.InputStream;
import java.util.zip.ZipFile;
import net.minecraft.SharedConstants;
import net.minecraft.core.BlockPos;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.NbtAccounter;
import net.minecraft.nbt.NbtIo;
import net.minecraft.server.Bootstrap;
import net.minecraft.util.datafix.DataFixTypes;
import net.minecraft.util.datafix.DataFixers;
import net.minecraft.world.level.block.Mirror;
import net.minecraft.world.level.block.Rotation;
import net.minecraft.world.level.levelgen.structure.templatesystem.StructureTemplate;
import net.minecraft.world.phys.Vec3;

/**
 * Check an observed structure transform using the game codecs and distance
 * rule. The archive is a data input only. Never put it on the class path.
 */
public final class AttachmentPositions {
    public static void main(String[] args) throws Exception {
        if (args.length!=7 || !(args[0].equals("vanilla") || args[0].equals("port")))
            throw new IllegalArgumentException("Expected vanilla|port JAR data/...nbt rotation x y z");
        SharedConstants.tryDetectVersion();
        if (args[0].equals("vanilla")) Bootstrap.bootStrap();
        Rotation rotation=Rotation.valueOf(args[3]);
        BlockPos start=new BlockPos(Integer.parseInt(args[4]),Integer.parseInt(args[5]),Integer.parseInt(args[6]));
        CompoundTag template;
        try (var archive=new ZipFile(args[1])) {
            var entry=archive.getEntry(args[2]);
            if (entry==null || !entry.getName().endsWith(".nbt")) throw new IllegalArgumentException("Missing template");
            try (InputStream in=archive.getInputStream(entry)) {
                template=NbtIo.readCompressed(in,NbtAccounter.create(32L<<20));
            }
        }
        int version=template.getInt("DataVersion").orElseThrow();
        CompoundTag fixed=DataFixTypes.STRUCTURE.updateToCurrentVersion(DataFixers.getDataFixer(),template,version);
        var entities=fixed.getListOrEmpty("entities");
        int checked=0;
        for (int index=0;index<entities.size();index++) {
            var info=entities.getCompoundOrEmpty(index);
            var data=info.getCompoundOrEmpty("nbt").copy();
            if (!data.contains("block_pos")) continue;
            var pos=info.read("pos",Vec3.CODEC).orElseThrow();
            var local=info.read("blockPos",BlockPos.CODEC).orElseThrow();
            var world=StructureTemplate.transform(local,Mirror.NONE,rotation,BlockPos.ZERO).offset(start);
            var point=StructureTemplate.transform(pos,Mirror.NONE,rotation,BlockPos.ZERO)
                .add(start.getX(),start.getY(),start.getZ());
            data.store("Pos",Vec3.CODEC,point);
            data.remove("UUID");
            var at=BlockPos.containing(data.read("Pos",Vec3.CODEC).orElseThrow());
            var original=data.read("block_pos",BlockPos.CODEC).orElseThrow();
            // Vanilla StructureTemplate.placeEntities also writes block_pos.
            data.store("block_pos",BlockPos.CODEC,world);
            var attached=data.read("block_pos",BlockPos.CODEC).orElseThrow();
            if (!attached.equals(world) || !attached.closerThan(at,16.0))
                throw new AssertionError("Invalid transformed position "+attached+" at "+at);
            System.out.println("POSITION "+index+" "+data.getStringOr("id","")+" entity="+at.toShortString()
                +" original="+original.toShortString()+" valid="+original.closerThan(at,16.0)
                +" transformed="+attached.toShortString());
            checked++;
        }
        if (checked==0) throw new AssertionError("No block attachments");
    }
}
