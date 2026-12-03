import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { buildTicketPanel } from '../services/contentBuilders';
import { getTextChannel } from '../utils/guildResolver';
import { refreshCharterInChannel } from './tuzukDuzenle';
import type { SlashCommand } from './types';

export const ticketPanelKurCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('ticket-panel-kur')
    .setDescription('Destek & başvuru panelini (isteğe bağlı olarak tüzüğü de) yeniden gönderir.')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((o) =>
      o.setName('tuzugu_de_yenile').setDescription('#kenes-tuzugu-bitig mesajını da yeniden gönder ve sabitle'),
    ),
  policy: { access: 'baskan', commandRoomOnly: true },

  async execute(interaction) {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const panelChannel = getTextChannel(interaction.guild, 'destekPanel');
    if (!panelChannel) {
      await interaction.editReply('❌ `#destek-ve-basvuru` kanalı bulunamadı. Önce `/kenes-kur` çalıştırın.');
      return;
    }

    const lines: string[] = [];
    try {
      // Eski bot panellerini temizle (yalnızca botun kendi mesajları).
      const recent = await panelChannel.messages.fetch({ limit: 50 });
      const old = recent.filter((m) => m.author.id === interaction.client.user.id);
      for (const m of old.values()) await m.delete().catch(() => undefined);

      const panel = await panelChannel.send(buildTicketPanel());
      lines.push(`✅ Destek paneli gönderildi: ${panel.url}`);
    } catch {
      lines.push('❌ Destek paneli gönderilemedi.');
    }

    if (interaction.options.getBoolean('tuzugu_de_yenile')) {
      const res = await refreshCharterInChannel(interaction.guild, interaction.client.user.id);
      lines.push(res.ok ? `✅ Keneş Tüzüğü (Bitig) yenilendi: ${res.url}` : `⚠️ ${res.error}`);
    }

    await interaction.editReply(lines.join('\n'));
  },
};
