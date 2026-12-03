/**
 * Ortak Ban yayınlama ve sorgulama servisi.
 */
import type { Attachment, Guild, GuildMember } from 'discord.js';
import { COLORS } from '../config/kenesData';
import { banRepository, type BanRecord } from '../database/banRepository';
import { AssetBundle } from '../utils/assetLoader';
import { discordTime, kenesEmbed, truncate } from '../utils/embeds';
import { getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';

const log = createLogger('ban');

export const STEAM_ID64_REGEX = /^7656119\d{10}$/;

export function isValidSteamId64(value: string): boolean {
  return STEAM_ID64_REGEX.test(value);
}

export function isValidHttpUrl(value: string): boolean {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:';
  } catch {
    return false;
  }
}

export const steamProfileUrl = (id: string) => `https://steamcommunity.com/profiles/${id}`;

export async function publishBan(params: {
  guild: Guild;
  publisher: GuildMember;
  playerName: string;
  steamId64: string;
  reason: string;
  evidenceUrl: string;
  evidenceImage: Attachment | null;
  evidenceVideo?: Attachment | null;
}): Promise<{ ok: true; record: BanRecord; url: string } | { ok: false; error: string }> {
  const { guild } = params;
  const existing = banRepository.findBySteamId(guild.id, params.steamId64);
  if (existing) {
    return { ok: false, error: `ℹ️ Bu SteamID64 zaten ortak ban listesinde (#${existing.id} — ${existing.player_name}).` };
  }
  const channel = getTextChannel(guild, 'banListesi');
  if (!channel) return { ok: false, error: '`#halka-acik-ban-listesi` kanalı bulunamadı. Önce `/kenes-kur` çalıştırın.' };

  const bundle = new AssetBundle();
  const imageUrl = params.evidenceImage ? bundle.useRemote(params.evidenceImage.url, params.evidenceImage.name, 'kanit') : null;
  const videoName = params.evidenceVideo
    ? bundle.useRemoteVideo(params.evidenceVideo.url, params.evidenceVideo.name, 'kanit-video')
    : null;

  const record = banRepository.create({
    guildId: guild.id,
    playerName: params.playerName,
    steamId64: params.steamId64,
    reason: params.reason,
    evidenceUrl: params.evidenceUrl,
    evidenceImage: AssetBundle.nameOf(imageUrl),
    evidenceVideo: videoName,
    publishedBy: params.publisher.id,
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
      { name: '🛡️ Yayınlayan', value: `<@${record.published_by}>`, inline: true },
      { name: '📅 Tarih', value: discordTime(record.created_at), inline: true },
    );
  if (videoName) embed.addFields({ name: '🎬 Kanıt Videosu', value: `Mesaj ekinde paylaşıldı (\`${videoName}\`)`, inline: true });
  const logo = bundle.use('kenesLogo');
  if (logo) embed.setThumbnail(logo);
  if (imageUrl) embed.setImage(imageUrl);

  try {
    const message = await channel.send({ embeds: [embed], files: bundle.files, allowedMentions: { parse: [] } });
    banRepository.attachMessage(record.id, channel.id, message.id);

    const logChannel = getTextChannel(guild, 'banLog');
    await logChannel
      ?.send({
        embeds: [
          kenesEmbed(COLORS.neutral)
            .setTitle(`🧾 Ortak ban yayınlandı — #${record.id}`)
            .setDescription(
              `**${record.player_name}** (\`${record.steam_id64}\`)\nYayınlayan: ${params.publisher} • [Karta git](${message.url})`,
            ),
        ],
        allowedMentions: { parse: [] },
      })
      .catch((err) => log.warn('Ban log gönderilemedi', err));

    return { ok: true, record, url: message.url };
  } catch (err) {
    banRepository.delete(record.id);
    log.error('Ban kartı gönderilemedi', err);
    return { ok: false, error: 'Ban kartı gönderilemedi (kanal izinlerini veya kanıt görselini/videosunu kontrol edin).' };
  }
}

export function buildBanQueryEmbed(query: string, results: BanRecord[]) {
  const bundle = new AssetBundle();
  const embed = kenesEmbed(results.length ? COLORS.danger : COLORS.success).setTitle('🔎 Ortak Ban Sorgusu');
  if (results.length === 0) {
    embed.setDescription(`\`${truncate(query, 100)}\` için ortak ban listesinde kayıt **bulunamadı**. ✅`);
  } else {
    embed.setDescription(`\`${truncate(query, 100)}\` için **${results.length}** kayıt bulundu:`);
    for (const r of results.slice(0, 10)) {
      embed.addFields({
        name: `#${r.id} • ${truncate(r.player_name, 200)}`,
        value: [
          `🆔 \`${r.steam_id64}\` • [Steam](${steamProfileUrl(r.steam_id64)})`,
          `📄 ${truncate(r.reason, 300)}`,
          `🎞️ [Kanıt](${r.evidence_url}) • 📅 ${discordTime(r.created_at, 'D')}`,
        ].join('\n'),
      });
    }
  }
  const logo = bundle.use('kenesLogo');
  if (logo) embed.setThumbnail(logo);
  return { embeds: [embed], files: bundle.files };
}
