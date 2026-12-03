import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { COLORS } from '../config/kenesData';
import {
  AssetBundle,
  getAssetByFileName,
  isImageAttachment,
  isVideoAttachment,
  MAX_IMAGE_BYTES,
  maxUploadBytesForGuild,
} from '../utils/assetLoader';
import { kenesEmbed, multiline } from '../utils/embeds';
import { getTextChannel } from '../utils/guildResolver';
import type { SlashCommand } from './types';

export const yarligYayinlaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('yarlig-yayinla')
    .setDescription('Yarlıg (resmî duyuru) veya etkinlik duyurusu yayınlar (görsel & video destekli).')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) =>
      o
        .setName('kanal')
        .setDescription('Duyurunun yayınlanacağı kanal')
        .setRequired(true)
        .addChoices(
          { name: '📯 Yarlıg ve Duyurular', value: 'duyuru' },
          { name: '🗓️ Etkinlik ve Toy Takvimi', value: 'takvim' },
        ),
    )
    .addStringOption((o) => o.setName('baslik').setDescription('Duyuru başlığı').setRequired(true).setMaxLength(200))
    .addStringOption((o) =>
      o.setName('aciklama').setDescription('Duyuru metni (satır atlamak için \\n yazın)').setRequired(true).setMaxLength(4000),
    )
    .addAttachmentOption((o) => o.setName('gorsel').setDescription('İsteğe bağlı özel afiş görseli (PNG/JPG/WEBP)').setRequired(false))
    .addAttachmentOption((o) => o.setName('video').setDescription('İsteğe bağlı duyuru videosu (.mp4 / .mov / .webm)').setRequired(false))
    .addStringOption((o) =>
      o.setName('yerel_gorsel').setDescription('İsteğe bağlı: assets/ klasöründen görsel seçin').setAutocomplete(true).setRequired(false),
    )
    .addBooleanOption((o) => o.setName('herkesi_etiketle').setDescription('@everyone etiketi atılsın mı?').setRequired(false)),
  policy: { access: 'baskan', commandRoomOnly: true },

  async execute(interaction) {
    const image = interaction.options.getAttachment('gorsel');
    const video = interaction.options.getAttachment('video');
    const limit = maxUploadBytesForGuild(interaction.guild);

    const errors: string[] = [];
    if (image && (!isImageAttachment(image) || image.size > MAX_IMAGE_BYTES)) {
      errors.push('• `gorsel` en fazla 10 MB boyutunda bir görsel olmalıdır.');
    }
    if (video) {
      if (!isVideoAttachment(video)) errors.push('• `video` yalnızca `.mp4`, `.mov` veya `.webm` biçiminde olabilir.');
      else if (video.size > limit.bytes) errors.push(`• \`video\` boyutu bu sunucu için Discord yükleme sınırını (${limit.label}) aşıyor.`);
    }
    if (errors.length) {
      await interaction.reply({ content: `⚠️ Lütfen düzeltin:\n${errors.join('\n')}`, flags: MessageFlags.Ephemeral });
      return;
    }

    const target = interaction.options.getString('kanal', true) as 'duyuru' | 'takvim';
    const channel = getTextChannel(interaction.guild, target);
    if (!channel) {
      await interaction.reply({ content: '❌ Hedef kanal bulunamadı. Önce `/kenes-kur` çalıştırın.', flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const bundle = new AssetBundle();
    const embed = kenesEmbed(target === 'duyuru' ? COLORS.brand : COLORS.info)
      .setTitle(`${target === 'duyuru' ? '📯 Yarlıg' : '🗓️ Etkinlik'} — ${interaction.options.getString('baslik', true)}`)
      .setDescription(multiline(interaction.options.getString('aciklama', true)))
      .setAuthor({ name: interaction.member.displayName, iconURL: interaction.member.displayAvatarURL() });

    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);
    const localName = interaction.options.getString('yerel_gorsel');
    if (image) {
      embed.setImage(bundle.useRemote(image.url, image.name, 'afis'));
    } else if (localName) {
      const local = getAssetByFileName(localName);
      if (local) embed.setImage(bundle.useAsset(local));
    } else if (!video) {
      const banner = bundle.use('banner');
      if (banner) embed.setImage(banner);
    }

    if (video) bundle.useRemoteVideo(video.url, video.name, 'duyuru-video');

    const pingEveryone = interaction.options.getBoolean('herkesi_etiketle') ?? false;
    try {
      const message = await channel.send({
        content: pingEveryone ? '@everyone' : undefined,
        embeds: [embed],
        files: bundle.files,
        allowedMentions: { parse: pingEveryone ? ['everyone'] : [] },
      });
      await interaction.editReply(`✅ Duyuru yayınlandı: ${message.url}`);
    } catch {
      await interaction.editReply('❌ Duyuru gönderilemedi (kanal izinlerini veya dosya boyutunu kontrol edin).');
    }
  },
};
