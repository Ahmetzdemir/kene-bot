/**
 * Butonlu özel destek odası (ticket) sistemi.
 * customId biçimi: ticket:open:<tür> | ticket:close:<id> | ticket:delete:<id>
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  MessageFlags,
  type ButtonInteraction,
  type CategoryChannel,
  type Guild,
} from 'discord.js';
import { COLORS, TICKET_BY_KEY, type CategoryKey, type TicketTypeKey } from '../config/kenesData';
import { configRepository } from '../database/configRepository';
import { ticketRepository, type TicketRecord } from '../database/ticketRepository';
import { AssetBundle, sanitizeFileName } from '../utils/assetLoader';
import { discordTime, kenesEmbed } from '../utils/embeds';
import { channelConfigKey, getCategory, getRoleIds } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { categoryOverwrites, contextFromGuild, hasAnyRole, isAdmin, ticketOverwrites } from '../utils/permissions';

const log = createLogger('ticket');

const CATEGORY_FOR: Record<'cat_aktifDestek' | 'cat_arsiv', { name: string; access: 'ticketCategory' | 'archive' }> = {
  cat_aktifDestek: { name: '🎫 AKTİF DESTEK ODALARI', access: 'ticketCategory' },
  cat_arsiv: { name: '🗄️ DESTEK ARŞİVİ (Kapalı Talepler)', access: 'archive' },
};

/** Kategori silinmişse yeniden oluşturur (kurulum yapılmamış sunucular için de güvenli). */
async function ensureCategory(guild: Guild, key: 'cat_aktifDestek' | 'cat_arsiv'): Promise<CategoryChannel> {
  const existing = getCategory(guild, key);
  if (existing) return existing;
  const me = await guild.members.fetchMe();
  const def = CATEGORY_FOR[key];
  const created = await guild.channels.create({
    name: def.name,
    type: ChannelType.GuildCategory,
    permissionOverwrites: categoryOverwrites(contextFromGuild(guild, me.id), def.access),
    reason: 'Squad Türk Keneşi destek sistemi',
  });
  configRepository.set(guild.id, channelConfigKey(key as CategoryKey), created.id);
  return created;
}

function closeRow(ticketId: number, disabled = false) {
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticketId}`)
      .setLabel('Talebi Kapat & Arşivle')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

function canManage(interaction: ButtonInteraction<'cached'>, ticket: TicketRecord): boolean {
  const type = TICKET_BY_KEY.get(ticket.type);
  return isAdmin(interaction.member) || (type ? hasAnyRole(interaction.member, type.staffRoles) : false);
}

export async function openTicket(interaction: ButtonInteraction<'cached'>, typeKey: string): Promise<void> {
  const type = TICKET_BY_KEY.get(typeKey as TicketTypeKey);
  if (!type) {
    await interaction.reply({ content: '⚠️ Bilinmeyen talep türü.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  const { guild, user } = interaction;

  const existing = ticketRepository.findOpen(guild.id, user.id, type.key);
  if (existing) {
    const channel = existing.channel_id ? guild.channels.cache.get(existing.channel_id) : undefined;
    if (channel) {
      await interaction.editReply(`ℹ️ Bu türde zaten açık bir talebiniz var: ${channel}`);
      return;
    }
    ticketRepository.close(existing.id, 'system:missing-channel');
  }

  const ticket = ticketRepository.create(guild.id, user.id, type.key);
  try {
    const category = await ensureCategory(guild, 'cat_aktifDestek');
    const me = await guild.members.fetchMe();
    const safeUser = sanitizeFileName(user.username).replace(/\.[^.]*$/, '').slice(0, 20) || 'uye';
    const channel = await guild.channels.create({
      name: `${type.channelPrefix}-${safeUser}-${String(ticket.id).padStart(4, '0')}`,
      type: ChannelType.GuildText,
      parent: category.id,
      topic: `${type.emoji} ${type.label} • Talep #${ticket.id} • Açan: ${user.tag} (${user.id})`,
      permissionOverwrites: ticketOverwrites(contextFromGuild(guild, me.id), user.id, type.staffRoles),
      reason: `Destek talebi #${ticket.id} (${type.label})`,
    });
    ticketRepository.setChannel(ticket.id, channel.id);

    const bundle = new AssetBundle();
    const embed = kenesEmbed(COLORS.info)
      .setTitle(`${type.emoji} ${type.label} — Talep #${ticket.id}`)
      .setDescription(
        [
          `Hoş geldin ${user}! ${type.intro}`,
          '',
          '**Lütfen aşağıdaki bilgileri bu odaya yazın:**',
          ...type.checklist.map((c) => `• ${c}`),
          '',
          'Yetkili ekip en kısa sürede dönüş yapacaktır. İşiniz bittiğinde aşağıdaki butonla talebi kapatabilirsiniz.',
        ].join('\n'),
      )
      .addFields({ name: 'Açılış', value: discordTime(ticket.created_at), inline: true });
    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);

    const staffIds = getRoleIds(guild, type.staffRoles);
    await channel.send({
      content: `${user} ${staffIds.map((id) => `<@&${id}>`).join(' ')}`.trim(),
      embeds: [embed],
      files: bundle.files,
      components: [closeRow(ticket.id)],
      allowedMentions: { users: [user.id], roles: staffIds },
    });

    await interaction.editReply(`✅ Talebiniz oluşturuldu: ${channel}`);
  } catch (err) {
    ticketRepository.delete(ticket.id);
    log.error('Ticket oluşturulamadı', err);
    await interaction.editReply('❌ Destek odası oluşturulamadı. Lütfen bir yetkiliye bildirin.');
  }
}

export async function closeTicket(interaction: ButtonInteraction<'cached'>, ticketId: number): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (ticket.user_id !== interaction.user.id && !canManage(interaction, ticket)) {
    await interaction.reply({ content: '⛔ Bu talebi yalnızca açan kişi veya yetkili ekip kapatabilir.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!ticketRepository.close(ticket.id, interaction.user.id)) {
    await interaction.reply({ content: 'ℹ️ Bu talep zaten kapatılmış.', flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.update({ components: [closeRow(ticket.id, true)] });
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return;

  try {
    const archive = await ensureCategory(interaction.guild, 'cat_arsiv');
    await channel.edit({
      name: `arsiv-${String(ticket.id).padStart(4, '0')}-${ticket.type}`,
      parent: archive.id,
      lockPermissions: true,
      reason: `Talep #${ticket.id} kapatıldı (${interaction.user.tag})`,
    });

    const embed = kenesEmbed(COLORS.neutral)
      .setTitle(`🔒 Talep #${ticket.id} kapatıldı ve arşivlendi`)
      .setDescription(`Kapatan: ${interaction.user}\nTalep sahibi: <@${ticket.user_id}>\nAçılış: ${discordTime(ticket.created_at)}`);
    await channel.send({
      embeds: [embed],
      components: [
        new ActionRowBuilder<ButtonBuilder>().addComponents(
          new ButtonBuilder()
            .setCustomId(`ticket:delete:${ticket.id}`)
            .setLabel('Kalıcı Olarak Sil')
            .setEmoji('🗑️')
            .setStyle(ButtonStyle.Secondary),
        ),
      ],
      allowedMentions: { parse: [] },
    });

    const owner = await interaction.client.users.fetch(ticket.user_id).catch(() => null);
    await owner
      ?.send(`🔒 **${interaction.guild.name}** sunucusundaki #${ticket.id} numaralı talebiniz kapatıldı. Teşekkür ederiz!`)
      .catch(() => undefined);
  } catch (err) {
    log.error(`Talep #${ticket.id} arşivlenemedi`, err);
    await interaction.followUp({ content: '⚠️ Talep kapatıldı ancak arşive taşınamadı.', flags: MessageFlags.Ephemeral });
  }
}

export async function deleteTicket(interaction: ButtonInteraction<'cached'>, ticketId: number): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManage(interaction, ticket)) {
    await interaction.reply({ content: '⛔ Arşivlenmiş talepleri yalnızca yetkili ekip silebilir.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: '🗑️ Bu oda 5 saniye içinde kalıcı olarak silinecek…' });
  setTimeout(() => {
    interaction.channel?.delete(`Talep #${ticket.id} kalıcı silindi (${interaction.user.tag})`).catch((err) => log.warn('Kanal silinemedi', err));
  }, 5_000);
}
