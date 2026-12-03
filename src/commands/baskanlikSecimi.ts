import { InteractionContextType, MessageFlags, SlashCommandBuilder, type GuildMember } from 'discord.js';
import { COMMAND_ACCESS } from '../config/kenesData';
import { finalizeElection, startElection } from '../services/electionService';
import { ensureRoles } from '../utils/permissions';
import type { SlashCommand } from './types';

const CANDIDATE_OPTIONS = ['aday1', 'aday2', 'aday3', 'aday4', 'aday5'] as const;

const builder = new SlashCommandBuilder()
  .setName('baskanlik-secimi')
  .setDescription('Keneş Başkanlığı seçimi (4/5 = %80 onay şartı).')
  .setContexts(InteractionContextType.Guild)
  .addSubcommand((sc) => {
    sc.setName('baslat').setDescription('Başkanlık seçim sandığını açar.');
    CANDIDATE_OPTIONS.forEach((name, i) =>
      sc.addUserOption((o) => o.setName(name).setDescription(`${i + 1}. aday`).setRequired(i === 0)),
    );
    return sc
      .addStringOption((o) => o.setName('baslik').setDescription('Seçim başlığı (örn. 2027 Dönemi)').setMaxLength(150))
      .addIntegerOption((o) =>
        o
          .setName('secmen_sayisi')
          .setDescription('Oy hakkı olan temsilci sayısı (boşsa rollerden otomatik hesaplanır)')
          .setMinValue(1)
          .setMaxValue(500),
      );
  })
  .addSubcommand((sc) =>
    sc
      .setName('sonuclandir')
      .setDescription('Açık seçimi kapatır ve sonucu ilan eder.')
      .addIntegerOption((o) => o.setName('secim_id').setDescription('Seçim numarası').setRequired(true).setMinValue(1)),
  );

export const baskanlikSecimiCommand: SlashCommand = {
  data: builder,

  async execute(interaction) {
    if (!(await ensureRoles(interaction, interaction.member, COMMAND_ACCESS.election))) return;
    const sub = interaction.options.getSubcommand(true);
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });

    if (sub === 'sonuclandir') {
      const res = await finalizeElection(interaction.guild, interaction.options.getInteger('secim_id', true));
      await interaction.editReply(res.message);
      return;
    }

    const candidates = new Map<string, GuildMember>();
    for (const name of CANDIDATE_OPTIONS) {
      const member = interaction.options.getMember(name);
      if (member && !member.user.bot) candidates.set(member.id, member);
    }
    if (candidates.size === 0) {
      await interaction.editReply('⚠️ En az bir geçerli (bot olmayan, sunucuda bulunan) aday seçmelisiniz.');
      return;
    }

    const result = await startElection({
      guild: interaction.guild,
      creator: interaction.member,
      title: interaction.options.getString('baslik') ?? 'Keneş Başkanlığı Seçimi',
      candidates: [...candidates.values()],
      eligibleOverride: interaction.options.getInteger('secmen_sayisi'),
    });
    await interaction.editReply(
      result.ok
        ? `✅ Seçim #${result.election.id} başlatıldı (gereken oy: ${result.election.threshold}/${result.election.eligible_count}): ${result.url}`
        : `❌ ${result.error}`,
    );
  },
};
