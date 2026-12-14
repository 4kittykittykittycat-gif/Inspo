package org.teavm.backend.wasm.generate.gc.classes;

import java.util.ArrayList;
import java.util.HashMap;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;
import org.teavm.backend.wasm.BaseWasmFunctionRepository;
import org.teavm.backend.wasm.WasmFunctionTypes;
import org.teavm.backend.wasm.gc.vtable.WasmGCInterfaceTables;
import org.teavm.backend.wasm.gc.vtable.WasmGCVirtualTableProvider;
import org.teavm.backend.wasm.generate.gc.WasmGCNameProvider;
import org.teavm.backend.wasm.model.WasmArray;
import org.teavm.backend.wasm.model.WasmFunction;
import org.teavm.backend.wasm.model.WasmFunctionType;
import org.teavm.backend.wasm.model.WasmGlobal;
import org.teavm.backend.wasm.model.WasmLocal;
import org.teavm.backend.wasm.model.WasmModule;
import org.teavm.backend.wasm.model.WasmType;
import org.teavm.backend.wasm.model.expression.WasmArrayGet;
import org.teavm.backend.wasm.model.expression.WasmArrayLength;
import org.teavm.backend.wasm.model.expression.WasmArrayNewFixed;
import org.teavm.backend.wasm.model.expression.WasmBlock;
import org.teavm.backend.wasm.model.expression.WasmBranch;
import org.teavm.backend.wasm.model.expression.WasmCall;
import org.teavm.backend.wasm.model.expression.WasmCast;
import org.teavm.backend.wasm.model.expression.WasmCastBranch;
import org.teavm.backend.wasm.model.expression.WasmCastCondition;
import org.teavm.backend.wasm.model.expression.WasmDrop;
import org.teavm.backend.wasm.model.expression.WasmExpression;
import org.teavm.backend.wasm.model.expression.WasmFunctionReference;
import org.teavm.backend.wasm.model.expression.WasmGetLocal;
import org.teavm.backend.wasm.model.expression.WasmInt32Constant;
import org.teavm.backend.wasm.model.expression.WasmIntBinary;
import org.teavm.backend.wasm.model.expression.WasmIntBinaryOperation;
import org.teavm.backend.wasm.model.expression.WasmIntType;
import org.teavm.backend.wasm.model.expression.WasmNullConstant;
import org.teavm.backend.wasm.model.expression.WasmReturn;
import org.teavm.backend.wasm.model.expression.WasmSetLocal;
import org.teavm.backend.wasm.model.expression.WasmStructGet;
import org.teavm.model.MethodDescriptor;
import org.teavm.model.MethodReference;
import org.teavm.model.PeerMethods;

/**
 * Calls through an interface. Each class has one array of functions ({@link WasmGCInterfaceTables} says which);
 * a method of an interface is found in it by a small function per method.
 *
 * <p>An object of a JavaScript class can implement an interface its engine class does not (see
 * {@link PeerMethods}). Then the array has no function, or the function of another method that shares the slot:
 * every interface method has a function type of its own, which tells them apart.
 */
public class WasmGCInterfaceDispatch {
    private final WasmModule module;
    private final WasmGCClassGenerator classGenerator;
    private final WasmFunctionTypes functionTypes;
    private final WasmGCNameProvider names;
    private final BaseWasmFunctionRepository functions;
    private final WasmGCVirtualTableProvider virtualTables;
    private final WasmGCInterfaceTables tables;
    private final PeerMethods peers;
    private WasmArray arrayType;
    private final Map<MethodDescriptor, WasmFunctionType> types = new HashMap<>();
    private final Map<MethodDescriptor, Map<MethodReference, WasmFunction>> finders = new HashMap<>();
    private final Map<WasmFunctionType, Map<MethodReference, WasmFunction>> callers = new IdentityHashMap<>();
    private final Map<MethodReference[], WasmGlobal> globals = new IdentityHashMap<>();

    WasmGCInterfaceDispatch(WasmModule module, PeerMethods peers, WasmGCClassGenerator classGenerator,
            WasmFunctionTypes functionTypes, WasmGCNameProvider names, BaseWasmFunctionRepository functions,
            WasmGCVirtualTableProvider virtualTables) {
        this.module = module;
        this.peers = peers;
        this.classGenerator = classGenerator;
        this.functionTypes = functionTypes;
        this.names = names;
        this.functions = functions;
        this.virtualTables = virtualTables;
        tables = virtualTables.interfaceTables();
    }

    WasmArray arrayType() {
        if (arrayType == null) {
            arrayType = new WasmArray(names.topLevel("teavm@interfaceTable"), WasmType.Reference.FUNC.asStorage());
            arrayType.setImmutable(true);
            module.types.add(arrayType);
        }
        return arrayType;
    }

    /** The array of a class, shared between classes that have the same one. */
    WasmGlobal table(String className) {
        return globals.computeIfAbsent(tables.table(className), methods -> {
            var initializer = new WasmArrayNewFixed(arrayType());
            var global = new WasmGlobal(names.topLevel(names.suggestForClass(className) + "@interfaces"),
                    arrayType().getNonNullReference(), initializer);
            global.setImmutable(true);
            module.globals.add(global);
            for (var method : methods) {
                initializer.getElements().add(method == null
                        ? new WasmNullConstant(WasmType.Reference.FUNC)
                        : new WasmFunctionReference(caller(method, functionType(method.getDescriptor()))));
            }
            return global;
        });
    }

    /** The type of the functions behind an interface method. */
    public WasmFunctionType functionType(MethodDescriptor method) {
        var type = types.get(method);
        if (type == null) {
            var receiver = classGenerator.getClassInfo("java.lang.Object").getType();
            type = classGenerator.typeMapper.getFunctionType(receiver, method);
            if (peers.present()) {
                type = new WasmFunctionType(names.topLevel(method.getName() + "@interfaceMethod"),
                        type.getReturnTypes(), type.getParameterTypes());
                type.setDistinct(true);
                module.types.add(type);
            }
            types.put(method, type);
        }
        return type;
    }

    /** A function from an object to its implementation of an interface method; null if nothing implements it. */
    public WasmFunction finder(MethodReference method) {
        var fallback = peers.call(method);
        if (fallback == null && tables.slot(method.getDescriptor()) < 0) {
            return null;
        }
        var byFallback = finders.computeIfAbsent(method.getDescriptor(), key -> new HashMap<>());
        var function = byFallback.get(fallback);
        if (function == null) {
            function = createFinder(method, fallback);
            byFallback.put(fallback, function);
        }
        return function;
    }

    private WasmFunction createFinder(MethodReference method, MethodReference fallback) {
        var type = functionType(method.getDescriptor());
        var objectClass = classGenerator.getClassInfo("java.lang.Object");
        var function = new WasmFunction(functionTypes.of(type.getNonNullReference(), objectClass.getType()));
        function.setName(names.topLevel(names.suggestForMethod(method) + "@find"));
        module.functions.add(function);
        var instance = new WasmLocal(objectClass.getType(), "this");
        function.add(instance);
        var slot = tables.slot(method.getDescriptor());
        var body = function.getBody();

        var vtStructure = objectClass.getVirtualTableStructure();
        vtStructure.init();
        WasmExpression array = new WasmStructGet(vtStructure,
                new WasmStructGet(objectClass.getStructure(), new WasmGetLocal(instance),
                        WasmGCClassInfoProvider.VT_FIELD_OFFSET),
                WasmGCClassInfoProvider.VIRTUAL_METHOD_OFFSET + virtualTables.interfaceTableIndex());
        if (fallback == null) {
            body.add(new WasmCast(new WasmArrayGet(arrayType(), array, new WasmInt32Constant(slot)),
                    type.getNonNullReference()));
            return function;
        }

        if (slot >= 0) {
            var arrayVar = new WasmLocal(arrayType().getReference(), "table");
            function.add(arrayVar);
            var missing = new WasmBlock(false);
            missing.getBody().add(new WasmSetLocal(arrayVar, array));
            missing.getBody().add(new WasmBranch(new WasmIntBinary(WasmIntType.INT32,
                    WasmIntBinaryOperation.LE_UNSIGNED, new WasmArrayLength(new WasmGetLocal(arrayVar)),
                    new WasmInt32Constant(slot)), missing));
            var other = new WasmBlock(false);
            other.setType(WasmType.Reference.FUNC.asBlock());
            other.getBody().add(new WasmReturn(new WasmCastBranch(WasmCastCondition.FAILURE,
                    new WasmArrayGet(arrayType(), new WasmGetLocal(arrayVar), new WasmInt32Constant(slot)),
                    WasmType.Reference.FUNC, type.getNonNullReference(), other)));
            missing.getBody().add(new WasmDrop(other));
            body.add(missing);
        }
        var target = fallbackCaller(fallback, type);
        target.setReferenced(true);
        body.add(new WasmFunctionReference(target));
        return function;
    }

    /** The function of a method with the given type: itself, or one that only converts the receiver. */
    WasmFunction caller(MethodReference method, WasmFunctionType type) {
        var function = functions.forInstanceMethod(method);
        if (function.getType() == type) {
            return function;
        }
        return callers.computeIfAbsent(type, key -> new HashMap<>()).computeIfAbsent(method, key -> {
            var caller = createCaller(method, type);
            var call = new WasmCall(function);
            WasmExpression receiver = new WasmGetLocal(caller.getLocalVariables().get(0));
            var expected = function.getType().getParameterTypes().get(0);
            if (expected != type.getParameterTypes().get(0)) {
                receiver = new WasmCast(receiver, (WasmType.Reference) expected);
            }
            call.getArguments().add(receiver);
            for (var param : caller.getLocalVariables().subList(1, caller.getLocalVariables().size())) {
                call.getArguments().add(new WasmGetLocal(param));
            }
            caller.getBody().add(call);
            return caller;
        });
    }

    private WasmFunction fallbackCaller(MethodReference method, WasmFunctionType type) {
        var function = functions.forStaticMethod(method);
        if (function.getType() == type) {
            return function;
        }
        return callers.computeIfAbsent(type, key -> new HashMap<>()).computeIfAbsent(method, key -> {
            var caller = createCaller(method, type);
            var call = new WasmCall(function);
            for (var param : caller.getLocalVariables()) {
                call.getArguments().add(new WasmGetLocal(param));
            }
            caller.getBody().add(call);
            return caller;
        });
    }

    private WasmFunction createCaller(MethodReference method, WasmFunctionType type) {
        var caller = new WasmFunction(type);
        caller.setName(names.topLevel(names.suggestForMethod(method) + "@caller"));
        module.functions.add(caller);
        List<WasmLocal> params = new ArrayList<>();
        for (var paramType : type.getParameterTypes()) {
            params.add(new WasmLocal(paramType));
        }
        params.forEach(caller::add);
        return caller;
    }
}
