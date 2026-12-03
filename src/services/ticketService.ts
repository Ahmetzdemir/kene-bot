/**
 * Seçilebilir menülü, ön formlu ve akıllı otomasyonlu özel destek odası (ticket) sistemi.
 *
 * Özellikler:
 *  - #1 Açılış öncesi kategoriye özel Modal form (boş ticket'ları engeller)
 *  - #2 Otomatik SteamID64 & Ortak Ban taraması (hem formda hem canlı mesajlarda)
 *  - #3 Anahtar kelimeye göre spam korumalı SSS ön cevabı (messageCreate üzerinden)
 *  - #4 Yetkililere özel tek tık Hazır Cevap menüsü (Canned Responses)
 *  - #6 Gece saatleri (02:00 – 09:00 TR) otomatik bilgilendirme notu
 *  - #7 Kapanışta temiz `.txt` transcript + DM üzerinden 1–5 yıldız memnuniyet puanlaması
 *       (puan `#ticket-arsiv-log` kaydına canlı olarak işlenir)
 *
 * customId biçimi:
 *  - SelectMenu : ticket:select | ticket:canned:<id>
 *  - Modal      : ticket:modal:<tür>
 *  - Button     : ticket:open:<tür> | ticket:call:<id> | ticket:close:<id> | ticket:rate:<id>:<1-5> | ticket:delete:<id>
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ChannelType,
  EmbedBuilder,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type ButtonInteraction,
  type CategoryChannel,
  type Guild,
  type GuildMember,
  type MessageActionRowComponentBuilder,
  type ModalSubmitInteraction,
  type StringSelectMenuInteraction,
  type TextChannel,
} from 'discord.js';
import { COLORS, TICKET_BY_KEY, type CategoryKey, type TicketTypeKey } from '../config/kenesData';
import { configRepository } from '../database/configRepository';
import { ticketRepository, type TicketRecord } from '../database/ticketRepository';
import { AssetBundle, sanitizeFileName } from '../utils/assetLoader';
import { discordTime, kenesEmbed, truncate } from '../utils/embeds';
import { channelConfigKey, getCategory, getRoleIds, getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { categoryOverwrites, contextFromGuild, hasAnyRole, isKenesPresidentOrOwner, ticketOverwrites } from '../utils/permissions';
import { buildTicketSelectRow } from './contentBuilders';
import {
  buildCannedResponseEmbed,
  buildCannedSelectRow,
  buildSteamIdScanEmbed,
  CANNED_BY_KEY,
  clearTicketAutoState,
  isNightHoursTR,
  NIGHT_HOURS_NOTICE,
} from './ticketAutoReplyService';
import {
  buildConversationPreview,
  buildTranscriptAttachment,
  collectChannelMessages,
  renderTicketTranscriptText,
} from './transcriptService';

const log = createLogger('ticket');

/** Aynı talebin eşzamanlı iki kez kapatılmasını engelleyen kilit kümesi. */
const closingTickets = new Set<number>();

/** Yetkili çağırma spam koruması: talep başına son çağrı zamanı (5 dakika bekleme). */
const CALL_COOLDOWN_MS = 5 * 60 * 1000;
const callCooldowns = new Map<number, number>();

const CATEGORY_FOR: Record<'cat_aktifDestek' | 'cat_arsiv', { name: string; access: 'ticketCategory' | 'archive' }> = {
  cat_aktifDestek: { name: '🎫 AKTİF DESTEK ODALARI', access: 'ticketCategory' },
  cat_arsiv: { name: '🗄️ DESTEK ARŞİVİ (Kapalı Talepler)', access: 'archive' },
};

/* ------------------------------------------------------------------ */
/* #1 Kategoriye özel açılış formu (Modal) tanımları                   */
/* ------------------------------------------------------------------ */

interface ModalFieldSpec {
  id: string;
  label: string;
  placeholder: string;
  style: TextInputStyle;
  required: boolean;
  maxLength: number;
}

const MODAL_SPECS: Record<TicketTypeKey, { title: string; fields: readonly ModalFieldSpec[] }> = {
  temsilci: {
    title: 'Sunucu Temsilcisi Kayıt Formu',
    fields: [
      { id: 'sunucu', label: 'Sunucu Adı ve Etiketi', placeholder: 'Örn: [ÇB] Çay Bahçesi', style: TextInputStyle.Short, required: true, maxLength: 100 },
      { id: 'battlemetrics', label: 'BattleMetrics Bağlantısı', placeholder: 'https://www.battlemetrics.com/servers/squad/...', style: TextInputStyle.Short, required: true, maxLength: 250 },
      { id: 'steamid', label: 'SteamID64 Numaranız', placeholder: '7656119xxxxxxxxxx (17 haneli)', style: TextInputStyle.Short, required: true, maxLength: 32 },
      { id: 'not', label: 'Sunucudaki Göreviniz ve Ek Bilgi', placeholder: 'Baş Yönetici / Admin • Sunucu yönetimi onayı hakkında notunuz…', style: TextInputStyle.Paragraph, required: false, maxLength: 800 },
    ],
  },
  klan: {
    title: 'Klan Temsilcisi Kayıt Formu',
    fields: [
      { id: 'klan', label: 'Klan Adı ve Etiketi', placeholder: 'Örn: [TRK] Türk Birliği', style: TextInputStyle.Short, required: true, maxLength: 100 },
      { id: 'detay', label: 'Aktif Üye Sayısı ve Discord Daveti', placeholder: 'Örn: 35 aktif üye • discord.gg/ornek', style: TextInputStyle.Short, required: true, maxLength: 250 },
      { id: 'steamid', label: 'SteamID64 Numaranız', placeholder: '7656119xxxxxxxxxx (17 haneli)', style: TextInputStyle.Short, required: true, maxLength: 32 },
      { id: 'not', label: 'Klandaki Göreviniz ve Kuruluş Tarihi', placeholder: 'Klan Lideri / Temsilci • Eklemek istediğiniz bilgiler…', style: TextInputStyle.Paragraph, required: false, maxLength: 800 },
    ],
  },
  destek: {
    title: 'Destek / Şikayet & Kanıt Formu',
    fields: [
      { id: 'konu', label: 'Konu Başlığı', placeholder: 'Örn: Oyuncu Şikâyeti / Ortak Ban İtirazı / DDoS Bildirimi', style: TextInputStyle.Short, required: true, maxLength: 120 },
      { id: 'sunucu_zaman', label: 'İlgili Sunucu ve Olay Zamanı', placeholder: 'Örn: Çay Bahçesi • 03.12 21:30 (varsa)', style: TextInputStyle.Short, required: false, maxLength: 120 },
      { id: 'steamid', label: 'İlgili SteamID64 (Varsa)', placeholder: '7656119xxxxxxxxxx (otomatik ortak ban taraması yapılır)', style: TextInputStyle.Short, required: false, maxLength: 64 },
      { id: 'detay', label: 'Olay Ayrıntısı ve Kanıt Bağlantıları', placeholder: 'Olayı kısaca anlatın; varsa klip / ekran görüntüsü linklerini ekleyin…', style: TextInputStyle.Paragraph, required: true, maxLength: 1000 },
    ],
  },
};

export function buildTicketModal(typeKey: TicketTypeKey): ModalBuilder {
  const spec = MODAL_SPECS[typeKey];
  const modal = new ModalBuilder().setCustomId(`ticket:modal:${typeKey}`).setTitle(spec.title);
  for (const f of spec.fields) {
    modal.addComponents(
      new ActionRowBuilder<TextInputBuilder>().addComponents(
        new TextInputBuilder()
          .setCustomId(f.id)
          .setLabel(f.label)
          .setPlaceholder(f.placeholder)
          .setStyle(f.style)
          .setRequired(f.required)
          .setMaxLength(f.maxLength),
      ),
    );
  }
  return modal;
}

/* ------------------------------------------------------------------ */
/* Kanal / kontrol satırı yardımcıları                                 */
/* ------------------------------------------------------------------ */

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
      topic: '📑 Kapatılan destek taleplerinin sohbet dökümleri (.txt transcript) ve teslim kayıtları.',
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

function ticketControlsRow(ticketId: number, disabled = false): ActionRowBuilder<MessageActionRowComponentBuilder> {
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`ticket:call:${ticketId}`)
      .setLabel('Yetkili Çağır')
      .setEmoji('🔔')
      .setStyle(ButtonStyle.Primary)
      .setDisabled(disabled),
    new ButtonBuilder()
      .setCustomId(`ticket:close:${ticketId}`)
      .setLabel('Talebi Kapat & Arşivle')
      .setEmoji('🔒')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(disabled),
  );
}

function ticketControlRows(ticketId: number, disabled = false): ActionRowBuilder<MessageActionRowComponentBuilder>[] {
  return [ticketControlsRow(ticketId, disabled), buildCannedSelectRow(ticketId, disabled)];
}

/** #7 Kapanış DM kartındaki 1–5 yıldız memnuniyet değerlendirme satırı. */
export function buildRatingButtonsRow(ticketId: number, selectedStars?: number): ActionRowBuilder<ButtonBuilder> {
  const locked = selectedStars !== undefined;
  return new ActionRowBuilder<ButtonBuilder>().addComponents(
    [1, 2, 3, 4, 5].map((stars) =>
      new ButtonBuilder()
        .setCustomId(`ticket:rate:${ticketId}:${stars}`)
        .setLabel(`${stars}`)
        .setEmoji('⭐')
        .setStyle(selectedStars === stars ? ButtonStyle.Success : ButtonStyle.Secondary)
        .setDisabled(locked),
    ),
  );
}

function canManageMember(member: GuildMember, ticket: TicketRecord): boolean {
  const type = TICKET_BY_KEY.get(ticket.type);
  return isKenesPresidentOrOwner(member) || (type ? hasAnyRole(member, type.staffRoles) : false);
}

/* ------------------------------------------------------------------ */
/* #1 Ticket açılış akışı (Menü → Modal → Oda)                         */
/* ------------------------------------------------------------------ */

/** Menüden/butondan kategori seçildiğinde önce açık talep kontrolü yapıp Modal açar. */
export async function promptTicketModal(
  interaction: ButtonInteraction<'cached'> | StringSelectMenuInteraction<'cached'>,
  typeKey: string,
): Promise<void> {
  const type = TICKET_BY_KEY.get(typeKey as TicketTypeKey);
  if (!type) {
    await interaction.reply({ content: '⚠️ Bilinmeyen talep türü.', flags: MessageFlags.Ephemeral });
    return;
  }

  const existing = ticketRepository.findOpen(interaction.guildId, interaction.user.id, type.key);
  if (existing) {
    const channel = existing.channel_id ? interaction.guild.channels.cache.get(existing.channel_id) : undefined;
    if (channel) {
      await interaction.reply({ content: `ℹ️ Bu kategoride zaten açık bir talebiniz var: ${channel}`, flags: MessageFlags.Ephemeral });
      if (interaction.isStringSelectMenu()) {
        await interaction.message.edit({ components: [buildTicketSelectRow()] }).catch(() => undefined);
      }
      return;
    }
    ticketRepository.close(existing.id, 'system:missing-channel');
  }

  await interaction.showModal(buildTicketModal(type.key));
  if (interaction.isStringSelectMenu()) {
    await interaction.message.edit({ components: [buildTicketSelectRow()] }).catch(() => undefined);
  }
}

/** Modal gönderildiğinde form yanıtlarıyla birlikte özel ticket odasını açar. */
export async function submitTicketModal(interaction: ModalSubmitInteraction<'cached'>, typeKey: string): Promise<void> {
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
      await interaction.editReply(`ℹ️ Bu kategoride zaten açık bir talebiniz var: ${channel}`);
      return;
    }
    ticketRepository.close(existing.id, 'system:missing-channel');
  }

  // Form yanıtlarını topla
  const spec = MODAL_SPECS[type.key];
  const formAnswers: { label: string; value: string }[] = [];
  for (const f of spec.fields) {
    const raw = interaction.fields.getTextInputValue(f.id)?.trim();
    if (raw) formAnswers.push({ label: f.label, value: raw });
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
      .setTitle(`${type.emoji} ${type.label} — Talep #${String(ticket.id).padStart(4, '0')}`)
      .setDescription(
        [
          `Hoş geldin ${user}! ${type.intro}`,
          '',
          '🔔 Yetkililere bildirim göndermek için **`Yetkili Çağır`** butonunu kullanabilirsiniz.',
          '🔒 İşiniz bittiğinde **`Talebi Kapat & Arşivle`** butonuna basın (sohbet dökümü tarafınıza DM ile gönderilecektir).',
        ].join('\n'),
      )
      .addFields(
        ...formAnswers.map((a) => ({
          name: `📋 ${a.label}`,
          value: truncate(a.value, 1024),
          inline: a.value.length <= 45,
        })),
        { name: '📅 Açılış', value: discordTime(ticket.created_at), inline: true },
      );

    // #6 Gece saatleri (02:00 – 09:00 TR) otomatik bilgilendirmesi
    if (isNightHoursTR(ticket.created_at)) {
      embed.addFields({ name: '🌙 Gece Saatleri Bilgilendirmesi', value: NIGHT_HOURS_NOTICE });
    }

    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);

    const staffIds = getRoleIds(guild, type.staffRoles);
    await channel.send({
      content: `${user} ${staffIds.map((id) => `<@&${id}>`).join(' ')}`.trim(),
      embeds: [embed],
      files: bundle.files,
      components: ticketControlRows(ticket.id),
      allowedMentions: { users: [user.id], roles: staffIds },
    });

    // #2 Form içine SteamID64 yazıldıysa açılışta anında ortak ban + BattleMetrics taraması yap
    const combinedFormText = formAnswers.map((a) => a.value).join(' ');
    const steamScan = buildSteamIdScanEmbed(guild, ticket.id, combinedFormText);
    if (steamScan) {
      await channel.send({ embeds: [steamScan], allowedMentions: { parse: [] } }).catch(() => undefined);
    }

    await interaction.editReply(`✅ Talebiniz form bilgilerinizle birlikte oluşturuldu: ${channel}`);
  } catch (err) {
    ticketRepository.delete(ticket.id);
    log.error('Ticket oluşturulamadı', err);
    await interaction.editReply('❌ Destek odası oluşturulamadı. Lütfen bir yetkiliye bildirin.');
  }
}

/* ------------------------------------------------------------------ */
/* Yetkili çağırma ve #4 Hazır cevaplar                                */
/* ------------------------------------------------------------------ */

export async function callStaff(interaction: ButtonInteraction<'cached'>, ticketId: number): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (ticket.status !== 'OPEN') {
    await interaction.reply({ content: 'ℹ️ Bu talep kapatılmış; yetkili çağrılamaz.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (ticket.user_id !== interaction.user.id && !canManageMember(interaction.member, ticket)) {
    await interaction.reply({ content: '⛔ Bu odada yalnızca talep sahibi veya yetkili ekip çağrı yapabilir.', flags: MessageFlags.Ephemeral });
    return;
  }

  const nowMs = Date.now();
  const lastCall = callCooldowns.get(ticket.id) ?? 0;
  const remainingMs = lastCall + CALL_COOLDOWN_MS - nowMs;
  if (remainingMs > 0) {
    const totalSec = Math.ceil(remainingMs / 1000);
    const min = Math.floor(totalSec / 60);
    const sec = totalSec % 60;
    const waitText = min > 0 ? `${min} dk ${sec} sn` : `${sec} sn`;
    await interaction.reply({
      content: `⏳ Yetkili ekip yakın zamanda çağrıldı. Tekrar çağırmak için **${waitText}** bekleyin.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }

  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return;

  callCooldowns.set(ticket.id, nowMs);
  const type = TICKET_BY_KEY.get(ticket.type);
  const staffIds = type ? getRoleIds(interaction.guild, type.staffRoles) : [];
  const pingText = staffIds.length > 0 ? staffIds.map((id) => `<@&${id}>`).join(' ') : `<@${interaction.guild.ownerId}>`;

  const embed = kenesEmbed(COLORS.warning)
    .setTitle(`🔔 Yetkili Çağrısı — Talep #${String(ticket.id).padStart(4, '0')}`)
    .setDescription(
      `${interaction.user} destek talebi için **yetkili ekibi çağırdı**.\nMüsait olan bir yetkili en kısa sürede ilgilenecektir.`,
    );

  await interaction.reply({ content: '✅ Yetkili ekip odaya çağrıldı!', flags: MessageFlags.Ephemeral });
  await channel.send({
    content: `🔔 ${pingText}`,
    embeds: [embed],
    allowedMentions: staffIds.length > 0 ? { roles: staffIds } : { users: [interaction.guild.ownerId] },
  });
}

/** #4 Yetkili hazır cevap menüsünden şablon yanıt gönderir (yalnızca yetkililer). */
export async function sendCannedResponse(
  interaction: StringSelectMenuInteraction<'cached'>,
  ticketId: number,
  templateKey: string,
): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManageMember(interaction.member, ticket)) {
    await interaction.reply({ content: '⛔ Hazır cevap menüsünü yalnızca yetkili ekip kullanabilir.', flags: MessageFlags.Ephemeral });
    await interaction.message.edit({ components: ticketControlRows(ticket.id, ticket.status !== 'OPEN') }).catch(() => undefined);
    return;
  }
  if (ticket.status !== 'OPEN') {
    await interaction.reply({ content: 'ℹ️ Bu talep kapatılmış.', flags: MessageFlags.Ephemeral });
    return;
  }

  const template = CANNED_BY_KEY.get(templateKey);
  if (!template) {
    await interaction.reply({ content: '⚠️ Geçersiz hazır cevap şablonu.', flags: MessageFlags.Ephemeral });
    return;
  }

  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) return;

  await interaction.reply({ content: `✅ Hazır cevap gönderildi: **${template.label}**`, flags: MessageFlags.Ephemeral });
  await interaction.message.edit({ components: ticketControlRows(ticket.id, false) }).catch(() => undefined);

  await channel.send({
    content: `<@${ticket.user_id}>`,
    embeds: [buildCannedResponseEmbed(template, interaction.member)],
    allowedMentions: { users: [ticket.user_id] },
  });
}

/* ------------------------------------------------------------------ */
/* Kapatma, .txt transcript, DM + #ticket-arsiv-log ve #7 Puanlama     */
/* ------------------------------------------------------------------ */

export async function closeTicket(interaction: ButtonInteraction<'cached'>, ticketId: number): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (ticket.user_id !== interaction.user.id && !canManageMember(interaction.member, ticket)) {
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
    await interaction.update({ components: ticketControlRows(ticket.id, true) });
    const statusMsg = await channel
      .send('📑 Sohbet dökümü (transcript) hazırlanıyor, lütfen bekleyin…')
      .catch(() => null);

    const closedAt = Date.now();
    const type = TICKET_BY_KEY.get(ticket.type);
    const ticketLabel = type ? `${type.emoji} ${type.label}` : ticket.type;
    const opener = await interaction.client.users.fetch(ticket.user_id).catch(() => null);

    // 1) Kanaldaki tüm mesajları kronolojik sırayla topla ve temiz .txt üret
    const exclude = new Set<string>(statusMsg ? [statusMsg.id] : []);
    const messages = await collectChannelMessages(channel, exclude);
    const transcriptText = renderTicketTranscriptText(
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
    const preview = buildConversationPreview(messages);

    // 2) Talebi açan kullanıcıya DM ile özet kart + .txt transcript + 1-5 yıldız puanlama gönder
    let dmStatus = '✅ Kullanıcıya DM ile iletildi.';
    if (opener) {
      try {
        const dmBundle = new AssetBundle();
        const dmEmbed = kenesEmbed(COLORS.brand)
          .setTitle(`🔒 Destek Talebiniz Kapatıldı — #${String(ticket.id).padStart(4, '0')}`)
          .setDescription(
            [
              `**${interaction.guild.name}** sunucusundaki talebiniz kapatıldı.`,
              'Konuşmanın tamamını ekteki **`.txt` sohbet dökümü** dosyasında doğrudan okuyabilirsiniz.',
              '',
              '⭐ Aldığınız destek hizmetini aşağıdaki yıldızlara basarak **1–5 arası** değerlendirebilirsiniz:',
            ].join('\n'),
          )
          .addFields(
            { name: 'Talep Türü', value: ticketLabel, inline: true },
            { name: 'Kapatan', value: interaction.user.tag, inline: true },
            { name: 'Toplam Mesaj', value: `${messages.length}`, inline: true },
            { name: 'Açılış', value: discordTime(ticket.created_at), inline: true },
            { name: 'Kapanış', value: discordTime(closedAt), inline: true },
            { name: '💬 Konuşma Özeti', value: preview },
          );
        const dmLogo = dmBundle.use('kenesLogo');
        if (dmLogo) dmEmbed.setThumbnail(dmLogo);
        const dmTranscript = buildTranscriptAttachment(ticket.id, ticket.type, transcriptText);
        await opener.send({
          embeds: [dmEmbed],
          files: [...dmBundle.files, dmTranscript.attachment],
          components: [buildRatingButtonsRow(ticket.id)],
        });
      } catch (err) {
        dmStatus = "⚠️ Kullanıcının DM'leri kapalı olduğu için iletilemedi.";
        log.info(`Talep #${ticket.id} transcripti DM ile gönderilemedi (${ticket.user_id}): ${(err as Error).message}`);
      }
    } else {
      dmStatus = "⚠️ Kullanıcıya ulaşılamadığı (veya DM'leri kapalı olduğu) için iletilemedi.";
    }

    // 3) #ticket-arsiv-log kanalına özet kart + temiz .txt sohbet dökümü kaydet ve mesaj ID'sini sakla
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
            { name: '⭐ Memnuniyet Puanı', value: '*Henüz değerlendirilmedi*', inline: true },
            { name: '💬 Konuşma Özeti', value: preview },
          );
        const logLogo = logBundle.use('kenesLogo');
        if (logLogo) logEmbed.setThumbnail(logLogo);
        const logTranscript = buildTranscriptAttachment(ticket.id, ticket.type, transcriptText);
        const logMsg = await logChannel.send({
          embeds: [logEmbed],
          files: [...logBundle.files, logTranscript.attachment],
          allowedMentions: { parse: [] },
        });
        ticketRepository.setLogMessage(ticket.id, logChannel.id, logMsg.id);
      } catch (err) {
        log.error(`Talep #${ticket.id} arşivi #ticket-arsiv-log kanalına gönderilemedi`, err);
      }
    } else {
      log.warn(`Talep #${ticket.id} için arşiv log kanalı bulunamadı.`);
    }

    // 4) SQLite veritabanında ticket durumunu CLOSED yap ve bellek önbelleğini temizle
    ticketRepository.close(ticket.id, interaction.user.id);
    callCooldowns.delete(ticket.id);
    clearTicketAutoState(ticket.id);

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

/** #7 DM üzerinden gelen 1–5 yıldız memnuniyet puanını kaydedip #ticket-arsiv-log kaydını günceller. */
export async function handleTicketRating(interaction: ButtonInteraction, ticketId: number, stars: number): Promise<void> {
  if (stars < 1 || stars > 5) return;
  const ticket = ticketRepository.get(ticketId);
  if (!ticket) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (interaction.user.id !== ticket.user_id) {
    await interaction.reply({ content: '⛔ Bu değerlendirmeyi yalnızca talebi açan kişi yapabilir.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!ticketRepository.setRating(ticket.id, stars)) {
    await interaction.reply({ content: `ℹ️ Bu talep için değerlendirmenizi zaten göndermiştiniz (**${ticket.rating}/5**).`, flags: MessageFlags.Ephemeral });
    return;
  }

  const starsVisual = `${'⭐'.repeat(stars)}${'☆'.repeat(5 - stars)} (**${stars}/5**)`;
  await interaction.update({ components: [buildRatingButtonsRow(ticket.id, stars)] });
  await interaction.followUp({
    content: `🙏 Geri bildiriminiz için teşekkür ederiz! Puanınız kaydedildi: ${starsVisual}`,
    flags: MessageFlags.Ephemeral,
  });

  // #ticket-arsiv-log mesajındaki memnuniyet alanını canlı güncelle
  if (ticket.log_channel_id && ticket.log_message_id) {
    try {
      const logChannel = await interaction.client.channels.fetch(ticket.log_channel_id);
      if (logChannel?.isTextBased()) {
        const logMsg = await logChannel.messages.fetch(ticket.log_message_id);
        const existingEmbed = logMsg.embeds[0];
        if (existingEmbed) {
          const updated = EmbedBuilder.from(existingEmbed);
          const fields = [...(updated.data.fields ?? [])];
          const idx = fields.findIndex((f) => f.name.includes('Memnuniyet Puanı'));
          const ratingField = { name: '⭐ Memnuniyet Puanı', value: starsVisual, inline: true };
          if (idx >= 0) fields[idx] = ratingField;
          else fields.push(ratingField);
          updated.setFields(fields);
          await logMsg.edit({ embeds: [updated] });
        }
      }
    } catch (err) {
      log.warn(`Talep #${ticket.id} memnuniyet puanı #ticket-arsiv-log mesajına işlenemedi`, err);
    }
  }
}

/** Eski sürümden kalan arşiv kanallarındaki silme butonu için geriye dönük destek. */
export async function deleteTicket(interaction: ButtonInteraction<'cached'>, ticketId: number): Promise<void> {
  const ticket = ticketRepository.get(ticketId);
  if (!ticket || ticket.guild_id !== interaction.guildId) {
    await interaction.reply({ content: '⚠️ Talep kaydı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  if (!canManageMember(interaction.member, ticket)) {
    await interaction.reply({ content: '⛔ Arşivlenmiş talepleri yalnızca yetkili ekip silebilir.', flags: MessageFlags.Ephemeral });
    return;
  }
  await interaction.reply({ content: '🗑️ Bu oda 5 saniye içinde kalıcı olarak silinecek…' });
  setTimeout(() => {
    interaction.channel?.delete(`Talep #${ticket.id} kalıcı silindi (${interaction.user.tag})`).catch((err) => log.warn('Kanal silinemedi', err));
  }, 5_000);
}
