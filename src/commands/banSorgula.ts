import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { banRepository } from '../database/banRepository';
import { buildBanQueryEmbed, isValidSteamId64 } from '../services/banService';
import type { SlashCommand } from './types';

export const banSorgulaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('ban-sorgula')
    .setDescription('Ortak ban listesini SteamID64 veya oyuncu adıyla sorgular.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('steam_id64').setDescription('17 haneli SteamID64').setMinLength(17).setMaxLength(17))
    .addStringOption((o) => o.setName('oyuncu_adi').setDescription('Oyuncu adı (kısmi arama)').setMinLength(2).setMaxLength(64))
    .addBooleanOption((o) => o.setName('herkese_goster').setDescription('Sonuç kanalda herkese gösterilsin mi?')),
  policy: { access: 'public' },

  async execute(interaction) {
    const steamId = interaction.options.getString('steam_id64')?.trim();
    const name = interaction.options.getString('oyuncu_adi')?.trim();
    const ephemeral = !(interaction.options.getBoolean('herkese_goster') ?? false);

    if (!steamId && !name) {
      await interaction.reply({ content: '⚠️ `steam_id64` veya `oyuncu_adi` parametrelerinden en az birini girin.', flags: MessageFlags.Ephemeral });
      return;
    }
    if (steamId && !isValidSteamId64(steamId)) {
      await interaction.reply({ content: '⚠️ Geçersiz SteamID64 (7656119 ile başlayan 17 haneli sayı).', flags: MessageFlags.Ephemeral });
      return;
    }

    const results = steamId
      ? [banRepository.findBySteamId(interaction.guildId, steamId)].filter((r) => r !== undefined)
      : banRepository.searchByName(interaction.guildId, name!);

    await interaction.reply({
      ...buildBanQueryEmbed(steamId ?? name!, results),
      flags: ephemeral ? MessageFlags.Ephemeral : undefined,
    });
  },
};
