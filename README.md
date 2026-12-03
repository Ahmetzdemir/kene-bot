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
1. **Bot > Privileged Gateway Intents** bölümünden **SERVER MEMBERS INTENT** ve **MESSAGE CONTENT INTENT** seçeneklerini **AÇIN** *(otomatik rol, hoş geldin mesajı, başkanlık seçmen sayımı ve ticket içi SteamID64/SSS otomatik yanıtları için zorunludur)*.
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

### 5. GitHub Packages (`@ahmetzdemir/kene-bot`) Üzerinden Kurulum ve Yayınlama

**Paket olarak kurmak için:**
1. Projenizde `.npmrc` dosyasına ekleyin:
   ```ini
   @ahmetzdemir:registry=https://npm.pkg.github.com
   //npm.pkg.github.com/:_authToken=GITHUB_TOKEN_BURAYA
   ```
2. Paketi kurun ve çalıştırın:
   ```bash
   npm install @ahmetzdemir/kene-bot
   npx kenes-bot
   ```
   *(Komut kaydı için `npx kenes-bot-deploy` kullanılabilir.)*

**Yeni sürüm yayınlamak için (GitHub Actions otomatik yayınlar):**
```bash
npm version patch   # veya minor / major
git push origin main --follow-tags
```
`.github/workflows/publish-package.yml` akışı her `v*` etiketinde, GitHub Release yayınında veya Actions sekmesinden elle tetiklendiğinde otomatik olarak `typecheck + build + npm publish` adımlarını çalıştırır.

---

## Slash Komutları ve Erişim Kuralları

- **Komut Yetkisi:** Herkese açık `/ban-sorgula` dışında tüm bot yönetim komutları **yalnızca `Keneş Başkanı` rolüne sahip kişi** (ve acil durum/ilk kurulum için **Sunucu Sahibi**) tarafından kullanılabilir. Başka bir rol veya yönetici çalıştırmaya kalkarsa ephemeral uyarı ile engellenir.
- **Özel Komut Odası (`#kenes-komut-odasi`):** `🖥️ KENEŞ YÖNETİM & KOMUT OTAĞI` kategorisindeki `#kenes-komut-odasi` yalnızca `Keneş Başkanı` (ve Sunucu Sahibi) tarafından görülebilir. Yönetim komutları yalnızca bu kanaldan çalışır.
- **Sıkı Rol Güvenliği:** `/kenes-kur` ile oluşturulan **hiçbir rolde** `ManageChannels`, `ManageRoles`, `ManageGuild` veya `Administrator` yetkisi bulunmaz. `Keneş Başkanı` yalnızca temel moderasyon ve düzen yetkilerine (`ManageNicknames`, `ManageMessages`, `MuteMembers`, `MoveMembers` ve duyuru/salt okunur kanallara mesaj/ek gönderme) sahiptir.

| Komut | Yetkili | Çalıştırma Kanalı | Açıklama |
| :--- | :--- | :--- | :--- |
| `/kenes-kur` | Yalnızca Sunucu Sahibi | Herhangi bir kanal | Onay butonunun ardından sunucuyu sıfırlar; sıkı izinli rolleri, kategorileri (`#kenes-komut-odasi` ve `#ticket-arsiv-log` dâhil), tüzüğü ve destek panelini kurar. |
| `/oneri-sun` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | `#5-5-karar-ve-veto-sandigi` kanalına `✅ Tamga Bas (Onayla)` ve `⛔ Veto Et (Red)` butonlu öneri gönderir. 1 veto anında kilitler; 5/5 onay `#yarlig-ve-duyurular` kanalında yayınlanır. |
| `/baskanlik-secimi baslat` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | `#baskanlik-secim-sandigi` kanalında 1–5 adaylı başkanlık seçimi açar. **4/5 (%80)** eşiğine ulaşan adayı otomatik ilan eder ve `Keneş Başkanı` rolünü devreder. |
| `/baskanlik-secimi sonuclandir` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | Açık başkanlık seçimini elle kapatır ve sonucu işler. |
| `/ortak-ban-yayinla` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | SteamID64 doğrulamalı ortak ban kartını (isteğe bağlı `kanit_gorseli` ve oynatılabilir `.mp4`/`.mov`/`.webm` `video` ekiyle) `#halka-acik-ban-listesi` kanalında yayınlar ve SQLite'a kaydeder. |
| `/yarlig-yayinla` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | `#yarlig-ve-duyurular` veya `#etkinlik-ve-toy-takvimi` kanalına logolu, isteğe bağlı afişli ve oynatılabilir `.mp4`/`.mov`/`.webm` `video` ekli duyuru yayınlar. |
| `/tuzuk-duzenle` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | `#kenes-tuzugu-bitig` sabit tüzüğünün başlığını, metnini (Modal form ile) veya görselini düzenler ya da varsayılana sıfırlar. |
| `/ticket-panel-kur` | `Keneş Başkanı` / Sunucu Sahibi | `#kenes-komut-odasi` | `#destek-ve-basvuru` panelini (ve istenirse `#kenes-tuzugu-bitig` sabit mesajını) yeniden kurar. |
| `/ban-sorgula` | Herkes | Tüm kanallar | `steam_id64` veya `oyuncu_adi` ile ortak ban veritabanını sorgular. |

### Ticket Sistemi, Otomatik Yanıtlar ve Sohbet Dökümü (Transcript)
- **Açılır Menü & Ön Bilgi Formu (Modal):** `#destek-ve-basvuru` kanalındaki açılır listeden konu seçildiğinde kategoriye özel kısa bir form açılır; bilgiler doldurulduğunda oda düzenli bir özet kartıyla açılır.
- **Gece Saatleri Bilgilendirmesi:** **02:00 – 09:00 (TR)** arasında açılan taleplerin açılış kartına otomatik gece bilgilendirme notu eklenir.
- **Otomatik SteamID64 & Ortak Ban Tarayıcısı:** Hem açılış formunda hem oda içi mesajlarda `7656119...` SteamID64 yazıldığında bot otomatik ortak ban veritabanını sorgular; Steam profili ve BattleMetrics arama bağlantısını paylaşır.
- **Akıllı Anahtar Kelime Ön Cevapları:** Talep sahibinin ilk mesajındaki konulara (`steamid`, `ban itiraz`, `hile/tk/şikayet`, `ddos`, `turnuva`) göre oda başına en fazla 1 kez yönlendirici ön bilgi gönderilir.
- **Yetkili Çağırma & Hazır Cevaplar:** Oda içinde spam korumalı (5 dk) **`🔔 Yetkili Çağır`** butonu, **`🔒 Talebi Kapat & Arşivle`** butonu ve yalnızca yetkililerin kullanabildiği **Hazır Cevap (`Canned Responses`)** menüsü bulunur.
- **Temiz `.txt` Transcript & DM Memnuniyet Puanı:** Talep kapatıldığında kanaldaki tüm mesajlar Discord'da doğrudan okunabilir `.txt` dökümüne dönüştürülür, konuşma özeti ve **1–5 yıldız memnuniyet butonlarıyla** kullanıcıya DM atılır (DM kapalıysa loga not düşülür), `#ticket-arsiv-log` kanalına kaydedilir, DB durumu `CLOSED` yapılır ve oda 5 saniye sonra silinir. Kullanıcının DM'de verdiği yıldız puanı `#ticket-arsiv-log` kaydına canlı işlenir.

---

## Web Yönetim Paneli (Keneş Komuta Otağı)

Bot çalıştığında aynı süreç içinde uzaktan erişilebilir web yönetim paneli de açılır (varsayılan: `http://localhost:3847`).

- **Uzaktan Duyuru & Kanal Mesajı:** `#yarlig-ve-duyurular`, `#etkinlik-ve-toy-takvimi` veya sunucudaki herhangi bir metin kanalına canlı Discord Embed önizlemesiyle mesaj, `@everyone`/`@here`/rol etiketi, afiş görseli ve `.mp4`/`.mov`/`.webm` video gönderimi.
- **Uzaktan Metin Düzenleme:** `#kenes-tuzugu-bitig` (Keneş Tüzüğü), `#ilkeler-ve-calisma-mantigi` (4 bölüm ayrı ayrı), `#destek-ve-basvuru` ve botun herhangi bir kanalda gönderdiği mevcut mesajların canlı düzenlenmesi.
- **Uzaktan Rol & Üye Yönetimi:** Üye arama, tek tıkla rol verme/alma, güvenli rol adı/rengi/görünümü düzenleme (hiçbir role `Administrator`, `ManageChannels`, `ManageRoles`, `ManageGuild` verilemez).
- **Ortak Ban, Ticket & 5/5 Oylama:** Yeni ortak ban yayınlama, kayıt listeleme/silme, destek talepleri ve memnuniyet puanları takibi.
- **Güvenlik:** Bellek-içi kısa ömürlü JWT Access Token (15 dk), `HttpOnly; SameSite=Strict` Refresh Cookie, double-submit CSRF koruması, giriş hız sınırlayıcı ve Helmet CSP başlıkları.

> **Vercel Üzerinde Yayınlama (Web Yönetim Paneli):** Proje `vercel.json` ve `api/index.js` (doğrudan Discord REST API v10 kullanan serverless backend, SQLite gerektirmez) ile Vercel'e tek tıkla hazırdır. https://vercel.com/new üzerinden `Ahmetzdemir/kene-bot` reposunu içe aktarıp şu ortam değişkenlerini eklemeniz yeterlidir:
> - `DISCORD_TOKEN`
> - `PANEL_PASSWORD`
> - `PANEL_SECRET` (en az 32 karakter rastgele anahtar)
>
> **24/7 Discord Botu (Slash Komutları, Ticket Butonları, SQLite):** Vercel sunucusuz (serverless) olduğu için kalıcı Gateway botu çalıştırmaz; botun 7/24 açık kalması için projedeki `railway.json` ile **Railway**'de veya bir VPS'te `npm start` ile çalıştırabilirsiniz.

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
