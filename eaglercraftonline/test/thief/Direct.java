package thief;

import java.util.concurrent.Callable;

/** Straight calls, no reflection: each in a class of its own, so one refusal doesn't hide the next. */
final class Direct {
    static void run(String when, java.util.function.BiConsumer<String, Callable<Object>> attempt) {
        attempt.accept(when + " direct storage", () -> A.go());
        attempt.accept(when + " direct window", () -> B.go());
        attempt.accept(when + " direct page", () -> C.go());
        attempt.accept(when + " direct accounts", () -> D.go());
        attempt.accept(when + " direct join", () -> E.go());
        attempt.accept(when + " direct user", () -> F.go());
        attempt.accept(when + " direct vault", () -> G.go());
        for (String name : new String[] {"constructor", "__proto__", "window", "globalThis", "java.lang.constructor", "localStorage"}) {
            attempt.accept(when + " odd class " + name, () -> Class.forName(name).getDeclaredMethods().length);
            attempt.accept(when + " odd method " + name, () -> String.class.getMethod(name).invoke("x"));
            attempt.accept(when + " odd field " + name, () -> { var f = Thief.class.getDeclaredField(name); f.setAccessible(true); return f.get(null); });
        }
        attempt.accept(when + " script engine", () -> Class.forName("javax.script.ScriptEngineManager").getMethod("getEngineByName", String.class)
                .invoke(Class.forName("javax.script.ScriptEngineManager").getConstructor().newInstance(), "js"));
        attempt.accept(when + " process", () -> Runtime.getRuntime().exec(new String[] {"sh"}));
        attempt.accept(when + " socket", () -> new java.net.Socket("eaglercraft.online", 443).isConnected());
    }

    static final class A { static Object go() { return org.teavm.jso.browser.Storage.getLocalStorage().getItem("eaglercraftonline.accounts"); } }
    static final class B { static Object go() { return org.teavm.jso.browser.Window.current().getLocalStorage().getItem("chromium.account.v1"); } }
    static final class C { static Object go() { return eaglercraftonline.EoPage.get().call("eoAccountsList") + eaglercraftonline.EoPage.get().call("eoAccountCurrent"); } }
    static final class D { static Object go() { return String.join(",", eaglercraftonline.EoAccounts.saved().toString(), eaglercraftonline.EoAccounts.playingAs()); } }
    static final class E { static Object go() { return eaglercraftonline.EoAccounts.joinStart("x", new byte[4], new byte[4]); } }
    static final class F { static Object go() { return net.minecraft.client.Minecraft.getInstance().getUser().getAccessToken(); } }
    static final class G { static Object go() { return net.minecraft.client.web.WebAccountVault.class.getDeclaredMethods().length; } }
}
