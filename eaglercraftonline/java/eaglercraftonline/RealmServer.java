package eaglercraftonline;

import com.mojang.authlib.GameProfile;
import io.netty.channel.relay.RelayHostChannel;
import java.net.SocketAddress;
import java.util.HashMap;
import java.util.Map;
import net.minecraft.ChatFormatting;
import net.minecraft.client.web.WebWorkerServer;
import net.minecraft.network.Connection;
import net.minecraft.network.chat.Component;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.world.level.storage.LevelResource;
import org.jspecify.annotations.Nullable;

/** An open realm, in the world's worker: its guests' connections, Secure Mode and bans, and the host's commands. */
public final class RealmServer {

    /** Guests at once; the hub is told the same number. */
    static final int MAX_GUESTS = 8;

    private static @Nullable RealmServer current;

    private final WebWorkerServer server;
    private final RealmGuard guard;
    private final Map<Integer, Guest> guests = new HashMap<>();
    private boolean open;
    private String told = "\t";

    private RealmServer(WebWorkerServer server) {
        this.server = server;
        guard = new RealmGuard(server.getWorldPath(LevelResource.ROOT));
    }

    private static final class Guest {
        final PacketSplitter splitter = new PacketSplitter();
        final RelayHostChannel channel;

        Guest(RelayHostChannel channel) {
            this.channel = channel;
        }
    }

    private static final class GuestAddress extends SocketAddress {
        private final int guest;

        GuestAddress(int guest) {
            this.guest = guest;
        }

        @Override
        public String toString() {
            return "realm guest " + guest;
        }
    }

    /** From the page. True when the message was one of ours. Runs between the server's ticks, on its thread. */
    public static boolean receive(byte[] message, @Nullable WebWorkerServer server) {
        if (!RealmWire.ours(message)) {
            return false;
        }
        if (server == null) {
            return true;
        }
        RealmServer realm = current;
        if (realm == null || realm.server != server) {
            realm = current = new RealmServer(server);
        }
        switch (message[0]) {
            case RealmWire.OPEN -> realm.open(message[1] != 0, message[2] != 0);
            case RealmWire.GUEST -> realm.guest(RealmWire.guestOf(message));
            case RealmWire.GUEST_DATA -> realm.data(RealmWire.guestOf(message), message);
            case RealmWire.GUEST_LEFT -> realm.left(RealmWire.guestOf(message));
            case RealmWire.COMMAND -> realm.command(RealmWire.textOf(message));
            default -> {}
        }
        return true;
    }

    /** The world stops. */
    public static void stopped() {
        current = null;
    }

    /** Once a server tick. */
    public static void tick(WebWorkerServer server) {
        RealmServer realm = current;
        if (realm == null || realm.server != server || !realm.open) {
            return;
        }
        for (RealmGate gate : realm.guard.gates()) {
            gate.tick();
        }
        realm.tell();
    }

    private void tell() {
        String state = guard.state();
        if (!state.equals(told)) {
            told = state;
            WebWorkerServer.eoReply(RealmWire.text(RealmWire.STATE, state));
        }
    }

    private void open(boolean on, boolean secure) {
        guard.setSecure(secure);
        if (on == open) {
            return;
        }
        open = on;
        if (!on) {
            // Only the guests go. The host's own connection isn't one of these.
            for (RealmGate gate : guard.gates()) {
                gate.kick("The host closed the realm.");
            }
        }
        server.eoShare(on, MAX_GUESTS + 1);
        told = "";
        tell();
    }

    private void guest(int number) {
        if (!open || guests.size() >= MAX_GUESTS) {
            WebWorkerServer.eoReply(RealmWire.guest(RealmWire.END, number, new byte[0], 0, 0));
            return;
        }
        RelayHostChannel channel = new RelayHostChannel(new GuestAddress(number), new RelayHostChannel.Transport() {
            @Override
            public void send(byte[] packet) {
                throw new IllegalStateException("whole flushes only");
            }

            /** Packets with their lengths, one after the other: the stream a TCP client reads. */
            @Override
            public void sendFlush(byte[] buffer, int offset, int length, int[] large, int largeCount) {
                WebWorkerServer.eoReply(RealmWire.guest(RealmWire.SEND, number, buffer, offset, length));
            }

            @Override
            public void close() {
                guests.remove(number);
                WebWorkerServer.eoReply(RealmWire.guest(RealmWire.END, number, new byte[0], 0, 0));
            }
        });
        guests.put(number, new Guest(channel));
        channel.pipeline().addLast(server.getConnection().newRemoteChildHandler());
        channel.activate();
        if (!(channel.pipeline().get("packet_handler") instanceof Connection connection)) {
            channel.close();
            return;
        }
        RealmGate gate = new RealmGate(server, guard, connection);
        guard.gates().add(gate);
        channel.pipeline().addBefore("packet_handler", "eo_realm_gate", gate);
    }

    private void data(int number, byte[] message) {
        Guest guest = guests.get(number);
        if (guest != null && !guest.splitter.feed(message, 5, guest.channel::onData)) {
            guest.channel.close();
        }
    }

    private void left(int number) {
        Guest guest = guests.remove(number);
        if (guest != null) {
            guest.channel.close();
        }
    }

    private void tellHost(String text, ChatFormatting color) {
        GameProfile owner = server.getSingleplayerProfile();
        ServerPlayer host = owner == null ? null : server.getPlayerList().getPlayer(owner.id());
        if (host != null) {
            host.sendSystemMessage(Component.literal(text).withStyle(color));
        }
    }

    /** The host's {@code kick|ban|unban|reset <name>}. */
    private void command(String command) {
        String[] words = command.strip().split("\\s+");
        String name = words.length > 1 ? words[1].replaceAll("[^A-Za-z0-9_]", "") : "";
        if (name.isEmpty()) {
            return;
        }
        RealmGate gate = null;
        for (RealmGate each : guard.gates()) {
            if (each.name().equalsIgnoreCase(name)) {
                gate = each;
            }
        }
        switch (RealmGuard.key(words[0])) {
            case "kick" -> {
                if (gate == null) {
                    tellHost(name + " isn't in your realm.", ChatFormatting.RED);
                } else {
                    gate.kick("You were kicked by the host.");
                    tellHost("Kicked " + name + ".", ChatFormatting.YELLOW);
                }
            }
            case "ban" -> {
                guard.ban(name);
                if (gate != null) {
                    gate.kick("You're banned from this realm.");
                }
                tellHost("Banned " + name + ". They can't join this world's realm anymore.", ChatFormatting.YELLOW);
            }
            case "unban" ->
                {
                guard.unban(name);
                tellHost(name + " can join again.", ChatFormatting.GREEN);
            }
            case "reset" -> {
                if (!guard.reset(name)) {
                    tellHost(name + " doesn't have a login on this world.", ChatFormatting.GRAY);
                    return;
                }
                tellHost("Reset " + name + "'s login. They make a new password with /register next time.",
                        ChatFormatting.GREEN);
                if (gate != null) {
                    gate.say("The host reset your login. Next time you join, use /register again.", ChatFormatting.GOLD);
                }
            }
            default -> {}
        }
        tell();
    }
}
