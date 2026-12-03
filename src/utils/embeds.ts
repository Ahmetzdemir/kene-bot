import { EmbedBuilder, MessageFlags, type RepliableInteraction } from 'discord.js';
import { COLORS, KENES } from '../config/kenesData';
import { createLogger } from './logger';

const log = createLogger('embeds');

/** Keneş kurumsal embed şablonu. */
export function kenesEmbed(color: number = COLORS.brand): EmbedBuilder {
  return new EmbedBuilder().setColor(color).setFooter({ text: KENES.footer }).setTimestamp();
}

/** Discord embed sınırlarına uygun kırpma. */
export function truncate(text: string, max: number): string {
  return text.length <= max ? text : `${text.slice(0, max - 1)}…`;
}

/** Slash komutlarında yazılan "\n" ifadelerini gerçek satır sonuna çevirir. */
export function multiline(text: string): string {
  return text.replace(/\\n/g, '\n');
}

export const discordTime = (ms: number, style: 'F' | 'R' | 'f' | 'D' = 'F') => `<t:${Math.floor(ms / 1000)}:${style}>`;

/** Etkileşimin durumuna göre güvenli ephemeral yanıt. */
export async function safeReply(interaction: RepliableInteraction, content: string): Promise<void> {
  try {
    if (interaction.deferred && !interaction.replied) await interaction.editReply({ content, embeds: [], components: [] });
    else if (interaction.replied || interaction.deferred) await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
    else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  } catch (err) {
    log.warn('Etkileşime yanıt verilemedi.', err);
  }
}
