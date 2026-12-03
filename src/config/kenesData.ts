/**
 * Squad Türk Keneşi — merkezî teşkilat verisi.
 *
 * Roller, kategoriler, kanallar, ticket türleri ve söz dağarcığı burada tek
 * kaynaktan yönetilir. Kurulum servisi, izin modülü ve komutlar bu dosyadaki
 * anahtarları (key) kullanır; isim değişiklikleri yalnızca burada yapılmalıdır.
 */
import { ButtonStyle, PermissionFlagsBits } from 'discord.js';

const P = PermissionFlagsBits;

/* ------------------------------------------------------------------ */
/* Genel kimlik                                                        */
/* ------------------------------------------------------------------ */

export const KENES = {
  fullName: 'Türk Squad Sunucuları Birliği',
  shortName: 'Squad Türk Keneşi',
  footer: 'Squad Türk Keneşi • Türk Squad Sunucuları Birliği',
} as const;

/**
 * /kenes-kur sırasında KESİNLİKLE silinmeyecek ve dokunulmayacak korunan kanal ID'leri.
 * İsteğe bağlı olarak .env içindeki PROTECTED_CHANNEL_IDS (virgülle ayrılmış) ile genişletilebilir.
 */
export const PROTECTED_CHANNEL_IDS: readonly string[] = [
  '1473634721220136970',
  '1473625863382630400',
];

export function getProtectedChannelIds(): Set<string> {
  const ids = new Set<string>(PROTECTED_CHANNEL_IDS);
  const extra = process.env.PROTECTED_CHANNEL_IDS?.split(',') ?? [];
  for (const raw of extra) {
    const clean = raw.trim();
    if (/^\d+$/.test(clean)) ids.add(clean);
  }
  return ids;
}

/**
 * Keneş Başkanı ve Sunucu Sahibi'ne ek olarak bot yönetim yetkisine ve
 * #kenes-komut-odasi erişimine sahip ekstra rol ID'leri.
 * İsteğe bağlı olarak .env içindeki BOT_MANAGER_ROLE_IDS (virgülle ayrılmış) ile genişletilebilir.
 */
export const EXTRA_BOT_MANAGER_ROLE_IDS: readonly string[] = [
  '1578165316259684472',
];

export function getExtraBotManagerRoleIds(): Set<string> {
  const ids = new Set<string>(EXTRA_BOT_MANAGER_ROLE_IDS);
  const extra = process.env.BOT_MANAGER_ROLE_IDS?.split(',') ?? [];
  for (const raw of extra) {
    const clean = raw.trim();
    if (/^\d+$/.test(clean)) ids.add(clean);
  }
  return ids;
}

export const COLORS = {
  brand: 0xc9a227, // Keneş altını
  danger: 0xe30a17, // Türk kırmızısı
  success: 0x2ecc71,
  info: 0x3498db,
  warning: 0xf1c40f,
  neutral: 0x2b2d31,
} as const;

/* ------------------------------------------------------------------ */
/* Kurucu Sunucular Heyeti                                             */
/* ------------------------------------------------------------------ */

export type FounderKey = 'cb' | 'og' | 'altai' | 'cota' | 'harp';

export interface FounderServer {
  key: FounderKey;
  tag: string;
  name: string;
  roleName: string;
  color: number;
  /** assets/ içindeki logo anahtarı (bkz. assetLoader) */
  logoKey: FounderKey;
}

export const FOUNDER_SERVERS: readonly FounderServer[] = [
  { key: 'cb', tag: '[ÇB]', name: 'Çay Bahçesi', roleName: '[ÇB] Çay Bahçesi', color: 0x8d6e63, logoKey: 'cb' },
  { key: 'og', tag: '[OG]', name: 'Türkiye Gamer', roleName: '[OG] Türkiye Gamer', color: 0x3f51b5, logoKey: 'og' },
  { key: 'altai', tag: '[ALTAI]', name: 'Altai Community', roleName: '[ALTAI] Altai Community', color: 0x5c6bc0, logoKey: 'altai' },
  { key: 'cota', tag: '[COTA]', name: 'Cota', roleName: '[COTA] Cota', color: 0x7e57c2, logoKey: 'cota' },
  { key: 'harp', tag: '[HARP]', name: 'Harp Community', roleName: '[HARP] Harp Community', color: 0x8e2430, logoKey: 'harp' },
] as const;

/* ------------------------------------------------------------------ */
/* Karar alma kuralları                                                */
/* ------------------------------------------------------------------ */

export const DECISION_RULES = {
  /** Tüm kararlar, etkinlikler ve ekip atamaları: 5/5 tam oy birliği */
  unanimityRequired: FOUNDER_SERVERS.length,
  /** Başkanlık seçimi: en az 4/5 (%80) onay */
  presidentialRatio: { numerator: 4, denominator: 5 },
} as const;

/** Başkanlık seçimi için gereken asgari oy sayısı (yukarı yuvarlanır). */
export function presidentialThreshold(eligibleVoters: number): number {
  const { numerator, denominator } = DECISION_RULES.presidentialRatio;
  return Math.max(1, Math.ceil((eligibleVoters * numerator) / denominator));
}

/* ------------------------------------------------------------------ */
/* Roller                                                              */
/* ------------------------------------------------------------------ */

export type RoleKey =
  | 'baskan'
  | 'kurucuYonetici'
  | 'alanSorumlusu'
  | 'planlama'
  | 'toyTemsilcisi'
  | 'klanTemsilcisi'
  | `founder_${FounderKey}`
  | 'area_espor'
  | 'area_owi'
  | 'area_devhub'
  | 'area_klanlar'
  | 'area_egitim'
  | 'area_guvenlik'
  | 'area_ban'
  | 'misafir';

export interface RoleDef {
  key: RoleKey;
  name: string;
  color: number;
  hoist: boolean;
  mentionable: boolean;
  /** Sunucu genelindeki ek yetkiler (@everyone temel yetkilerine ek olarak) */
  permissions: bigint[];
  description: string;
}

/**
 * Hiçbir sunucu rolüne (/kenes-kur ile oluşturulanlar dahil) KESİNLİKLE
 * verilemeyecek tehlikeli yönetim yetkileri. Yalnızca Sunucu Sahibi kullanabilir.
 */
export const FORBIDDEN_ROLE_PERMISSIONS: readonly bigint[] = [
  P.Administrator,
  P.ManageChannels,
  P.ManageRoles,
  P.ManageGuild,
];

/** Keneş Başkanı için izin verilen temel moderasyon ve düzen yetkileri. */
const BASKAN_PERMISSIONS: bigint[] = [
  P.ManageNicknames,
  P.ManageMessages,
  P.MuteMembers,
  P.MoveMembers,
  P.SendMessages,
  P.AttachFiles,
  P.EmbedLinks,
];

/** Kurucu Sunucu Yöneticisi için kanal/rol/sunucu yönetimi içermeyen temel yetkiler. */
const KURUCU_PERMISSIONS: bigint[] = [
  P.ManageMessages,
  P.MuteMembers,
  P.MoveMembers,
  P.ViewAuditLog,
];

/** Hiyerarşi sırasıyla (en üstten en alta) roller. */
export const ROLE_DEFS: readonly RoleDef[] = [
  {
    key: 'baskan',
    name: 'Keneş Başkanı',
    color: 0xd4af37,
    hoist: true,
    mentionable: true,
    permissions: [...BASKAN_PERMISSIONS],
    description: 'Koordinasyon, komut ve düzen sorumlusu. 4/5 seçimle belirlenir.',
  },
  {
    key: 'kurucuYonetici',
    name: 'Kurucu Sunucu Yöneticisi',
    color: 0xc0392b,
    hoist: true,
    mentionable: true,
    permissions: [...KURUCU_PERMISSIONS],
    description: '5 kurucu sunucunun birer baş yöneticisi. 5/5 oylama ve veto yetkilidir.',
  },
  {
    key: 'alanSorumlusu',
    name: 'Keneş Alan Sorumlusu',
    color: 0x1abc9c,
    hoist: true,
    mentionable: true,
    permissions: [P.CreateEvents],
    description: '7 çalışma alanının sorumluları.',
  },
  {
    key: 'planlama',
    name: 'Planlama Ekibi',
    color: 0x5dade2,
    hoist: true,
    mentionable: true,
    permissions: [P.CreateEvents],
    description: 'Etkinlik ve takvim planlaması.',
  },
  {
    key: 'toyTemsilcisi',
    name: 'Toy (Meclis) Temsilcisi',
    color: 0x50c878,
    hoist: true,
    mentionable: true,
    permissions: [],
    description: 'Her üye sunucudan 3 temsilci.',
  },
  {
    key: 'klanTemsilcisi',
    name: 'Klan Temsilcisi',
    color: 0xe67e22,
    hoist: true,
    mentionable: true,
    permissions: [],
    description: 'Katılımcı Türk Squad klanlarının temsilcileri.',
  },
  ...FOUNDER_SERVERS.map<RoleDef>((f) => ({
    key: `founder_${f.key}`,
    name: f.roleName,
    color: f.color,
    hoist: false,
    mentionable: true,
    permissions: [],
    description: `${f.name} kurucu sunucu etiketi.`,
  })),
  { key: 'area_espor', name: 'E-Spor & Millî Takım Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'E-spor ve millî takım çalışmaları.' },
  { key: 'area_owi', name: 'OWI & Dış İletişim Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'Offworld Industries ve dış iletişim.' },
  { key: 'area_devhub', name: 'Ortak Yazılım (Dev-Hub) Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'Ortak yazılım ve araç geliştirme.' },
  { key: 'area_klanlar', name: 'Klanlar & Etkinlik Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [P.CreateEvents], description: 'Klan ilişkileri ve etkinlik organizasyonu.' },
  { key: 'area_egitim', name: 'Eğitim & Rehberlik Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'Yeni oyuncu eğitimi ve rehberlik.' },
  { key: 'area_guvenlik', name: 'Sunucu Güvenliği & DDoS Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'Sunucu güvenliği ve DDoS salıkları.' },
  { key: 'area_ban', name: 'Ortak Ban Takip Sorumlusu', color: 0x76d7c4, hoist: false, mentionable: true, permissions: [], description: 'Ortak ban listesinin takibi.' },
  {
    key: 'misafir',
    name: 'Topluluk Üyesi / Misafir',
    color: 0x95a5a6,
    hoist: false,
    mentionable: false,
    permissions: [],
    description: 'Sunucuya katılan herkesin otomatik aldığı temel rol.',
  },
];

export const ROLE_BY_KEY: ReadonlyMap<RoleKey, RoleDef> = new Map(ROLE_DEFS.map((r) => [r.key, r]));

export function founderRoleKey(key: FounderKey): RoleKey {
  return `founder_${key}`;
}

/** @everyone rolüne verilecek temel sunucu yetkileri (Er Meydanı'nda herkes yazıp konuşabilir). */
export const EVERYONE_BASE_PERMISSIONS: bigint[] = [
  P.ViewChannel,
  P.SendMessages,
  P.SendMessagesInThreads,
  P.CreatePublicThreads,
  P.ReadMessageHistory,
  P.EmbedLinks,
  P.AttachFiles,
  P.AddReactions,
  P.UseExternalEmojis,
  P.UseExternalStickers,
  P.UseApplicationCommands,
  P.ChangeNickname,
  P.Connect,
  P.Speak,
  P.Stream,
  P.UseVAD,
  P.UseSoundboard,
];

/* ------------------------------------------------------------------ */
/* Kategoriler & kanallar                                              */
/* ------------------------------------------------------------------ */

export type AccessProfile =
  | 'announce' // herkes okur, yalnızca Keneş Başkanı yazar
  | 'panel' // herkes okur, yalnızca Keneş Başkanı ve bot yazar (butonlu panel)
  | 'commandRoom' // yalnızca Keneş Başkanı (ve Sunucu Sahibi) görür ve yazar
  | 'ticketCategory' // yalnızca yetkili ekip (ticket kanalları ayrıca kullanıcıya açılır)
  | 'archive' // yalnızca yetkili ekip, salt okunur (bot transcript loglarını yazar)
  | 'open' // herkes yazar ve konuşur
  | 'toy' // Toy & Klan temsilcileri + Heyet + Başkan
  | 'heyet' // yalnızca Kurucu Sunucu Yöneticileri + Başkan
  | 'work' // çalışma grupları
  | 'security'; // güvenlik & ortak ban

export type CategoryKey =
  | 'cat_bilgi'
  | 'cat_destek'
  | 'cat_aktifDestek'
  | 'cat_erMeydani'
  | 'cat_toy'
  | 'cat_heyet'
  | 'cat_calisma'
  | 'cat_guvenlik'
  | 'cat_komut'
  | 'cat_arsiv';

export type ChannelKey =
  | 'tuzuk'
  | 'ilkeler'
  | 'duyuru'
  | 'banListesi'
  | 'takvim'
  | 'destekPanel'
  | 'genelSohbet'
  | 'medya'
  | 'ses1'
  | 'ses2'
  | 'squadBekleme'
  | 'toySohbet'
  | 'oneriTaslak'
  | 'secimSandigi'
  | 'toyToplanti'
  | 'heyetIstisare'
  | 'vetoSandigi'
  | 'heyetSes'
  | 'planlama'
  | 'devhub'
  | 'espor'
  | 'klanlar'
  | 'ddos'
  | 'banLog'
  | 'komutOdasi'
  | 'ticketArsivLog';

export interface ChannelDef {
  key: ChannelKey;
  name: string;
  type: 'text' | 'voice';
  topic?: string;
  /** Kategorinin görebildiği rollerden yazma yetkisini kaldırır (sandık kanalları). */
  readOnly?: boolean;
  /** readOnly / announce kanallarında yazabilecek ek roller */
  writers?: RoleKey[];
  /** Kategoriye ek olarak kanalı görebilecek/kullanabilecek roller */
  extraRoles?: RoleKey[];
}

export interface CategoryDef {
  key: CategoryKey;
  name: string;
  access: AccessProfile;
  channels: ChannelDef[];
}

export const CATEGORY_DEFS: readonly CategoryDef[] = [
  {
    key: 'cat_bilgi',
    name: '📜 KENEŞ BİLGİLENDİRME & DUYURU',
    access: 'announce',
    channels: [
      { key: 'tuzuk', name: 'kenes-tuzugu-bitig', type: 'text', topic: '📜 Bitig (Yazıt / Belge): Keneş Tüzüğü özeti. Salt okunur.' },
      { key: 'ilkeler', name: 'ilkeler-ve-calisma-mantigi', type: 'text', topic: '⚖️ Squad Türk Keneşi — Yönetim Yapısı, 7 Çalışma Alanı, 5/5 Çalışma Mantığı ve Topluluk Tüzüğü. Salt okunur.' },
      { key: 'duyuru', name: 'yarlig-ve-duyurular', type: 'text', topic: '📯 Yarlıg (Resmî Duyuru): Keneş kararları ve duyuruları.' },
      { key: 'banListesi', name: 'halka-acik-ban-listesi', type: 'text', topic: '🔨 5 kurucu sunucuda kalıcı banlanan oyuncuların şeffaf listesi. Sorgu için /ban-sorgula.' },
      { key: 'takvim', name: 'etkinlik-ve-toy-takvimi', type: 'text', topic: '🗓️ Etkinlikler ve Toy (Meclis) toplantı takvimi.', writers: ['planlama', 'area_klanlar'] },
    ],
  },
  {
    key: 'cat_destek',
    name: '🎫 DESTEK & BAŞVURU OTAĞI',
    access: 'panel',
    channels: [
      { key: 'destekPanel', name: 'destek-ve-basvuru', type: 'text', topic: '🎫 Otağ (Merkez): Açılır listeden konu seçerek size özel destek / başvuru odası açın.' },
    ],
  },
  {
    key: 'cat_aktifDestek',
    name: '🎫 AKTİF DESTEK ODALARI',
    access: 'ticketCategory',
    channels: [],
  },
  {
    key: 'cat_erMeydani',
    name: '💬 ER MEYDANI — GENEL SOHBET & SES',
    access: 'open',
    channels: [
      { key: 'genelSohbet', name: 'genel-sohbet-otagi', type: 'text', topic: '💬 Er Meydanı (Genel Meydan): Tüm topluluğa açık sohbet.' },
      { key: 'medya', name: 'medya-ve-klip-paylasim', type: 'text', topic: '🎬 Squad klipleri, ekran görüntüleri ve medya paylaşımı.' },
      { key: 'ses1', name: '🔊 Genel Sohbet Otağı - 1', type: 'voice' },
      { key: 'ses2', name: '🔊 Genel Sohbet Otağı - 2', type: 'voice' },
      { key: 'squadBekleme', name: '🔊 Squad & Etkinlik Bekleme Salonu', type: 'voice' },
    ],
  },
  {
    key: 'cat_toy',
    name: '🏛️ KENEŞ TOY (MECLİS) ODALARI',
    access: 'toy',
    channels: [
      { key: 'toySohbet', name: 'toy-kengeş-sohbeti', type: 'text', topic: '🏛️ Toy Kengeşi (Meclis İstişaresi): Temsilciler arası görüşme.' },
      { key: 'oneriTaslak', name: 'oneri-ve-etkinlik-taslaklari', type: 'text', topic: '📝 Heyete sunulmadan önce öneri ve etkinlik taslakları.' },
      { key: 'secimSandigi', name: 'baskanlik-secim-sandigi', type: 'text', topic: '🗳️ Başkanlık seçimi sandığı — 4/5 (%80) onay şartı.', readOnly: true, writers: ['baskan'] },
      { key: 'toyToplanti', name: '🎙️ Toy Toplantı Otağı', type: 'voice' },
    ],
  },
  {
    key: 'cat_heyet',
    name: '🔒 KURUCU SUNUCULAR HEYETİ',
    access: 'heyet',
    channels: [
      { key: 'heyetIstisare', name: 'heyet-istisare', type: 'text', topic: '🔒 Kurucu Sunucular Heyeti istişare (Kengeş) odası.' },
      { key: 'vetoSandigi', name: '5-5-karar-ve-veto-sandigi', type: 'text', topic: '✅ Tamga (Onay Mührü) / ⛔ Veto — 5/5 tam oy birliği. Tek veto kararı durdurur.', readOnly: true, writers: ['baskan'] },
      { key: 'heyetSes', name: '🎙️ Kurucu Heyet Otağı', type: 'voice' },
    ],
  },
  {
    key: 'cat_calisma',
    name: '⚙️ ÇALIŞMA GRUPLARI & PLANLAMA',
    access: 'work',
    channels: [
      { key: 'planlama', name: 'planlama-ekibi', type: 'text', topic: '🗓️ Planlama Ekibi çalışma odası.' },
      { key: 'devhub', name: 'dev-hub-ortak-yazilim', type: 'text', topic: '💻 Ortak yazılım (Dev-Hub) çalışmaları.', extraRoles: ['area_devhub'] },
      { key: 'espor', name: 'espor-ve-milli-takim', type: 'text', topic: '🏆 E-Spor ve Millî Takım çalışmaları.', extraRoles: ['area_espor'] },
      { key: 'klanlar', name: 'klanlar-organizasyon', type: 'text', topic: '⚔️ Klan ilişkileri ve etkinlik organizasyonu.', extraRoles: ['area_klanlar'] },
    ],
  },
  {
    key: 'cat_guvenlik',
    name: '🛡️ SUNUCU GÜVENLİĞİ & ORTAK BAN YÖNETİMİ',
    access: 'security',
    channels: [
      { key: 'ddos', name: 'ddos-salik-hatti', type: 'text', topic: '📡 Salık (Haber / Bildirim) Hattı: DDoS ve güvenlik uyarıları.' },
      { key: 'banLog', name: 'ortak-ban-onay-ve-log', type: 'text', topic: '🧾 Ortak ban onayları ve bot kayıtları.' },
    ],
  },
  {
    key: 'cat_komut',
    name: '🖥️ KENEŞ YÖNETİM & KOMUT OTAĞI',
    access: 'commandRoom',
    channels: [
      {
        key: 'komutOdasi',
        name: 'kenes-komut-odasi',
        type: 'text',
        topic: '🖥️ Yalnızca Keneş Başkanı (ve Sunucu Sahibi): Botun tüm yönetim komutları yalnızca bu kanaldan çalıştırılır.',
      },
    ],
  },
  {
    key: 'cat_arsiv',
    name: '🗄️ DESTEK ARŞİVİ (Kapalı Talepler)',
    access: 'archive',
    channels: [
      {
        key: 'ticketArsivLog',
        name: 'ticket-arsiv-log',
        type: 'text',
        topic: '📑 Kapatılan destek taleplerinin sohbet dökümleri (.txt transcript) ve teslim kayıtları.',
      },
    ],
  },
];

/* ------------------------------------------------------------------ */
/* Erişim profillerinin rol grupları                                   */
/* ------------------------------------------------------------------ */

export const ROLE_GROUPS = {
  /** Duyuru ve salt okunur kanallara yazabilen başkanlık makamı */
  core: ['baskan'] as RoleKey[],
  toy: ['toyTemsilcisi', 'klanTemsilcisi', 'kurucuYonetici', 'baskan'] as RoleKey[],
  heyet: ['kurucuYonetici', 'baskan'] as RoleKey[],
  work: ['baskan', 'kurucuYonetici', 'alanSorumlusu', 'planlama'] as RoleKey[],
  security: ['baskan', 'kurucuYonetici', 'area_guvenlik', 'area_ban'] as RoleKey[],
  ticketStaff: ['baskan', 'kurucuYonetici'] as RoleKey[],
} as const;

/** Komut / etkileşim yetki grupları */
export const COMMAND_ACCESS = {
  /** Tüm bot yönetim slash komutları yalnızca Keneş Başkanı (ve Sunucu Sahibi) tarafından kullanılır */
  management: ['baskan'] as RoleKey[],
  /** 5/5 oylama butonları */
  proposalVote: ['kurucuYonetici'] as RoleKey[],
  /** 4/5 başkanlık seçimi butonları */
  electionVote: ['toyTemsilcisi', 'klanTemsilcisi', 'kurucuYonetici'] as RoleKey[],
} as const;

/* ------------------------------------------------------------------ */
/* Ticket türleri                                                      */
/* ------------------------------------------------------------------ */

export type TicketTypeKey = 'temsilci' | 'klan' | 'destek';

export interface TicketTypeDef {
  key: TicketTypeKey;
  label: string;
  menuDescription: string;
  emoji: string;
  style: ButtonStyle;
  channelPrefix: string;
  staffRoles: RoleKey[];
  intro: string;
  checklist: string[];
}

export const TICKET_TYPES: readonly TicketTypeDef[] = [
  {
    key: 'temsilci',
    label: 'Sunucu Temsilcisi Kaydı',
    menuDescription: 'Keneş üyesi sunucunun Toy (Meclis) temsilcisi olarak kayıt başvurusu',
    emoji: '🛡️',
    style: ButtonStyle.Primary,
    channelPrefix: 'temsilci',
    staffRoles: ['baskan', 'kurucuYonetici'],
    intro: 'Keneş üyesi bir Squad sunucusunun **Toy (Meclis) Temsilcisi** olarak kayıt başvurunuz alındı.',
    checklist: [
      'Temsil ettiğiniz sunucunun adı ve etiketi',
      'Sunucunun BattleMetrics bağlantısı',
      'Sunucudaki göreviniz ve SteamID64 numaranız',
      'Sunucu yönetiminden onay (ekran görüntüsü veya yetkili etiketi)',
    ],
  },
  {
    key: 'klan',
    label: 'Klan Temsilcisi Kaydı',
    menuDescription: 'Katılımcı Türk Squad klanı adına temsilci kayıt başvurusu',
    emoji: '⚔️',
    style: ButtonStyle.Success,
    channelPrefix: 'klan',
    staffRoles: ['baskan', 'kurucuYonetici', 'area_klanlar'],
    intro: 'Katılımcı Türk Squad klanı adına **Klan Temsilcisi** kayıt başvurunuz alındı.',
    checklist: [
      'Klan adı, etiketi ve kuruluş tarihi',
      'Aktif üye sayısı ve klan Discord davet bağlantısı',
      'Klandaki göreviniz ve SteamID64 numaranız',
      'Klan liderliğinden temsil onayı',
    ],
  },
  {
    key: 'destek',
    label: 'Genel Destek / Şikayet & Kanıt Bildirimi',
    menuDescription: 'Genel destek, oyuncu şikâyeti veya kanıt bildirimi oluşturun',
    emoji: '📩',
    style: ButtonStyle.Secondary,
    channelPrefix: 'destek',
    staffRoles: ['baskan', 'kurucuYonetici', 'area_ban', 'area_guvenlik'],
    intro: 'Genel destek, şikâyet veya kanıt bildiriminiz için size özel oda açıldı.',
    checklist: [
      'Konunun kısa özeti',
      'İlgili oyuncunun adı ve SteamID64 numarası (varsa)',
      'Olayın gerçekleştiği sunucu, tarih ve saat',
      'Video / ekran görüntüsü kanıtları (link veya dosya)',
    ],
  },
];

export const TICKET_BY_KEY: ReadonlyMap<TicketTypeKey, TicketTypeDef> = new Map(TICKET_TYPES.map((t) => [t.key, t]));

/* ------------------------------------------------------------------ */
/* Öneri türleri (5/5 oylama)                                          */
/* ------------------------------------------------------------------ */

export const PROPOSAL_CATEGORIES = [
  { value: 'karar', label: '📜 Karar' },
  { value: 'etkinlik', label: '🎉 Etkinlik' },
  { value: 'ekip_atamasi', label: '🧭 Ekip Ataması' },
  { value: 'diger', label: '📌 Diğer' },
] as const;

export type ProposalCategory = (typeof PROPOSAL_CATEGORIES)[number]['value'];

/* ------------------------------------------------------------------ */
/* Söz dağarcığı (Eski Türkçe → güncel karşılık)                       */
/* ------------------------------------------------------------------ */

export const GLOSSARY: readonly { word: string; meaning: string }[] = [
  { word: 'Keneş', meaning: 'Birlik, danışma kurulu' },
  { word: 'Toy', meaning: 'Meclis, büyük toplantı' },
  { word: 'Kengeş', meaning: 'İstişare, danışma' },
  { word: 'Otağ', meaning: 'Merkez, oda' },
  { word: 'Bitig', meaning: 'Yazıt, belge' },
  { word: 'Yarlıg', meaning: 'Resmî duyuru' },
  { word: 'Tamga', meaning: 'Onay mührü' },
  { word: 'Salık', meaning: 'Haber, bildirim' },
  { word: 'Er Meydanı', meaning: 'Herkese açık genel meydan' },
];

/** 7 çalışma alanı (tüzük metni için) */
export const WORK_AREA_KEYS: readonly RoleKey[] = [
  'area_espor',
  'area_owi',
  'area_devhub',
  'area_klanlar',
  'area_egitim',
  'area_guvenlik',
  'area_ban',
];
