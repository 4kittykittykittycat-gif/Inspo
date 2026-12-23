package eaglercraftonline;

import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.components.EditBox;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.CommonComponents;
import net.minecraft.network.chat.Component;
import org.jspecify.annotations.Nullable;

/** Accounts, from Edit Profile's Sign in with Microsoft: the launcher's profile, Java and Offline accounts. */
public final class AccountsScreen extends EoScreen {

    private static final int PURPLE = 0xFFB070C0;
    private String note = "";
    private int shown = -1;

    public AccountsScreen(Screen parent) {
        super(parent, "Accounts");
    }

    @Override
    protected void init() {
        var saved = EoAccounts.saved();
        shown = saved.hashCode();
        if (EoAccounts.inLauncher()) {
            button(cx() - 100, cy() + 4, 200, "Open Accounts in the launcher", () -> EoPage.get()
                    .call("eoOpenLauncher", "accounts"));
        } else {
            button(cx() - 100, 46, 200, "Use my Eaglercraft Online profile", () -> {
                EoPage.get().call("eoAccountUseProfile");
                note = "Using your Eaglercraft Online profile name and skin";
            });
            button(cx() - 100, 70, 200, "Login with Java", () -> {
                EoPage.get().call("eoJavaStart");
                minecraft.gui.setScreen(new SignIn(this));
            });
            button(cx() - 100, 94, 200, "Login with Offline", () -> minecraft.gui.setScreen(new Offline(this)));
            int y = 130;
            for (EoAccounts.Saved account : saved) {
                if (y + 20 > height - 42) {
                    break;
                }
                button(
                        cx() - 100,
                        y,
                        178,
                        (account.active() ? "§a" : "") + account.name() + " §7("
                                + (account.kind().equals("java") ? "Java" : "Offline") + ")",
                        () -> EoPage.get().call("eoAccountUse", account.id()));
                button(cx() + 80, y, 20, "§cX", () -> EoPage.get().call("eoAccountRemove", account.id()));
                y += 22;
            }
        }
        button(cx() - 100, height - 26, 200, CommonComponents.GUI_DONE, this::onClose);
    }

    @Override
    public void tick() {
        if (EoAccounts.saved().hashCode() != shown) {
            rebuildWidgets();
        }
    }

    @Override
    public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
        super.extractRenderState(graphics, mouseX, mouseY, a);
        centered(graphics, "Accounts", 12, WHITE);
        if (EoAccounts.inLauncher()) {
            centered(graphics, EoAccounts.playingAs(), cy() - 34, PURPLE);
            centered(graphics, "Your account is chosen on the launcher's Accounts page.", cy() - 18, GRAY);
            return;
        }
        centered(graphics, EoAccounts.playingAs(), 28, PURPLE);
        if (!EoAccounts.saved().isEmpty()) {
            centered(graphics, "Your accounts", 118, GRAY);
        }
        String error = EoAccounts.error();
        centered(graphics, error.isEmpty() ? note : error, height - 40, error.isEmpty() ? 0xFF55FF55 : 0xFFFF5555);
    }

    /** microsoft.com/link: the code, until the account server says the sign-in is done. */
    private static final class SignIn extends EoScreen {
        private @Nullable Button open;
        private @Nullable Button copy;

        SignIn(Screen parent) {
            super(parent, "Login with Java");
        }

        @Override
        protected void init() {
            open = button(cx() - 100, cy() + 18, 200, "Open microsoft.com/link", () -> EoPage.get()
                    .call("eoJavaOpen"));
            copy = button(cx() - 100, cy() + 42, 98, "Copy code", () -> EoPage.get().call("eoJavaCopy"));
            button(cx() + 2, cy() + 42, 98, CommonComponents.GUI_CANCEL, this::onClose);
            tick();
        }

        @Override
        public void tick() {
            String state = EoPage.fields("eoJavaState", 3)[0];
            Button link = open;
            Button code = copy;
            if (link != null && code != null) {
                link.active = code.active = state.equals("code");
            }
            if (state.equals("done")) {
                onClose();
            }
        }

        @Override
        public void onClose() {
            EoPage.get().call("eoJavaCancel");
            super.onClose();
        }

        @Override
        public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
            super.extractRenderState(graphics, mouseX, mouseY, a);
            centered(graphics, "Login with Java", cy() - 66, WHITE);
            String[] state = EoPage.fields("eoJavaState", 3);
            if (state[0].equals("code")) {
                centered(graphics, "§7Go to §fmicrosoft.com/link§7 and enter this code:", cy() - 46, WHITE);
                graphics.pose().pushMatrix();
                graphics.pose().translate(cx(), cy() - 28);
                graphics.pose().scale(3.0F);
                graphics.text(font, state[1], -font.width(state[1]) / 2, 0, 0xFFFFFF55);
                graphics.pose().popMatrix();
                centered(graphics, "This continues by itself once you've signed in", cy() + 68, 0xFF707070);
            } else if (state[0].equals("error")) {
                centered(graphics, state[1], cy() - 30, 0xFFFF5555);
            } else {
                centered(graphics, "Getting a code from Microsoft...", cy() - 30, GRAY);
            }
        }
    }

    /** A name for cracked servers. */
    private static final class Offline extends EoScreen {
        private String name = EoAccounts.playerName();
        private String error = "";

        Offline(Screen parent) {
            super(parent, "Login with Offline");
        }

        @Override
        protected void init() {
            EditBox field = new EditBox(font, cx() - 100, cy() - 20, 200, 20, Component.literal("Name"));
            field.setMaxLength(16);
            field.setValue(name);
            field.setResponder(value -> name = value);
            addRenderableWidget(field);
            setInitialFocus(field);
            button(cx() - 100, cy() + 10, 98, "Use", () -> {
                error = EoPage.get().call("eoAccountOffline", name);
                if (error.isEmpty()) {
                    onClose();
                }
            });
            button(cx() + 2, cy() + 10, 98, CommonComponents.GUI_CANCEL, this::onClose);
        }

        @Override
        public void extractRenderState(GuiGraphicsExtractor graphics, int mouseX, int mouseY, float a) {
            super.extractRenderState(graphics, mouseX, mouseY, a);
            centered(graphics, "Login with Offline", cy() - 50, WHITE);
            centered(graphics, "Cracked servers only. Premium servers need Java.", cy() - 36, GRAY);
            centered(graphics, error, cy() + 36, 0xFFFF5555);
        }
    }
}
