package org.teavm.backend.wasm.gc.vtable;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.BitSet;
import java.util.Collection;
import java.util.Comparator;
import java.util.HashMap;
import java.util.LinkedHashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.TreeSet;
import java.util.function.Predicate;
import org.teavm.model.ClassReader;
import org.teavm.model.ElementModifier;
import org.teavm.model.ListableClassReaderSource;
import org.teavm.model.MethodDescriptor;
import org.teavm.model.MethodReference;

/**
 * The methods that calls through an interface reach. Upstream gives every class a slot for each interface method
 * of everything its interfaces are related to, which in a large program is thousands of slots per class. Here a
 * class has one array: a method is looked up by name and descriptor, as on a JVM, and methods that no class
 * answers together share a slot number.
 */
public class WasmGCInterfaceTables {
    private static final MethodReference[] EMPTY = new MethodReference[0];
    private final ListableClassReaderSource classes;
    private final Predicate<MethodReference> isVirtual;
    private final Map<String, Set<MethodDescriptor>> calls = new HashMap<>();
    private final Map<String, Set<MethodDescriptor>> answered = new HashMap<>();
    private final Map<String, Map<MethodDescriptor, MethodReference>> implementors = new HashMap<>();
    private final Map<MethodDescriptor, Integer> slots = new HashMap<>();
    private final Map<String, MethodReference[]> tables = new HashMap<>();
    private final Set<MethodReference> unreached = new LinkedHashSet<>();

    WasmGCInterfaceTables(ListableClassReaderSource classes, Collection<MethodReference> methodsAtCallSites,
            Predicate<MethodReference> isVirtual) {
        this.classes = classes;
        this.isVirtual = isVirtual;
        for (var method : methodsAtCallSites) {
            calls.computeIfAbsent(method.getClassName(), name -> new LinkedHashSet<>()).add(method.getDescriptor());
        }
        build();
    }

    /** The slot of a method, or -1 if no class implements it. */
    public int slot(MethodDescriptor method) {
        return slots.getOrDefault(method, -1);
    }

    /** What each slot of the class holds; null where it has no method for that slot. */
    public MethodReference[] table(String className) {
        return tables.getOrDefault(className, EMPTY);
    }

    private void build() {
        var users = new HashMap<MethodDescriptor, List<String>>();
        var names = new TreeSet<String>(classes.getClassNames());
        for (var name : names) {
            var cls = classes.get(name);
            if (cls.hasModifier(ElementModifier.INTERFACE) || cls.hasModifier(ElementModifier.ABSTRACT)) {
                continue;
            }
            for (var entry : implementors(cls).entrySet()) {
                if (entry.getValue() != null) {
                    users.computeIfAbsent(entry.getKey(), method -> new ArrayList<>()).add(name);
                }
            }
        }

        // The methods most classes have come first and get the low numbers, so that small classes stay small.
        var order = new ArrayList<MethodDescriptor>(users.keySet());
        order.sort(Comparator.<MethodDescriptor>comparingInt(method -> -users.get(method).size())
                .thenComparing(MethodDescriptor::toString));
        var taken = new LinkedHashMap<String, BitSet>();
        for (var method : order) {
            var used = new BitSet();
            for (var name : users.get(method)) {
                var slotsOfClass = taken.get(name);
                if (slotsOfClass != null) {
                    used.or(slotsOfClass);
                }
            }
            var slot = used.nextClearBit(0);
            slots.put(method, slot);
            for (var name : users.get(method)) {
                taken.computeIfAbsent(name, key -> new BitSet()).set(slot);
            }
        }

        var shared = new HashMap<List<MethodReference>, MethodReference[]>();
        for (var entry : taken.entrySet()) {
            var table = new MethodReference[entry.getValue().length()];
            for (var implementor : implementors.get(entry.getKey()).entrySet()) {
                if (implementor.getValue() != null) {
                    table[slots.get(implementor.getKey())] = implementor.getValue();
                }
            }
            var same = shared.putIfAbsent(Arrays.asList(table), table);
            tables.put(entry.getKey(), same != null ? same : table);
        }
        implementors.clear();
        answered.clear();
        calls.clear();
        if (System.getenv("TEAVM_PHASE_TIMING") != null) {
            System.err.println("[teavm-phase] interface methods with a body that no call was found for: "
                    + unreached.size() + unreached.stream().limit(40).map(method -> "\n    " + method)
                    .collect(java.util.stream.Collectors.joining()));
        }
    }

    /** The methods something calls through one of the interfaces of this class. */
    private Set<MethodDescriptor> answered(String name) {
        var result = answered.get(name);
        if (result == null) {
            result = new LinkedHashSet<>();
            answered.put(name, result);
            var cls = classes.get(name);
            if (cls != null) {
                if (cls.getParent() != null) {
                    result.addAll(answered(cls.getParent()));
                }
                for (var itf : cls.getInterfaces()) {
                    result.addAll(answered(itf));
                }
            }
            result.addAll(calls.getOrDefault(name, Set.of()));
        }
        return result;
    }

    private Map<MethodDescriptor, MethodReference> implementors(ClassReader cls) {
        var result = implementors.get(cls.getName());
        if (result != null) {
            return result;
        }
        result = new LinkedHashMap<>();
        implementors.put(cls.getName(), result);
        var parent = cls.getParent() != null ? classes.get(cls.getParent()) : null;
        var inherited = parent != null ? implementors(parent) : Map.<MethodDescriptor, MethodReference>of();
        for (var method : answered(cls.getName())) {
            var own = cls.getMethod(method);
            var fromParent = inherited.get(method);
            MethodReference implementor;
            if (own != null && !own.hasModifier(ElementModifier.ABSTRACT)) {
                implementor = own.hasModifier(ElementModifier.STATIC) ? null : check(method, own.getReference());
            } else if (fromParent != null && !isInterface(fromParent.getClassName())) {
                // A method of a superclass wins over any default method.
                implementor = fromParent;
            } else {
                var found = classes.resolveImplementation(cls.getName(), method);
                implementor = found != null ? check(method, found.getReference()) : null;
            }
            result.put(method, implementor);
        }
        return result;
    }

    private boolean isInterface(String name) {
        var cls = classes.get(name);
        return cls != null && cls.hasModifier(ElementModifier.INTERFACE);
    }

    private MethodReference check(MethodDescriptor descriptor, MethodReference reference) {
        var cls = classes.get(reference.getClassName());
        var method = cls != null ? cls.getMethod(descriptor) : null;
        if (method == null || method.hasModifier(ElementModifier.STATIC)
                || method.getProgram() == null && !method.hasModifier(ElementModifier.NATIVE)) {
            return null;
        }
        if (!isVirtual.test(reference)) {
            unreached.add(reference);
            return null;
        }
        return reference;
    }
}
