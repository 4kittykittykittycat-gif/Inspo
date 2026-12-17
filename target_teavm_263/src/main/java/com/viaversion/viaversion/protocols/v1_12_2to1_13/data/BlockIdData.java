// minecraft-web by chiikabu (https://github.com/chiikabu)

package com.viaversion.viaversion.protocols.v1_12_2to1_13.data;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;
import com.viaversion.viaversion.protocols.v1_12_2to1_13.Protocol1_12_2To1_13;
import it.unimi.dsi.fastutil.ints.Int2ObjectMap;
import it.unimi.dsi.fastutil.ints.Int2ObjectOpenHashMap;
import java.io.IOException;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import java.util.logging.Level;

/**
 * TeaVM-compatible reflection-free replacement for ViaVersion's {@code BlockIdData}.
 */
public class BlockIdData {
	public static final Map<String, String[]> blockIdMapping = new HashMap<>();
	public static final Map<String, String[]> fallbackReverseMapping = new HashMap<>();
	public static final Int2ObjectMap<String> numberIdToString = new Int2ObjectOpenHashMap<>();

	public static void init() {
		InputStream stream = MappingData1_13.class.getClassLoader()
			.getResourceAsStream("assets/viaversion/data/blockIds1.12to1.13.json");
		if (stream != null) {
			try (InputStreamReader reader = new InputStreamReader(stream, StandardCharsets.UTF_8)) {
				JsonObject obj = JsonParser.parseReader(reader).getAsJsonObject();
				for (Map.Entry<String, JsonElement> entry : obj.entrySet()) {
					JsonArray arr = entry.getValue().getAsJsonArray();
					String[] vals = new String[arr.size()];
					for (int i = 0; i < arr.size(); i++) {
						vals[i] = arr.get(i).getAsString();
					}
					blockIdMapping.put(entry.getKey(), vals);
				}
				Map<String, List<String>> reverse = new HashMap<>();
				for (Map.Entry<String, String[]> entry : blockIdMapping.entrySet()) {
					for (String val : entry.getValue()) {
						reverse.computeIfAbsent(val, k -> new ArrayList<>()).add(entry.getKey());
					}
				}
				reverse.forEach((key, list) -> fallbackReverseMapping.put(key, list.toArray(new String[0])));
			} catch (IOException e) {
				Protocol1_12_2To1_13.LOGGER.log(Level.SEVERE, "Failed to load block id mappings", e);
			}
		}

		InputStream numStream = MappingData1_13.class.getClassLoader()
			.getResourceAsStream("assets/viaversion/data/blockNumberToString1.12.json");
		if (numStream != null) {
			try (InputStreamReader reader = new InputStreamReader(numStream, StandardCharsets.UTF_8)) {
				JsonObject obj = JsonParser.parseReader(reader).getAsJsonObject();
				for (Map.Entry<String, JsonElement> entry : obj.entrySet()) {
					numberIdToString.put(Integer.parseInt(entry.getKey()), entry.getValue().getAsString());
				}
			} catch (IOException e) {
				Protocol1_12_2To1_13.LOGGER.log(Level.SEVERE, "Failed to load block number to string mappings", e);
			}
		}
	}
}
