package net.gojocraft.gojoenchant;

import java.io.InputStream;
import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Base64;
import java.util.zip.ZipEntry;
import java.util.zip.ZipOutputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Random;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.Registry;
import org.bukkit.block.Block;
import org.bukkit.block.TileState;
import org.bukkit.command.Command;
import org.bukkit.command.CommandSender;
import org.bukkit.enchantments.Enchantment;
import org.bukkit.entity.Player;
import org.bukkit.entity.ItemDisplay;
import org.bukkit.entity.Interaction;
import org.bukkit.entity.EntityType;
import org.bukkit.event.player.PlayerInteractAtEntityEvent;
import org.bukkit.event.entity.EntityDamageByEntityEvent;
import org.bukkit.entity.ItemDisplay.ItemDisplayTransform;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.block.Action;
import org.bukkit.event.block.BlockPlaceEvent;
import org.bukkit.event.inventory.InventoryClickEvent;
import org.bukkit.event.inventory.InventoryDragEvent;
import org.bukkit.event.player.PlayerInteractEvent;
import org.bukkit.event.player.PlayerJoinEvent;
import org.bukkit.inventory.Inventory;
import org.bukkit.inventory.InventoryHolder;
import org.bukkit.inventory.ShapedRecipe;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.EnchantmentStorageMeta;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.persistence.PersistentDataType;
import org.bukkit.plugin.java.JavaPlugin;

public final class GojoEnchant extends JavaPlugin implements Listener {
    private int maxLevel;
    private NamespacedKey tableKey;
    private NamespacedKey guiKey;
    private NamespacedKey displayKey;

    private static final int INPUT_SLOT = 13;
    private static final int APPLY_SLOT = 22;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        maxLevel = Math.max(1, Math.min(1000, getConfig().getInt("max-level", 1000)));
        tableKey = new NamespacedKey(this, "special_table");
        guiKey = new NamespacedKey(this, "special_gui");
        displayKey = new NamespacedKey(this, "special_table_entity");
        getServer().getPluginManager().registerEvents(this, this);
        registerRecipes();
        exportResourcePack();
        getLogger().info("GojoEnchant ativo. Nível máximo: " + maxLevel);
    }

    @Override
    public boolean onCommand(CommandSender sender, Command command, String label, String[] args) {
        if (!sender.hasPermission("gojoenchant.admin")) {
            sender.sendMessage("§cNão tens permissão.");
            return true;
        }
        if (args.length == 1 && args[0].equalsIgnoreCase("table")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("§cSó um jogador pode receber a mesa.");
                return true;
            }
            ItemStack table = createTableItem();
            player.getInventory().addItem(table).values().forEach(left ->
                player.getWorld().dropItemNaturally(player.getLocation(), left));
            player.sendMessage("§aRecebeste a Mesa GojoEnchant.");
            return true;
        }
        if (args.length == 1 && args[0].equalsIgnoreCase("books")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("§cSó um jogador pode receber os livros.");
                return true;
            }
            giveSpecialBooks(player, null);
            return true;
        }
        if (args.length == 2 && args[0].equalsIgnoreCase("book")) {
            if (!(sender instanceof Player player)) {
                sender.sendMessage("§cSó um jogador pode receber livros.");
                return true;
            }
            giveSpecialBooks(player, args[1]);
            return true;
        }
        if (args.length == 1 && args[0].equalsIgnoreCase("list")) {
            List<String> names = new ArrayList<>();
            for (Enchantment enchantment : Registry.ENCHANTMENT) names.add(enchantment.getKey().toString());
            sender.sendMessage("§dEncantamentos registados (" + names.size() + "): §f" + String.join("§7, §f", names));
            return true;
        }
        if (args.length < 2) {
            sender.sendMessage("§eUsa: /gojoenchant table | books | book <nome> | list | <all|minecraft:nome> <nível>");
            return true;
        }
        int level;
        try {
            level = Integer.parseInt(args[1]);
        } catch (NumberFormatException ex) {
            sender.sendMessage("§cO nível tem de ser um número.");
            return true;
        }
        level = Math.max(1, Math.min(maxLevel, level));
        if (!(sender instanceof Player player)) {
            sender.sendMessage("§cSó um jogador pode usar este comando.");
            return true;
        }
        ItemStack item = player.getInventory().getItemInMainHand();
        if (item.getType().isAir()) {
            sender.sendMessage("§cSegura um item na mão.");
            return true;
        }
        ItemMeta meta = item.getItemMeta();
        int applied = 0;
        if (args[0].equalsIgnoreCase("all")) {
            for (Enchantment enchantment : Registry.ENCHANTMENT) {
                if (apply(meta, enchantment, level)) applied++;
            }
        } else {
            NamespacedKey key = NamespacedKey.fromString(args[0].toLowerCase(Locale.ROOT));
            Enchantment enchantment = key == null ? null : Registry.ENCHANTMENT.get(key);
            if (enchantment == null) {
                sender.sendMessage("§cEncantamento desconhecido. Usa /gojoenchant list");
                return true;
            }
            if (apply(meta, enchantment, level)) applied++;
        }
        item.setItemMeta(meta);
        sender.sendMessage("§aGojoEnchant: " + applied + " encantamento(s), nível " + level + ".");
        return true;
    }



    private void exportResourcePack() {
        Path output = getDataFolder().toPath().resolve("GojoEnchant-ResourcePack.zip");
        String[] files = {
            "pack/pack.mcmeta",
            "pack/assets/gojoenchant/items/table.json",
            "pack/assets/gojoenchant/models/block/table.json"
        };
        String[] textures = {
            "crystal.png", "stone.png", "top.png"
        };
        try {
            Files.createDirectories(output.getParent());
            try (ZipOutputStream zip = new ZipOutputStream(Files.newOutputStream(output))) {
                for (String file : files) {
                    try (InputStream in = getResource(file)) {
                        if (in == null) throw new IOException("Recurso ausente: " + file);
                        zip.putNextEntry(new ZipEntry(file.substring("pack/".length())));
                        in.transferTo(zip);
                        zip.closeEntry();
                    }
                }
                for (String texture : textures) {
                    String resource = "pack/assets/gojoenchant/textures/block/" + texture + ".b64";
                    try (InputStream in = getResource(resource)) {
                        if (in == null) throw new IOException("Textura ausente: " + resource);
                        String encoded = new String(in.readAllBytes(), java.nio.charset.StandardCharsets.UTF_8).trim();
                        byte[] png = Base64.getDecoder().decode(encoded);
                        zip.putNextEntry(new ZipEntry("assets/gojoenchant/textures/block/" + texture));
                        zip.write(png);
                        zip.closeEntry();
                    }
                }
            }
            getLogger().info("Resource Pack 3D exportado para: " + output.toAbsolutePath());
        } catch (IOException | IllegalArgumentException ex) {
            getLogger().severe("Não foi possível exportar o Resource Pack 3D: " + ex.getMessage());
        }
    }

    private ItemStack createTableItem() {
        ItemStack table = new ItemStack(Material.ENCHANTING_TABLE);
        ItemMeta meta = table.getItemMeta();
        meta.setDisplayName("§5§lMesa GojoEnchant");
        meta.setLore(List.of("§7Mesa especial do GojoCraft", "§dClique direito para abrir", "§8Receita: obsidiana, diamantes e livro"));
        meta.getPersistentDataContainer().set(tableKey, PersistentDataType.BYTE, (byte) 1);
        meta.setItemModel(new NamespacedKey("gojoenchant", "table"));
        table.setItemMeta(meta);
        return table;
    }

    private void registerRecipes() {
        ShapedRecipe tableRecipe = new ShapedRecipe(new NamespacedKey(this, "gojo_table"), createTableItem());
        tableRecipe.shape("OBO", "DCD", "OEO");
        tableRecipe.setIngredient('O', Material.OBSIDIAN);
        tableRecipe.setIngredient('B', Material.BOOK);
        tableRecipe.setIngredient('D', Material.DIAMOND);
        tableRecipe.setIngredient('C', Material.ENCHANTING_TABLE);
        tableRecipe.setIngredient('E', Material.ENDER_EYE);
        getServer().addRecipe(tableRecipe);

        addBookRecipe("warrior_book", "guerreiro", Material.IRON_SWORD,
            new String[]{"minecraft:sharpness", "minecraft:knockback", "minecraft:fire_aspect"});
        addBookRecipe("guardian_book", "guardiao", Material.SHIELD,
            new String[]{"minecraft:protection", "minecraft:unbreaking", "minecraft:mending"});
        addBookRecipe("miner_book", "minerador", Material.DIAMOND_PICKAXE,
            new String[]{"minecraft:efficiency", "minecraft:fortune", "minecraft:unbreaking"});
        addBookRecipe("archer_book", "arqueiro", Material.BOW,
            new String[]{"minecraft:power", "minecraft:punch", "minecraft:flame", "minecraft:infinity"});
        addBookRecipe("supreme_book", "supremo", Material.NETHER_STAR, new String[]{"ALL"});
    }

    private void addBookRecipe(String keyName, String bookName, Material center, String[] enchantments) {
        ItemStack result = createBook(bookDisplayName(bookName), "§7Livro especial GojoCraft", enchantments);
        ShapedRecipe recipe = new ShapedRecipe(new NamespacedKey(this, keyName), result);
        recipe.shape(" A ", "ABA", " A ");
        recipe.setIngredient('A', Material.AMETHYST_SHARD);
        recipe.setIngredient('B', center);
        getServer().addRecipe(recipe);
    }

    private String bookDisplayName(String name) {
        return switch (name) {
            case "guerreiro" -> "§6§lLivro do Guerreiro";
            case "guardiao" -> "§b§lLivro do Guardião";
            case "minerador" -> "§a§lLivro do Minerador";
            case "arqueiro" -> "§d§lLivro do Arqueiro";
            default -> "§5§lLivro Supremo Gojo";
        };
    }

    private void giveSpecialBooks(Player player, String requested) {
        List<ItemStack> books = new ArrayList<>();
        books.add(createBook("§6§lLivro do Guerreiro", "§7Força para combate corpo a corpo",
            new String[]{"minecraft:sharpness", "minecraft:knockback", "minecraft:fire_aspect"}));
        books.add(createBook("§b§lLivro do Guardião", "§7Proteção para armaduras",
            new String[]{"minecraft:protection", "minecraft:unbreaking", "minecraft:mending"}));
        books.add(createBook("§a§lLivro do Minerador", "§7Eficiência para ferramentas",
            new String[]{"minecraft:efficiency", "minecraft:fortune", "minecraft:unbreaking"}));
        books.add(createBook("§d§lLivro do Arqueiro", "§7Poder para arcos",
            new String[]{"minecraft:power", "minecraft:punch", "minecraft:flame", "minecraft:infinity"}));
        books.add(createBook("§5§lLivro Supremo Gojo", "§7Todos os encantamentos registados",
            new String[]{"ALL"}));
        if (requested != null) {
            String wanted = requested.toLowerCase(Locale.ROOT);
            String[] names = {"guerreiro", "guardiao", "minerador", "arqueiro", "supremo"};
            int index = -1;
            for (int i = 0; i < names.length; i++) if (names[i].equals(wanted)) index = i;
            if (index < 0) {
                player.sendMessage("§cLivro desconhecido. Usa: guerreiro, guardiao, minerador, arqueiro ou supremo.");
                return;
            }
            ItemStack selected = books.get(index);
            player.getInventory().addItem(selected).values().forEach(left ->
                player.getWorld().dropItemNaturally(player.getLocation(), left));
            player.sendMessage("§aRecebeste o " + selected.getItemMeta().getDisplayName() + "§a.");
            return;
        }
        for (ItemStack book : books) {
            player.getInventory().addItem(book).values().forEach(left ->
                player.getWorld().dropItemNaturally(player.getLocation(), left));
        }
        player.sendMessage("§aRecebeste os 5 livros especiais Gojo!");
    }

    private ItemStack createBook(String name, String description, String[] enchantmentKeys) {
        ItemStack item = new ItemStack(Material.ENCHANTED_BOOK);
        EnchantmentStorageMeta meta = (EnchantmentStorageMeta) item.getItemMeta();
        meta.setDisplayName(name);
        meta.setLore(List.of(description, "§8Livro especial GojoCraft", "§eNível: " + maxLevel));
        if (enchantmentKeys.length == 1 && enchantmentKeys[0].equals("ALL")) {
            for (Enchantment enchantment : Registry.ENCHANTMENT) {
                meta.addStoredEnchant(enchantment, maxLevel, true);
            }
        } else {
            for (String keyText : enchantmentKeys) {
                NamespacedKey key = NamespacedKey.fromString(keyText);
                Enchantment enchantment = key == null ? null : Registry.ENCHANTMENT.get(key);
                if (enchantment != null) meta.addStoredEnchant(enchantment, maxLevel, true);
            }
        }
        item.setItemMeta(meta);
        return item;
    }

    private boolean apply(ItemMeta meta, Enchantment enchantment, int level) {
        if (meta instanceof EnchantmentStorageMeta book) return book.addStoredEnchant(enchantment, level, true);
        return meta.addEnchant(enchantment, level, true);
    }

    @EventHandler
    public void onJoin(PlayerJoinEvent event) {
        String packUrl = getConfig().getString("resource-pack.url", "").trim();
        if (packUrl.isEmpty() || packUrl.equalsIgnoreCase("COLOCA_AQUI_O_LINK_DIRETO_DO_RESOURCE_PACK")) return;
        String hash = getConfig().getString("resource-pack.sha1", "").trim();
        try {
            if (hash.matches("(?i)[0-9a-f]{40}")) {
                event.getPlayer().setResourcePack(packUrl, java.util.HexFormat.of().parseHex(hash),
                    getConfig().getString("resource-pack.prompt", "O GojoCraft usa este pacote para mostrar a mesa 3D."),
                    getConfig().getBoolean("resource-pack.required", false));
            } else {
                event.getPlayer().setResourcePack(packUrl,
                    getConfig().getString("resource-pack.prompt", "O GojoCraft usa este pacote para mostrar a mesa 3D."),
                    getConfig().getBoolean("resource-pack.required", false));
            }
        } catch (IllegalArgumentException ex) {
            getLogger().warning("URL ou SHA-1 do Resource Pack inválido: " + ex.getMessage());
        }
    }

    @EventHandler
    public void onPlace(BlockPlaceEvent event) {
        ItemMeta meta = event.getItemInHand().getItemMeta();
        if (meta == null || !meta.getPersistentDataContainer().has(tableKey, PersistentDataType.BYTE)) return;
        event.setCancelled(true);
        Block block = event.getBlockPlaced();
        org.bukkit.Location location = block.getLocation().add(0.5, 0, 0.5);
        getServer().getScheduler().runTask(this, () -> {
            block.setType(Material.AIR, false);
            ItemStack model = createTableItem();
            ItemDisplay display = (ItemDisplay) block.getWorld().spawnEntity(location, EntityType.ITEM_DISPLAY);
            display.setItemStack(model);
            display.setItemDisplayTransform(ItemDisplayTransform.FIXED);
            display.setPersistent(true);
            display.getPersistentDataContainer().set(displayKey, PersistentDataType.BYTE, (byte) 1);
            Interaction hitbox = (Interaction) block.getWorld().spawnEntity(location.clone().add(0, 0.5, 0), EntityType.INTERACTION);
            hitbox.setInteractionWidth(1.0f);
            hitbox.setInteractionHeight(1.0f);
            hitbox.setResponsive(true);
            hitbox.setPersistent(true);
            hitbox.getPersistentDataContainer().set(displayKey, PersistentDataType.BYTE, (byte) 1);
        });
        event.getPlayer().sendMessage("§dMesa GojoEnchant colocada.");
    }

    @EventHandler
    public void onUseTableEntity(PlayerInteractAtEntityEvent event) {
        if (!event.getRightClicked().getPersistentDataContainer().has(displayKey, PersistentDataType.BYTE)) return;
        event.setCancelled(true);
        openTable(event.getPlayer());
    }

    @EventHandler
    public void onDamageTableEntity(EntityDamageByEntityEvent event) {
        if (!(event.getDamager() instanceof Player)) return;
        if (!event.getEntity().getPersistentDataContainer().has(displayKey, PersistentDataType.BYTE)) return;
        event.setCancelled(true);
        if (event.getEntity() instanceof Interaction) {
            org.bukkit.Location location = event.getEntity().getLocation();
            event.getEntity().getNearbyEntities(1.5, 1.5, 1.5).stream()
                .filter(entity -> entity instanceof ItemDisplay)
                .filter(entity -> entity.getPersistentDataContainer().has(displayKey, PersistentDataType.BYTE))
                .forEach(org.bukkit.entity.Entity::remove);
            event.getEntity().remove();
            location.getBlock().setType(Material.AIR, false);
        }
    }

    private void openTable(Player player) {
        Inventory inventory = getServer().createInventory(new SpecialMenu(), 27, "§5Mesa GojoEnchant");
        ItemStack pane = new ItemStack(Material.PURPLE_STAINED_GLASS_PANE);
        ItemMeta paneMeta = pane.getItemMeta();
        paneMeta.setDisplayName(" ");
        pane.setItemMeta(paneMeta);
        for (int slot = 0; slot < 27; slot++) if (slot != INPUT_SLOT && slot != APPLY_SLOT) inventory.setItem(slot, pane);
        ItemStack button = new ItemStack(Material.ENCHANTED_BOOK);
        ItemMeta buttonMeta = button.getItemMeta();
        buttonMeta.setDisplayName("§d§lENCANTAR");
        buttonMeta.setLore(List.of("§7Aplica todos os encantamentos", "§7registados no item, até nível " + maxLevel, "§cInclui combinações incompatíveis"));
        button.setItemMeta(buttonMeta);
        inventory.setItem(APPLY_SLOT, button);
        player.openInventory(inventory);
    }

    @EventHandler
    public void onMenuClick(InventoryClickEvent event) {
        if (!(event.getView().getTopInventory().getHolder() instanceof SpecialMenu)) return;
        if (event.getClickedInventory() == null || event.getClickedInventory() != event.getView().getTopInventory()) {
            if (event.isShiftClick()) event.setCancelled(true);
            return;
        }
        int slot = event.getRawSlot();
        if (slot != INPUT_SLOT && slot != APPLY_SLOT) {
            event.setCancelled(true);
            return;
        }
        if (slot == APPLY_SLOT) {
            event.setCancelled(true);
            if (!(event.getWhoClicked() instanceof Player player)) return;
            ItemStack input = event.getView().getTopInventory().getItem(INPUT_SLOT);
            if (input == null || input.getType().isAir()) {
                player.sendMessage("§cColoca um item no espaço central.");
                return;
            }
            ItemStack result = input.clone();
            ItemMeta meta = result.getItemMeta();
            int applied = 0;
            for (Enchantment enchantment : Registry.ENCHANTMENT) if (apply(meta, enchantment, maxLevel)) applied++;
            result.setItemMeta(meta);
            event.getView().getTopInventory().setItem(INPUT_SLOT, null);
            player.getInventory().addItem(result).values().forEach(left -> player.getWorld().dropItemNaturally(player.getLocation(), left));
            player.sendMessage("§aMesa GojoEnchant: " + applied + " encantamentos aplicados no nível " + maxLevel + ".");
            player.closeInventory();
        }
    }

    @EventHandler
    public void onMenuDrag(InventoryDragEvent event) {
        if (!(event.getView().getTopInventory().getHolder() instanceof SpecialMenu)) return;
        for (int raw : event.getRawSlots()) {
            if (raw < event.getView().getTopInventory().getSize() && raw != INPUT_SLOT) {
                event.setCancelled(true);
                return;
            }
        }
    }

    private static final class SpecialMenu implements InventoryHolder {
        @Override public Inventory getInventory() { return null; }
    }
}
