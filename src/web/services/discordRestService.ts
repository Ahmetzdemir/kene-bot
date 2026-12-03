/**
 * Vercel Serverless (Discord REST API v10) panel servisi.
 *
 * better-sqlite3 veya kalıcı Discord Gateway WebSocket bağlantısı OLMADAN
 * tüm web yönetim paneli işlevlerini doğrudan Discord REST API üzerinden yürütür.
 */
import fs from 'node:fs';
import path from 'node:path';
import {
  ActionRowBuilder,
  ChannelType,
  PermissionFlagsBits,
  REST,
  Routes,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type APIChannel,
  type APIEmbed,
  type APIGuild,
  type APIGuildMember,
  type APIMessage,
  type APIRole,
  type APIUser,
  type RawFile,
} from 'discord.js';
import {
  COLORS,
  DECISION_RULES,
  FORBIDDEN_ROLE_PERMISSIONS,
  FOUNDER_SERVERS,
  getProtectedChannelIds,
  GLOSSARY,
  KENES,
  ROLE_BY_KEY,
  TICKET_TYPES,
  WORK_AREA_KEYS,
  type ChannelKey,
} from '../../config/kenesData';
import {
  describeAssets,
  getAsset,
  getAssetByFileName,
  sanitizeFileName,
  scanAssetFiles,
  SUPPORTED_EXTENSIONS,
  SUPPORTED_VIDEO_EXTENSIONS,
} from '../../utils/assetLoader';
import { kenesEmbed, truncate } from '../../utils/embeds';

export interface UploadedFile {
  originalname: string;
  mimetype: string;
  size: number;
  buffer: Buffer;
}

export class RestPanelError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
  }
}

interface CustomPrincipleSection {
  title: string;
  description: string;
  color: string;
}

const KEY_CHANNEL_NAMES: Record<ChannelKey, string> = {
  tuzuk: 'kenes-tuzugu-bitig',
  ilkeler: 'ilkeler-ve-calisma-mantigi',
  duyuru: 'yarlig-ve-duyurular',
  banListesi: 'halka-acik-ban-listesi',
  takvim: 'etkinlik-ve-toy-takvimi',
  destekPanel: 'destek-ve-basvuru',
  genelSohbet: 'genel-sohbet-otagi',
  medya: 'medya-ve-klip-paylasim',
  ses1: '🔊 Genel Sohbet Otağı - 1',
  ses2: '🔊 Genel Sohbet Otağı - 2',
  squadBekleme: '🔊 Squad & Etkinlik Bekleme Salonu',
  toySohbet: 'toy-kengeş-sohbeti',
  oneriTaslak: 'oneri-ve-etkinlik-taslaklari',
  secimSandigi: 'baskanlik-secim-sandigi',
  toyToplanti: '🎙️ Toy Toplantı Otağı',
  heyetIstisare: 'heyet-istisare',
  vetoSandigi: '5-5-karar-ve-veto-sandigi',
  heyetSes: '🎙️ Kurucu Heyet Otağı',
  planlama: 'planlama-ekibi',
  devhub: 'dev-hub-ortak-yazilim',
  espor: 'espor-ve-milli-takim',
  klanlar: 'klanlar-organizasyon',
  ddos: 'ddos-salik-hatti',
  banLog: 'ortak-ban-onay-ve-log',
  komutOdasi: 'kenes-komut-odasi',
  ticketArsivLog: 'ticket-arsiv-log',
};

const NAME_TO_KEY = new Map<string, ChannelKey>(
  (Object.entries(KEY_CHANNEL_NAMES) as [ChannelKey, string][]).map(([k, v]) => [v, k]),
);

const VERCEL_MAX_UPLOAD_BYTES = 4.2 * 1024 * 1024; // Vercel serverless gövde sınırı ~4.5 MB

function getRest(): REST {
  const token = process.env.DISCORD_TOKEN?.trim();
  if (!token) throw new RestPanelError(500, 'DISCORD_TOKEN ortam değişkeni Vercel ayarlarında tanımlı değil.');
  return new REST({ version: '10' }).setToken(token);
}

function parseHexColor(hex: string | undefined, fallback: number = COLORS.brand): number {
  if (!hex) return fallback;
  const n = Number.parseInt(hex.replace('#', ''), 16);
  return Number.isFinite(n) ? n : fallback;
}

function toHex(color: number | undefined): string {
  if (!color) return '#95A5A6';
  return `#${color.toString(16).padStart(6, '0').toUpperCase()}`;
}

function avatarUrlOf(user: APIUser): string {
  if (user.avatar) return `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png?size=64`;
  const idx = Number((BigInt(user.id) >> 22n) % 6n);
  return `https://cdn.discordapp.com/embed/avatars/${idx}.png`;
}

function guildIconUrl(id: string, icon: string | null): string | null {
  return icon ? `https://cdn.discordapp.com/icons/${id}/${icon}.png?size=128` : null;
}

function localAssetRawFile(assetKey: 'kenesLogo' | 'banner'): { file: RawFile; url: string } | null {
  const asset = getAsset(assetKey);
  if (!asset) return null;
  try {
    return {
      file: { name: asset.attachmentName, data: fs.readFileSync(asset.filePath) },
      url: asset.url,
    };
  } catch {
    return null;
  }
}

function validateUpload(file: UploadedFile, kind: 'image' | 'video'): void {
  const ext = path.extname(file.originalname).toLowerCase();
  if (kind === 'image') {
    const ok = file.mimetype.startsWith('image/') || (SUPPORTED_EXTENSIONS as readonly string[]).includes(ext);
    if (!ok) throw new RestPanelError(400, 'Görsel yalnızca PNG, JPG, WEBP veya GIF olabilir.');
  } else {
    const ok =
      (SUPPORTED_VIDEO_EXTENSIONS as readonly string[]).includes(ext) ||
      ['video/mp4', 'video/quicktime', 'video/webm'].includes(file.mimetype);
    if (!ok) throw new RestPanelError(400, 'Video yalnızca .mp4, .mov veya .webm biçiminde olabilir.');
  }
  if (file.size > VERCEL_MAX_UPLOAD_BYTES) {
    throw new RestPanelError(400, 'Vercel serverless yükleme sınırı 4 MB civarındadır; daha büyük video/görseller için yerel/VPS paneli veya link kullanın.');
  }
}

function defaultCharterEmbed(guildChannels: readonly APIChannel[], customTitle?: string, customBody?: string): APIEmbed {
  const { numerator, denominator } = DECISION_RULES.presidentialRatio;
  const chRef = (key: ChannelKey) => {
    const found = guildChannels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES[key]);
    return found ? `<#${found.id}>` : `#${KEY_CHANNEL_NAMES[key]}`;
  };

  const title = truncate(customTitle?.trim() || `📜 Keneş Tüzüğü (Bitig) — ${KENES.shortName}`, 256);
  const embed = kenesEmbed(COLORS.brand).setTitle(title);

  if (customBody?.trim()) {
    embed.setDescription(truncate(customBody.trim(), 4096));
    return embed.toJSON();
  }

  embed
    .setDescription(
      [
        `**${KENES.fullName}**, Türk Squad topluluğunun sunucularını, klanlarını ve oyuncularını ortak bir çatı altında buluşturan gönüllü bir birliktir.`,
        '',
        "Bu tüzük (Bitig), Keneş'in (birliğin) işleyişini, karar alma usulünü ve görev dağılımını özetler.",
      ].join('\n'),
    )
    .addFields(
      { name: '🏛️ Kurucu Sunucular Heyeti', value: FOUNDER_SERVERS.map((f) => `• \`${f.tag}\` **${f.name}**`).join('\n'), inline: true },
      {
        name: '👥 Teşkilat',
        value: [
          '• **Keneş Başkanı** — Koordinasyon ve öneri sorumlusu',
          '• **Kurucu Sunucu Yöneticileri** — 5 sunucunun baş yöneticileri',
          '• **Toy (Meclis) Temsilcileri** — Her üye sunucudan 3 temsilci',
          '• **Klan Temsilcileri** — Katılımcı Türk Squad klanları',
          '• **Planlama Ekibi** ve **Alan Sorumluları**',
        ].join('\n'),
        inline: true,
      },
      {
        name: `🗳️ Başkanlık Seçimi (${numerator}/${denominator})`,
        value: `Toy (meclis) ve klan temsilcilerinin oylarıyla yapılır. Seçilmek için oy hakkı bulunan temsilcilerin en az **${numerator}/${denominator} (%${Math.round((numerator / denominator) * 100)})** onayı gerekir.`,
      },
      {
        name: `✅ Tamga & ⛔ Veto — ${DECISION_RULES.unanimityRequired}/${DECISION_RULES.unanimityRequired} Tam Oy Birliği`,
        value: [
          "Tüm **kararlar, etkinlikler ve ekip atamaları** Kurucu Sunucular Heyeti'nde tam oy birliği ile kabul edilir.",
          '• Her kurucu sunucu adına **1 oy** sayılır; onay oyu **Tamga (onay mührü)** olarak işlenir.',
          '• **Tek Veto Durdurma Kuralı:** Kurucu sunucu yöneticilerinden **biri dahi** veto ederse öneri anında kilitlenir ve reddedilir.',
          `• Kabul edilen kararlar ${chRef('duyuru')} kanalında **Yarlıg (resmî duyuru)** olarak yayınlanır.`,
        ].join('\n'),
      },
      { name: '🧭 7 Çalışma Alanı', value: WORK_AREA_KEYS.map((k, i) => `${i + 1}. ${ROLE_BY_KEY.get(k)?.name ?? k}`).join('\n'), inline: true },
      {
        name: '🔨 Ortak Ban',
        value: `5 kurucu sunucuda kalıcı olarak banlanan oyuncular SteamID64, sebep ve kanıt özetiyle ${chRef('banListesi')} kanalında şeffaf biçimde yayınlanır. Herkes \`/ban-sorgula\` ile sorgulayabilir.`,
        inline: true,
      },
      { name: '📖 Söz Dağarcığı (Eski Türkçe → Güncel Türkçe)', value: GLOSSARY.map((g) => `**${g.word}** — ${g.meaning}`).join(' • ') },
      { name: '🎫 Başvuru & Destek', value: `Temsilci kaydı, klan kaydı, şikâyet ve kanıt bildirimleri için ${chRef('destekPanel')} kanalındaki açılır menüyü kullanın.` },
    );

  return embed.toJSON();
}

function defaultPrincipleSections(): CustomPrincipleSection[] {
  return [
    {
      title: '🏛️ TÜRK SQUAD SUNUCULARI BİRLİĞİ — YÖNETİM YAPISI (BÖLÜM 1)',
      color: '#C9A227',
      description: [
        '**SQUAD TÜRK KENEŞİ — YÖNETİM YAPISI, ÇALIŞMA GRUPLARI VE TOPLULUK TÜZÜĞÜ**',
        'Kurucu Sunucular Heyeti: **Çay Bahçesi • OG • ALTAI • COTA • HARP**',
        '',
        'Squad Türk Keneşi bir devlet veya sunucuların üzerinde buyruk veren bir üst makam değil; Türk Squad topluluğunda ortak etkinlikler düzenlemek ve topluluğa zarar veren kişilere karşı ortak hareket etmek için kurulmuş bir dayanışma platformudur. Tüm kararlarda **5/5 tam oy birliği** esastır.',
        '',
        '**1. Keneş Başkanı:** Meclis ve klanların oyuyla seçilir; koordinasyon ve öneri sorumludur, tüm önerileri 5/5 onay şartına tabidir.',
        "**2. Kurucu Sunucular Heyeti:** 5 kurucu sunucunun 1'er baş yöneticisinden oluşur; 1 sunucu dahi veto ederse karar alınmaz.",
        '**3. Keneş Yönetim Ekibi (7 Alan Sorumlusu):** Her isim 5/5 oy birliğiyle onaylanır.',
        "**4. Keneş Topluluk Meclisi:** Üye sunucuların 3'er temsilcisi + Katılımcı Klan Temsilcilerinden oluşur.",
      ].join('\n'),
    },
    {
      title: '🧭 BÖLÜM 2: KENEŞ YÖNETİM EKİBİ (7 ÇALIŞMA ALANI) VE PLANLAMA GRUBU',
      color: '#3498DB',
      description: [
        '1. **E-Spor, Turnuva ve Millî Takım Koordinatörlüğü**',
        '2. **OWI ve Yabancı Topluluklar İletişim Sorumluluğu**',
        '3. **Ortak Yazılım ve Geliştirici (Dev-Hub) Koordinatörlüğü**',
        '4. **Klanlar ve Ortak Etkinlik Koordinatörlüğü**',
        '5. **Eğitim ve Yeni Oyuncu Rehberlik Koordinatörlüğü**',
        '6. **Sunucu Güvenliği ve DDoS Koruma Koordinatörlüğü**',
        '7. **Topluluk Kuralları ve Ortak Ban Takip Sorumluluğu**',
        '',
        '**B. Keneş Planlama Ekibi:** 60 günlük ve dönemlik etkinlik takvimini çıkarır, projelerin çakışmasını önler ve zirve/turnuva tarihlerini planlar.',
      ].join('\n'),
    },
    {
      title: '⚖️ BÖLÜM 3: ÇALIŞMA MANTIĞI VE 5/5 TAM MUTABAKAT KURALI',
      color: '#F1C40F',
      description: [
        '**1. Başkan Seçimi (4/5 Onay):** En az 4/5 çoğunlukla seçilir; patron değil koordinatördür.',
        '**2. Yönetim Ekibi (5/5 Onay):** Tek bir yönetici dahi onaylamazsa Başkan yeni isim önerir.',
        '**3. Tek Veto Durdurma Kuralı (5/5):** 1 sunucu dahi veto ederse karar Keneş adına alınmaz; isteyen sunucular Keneş dışında kendi aralarında uygulayabilir.',
        '',
        '**TEMEL İLKE: YA TAM BİRLİKTELİK YA TAM ÖZGÜRLÜK**',
      ].join('\n'),
    },
    {
      title: '📜 BÖLÜM 4: SQUAD TÜRK KENEŞİ TOPLULUK TÜZÜĞÜ',
      color: '#E30A17',
      description: [
        "**Madde 1 — Kuruluş Amacı:** Gazi Mustafa Kemal Atatürk'ün ilke ve inkılapları ışığında Türk Squad topluluğunu bir araya getirmek, ortak etkinlikler düzenlemek ve topluluğa zarar veren kişilere karşı ortak hareket etmek.",
        '**Madde 2 — Tam Bağımsızlık:** Hiçbir sunucunun iç işlerine, admin kadrosuna, kurallarına ve Discord düzenine müdahale edilemez.',
        "**Madde 3 — Ortak Kalıcı Ban Durumları:** (a) Atatürk'e ve millî değerlere hakaret, (b) DDoS ve teknik saldırılar, (c) Hile kullanımı, (d) Panelcilik / doxxing.",
        "**Madde 4 — Kaldırılmama Kuralı:** Somut kanıtla doğrulanan ortak banlar kaldırılamaz ve affedilemez.",
        '**Madde 5–7 — Kurucu Statüsü, 5/5 Kuralı ve 60 Günlük Zirveler:** 5 kurucu sunucunun veto hakkı saklıdır; kararlar 60 günde bir dönüşümlü zirvelerde şeffafça paylaşılır.',
      ].join('\n'),
    },
  ];
}

async function getBotUser(rest: REST): Promise<APIUser> {
  return (await rest.get(Routes.user())) as APIUser;
}

async function getGuildChannels(rest: REST, guildId: string): Promise<APIChannel[]> {
  return (await rest.get(Routes.guildChannels(guildId))) as APIChannel[];
}

async function getGuildRoles(rest: REST, guildId: string): Promise<APIRole[]> {
  return (await rest.get(Routes.guildRoles(guildId))) as APIRole[];
}

async function getGuildMembers(rest: REST, guildId: string): Promise<APIGuildMember[]> {
  return (await rest.get(Routes.guildMembers(guildId), { query: new URLSearchParams({ limit: '1000' }) })) as APIGuildMember[];
}

function getBotTopRolePosition(botUserId: string, members: readonly APIGuildMember[], roles: readonly APIRole[]): number {
  const me = members.find((m) => m.user?.id === botUserId);
  if (!me) return 0;
  const roleMap = new Map(roles.map((r) => [r.id, r.position]));
  let top = 0;
  for (const rid of me.roles) top = Math.max(top, roleMap.get(rid) ?? 0);
  return top;
}

export const discordRestService = {
  async health() {
    const rest = getRest();
    const guilds = (await rest.get(Routes.userGuilds())) as { id: string }[];
    return { status: 'ok', mode: 'vercel-serverless', botReady: true, guilds: guilds.length };
  },

  async listGuilds() {
    const rest = getRest();
    const partial = (await rest.get(Routes.userGuilds())) as { id: string; name: string; icon: string | null }[];
    const detailed = await Promise.all(
      partial.map(async (g) => {
        try {
          const full = (await rest.get(Routes.guild(g.id), {
            query: new URLSearchParams({ with_counts: 'true' }),
          })) as APIGuild & { approximate_member_count?: number };
          return {
            id: full.id,
            name: full.name,
            memberCount: full.approximate_member_count ?? 0,
            iconUrl: guildIconUrl(full.id, full.icon),
            ownerId: full.owner_id,
          };
        } catch {
          return { id: g.id, name: g.name, memberCount: 0, iconUrl: guildIconUrl(g.id, g.icon), ownerId: '' };
        }
      }),
    );
    return detailed.sort((a, b) => b.memberCount - a.memberCount);
  },

  async getOverview(guildId: string) {
    const rest = getRest();
    const [bot, guild, channels, roles] = await Promise.all([
      getBotUser(rest),
      rest.get(Routes.guild(guildId), { query: new URLSearchParams({ with_counts: 'true' }) }) as Promise<
        APIGuild & { approximate_member_count?: number }
      >,
      getGuildChannels(rest, guildId),
      getGuildRoles(rest, guildId),
    ]);

    const keyChannels: Partial<Record<ChannelKey, { id: string; name: string }>> = {};
    for (const ch of channels) {
      if (ch.type !== ChannelType.GuildText || !ch.name) continue;
      const key = NAME_TO_KEY.get(ch.name);
      if (key) keyChannels[key] = { id: ch.id, name: ch.name };
    }

    const activeCat = channels.find((c) => c.type === ChannelType.GuildCategory && c.name?.includes('AKTİF DESTEK'));
    const openTickets = activeCat ? channels.filter((c) => c.type === ChannelType.GuildText && 'parent_id' in c && c.parent_id === activeCat.id).length : 0;

    let totalBans = 0;
    if (keyChannels.banListesi) {
      const banMsgs = (await rest
        .get(Routes.channelMessages(keyChannels.banListesi.id), { query: new URLSearchParams({ limit: '50' }) })
        .catch(() => [])) as APIMessage[];
      totalBans = banMsgs.filter((m) => m.author.id === bot.id && m.embeds.length > 0).length;
    }

    return {
      bot: {
        tag: bot.discriminator && bot.discriminator !== '0' ? `${bot.username}#${bot.discriminator}` : bot.username,
        id: bot.id,
        avatarUrl: avatarUrlOf(bot),
        pingMs: 0,
        uptimeSec: Math.floor(process.uptime()),
      },
      guild: {
        id: guild.id,
        name: guild.name,
        iconUrl: guildIconUrl(guild.id, guild.icon),
        memberCount: guild.approximate_member_count ?? 0,
        textChannelCount: channels.filter((c) => c.type === ChannelType.GuildText).length,
        voiceChannelCount: channels.filter((c) => c.type === ChannelType.GuildVoice).length,
        roleCount: roles.filter((r) => r.id !== guild.id && !r.managed).length,
      },
      stats: {
        openTickets,
        closedTickets: 0,
        avgRating: null,
        ratingCount: 0,
        totalBans,
        pendingProposals: 0,
      },
      keyChannels,
      assets: {
        ...describeAssets(),
        allFiles: scanAssetFiles(),
      },
    };
  },

  async listTextChannels(guildId: string) {
    const rest = getRest();
    const channels = await getGuildChannels(rest, guildId);
    const protectedIds = getProtectedChannelIds();
    const categories = new Map(channels.filter((c) => c.type === ChannelType.GuildCategory).map((c) => [c.id, c]));

    return channels
      .filter((c) => c.type === ChannelType.GuildText)
      .sort((a, b) => {
        const pa = ('parent_id' in a && a.parent_id ? categories.get(a.parent_id)?.position : -1) ?? -1;
        const pb = ('parent_id' in b && b.parent_id ? categories.get(b.parent_id)?.position : -1) ?? -1;
        if (pa !== pb) return pa - pb;
        return (('position' in a ? a.position : 0) ?? 0) - (('position' in b ? b.position : 0) ?? 0);
      })
      .map((c) => {
        const parent = 'parent_id' in c && c.parent_id ? categories.get(c.parent_id) : undefined;
        return {
          id: c.id,
          name: c.name ?? '',
          categoryName: parent?.name ?? 'Kategorisiz',
          topic: ('topic' in c ? c.topic : '') ?? '',
          key: c.name ? (NAME_TO_KEY.get(c.name) ?? null) : null,
          isProtected: protectedIds.has(c.id),
        };
      });
  },

  async listBotMessages(_guildId: string, channelId: string) {
    const rest = getRest();
    const [bot, messages] = await Promise.all([
      getBotUser(rest),
      rest.get(Routes.channelMessages(channelId), { query: new URLSearchParams({ limit: '40' }) }) as Promise<APIMessage[]>,
    ]);

    return messages
      .filter((m) => m.author.id === bot.id)
      .map((m) => {
        const first = m.embeds[0];
        return {
          id: m.id,
          channelId,
          url: `https://discord.com/channels/${_guildId}/${channelId}/${m.id}`,
          createdAt: Date.parse(m.timestamp),
          pinned: m.pinned,
          hasEmbed: Boolean(first),
          plainContent: m.content ?? '',
          embedTitle: first?.title ?? '',
          embedDescription: first?.description ?? '',
          embedColor: first?.color ? toHex(first.color) : '#C9A227',
          fieldCount: first?.fields?.length ?? 0,
        };
      });
  },

  async sendMessage(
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
    const rest = getRest();
    if (uploads.image) validateUpload(uploads.image, 'image');
    if (uploads.video) validateUpload(uploads.video, 'video');

    const channels = await getGuildChannels(rest, guildId);
    const target = channels.find((c) => c.id === input.channelId && c.type === ChannelType.GuildText);
    if (!target) throw new RestPanelError(404, 'Hedef metin kanalı bu sunucuda bulunamadı.');

    let mentionPrefix = '';
    const allowed_mentions: { parse: string[]; roles?: string[] } = { parse: [] };
    if (input.pingMode === 'everyone') {
      mentionPrefix = '@everyone';
      allowed_mentions.parse = ['everyone'];
    } else if (input.pingMode === 'here') {
      mentionPrefix = '@here';
      allowed_mentions.parse = ['everyone'];
    } else if (input.pingMode === 'role' && input.pingRoleId) {
      mentionPrefix = `<@&${input.pingRoleId}>`;
      allowed_mentions.roles = [input.pingRoleId];
    }

    const files: RawFile[] = [];
    if (uploads.video) {
      files.push({ name: `panel-video-${sanitizeFileName(uploads.video.originalname)}`, data: uploads.video.buffer });
    }

    if (input.mode === 'plain') {
      if (uploads.image) {
        files.push({ name: `panel-img-${sanitizeFileName(uploads.image.originalname)}`, data: uploads.image.buffer });
      } else if (input.localAssetName) {
        const local = getAssetByFileName(input.localAssetName);
        if (local) files.push({ name: local.attachmentName, data: fs.readFileSync(local.filePath) });
      }
      const body = truncate([mentionPrefix, input.content].filter(Boolean).join('\n'), 2000);
      const sent = (await rest.post(Routes.channelMessages(input.channelId), {
        body: { content: body, allowed_mentions },
        files,
      })) as APIMessage;
      return { id: sent.id, url: `https://discord.com/channels/${guildId}/${input.channelId}/${sent.id}`, channelName: target.name ?? '' };
    }

    const embed = kenesEmbed(parseHexColor(input.color)).setDescription(truncate(input.content, 4096));
    if (input.title) embed.setTitle(truncate(input.title, 256));
    if (input.useKenesLogo) {
      const logo = localAssetRawFile('kenesLogo');
      if (logo) {
        files.push(logo.file);
        embed.setThumbnail(logo.url);
      }
    }
    if (uploads.image) {
      const imgName = `panel-afis-${sanitizeFileName(uploads.image.originalname)}`;
      files.push({ name: imgName, data: uploads.image.buffer });
      embed.setImage(`attachment://${imgName}`);
    } else if (input.localAssetName) {
      const local = getAssetByFileName(input.localAssetName);
      if (local) {
        files.push({ name: local.attachmentName, data: fs.readFileSync(local.filePath) });
        embed.setImage(local.url);
      }
    } else if (input.useDefaultBanner && !uploads.video) {
      const banner = localAssetRawFile('banner');
      if (banner) {
        files.push(banner.file);
        embed.setImage(banner.url);
      }
    }

    const sent = (await rest.post(Routes.channelMessages(input.channelId), {
      body: { content: mentionPrefix || undefined, embeds: [embed.toJSON()], allowed_mentions },
      files,
    })) as APIMessage;
    return { id: sent.id, url: `https://discord.com/channels/${guildId}/${input.channelId}/${sent.id}`, channelName: target.name ?? '' };
  },

  async editBotMessage(
    guildId: string,
    input: { channelId: string; messageId: string; mode: 'embed' | 'plain'; title: string; content: string; color?: string },
  ) {
    const rest = getRest();
    const [bot, msg] = await Promise.all([
      getBotUser(rest),
      rest.get(Routes.channelMessage(input.channelId, input.messageId)) as Promise<APIMessage>,
    ]);
    if (msg.author.id !== bot.id) {
      throw new RestPanelError(403, 'Yalnızca botun gönderdiği mesajlar düzenlenebilir.');
    }

    if (input.mode === 'plain') {
      await rest.patch(Routes.channelMessage(input.channelId, input.messageId), {
        body: { content: truncate(input.content, 2000) },
      });
    } else {
      const existing = msg.embeds[0] ?? {};
      const updated: APIEmbed = {
        ...existing,
        title: input.title ? truncate(input.title, 256) : existing.title,
        description: truncate(input.content, 4096),
        color: input.color ? parseHexColor(input.color) : (existing.color ?? COLORS.brand),
      };
      await rest.patch(Routes.channelMessage(input.channelId, input.messageId), {
        body: { embeds: [updated] },
      });
    }
    return { id: input.messageId, url: `https://discord.com/channels/${guildId}/${input.channelId}/${input.messageId}` };
  },

  async getCharter(guildId: string) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.tuzuk);
    if (ch) {
      const msgs = (await rest
        .get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '10' }) })
        .catch(() => [])) as APIMessage[];
      const mine = msgs.find((m) => m.author.id === bot.id && m.embeds[0]);
      if (mine?.embeds[0]) {
        const e = mine.embeds[0];
        const isCustomBody = !(e.fields && e.fields.length > 0);
        return {
          title: e.title ?? `📜 Keneş Tüzüğü (Bitig) — ${KENES.shortName}`,
          body: isCustomBody ? (e.description ?? '') : '',
          isCustomBody,
        };
      }
    }
    return { title: `📜 Keneş Tüzüğü (Bitig) — ${KENES.shortName}`, body: '', isCustomBody: false };
  },

  async updateCharter(guildId: string, input: { title: string; body: string; resetToDefault: boolean }) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.tuzuk);
    if (!ch) throw new RestPanelError(404, '`#kenes-tuzugu-bitig` kanalı bulunamadı.');

    const recent = (await rest.get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '20' }) })) as APIMessage[];
    for (const m of recent.filter((x) => x.author.id === bot.id)) {
      await rest.delete(Routes.channelMessage(ch.id, m.id)).catch(() => undefined);
    }

    const embed = input.resetToDefault
      ? defaultCharterEmbed(channels)
      : defaultCharterEmbed(channels, input.title, input.body);
    const files: RawFile[] = [];
    const logo = localAssetRawFile('kenesLogo');
    if (logo) {
      files.push(logo.file);
      embed.thumbnail = { url: logo.url };
    }
    const banner = localAssetRawFile('banner');
    if (banner) {
      files.push(banner.file);
      embed.image = { url: banner.url };
    }

    const sent = (await rest.post(Routes.channelMessages(ch.id), { body: { embeds: [embed] }, files })) as APIMessage;
    await rest.put(Routes.channelPin(ch.id, sent.id)).catch(() => undefined);

    return {
      url: `https://discord.com/channels/${guildId}/${ch.id}/${sent.id}`,
      title: embed.title ?? '',
      body: input.resetToDefault ? '' : input.body,
      isCustomBody: !input.resetToDefault && Boolean(input.body),
    };
  },

  async getPrinciples(guildId: string) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.ilkeler);
    if (ch) {
      const msgs = (await rest
        .get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '15' }) })
        .catch(() => [])) as APIMessage[];
      const mine = msgs.filter((m) => m.author.id === bot.id && m.embeds[0]).reverse();
      if (mine.length > 0) {
        const sections = mine.map((m) => {
          const e = m.embeds[0]!;
          const parts: string[] = [];
          if (e.description) parts.push(e.description);
          for (const f of e.fields ?? []) parts.push(`\n**${f.name}**\n${f.value}`);
          return { title: e.title ?? '', description: parts.join('\n').trim(), color: toHex(e.color) };
        });
        return { sections, isCustom: true };
      }
    }
    return { sections: defaultPrincipleSections(), isCustom: false };
  },

  async updatePrinciples(guildId: string, input: { sections?: CustomPrincipleSection[]; resetToDefault: boolean }) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.ilkeler);
    if (!ch) throw new RestPanelError(404, '`#ilkeler-ve-calisma-mantigi` kanalı bulunamadı.');

    const recent = (await rest.get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '25' }) })) as APIMessage[];
    for (const m of recent.filter((x) => x.author.id === bot.id)) {
      await rest.delete(Routes.channelMessage(ch.id, m.id)).catch(() => undefined);
    }

    const sections = input.resetToDefault || !input.sections?.length ? defaultPrincipleSections() : input.sections;
    let firstId = '';
    for (const [idx, sec] of sections.entries()) {
      const embed = kenesEmbed(parseHexColor(sec.color))
        .setTitle(truncate(sec.title, 256))
        .setDescription(truncate(sec.description, 4096));
      const files: RawFile[] = [];
      if (idx === 0) {
        const logo = localAssetRawFile('kenesLogo');
        if (logo) {
          files.push(logo.file);
          embed.setThumbnail(logo.url);
        }
      }
      if (idx === sections.length - 1) {
        const banner = localAssetRawFile('banner');
        if (banner) {
          files.push(banner.file);
          embed.setImage(banner.url);
        }
      } else {
        embed.setTimestamp(null);
      }
      const sent = (await rest.post(Routes.channelMessages(ch.id), { body: { embeds: [embed.toJSON()] }, files })) as APIMessage;
      if (idx === 0) firstId = sent.id;
    }

    return {
      url: `https://discord.com/channels/${guildId}/${ch.id}/${firstId}`,
      created: false,
      sections,
      isCustom: !input.resetToDefault,
    };
  },

  async refreshTicketPanel(guildId: string) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.destekPanel);
    if (!ch) throw new RestPanelError(404, '`#destek-ve-basvuru` kanalı bulunamadı.');

    const recent = (await rest.get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '20' }) })) as APIMessage[];
    for (const m of recent.filter((x) => x.author.id === bot.id)) {
      await rest.delete(Routes.channelMessage(ch.id, m.id)).catch(() => undefined);
    }

    const embed = kenesEmbed(COLORS.brand)
      .setTitle('🎫 Destek & Başvuru Otağı (Merkezi)')
      .setDescription(
        [
          'Aşağıdaki **seçilebilir listeden** size uygun başvuru veya destek konusunu seçin. Bot, **yalnızca sizin ve ilgili yetkili ekibin** görebileceği özel bir oda açacaktır.',
          '',
          ...TICKET_TYPES.map((t) => `${t.emoji} **${t.label}**\n> ${t.menuDescription}`),
          '',
          '🔔 Açılan odada **`Yetkili Çağır`** butonuyla yetkili ekibe bildirim gönderebilirsiniz.',
          '⚠️ Aynı kategoride aynı anda yalnızca **1** açık talebiniz olabilir.',
        ].join('\n'),
      );
    const files: RawFile[] = [];
    const logo = localAssetRawFile('kenesLogo');
    if (logo) {
      files.push(logo.file);
      embed.setThumbnail(logo.url);
    }
    const menu = new StringSelectMenuBuilder()
      .setCustomId('ticket:select')
      .setPlaceholder('🎫 Bir başvuru veya destek kategorisi seçin…')
      .addOptions(
        TICKET_TYPES.map((t) =>
          new StringSelectMenuOptionBuilder().setLabel(t.label).setValue(t.key).setDescription(t.menuDescription).setEmoji(t.emoji),
        ),
      );
    const row = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(menu);
    const sent = (await rest.post(Routes.channelMessages(ch.id), {
      body: { embeds: [embed.toJSON()], components: [row.toJSON()] },
      files,
    })) as APIMessage;
    return { url: `https://discord.com/channels/${guildId}/${ch.id}/${sent.id}` };
  },

  async listRoles(guildId: string) {
    const rest = getRest();
    const [bot, roles, members] = await Promise.all([
      getBotUser(rest),
      getGuildRoles(rest, guildId),
      getGuildMembers(rest, guildId),
    ]);
    const botTop = getBotTopRolePosition(bot.id, members, roles);
    const counts = new Map<string, number>();
    for (const m of members) {
      for (const rid of m.roles) counts.set(rid, (counts.get(rid) ?? 0) + 1);
    }

    return roles
      .filter((r) => r.id !== guildId)
      .sort((a, b) => b.position - a.position)
      .map((r) => {
        const perms = BigInt(r.permissions);
        const hasForbiddenPerms = FORBIDDEN_ROLE_PERMISSIONS.some((p) => (perms & p) === p);
        return {
          id: r.id,
          name: r.name,
          color: toHex(r.color),
          position: r.position,
          hoist: r.hoist,
          mentionable: r.mentionable,
          managed: r.managed,
          editable: !r.managed && r.position < botTop,
          memberCount: counts.get(r.id) ?? 0,
          hasForbiddenPerms,
        };
      });
  },

  async updateRole(guildId: string, roleId: string, input: { name: string; color: string; hoist: boolean; mentionable: boolean }) {
    const rest = getRest();
    const [bot, roles, members] = await Promise.all([
      getBotUser(rest),
      getGuildRoles(rest, guildId),
      getGuildMembers(rest, guildId),
    ]);
    const role = roles.find((r) => r.id === roleId);
    if (!role || role.id === guildId) throw new RestPanelError(404, 'Rol bulunamadı.');
    const botTop = getBotTopRolePosition(bot.id, members, roles);
    if (role.managed || role.position >= botTop) {
      throw new RestPanelError(403, 'Bu rol botun yetki hiyerarşisinin üstünde veya entegrasyon rolü olduğundan düzenlenemez.');
    }

    const updated = (await rest.patch(Routes.guildRole(guildId, roleId), {
      body: {
        name: input.name,
        color: parseHexColor(input.color),
        hoist: input.hoist,
        mentionable: input.mentionable,
      },
    })) as APIRole;
    return { id: updated.id, name: updated.name, color: toHex(updated.color), hoist: updated.hoist, mentionable: updated.mentionable };
  },

  async listMembers(guildId: string, query: string, roleFilter: string) {
    const rest = getRest();
    const [guild, roles, members] = await Promise.all([
      rest.get(Routes.guild(guildId)) as Promise<APIGuild>,
      getGuildRoles(rest, guildId),
      getGuildMembers(rest, guildId),
    ]);
    const roleMap = new Map(roles.map((r) => [r.id, r]));
    const q = query.trim().toLocaleLowerCase('tr-TR');

    const mapped = members
      .filter((m) => m.user && !m.user.bot)
      .filter((m) => {
        if (roleFilter && !m.roles.includes(roleFilter)) return false;
        if (!q) return true;
        const dn = (m.nick || m.user!.global_name || m.user!.username).toLocaleLowerCase('tr-TR');
        return dn.includes(q) || m.user!.username.toLocaleLowerCase('tr-TR').includes(q) || m.user!.id.includes(q);
      })
      .map((m) => {
        const user = m.user!;
        let highest: APIRole | null = null;
        for (const rid of m.roles) {
          const r = roleMap.get(rid);
          if (r && (!highest || r.position > highest.position)) highest = r;
        }
        return {
          id: user.id,
          displayName: m.nick || user.global_name || user.username,
          username: user.username,
          avatarUrl: avatarUrlOf(user),
          isOwner: user.id === guild.owner_id,
          highestPos: highest?.position ?? 0,
          highestRole: highest ? { id: highest.id, name: highest.name, color: toHex(highest.color) } : null,
          roleIds: m.roles,
        };
      })
      .sort((a, b) => b.highestPos - a.highestPos || a.displayName.localeCompare(b.displayName, 'tr'));

    return { totalMatched: mapped.length, items: mapped.slice(0, 60) };
  },

  async setMemberRole(guildId: string, memberId: string, roleId: string, action: 'add' | 'remove') {
    const rest = getRest();
    if (action === 'add') {
      await rest.put(Routes.guildMemberRole(guildId, memberId, roleId));
    } else {
      await rest.delete(Routes.guildMemberRole(guildId, memberId, roleId));
    }
    const updated = (await rest.get(Routes.guildMember(guildId, memberId))) as APIGuildMember;
    return { memberId, roleIds: updated.roles };
  },

  async listBans(guildId: string) {
    const rest = getRest();
    const [bot, channels] = await Promise.all([getBotUser(rest), getGuildChannels(rest, guildId)]);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.banListesi);
    if (!ch) return [];
    const msgs = (await rest
      .get(Routes.channelMessages(ch.id), { query: new URLSearchParams({ limit: '50' }) })
      .catch(() => [])) as APIMessage[];
    return msgs
      .filter((m) => m.author.id === bot.id && m.embeds[0])
      .map((m, i) => {
        const e = m.embeds[0]!;
        const field = (namePart: string) => e.fields?.find((f) => f.name.includes(namePart))?.value ?? '';
        const linkMatch = field('Kanıt Özeti').match(/\((https?:\/\/[^)]+)\)/);
        return {
          id: m.id,
          player_name: field('Oyuncu') || e.title || `Kayıt #${i + 1}`,
          steam_id64: field('SteamID64').replace(/`/g, ''),
          reason: field('Ban Sebebi'),
          evidence_url: linkMatch?.[1] ?? `https://discord.com/channels/${guildId}/${ch.id}/${m.id}`,
          evidence_video: field('Kanıt Videosu') || null,
          created_at: Date.parse(m.timestamp),
        };
      });
  },

  async createBan(
    guildId: string,
    input: { playerName: string; steamId64: string; reason: string; evidenceUrl: string },
    uploads: { image?: UploadedFile; video?: UploadedFile },
  ) {
    const rest = getRest();
    if (uploads.image) validateUpload(uploads.image, 'image');
    if (uploads.video) validateUpload(uploads.video, 'video');
    const channels = await getGuildChannels(rest, guildId);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.banListesi);
    if (!ch) throw new RestPanelError(404, '`#halka-acik-ban-listesi` kanalı bulunamadı.');

    const files: RawFile[] = [];
    let imgName: string | null = null;
    let vidName: string | null = null;
    if (uploads.image) {
      imgName = `kanit-${sanitizeFileName(uploads.image.originalname)}`;
      files.push({ name: imgName, data: uploads.image.buffer });
    }
    if (uploads.video) {
      vidName = `kanit-video-${sanitizeFileName(uploads.video.originalname)}`;
      files.push({ name: vidName, data: uploads.video.buffer });
    }

    const embed = kenesEmbed(COLORS.danger)
      .setTitle('🔨 Ortak Ban Kaydı')
      .setDescription('Bu oyuncu **5 kurucu sunucunun tamamında** kalıcı olarak banlanmıştır.')
      .addFields(
        { name: '👤 Oyuncu', value: truncate(input.playerName, 256), inline: true },
        { name: '🆔 SteamID64', value: `\`${input.steamId64}\``, inline: true },
        { name: '🔗 Steam Profili', value: `[Profili aç](https://steamcommunity.com/profiles/${input.steamId64})`, inline: true },
        { name: '📄 Ban Sebebi', value: truncate(input.reason, 1024) },
        { name: '🎞️ Kanıt Özeti', value: `[Kanıt bağlantısı](${input.evidenceUrl})`, inline: true },
        { name: '🛡️ Yayınlayan', value: 'Web Yönetim Paneli (Vercel)', inline: true },
      );
    if (vidName) embed.addFields({ name: '🎬 Kanıt Videosu', value: `Mesaj ekinde paylaşıldı (\`${vidName}\`)`, inline: true });
    const logo = localAssetRawFile('kenesLogo');
    if (logo) {
      files.push(logo.file);
      embed.setThumbnail(logo.url);
    }
    if (imgName) embed.setImage(`attachment://${imgName}`);

    const sent = (await rest.post(Routes.channelMessages(ch.id), {
      body: { embeds: [embed.toJSON()], allowed_mentions: { parse: [] } },
      files,
    })) as APIMessage;
    return {
      record: { id: sent.id, player_name: input.playerName, steam_id64: input.steamId64 },
      url: `https://discord.com/channels/${guildId}/${ch.id}/${sent.id}`,
    };
  },

  async deleteBan(guildId: string, messageId: string) {
    const rest = getRest();
    const channels = await getGuildChannels(rest, guildId);
    const ch = channels.find((c) => c.type === ChannelType.GuildText && c.name === KEY_CHANNEL_NAMES.banListesi);
    if (!ch) throw new RestPanelError(404, '`#halka-acik-ban-listesi` kanalı bulunamadı.');
    await rest.delete(Routes.channelMessage(ch.id, messageId));
    return { deletedId: messageId };
  },

  async listTickets(guildId: string) {
    const rest = getRest();
    const channels = await getGuildChannels(rest, guildId);
    const activeCat = channels.find((c) => c.type === ChannelType.GuildCategory && c.name?.includes('AKTİF DESTEK'));
    if (!activeCat) return [];
    return channels
      .filter((c) => c.type === ChannelType.GuildText && 'parent_id' in c && c.parent_id === activeCat.id)
      .map((c, idx) => ({
        id: idx + 1,
        type: c.name?.split('-')[0] ?? 'destek',
        status: 'OPEN',
        user_id: ('topic' in c && c.topic?.match(/\((\d{17,22})\)/)?.[1]) || c.id,
        created_at: Date.now(),
        closed_at: null,
        rating: null,
      }));
  },

  async listProposals() {
    return [];
  },

  /** Discord REST PermissionFlagsBits referansı için (kullanılmayan import uyarısını önler). */
  _permRef: PermissionFlagsBits.ViewChannel,
};
