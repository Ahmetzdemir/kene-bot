# Squad Türk Keneşi — Resmî Discord Botu

**Türk Squad Sunucuları Birliği (Squad Türk Keneşi)** için geliştirilen bu bot; sunucuyu sıfırdan kurar, tüm rolleri, kanal kategorilerini ve izinlerini yapılandırır, `assets/` klasöründeki yerel görselleri embedlere otomatik olarak entegre eder ve Keneş'in yönetim, oylama, ortak ban ve destek süreçlerini SQLite destekli kalıcı (persistent) etkileşimlerle yönetir.

---

## Kurucu Sunucular Heyeti

- `[ÇB]` **Çay Bahçesi**
- `[OG]` **Türkiye Gamer**
- `[ALTAI]` **Altai Community**
- `[COTA]` **Cota**
- `[HARP]` **Harp Community**

## Karar Alma Kuralları

1. **Başkanlık Seçimi (`4/5 — %80`):** Toy (Meclis) Temsilcileri, Klan Temsilcileri ve Kurucu Sunucu Yöneticilerinin oylarıyla yapılır; oy hakkı olan temsilcilerin en az **4/5 (%80)** onayı şarttır.
2. **Tüm Kararlar, Etkinlikler ve Ekip Atamaları (`5/5 Tam Oy Birliği`):** Kurucu 5 sunucunun baş yöneticilerinin tamamının **Tamga (onay mührü)** basması gerekir. **Tek Veto Durdurma Kuralı** gereği 1 yönetici dahi veto ederse öneri anında kilitlenir ve reddedilir; 5/5 onay çıkarsa `#yarlig-ve-duyurular` kanalında **Yarlıg (resmî duyuru)** olarak yayınlanır.

---

## Proje Klasör Yapısı

```text
.
├── assets/                          # Yerel logolar ve afiş görselleri (dinamik taranır)
├── data/                            # SQLite veritabanı (ilk çalıştırmada otomatik oluşur)
├── src/
│   ├── commands/                    # Slash komutları (/kenes-kur, /oneri-sun, /baskanlik-secimi, ...)
│   ├── config/
│   │   └── kenesData.ts             # Roller, kategoriler, kanallar, izin profilleri, söz dağarcığı
│   ├── database/                    # better-sqlite3 bağlantısı, şema göçleri ve repository'ler
│   ├── events/                      # ClientReady, GuildMemberAdd, InteractionCreate
│   ├── services/                    # Kurulum, Ticket, 5/5 Oylama, 4/5 Seçim, Ortak Ban, Sabit İçerik
│   ├── utils/
│   │   ├── assetLoader.ts           # assets/ dinamik tarayıcı ve AttachmentBuilder paketleyicisi
│   │   ├── permissions.ts           # Kanal/kategori overwrite ve üye rol denetim modülü
│   │   ├── guildResolver.ts         # Rol ve kanal ID/isim çözümleyicisi
│   │   ├── embeds.ts                # Standart Keneş embed yardımcıları
│   │   └── logger.ts                # Zaman damgalı loglayıcı
│   ├── deploy-commands.ts           # Slash komut kayıt betiği
│   └── index.ts                     # Bot giriş noktası
├── .env.example                     # Örnek ortam değişkenleri
├── package.json
└── tsconfig.json
```

---

## `assets/` Klasörü ve Görsel İsimlendirme Rehberi

Proje kök dizinindeki `assets/` klasörüne görsellerinizi koyduğunuzda bot bunları **yeniden başlatmaya gerek kalmadan** dinamik olarak algılar ve Discord'a `AttachmentBuilder` (`attachment://dosya_adi`) yöntemiyle gömülü olarak gönderir. Klasör boş olsa dahi bot hatasız çalışmaya devam eder.

**Desteklenen uzantılar:** `.png`, `.webp`, `.jpg`, `.jpeg`, `.gif` *(aynı isimde birden fazla uzantı varsa öncelik sırası `.png > .webp > .jpg > .jpeg > .gif` şeklindedir)*.

| Dosya Adı (Önerilen) | Alternatif İsimler | Görevi ve Kullanıldığı Yerler |
| :--- | :--- | :--- |
| `kenes-logo.png` | `kenes_logo.*`, `keneslogo.*`, `logo.*` | **Keneş ana logosu.** Tüzük (`#kenes-tuzugu-bitig`), destek paneli (`#destek-ve-basvuru`), açılan destek odaları, halka açık ortak ban kartları, `/ban-sorgula`, `/yarlig-yayinla`, `/oneri-sun`, `/baskanlik-secimi` ve hoş geldin mesajlarında sağ üst köşede (`setThumbnail`) yer alır. |
| `afis.png` | `banner.*`, `kenes-afis.*`, `kenes-banner.*` | **Ana afiş / kapak görseli.** Tüzük mesajında, hoş geldin mesajında ve özel görsel eklenmeyen `/yarlig-yayinla` duyurularında büyük görsel (`setImage`) olarak gösterilir. |
| `cb-logo.png` | `cb_logo.*`, `caybahcesi-logo.*`, `cay-bahcesi-logo.*` | **Çay Bahçesi (`[ÇB]`) logosu.** Tüzük mesajındaki Kurucu Sunucular Heyeti kartlarında otomatik gösterilir. |
| `og-logo.png` | `og_logo.*` | **Türkiye Gamer (`[OG]`) logosu.** Tüzük kartlarında otomatik gösterilir. |
| `altai-logo.png` | `altai_logo.*` | **Altai Community (`[ALTAI]`) logosu.** Tüzük kartlarında otomatik gösterilir. |
| `cota-logo.png` | `cota_logo.*` | **Cota (`[COTA]`) logosu.** Tüzük kartlarında otomatik gösterilir. |
| `harp-logo.png` | `harp_logo.*` | **Harp Community (`[HARP]`) logosu.** Tüzük kartlarında otomatik gösterilir. |
| *Diğer tüm görseller* | Örn. `turnuva-afisi.png`, `kartpostal.webp` | Otomatik algılanır; `/yarlig-yayinla` ve `/oneri-sun` komutlarındaki `yerel_gorsel` alanında otomatik tamamlama (autocomplete) ile seçilebilir. |

> **İpucu:** `assets/` klasörüne sonradan yeni logo veya afiş eklerseniz sunucuyu sıfırlamadan `/ticket-panel-kur tuzugu_de_yenile:true` komutuyla hem destek panelini hem de `#kenes-tuzugu-bitig` sabit mesajını yeni görsellerle güncelleyebilirsiniz.

---

## Kurulum ve Çalıştırma

### 1. Gereksinimler
- **Node.js 20.11+** (önerilen: Node 22 veya 24 LTS)
- Bir Discord Bot uygulaması ([Discord Developer Portal](https://discord.com/developers/applications))

### 2. Discord Developer Portal Ayarları
1. **Bot > Privileged Gateway Intents** bölümünden **SERVER MEMBERS INTENT** seçeneğini **AÇIN** *(yeni üyelere otomatik rol verme, hoş geldin mesajı ve başkanlık seçiminde seçmen sayımı için zorunludur)*.
2. **OAuth2 > URL Generator** bölümünde:
   - **Scopes:** `bot`, `applications.commands`
   - **Bot Permissions:** `Administrator` *(sunucu sıfırlama ve tüm kategori/rol/izin kurulumu için gereklidir)*
3. Oluşan davet bağlantısıyla botu Keneş sunucusuna ekleyin.
4. **Önemli:** `/kenes-kur` çalıştırmadan önce Sunucu Ayarları > Roller bölümünde botun kendi rolünü **en üste** taşıyın (bot yalnızca kendi rolünün altındaki rolleri silebilir ve sıralayabilir).

### 3. Bağımlılıklar ve Ortam Değişkenleri

```bash
npm install
```

`.env.example` dosyasını `.env` olarak kopyalayıp değerleri doldurun:

```env
DISCORD_TOKEN=bot-tokeniniz
CLIENT_ID=uygulama-idniz
GUILD_ID=sunucu-idniz
AUTO_DEPLOY_COMMANDS=true
```

### 4. Derleme, Komut Kaydı ve Çalıştırma

**Geliştirme modu (otomatik yeniden başlatma):**
```bash
npm run dev
```

**Üretim (production) modu:**
```bash
npm run build
npm run deploy:prod
npm start
```

> `AUTO_DEPLOY_COMMANDS=true` ise bot her açılışta slash komutlarını otomatik senkronize eder. Elle kaydetmek için `npm run deploy` (geliştirme) veya `npm run deploy:prod` (derlenmiş) komutlarını kullanabilirsiniz.

---

## Slash Komutları

| Komut | Yetkili Roller | Açıklama |
| :--- | :--- | :--- |
| `/kenes-kur` | Yalnızca Yönetici / Sunucu Sahibi | Onay butonunun ardından mevcut kanalları ve botun yönetebildiği rolleri sıfırlar; tüm Keneş rollerini, kategorilerini, kanallarını, izinlerini, tüzüğü ve destek panelini kurar. |
| `/oneri-sun` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi` | `#5-5-karar-ve-veto-sandigi` kanalına `✅ Tamga Bas (Onayla)` ve `⛔ Veto Et (Red)` butonlu öneri gönderir. 1 veto anında kilitler (gerekçe modalı ile); 5/5 onay çıkarsa `#yarlig-ve-duyurular` kanalında yayınlar. |
| `/baskanlik-secimi baslat` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi` | `#baskanlik-secim-sandigi` kanalında 1–5 adaylı başkanlık seçimi açar. Toy ve Klan temsilcilerinin oylarıyla **4/5 (%80)** eşiğine ulaşan adayı otomatik ilan eder ve `Keneş Başkanı` rolünü devreder. |
| `/baskanlik-secimi sonuclandir` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi` | Açık başkanlık seçimini elle kapatır ve sonucu işler. |
| `/ortak-ban-yayinla` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi`, `Ortak Ban Takip Sorumlusu` | SteamID64 doğrulamasıyla `#halka-acik-ban-listesi` kanalına logolu ban kartı yayınlar, SQLite veritabanına kaydeder ve `#ortak-ban-onay-ve-log` kanalına log düşer. |
| `/ban-sorgula` | Herkes | `steam_id64` veya `oyuncu_adi` ile ortak ban veritabanını sorgular (varsayılan olarak yalnızca komutu kullanana görünür; `herkese_goster:true` ile kanalda paylaşılabilir). |
| `/yarlig-yayinla` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi`, `Keneş Alan Sorumlusu`, `Planlama Ekibi`, `Klanlar & Etkinlik Sorumlusu` | `#yarlig-ve-duyurular` veya `#etkinlik-ve-toy-takvimi` kanalına logolu ve opsiyonel afişli duyuru yayınlar. |
| `/ticket-panel-kur` | `Keneş Başkanı`, `Kurucu Sunucu Yöneticisi` | `#destek-ve-basvuru` panelini (ve istenirse `#kenes-tuzugu-bitig` sabit mesajını) yeniden kurar. |

---

## İlk Kurulum Sonrası Önemli Adımlar

1. `/kenes-kur` tamamlandıktan sonra 5 kurucu sunucunun baş yöneticilerine hem **`Kurucu Sunucu Yöneticisi`** rolünü hem de temsil ettikleri sunucunun etiket rolünü (`[ÇB] Çay Bahçesi`, `[OG] Türkiye Gamer`, `[ALTAI] Altai Community`, `[COTA] Cota`, `[HARP] Harp Community`) verin. Bot, 5/5 oylamada her sunucunun 1 oy hakkını bu etiket rolüyle doğrular.
2. Üye sunucu temsilcilerine **`Toy (Meclis) Temsilcisi`**, katılımcı klan temsilcilerine **`Klan Temsilcisi`** rollerini atayın.
3. Çalışma alanlarının liderlerine **`Keneş Alan Sorumlusu`** ve ilgili alan alt rolünü atayın.
4. Sunucuya yeni katılan her üye otomatik olarak **`Topluluk Üyesi / Misafir`** rolünü alır ve `#genel-sohbet-otagi` kanalında karşılanır.

---

## Kullanılan Eski Türkçe Terimler Sözlüğü

| Eski Türkçe | Güncel Türkçe Karşılığı |
| :--- | :--- |
| **Keneş** | Birlik, danışma kurulu |
| **Toy** | Meclis, büyük toplantı |
| **Kengeş** | İstişare, danışma |
| **Otağ** | Merkez, oda |
| **Bitig** | Yazıt, belge |
| **Yarlıg** | Resmî duyuru |
| **Tamga** | Onay mührü |
| **Salık** | Haber, bildirim |
| **Er Meydanı** | Herkese açık genel meydan |
