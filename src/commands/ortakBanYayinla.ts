import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { isValidHttpUrl, isValidSteamId64, publishBan } from '../services/banService';
import { isImageAttachment, isVideoAttachment, MAX_IMAGE_BYTES, maxUploadBytesForGuild } from '../utils/assetLoader';
import { multiline } from '../utils/embeds';
import type { SlashCommand } from './types';

export const ortakBanYayinlaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('ortak-ban-yayinla')
    .setDescription('5 kurucu sunucuda kalıcı banlanan oyuncuyu halka açık ban listesinde yayınlar.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('oyuncu_adi').setDescription('Oyuncunun oyun içi adı').setRequired(true).setMaxLength(64))
    .addStringOption((o) =>
      o.setName('steam_id64').setDescription('17 haneli SteamID64 (7656119...)').setRequired(true).setMinLength(17).setMaxLength(17),
    )
    .addStringOption((o) => o.setName('sebep').setDescription('Ban sebebi').setRequired(true).setMaxLength(1000))
    .addStringOption((o) => o.setName('kanit_linki').setDescription('Kanıt bağlantısı (video / görsel / belge)').setRequired(true).setMaxLength(500))
    .addAttachmentOption((o) => o.setName('kanit_gorseli').setDescription('İsteğe bağlı kanıt görseli (PNG/JPG/WEBP)').setRequired(false))
    .addAttachmentOption((o) => o.setName('video').setDescription('İsteğe bağlı kanıt videosu (.mp4 / .mov / .webm)').setRequired(false)),
  policy: { access: 'baskan', commandRoomOnly: true },

  async execute(interaction) {
    const steamId64 = interaction.options.getString('steam_id64', true).trim();
    const evidenceUrl = interaction.options.getString('kanit_linki', true).trim();
    const image = interaction.options.getAttachment('kanit_gorseli');
    const video = interaction.options.getAttachment('video');
    const limit = maxUploadBytesForGuild(interaction.guild);

    const errors: string[] = [];
    if (!isValidSteamId64(steamId64)) errors.push('• `steam_id64` geçersiz (7656119 ile başlayan 17 haneli sayı olmalı).');
    if (!isValidHttpUrl(evidenceUrl)) errors.push('• `kanit_linki` geçerli bir http(s) bağlantısı olmalı.');
    if (image && (!isImageAttachment(image) || image.size > MAX_IMAGE_BYTES)) {
      errors.push('• `kanit_gorseli` en fazla 10 MB boyutunda bir görsel olmalı.');
    }
    if (video) {
      if (!isVideoAttachment(video)) errors.push('• `video` yalnızca `.mp4`, `.mov` veya `.webm` biçiminde olabilir.');
      else if (video.size > limit.bytes) errors.push(`• \`video\` boyutu bu sunucu için Discord yükleme sınırını (${limit.label}) aşıyor.`);
    }
    if (errors.length) {
      await interaction.reply({ content: `⚠️ Lütfen düzeltin:\n${errors.join('\n')}`, flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await publishBan({
      guild: interaction.guild,
      publisher: interaction.member,
      playerName: interaction.options.getString('oyuncu_adi', true).trim(),
      steamId64,
      reason: multiline(interaction.options.getString('sebep', true).trim()),
      evidenceUrl,
      evidenceImage: image,
      evidenceVideo: video,
    });
    await interaction.editReply(result.ok ? `✅ Ortak ban #${result.record.id} yayınlandı: ${result.url}` : `❌ ${result.error}`);
  },
};
