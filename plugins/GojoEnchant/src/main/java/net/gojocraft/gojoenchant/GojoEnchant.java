package net.gojocraft.gojoenchant;

import java.util.Locale;
import org.bukkit.Material;
import org.bukkit.NamespacedKey;
import org.bukkit.Registry;
import org.bukkit.enchantments.Enchantment;
import org.bukkit.event.EventHandler;
import org.bukkit.event.Listener;
import org.bukkit.event.enchantment.EnchantItemEvent;
import org.bukkit.inventory.ItemStack;
import org.bukkit.inventory.meta.EnchantmentStorageMeta;
import org.bukkit.inventory.meta.ItemMeta;
import org.bukkit.plugin.java.JavaPlugin;

public final class GojoEnchant extends JavaPlugin implements Listener {
    private int maxLevel;

    @Override
    public void onEnable() {
        saveDefaultConfig();
        maxLevel = Math.max(1, getConfig().getInt("max-level", 1000));
        getServer().getPluginManager().registerEvents(this, this);
        if (getCommand("gojoenchant") != null) {
            getCommand("gojoenchant").setExecutor((sender, command, label, args) -> {
                if (!sender.hasPermission("gojoenchant.admin")) {
                    sender.sendMessage("§cNão tens permissão.");
                    return true;
                }
                if (args.length < 2) {
                    sender.sendMessage("§eUsa: /gojoenchant <all|encantamento> <nível>");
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
                ItemStack item = sender instanceof org.bukkit.entity.Player player
                    ? player.getInventory().getItemInMainHand() : null;
                if (item == null || item.getType() == Material.AIR) {
                    sender.sendMessage("§cSegura um item na mão.");
                    return true;
                }

                ItemMeta meta = item.getItemMeta();
                if (meta == null) {
                    sender.sendMessage("§cEste item não aceita metadados de encantamento.");
                    return true;
                }

                int applied = 0;
                if (args[0].equalsIgnoreCase("all")) {
                    for (Enchantment enchantment : Registry.ENCHANTMENT) {
                        applied += apply(meta, enchantment, level) ? 1 : 0;
                    }
                } else {
                    NamespacedKey key = NamespacedKey.fromString(args[0].toLowerCase(Locale.ROOT));
                    Enchantment enchantment = key == null ? null : Registry.ENCHANTMENT.get(key);
                    if (enchantment == null) {
                        sender.sendMessage("§cEncantamento desconhecido. Usa /gojoenchant list");
                        return true;
                    }
                    if (!apply(meta, enchantment, level)) {
                        sender.sendMessage("§cNão foi possível aplicar esse encantamento.");
                        return true;
                    }
                    applied = 1;
                }

                item.setItemMeta(meta);
                sender.sendMessage("§aGojoEnchant: " + applied + " encantamento(s) aplicado(s), nível " + level + ".");
                return true;
            });
        }
        getLogger().info("GojoEnchant ativo. Nível máximo: " + maxLevel);
    }

    private boolean apply(ItemMeta meta, Enchantment enchantment, int level) {
        if (meta instanceof EnchantmentStorageMeta book) {
            book.addStoredEnchant(enchantment, level, true);
            return true;
        }
        return meta.addEnchant(enchantment, level, true);
    }

    @EventHandler
    public void onEnchant(EnchantItemEvent event) {
        int tableLevel = Math.max(1, Math.min(maxLevel,
            getConfig().getInt("enchanting-table-level", 1000)));
        event.getEnchantsToAdd().replaceAll((enchantment, level) -> tableLevel);
    }
}
