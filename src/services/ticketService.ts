/**
 * Butonlu özel destek odası (ticket) sistemi.
 *
 * Kapatma akışı:
 *  1. Kanaldaki tüm mesajlar kronolojik sırayla toplanır ve HTML transcript üretilir.
 *  2. Transcript dosyası + özet kart, talebi açan kullanıcıya DM ile gönderilir (kapalı DM'de çökmez).
 *  3. Transcript + teslim durumu `#ticket-arsiv-log` kanalına kayıt olarak gönderilir.
 *  4. Veritabanında talep durumu `CLOSED` olarak güncellenir.
 *  5. 5 saniye sonra ticket kanalı silinir.
 *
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
  type TextChannel,
} from 'discord.js';
import { COLORS, TICKET_BY_KEY, type CategoryKey, type TicketTypeKey } from '../config/kenesData';
import { configRepository } from '../database/configRepository';
import { ticketRepository, type TicketRecord } from '../database/ticketRepository';
import { AssetBundle, sanitizeFileName } from '../utils/assetLoader';
import { discordTime, kenesEmbed } from '../utils/embeds';
import { channelConfigKey, getCategory, getRoleIds, getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { categoryOverwrites, contextFromGuild, hasAnyRole, isGuildOwner, ticketOverwrites } from '../utils/permissions';
import { buildTranscriptAttachment, collectChannelMessages, renderTicketTranscriptHtml } from './transcriptService';

const log = createLogger('ticket');

/** Aynı talebin eşzamanlı iki kez kapatılmasını engelleyen kilit kümesi. */
const closingTickets = new Set<number>();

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

/** #ticket-arsiv-log kanalını bulur; yoksa arşiv kategorisi altında oluşturur. */
async function ensureArchiveLogChannel(guild: Guild): Promise<TextChannel | null> {
  const existing = getTextChannel(guild, 'ticketArsivLog');
  if (existing) return existing;
  try {
    const archiveCategory = await ensureCategory(guild, 'cat_arsiv');
    const me = await guild.members.fetchMe();
    const created = await guild.channels.create({
      name: 'ticket-arsiv-log',
      type: ChannelType.GuildText,
      parent: archiveCategory.id,
      topic: '📑 Kapatılan destek taleplerinin HTML sohbet dökümleri (transcript) ve teslim kayıtları.',
      permissionOverwrites: categoryOverwrites(contextFromGuild(guild, me.id), 'archive'),
      reason: 'Squad Türk Keneşi ticket arşiv log kanalı',
    });
    configRepository.set(guild.id, channelConfigKey('ticketArsivLog'), created.id);
    return created;
  } catch (err) {
    log.warn('#ticket-arsiv-log kanalı oluşturulamadı, #ortak-ban-onay-ve-log deneniyor.', err);
    return getTextChannel(guild, 'banLog');
  }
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
  return isGuildOwner(interaction.member) || (type ? hasAnyRole(interaction.member, type.staffRoles) : false);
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
          'Yetkili ekip en kısa sürede dönüş yapacaktır. İşiniz bittiğinde aşağıdaki butonla talebi kapatabilirsiniz (sohbet dökümü tarafınıza DM ile gönderilecektir).',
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
  if (ticket.status !== 'OPEN' || closingTickets.has(ticket.id)) {
    await interaction.reply({ content: 'ℹ️ Bu talep zaten kapatılıyor veya kapatılmış.', flags: MessageFlags.Ephemeral });
    return;
  }

  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) {
    await interaction.reply({ content: '⚠️ Bu işlem yalnızca metin kanallarında yapılabilir.', flags: MessageFlags.Ephemeral });
    return;
  }

  closingTickets.add(ticket.id);
  try {
    await interaction.update({ components: [closeRow(ticket.id, true)] });
    await channel.send('📑 Sohbet dökümü (HTML transcript) hazırlanıyor, lütfen bekleyin…').catch(() => undefined);

    const closedAt = Date.now();
    const type = TICKET_BY_KEY.get(ticket.type);
    const ticketLabel = type ? `${type.emoji} ${type.label}` : ticket.type;
    const opener = await interaction.client.users.fetch(ticket.user_id).catch(() => null);

    // 1) Kanaldaki tüm mesajları kronolojik sırayla topla ve HTML transcript oluştur
    const messages = await collectChannelMessages(channel);
    const html = renderTicketTranscriptHtml(
      {
        ticketId: ticket.id,
        ticketType: ticket.type,
        ticketLabel,
        guildName: interaction.guild.name,
        channelName: channel.name,
        openerTag: opener?.tag ?? `Kullanıcı (${ticket.user_id})`,
        openerId: ticket.user_id,
        closerTag: interaction.user.tag,
        closerId: interaction.user.id,
        createdAt: ticket.created_at,
        closedAt,
      },
      messages,
    );

    // 2) Talebi açan kullanıcıya DM ile özet kart + HTML transcript gönder (kapalı DM'de çökmez)
    let dmStatus = '✅ Kullanıcıya DM ile iletildi.';
    if (opener) {
      try {
        const dmBundle = new AssetBundle();
        const dmEmbed = kenesEmbed(COLORS.brand)
          .setTitle(`🔒 Destek Talebiniz Kapatıldı — #${String(ticket.id).padStart(4, '0')}`)
          .setDescription(
            [
              `**${interaction.guild.name}** sunucusundaki talebiniz kapatıldı.`,
              'Konuşmanın tamamını ekteki **HTML sohbet dökümü (transcript)** dosyasını tarayıcınızda açarak inceleyebilirsiniz.',
            ].join('\n'),
          )
          .addFields(
            { name: 'Talep Türü', value: ticketLabel, inline: true },
            { name: 'Kapatan', value: interaction.user.tag, inline: true },
            { name: 'Toplam Mesaj', value: `${messages.length}`, inline: true },
            { name: 'Açılış', value: discordTime(ticket.created_at), inline: true },
            { name: 'Kapanış', value: discordTime(closedAt), inline: true },
          );
        const dmLogo = dmBundle.use('kenesLogo');
        if (dmLogo) dmEmbed.setThumbnail(dmLogo);
        const dmTranscript = buildTranscriptAttachment(ticket.id, ticket.type, html);
        await opener.send({ embeds: [dmEmbed], files: [...dmBundle.files, dmTranscript.attachment] });
      } catch (err) {
        dmStatus = "⚠️ Kullanıcının DM'leri kapalı olduğu için iletilemedi.";
        log.info(`Talep #${ticket.id} transcripti DM ile gönderilemedi (${ticket.user_id}): ${(err as Error).message}`);
      }
    } else {
      dmStatus = "⚠️ Kullanıcıya ulaşılamadığı (veya DM'leri kapalı olduğu) için iletilemedi.";
    }

    // 3) #ticket-arsiv-log kanalına özet kart + HTML transcript dosyasını kaydet
    const logChannel = await ensureArchiveLogChannel(interaction.guild);
    if (logChannel) {
      try {
        const logBundle = new AssetBundle();
        const logEmbed = kenesEmbed(COLORS.neutral)
          .setTitle(`📑 Ticket Arşivi — Talep #${String(ticket.id).padStart(4, '0')}`)
          .addFields(
            { name: 'Tür', value: ticketLabel, inline: true },
            { name: 'Kanal', value: `#${channel.name}`, inline: true },
            { name: 'Mesaj Sayısı', value: `${messages.length}`, inline: true },
            { name: 'Talebi Açan', value: `<@${ticket.user_id}> (\`${ticket.user_id}\`)`, inline: true },
            { name: 'Kapatan', value: `${interaction.user} (\`${interaction.user.id}\`)`, inline: true },
            { name: 'DM Teslim Durumu', value: dmStatus },
            { name: 'Açılış', value: discordTime(ticket.created_at), inline: true },
            { name: 'Kapanış', value: discordTime(closedAt), inline: true },
          );
        const logLogo = logBundle.use('kenesLogo');
        if (logLogo) logEmbed.setThumbnail(logLogo);
        const logTranscript = buildTranscriptAttachment(ticket.id, ticket.type, html);
        await logChannel.send({
          embeds: [logEmbed],
          files: [...logBundle.files, logTranscript.attachment],
          allowedMentions: { parse: [] },
        });
      } catch (err) {
        log.error(`Talep #${ticket.id} arşivi #ticket-arsiv-log kanalına gönderilemedi`, err);
      }
    } else {
      log.warn(`Talep #${ticket.id} için arşiv log kanalı bulunamadı.`);
    }

    // 4) SQLite veritabanında ticket durumunu CLOSED yap
    ticketRepository.close(ticket.id, interaction.user.id);

    // 5) 5 saniye sonra kanalı sil
    await channel
      .send(`✅ Sohbet dökümü arşivlendi (${dmStatus}). Bu oda **5 saniye** içinde kalıcı olarak silinecektir…`)
      .catch(() => undefined);

    setTimeout(() => {
      channel
        .delete(`Talep #${ticket.id} kapatıldı ve transcript arşivlendi (${interaction.user.tag})`)
        .catch((err) => log.warn(`Talep #${ticket.id} kanalı silinemedi`, err));
    }, 5_000);
  } catch (err) {
    log.error(`Talep #${ticket.id} kapatılırken hata oluştu`, err);
    await interaction
      .followUp({ content: '❌ Talep kapatılırken bir hata oluştu; lütfen tekrar deneyin.', flags: MessageFlags.Ephemeral })
      .catch(() => undefined);
  } finally {
    closingTickets.delete(ticket.id);
  }
}

/** Eski sürümden kalan arşiv kanallarındaki silme butonu için geriye dönük destek. */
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
