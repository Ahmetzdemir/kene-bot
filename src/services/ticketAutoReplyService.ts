/**
 * Ticket akıllı otomasyon servisi:
 *  - #2 Otomatik SteamID64 & Ortak Ban tarayıcısı (+ Steam & BattleMetrics linkleri)
 *  - #3 Anahtar kelimeye göre spam korumalı (oda başı konu başına 1 kez) SSS ön cevabı
 *  - #4 Yetkililer için tek tık hazır cevap şablonları (Canned Responses)
 *  - #6 Gece saatleri (02:00 - 09:00 TR) otomatik bilgilendirme kontrolü
 */
import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type Message,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import { COLORS } from '../config/kenesData';
import { banRepository } from '../database/banRepository';
import type { TicketRecord } from '../database/ticketRepository';
import { discordTime, kenesEmbed, truncate } from '../utils/embeds';
import { getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { steamProfileUrl } from './banService';

const log = createLogger('ticketAuto');

/* ------------------------------------------------------------------ */
/* #6 Gece saatleri (02:00 - 09:00 TR) bilgilendirmesi                 */
/* ------------------------------------------------------------------ */

const TR_HOUR_FMT = new Intl.DateTimeFormat('en-GB', {
  hour: 'numeric',
  hour12: false,
  timeZone: 'Europe/Istanbul',
});

/** Türkiye saatine göre 02:00–08:59 arasındaysa true döner. */
export function isNightHoursTR(nowMs: number = Date.now()): boolean {
  const hour = Number(TR_HOUR_FMT.format(new Date(nowMs))) % 24;
  return hour >= 2 && hour < 9;
}

export const NIGHT_HOURS_NOTICE =
  'Şu an gece saatlerindeyiz (**02:00 – 09:00 TR**); yetkili ekip geç yanıt verebilir. Tüm kanıt ve bilgilerinizi şimdiden eksiksiz yazın, en kısa sürede dönüş yapılacaktır.';

/* ------------------------------------------------------------------ */
/* #2 Otomatik SteamID64 & Ortak Ban tarayıcısı                        */
/* ------------------------------------------------------------------ */

const STEAM_ID64_GLOBAL = /\b7656119\d{10}\b/g;

/** Talep başına taranmış SteamID64 ve tetiklenmiş SSS konuları (spam engeli). */
const scannedSteamIds = new Map<number, Set<string>>();
const triggeredFaqs = new Map<number, Set<string>>();

export function clearTicketAutoState(ticketId: number): void {
  scannedSteamIds.delete(ticketId);
  triggeredFaqs.delete(ticketId);
}

export function extractSteamIds(text: string): string[] {
  const matches = text.match(STEAM_ID64_GLOBAL);
  return matches ? [...new Set(matches)].slice(0, 3) : [];
}

export function battleMetricsSearchUrl(steamId64: string): string {
  return `https://www.battlemetrics.com/players?filter%5Bsearch%5D=${encodeURIComponent(steamId64)}`;
}

/**
 * Metindeki yeni SteamID64'leri tarar, ortak ban veritabanını sorgular ve
 * Steam + BattleMetrics bağlantılarıyla özet embed döndürür.
 */
export function buildSteamIdScanEmbed(guild: Guild, ticketId: number, text: string): EmbedBuilder | null {
  const found = extractSteamIds(text);
  if (found.length === 0) return null;

  let seen = scannedSteamIds.get(ticketId);
  if (!seen) {
    seen = new Set();
    scannedSteamIds.set(ticketId, seen);
  }
  const fresh = found.filter((id) => !seen!.has(id));
  if (fresh.length === 0) return null;
  for (const id of fresh) seen.add(id);

  let anyBanned = false;
  const fields = fresh.map((steamId) => {
    const ban = banRepository.findBySteamId(guild.id, steamId);
    const links = `[Steam Profili](${steamProfileUrl(steamId)}) • [BattleMetrics Ara](${battleMetricsSearchUrl(steamId)})`;
    if (ban) {
      anyBanned = true;
      return {
        name: `🔴 ORTAK BANLI — \`${steamId}\``,
        value: [
          `**Kayıt #${ban.id}** • Oyuncu: **${truncate(ban.player_name, 80)}**`,
          `📄 Sebep: ${truncate(ban.reason, 220)}`,
          `🎞️ [Kanıt](${ban.evidence_url}) • 📅 ${discordTime(ban.created_at, 'D')}`,
          `🔗 ${links}`,
        ].join('\n'),
      };
    }
    return {
      name: `🟢 Temiz — \`${steamId}\``,
      value: `Ortak ban listesinde kayıt bulunamadı.\n🔗 ${links}`,
    };
  });

  return kenesEmbed(anyBanned ? COLORS.danger : COLORS.info)
    .setTitle('🔎 Otomatik SteamID64 & Ortak Ban Taraması')
    .setDescription('Mesajda tespit edilen SteamID64 numarası ortak ban veritabanında kontrol edildi:')
    .addFields(fields);
}

/* ------------------------------------------------------------------ */
/* #3 Anahtar kelimeye göre akıllı SSS otomatik cevabı                 */
/* ------------------------------------------------------------------ */

export interface FaqRule {
  key: string;
  title: string;
  pattern: RegExp;
  reply: (guild: Guild) => string;
}

export const FAQ_RULES: readonly FaqRule[] = [
  {
    key: 'steamid',
    title: '🆔 SteamID64 Nasıl Bulunur?',
    pattern: /(steam\s*id|steamid|steam64|id64).*(nasıl|nasil|nereden|nerden|bul|nedir|bilmiyorum)|steam\s*id\s*bul/i,
    reply: () =>
      [
        '1. Steam uygulamasında sağ üstten kullanıcı adınıza tıklayıp **Hesap Ayrıntıları** bölümünü açın; kullanıcı adınızın hemen altındaki **17 haneli** (`7656119...`) sayı SteamID64 numaranızdır.',
        '2. Alternatif olarak profil bağlantınızı **https://steamid.io** sitesine yapıştırıp `steamID64` satırını kopyalayabilirsiniz.',
      ].join('\n'),
  },
  {
    key: 'ban_itiraz',
    title: '⚖️ Ortak Ban İtiraz Bilgilendirmesi',
    pattern: /(ban\s*itiraz|banlandım|banlandim|banım|banim|haksız\s*ban|haksiz\s*ban|yasağım|yasagim|banımı|banimi)/i,
    reply: () =>
      [
        'Ortak ban kararları 5 kurucu sunucunun **tam oy birliğiyle** alınır. İtirazınızın hızlı değerlendirilmesi için şunları ekleyin:',
        '• **17 haneli SteamID64** numaranız',
        '• Banlandığınız sunucu ve yaklaşık tarih',
        '• Savunmanız ve varsa klip / ekran görüntüsü kanıtınız',
      ].join('\n'),
  },
  {
    key: 'hile_sikayet',
    title: '🎞️ Şikâyet & Kanıt Kontrol Listesi',
    pattern: /\b(hile|cheat|aimbot|wallhack|esp|teamkill|tk|troll|ghosting|stream\s*snipe|küfür|kufur|hakaret)\b/i,
    reply: () =>
      [
        'İncelemenin hızlanması için şu bilgilerin odada bulunduğundan emin olun:',
        '• Şikâyet edilen oyuncunun **SteamID64** numarası (veya tam oyun içi adı)',
        '• Olayın gerçekleştiği **sunucu, tarih ve saat**',
        '• Tercihen **en az 20–30 saniyelik kesintisiz video kanıt** veya tam ekran görüntüsü',
      ].join('\n'),
  },
  {
    key: 'ddos',
    title: '📡 DDoS / Sunucu Güvenliği Bildirimi',
    pattern: /\b(ddos|dos|saldırı|saldiri|paket\s*kaybı|packet\s*loss|ping\s*patla)\b/i,
    reply: () =>
      [
        'Güvenlik ekibinin hızlı müdahalesi için lütfen paylaşın:',
        '• Etkilenen **sunucu adı** ve başlangıç–bitiş saati',
        '• BattleMetrics grafiği veya sunucu log özeti',
        '• Acil müdahale gerekiyorsa yukarıdaki **`🔔 Yetkili Çağır`** butonuna basabilirsiniz.',
      ].join('\n'),
  },
  {
    key: 'turnuva',
    title: '🗓️ Etkinlik & Klan Maçı Bilgilendirmesi',
    pattern: /\b(turnuva|etkinlik|klan\s*maçı|klan\s*maci|scrim)\b/i,
    reply: (guild) => {
      const cal = getTextChannel(guild, 'takvim');
      const calRef = cal ? `<#${cal.id}>` : '`#etkinlik-ve-toy-takvimi`';
      return [
        `Güncel takvimi ${calRef} kanalından takip edebilirsiniz.`,
        'Yeni bir etkinlik veya klan maçı öneriyorsanız **klan adınızı, tahmini oyuncu sayısını ve uygun tarih aralığını** yazmanız yeterlidir.',
      ].join('\n');
    },
  },
];

export function matchTicketFaqs(ticketId: number, text: string): FaqRule[] {
  const normalized = text.toLocaleLowerCase('tr-TR');
  let triggered = triggeredFaqs.get(ticketId);
  if (!triggered) {
    triggered = new Set();
    triggeredFaqs.set(ticketId, triggered);
  }
  const matched: FaqRule[] = [];
  for (const rule of FAQ_RULES) {
    if (triggered.has(rule.key)) continue;
    if (rule.pattern.test(normalized)) {
      triggered.add(rule.key);
      matched.push(rule);
      if (matched.length >= 2) break; // En fazla 2 ipucu, kalabalık yapma
    }
  }
  return matched;
}

/** Açık bir ticket kanalında gelen kullanıcı mesajını tarar (#2 + #3). */
export async function handleTicketMessage(message: Message<true>, ticket: TicketRecord): Promise<void> {
  const content = message.content?.trim();
  if (!content) return;

  const embeds: EmbedBuilder[] = [];

  // #2 SteamID64 taraması (hem talep sahibi hem yetkili mesajlarında çalışır, aynı ID'yi tekrarlamaz)
  const steamEmbed = buildSteamIdScanEmbed(message.guild, ticket.id, content);
  if (steamEmbed) embeds.push(steamEmbed);

  // #3 Akıllı SSS ön cevabı (yalnızca talep sahibinin mesajlarında, konu başı en fazla 1 kez)
  if (message.author.id === ticket.user_id) {
    const faqs = matchTicketFaqs(ticket.id, content);
    if (faqs.length > 0) {
      const faqEmbed = kenesEmbed(COLORS.brand)
        .setTitle('🤖 Otomatik Ön Bilgilendirme')
        .setDescription('Yetkili ekip ilgilenene kadar aşağıdaki bilgiler işinizi hızlandırabilir:')
        .addFields(faqs.map((f) => ({ name: f.title, value: f.reply(message.guild) })));
      embeds.push(faqEmbed);
    }
  }

  if (embeds.length === 0) return;

  try {
    await message.reply({ embeds, allowedMentions: { repliedUser: false } });
  } catch (err) {
    log.warn(`Talep #${ticket.id} için otomatik yanıt gönderilemedi`, err);
  }
}

/* ------------------------------------------------------------------ */
/* #4 Yetkililer için hazır cevap menüsü (Canned Responses)            */
/* ------------------------------------------------------------------ */

export interface CannedResponseDef {
  key: string;
  label: string;
  emoji: string;
  description: string;
  title: string;
  color: number;
  body: string;
}

export const CANNED_RESPONSES: readonly CannedResponseDef[] = [
  {
    key: 'kanit_eksik',
    label: 'Kanıt / SteamID64 Eksik',
    emoji: '📎',
    description: 'Eksik video kanıtı veya 17 haneli SteamID64 talep et',
    title: '📎 Eksik Kanıt / Bilgi Talebi',
    color: COLORS.warning,
    body: [
      'İncelemeyi tamamlayabilmemiz için aşağıdaki bilgiler eksik:',
      '• İlgili oyuncunun **17 haneli SteamID64** numarası',
      '• Olayın gerçekleştiği **sunucu, tarih ve saat**',
      '• Olayı net gösteren **video klibi (en az 20–30 sn)** veya tam ekran görüntüsü',
      '',
      'Bilgileri bu odaya paylaştığınızda incelemeye devam edeceğiz.',
    ].join('\n'),
  },
  {
    key: 'incelemede',
    label: 'İncelemeye Alındı',
    emoji: '🔍',
    description: 'Talebin Heyet / alan sorumlusuna iletildiğini bildir',
    title: '🔍 Talebiniz İncelemeye Alındı',
    color: COLORS.info,
    body: 'Paylaştığınız bilgiler ve kanıtlar ilgili **Alan Sorumlusuna / Kurucu Sunucular Heyetine** iletildi. Değerlendirme tamamlandığında bu oda üzerinden size bilgi verilecektir. Sabrınız için teşekkürler.',
  },
  {
    key: 'kayit_onay',
    label: 'Başvuru Onaylandı',
    emoji: '✅',
    description: 'Temsilci / klan kaydının onaylandığını ve rol verildiğini bildir',
    title: '✅ Kaydınız Onaylandı',
    color: COLORS.success,
    body: 'Başvurunuz onaylandı ve ilgili **temsilci rolünüz** tanımlandı! Squad Türk Keneşi\'ne hoş geldiniz. `#kenes-tuzugu-bitig` kanalındaki tüzüğü inceleyip ilgili Toy / Klan odalarına katılabilirsiniz.',
  },
  {
    key: 'ban_itiraz',
    label: 'Ortak Ban İtiraz Süreci',
    emoji: '⚖️',
    description: 'Ortak ban itirazının 5/5 Heyet değerlendirmesine alındığını bildir',
    title: '⚖️ Ortak Ban İtirazı Bilgilendirmesi',
    color: COLORS.brand,
    body: 'Ortak ban kararları 5 kurucu sunucunun tam oy birliğiyle alınır. İtirazınız ve sunduğunuz kanıtlar Kurucu Sunucular Heyeti\'nin gündemine eklendi; karar çıktığında bu odadan size dönüş yapılacaktır.',
  },
  {
    key: 'ek_bilgi',
    label: 'Ek Açıklama İste',
    emoji: '📝',
    description: 'Konunun netleşmesi için ek ayrıntı talep et',
    title: '📝 Ek Bilgi Gerekiyor',
    color: COLORS.info,
    body: 'Talebinizi doğru yönlendirebilmemiz için lütfen konuyu biraz daha ayrıntılı (hangi sunucu, kimler dâhil ve tam olarak ne talep ettiğiniz) paylaşabilir misiniz?',
  },
  {
    key: 'kapanis_sorusu',
    label: 'Kapanış Onayı İste',
    emoji: '🕐',
    description: 'Başka soru yoksa talebin kapatılabileceğini bildir',
    title: '🕐 Başka Bir Konu Var mı?',
    color: COLORS.success,
    body: 'Talebinizle ilgili işlemler tamamlandı. Başka bir sorunuz yoksa yukarıdaki **`🔒 Talebi Kapat & Arşivle`** butonuna basarak odayı kapatabilirsiniz (sohbet dökümü tarafınıza DM ile gönderilecektir).',
  },
];

export const CANNED_BY_KEY: ReadonlyMap<string, CannedResponseDef> = new Map(CANNED_RESPONSES.map((c) => [c.key, c]));

/** Ticket odasına yerleştirilen yetkili hazır cevap menüsü satırı. */
export function buildCannedSelectRow(ticketId: number, disabled = false): ActionRowBuilder<MessageActionRowComponentBuilder> {
  const menu = new StringSelectMenuBuilder()
    .setCustomId(`ticket:canned:${ticketId}`)
    .setPlaceholder('⚡ Yetkili Hazır Cevapları (Yalnızca Yetkililer)…')
    .setDisabled(disabled)
    .addOptions(
      CANNED_RESPONSES.map((c) =>
        new StringSelectMenuOptionBuilder().setLabel(c.label).setValue(c.key).setDescription(c.description).setEmoji(c.emoji),
      ),
    );
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu);
}

export function buildCannedResponseEmbed(def: CannedResponseDef, staff: GuildMember): EmbedBuilder {
  return kenesEmbed(def.color)
    .setTitle(def.title)
    .setDescription(def.body)
    .setAuthor({ name: `${staff.displayName} • Yetkili Yanıtı`, iconURL: staff.displayAvatarURL() });
}
