import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { COMMAND_ACCESS } from '../config/kenesData';
import { buildCharterMessage, buildTicketPanel } from '../services/contentBuilders';
import { getTextChannel } from '../utils/guildResolver';
import { ensureRoles } from '../utils/permissions';
import type { SlashCommand } from './types';

export const ticketPanelKurCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('ticket-panel-kur')
    .setDescription('Destek & başvuru panelini (isteğe bağlı olarak tüzüğü de) yeniden gönderir.')
    .setContexts(InteractionContextType.Guild)
    .addBooleanOption((o) =>
      o.setName('tuzugu_de_yenile').setDescription('#kenes-tuzugu-bitig mesajını da yeniden gönder ve sabitle'),
    ),

  async execute(interaction) {
    if (!(await ensureRoles(interaction, interaction.member, COMMAND_ACCESS.ticketPanel))) return;
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    const panelChannel = getTextChannel(interaction.guild, 'destekPanel') ?? (interaction.channel?.isTextBased() ? interaction.channel : null);
    if (!panelChannel || !('send' in panelChannel)) {
      await interaction.editReply('❌ Panelin gönderileceği kanal bulunamadı.');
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
      const charterChannel = getTextChannel(interaction.guild, 'tuzuk');
      if (charterChannel) {
        const pins = await charterChannel.messages.fetchPins().catch(() => null);
        for (const { message } of pins?.items ?? []) {
          if (message.author.id === interaction.client.user.id) await message.delete().catch(() => undefined);
        }
        const charter = await charterChannel.send(buildCharterMessage(interaction.guild));
        await charter.pin().catch(() => undefined);
        lines.push(`✅ Keneş Bitigi yenilendi: ${charter.url}`);
      } else lines.push('⚠️ Tüzük kanalı bulunamadı.');
    }

    await interaction.editReply(lines.join('\n'));
  },
};
