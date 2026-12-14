package org.teavm.model;

import java.util.ArrayDeque;
import java.util.HashMap;
import java.util.HashSet;
import java.util.Map;
import java.util.Optional;

/**
 * Interfaces that JavaScript objects can implement, in an engine linked for mods. The engine weaver writes a class
 * next to <code>Peers</code> for each such interface, named after it with underscores for the dots. Its static
 * method <code>js$NAME(Object, ...)</code> answers a call of the interface's method NAME for an object whose engine
 * class has no such method, and <code>is(Object)</code> tells whether the object's JavaScript class implements the
 * interface. Other programs have none of these classes.
 */
public final class PeerMethods {
    private static final String PACKAGE = "net.minecraft.client.web.engine.peer.";
    /** The element type of arrays whose real element type only a mod knows. */
    public static final String ANY = "net.minecraft.client.web.engine.WebAny";
    private static final ValueType OBJECT = ValueType.object("java.lang.Object");
    private final ClassReaderSource classes;
    private final boolean present;
    private final Map<MethodReference, Optional<MethodReference>> calls = new HashMap<>();

    public PeerMethods(ClassReaderSource classes) {
        this.classes = classes;
        present = classes.get(PACKAGE + "Peers") != null;
    }

    public boolean present() {
        return present;
    }

    /** What to call for an object that has no method for this interface method; null if there is nothing. */
    public MethodReference call(MethodReference method) {
        return present ? calls.computeIfAbsent(method, key -> Optional.ofNullable(findCall(key))).orElse(null) : null;
    }

    /** What to ask when an object's engine class does not implement this interface; null if nothing else can. */
    public MethodReference test(String className) {
        if (!present) {
            return null;
        }
        var cls = classes.get(holder(className));
        var result = new MethodReference(holder(className), "is", OBJECT, ValueType.BOOLEAN);
        return cls != null && cls.getMethod(result.getDescriptor()) != null ? result : null;
    }

    private MethodReference findCall(MethodReference method) {
        var start = classes.get(method.getClassName());
        if (start == null || !start.hasModifier(ElementModifier.INTERFACE)) {
            return null;
        }
        var signature = method.getDescriptor().getSignature();
        var withReceiver = new ValueType[signature.length + 1];
        withReceiver[0] = OBJECT;
        System.arraycopy(signature, 0, withReceiver, 1, signature.length);
        var descriptor = new MethodDescriptor("js$" + method.getName(), withReceiver);
        var queue = new ArrayDeque<String>();
        var seen = new HashSet<String>();
        queue.add(method.getClassName());
        while (!queue.isEmpty()) {
            var name = queue.poll();
            if (!seen.add(name)) {
                continue;
            }
            var holder = classes.get(holder(name));
            if (holder != null && holder.getMethod(descriptor) != null) {
                return new MethodReference(holder.getName(), descriptor);
            }
            var itf = classes.get(name);
            if (itf != null) {
                queue.addAll(itf.getInterfaces());
            }
        }
        return null;
    }

    private static String holder(String className) {
        return PACKAGE + className.replace('.', '_');
    }
}
