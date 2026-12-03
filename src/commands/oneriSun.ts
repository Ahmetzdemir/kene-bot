import { InteractionContextType, MessageFlags, SlashCommandBuilder } from 'discord.js';
import { COMMAND_ACCESS, PROPOSAL_CATEGORIES, type ProposalCategory } from '../config/kenesData';
import { submitProposal } from '../services/proposalService';
import { isImageAttachment, MAX_IMAGE_BYTES } from '../utils/assetLoader';
import { multiline } from '../utils/embeds';
import { ensureRoles } from '../utils/permissions';
import type { SlashCommand } from './types';

export const oneriSunCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('oneri-sun')
    .setDescription('Kurucu Sunucular Heyeti\'ne 5/5 tam oy birliği gerektiren bir öneri sunar.')
    .setContexts(InteractionContextType.Guild)
    .addStringOption((o) => o.setName('baslik').setDescription('Önerinin başlığı').setRequired(true).setMaxLength(200))
    .addStringOption((o) =>
      o.setName('aciklama').setDescription('Önerinin ayrıntısı (satır atlamak için \\n yazın)').setRequired(true).setMaxLength(3500),
    )
    .addStringOption((o) =>
      o
        .setName('tur')
        .setDescription('Öneri türü')
        .setRequired(true)
        .addChoices(...PROPOSAL_CATEGORIES.map((c) => ({ name: c.label, value: c.value }))),
    )
    .addAttachmentOption((o) => o.setName('gorsel').setDescription('İsteğe bağlı afiş / görsel').setRequired(false))
    .addStringOption((o) =>
      o.setName('yerel_gorsel').setDescription('İsteğe bağlı: assets/ klasöründen görsel seçin').setAutocomplete(true).setRequired(false),
    ),

  async execute(interaction) {
    if (!(await ensureRoles(interaction, interaction.member, COMMAND_ACCESS.proposal))) return;

    const image = interaction.options.getAttachment('gorsel');
    if (image && (!isImageAttachment(image) || image.size > MAX_IMAGE_BYTES)) {
      await interaction.reply({ content: '⚠️ `gorsel` en fazla 10 MB boyutunda bir PNG/JPG/WEBP/GIF olmalıdır.', flags: MessageFlags.Ephemeral });
      return;
    }

    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const result = await submitProposal({
      guild: interaction.guild,
      author: interaction.member,
      title: interaction.options.getString('baslik', true),
      description: multiline(interaction.options.getString('aciklama', true)),
      category: interaction.options.getString('tur', true) as ProposalCategory,
      image,
      localAssetName: interaction.options.getString('yerel_gorsel'),
    });
    await interaction.editReply(
      result.ok ? `✅ Öneri #${result.id} Heyet sandığına sunuldu: ${result.url}` : `❌ ${result.error}`,
    );
  },
};
