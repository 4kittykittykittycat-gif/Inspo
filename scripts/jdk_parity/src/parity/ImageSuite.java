package parity;

import java.awt.Point;
import java.awt.Rectangle;
import java.awt.color.ColorSpace;
import java.awt.image.BufferedImage;
import java.awt.image.DataBuffer;
import java.awt.image.DataBufferByte;
import java.awt.image.Raster;
import java.awt.image.WritableRaster;
import java.io.ByteArrayInputStream;
import java.util.Arrays;
import java.util.Iterator;
import java.util.Locale;
import java.util.function.Consumer;
import javax.imageio.*;
import javax.imageio.event.IIOReadProgressListener;
import javax.imageio.metadata.IIOMetadata;
import javax.imageio.spi.ImageReaderSpi;
import javax.imageio.stream.ImageInputStream;

public final class ImageSuite {
    static final class Provider extends ImageReaderSpi {
        Object extension;
        Provider() {
            super("Webcraft", "1", new String[]{"Demo"}, new String[]{"demo"},
                new String[]{"image/example"}, Reader.class.getName(), new Class<?>[]{ImageInputStream.class},
                null, false, null, null, null, null, false, null, null, null, null);
        }
        public ImageReader createReaderInstance(Object ext) {
            extension = ext;
            return new Reader(this);
        }
        public String getDescription(Locale locale) { return "Test provider"; }
        public boolean canDecodeInput(Object source) { return source instanceof ImageInputStream; }
    }

    static final class Reader extends ImageReader {
        int inputs;
        Reader(Provider p) { super(p); }
        public void setInput(Object source, boolean forward, boolean ignore) {
            ++inputs;
            super.setInput(source, forward, ignore);
        }
        public int getNumImages(boolean search) { return 1; }
        public int getWidth(int i) { return 5; }
        public int getHeight(int i) { return 7; }
        public Iterator<ImageTypeSpecifier> getImageTypes(int i) {
            return java.util.Collections.singleton(ImageTypeSpecifier.createFromBufferedImageType(6)).iterator();
        }
        public IIOMetadata getStreamMetadata() { return null; }
        public IIOMetadata getImageMetadata(int i) { return null; }
        public BufferedImage read(int i, ImageReadParam param) {
            processImageStarted(i);
            processWarningOccurred("chunk");
            processImageProgress(50f);
            BufferedImage image = getImageTypes(i).next().createBufferedImage(5, 7);
            image.setRGB(0, 0, 0x12131415);
            processImageComplete();
            return image;
        }
        static String region(ImageReadParam param, BufferedImage dest) {
            Rectangle s = new Rectangle(), d = new Rectangle();
            computeRegions(param, 20, 18, dest, s, d);
            return rect(s) + ">" + rect(d);
        }
    }

    static String rect(Rectangle r) { return r.x + "," + r.y + "," + r.width + "," + r.height; }

    static final class Progress implements IIOReadProgressListener {
        String seen = "";
        public void sequenceStarted(ImageReader r, int i) { seen += "S"; }
        public void sequenceComplete(ImageReader r) { seen += "E"; }
        public void imageStarted(ImageReader r, int i) { seen += "I" + i; }
        public void imageProgress(ImageReader r, float f) { seen += "P" + (int)f; }
        public void imageComplete(ImageReader r) { seen += "C"; }
        public void thumbnailStarted(ImageReader r, int a, int b) { seen += "T"; }
        public void thumbnailProgress(ImageReader r, float f) { seen += "p"; }
        public void thumbnailComplete(ImageReader r) { seen += "c"; }
        public void readAborted(ImageReader r) { seen += "A"; }
    }

    static void check(String name, Consumer<String> out, Case run) {
        try { out.accept("image." + name + "=" + run.get()); }
        catch (Throwable e) { out.accept("image." + name + "!" + e.getClass().getName()); }
    }
    interface Case { Object get() throws Exception; }
    public static void run(Consumer<String> out) {
        check("factory",out,()->{
            Provider p=new Provider();
            Reader r=(Reader)p.createReaderInstance();
            return (p.extension==null)+"/"+(r.getOriginatingProvider()==p)+"/"+r.getFormatName()
                +"/"+p.getVendorName()+"/"+p.getVersion()+"/"+p.getInputTypes()[0].getName();
        });
        check("input",out,()->{
            Reader r=(Reader)new Provider().createReaderInstance();
            try (ImageInputStream in=ImageIO.createImageInputStream(new ByteArrayInputStream(new byte[]{12,34}))) {
                r.setInput(in);
                r.setInput(in,true);
                r.setInput(in,false,true);
                return r.inputs+"/"+r.isSeekForwardOnly()+"/"+r.isIgnoringMetadata()+"/"+(r.getInput()==in);
            }
        });
        check("notifications",out,()->{
            Reader reader=new Reader(new Provider());
            Progress p=new Progress();
            reader.addIIOReadProgressListener(p);
            reader.addIIOReadWarningListener((r,s)->p.seen+="/"+s+"/");
            int pixel=reader.read(0).getRGB(0,0);
            reader.removeIIOReadProgressListener(p);
            reader.removeAllIIOReadWarningListeners();
            reader.read(0);
            return p.seen+"/"+pixel;
        });
        check("registry",out,()->{
            var registry=javax.imageio.spi.IIORegistry.getDefaultInstance();
            Provider p=new Provider();
            registry.registerServiceProvider(p);
            try {
                ImageReader r=ImageIO.getImageReadersBySuffix("DEMO").next();
                ImageReader named=ImageIO.getImageReadersByFormatName("demo").next();
                ImageReader mime=ImageIO.getImageReadersByMIMEType("image/example").next();
                BufferedImage image=ImageIO.read(new ByteArrayInputStream(new byte[]{12,34}));
                return (r.getOriginatingProvider()==p)+"/"+(named.getOriginatingProvider()==p)+"/"
                    +(mime.getOriginatingProvider()==p)+"/"+image.getRGB(0,0);
            } finally { registry.deregisterServiceProvider(p); }
        });
        check("unsupported",out,()->{
            var b=new ByteArrayInputStream(new byte[]{1,2,3,4,5,6,7,8,9});
            return (ImageIO.read(b)==null)+"/"+ImageIO.write(new BufferedImage(1,1,1),"unknown",new java.io.ByteArrayOutputStream());
        });
        check("specifier",out,()->{
            var s=ImageTypeSpecifier.createFromBufferedImageType(6);
            var m=(java.awt.image.ComponentSampleModel)s.getSampleModel(42,28);
            return s.getSampleModel().getNumDataElements()+"/"+s.getNumBands()+"/"+m.getWidth()+"/"
                +m.getHeight()+"/"+m.getScanlineStride()+"/"+Arrays.toString(m.getSampleSize());
        });
        check("model",out,()->{
            var m=(java.awt.image.ComponentSampleModel)new BufferedImage(3,2,6).getRaster().getSampleModel();
            return m.getWidth()+"/"+m.getHeight()+"/"+m.getScanlineStride()+"/"+m.getPixelStride()+"/"
                +Arrays.toString(m.getBandOffsets())+"/"+m.getDataType()+"/"+m.getNumDataElements();
        });
        check("png",out,()->{
            var i=new BufferedImage(3,1,6);
            i.setRGB(0,0,3,1,new int[]{0x40ff0102,0x7f132032,0xff123456},0,3);
            var bytes=new java.io.ByteArrayOutputStream();
            ImageIO.write(i,"png",bytes);
            var copy=ImageIO.read(new ByteArrayInputStream(bytes.toByteArray()));
            return Arrays.toString(copy.getRGB(0,0,3,1,null,0,3));
        });
        check("fullRegion",out,()->Reader.region(null,null));
        check("cropped",out,()->{
            ImageReadParam p=new ImageReadParam();
            p.setSourceRegion(new Rectangle(2,4,16,11));
            p.setSourceSubsampling(3,2,1,1);
            p.setDestinationOffset(new Point(-1,2));
            return Reader.region(p,new BufferedImage(3,5,6));
        });
        check("empty",out,()->{
            ImageReadParam p=new ImageReadParam();
            p.setSourceRegion(new Rectangle(50,60,1,1));
            return Reader.region(p,null);
        });

        for (int type : new int[]{1,2,3,4,5,6,7}) {
            check("raster"+type,out,()->{
                ImageTypeSpecifier spec=ImageTypeSpecifier.createFromBufferedImageType(type);
                BufferedImage image=spec.createBufferedImage(3,2);
                image.setRGB(2,1,0x80402010);
                WritableRaster r=image.getWritableTile(0,0);
                String initial=Arrays.toString(r.getPixel(2,1,(int[])null));
                r.setSample(2,1,1,19);
                if (image.getAlphaRaster()!=null) image.getAlphaRaster().setSample(2,1,0,96);
                return spec.getBufferedImageType()+"/"+r.getNumBands()+"/"+r.getTransferType()+"/"
                    +r.getDataBuffer().getSize()+"/"+image.getColorModel().hasAlpha()+"/"
                    +image.getColorModel().getColorSpace().isCS_sRGB()+"/"+initial+"/"+image.getRGB(2,1);
            });
        }
        check("convert",out,()->{
            var image=new BufferedImage(2,1,BufferedImage.TYPE_INT_ARGB);
            image.setRGB(0,0,0xff403020);
            image.setRGB(1,0,0x80402010);
            var dest=new BufferedImage(2,1,BufferedImage.TYPE_4BYTE_ABGR);
            var op=new java.awt.image.ColorConvertOp((java.awt.RenderingHints)null);
            var result=op.filter(image,dest);
            return (result==dest)+"/"+Arrays.toString(result.getRGB(0,0,2,1,null,0,2));
        });
        check("convertRaster",out,()->{
            var source=new BufferedImage(2,1,BufferedImage.TYPE_3BYTE_BGR);
            source.setRGB(1,0,0xff123456);
            var space=ColorSpace.getInstance(ColorSpace.CS_sRGB);
            var op=new java.awt.image.ColorConvertOp(space,space,null);
            var dest=op.filter(source.getRaster(),null);
            return dest.getNumBands()+"/"+Arrays.toString(dest.getPixel(1,0,(int[])null));
        });
        check("abgr",out,()->{
            BufferedImage image=new BufferedImage(2,2,BufferedImage.TYPE_4BYTE_ABGR);
            image.setRGB(0,0,0x40d0e0ff);
            WritableRaster r=image.getRaster();
            byte[] raw=((DataBufferByte)r.getDataBuffer()).getData();
            byte[] pixel=(byte[])r.getDataElements(0,0,null);
            r.setDataElements(1,1,pixel);
            raw[3]=100;
            return Arrays.toString(raw)+"/"+Arrays.toString(pixel)+"/"+image.getRGB(0,0)+"/"+image.getRGB(1,1);
        });
        check("bands",out,()->{
            WritableRaster r=Raster.createInterleavedRaster(DataBuffer.TYPE_BYTE,3,2,10,3,
                new int[]{2,1,0},new Point(5,7));
            WritableRaster sub=r.createWritableChild(6,8,2,1,-3,-4,new int[]{2,0});
            sub.setPixel(-3,-4,new int[]{234,16});
            sub.setSample(-2,-4,1,78);
            return rect(sub.getBounds())+"/"+r.getDataBuffer().getSize()+"/"
                +Arrays.toString(r.getPixels(6,8,2,1,(int[])null));
        });
        check("paste",out,()->{
            WritableRaster r=Raster.createInterleavedRaster(DataBuffer.TYPE_BYTE,2,2,3,null);
            r.setPixels(0,0,2,2,new int[]{88,90,92,11,22,33,44,55,66,77,88,99});
            WritableRaster dest=Raster.createPackedRaster(DataBuffer.TYPE_INT,2,2,
                new int[]{0xff0000,0xff00,0xff},null);
            dest.setRect(-1,1,r);
            return Arrays.toString(dest.getPixels(0,0,2,2,(int[])null))+"/"
                +Arrays.toString((int[])dest.getDataElements(0,1,2,1,null));
        });
        check("subimage",out,()->{
            BufferedImage i=new BufferedImage(4,3,6);
            BufferedImage sub=i.getSubimage(1,1,2,2);
            sub.setRGB(0,0,2,2,new int[]{-11,-12,-13,-14},0,2);
            WritableRaster copy=(WritableRaster)i.getData();
            copy.setSample(1,1,3,10);
            return Arrays.toString(i.getRGB(1,1,2,2,null,0,2))+"/"+copy.getSample(1,1,3);
        });
        check("colors",out,()-> {
            ColorSpace s=ColorSpace.getInstance(ColorSpace.CS_sRGB);
            ColorSpace g=ColorSpace.getInstance(ColorSpace.CS_GRAY);
            return s.getType()+"/"+s.getNumComponents()+"/"+(s==ColorSpace.getInstance(ColorSpace.CS_sRGB))
                +"/"+g.getType()+"/"+g.getNumComponents()+"/"+g.isCS_sRGB();
        });
        check("bounds",out,()->new BufferedImage(1,2,5).getRaster().getSample(1,1,0));
        check("invalid",out,()->ImageTypeSpecifier.createFromBufferedImageType(17));
    }

    public static void main(String[] args) {
        run(System.out::println);
    }
}
