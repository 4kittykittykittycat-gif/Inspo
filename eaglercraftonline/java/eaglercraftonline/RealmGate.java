package eaglercraftonline;

import io.netty.channel.ChannelDuplexHandler;
import io.netty.channel.ChannelHandlerContext;
import java.util.List;
import net.minecraft.ChatFormatting;
import net.minecraft.network.Connection;
import net.minecraft.network.chat.Component;
import net.minecraft.network.protocol.common.ServerboundClientInformationPacket;
import net.minecraft.network.protocol.common.ServerboundCustomPayloadPacket;
import net.minecraft.network.protocol.common.ServerboundKeepAlivePacket;
import net.minecraft.network.protocol.common.ServerboundPongPacket;
import net.minecraft.network.protocol.common.ServerboundResourcePackPacket;
import net.minecraft.network.protocol.game.ClientboundClearTitlesPacket;
import net.minecraft.network.protocol.game.ClientboundSetSubtitleTextPacket;
import net.minecraft.network.protocol.game.ClientboundSetTitleTextPacket;
import net.minecraft.network.protocol.game.ClientboundSetTitlesAnimationPacket;
import net.minecraft.network.protocol.game.ServerboundAcceptTeleportationPacket;
import net.minecraft.network.protocol.game.ServerboundChatAckPacket;
import net.minecraft.network.protocol.game.ServerboundChatCommandPacket;
import net.minecraft.network.protocol.game.ServerboundChatCommandSignedPacket;
import net.minecraft.network.protocol.game.ServerboundChatPacket;
import net.minecraft.network.protocol.game.ServerboundChatSessionUpdatePacket;
import net.minecraft.network.protocol.game.ServerboundChunkBatchReceivedPacket;
import net.minecraft.network.protocol.game.ServerboundClientTickEndPacket;
import net.minecraft.network.protocol.game.ServerboundConfigurationAcknowledgedPacket;
import net.minecraft.network.protocol.game.ServerboundMovePlayerPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerActionPacket;
import net.minecraft.network.protocol.game.ServerboundPlayerLoadedPacket;
import net.minecraft.network.protocol.game.ServerboundUseItemOnPacket;
import net.minecraft.network.protocol.login.ClientboundLoginDisconnectPacket;
import net.minecraft.network.protocol.login.ServerboundHelloPacket;
import net.minecraft.server.MinecraftServer;
import net.minecraft.server.level.ServerPlayer;
import net.minecraft.server.network.ServerGamePacketListenerImpl;
import org.jspecify.annotations.Nullable;

/**
 * What a realm's guest sends passes here before the game sees it: the ban list and the host's name at login, and in
 * Secure Mode nothing but /register and /login until they've logged in.
 */
final class RealmGate extends ChannelDuplexHandler {

    private final MinecraftServer server;
    private final RealmGuard guard;
    private final Connection connection;
    private volatile String name = "";
    private volatile boolean authed;
    private volatile boolean moved;
    private int ticks;
    private int tries;
    private double x;
    private double y;
    private double z;

    RealmGate(MinecraftServer server, RealmGuard guard, Connection connection) {
        this.server = server;
        this.guard = guard;
        this.connection = connection;
    }

    String name() {
        return name;
    }

    boolean playing() {
        return player() != null;
    }

    private @Nullable ServerPlayer player() {
        return connection.isConnected() && connection.getPacketListener() instanceof ServerGamePacketListenerImpl game
                ? game.player
                : null;
    }

    private boolean blocked() {
        return guard.secure() && !authed;
    }

    @Override
    public void channelInactive(ChannelHandlerContext context) throws Exception {
        guard.gates().remove(this);
        super.channelInactive(context);
    }

    @Override
    public void channelRead(ChannelHandlerContext context, Object message) throws Exception {
        if (message instanceof ServerboundHelloPacket hello) {
            name = hello.name();
            if (guard.banned(name)) {
                Component reason = Component.literal("You're banned from this realm.").withStyle(ChatFormatting.RED);
                connection.send(new ClientboundLoginDisconnectPacket(reason));
                connection.disconnect(reason);
                return;
            }
            var owner = server.getSingleplayerProfile();
            if (owner != null && owner.name().equalsIgnoreCase(name)) {
                // Nobody plays as the host: their inventory and permissions go by the name.
                name = name.substring(0, Math.min(14, name.length())) + "_2";
                super.channelRead(context, new ServerboundHelloPacket(name, hello.profileId()));
                return;
            }
            super.channelRead(context, message);
            return;
        }
        String command = message instanceof ServerboundChatCommandPacket typed
                ? typed.command()
                : message instanceof ServerboundChatCommandSignedPacket signed ? signed.command() : null;
        if (command != null && guard.secure()) {
            String[] words = command.strip().split("\\s+");
            if (List.of("register", "reg", "login", "l", "changepassword").contains(RealmGuard.key(words[0]))) {
                server.execute(() -> command(words));
                return;
            }
        }
        if (!(connection.getPacketListener() instanceof ServerGamePacketListenerImpl) || !blocked() || passes(message)) {
            super.channelRead(context, message);
            return;
        }
        switch (message) {
            case ServerboundMovePlayerPacket _ -> moved = true;
            case ServerboundChatPacket _, ServerboundChatCommandPacket _, ServerboundChatCommandSignedPacket _ ->
                server.execute(this::prompt);
            // Answered, so their game puts back what it already drew.
            case ServerboundPlayerActionPacket action -> acknowledge(action.getSequence());
            case ServerboundUseItemOnPacket use -> acknowledge(use.sequence());
            default -> {}
        }
    }

    /** What keeps the connection and the world on their screen going. */
    private static boolean passes(Object message) {
        return message instanceof ServerboundAcceptTeleportationPacket
                || message instanceof ServerboundPlayerLoadedPacket
                || message instanceof ServerboundChunkBatchReceivedPacket
                || message instanceof ServerboundClientTickEndPacket
                || message instanceof ServerboundConfigurationAcknowledgedPacket
                || message instanceof ServerboundChatAckPacket
                || message instanceof ServerboundChatSessionUpdatePacket
                || message instanceof ServerboundClientInformationPacket
                || message instanceof ServerboundCustomPayloadPacket
                || message instanceof ServerboundKeepAlivePacket
                || message instanceof ServerboundPongPacket
                || message instanceof ServerboundResourcePackPacket;
    }

    private void acknowledge(int sequence) {
        server.execute(() -> {
            ServerPlayer player = player();
            if (player != null) {
                player.connection.ackBlockChangesUpTo(sequence);
            }
        });
    }

    /** Once a server tick. */
    void tick() {
        ServerPlayer player = player();
        if (player == null || !blocked()) {
            return;
        }
        player.setInvulnerableTime(20);
        if (++ticks == 1) {
            x = player.getX();
            y = player.getY();
            z = player.getZ();

            player.connection.send(new ClientboundSetTitlesAnimationPacket(10, 70, 20));
            player.connection.send(new ClientboundSetSubtitleTextPacket(Component.literal(
                    guard.registered(name) ? "/login <password>" : "/register <password> <password>")));
            player.connection.send(new ClientboundSetTitleTextPacket(
                    Component.literal("Secure realm").withStyle(ChatFormatting.GOLD)));
            prompt();
        } else if (ticks > RealmGuard.LOGIN_TICKS) {
            player.connection.disconnect(Component.literal("You took too long to log in."));
        } else if (ticks % 200 == 0) {
            prompt();
        } else if (moved && ticks % 5 == 0) {
            moved = false;
            player.connection.teleport(x, y, z, player.getYRot(), player.getXRot());
        }
    }

    void say(String text, ChatFormatting color) {
        ServerPlayer player = player();
        if (player != null) {
            player.sendSystemMessage(Component.literal(text).withStyle(color));
        }
    }

    private void prompt() {
        say(
                guard.registered(name)
                        ? "This realm is in secure mode. Log in with /login <password>"
                        : "This realm is in secure mode. Make an account with /register <password> <password>",
                ChatFormatting.GOLD);
    }

    void kick(String reason) {
        ServerPlayer player = player();
        if (player != null) {
            player.connection.disconnect(Component.literal(reason));
        } else {
            connection.disconnect(Component.literal(reason));
        }
    }

    private void command(String[] words) {
        ServerPlayer player = player();
        if (player == null) {
            return;
        }
        switch (RealmGuard.key(words[0])) {
            case "register", "reg" -> {
                String refused = words.length == 3 ? RealmGuard.refuses(words[1], name) : null;
                if (authed) {
                    say("You're already logged in.", ChatFormatting.GRAY);
                } else if (guard.registered(name)) {
                    say("This name already has an account here. Use /login <password>", ChatFormatting.RED);
                } else if (words.length != 3 || !words[1].equals(words[2])) {
                    say(
                            "Usage: /register <password> <password> (type the same password twice)",
                            ChatFormatting.RED);
                } else if (refused != null) {
                    say(refused, ChatFormatting.RED);
                } else {
                    guard.register(name, words[1]);
                    pass(player, "Account made. Next time, log in with /login <password>");
                }
            }
            case "changepassword" -> {
                String refused = words.length == 3 ? RealmGuard.refuses(words[2], name) : null;
                if (!authed) {
                    say("Log in first.", ChatFormatting.RED);
                } else if (words.length != 3) {
                    say("Usage: /changepassword <old password> <new password>", ChatFormatting.RED);
                } else if (!guard.matches(name, words[1])) {
                    say("Your old password is wrong.", ChatFormatting.RED);
                } else if (refused != null) {
                    say(refused, ChatFormatting.RED);
                } else {
                    guard.register(name, words[2]);
                    say("Password changed.", ChatFormatting.GREEN);
                }
            }
            default -> {
                if (authed) {
                    say("You're already logged in.", ChatFormatting.GRAY);
                } else if (!guard.registered(name)) {
                    say("No account yet. Use /register <password> <password>", ChatFormatting.RED);
                } else if (words.length != 2) {
                    say("Usage: /login <password>", ChatFormatting.RED);
                } else if (guard.matches(name, words[1])) {
                    pass(player, "Logged in. Welcome back!");
                } else if (++tries >= RealmGuard.MAX_TRIES) {
                    kick("Wrong password too many times.");
                } else {
                    say("Wrong password. " + (RealmGuard.MAX_TRIES - tries) + (RealmGuard.MAX_TRIES - tries == 1 ? " try left." : " tries left."), ChatFormatting.RED);
                }
            }
        }
    }

    private void pass(ServerPlayer player, String message) {
        authed = true;
        player.connection.send(new ClientboundClearTitlesPacket(true));
        say(message, ChatFormatting.GREEN);
    }
}
