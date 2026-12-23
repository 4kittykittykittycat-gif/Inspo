package eaglercraftonline;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.mojang.logging.LogUtils;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.security.SecureRandom;
import java.util.Base64;
import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.Map;

import java.util.TreeMap;
import java.util.TreeSet;
import java.util.concurrent.CopyOnWriteArrayList;
import org.jspecify.annotations.Nullable;
import org.slf4j.Logger;

/**
 * A realm's logins and bans, in the world's server: Secure Mode's accounts (/register once, then /login), kept with the
 * world as salted hashes, and who may not join. The page never sees a password.
 */
final class RealmGuard {

    private static final Logger LOGGER = LogUtils.getLogger();
    private static final String FILE = "eaglercraftonline_realm_accounts.json";
    private static final int ROUNDS = 20_000;
    static final int MAX_TRIES = 3;
    /** How long a guest has to log in: 90 seconds of server ticks. */
    static final int LOGIN_TICKS = 90 * 20;

    private final Path file;
    private final Map<String, String> accounts = new TreeMap<>();
    private final TreeSet<String> banned = new TreeSet<>();
    private final Collection<RealmGate> gates = new CopyOnWriteArrayList<>();
    private volatile boolean secure;

    RealmGuard(Path world) {
        file = world.resolve(FILE);
        if (!Files.isRegularFile(file)) {
            return;
        }
        try {
            JsonObject read = JsonParser.parseString(Files.readString(file)).getAsJsonObject();
            for (Map.Entry<String, JsonElement> account : read.getAsJsonObject("accounts").entrySet()) {
                accounts.put(account.getKey(), account.getValue().getAsString());
            }
            for (JsonElement name : read.getAsJsonArray("banned")) {
                banned.add(name.getAsString());
            }
        } catch (IOException | RuntimeException e) {
            LOGGER.warn("Couldn't read the realm's accounts: {}", e.toString());
        }
    }

    private void save() {
        JsonObject saved = new JsonObject();
        JsonObject logins = new JsonObject();
        accounts.forEach(logins::addProperty);
        saved.add("accounts", logins);
        JsonArray names = new JsonArray();
        banned.forEach(names::add);
        saved.add("banned", names);
        try {
            Files.writeString(file, saved.toString(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.warn("Couldn't save the realm's accounts: {}", e.toString());
        }
    }

    static String key(String name) {
        return name.toLowerCase(Locale.ROOT);
    }

    boolean secure() {
        return secure;
    }

    void setSecure(boolean on) {
        secure = on;
    }

    Collection<RealmGate> gates() {
        return gates;
    }

    boolean registered(String name) {
        return accounts.containsKey(key(name));
    }

    synchronized void register(String name, String password) {
        byte[] salt = new byte[16];
        new SecureRandom().nextBytes(salt);
        String text = Base64.getEncoder().encodeToString(salt);
        accounts.put(key(name), text + ":" + hash(text, password));
        save();
    }

    boolean matches(String name, String password) {
        String stored = accounts.get(key(name));
        if (stored == null) {
            return false;
        }
        String[] part = stored.split(":", 2);
        return part.length == 2
                && MessageDigest.isEqual(
                        part[1].getBytes(StandardCharsets.UTF_8),
                        hash(part[0], password).getBytes(StandardCharsets.UTF_8));
    }

    private static String hash(String salt, String password) {
        try {
            MessageDigest sha = MessageDigest.getInstance("SHA-256");
            byte[] block = (salt + "\n" + password).getBytes(StandardCharsets.UTF_8);
            byte[] prefix = salt.getBytes(StandardCharsets.UTF_8);
            for (int i = 0; i < ROUNDS; i++) {
                sha.update(prefix);
                block = sha.digest(block);
            }
            return Base64.getEncoder().encodeToString(block);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Why {@code password} can't be used, or null. */
    static @Nullable String refuses(String password, String name) {
        if (password.length() < 5) {
            return "Use at least 5 characters.";
        }
        if (password.length() > 64) {
            return "Use at most 64 characters.";
        }
        if (password.equalsIgnoreCase(name) || List.of("12345", "123456", "password", "qwerty").contains(key(password))) {
            return "That password is too easy to guess.";
        }
        return null;
    }

    synchronized boolean reset(String name) {
        boolean had = accounts.remove(key(name)) != null;
        save();
        return had;
    }

    boolean banned(String name) {
        return banned.contains(key(name));
    }

    synchronized void ban(String name) {
        banned.add(key(name));
        save();
    }

    synchronized boolean unban(String name) {
        boolean was = banned.remove(key(name));
        save();
        return was;
    }

    /** For the host's Players &amp; Bans screen: who is in, a tab, who is banned; names by ",". */
    String state() {
        StringBuilder in = new StringBuilder();
        for (RealmGate gate : gates) {
            if (gate.playing()) {
                in.append(in.isEmpty() ? "" : ",").append(gate.name());
            }
        }
        return in + "\t" + String.join(",", banned);
    }
}
