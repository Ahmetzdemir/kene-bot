/**
 * Sabit içerik mesajları: Keneş Bitigi (tüzük), destek paneli ve hoş geldin kartı.
 * Tüm görseller assets/ klasöründen AssetBundle ile eklenir.
 */
import {
  ActionRowBuilder,
  StringSelectMenuBuilder,
  StringSelectMenuOptionBuilder,
  type Attachment,
  type AttachmentBuilder,
  type EmbedBuilder,
  type Guild,
  type GuildMember,
  type MessageActionRowComponentBuilder,
} from 'discord.js';
import {
  COLORS,
  DECISION_RULES,
  FOUNDER_SERVERS,
  GLOSSARY,
  KENES,
  ROLE_BY_KEY,
  TICKET_TYPES,
  WORK_AREA_KEYS,
} from '../config/kenesData';
import { configRepository } from '../database/configRepository';
import { AssetBundle, getAssetByFileName } from '../utils/assetLoader';
import { kenesEmbed, truncate } from '../utils/embeds';
import { getTextChannel } from '../utils/guildResolver';

export const DEFAULT_CHARTER_TITLE = `📜 Keneş Tüzüğü (Bitig) — ${KENES.shortName}`;
export const CHARTER_TITLE_KEY = 'charter:title';
export const CHARTER_BODY_KEY = 'charter:body';

export interface MessagePayload {
  content?: string;
  embeds: EmbedBuilder[];
  files: AttachmentBuilder[];
  components?: ActionRowBuilder<MessageActionRowComponentBuilder>[];
}

const mention = (guild: Guild, key: Parameters<typeof getTextChannel>[1]) => {
  const ch = getTextChannel(guild, key);
  return ch ? `<#${ch.id}>` : `#${key}`;
};

export interface CharterBuildOptions {
  customImage?: Attachment | null;
  localAssetName?: string | null;
}

/** #kenes-tuzugu-bitig kanalına gönderilen sabit tüzük mesajı (özel metin varsa onu kullanır). */
export function buildCharterMessage(guild: Guild, options: CharterBuildOptions = {}): MessagePayload {
  const bundle = new AssetBundle();
  const { numerator, denominator } = DECISION_RULES.presidentialRatio;

  const customTitle = configRepository.get(guild.id, CHARTER_TITLE_KEY)?.trim();
  const customBody = configRepository.get(guild.id, CHARTER_BODY_KEY)?.trim();
  const title = truncate(customTitle || DEFAULT_CHARTER_TITLE, 256);

  const main = kenesEmbed(COLORS.brand).setTitle(title);

  if (customBody) {
    main.setDescription(truncate(customBody, 4096));
  } else {
    main
      .setDescription(
        [
          `**${KENES.fullName}**, Türk Squad topluluğunun sunucularını, klanlarını ve oyuncularını ortak bir çatı altında buluşturan gönüllü bir birliktir.`,
          '',
          'Bu tüzük (Bitig), Keneş\'in (birliğin) işleyişini, karar alma usulünü ve görev dağılımını özetler.',
        ].join('\n'),
      )
      .addFields(
        {
          name: '🏛️ Kurucu Sunucular Heyeti',
          value: FOUNDER_SERVERS.map((f) => `• \`${f.tag}\` **${f.name}**`).join('\n'),
          inline: true,
        },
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
            'Tüm **kararlar, etkinlikler ve ekip atamaları** Kurucu Sunucular Heyeti\'nde tam oy birliği ile kabul edilir.',
            '• Her kurucu sunucu adına **1 oy** sayılır; onay oyu **Tamga (onay mührü)** olarak işlenir.',
            '• **Tek Veto Durdurma Kuralı:** Kurucu sunucu yöneticilerinden **biri dahi** veto ederse öneri anında kilitlenir ve reddedilir.',
            `• Kabul edilen kararlar ${mention(guild, 'duyuru')} kanalında **Yarlıg (resmî duyuru)** olarak yayınlanır.`,
          ].join('\n'),
        },
        {
          name: '🧭 7 Çalışma Alanı',
          value: WORK_AREA_KEYS.map((k, i) => `${i + 1}. ${ROLE_BY_KEY.get(k)?.name ?? k}`).join('\n'),
          inline: true,
        },
        {
          name: '🔨 Ortak Ban',
          value: `5 kurucu sunucuda kalıcı olarak banlanan oyuncular SteamID64, sebep ve kanıt özetiyle ${mention(guild, 'banListesi')} kanalında şeffaf biçimde yayınlanır. Herkes \`/ban-sorgula\` ile sorgulayabilir.`,
          inline: true,
        },
        {
          name: '📖 Söz Dağarcığı (Eski Türkçe → Güncel Türkçe)',
          value: GLOSSARY.map((g) => `**${g.word}** — ${g.meaning}`).join(' • '),
        },
        {
          name: '🎫 Başvuru & Destek',
          value: `Temsilci kaydı, klan kaydı, şikâyet ve kanıt bildirimleri için ${mention(guild, 'destekPanel')} kanalındaki açılır menüyü kullanın.`,
        },
      );
  }

  const logo = bundle.use('kenesLogo');
  if (logo) main.setThumbnail(logo);
  if (options.customImage) {
    main.setImage(bundle.useRemote(options.customImage.url, options.customImage.name, 'tuzuk-afis'));
  } else if (options.localAssetName) {
    const local = getAssetByFileName(options.localAssetName);
    if (local) main.setImage(bundle.useAsset(local));
  } else {
    const banner = bundle.use('banner');
    if (banner) main.setImage(banner);
  }

  // Kurucu sunucu kartları: assets/ içinde logosu bulunan her kurucu sunucu için otomatik eklenir.
  const founderEmbeds: EmbedBuilder[] = [];
  for (const f of FOUNDER_SERVERS) {
    const url = bundle.use(f.logoKey);
    if (!url) continue;
    founderEmbeds.push(
      kenesEmbed(f.color)
        .setTitle(`${f.tag} ${f.name}`)
        .setDescription('Kurucu Sunucular Heyeti üyesi')
        .setThumbnail(url)
        .setTimestamp(null)
        .setFooter(null),
    );
  }

  return { embeds: [main, ...founderEmbeds], files: bundle.files };
}

/** #destek-ve-basvuru kanalındaki seçilebilir destek kategorisi menüsü satırı. */
export function buildTicketSelectRow(): ActionRowBuilder<MessageActionRowComponentBuilder> {
  const menu = new StringSelectMenuBuilder()
    .setCustomId('ticket:select')
    .setPlaceholder('🎫 Bir başvuru veya destek kategorisi seçin…')
    .addOptions(
      TICKET_TYPES.map((t) =>
        new StringSelectMenuOptionBuilder()
          .setLabel(t.label)
          .setValue(t.key)
          .setDescription(t.menuDescription)
          .setEmoji(t.emoji),
      ),
    );
  return new ActionRowBuilder<MessageActionRowComponentBuilder>().addComponents(menu);
}

/** #destek-ve-basvuru kanalındaki seçilebilir menülü ticket paneli. */
export function buildTicketPanel(): MessagePayload {
  const bundle = new AssetBundle();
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
  const logo = bundle.use('kenesLogo');
  if (logo) embed.setThumbnail(logo);

  return { embeds: [embed], files: bundle.files, components: [buildTicketSelectRow()] };
}

/** Yeni üyeye #genel-sohbet-otagi kanalında gönderilen hoş geldin kartı. */
export function buildWelcomeMessage(member: GuildMember): MessagePayload {
  const bundle = new AssetBundle();
  const guild = member.guild;
  const embed = kenesEmbed(COLORS.success)
    .setTitle(`🏕️ Er Meydanı'na hoş geldin, ${member.displayName}!`)
    .setDescription(
      [
        `**${KENES.fullName}** (${KENES.shortName}) topluluğuna katıldın. Otağımıza (merkezimize) hoş geldin!`,
        '',
        `📜 Önce ${mention(guild, 'tuzuk')} kanalındaki **Keneş Tüzüğü'nü (Bitig)** oku.`,
        `📯 Duyurular için ${mention(guild, 'duyuru')} kanalını takip et.`,
        `🔨 Ortak ban listesi: ${mention(guild, 'banListesi')} • Sorgu: \`/ban-sorgula\``,
        `🎫 Temsilci / klan kaydı ve destek için: ${mention(guild, 'destekPanel')}`,
      ].join('\n'),
    )
    .setFooter({ text: `${KENES.footer} • Üye #${guild.memberCount}` });

  const logo = bundle.use('kenesLogo');
  if (logo) embed.setThumbnail(logo);
  else embed.setThumbnail(member.displayAvatarURL({ size: 256 }));
  const banner = bundle.use('banner');
  if (banner) embed.setImage(banner);

  return { content: `${member}`, embeds: [embed], files: bundle.files };
}

/** #kenes-komut-odasi kanalına kurulum sonunda gönderilen yönetim rehberi. */
export function buildCommandRoomGuide(): MessagePayload {
  const bundle = new AssetBundle();
  const embed = kenesEmbed(COLORS.brand)
    .setTitle('🖥️ Keneş Yönetim & Komut Otağı')
    .setDescription(
      [
        'Bu oda yalnızca **Keneş Başkanı** (ve Sunucu Sahibi) tarafından görülebilir ve kullanılabilir.',
        '',
        'Herkese açık `/ban-sorgula` komutu dışındaki **tüm yönetim komutları yalnızca bu kanaldan** çalıştırılır:',
        '• `/oneri-sun` — Kurucu Sunucular Heyeti\'ne 5/5 tam oy birliği önerisi sunar',
        '• `/baskanlik-secimi` — 4/5 (%80) başkanlık seçimini başlatır / sonuçlandırır',
        '• `/ortak-ban-yayinla` — Halka açık ban listesine (görsel & video destekli) kayıt ekler',
        '• `/yarlig-yayinla` — Resmî duyuru veya etkinlik (görsel & video destekli) yayınlar',
        '• `/tuzuk-duzenle` — `#kenes-tuzugu-bitig` başlığını, metnini veya görselini düzenler',
        '• `/ticket-panel-kur` — Destek panelini ve isteğe bağlı olarak tüzüğü yeniler',
      ].join('\n'),
    );
  const logo = bundle.use('kenesLogo');
  if (logo) embed.setThumbnail(logo);
  return { embeds: [embed], files: bundle.files };
}
