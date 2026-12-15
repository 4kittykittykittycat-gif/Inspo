package dev.browserport.datafix;

import com.google.gson.JsonParseException;
import com.google.gson.JsonParser;
import com.mojang.serialization.Dynamic;
import com.mojang.serialization.JsonOps;
import java.util.UUID;
import java.util.function.Consumer;
import net.minecraft.nbt.CompoundTag;
import net.minecraft.nbt.ListTag;
import net.minecraft.nbt.NbtOps;
import net.minecraft.nbt.NumericTag;
import net.minecraft.nbt.StringTag;
import net.minecraft.nbt.Tag;
import net.minecraft.resources.Identifier;
import net.minecraft.util.datafix.fixes.ItemStackComponentizationFix;

/**
 * Item upgrades for the compact browser data fixer. The caller identifies typed
 * stacks. Never descend through arbitrary NBT looking for item-like compounds.
 * Keep extra payloads under custom_data and leave custom component keys alone.
 */
public final class LegacyItems {
    private LegacyItems() {}

    private static String qualify(String name) {
        Identifier id = Identifier.tryParse(name);
        return id == null ? name : id.toString();
    }

    private static void move(CompoundTag from, String source, CompoundTag to, String dest) {
        if (from.contains(source)) to.put(dest, from.remove(source));
    }

    private static void rename(CompoundTag tag, String source, String dest) {
        move(tag, source, tag, dest);
    }

    public static void convert(CompoundTag stack, String id, int from, int to, Consumer<CompoundTag> nested) {
        if (!(stack.get("tag") instanceof CompoundTag extra)) return;
        CompoundTag c = new CompoundTag();
        int flags = extra.getIntOr("HideFlags", 0);
        extra.remove("HideFlags");
        number(extra, c, "Damage", "minecraft:damage");
        number(extra, c, "RepairCost", "minecraft:repair_cost");
        move(extra, "CustomModelData", c, "minecraft:custom_model_data");
        if (extra.getBooleanOr("Unbreakable", false)) c.put("minecraft:unbreakable", visibility(flags, 4));
        extra.remove("Unbreakable");
        if (extra.get("Trim") instanceof CompoundTag trim) {
            if ((flags & 128) != 0) trim.putBoolean("show_in_tooltip", false);
            move(extra, "Trim", c, "minecraft:trim");
        }
        if ((flags & 32) != 0) c.put("minecraft:hide_additional_tooltip", new CompoundTag());
        display(extra, c, flags);
        enchantments(extra, c, false, from, flags);
        modifiers(extra, c, flags);
        if (extra.get("EntityTag") instanceof CompoundTag entity) {
            if (id.equals("minecraft:armor_stand") && !entity.contains("id"))
                entity.putString("id", id);
            entityData(entity, from, to, nested);
            move(extra, "EntityTag", c, "minecraft:entity_data");
        }
        switch (id) {
            case "minecraft:enchanted_book" -> enchantments(extra, c, true, from, flags);
            case "minecraft:tipped_arrow", "minecraft:potion", "minecraft:lingering_potion",
                    "minecraft:splash_potion" -> potion(extra, c, from);
            case "minecraft:goat_horn" -> move(extra, "instrument", c, "minecraft:instrument");
            case "minecraft:writable_book", "minecraft:written_book" -> book(extra, c, id.equals("minecraft:written_book"));
            case "minecraft:player_head" -> {
                if (extra.contains("SkullOwner")) {
                    var profile = new Dynamic<>(NbtOps.INSTANCE, extra.remove("SkullOwner"));
                    c.put("minecraft:profile", (Tag) ItemStackComponentizationFix.fixProfile(profile).getValue());
                }
            }
            case "minecraft:firework_rocket", "minecraft:firework_star" -> fireworks(extra, c);
        }
        if (!extra.isEmpty()) c.put("minecraft:custom_data", extra);
        stack.remove("tag");
        if (!c.isEmpty()) stack.put("components", c);
    }

    private static void number(CompoundTag extra, CompoundTag c, String source, String key) {
        if (extra.get(source) instanceof NumericTag n) {
            int value = n.box().intValue();
            if (value != 0) c.putInt(key, value);
            extra.remove(source);
        }
    }

    private static CompoundTag visibility(int flags, int mask) {
        CompoundTag value = new CompoundTag();
        if ((flags & mask) != 0) value.putBoolean("show_in_tooltip", false);
        return value;
    }

    // Old names and lore hold JSON strings. The 4290 schema stores the
    // parsed component in NBT. Keep heterogeneous lists in their original order.
    private static Tag jsonText(Tag tag) {
        if (!(tag instanceof StringTag text)) return tag;
        String raw = text.value().trim();
        if (raw.isEmpty() || raw.equals("null")) return tag;
        if ("[{\"".indexOf(raw.charAt(0)) < 0) return null;
        try {
            return JsonOps.INSTANCE.convertTo(NbtOps.INSTANCE, JsonParser.parseString(raw));
        } catch (JsonParseException invalid) {
            return null;
        }
    }

    private static void decodeText(CompoundTag data, String name) {
        if (data.get(name) instanceof StringTag value) {
            Tag parsed = jsonText(value);
            if (parsed != null) data.put(name, parsed);
        }
    }

    private static void display(CompoundTag extra, CompoundTag c, int flags) {
        CompoundTag display = extra.getCompoundOrEmpty("display");
        if (display.get("Name") instanceof StringTag name) {
            if (jsonText(name) != null) c.put("minecraft:custom_name", name);
            display.remove("Name");
        }
        if (display.get("Lore") instanceof ListTag lines) {
            ListTag lore = new ListTag();
            for (Tag line : lines) {
                if (line instanceof StringTag && jsonText(line) != null) lore.add(line);
            }
            c.put("minecraft:lore", lore);
            display.remove("Lore");
        }
        if (display.contains("color") || (flags & 64) != 0) {
            CompoundTag color = visibility(flags, 64);
            color.putInt("rgb", display.getIntOr("color", 10511680));
            c.put("minecraft:dyed_color", color);
            display.remove("color");
        }
        if (display.isEmpty() && extra.get("display") instanceof CompoundTag) extra.remove("display");
    }

    private static CompoundTag filtered(Tag raw, Tag filtered) {
        CompoundTag pair = new CompoundTag();
        pair.put("raw", raw);
        if (filtered != null) pair.put("filtered", filtered);
        return pair;
    }

    private static void book(CompoundTag extra, CompoundTag c, boolean signed) {
        CompoundTag book = new CompoundTag();
        if (signed) {
            move(extra, "author", book, "author");
            move(extra, "generation", book, "generation");
            move(extra, "resolved", book, "resolved");
            book.put("title", filtered(StringTag.valueOf(extra.getStringOr("title", "")), extra.remove("filtered_title")));
            extra.remove("title");
        }
        if (extra.get("pages") instanceof ListTag list) {
            CompoundTag filters = extra.getCompoundOrEmpty("filtered_pages");
            ListTag pages = new ListTag();
            for (int i = 0; i < list.size(); i++)
                pages.add(filtered(list.get(i), filters.get(Integer.toString(i))));
            if (!pages.isEmpty()) book.put("pages", pages);
            extra.remove("pages");
            extra.remove("filtered_pages");
        }
        if (!book.isEmpty())
            c.put(signed ? "minecraft:written_book_content" : "minecraft:writable_book_content", book);
    }

    private static void enchantments(CompoundTag extra, CompoundTag c, boolean stored, int from, int flags) {
        String key = stored ? "StoredEnchantments" : "Enchantments";
        int mask = stored ? 32 : 1;
        CompoundTag levels = new CompoundTag();
        if (extra.get(key) instanceof ListTag entries) {
            for (int i = 0; i < entries.size(); i++) {
                CompoundTag entry = entries.getCompoundOrEmpty(i);
                String id = entry.getStringOr("id", "");
                if (from < 3803 && ("minecraft:sweeping".equals(id) || "sweeping".equals(id) || ":sweeping".equals(id)))
                    id = "minecraft:sweeping_edge";
                int level = entry.getIntOr("lvl", 0);
                if (!id.isEmpty() && level > 0) levels.putInt(id, Math.min(255, level));
            }
            extra.remove(key);
            if (levels.isEmpty()) c.putBoolean("minecraft:enchantment_glint_override", true);
        }
        if (!levels.isEmpty() || (flags & mask) != 0) {
            CompoundTag data = visibility(flags, mask);
            data.put("levels", levels);
            c.put(stored ? "minecraft:stored_enchantments" : "minecraft:enchantments", data);
        }
    }

    // Pre-3568 numeric effect identifiers are independent of the current registry order.
    private static final String[] EFFECTS = {
        "", "speed", "slowness", "haste", "mining_fatigue", "strength", "instant_health", "instant_damage",
        "jump_boost", "nausea", "regeneration", "resistance", "fire_resistance", "water_breathing",
        "invisibility", "blindness", "night_vision", "hunger", "weakness", "poison", "wither",
        "health_boost", "absorption", "saturation", "glowing", "levitation", "luck", "unluck",
        "slow_falling", "conduit_power", "dolphins_grace", "bad_omen", "hero_of_the_village", "darkness"
    };

    private static void effect(CompoundTag tag) {
        int code = tag.getIntOr("Id", 0);
        tag.remove("Id");
        if (code > 0 && code < EFFECTS.length) tag.putString("id", "minecraft:" + EFFECTS[code]);
        rename(tag, "Amplifier", "amplifier");
        rename(tag, "Ambient", "ambient");
        rename(tag, "Duration", "duration");
        rename(tag, "ShowParticles", "show_particles");
        rename(tag, "ShowIcon", "show_icon");
        if (tag.get("HiddenEffect") instanceof CompoundTag hidden) {
            effect(hidden);
            rename(tag, "HiddenEffect", "hidden_effect");
        }
    }

    private static void potion(CompoundTag extra, CompoundTag c, int from) {
        CompoundTag potion = new CompoundTag();
        String id = extra.getStringOr("Potion", "minecraft:empty");
        if (!id.equals("minecraft:empty")) potion.putString("potion", id);
        extra.remove("Potion");
        move(extra, "CustomPotionColor", potion, "custom_color");
        if (from < 3568 && extra.get("CustomPotionEffects") instanceof ListTag effects) {
            for (int i = 0; i < effects.size(); i++) effect(effects.getCompoundOrEmpty(i));
            rename(extra, "CustomPotionEffects", "custom_potion_effects");
        }
        move(extra, "custom_potion_effects", potion, "custom_effects");
        if (!potion.isEmpty()) c.put("minecraft:potion_contents", potion);
    }

    private static void explosion(CompoundTag data) {
        String shape = switch (data.getIntOr("Type", 0)) {
            case 1 -> "large_ball";
            case 2 -> "star";
            case 3 -> "creeper";
            case 4 -> "burst";
            default -> "small_ball";
        };
        data.remove("Type");
        data.putString("shape", shape);
        rename(data, "Colors", "colors");
        rename(data, "FadeColors", "fade_colors");
        rename(data, "Flicker", "has_twinkle");
        rename(data, "Trail", "has_trail");
    }

    private static void fireworks(CompoundTag extra, CompoundTag c) {
        if (extra.get("Explosion") instanceof CompoundTag star) {
            explosion(star);
            move(extra, "Explosion", c, "minecraft:firework_explosion");
        }
        if (extra.get("Fireworks") instanceof CompoundTag data) {
            CompoundTag rocket = new CompoundTag();
            rocket.putByte("flight_duration", data.getByteOr("Flight", (byte) 0));
            ListTag list = data.getListOrEmpty("Explosions");
            for (int i = 0; i < list.size(); i++) explosion(list.getCompoundOrEmpty(i));
            rocket.put("explosions", list);
            c.put("minecraft:fireworks", rocket);
            extra.remove("Fireworks");
        }
    }

    private static void modifiers(CompoundTag extra, CompoundTag c, int flags) {
        if (!(extra.get("AttributeModifiers") instanceof ListTag entries)) return;
        ListTag modifiers = new ListTag();
        for (int i = 0; i < entries.size(); i++) {
            CompoundTag row = entries.getCompoundOrEmpty(i);
            CompoundTag modifier = new CompoundTag();
            modifier.putString("type", row.getStringOr("AttributeName", ""));
            modifier.putString("name", row.getStringOr("Name", ""));
            modifier.putString("operation", switch (row.getIntOr("Operation", 0)) {
                case 1 -> "add_multiplied_base";
                case 2 -> "add_multiplied_total";
                default -> "add_value";
            });
            move(row, "Amount", modifier, "amount");
            move(row, "Slot", modifier, "slot");
            move(row, "UUID", modifier, "uuid");
            modifiers.add(modifier);
        }
        CompoundTag data = visibility(flags, 2);
        data.put("modifiers", modifiers);
        c.put("minecraft:attribute_modifiers", data);
        extra.remove("AttributeModifiers");
    }

    private static void attribute(CompoundTag tag, String field) {
        String name = tag.getStringOr(field, "");
        String id = qualify(name);
        if (id.startsWith("minecraft:generic.") || id.startsWith("minecraft:horse.") ||
                id.startsWith("minecraft:player.")) {
            tag.putString(field, "minecraft:" + id.substring(id.indexOf('.') + 1));
        }
    }

    private static void modifierId(CompoundTag tag) {
        String id = "unknown";
        int[] bits = tag.getIntArray("uuid").orElse(null);
        if (bits != null && bits.length == 4)
            id = new UUID((long) bits[0] << 32 | Integer.toUnsignedLong(bits[1]),
                    (long) bits[2] << 32 | Integer.toUnsignedLong(bits[3])).toString();
        tag.remove("uuid");
        tag.remove("name");
        tag.putString("id", "minecraft:" + id);
    }

    private static final String[] HAND = {"mainhand", "offhand"};
    private static final String[] ARMOR = {"feet", "legs", "chest", "head"};

    private static void slots(CompoundTag entity, String category, String[] names, CompoundTag equipment,
                              CompoundTag chances, int to, Consumer<CompoundTag> nested) {
        ListTag items = entity.getListOrEmpty(category + "Items");
        for (int i = 0; i < items.size(); i++) {
            CompoundTag item = items.getCompoundOrEmpty(i);
            if (!item.contains("id")) continue;
            nested.accept(item);
            if (to >= 4301 && i < names.length) equipment.put(names[i], item.copy());
        }
        String key = category + "DropChances";
        if (to >= 4293 && entity.get(key) instanceof ListTag drops) {
            for (int i = 0; i < Math.min(drops.size(), names.length); i++) {
                if (drops.get(i) instanceof NumericTag n && n.box().floatValue() != 0.085F)
                    chances.putFloat(names[i], n.box().floatValue());
            }
            entity.remove(key);
        }
    }

    private static void entityData(CompoundTag entity, int from, int to, Consumer<CompoundTag> nested) {
        String name = entity.getStringOr("id", "");
        if (name.isEmpty()) return;
        String id = qualify(name);
        if (!id.startsWith("minecraft:")) return;
        entity.putString("id", id);
        if (to >= 4290) decodeText(entity, "CustomName");
        CompoundTag equipment = new CompoundTag();
        CompoundTag chances = new CompoundTag();
        slots(entity, "Hand", HAND, equipment, chances, to, nested);
        slots(entity, "Armor", ARMOR, equipment, chances, to, nested);
        if (!equipment.isEmpty()) entity.put("equipment", equipment);
        if (!chances.isEmpty()) entity.put("drop_chances", chances);
        if (to >= 3945 && entity.get("Attributes") instanceof ListTag list) {
            for (int i = 0; i < list.size(); i++) {
                CompoundTag row = list.getCompoundOrEmpty(i);
                rename(row, "Base", "base");
                rename(row, "Name", "id");
                if (to >= 4055) attribute(row, "id");
            }
            rename(entity, "Attributes", "attributes");
        }
    }

    // These are also needed on stacks that already use the 3818 component format.
    public static void components(CompoundTag c, int from, int to) {
        if (from < 4055 && to >= 3945) {
            ListTag modifiers = c.getCompoundOrEmpty("minecraft:attribute_modifiers").getListOrEmpty("modifiers");
            for (int i = 0; i < modifiers.size(); i++) {
                CompoundTag row = modifiers.getCompoundOrEmpty(i);
                if (from < 3945) modifierId(row);
                if (to >= 4055) attribute(row, "type");
            }
        }
        if (from < 4175 && to >= 4175 && c.get("minecraft:custom_model_data") instanceof NumericTag n) {
            ListTag floats = new ListTag();
            floats.add(net.minecraft.nbt.FloatTag.valueOf(n.box().floatValue()));
            CompoundTag model = new CompoundTag();
            model.put("floats", floats);
            c.put("minecraft:custom_model_data", model);
        }
        if (from < 4290 && to >= 4290) {
            decodeText(c, "minecraft:custom_name");
            decodeText(c, "minecraft:item_name");
            if (c.get("minecraft:lore") instanceof ListTag lore) {
                for (int i = 0; i < lore.size(); i++) {
                    Tag parsed = jsonText(lore.get(i));
                    if (parsed != null) lore.set(i, parsed);
                }
            }
            if (c.get("minecraft:written_book_content") instanceof CompoundTag book) {
                ListTag pages = book.getListOrEmpty("pages");
                for (int i = 0; i < pages.size(); i++) {
                    CompoundTag page = pages.getCompoundOrEmpty(i);
                    decodeText(page, "raw");
                    decodeText(page, "filtered");
                }
            }
        }
        if (from < 4307 && to >= 4307) tooltip(c);
    }

    private static final String[] VISIBLE = {
        "minecraft:attribute_modifiers", "minecraft:enchantments", "minecraft:stored_enchantments",
        "minecraft:unbreakable", "minecraft:trim", "minecraft:dyed_color"
    };
    private static final String[] EXTRA = {
        "minecraft:potion_contents", "minecraft:instrument", "minecraft:fireworks",
        "minecraft:firework_explosion", "minecraft:written_book_content", "minecraft:banner_patterns",
        "minecraft:container", "minecraft:bundle_contents", "minecraft:map_id"
    };

    private static void tooltip(CompoundTag c) {
        ListTag hidden = new ListTag();
        for (String key : VISIBLE) {
            if (!(c.get(key) instanceof CompoundTag data)) continue;
            if (!data.getBooleanOr("show_in_tooltip", true)) hidden.add(StringTag.valueOf(key));
            data.remove("show_in_tooltip");
            String inner = switch (key) {
                case "minecraft:enchantments", "minecraft:stored_enchantments" -> "levels";
                case "minecraft:dyed_color" -> "rgb";
                case "minecraft:attribute_modifiers" -> "modifiers";
                default -> null;
            };
            if (inner != null && data.contains(inner)) c.put(key, data.get(inner));
        }
        if (c.remove("minecraft:hide_additional_tooltip") != null) {
            for (String key : EXTRA) if (c.contains(key)) hidden.add(StringTag.valueOf(key));
        }
        boolean all = c.remove("minecraft:hide_tooltip") != null;
        if (all || !hidden.isEmpty()) {
            CompoundTag tooltip = new CompoundTag();
            tooltip.putBoolean("hide_tooltip", all);
            tooltip.put("hidden_components", hidden);
            c.put("minecraft:tooltip_display", tooltip);
        }
    }
}
