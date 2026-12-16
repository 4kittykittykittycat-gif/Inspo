import javax.annotation.processing.Messager;
import javax.lang.model.element.AnnotationMirror;
import javax.lang.model.element.AnnotationValue;
import javax.lang.model.element.Element;
import javax.tools.Diagnostic.Kind;

/** Exercise the JDK's default methods and enum through real interface dispatch. */
public final class CompilerProbe implements Messager {
    private String received = "";
    @Override public void printMessage(Kind kind, CharSequence message) {
        received += kind.name() + " " + message + "|";
    }
    @Override public void printMessage(Kind kind, CharSequence message, Element element) {
        if (element != null) throw new AssertionError();
        received += kind.ordinal() + " " + message + "|";
    }
    @Override public void printMessage(Kind kind, CharSequence message, Element element, AnnotationMirror annotation) {
        throw new AssertionError();
    }
    @Override public void printMessage(Kind kind, CharSequence message, Element element,
            AnnotationMirror annotation, AnnotationValue value) {
        throw new AssertionError();
    }
    public static String probe() {
        CompilerProbe recorder = new CompilerProbe();
        Messager api = recorder;
        recorder.received = Messager.class.getModule().getName() + ":" + Kind.class.getModule().getName() + "|";
        api.printError("first");
        api.printWarning("second", null);
        api.printNote("third");
        for (Kind kind : Kind.values()) {
            if (Kind.valueOf(kind.name()) != kind) throw new AssertionError();
            api.printMessage(kind, "enum");
        }
        return recorder.received;
    }
    public static void main(String[] args) {
        System.out.println(probe());
    }
}
