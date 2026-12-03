/**
 * /oneri-sun — 5/5 Mutlak Oy Birliği ve Tek Veto Durdurma Kuralı.
 * customId: oneri:approve:<id> | oneri:veto:<id> (modal açar) | modal: oneri:vetoModal:<id>
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  ModalBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Attachment,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
  type ModalSubmitInteraction,
} from 'discord.js';
import {
  COLORS,
  DECISION_RULES,
  FOUNDER_SERVERS,
  PROPOSAL_CATEGORIES,
  type ProposalCategory,
} from '../config/kenesData';
import {
  proposalRepository,
  type ProposalRecord,
  type ProposalVoteRecord,
  type VoteValue,
} from '../database/proposalRepository';
import { AssetBundle, getAssetByFileName } from '../utils/assetLoader';
import { discordTime, kenesEmbed, truncate } from '../utils/embeds';
import { getRole, getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { COMMAND_ACCESS } from '../config/kenesData';
import { founderServersOf, hasAnyRole, roleNames } from '../utils/permissions';

const log = createLogger('proposal');

const categoryLabel = (c: ProposalCategory) => PROPOSAL_CATEGORIES.find((p) => p.value === c)?.label ?? c;

const STATUS_VIEW = {
  pending: { color: COLORS.warning, label: '⏳ Oylamada — Heyet\'in tamgası bekleniyor' },
  approved: { color: COLORS.success, label: '✅ KABUL EDİLDİ — 5/5 tam oy birliği sağlandı' },
  vetoed: { color: COLORS.danger, label: '⛔ VETO EDİLDİ — Karar kilitlendi ve reddedildi' },
} as const;

/** Öneri kartını (embed + butonlar) mevcut duruma göre üretir. */
export function renderProposal(proposal: ProposalRecord, votes: ProposalVoteRecord[]) {
  const view = STATUS_VIEW[proposal.status];
  const approvals = votes.filter((v) => v.vote === 'approve').length;
  const required = DECISION_RULES.unanimityRequired;

  const voteLines = FOUNDER_SERVERS.map((f) => {
    const v = votes.find((x) => x.founder_key === f.key);
    if (!v) return `⏳ \`${f.tag}\` ${f.name} — *bekleniyor*`;
    if (v.vote === 'approve') return `✅ \`${f.tag}\` ${f.name} — Tamga bastı (<@${v.voter_id}>)`;
    return `⛔ \`${f.tag}\` ${f.name} — **VETO** (<@${v.voter_id}>)${v.note ? `\n> ${truncate(v.note, 300)}` : ''}`;
  });

  const embed = kenesEmbed(view.color)
    .setTitle(`🗳️ Öneri #${proposal.id}: ${truncate(proposal.title, 200)}`)
    .setDescription(truncate(proposal.description, 3500))
    .addFields(
      { name: 'Tür', value: categoryLabel(proposal.category), inline: true },
      { name: 'Öneren', value: `<@${proposal.author_id}>`, inline: true },
      { name: 'Tamga (Onay)', value: `**${approvals}/${required}**`, inline: true },
      { name: 'Durum', value: view.label },
      { name: 'Kurucu Sunucular Heyeti Oyları', value: voteLines.join('\n') },
      {
        name: 'Kural',
        value: `Kabul için **${required}/${required} tam oy birliği** gerekir. Kurucu sunucu yöneticilerinden **biri dahi veto ederse** öneri anında kilitlenir.`,
      },
    );
  if (proposal.resolved_at) embed.addFields({ name: 'Sonuçlanma', value: discordTime(proposal.resolved_at), inline: true });
  if (proposal.logo_name) embed.setThumbnail(`attachment://${proposal.logo_name}`);
  if (proposal.image_name) embed.setImage(`attachment://${proposal.image_name}`);

  const locked = proposal.status !== 'pending';
  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`oneri:approve:${proposal.id}`)
      .setLabel('Tamga Bas (Onayla)')
      .setEmoji('✅')
      .setStyle(ButtonStyle.Success)
      .setDisabled(locked),
    new ButtonBuilder()
      .setCustomId(`oneri:veto:${proposal.id}`)
      .setLabel('Veto Et (Red)')
      .setEmoji('⛔')
      .setStyle(ButtonStyle.Danger)
      .setDisabled(locked),
  );
  return { embeds: [embed], components: [row] };
}

/** Öneriyi #5-5-karar-ve-veto-sandigi kanalına gönderir. */
export async function submitProposal(params: {
  guild: Guild;
  author: GuildMember;
  title: string;
  description: string;
  category: ProposalCategory;
  image: Attachment | null;
  localAssetName?: string | null;
}): Promise<{ ok: true; url: string; id: number } | { ok: false; error: string }> {
  const channel = getTextChannel(params.guild, 'vetoSandigi');
  if (!channel) return { ok: false, error: '`#5-5-karar-ve-veto-sandigi` kanalı bulunamadı. Önce `/kenes-kur` çalıştırın.' };

  const bundle = new AssetBundle();
  const logoName = AssetBundle.nameOf(bundle.use('kenesLogo'));
  let imageName: string | null = null;
  if (params.image) {
    imageName = AssetBundle.nameOf(bundle.useRemote(params.image.url, params.image.name, 'oneri'));
  } else if (params.localAssetName) {
    const local = getAssetByFileName(params.localAssetName);
    if (local) imageName = AssetBundle.nameOf(bundle.useAsset(local));
  }

  const proposal = proposalRepository.create({
    guildId: params.guild.id,
    title: params.title,
    description: params.description,
    category: params.category,
    authorId: params.author.id,
    logoName,
    imageName,
  });

  try {
    const heyetRole = getRole(params.guild, 'kurucuYonetici');
    const message = await channel.send({
      content: heyetRole ? `${heyetRole} — yeni öneri tamganızı bekliyor.` : undefined,
      ...renderProposal(proposal, []),
      files: bundle.files,
      allowedMentions: { roles: heyetRole ? [heyetRole.id] : [] },
    });
    proposalRepository.attachMessage(proposal.id, channel.id, message.id);
    return { ok: true, url: message.url, id: proposal.id };
  } catch (err) {
    proposalRepository.delete(proposal.id);
    log.error('Öneri gönderilemedi', err);
    return { ok: false, error: 'Öneri sandığa gönderilemedi (kanal izinlerini kontrol edin).' };
  }
}

/** Oy verenin hangi kurucu sunucu adına oy kullandığını doğrular. */
function resolveVoter(member: GuildMember): { ok: true; founderKey: (typeof FOUNDER_SERVERS)[number]['key'] } | { ok: false; error: string } {
  if (!hasAnyRole(member, COMMAND_ACCESS.proposalVote)) {
    return { ok: false, error: `⛔ Yalnızca ${roleNames(COMMAND_ACCESS.proposalVote)} rolüne sahip baş yöneticiler oy kullanabilir.` };
  }
  const servers = founderServersOf(member);
  if (servers.length === 0) {
    return { ok: false, error: '⚠️ Hangi kurucu sunucuyu temsil ettiğiniz belirlenemedi. Size bir kurucu sunucu etiket rolü (örn. `[ÇB] Çay Bahçesi`) verilmelidir.' };
  }
  if (servers.length > 1) {
    return { ok: false, error: `⚠️ Birden fazla kurucu sunucu etiketiniz var (${servers.map((s) => s.tag).join(', ')}). Oylamada her yönetici yalnızca **bir** sunucuyu temsil edebilir.` };
  }
  return { ok: true, founderKey: servers[0]!.key };
}

async function applyVote(
  interaction: ButtonInteraction<'cached'> | ModalSubmitInteraction<'cached'>,
  proposalId: number,
  vote: VoteValue,
  note: string | null,
): Promise<void> {
  const voter = resolveVoter(interaction.member);
  if (!voter.ok) {
    await interaction.reply({ content: voter.error, flags: MessageFlags.Ephemeral });
    return;
  }

  const result = proposalRepository.castVote(proposalId, voter.founderKey, interaction.user.id, vote, note);
  if (!result.ok) {
    const messages: Record<typeof result.reason, string> = {
      not_found: '⚠️ Öneri kaydı bulunamadı.',
      closed: '🔒 Bu öneri sonuçlanmış; artık oy kullanılamaz.',
      duplicate: 'ℹ️ Bu öneri için oyunuzu zaten kullandınız.',
      already_by_server: `ℹ️ Sunucunuz adına <@${result.existing?.voter_id}> zaten aynı oyu kullandı.`,
    };
    await interaction.reply({ content: messages[result.reason], flags: MessageFlags.Ephemeral });
    return;
  }

  const view = renderProposal(result.proposal, result.votes);
  if (interaction.isButton() || (interaction.isModalSubmit() && interaction.isFromMessage())) {
    await interaction.update(view);
  } else {
    await interaction.deferReply({ flags: MessageFlags.Ephemeral });
    const channel = result.proposal.channel_id ? interaction.guild.channels.cache.get(result.proposal.channel_id) : null;
    if (channel?.isTextBased() && result.proposal.message_id) {
      const msg = await channel.messages.fetch(result.proposal.message_id).catch(() => null);
      await msg?.edit(view);
    }
    await interaction.editReply('Oyunuz işlendi.');
  }

  if (result.transitioned === 'approved') await publishApproved(interaction.guild, result.proposal, interaction);
  if (result.transitioned === 'vetoed') {
    await interaction.followUp({
      content: `⛔ Öneri #${proposalId} veto edildi ve kilitlendi (Tek Veto Durdurma Kuralı).`,
      flags: MessageFlags.Ephemeral,
    });
  } else if (!result.transitioned) {
    await interaction.followUp({ content: '✅ Tamganız basıldı. Teşekkürler!', flags: MessageFlags.Ephemeral });
  }
}

/** 5/5 kabul edilen öneriyi #yarlig-ve-duyurular kanalına Yarlıg olarak yayınlar. */
async function publishApproved(
  guild: Guild,
  proposal: ProposalRecord,
  interaction: ButtonInteraction<'cached'> | ModalSubmitInteraction<'cached'>,
): Promise<void> {
  const channel = getTextChannel(guild, 'duyuru');
  if (!channel) {
    await interaction.followUp({ content: '⚠️ Karar kabul edildi ancak duyuru kanalı bulunamadı.', flags: MessageFlags.Ephemeral });
    return;
  }
  try {
    const bundle = new AssetBundle();
    const embed = kenesEmbed(COLORS.success)
      .setTitle(`📯 Yarlıg (Resmî Duyuru) — ${truncate(proposal.title, 200)}`)
      .setDescription(truncate(proposal.description, 3800))
      .addFields(
        { name: 'Tür', value: categoryLabel(proposal.category), inline: true },
        { name: 'Karar No', value: `#${proposal.id}`, inline: true },
        { name: 'Oylama', value: `✅ ${DECISION_RULES.unanimityRequired}/${DECISION_RULES.unanimityRequired} tam oy birliği`, inline: true },
        { name: 'Kurucu Sunucular Heyeti', value: FOUNDER_SERVERS.map((f) => `\`${f.tag}\``).join(' • ') },
      );
    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);

    // Öneri görselini, oylama mesajındaki güncel (süresi dolmamış) ek adresinden yeniden yükle.
    if (proposal.image_name && proposal.channel_id && proposal.message_id) {
      const source = guild.channels.cache.get(proposal.channel_id);
      if (source?.isTextBased()) {
        const msg = await source.messages.fetch(proposal.message_id).catch(() => null);
        const att = msg?.attachments.find((a) => a.name === proposal.image_name);
        if (att) embed.setImage(bundle.useRemote(att.url, att.name, 'karar'));
      }
    } else {
      const banner = bundle.use('banner');
      if (banner) embed.setImage(banner);
    }

    const announcement = await channel.send({ embeds: [embed], files: bundle.files });
    proposalRepository.setAnnouncement(proposal.id, announcement.id);
    await interaction.followUp({
      content: `🎉 5/5 tam oy birliği sağlandı! Karar yayınlandı: ${announcement.url}`,
      flags: MessageFlags.Ephemeral,
    });
  } catch (err) {
    log.error(`Öneri #${proposal.id} duyurulamadı`, err);
    await interaction.followUp({ content: '⚠️ Karar kabul edildi ancak duyuru gönderilemedi.', flags: MessageFlags.Ephemeral });
  }
}

/* ------------------------------------------------------------------ */
/* Etkileşim işleyicileri                                              */
/* ------------------------------------------------------------------ */

export async function handleProposalButton(interaction: ButtonInteraction<'cached'>, action: string, id: number): Promise<void> {
  if (action === 'approve') return applyVote(interaction, id, 'approve', null);
  if (action === 'veto') {
    const voter = resolveVoter(interaction.member);
    if (!voter.ok) {
      await interaction.reply({ content: voter.error, flags: MessageFlags.Ephemeral });
      return;
    }
    const proposal = proposalRepository.get(id);
    if (!proposal || proposal.status !== 'pending') {
      await interaction.reply({ content: '🔒 Bu öneri sonuçlanmış; artık oy kullanılamaz.', flags: MessageFlags.Ephemeral });
      return;
    }
    // Veto geri alınamaz olduğu için gerekçe isteyen bir onay penceresi açılır.
    const modal = new ModalBuilder()
      .setCustomId(`oneri:vetoModal:${id}`)
      .setTitle(`Öneri #${id} — Veto Onayı`)
      .addComponents(
        new ActionRowBuilder<TextInputBuilder>().addComponents(
          new TextInputBuilder()
            .setCustomId('gerekce')
            .setLabel('Veto gerekçesi (Heyet kayıtlarına işlenir)')
            .setStyle(TextInputStyle.Paragraph)
            .setPlaceholder('Bu öneriyi neden veto ediyorsunuz? Veto kesindir ve öneriyi anında kilitler.')
            .setMinLength(5)
            .setMaxLength(500)
            .setRequired(true),
        ),
      );
    await interaction.showModal(modal);
  }
}

export async function handleProposalModal(interaction: ModalSubmitInteraction<'cached'>, action: string, id: number): Promise<void> {
  if (action !== 'vetoModal') return;
  const note = interaction.fields.getTextInputValue('gerekce').trim();
  await applyVote(interaction, id, 'veto', note);
}
