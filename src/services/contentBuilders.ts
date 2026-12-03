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
export const PRINCIPLES_SECTIONS_KEY = 'principles:sections';

export interface CustomPrincipleSection {
  title: string;
  description: string;
  color: string;
}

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

/**
 * #ilkeler-ve-calisma-mantigi kanalına gönderilen 4 bölümlük tam resmi
 * Yönetim Yapısı, Çalışma Grupları, 5/5 Çalışma Mantığı ve Topluluk Tüzüğü.
 * Panelden özel bölümler kaydedildiyse onları kullanır; yoksa varsayılan 4 bölümü döner.
 */
export function buildPrinciplesMessages(guildId?: string): MessagePayload[] {
  if (guildId) {
    const raw = configRepository.get(guildId, PRINCIPLES_SECTIONS_KEY);
    if (raw) {
      try {
        const sections = JSON.parse(raw) as CustomPrincipleSection[];
        if (Array.isArray(sections) && sections.length > 0) {
          return sections.map((sec, idx) => {
            const bundle = new AssetBundle();
            const parsedColor = Number.parseInt(sec.color.replace('#', ''), 16);
            const embed = kenesEmbed(Number.isFinite(parsedColor) ? parsedColor : COLORS.brand)
              .setTitle(truncate(sec.title, 256))
              .setDescription(truncate(sec.description, 4096));
            if (idx === 0) {
              const logo = bundle.use('kenesLogo');
              if (logo) embed.setThumbnail(logo);
            }
            if (idx === sections.length - 1) {
              const banner = bundle.use('banner');
              if (banner) embed.setImage(banner);
            } else {
              embed.setTimestamp(null);
            }
            return { embeds: [embed], files: bundle.files };
          });
        }
      } catch {
        /* bozuk JSON varsa varsayılana düş */
      }
    }
  }

  return buildDefaultPrinciplesMessages();
}

/** Varsayılan 4 bölümü panel düzenleyicisinde ön-doldurma için düz metin listesi olarak döndürür. */
export function getDefaultPrinciplesAsSections(): CustomPrincipleSection[] {
  return buildDefaultPrinciplesMessages().map((payload) => {
    const e = payload.embeds[0]!.toJSON();
    const parts: string[] = [];
    if (e.description) parts.push(e.description);
    for (const f of e.fields ?? []) parts.push(`\n**${f.name}**\n${f.value}`);
    const hex = `#${(e.color ?? COLORS.brand).toString(16).padStart(6, '0').toUpperCase()}`;
    return {
      title: e.title ?? '',
      description: parts.join('\n').trim(),
      color: hex,
    };
  });
}

function buildDefaultPrinciplesMessages(): MessagePayload[] {
  const b1 = new AssetBundle();
  const embed1 = kenesEmbed(COLORS.brand)
    .setTitle('🏛️ TÜRK SQUAD SUNUCULARI BİRLİĞİ — YÖNETİM YAPISI (BÖLÜM 1)')
    .setDescription(
      [
        '**SQUAD TÜRK KENEŞİ — YÖNETİM YAPISI, ÇALIŞMA GRUPLARI VE TOPLULUK TÜZÜĞÜ**',
        'Kurucu Sunucular Heyeti: **Çay Bahçesi • OG • ALTAI • COTA • HARP**',
        '',
        '**BÖLÜM 1: YÖNETİM YAPISI — TAM MUTABAKATA (5/5) DAYALI BAŞKANLIK MODELİ**',
        'Squad Türk Keneşi bir devlet veya sunucuların üzerinde buyruk veren bir üst makam değil; Türk Squad topluluğunda ortak etkinlikler düzenlemek ve topluluğa zarar veren kişilere karşı ortak hareket etmek için kurulmuş bir dayanışma platformudur. Hiçbir sunucuya istemediği bir kararın dayatılmaması için tüm kararlarda **5/5 tam oy birliği** esastır:',
      ].join('\n'),
    )
    .addFields(
      {
        name: '1. Keneş Başkanı (Koordinasyon ve Öneri Sorumlusu)',
        value: [
          '• **Yapısı:** Meclis ve klanların oyuyla (seçimle) belirlenir.',
          '• **Görev ve Onay Kuralı:** Topluluk projelerini organize eder, yönetim ekibini (koordinatörleri) oluşturur ve sunuculara karar/etkinlik önerileri sunar. Tek başına karar alamaz; tüm önerileri **5/5 onay şartına** tabidir.',
        ].join('\n'),
      },
      {
        name: '2. Kurucu Sunucular Heyeti (5 Sunucu Yönetimi)',
        value: [
          "• **Yapısı:** Çay Bahçesi, OG, ALTAI, COTA ve HARP sunucularının 1'er baş yöneticisi (5 yetkili).",
          '• **Görev ve Onay Kuralı:**',
          '  - Seçilen Başkanı onaylar.',
          '  - Rutin etkinlikler dahil Keneş çatısı altında alınacak her karar ve ekip ataması için **5/5 tam oy birliği** şarttır.',
          '  - **1 sunucu dahi veto ederse** o karar Keneş adına alınmaz ve uygulanmaz.',
        ].join('\n'),
      },
      {
        name: '3. Keneş Yönetim Ekibi (7 Alan Sorumlusu)',
        value: [
          "• **Yapısı:** Başkan tarafından 7 çalışma alanına 1'er sorumlu olarak önerilen ekip üyeleri.",
          '• **Görev ve Onay Kuralı:** Ekibe girecek her ismin 5 sunucu yöneticisinin tamamı (**5/5 oy birliği**) tarafından onaylanması zorunludur. Tek bir yönetici bile onaylamazsa Başkan o ismi değiştirmekle yükümlüdür.',
        ].join('\n'),
      },
      {
        name: '4. Keneş Topluluk Meclisi (İstişare ve Seçim Tabanı)',
        value: [
          "• **Yapısı:** Üye sunucuların 3'er temsilcisi + Katılımcı Klan Temsilcileri.",
          "• **Görev ve Onay Kuralı:** Keneş Başkanı'nı seçimle belirler, oyunculardan ve klanlardan gelen etkinlik/turnuva fikirlerini öneri olarak Başkan'a ve Heyet'e iletir.",
        ].join('\n'),
      },
    )
    .setTimestamp(null);
  const logo1 = b1.use('kenesLogo');
  if (logo1) embed1.setThumbnail(logo1);

  const embed2 = kenesEmbed(COLORS.info)
    .setTitle('🧭 BÖLÜM 2: KENEŞ YÖNETİM EKİBİ (7 ÇALIŞMA ALANI) VE PLANLAMA GRUBU')
    .setDescription(
      "Keneş Başkanı, topluluk faaliyetlerini yürütmek üzere aşağıdaki 7 çalışma alanına (5 sunucu yöneticisinin 5/5 oy birliğiyle onaylayacağı) 1'er Alan Sorumlusu atar; ayrıca etkinlik takvimini düzenleyen Planlama Ekibi oluşturulur:",
    )
    .addFields(
      {
        name: '1. E-Spor, Turnuva ve Millî Takım Koordinatörlüğü',
        value:
          'Türk Squad topluluğunun uluslararası maçlarda temsili, Türkiye Squad Millî Takımı kadro organizasyonları, hazırlık maçları ve uluslararası e-spor turnuvalarına katılım süreçlerini yürütür.',
      },
      {
        name: '2. OWI ve Yabancı Topluluklar İletişim Sorumluluğu',
        value:
          '5 sunucuyu ve Türk Squad topluluğunu temsilen oyunun yapımcısı Offworld Industries (OWI) ile iletişim kurar; etkinlik destekleri, lisans bilgilendirmeleri ve yabancı Squad topluluklarıyla ortak maç temaslarını yürütür.',
      },
      {
        name: '3. Ortak Yazılım ve Geliştirici (Dev-Hub) Koordinatörlüğü',
        value:
          '5 sunucunun kendi developer (yazılımcı) ekiplerini bir araya getirir. Türk Squad topluluğu için ortak Discord botları, ban/RCON senkronizasyon araçları, turnuva istatistik sistemleri ve faydalı topluluk araçları geliştirir.',
      },
      {
        name: '4. Klanlar ve Ortak Etkinlik Koordinatörlüğü',
        value:
          "Keneş'e katılan tüm Türk Squad klanları arasındaki iletişimi, ortak operasyonları, klan savaşlarını, maç takvimini ve klanlar arası iş birliğini sağlar.",
      },
      {
        name: '5. Eğitim ve Yeni Oyuncu Rehberlik Koordinatörlüğü',
        value:
          "Squad'a yeni başlayan Türk oyuncuların oyuna alışması, temel mekanikler, manga liderliği (SL) eğitimleri, rehber içerikler ve topluluk içi eğitim etkinliklerini düzenler.",
      },
      {
        name: '6. Sunucu Güvenliği ve DDoS Koruma Koordinatörlüğü',
        value:
          'DDoS saldırılarına karşı 5 sunucunun ortak teknik savunma bilgisini, saldırı uyarı paylaşımını ve ortak ban listesi altyapısını koordine eder.',
      },
      {
        name: '7. Topluluk Kuralları ve Ortak Ban Takip Sorumluluğu',
        value:
          "Atatürk'e ve millî değerlere hakaret, hile, DDoS ve panelcilik gibi sunucularda yasaklama öngörülen durumlara dair kanıtları toplar ve 5 sunucuda ortak ban uygulanmasını takip eder.",
      },
      {
        name: '🗓️ B. Keneş Planlama Ekibi (Takvim ve Organizasyon Grubu)',
        value: [
          "• **Yapısı:** Başkan'a ve 5 Sunucu Yöneticisine bağlı çalışan, klan ve sunucu temsilcilerinden oluşan organizasyon planlama grubudur.",
          "• **Görev:** Keneş'in 60 günlük ve dönemlik etkinlik takvimini çıkarır, çalışma gruplarının projelerinin çakışmasını önler, büyük zirve ve turnuvaların tarihlerini planlar ve işleyişi takip eder.",
        ].join('\n'),
      },
    )
    .setTimestamp(null);

  const embed3 = kenesEmbed(COLORS.warning)
    .setTitle('⚖️ BÖLÜM 3: ÇALIŞMA MANTIĞI VE 5/5 TAM MUTABAKAT KURALI')
    .setDescription(
      "Keneş'in temel felsefesi; hiçbir sunucuya kendi iradesi dışında bir yük veya karar dayatmamaktır. Ya 5 sunucunun tamamının ortak rızasıyla tam birliktelik içinde adım atılır ya da Keneş çatısı altında o karar alınmaz:",
    )
    .addFields(
      {
        name: '1. Başkan Seçimi (4/5 Onay) ve Göreve Başlama',
        value: [
          "• **Seçim Usulü:** Genel Meclis'te yapılan oylamada adayların Keneş Başkanı seçilebilmesi için en az **4/5 çoğunluk** (veya seçim oylaması sonucu Heyet'in 4/5 onayı) aranır.",
          '• **Görevin Kapsamı:** Seçilen Başkan sunucuların üzerinde bir patron değil, ortak etkinlikleri ve projeleri koordine eden ekip lideridir.',
        ].join('\n'),
      },
      {
        name: '2. Yönetim Ekibi Kurulumu (5/5 Tam Oy Birliği Şartı)',
        value: [
          '• **Eksiksiz Onay Kuralı:** Başkan, 7 çalışma alanı için belirlediği isimleri 5 Sunucu Yöneticisine sunar. Ekibe girecek her ismin 5 sunucu yöneticisinin tamamı (**5/5**) tarafından onaylanması şarttır.',
          '• **Veto Halinde Değişiklik:** 1 sunucu yöneticisi dahi bir adaya onay vermezse, Başkan o ismi geri çeker ve 5 sunucunun da kabul edebileceği yeni bir isim önermekle yükümlüdür.',
        ].join('\n'),
      },
      {
        name: '3. Tüm Kararlarda ve Etkinliklerde 5/5 Mutlak Oy Birliği',
        value: [
          '• **Tek Veto Durdurma Kuralı (5/5):** Rutin etkinlikler, turnuvalar, kurallar ve yeni kararlar dahil Keneş çatısı altında alınacak her türlü kararda 5 sunucunun tamamının (**5/5**) onayı zorunludur. 1 sunucu dahi veto ederse o karar kilitlenir ve Keneş adına alınmaz.',
          '• **Sunucu Özgürlüğü ve Keneş Dışı Uygulama Hakkı:** 1 sunucunun vetosu sebebiyle Keneş çatısı altında alınamayan bir kararı veya etkinliği kendi aralarında yapmak isteyen diğer sunucular, bunu Keneş mekanizması ve adı dışında kendi inisiyatifleriyle uygulamakta tamamen özgürdür. Böylece hiçbir sunucuya istemediği bir iş dayatılmaz.',
        ].join('\n'),
      },
      {
        name: '🛡️ TEMEL İLKE: YA TAM BİRLİKTELİK YA TAM ÖZGÜRLÜK',
        value:
          'Keneş çatısı altında 4/5 çoğunlukla hiçbir sunucuya dayatma yapılmaz. Karar 5/5 ile çıkarsa 5 sunucu da arkasında durur; 1 sunucu dahi veto ederse karar Keneş gündeminden düşer, isteyen sunucular kendi aralarında bağımsız olarak uygular.',
      },
    )
    .setTimestamp(null);

  const b4 = new AssetBundle();
  const embed4 = kenesEmbed(COLORS.danger)
    .setTitle('📜 BÖLÜM 4: SQUAD TÜRK KENEŞİ TOPLULUK TÜZÜĞÜ')
    .setDescription('**KISIM I: DEĞİŞTİRİLEMEZ TEMEL İLKELER VE ORTAK YASAKLAR**')
    .addFields(
      {
        name: 'Madde 1 — Kuruluş Amacı',
        value:
          "Türk Squad Sunucuları Birliği (Squad Türk Keneşi); Gazi Mustafa Kemal Atatürk'ün ilke ve inkılapları ışığında Türk Squad topluluğunu bir araya getirmek, ortak etkinlikler düzenlemek ve topluluğa zarar veren kişilere karşı ortak hareket etmek amacıyla kurulmuştur.",
      },
      {
        name: 'Madde 2 — Sunucuların İç İşlerinde Tam Bağımsızlığı',
        value:
          'Keneş Başkanı, Yönetim Ekibi, Planlama Grubu veya diğer üye sunucular; üye 5 sunucunun (Çay Bahçesi, OG, ALTAI, COTA, HARP) kendi iç yönetimine, admin kadrosuna, oyun içi kurallarına, harita seçimine ve Discord düzenine kesinlikle müdahale edemez. Her sunucu kendi alanında tamamen bağımsızdır.',
      },
      {
        name: 'Madde 3 — Sunucularda Ortak Yasaklama (Kalıcı Ban) Öngörülen Durumlar',
        value: [
          'Aşağıdaki davranışları sergileyen oyuncular, tüm üye sunucularda kalıcı olarak yasaklanır:',
          "**a) Gazi Mustafa Kemal Atatürk'e ve Millî Değerlere Hakaret:** Gazi Mustafa Kemal Atatürk'e, silah arkadaşlarına, Millî Mücadele'ye, şehitlerimize, Türk bayrağına ve millî/manevî değerlere yönelik her türlü hakaret, küfür ve provokasyon.",
          '**b) DDoS ve Teknik Saldırılar:** Türk Squad sunucularına veya topluluk altyapısına DDoS saldırısı düzenlemek veya organize etmek.',
          '**c) Hile Kullanımı:** Oyun içi adaleti bozan hile ve üçüncü parti yazılımları kullanmak veya yaymak.',
          '**d) Panelcilik ve Kişisel Veri İhlali (Doxxing):** Topluluk üyelerinin kişisel bilgilerini yasa dışı panellerden sorgulamak, ifşa etmek veya tehdit amacıyla kullanmak.',
        ].join('\n'),
      },
      {
        name: 'Madde 4 — Kesin Ortak Ban ve Kaldırılmama Kuralı',
        value:
          "Madde 3 kapsamındaki durumlardan biri somut kanıtla (video, ses, RCON/log kaydı veya ekran görüntüsü) doğrulandığı anda katılımcı 5 sunucunun tamamı ilgili kişiyi kalıcı olarak banlar. Bu kapsamda atılan banlar kaldırılamaz ve affedilemez. Bu kişileri bilerek koruyan veya banını kaldıran sunucu Keneş'ten ayrılmış sayılır.",
      },
      {
        name: 'KISIM II — Madde 5: Kurucu Sunucular Statüsü',
        value:
          "Birliğin kurucusu olan Çay Bahçesi, OG, ALTAI, COTA ve HARP sunucuları Keneş'in daimi karar ve veto merciidir. İleride topluluğa yeni sunucular veya klanlar katılsa dahi 5 kurucu sunucunun veto hakkı saklıdır.",
      },
      {
        name: 'Madde 6 — Seçim ve 5/5 Mutlak Oy Birliği Kuralı',
        value:
          'Keneş Başkanı seçiminde 4/5 onay aranır. Bunun dışında Yönetim Ekibi atamaları, rutin etkinlikler ve alınacak tüm kararlar ancak 5 kurucu sunucunun tamamının (5/5 oy birliği) onayıyla Keneş çatısı altında yürürlüğe girer. 1 sunucu dahi veto ederse karar Keneş adına alınmaz; isteyen sunucular o etkinliği Keneş dışında kendi aralarında düzenleyebilir.',
      },
      {
        name: 'Madde 7 — Şeffaflık, Dönüşümlü Zirve ve Katılım',
        value:
          "Alınan tüm kararlar şeffaftır; her 60 günde bir üye sunucular arasında dönüşümlü ev sahipliğiyle yapılan genel zirvelerde tüm Türk Squad oyuncularıyla paylaşılır. Bu tüzüğü kabul eden yeni Türk sunucuları, 5 kurucu sunucunun 5/5 oy birliği kararıyla Keneş'e katılabilir.",
      },
    );
  const banner4 = b4.use('banner');
  if (banner4) embed4.setImage(banner4);

  return [
    { embeds: [embed1], files: b1.files },
    { embeds: [embed2], files: [] },
    { embeds: [embed3], files: [] },
    { embeds: [embed4], files: b4.files },
  ];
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
