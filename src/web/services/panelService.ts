/**
 * Web Yönetim Paneli iş mantığı servisi.
 * Canlı Discord.js Client ve SQLite veritabanı üzerinde doğrudan çalışır.
 */
import path from 'node:path';
import {
  AttachmentBuilder,
  ChannelType,
  EmbedBuilder,
  type Client,
  type Guild,
  type TextChannel,
} from 'discord.js';
import { refreshCharterInChannel, refreshPrinciplesInChannel } from '../../commands/tuzukDuzenle';
import {
  COLORS,
  FORBIDDEN_ROLE_PERMISSIONS,
  getProtectedChannelIds,
  type ChannelKey,
} from '../../config/kenesData';
import { banRepository } from '../../database/banRepository';
import { configRepository } from '../../database/configRepository';
import { db } from '../../database/db';
import type { ProposalRecord, ProposalVoteRecord } from '../../database/proposalRepository';
import type { TicketRecord } from '../../database/ticketRepository';
import { isValidHttpUrl, steamProfileUrl } from '../../services/banService';
import {
  buildTicketPanel,
  CHARTER_BODY_KEY,
  CHARTER_TITLE_KEY,
  DEFAULT_CHARTER_TITLE,
  getDefaultPrinciplesAsSections,
  PRINCIPLES_SECTIONS_KEY,
  type CustomPrincipleSection,
} from '../../services/contentBuilders';
import {
  AssetBundle,
  describeAssets,
  getAssetByFileName,
  MAX_IMAGE_BYTES,
  maxUploadBytesForGuild,
  sanitizeFileName,
  scanAssetFiles,
  SUPPORTED_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../../utils/assetLoader';
import { discordTime, kenesEmbed, truncate } from '../../utils/embeds';
import { getTextChannel } from '../../utils/guildResolver';
import { createLogger } from '../../utils/logger';

const log = createLogger('web:service');

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export class PanelError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

function parseHexColor(hex: string | undefined, fallback: number = COLORS.brand): number {
  if (!hex) return fallback;
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(n) ? n : fallback;
}

function resolveGuild(client: Client, guildId: string): Guild {
  const guild = client.guilds.cache.get(guildId);
  if (!guild) throw new PanelError(404, 'Sunucu bulunamadı veya bot bu sunucuda değil.');
  return guild;
}

function resolveTextChannel(guild: Guild, channelId: string): TextChannel {
  const ch = guild.channels.cache.get(channelId);
  if (!ch || ch.type !== ChannelType.GuildText) {
    throw new PanelError(404, 'Hedef metin kanalı bulunamadı.');
  }
  return ch;
}

function validateUploadedImage(file: UploadedFile): void {
  const ext = path.extname(file.originalname).toLowerCase();
  const okType = file.mimetype.startsWith('image/') || (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
  if (!okType) throw new PanelError(400, 'Görsel yalnızca PNG, JPG, WEBP veya GIF olabilir.');
  if (file.size > MAX_IMAGE_BYTES) throw new PanelError(400, 'Görsel boyutu 10 MB sınırını aşıyor.');
}

function validateUploadedVideo(guild: Guild, file: UploadedFile): void {
  const ext = path.extname(file.originalname).toLowerCase();
  const okType =
    (SUPPORTED_VIDEO_EXTENSIONS as readonly string[]).includes(ext) ||
    ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.mimetype);
  if (!okType) throw new PanelError(400, 'Video yalnızca .mp4, .mov veya .webm biçiminde olabilir.');
  const limit = maxUploadBytesForGuild(guild);
  if (file.size > limit.bytes) {
    throw new PanelError(400, `Video boyutu bu sunucu için Discord yükleme sınırını (${limit.label}) aşıyor.`);
  }
}

const KEY_CHANNELS: readonly ChannelKey[] = ['duyuru', 'takvim', 'tuzuk', 'ilkeler', 'banListesi', 'destekPanel', 'komutOdasi', 'genelSohbet'];

export const panelService = {
  /* ---------------------------------------------------------------- */
  /* Sunucular & özet                                                 */
  /* ---------------------------------------------------------------- */

  listGuilds(client: Client) {
    return [...client.guilds.cache.values()]
      .map((g) => ({
        id: g.id,
        name: g.name,
        memberCount: g.memberCount,
        iconUrl: g.iconURL({ size: 128 }),
        ownerId: g.ownerId,
      }))
      .sort((a, b) => b.memberCount - a.memberCount);
  },

  async getOverview(client: Client, guildId: string) {
    const guild = resolveGuild(client, guildId);
    await guild.channels.fetch().catch(() => undefined);
    await guild.roles.fetch().catch(() => undefined);

    const openTickets = (
      db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status = 'OPEN'`).get(guildId) as { c: number }
    ).c;
    const closedTickets = (
      db.prepare(`SELECT COUNT(*) AS c FROM tickets WHERE guild_id = ? AND status = 'CLOSED'`).get(guildId) as { c: number }
    ).c;
    const avgRatingRow = db
      .prepare(`SELECT AVG(rating) AS avg, COUNT(rating) AS cnt FROM tickets WHERE guild_id = ? AND rating IS NOT NULL`)
      .get(guildId) as { avg: number | null; cnt: number };
    const totalBans = banRepository.count(guildId);
    const pendingProposals = (
      db.prepare(`SELECT COUNT(*) AS c FROM proposals WHERE guild_id = ? AND status = 'pending'`).get(guildId) as { c: number }
    ).c;

    const textChannelCount = guild.channels.cache.filter((c) => c.type === ChannelType.GuildText).size;
    const voiceChannelCount = guild.channels.cache.filter((c) => c.type === ChannelType.GuildVoice).size;
    const roleCount = guild.roles.cache.filter((r) => r.id !== guild.id && !r.managed).size;

    const keyChannels: Partial<Record<ChannelKey, { id: string; name: string }>> = {};
    for (const k of KEY_CHANNELS) {
      const ch = getTextChannel(guild, k);
      if (ch) keyChannels[k] = { id: ch.id, name: ch.name };
    }

    return {
      bot: {
        tag: client.user?.tag ?? 'Bilinmiyor',
        id: client.user?.id ?? '',
        avatarUrl: client.user?.displayAvatarURL({ size: 128 }) ?? null,
        pingMs: Math.max(0, Math.round(client.ws.ping)),
        uptimeSec: Math.floor(process.uptime()),
      },
      guild: {
        id: guild.id,
        name: guild.name,
        iconUrl: guild.iconURL({ size: 128 }),
        memberCount: guild.memberCount,
        textChannelCount,
        voiceChannelCount,
        roleCount,
      },
      stats: {
        openTickets,
        closedTickets,
        avgRating: avgRatingRow.avg ? Number(avgRatingRow.avg.toFixed(2)) : null,
        ratingCount: avgRatingRow.cnt,
        totalBans,
        pendingProposals,
      },
      keyChannels,
      assets: {
        ...describeAssets(),
        allFiles: scanAssetFiles(),
      },
    };
  },

  /* ---------------------------------------------------------------- */
  /* Kanallar, duyuru / mesaj gönderme ve mevcut bot mesajı düzenleme */
  /* ---------------------------------------------------------------- */

  async listTextChannels(client: Client, guildId: string) {
    const guild = resolveGuild(client, guildId);
    await guild.channels.fetch().catch(() => undefined);
    const protectedIds = getProtectedChannelIds();

    const keyByChannelId = new Map<string, ChannelKey>();
    for (const k of KEY_CHANNELS) {
      const ch = getTextChannel(guild, k);
      if (ch) keyByChannelId.set(ch.id, k);
    }

    return [...guild.channels.cache.values()]
      .filter((c): c is TextChannel => c.type === ChannelType.GuildText)
      .sort((a, b) => {
        const pa = a.parent?.rawPosition ?? -1;
        const pb = b.parent?.rawPosition ?? -1;
        if (pa !== pb) return pa - pb;
        return a.rawPosition - b.rawPosition;
      })
      .map((c) => ({
        id: c.id,
        name: c.name,
        categoryName: c.parent?.name ?? 'Kategorisiz',
        topic: c.topic ?? '',
        key: keyByChannelId.get(c.id) ?? null,
        isProtected: protectedIds.has(c.id),
      }));
  },

  async listBotMessages(client: Client, guildId: string, channelId: string) {
    const guild = resolveGuild(client, guildId);
    const channel = resolveTextChannel(guild, channelId);
    const botId = client.user?.id;
    const fetched = await channel.messages.fetch({ limit: 40 });

    return [...fetched.values()]
      .filter((m) => m.author.id === botId)
      .map((m) => {
        const firstEmbed = m.embeds[0];
        return {
          id: m.id,
          channelId: channel.id,
          url: m.url,
          createdAt: m.createdTimestamp,
          pinned: m.pinned,
          hasEmbed: Boolean(firstEmbed),
          plainContent: m.content ?? '',
          embedTitle: firstEmbed?.title ?? '',
          embedDescription: firstEmbed?.description ?? '',
          embedColor: firstEmbed?.color ? `#${firstEmbed.color.toString(16).padStart(6, '0').toUpperCase()}` : '#C9A227',
          fieldCount: firstEmbed?.fields.length ?? 0,
        };
      });
  },

  async sendMessage(
    client: Client,
    guildId: string,
    input: {
      channelId: string;
      mode: 'embed' | 'plain';
      title: string;
      content: string;
      color: string;
      pingMode: 'none' | 'everyone' | 'here' | 'role';
      pingRoleId: string;
      useKenesLogo: boolean;
      useDefaultBanner: boolean;
      localAssetName: string;
    },
    uploads: { image?: UploadedFile; video?: UploadedFile },
  ) {
    const guild = resolveGuild(client, guildId);
    const channel = resolveTextChannel(guild, input.channelId);

    if (uploads.image) validateUploadedImage(uploads.image);
    if (uploads.video) validateUploadedVideo(guild, uploads.video);

    let mentionPrefix = '';
    const allowedMentions: { parse?: ('everyone' | 'roles' | 'users')[]; roles?: string[] } = { parse: [] };
    if (input.pingMode === 'everyone') {
      mentionPrefix = '@everyone';
      allowedMentions.parse = ['everyone'];
    } else if (input.pingMode === 'here') {
      mentionPrefix = '@here';
      allowedMentions.parse = ['everyone'];
    } else if (input.pingMode === 'role' && input.pingRoleId) {
      if (!guild.roles.cache.has(input.pingRoleId)) throw new PanelError(404, 'Etiketlenecek rol sunucuda bulunamadı.');
      mentionPrefix = `<@&${input.pingRoleId}>`;
      allowedMentions.roles = [input.pingRoleId];
    }

    const bundle = new AssetBundle();
    const extraFiles: AttachmentBuilder[] = [];

    if (uploads.video) {
      const safeVid = `panel-video-${sanitizeFileName(uploads.video.originalname)}`;
      extraFiles.push(new AttachmentBuilder(uploads.video.buffer, { name: safeVid }));
    }

    if (input.mode === 'plain') {
      if (uploads.image) {
        extraFiles.push(new AttachmentBuilder(uploads.image.buffer, { name: `panel-img-${sanitizeFileName(uploads.image.originalname)}` }));
      } else if (input.localAssetName) {
        const local = getAssetByFileName(input.localAssetName);
        if (local) bundle.useAsset(local);
      }

      const body = [mentionPrefix, input.content].filter(Boolean).join('\n');
      const sent = await channel.send({
        content: truncate(body, 2000),
        files: [...bundle.files, ...extraFiles],
        allowedMentions,
      });
      log.info(`Panelden düz mesaj gönderildi: #${channel.name} (${sent.id})`);
      return { id: sent.id, url: sent.url, channelName: channel.name };
    }

    // Embed modu
    const embed = kenesEmbed(parseHexColor(input.color)).setDescription(truncate(input.content, 4096));
    if (input.title) embed.setTitle(truncate(input.title, 256));

    if (input.useKenesLogo) {
      const logo = bundle.use('kenesLogo');
      if (logo) embed.setThumbnail(logo);
    }

    if (uploads.image) {
      const imgName = `panel-afis-${sanitizeFileName(uploads.image.originalname)}`;
      extraFiles.push(new AttachmentBuilder(uploads.image.buffer, { name: imgName }));
      embed.setImage(`attachment://${imgName}`);
    } else if (input.localAssetName) {
      const local = getAssetByFileName(input.localAssetName);
      if (local) embed.setImage(bundle.useAsset(local));
    } else if (input.useDefaultBanner && !uploads.video) {
      const banner = bundle.use('banner');
      if (banner) embed.setImage(banner);
    }

    const sent = await channel.send({
      content: mentionPrefix || undefined,
      embeds: [embed],
      files: [...bundle.files, ...extraFiles],
      allowedMentions,
    });
    log.info(`Panelden duyuru/embed gönderildi: #${channel.name} (${sent.id})`);
    return { id: sent.id, url: sent.url, channelName: channel.name };
  },

  async editBotMessage(
    client: Client,
    guildId: string,
    input: { channelId: string; messageId: string; mode: 'embed' | 'plain'; title: string; content: string; color?: string },
  ) {
    const guild = resolveGuild(client, guildId);
    const channel = resolveTextChannel(guild, input.channelId);
    const message = await channel.messages.fetch(input.messageId).catch(() => null);
    if (!message) throw new PanelError(404, 'Düzenlenecek mesaj bulunamadı.');
    if (message.author.id !== client.user?.id) {
      throw new PanelError(403, 'Discord kuralları gereği yalnızca botun kendi gönderdiği mesajlar düzenlenebilir.');
    }

    if (input.mode === 'plain') {
      await message.edit({ content: truncate(input.content, 2000) });
    } else {
      const base = message.embeds[0] ? EmbedBuilder.from(message.embeds[0]) : kenesEmbed(COLORS.brand);
      if (input.title) base.setTitle(truncate(input.title, 256));
      base.setDescription(truncate(input.content, 4096));
      if (input.color) base.setColor(parseHexColor(input.color));
      await message.edit({ embeds: [base] });
    }

    log.info(`Panelden bot mesajı düzenlendi: #${channel.name}/${message.id}`);
    return { id: message.id, url: message.url };
  },

  /* ---------------------------------------------------------------- */
  /* Tüzük, İlkeler ve Destek Paneli uzaktan düzenleme                */
  /* ---------------------------------------------------------------- */

  getCharter(guildId: string) {
    return {
      title: configRepository.get(guildId, CHARTER_TITLE_KEY) ?? DEFAULT_CHARTER_TITLE,
      body: configRepository.get(guildId, CHARTER_BODY_KEY) ?? '',
      isCustomBody: Boolean(configRepository.get(guildId, CHARTER_BODY_KEY)?.trim()),
    };
  },

  async updateCharter(client: Client, guildId: string, input: { title: string; body: string; resetToDefault: boolean }) {
    const guild = resolveGuild(client, guildId);
    const botId = client.user?.id;
    if (!botId) throw new PanelError(503, 'Bot henüz hazır değil.');

    if (input.resetToDefault) {
      configRepository.clearPrefix(guildId, 'charter:');
    } else {
      configRepository.set(guildId, CHARTER_TITLE_KEY, input.title);
      if (input.body) configRepository.set(guildId, CHARTER_BODY_KEY, input.body);
      else configRepository.clearPrefix(guildId, CHARTER_BODY_KEY);
    }

    const res = await refreshCharterInChannel(guild, botId);
    if (!res.ok) throw new PanelError(400, res.error);
    return { url: res.url, ...this.getCharter(guildId) };
  },

  getPrinciples(guildId: string) {
    const raw = configRepository.get(guildId, PRINCIPLES_SECTIONS_KEY);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as CustomPrincipleSection[];
        if (Array.isArray(parsed) && parsed.length > 0) {
          return { sections: parsed, isCustom: true };
        }
      } catch {
        /* fallback */
      }
    }
    return { sections: getDefaultPrinciplesAsSections(), isCustom: false };
  },

  async updatePrinciples(
    client: Client,
    guildId: string,
    input: { sections?: CustomPrincipleSection[]; resetToDefault: boolean },
  ) {
    const guild = resolveGuild(client, guildId);
    const botId = client.user?.id;
    if (!botId) throw new PanelError(503, 'Bot henüz hazır değil.');

    if (input.resetToDefault) {
      configRepository.clearPrefix(guildId, PRINCIPLES_SECTIONS_KEY);
    } else if (input.sections && input.sections.length > 0) {
      configRepository.set(guildId, PRINCIPLES_SECTIONS_KEY, JSON.stringify(input.sections));
    }

    const res = await refreshPrinciplesInChannel(guild, botId);
    if (!res.ok) throw new PanelError(400, res.error);
    return { url: res.url, created: res.created, ...this.getPrinciples(guildId) };
  },

  async refreshTicketPanel(client: Client, guildId: string) {
    const guild = resolveGuild(client, guildId);
    const botId = client.user?.id;
    if (!botId) throw new PanelError(503, 'Bot henüz hazır değil.');
    const panelChannel = getTextChannel(guild, 'destekPanel');
    if (!panelChannel) throw new PanelError(404, '`#destek-ve-basvuru` kanalı bulunamadı.');

    const recent = await panelChannel.messages.fetch({ limit: 30 });
    for (const msg of recent.filter((m) => m.author.id === botId).values()) {
      await msg.delete().catch(() => undefined);
    }
    const sent = await panelChannel.send(buildTicketPanel());
    return { url: sent.url };
  },

  /* ---------------------------------------------------------------- */
  /* Roller & Üyeler                                                  */
  /* ---------------------------------------------------------------- */

  async listRoles(client: Client, guildId: string) {
    const guild = resolveGuild(client, guildId);
    await guild.roles.fetch().catch(() => undefined);
    await guild.members.fetch().catch(() => undefined);

    return [...guild.roles.cache.values()]
      .filter((r) => r.id !== guild.id)
      .sort((a, b) => b.position - a.position)
      .map((r) => ({
        id: r.id,
        name: r.name,
        color: r.hexColor === '#000000' ? '#95A5A6' : r.hexColor.toUpperCase(),
        position: r.position,
        hoist: r.hoist,
        mentionable: r.mentionable,
        managed: r.managed,
        editable: r.editable,
        memberCount: r.members.size,
        hasForbiddenPerms: FORBIDDEN_ROLE_PERMISSIONS.some((p) => r.permissions.has(p)),
      }));
  },

  async updateRole(
    client: Client,
    guildId: string,
    roleId: string,
    input: { name: string; color: string; hoist: boolean; mentionable: boolean },
  ) {
    const guild = resolveGuild(client, guildId);
    const role = guild.roles.cache.get(roleId);
    if (!role || role.id === guild.id) throw new PanelError(404, 'Rol bulunamadı.');
    if (role.managed || !role.editable) {
      throw new PanelError(403, 'Bu rol botun yetki hiyerarşisinin üstünde veya entegrasyon rolü olduğundan düzenlenemez.');
    }

    const updated = await role.edit({
      name: input.name,
      colors: { primaryColor: parseHexColor(input.color) },
      hoist: input.hoist,
      mentionable: input.mentionable,
      reason: 'Keneş Web Yönetim Paneli üzerinden güncellendi',
    });
    log.info(`Panelden rol güncellendi: ${updated.name} (${updated.id})`);
    return {
      id: updated.id,
      name: updated.name,
      color: updated.hexColor.toUpperCase(),
      hoist: updated.hoist,
      mentionable: updated.mentionable,
    };
  },

  async listMembers(client: Client, guildId: string, query: string, roleFilter: string) {
    const guild = resolveGuild(client, guildId);
    const all = await guild.members.fetch();
    const q = query.trim().toLocaleLowerCase('tr-TR');

    const filtered = [...all.values()]
      .filter((m) => !m.user.bot)
      .filter((m) => {
        if (roleFilter && !m.roles.cache.has(roleFilter)) return false;
        if (!q) return true;
        return (
          m.displayName.toLocaleLowerCase('tr-TR').includes(q) ||
          m.user.username.toLocaleLowerCase('tr-TR').includes(q) ||
          m.id.includes(q)
        );
      })
      .sort((a, b) => b.roles.highest.position - a.roles.highest.position || a.displayName.localeCompare(b.displayName, 'tr'));

    return {
      totalMatched: filtered.length,
      items: filtered.slice(0, 60).map((m) => ({
        id: m.id,
        displayName: m.displayName,
        username: m.user.username,
        avatarUrl: m.displayAvatarURL({ size: 64 }),
        isOwner: m.id === guild.ownerId,
        highestRole: m.roles.highest.id === guild.id ? null : { id: m.roles.highest.id, name: m.roles.highest.name, color: m.roles.highest.hexColor },
        roleIds: [...m.roles.cache.keys()].filter((id) => id !== guild.id),
      })),
    };
  },

  async setMemberRole(client: Client, guildId: string, memberId: string, roleId: string, action: 'add' | 'remove') {
    const guild = resolveGuild(client, guildId);
    const member = await guild.members.fetch(memberId).catch(() => null);
    if (!member) throw new PanelError(404, 'Üye sunucuda bulunamadı.');
    const role = guild.roles.cache.get(roleId);
    if (!role || role.id === guild.id) throw new PanelError(404, 'Rol bulunamadı.');
    if (role.managed || !role.editable) {
      throw new PanelError(403, 'Bot bu rolü yönetemiyor (rol hiyerarşisini kontrol edin).');
    }

    if (action === 'add') {
      await member.roles.add(role, 'Keneş Web Yönetim Paneli üzerinden verildi');
    } else {
      await member.roles.remove(role, 'Keneş Web Yönetim Paneli üzerinden alındı');
    }
    log.info(`Panelden rol ${action === 'add' ? 'verildi' : 'alındı'}: ${member.user.tag} -> ${role.name}`);
    return {
      memberId: member.id,
      roleIds: [...member.roles.cache.keys()].filter((id) => id !== guild.id),
    };
  },

  /* ---------------------------------------------------------------- */
  /* Ortak Ban, Ticket ve 5/5 Oylama kayıtları                        */
  /* ---------------------------------------------------------------- */

  listBans(guildId: string) {
    return db
      .prepare('SELECT * FROM bans WHERE guild_id = ? ORDER BY created_at DESC LIMIT 100')
      .all(guildId);
  },

  async createBan(
    client: Client,
    guildId: string,
    input: { playerName: string; steamId64: string; reason: string; evidenceUrl: string },
    uploads: { image?: UploadedFile; video?: UploadedFile },
  ) {
    const guild = resolveGuild(client, guildId);
    if (!isValidHttpUrl(input.evidenceUrl)) throw new PanelError(400, 'Geçersiz kanıt bağlantısı.');
    if (uploads.image) validateUploadedImage(uploads.image);
    if (uploads.video) validateUploadedVideo(guild, uploads.video);

    const existing = banRepository.findBySteamId(guild.id, input.steamId64);
    if (existing) throw new PanelError(409, `Bu SteamID64 zaten listede (#${existing.id} — ${existing.player_name}).`);

    const channel = getTextChannel(guild, 'banListesi');
    if (!channel) throw new PanelError(404, '`#halka-acik-ban-listesi` kanalı bulunamadı.');

    const bundle = new AssetBundle();
    const extraFiles: AttachmentBuilder[] = [];
    let imgName: string | null = null;
    let vidName: string | null = null;

    if (uploads.image) {
      imgName = `kanit-${sanitizeFileName(uploads.image.originalname)}`;
      extraFiles.push(new AttachmentBuilder(uploads.image.buffer, { name: imgName }));
    }
    if (uploads.video) {
      vidName = `kanit-video-${sanitizeFileName(uploads.video.originalname)}`;
      extraFiles.push(new AttachmentBuilder(uploads.video.buffer, { name: vidName }));
    }

    const record = banRepository.create({
      guildId: guild.id,
      playerName: input.playerName,
      steamId64: input.steamId64,
      reason: input.reason,
      evidenceUrl: input.evidenceUrl,
      evidenceImage: imgName,
      evidenceVideo: vidName,
      publishedBy: client.user?.id ?? 'panel',
    });

    const embed = kenesEmbed(COLORS.danger)
      .setTitle(`🔨 Ortak Ban Kaydı #${record.id}`)
      .setDescription('Bu oyuncu **5 kurucu sunucunun tamamında** kalıcı olarak banlanmıştır.')
      .addFields(
        { name: '👤 Oyuncu', value: truncate(record.player_name, 256), inline: true },
        { name: '🆔 SteamID64', value: `\`${record.steam_id64}\``, inline: true },
        { name: '🔗 Steam Profili', value: `[Profili aç](${steamProfileUrl(record.steam_id64)})`, inline: true },
        { name: '📄 Ban Sebebi', value: truncate(record.reason, 1024) },
        { name: '🎞️ Kanıt Özeti', value: `[Kanıt bağlantısı](${record.evidence_url})`, inline: true },
        { name: '🛡️ Yayınlayan', value: 'Web Yönetim Paneli', inline: true },
        { name: '📅 Tarih', value: discordTime(record.created_at), inline: true },
      );
    if (vidName) embed.addFields({ name: '🎬 Kanıt Videosu', value: `Mesaj ekinde paylaşıldı (\`${vidName}\`)`, inline: true });
    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);
    if (imgName) embed.setImage(`attachment://${imgName}`);

    try {
      const sent = await channel.send({ embeds: [embed], files: [...bundle.files, ...extraFiles], allowedMentions: { parse: [] } });
      banRepository.attachMessage(record.id, channel.id, sent.id);
      return { record, url: sent.url };
    } catch {
      banRepository.delete(record.id);
      throw new PanelError(500, 'Ban kartı Discord kanalına gönderilemedi.');
    }
  },

  deleteBan(guildId: string, banId: number) {
    const row = db.prepare('SELECT id FROM bans WHERE id = ? AND guild_id = ?').get(banId, guildId);
    if (!row) throw new PanelError(404, 'Ban kaydı bulunamadı.');
    banRepository.delete(banId);
    return { deletedId: banId };
  },

  listTickets(guildId: string): TicketRecord[] {
    return db
      .prepare('SELECT * FROM tickets WHERE guild_id = ? ORDER BY created_at DESC LIMIT 60')
      .all(guildId) as TicketRecord[];
  },

  listProposals(guildId: string) {
    const proposals = db
      .prepare('SELECT * FROM proposals WHERE guild_id = ? ORDER BY created_at DESC LIMIT 30')
      .all(guildId) as ProposalRecord[];
    const voteStmt = db.prepare('SELECT * FROM proposal_votes WHERE proposal_id = ? ORDER BY voted_at');
    return proposals.map((p) => ({
      ...p,
      votes: voteStmt.all(p.id) as ProposalVoteRecord[],
    }));
  },
};
