import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { COLORS, COMMAND_ACCESS } from '../config/kenesData';
import { AssetBundle, getAssetByFileName, isImageAttachment, MAX_IMAGE_BYTES } from '../utils/assetLoader';
import { kenesEmbed, multiline } from '../utils/embeds';
import { getTextChannel } from '../utils/guildResolver';
import { ensureRoles } from '../utils/permissions';
import type { SlashCommand } from './types';

export const yarligYayinlaCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('yarlig-yayinla')
    .setDescription('Yarlıg (resmî duyuru) veya etkinlik duyurusu yayınlar.')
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
    .addAttachmentOption((o) => o.setName('gorsel').setDescription('İsteğe bağlı özel afiş görseli').setRequired(false))
    .addStringOption((o) =>
      o.setName('yerel_gorsel').setDescription('İsteğe bağlı: assets/ klasöründen görsel seçin').setAutocomplete(true).setRequired(false),
    )
    .addBooleanOption((o) => o.setName('herkesi_etiketle').setDescription('@everyone etiketi atılsın mı?').setRequired(false)),

  async execute(interaction) {
    if (!(await ensureRoles(interaction, interaction.member, COMMAND_ACCESS.announce))) return;

    const image = interaction.options.getAttachment('gorsel');
    if (image && (!isImageAttachment(image) || image.size > MAX_IMAGE_BYTES)) {
      await interaction.reply({ content: '⚠️ `gorsel` en fazla 10 MB boyutunda bir görsel olmalıdır.', flags: MessageFlags.Ephemeral });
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
    } else {
      const banner = bundle.use('banner');
      if (banner) embed.setImage(banner);
    }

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
      await interaction.editReply('❌ Duyuru gönderilemedi (kanal izinlerini kontrol edin).');
    }
  },
};
