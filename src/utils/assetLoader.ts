/**
 * assets/ klasörü yükleyicisi.
 *
 * - Klasörü her çağrıda dinamik olarak tarar (bot yeniden başlatılmadan yeni
 *   görseller kullanılabilir).
 * - Klasör yoksa veya boşsa hata fırlatmaz; ilgili görsel `null` döner.
 * - Discord `AttachmentBuilder` + `attachment://dosya_adi` entegrasyonunu
 *   `AssetBundle` sınıfı ile tek noktadan yönetir.
 */
import fs from 'node:fs';
import path from 'node:path';
import { AttachmentBuilder, GuildPremiumTier, type Attachment, type Guild } from 'discord.js';
import type { FounderKey } from '../config/kenesData';
import { createLogger } from './logger';

const log = createLogger('assets');

export const ASSETS_DIR = path.resolve(process.cwd(), 'assets');
export const SUPPORTED_EXTENSIONS = ['.png', '.webp', '.jpg', '.jpeg', '.gif'] as const;
export const SUPPORTED_VIDEO_EXTENSIONS = ['.mp4', '.mov', '.webm'] as const;
const SUPPORTED_VIDEO_MIMES = new Set(['video/mp4', 'video/quicktime', 'video/webm']);

export type KnownAssetKey = 'kenesLogo' | 'banner' | FounderKey;

/** Dosya adı (uzantısız, normalize edilmiş) → bilinen anahtar eşleşmeleri */
const KNOWN_PATTERNS: Record<KnownAssetKey, string[]> = {
  kenesLogo: ['kenes-logo', 'kenes_logo', 'keneslogo', 'logo'],
  banner: ['afis', 'banner', 'kenes-afis', 'kenes-banner'],
  cb: ['cb-logo', 'cb_logo', 'caybahcesi-logo', 'cay-bahcesi-logo'],
  og: ['og-logo', 'og_logo'],
  altai: ['altai-logo', 'altai_logo'],
  cota: ['cota-logo', 'cota_logo'],
  harp: ['harp-logo', 'harp_logo'],
};

export interface KenesAsset {
  /** Bilinen anahtar veya `extra:<ad>` */
  key: string;
  /** Diskteki orijinal dosya adı */
  fileName: string;
  /** Discord'a yüklenecek güvenli (ASCII) ek adı */
  attachmentName: string;
  filePath: string;
  /** Embed içinde kullanılacak `attachment://...` adresi */
  url: string;
}

const TR_MAP: Record<string, string> = { ş: 's', ç: 'c', ğ: 'g', ı: 'i', İ: 'i', ö: 'o', ü: 'u', Ş: 's', Ç: 'c', Ğ: 'g', Ö: 'o', Ü: 'u' };

/** Türkçe karakterleri sadeleştirip Discord için güvenli dosya adı üretir. */
export function sanitizeFileName(name: string): string {
  const ext = path.extname(name).toLowerCase();
  const base = path
    .basename(name, path.extname(name))
    .replace(/[şçğıİöüŞÇĞÖÜ]/g, (c) => TR_MAP[c] ?? c)
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '');
  return `${base || 'gorsel'}${ext}`;
}

function normalizedBase(fileName: string): string {
  const safe = sanitizeFileName(fileName);
  return safe.slice(0, safe.length - path.extname(safe).length);
}

function extRank(fileName: string): number {
  const idx = (SUPPORTED_EXTENSIONS as readonly string[]).indexOf(path.extname(fileName).toLowerCase());
  return idx === -1 ? 99 : idx;
}

/** assets/ klasöründeki tüm desteklenen görselleri listeler. */
export function scanAssetFiles(): string[] {
  try {
    if (!fs.existsSync(ASSETS_DIR)) return [];
    return fs
      .readdirSync(ASSETS_DIR, { withFileTypes: true })
      .filter((d) => d.isFile() && (SUPPORTED_EXTENSIONS as readonly string[]).includes(path.extname(d.name).toLowerCase()))
      .map((d) => d.name)
      .sort((a, b) => extRank(a) - extRank(b) || a.localeCompare(b));
  } catch (err) {
    log.warn('assets/ klasörü okunamadı, görselsiz devam ediliyor.', err);
    return [];
  }
}

function toAsset(key: string, fileName: string): KenesAsset {
  const attachmentName = sanitizeFileName(fileName);
  return {
    key,
    fileName,
    attachmentName,
    filePath: path.join(ASSETS_DIR, fileName),
    url: `attachment://${attachmentName}`,
  };
}

function matchKnownKey(fileName: string): KnownAssetKey | null {
  const base = normalizedBase(fileName);
  for (const [key, patterns] of Object.entries(KNOWN_PATTERNS) as [KnownAssetKey, string[]][]) {
    if (patterns.includes(base)) return key;
  }
  return null;
}

/** Bilinen bir görseli döndürür; yoksa `null`. */
export function getAsset(key: KnownAssetKey): KenesAsset | null {
  const files = scanAssetFiles();
  // Önce birebir öncelikli desen sırasına göre ara (örn. "kenes-logo" > "logo").
  for (const pattern of KNOWN_PATTERNS[key]) {
    const hit = files.find((f) => normalizedBase(f) === pattern);
    if (hit) return toAsset(key, hit);
  }
  return null;
}

/** Bilinen anahtarlarla eşleşmeyen diğer tüm görseller (otomatik algılama). */
export function getExtraAssets(): KenesAsset[] {
  return scanAssetFiles()
    .filter((f) => matchKnownKey(f) === null)
    .map((f) => toAsset(`extra:${normalizedBase(f)}`, f));
}

/**
 * Klasörde gerçekten bulunan bir dosyayı dosya adıyla döndürür (path traversal'a
 * karşı yalnızca `scanAssetFiles()` listesindeki birebir eşleşmeleri kabul eder).
 */
export function getAssetByFileName(fileName: string): KenesAsset | null {
  const hit = scanAssetFiles().find((f) => f === fileName);
  if (!hit) return null;
  const known = matchKnownKey(hit);
  return toAsset(known ?? `extra:${normalizedBase(hit)}`, hit);
}

/** Tüm görsellerin özetini döndürür (açılış logu ve README teşhisi için). */
export function describeAssets(): { known: Partial<Record<KnownAssetKey, string>>; extras: string[] } {
  const known: Partial<Record<KnownAssetKey, string>> = {};
  for (const key of Object.keys(KNOWN_PATTERNS) as KnownAssetKey[]) {
    const asset = getAsset(key);
    if (asset) known[key] = asset.fileName;
  }
  return { known, extras: getExtraAssets().map((a) => a.fileName) };
}

export function ensureAssetsDir(): void {
  try {
    if (!fs.existsSync(ASSETS_DIR)) fs.mkdirSync(ASSETS_DIR, { recursive: true });
  } catch (err) {
    log.warn('assets/ klasörü oluşturulamadı.', err);
  }
}

/**
 * Bir mesaj için gereken ekleri toplar; aynı dosya iki kez eklenmez.
 *
 * ```ts
 * const bundle = new AssetBundle();
 * embed.setThumbnail(bundle.use('kenesLogo'));
 * await channel.send({ embeds: [embed], files: bundle.files });
 * ```
 */
export class AssetBundle {
  private readonly attachments = new Map<string, AttachmentBuilder>();

  /** Bilinen görseli ekler ve `attachment://` adresini döndürür; görsel yoksa `null`. */
  use(key: KnownAssetKey): string | null {
    const asset = getAsset(key);
    if (!asset) return null;
    if (!this.attachments.has(asset.attachmentName)) {
      this.attachments.set(asset.attachmentName, new AttachmentBuilder(asset.filePath, { name: asset.attachmentName }));
    }
    return asset.url;
  }

  /** Yerel bir asset nesnesini ekler. */
  useAsset(asset: KenesAsset): string {
    if (!this.attachments.has(asset.attachmentName)) {
      this.attachments.set(asset.attachmentName, new AttachmentBuilder(asset.filePath, { name: asset.attachmentName }));
    }
    return asset.url;
  }

  /**
   * Uzak bir görseli (örn. kullanıcının yüklediği Discord eki) yeniden yükler.
   * Discord CDN bağlantılarının süresi dolduğu için görsel her zaman mesaja
   * gömülü olarak tekrar yüklenir.
   */
  useRemote(url: string, originalName: string, prefix = 'gorsel'): string {
    let name = `${prefix}-${sanitizeFileName(originalName)}`;
    if (!path.extname(name)) name += '.png';
    let unique = name;
    let i = 1;
    while (this.attachments.has(unique)) unique = name.replace(/(\.[^.]+)$/, `-${i++}$1`);
    this.attachments.set(unique, new AttachmentBuilder(url, { name: unique }));
    return `attachment://${unique}`;
  }

  /**
   * Uzak bir videoyu (.mp4 / .mov / .webm) doğrudan mesaj eki olarak paketler
   * (embed'e bağlanmadığı için Discord kanal içinde oynatılabilir video gösterir).
   */
  useRemoteVideo(url: string, originalName: string, prefix = 'video'): string {
    const ext = path.extname(originalName).toLowerCase();
    const safeExt = (SUPPORTED_VIDEO_EXTENSIONS as readonly string[]).includes(ext) ? ext : '.mp4';
    const stem = sanitizeFileName(originalName).replace(/\.[^.]+$/, '');
    const baseName = `${prefix}-${stem || 'klip'}${safeExt}`;
    let unique = baseName;
    let i = 1;
    while (this.attachments.has(unique)) unique = baseName.replace(/(\.[^.]+)$/, `-${i++}$1`);
    this.attachments.set(unique, new AttachmentBuilder(url, { name: unique }));
    return unique;
  }

  /** Mesajdaki ad karşılığını döndürür (`attachment://x.png` → `x.png`). */
  static nameOf(url: string | null): string | null {
    return url?.startsWith('attachment://') ? url.slice('attachment://'.length) : null;
  }

  get files(): AttachmentBuilder[] {
    return [...this.attachments.values()];
  }
}

/** Slash komutundan gelen ekin geçerli bir görsel olup olmadığını denetler. */
export function isImageAttachment(attachment: Attachment | null | undefined): attachment is Attachment {
  if (!attachment) return false;
  if (attachment.contentType?.startsWith('image/')) return true;
  return (SUPPORTED_EXTENSIONS as readonly string[]).includes(path.extname(attachment.name).toLowerCase());
}

/** Slash komutundan gelen ekin desteklenen video (.mp4 / .mov / .webm) olup olmadığını denetler. */
export function isVideoAttachment(attachment: Attachment | null | undefined): attachment is Attachment {
  if (!attachment) return false;
  const ext = path.extname(attachment.name).toLowerCase();
  if ((SUPPORTED_VIDEO_EXTENSIONS as readonly string[]).includes(ext)) return true;
  const mime = attachment.contentType?.split(';')[0]?.trim().toLowerCase();
  return Boolean(mime && SUPPORTED_VIDEO_MIMES.has(mime));
}

/** Sunucunun Boost seviyesine göre Discord bot dosya yükleme boyut sınırı. */
export function maxUploadBytesForGuild(guild: Guild): { bytes: number; label: string } {
  if (guild.premiumTier === GuildPremiumTier.Tier3) return { bytes: 100 * 1024 * 1024, label: '100 MB' };
  if (guild.premiumTier === GuildPremiumTier.Tier2) return { bytes: 50 * 1024 * 1024, label: '50 MB' };
  return { bytes: 10 * 1024 * 1024, label: '10 MB' };
}

/** Discord'un standart görsel yükleme sınırı (10 MB). */
export const MAX_IMAGE_BYTES = 10 * 1024 * 1024;
