package eaglercraftonline;

import java.util.function.Supplier;
import net.minecraft.client.gui.GuiGraphicsExtractor;
import net.minecraft.client.gui.components.Button;
import net.minecraft.client.gui.screens.Screen;
import net.minecraft.network.chat.Component;
import org.jspecify.annotations.Nullable;

/** What Eaglercraft Online's screens share. */
abstract class EoScreen extends Screen {

    static final int WHITE = 0xFFFFFFFF;
    static final int GRAY = 0xFFA0A0A0;

    final @Nullable Screen parent;

    EoScreen(@Nullable Screen parent, String title) {
        super(Component.literal(title));
        this.parent = parent;
    }

    int cx() {
        return width / 2;
    }

    int cy() {
        return height / 2;
    }

    Button button(int x, int y, int width, String label, Runnable press) {
        return button(x, y, width, Component.literal(label), press);
    }

    Button button(int x, int y, int width, Component label, Runnable press) {
        return addRenderableWidget(
                Button.builder(label, _ -> press.run()).bounds(x, y, width, 20).build());
    }

    void centered(GuiGraphicsExtractor graphics, String text, int y, int color) {
        graphics.centeredText(font, text, cx(), y, color);
    }

    /** {@code full}, or {@code small} where {@code full} doesn't fit the window. */
    String fits(String full, Supplier<String> small) {
        return font.width(full) + 8 <= width ? full : small.get();
    }

    static boolean inside(double x, double y, int left, int top, int width, int height) {
        return x >= left && y >= top && x < left + width && y < top + height;
    }

    @Override
    public void onClose() {
        minecraft.gui.setScreen(parent);
    }
}
