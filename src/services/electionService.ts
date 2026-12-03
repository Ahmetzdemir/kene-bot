/**
 * /baskanlik-secimi — Toy (meclis) ve klan temsilcilerinin oylarıyla 4/5 (%80) seçim.
 * customId: secim:vote:<secimId>:<adayId>
 */
import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  MessageFlags,
  type ButtonInteraction,
  type Guild,
  type GuildMember,
} from 'discord.js';
import { COLORS, COMMAND_ACCESS, DECISION_RULES, presidentialThreshold } from '../config/kenesData';
import { electionRepository, type CandidateTally, type ElectionRecord } from '../database/electionRepository';
import { AssetBundle } from '../utils/assetLoader';
import { discordTime, kenesEmbed, truncate } from '../utils/embeds';
import { getRole, getRoleIds, getTextChannel } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { hasAnyRole, roleNames } from '../utils/permissions';

const log = createLogger('election');
const { numerator, denominator } = DECISION_RULES.presidentialRatio;

function bar(votes: number, total: number): string {
  const size = 12;
  const filled = total > 0 ? Math.round((votes / total) * size) : 0;
  return `${'█'.repeat(filled)}${'░'.repeat(size - filled)}`;
}

export function renderElection(election: ElectionRecord, tally: CandidateTally[], totalVotes: number) {
  const statusText =
    election.status === 'open'
      ? '🗳️ Sandık açık — oyunuzu adayın butonuna basarak kullanın (oy değiştirilebilir).'
      : election.status === 'decided'
        ? `🏆 **Seçim sonuçlandı:** <@${election.winner_id}> ${numerator}/${denominator} çoğunlukla **Keneş Başkanı** seçildi.`
        : `⚠️ Seçim kapandı — hiçbir aday **${numerator}/${denominator}** çoğunluğa ulaşamadı.`;

  const color = election.status === 'open' ? COLORS.info : election.status === 'decided' ? COLORS.brand : COLORS.neutral;
  const embed = kenesEmbed(color)
    .setTitle(`🗳️ Başkanlık Seçimi #${election.id}: ${truncate(election.title, 200)}`)
    .setDescription(
      [
        statusText,
        '',
        `Seçilmek için gereken oy: **${election.threshold} / ${election.eligible_count}** oy hakkı sahibi (${numerator}/${denominator} = %${Math.round((numerator / denominator) * 100)}).`,
        `Oy hakkı: ${roleNames(COMMAND_ACCESS.electionVote)}`,
      ].join('\n'),
    )
    .addFields(
      ...tally.map((c) => ({
        name: `${election.winner_id === c.candidate_id ? '🏆 ' : ''}${truncate(c.display_name, 200)}`,
        value: `\`${bar(c.votes, election.eligible_count)}\` **${c.votes}** oy • <@${c.candidate_id}>`,
      })),
      { name: 'Kullanılan Oy', value: `${totalVotes} / ${election.eligible_count}`, inline: true },
      { name: 'Başlangıç', value: discordTime(election.created_at), inline: true },
    );
  if (election.resolved_at) embed.addFields({ name: 'Sonuçlanma', value: discordTime(election.resolved_at), inline: true });
  if (election.logo_name) embed.setThumbnail(`attachment://${election.logo_name}`);

  const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
    tally.slice(0, 5).map((c) =>
      new ButtonBuilder()
        .setCustomId(`secim:vote:${election.id}:${c.candidate_id}`)
        .setLabel(truncate(c.display_name, 70))
        .setEmoji('🗳️')
        .setStyle(election.winner_id === c.candidate_id ? ButtonStyle.Success : ButtonStyle.Primary)
        .setDisabled(election.status !== 'open'),
    ),
  );
  return { embeds: [embed], components: [row] };
}

/** Oy hakkı bulunan temsilci sayısını (Toy + Klan + Kurucu Yönetici) hesaplar. */
export async function countEligibleVoters(guild: Guild): Promise<number> {
  const roleIds = getRoleIds(guild, COMMAND_ACCESS.electionVote);
  if (roleIds.length === 0) return 0;
  const members = await guild.members.fetch();
  return members.filter((m) => !m.user.bot && roleIds.some((id) => m.roles.cache.has(id))).size;
}

export async function startElection(params: {
  guild: Guild;
  creator: GuildMember;
  title: string;
  candidates: GuildMember[];
  eligibleOverride: number | null;
}): Promise<{ ok: true; url: string; election: ElectionRecord } | { ok: false; error: string }> {
  const { guild } = params;
  if (electionRepository.findOpen(guild.id)) {
    return { ok: false, error: 'ℹ️ Zaten açık bir başkanlık seçimi var. Önce `/baskanlik-secimi sonuclandir` ile kapatın.' };
  }
  const channel = getTextChannel(guild, 'secimSandigi');
  if (!channel) return { ok: false, error: '`#baskanlik-secim-sandigi` kanalı bulunamadı. Önce `/kenes-kur` çalıştırın.' };

  const eligible = params.eligibleOverride ?? (await countEligibleVoters(guild));
  if (eligible < 1) {
    return { ok: false, error: `⚠️ Oy hakkı olan temsilci bulunamadı. ${roleNames(COMMAND_ACCESS.electionVote)} rollerini dağıtın veya \`secmen_sayisi\` girin.` };
  }

  const bundle = new AssetBundle();
  const logoName = AssetBundle.nameOf(bundle.use('kenesLogo'));
  const election = electionRepository.create({
    guildId: guild.id,
    title: params.title,
    eligibleCount: eligible,
    threshold: presidentialThreshold(eligible),
    createdBy: params.creator.id,
    logoName,
    candidates: params.candidates.map((m) => ({ id: m.id, displayName: m.displayName })),
  });

  try {
    const voterRoleIds = getRoleIds(guild, COMMAND_ACCESS.electionVote);
    const message = await channel.send({
      content: `${voterRoleIds.map((id) => `<@&${id}>`).join(' ')} — Başkanlık seçimi sandığı açıldı!`,
      ...renderElection(election, electionRepository.tally(election.id), 0),
      files: bundle.files,
      allowedMentions: { roles: voterRoleIds },
    });
    electionRepository.attachMessage(election.id, channel.id, message.id);
    return { ok: true, url: message.url, election };
  } catch (err) {
    electionRepository.delete(election.id);
    log.error('Seçim başlatılamadı', err);
    return { ok: false, error: 'Seçim sandığı gönderilemedi (kanal izinlerini kontrol edin).' };
  }
}

/** Kazananı ilan eder, Keneş Başkanı rolünü devreder. */
async function announceWinner(guild: Guild, election: ElectionRecord, tally: CandidateTally[]): Promise<string[]> {
  const notes: string[] = [];
  if (!election.winner_id) return notes;

  const role = getRole(guild, 'baskan');
  if (role?.editable) {
    try {
      const members = await guild.members.fetch();
      for (const m of members.filter((x) => x.roles.cache.has(role.id) && x.id !== election.winner_id).values()) {
        await m.roles.remove(role, `Başkanlık seçimi #${election.id} sonucu görev devri`);
      }
      const winner = await guild.members.fetch(election.winner_id);
      await winner.roles.add(role, `Başkanlık seçimi #${election.id} kazananı`);
    } catch (err) {
      notes.push('Keneş Başkanı rolü otomatik devredilemedi.');
      log.warn('Başkan rolü devredilemedi', err);
    }
  } else {
    notes.push('Bot, Keneş Başkanı rolünü yönetemiyor; rolü elle verin.');
  }

  const channel = getTextChannel(guild, 'duyuru');
  if (channel) {
    const bundle = new AssetBundle();
    const winner = tally.find((t) => t.candidate_id === election.winner_id);
    const embed = kenesEmbed(COLORS.brand)
      .setTitle('📯 Yarlıg (Resmî Duyuru) — Yeni Keneş Başkanı')
      .setDescription(
        `Toy (meclis) ve klan temsilcilerinin oylarıyla **<@${election.winner_id}>**, **${winner?.votes ?? '?'} / ${election.eligible_count}** oyla (${numerator}/${denominator} çoğunluk) **Keneş Başkanı** seçilmiştir. Hayırlı olsun!`,
      )
      .addFields({ name: 'Seçim No', value: `#${election.id}`, inline: true });
    const logo = bundle.use('kenesLogo');
    if (logo) embed.setThumbnail(logo);
    await channel.send({ embeds: [embed], files: bundle.files }).catch((err) => log.warn('Seçim duyurusu gönderilemedi', err));
  }
  return notes;
}

export async function handleElectionButton(interaction: ButtonInteraction<'cached'>, electionId: number, candidateId: string): Promise<void> {
  if (!hasAnyRole(interaction.member, COMMAND_ACCESS.electionVote)) {
    await interaction.reply({
      content: `⛔ Başkanlık seçiminde yalnızca ${roleNames(COMMAND_ACCESS.electionVote)} oy kullanabilir.`,
      flags: MessageFlags.Ephemeral,
    });
    return;
  }
  const result = electionRepository.castVote(electionId, interaction.user.id, candidateId);
  if (!result.ok) {
    const messages = {
      not_found: '⚠️ Seçim kaydı bulunamadı.',
      closed: '🔒 Bu seçim sonuçlandı; sandık kapalı.',
      invalid_candidate: '⚠️ Geçersiz aday.',
      duplicate: 'ℹ️ Bu adaya zaten oy verdiniz.',
    } as const;
    await interaction.reply({ content: messages[result.reason], flags: MessageFlags.Ephemeral });
    return;
  }

  await interaction.update(renderElection(result.election, result.tally, result.totalVotes));
  await interaction.followUp({
    content: result.changed ? '🔁 Oyunuz güncellendi.' : '🗳️ Oyunuz sandığa atıldı.',
    flags: MessageFlags.Ephemeral,
  });
  if (result.decided) {
    const notes = await announceWinner(interaction.guild, result.election, result.tally);
    if (notes.length) await interaction.followUp({ content: `⚠️ ${notes.join(' ')}`, flags: MessageFlags.Ephemeral });
  }
}

/** Seçimi elle sonuçlandırır (eşik sağlanmadıysa sonuçsuz kapatır). */
export async function finalizeElection(guild: Guild, electionId: number): Promise<{ ok: boolean; message: string }> {
  const existing = electionRepository.get(electionId);
  if (!existing || existing.guild_id !== guild.id) return { ok: false, message: '⚠️ Seçim bulunamadı.' };
  const result = electionRepository.finalize(electionId);
  if (!result) return { ok: false, message: 'ℹ️ Bu seçim zaten sonuçlanmış.' };

  const total = electionRepository.totalVotes(electionId);
  if (result.election.channel_id && result.election.message_id) {
    const channel = guild.channels.cache.get(result.election.channel_id);
    if (channel?.isTextBased()) {
      const msg = await channel.messages.fetch(result.election.message_id).catch(() => null);
      await msg?.edit(renderElection(result.election, result.tally, total)).catch(() => undefined);
    }
  }
  if (result.election.status === 'decided') {
    const notes = await announceWinner(guild, result.election, result.tally);
    return { ok: true, message: `🏆 Seçim sonuçlandı: <@${result.election.winner_id}> Keneş Başkanı seçildi. ${notes.join(' ')}`.trim() };
  }
  return { ok: true, message: `⚠️ Seçim #${electionId} kapandı; hiçbir aday ${numerator}/${denominator} çoğunluğa ulaşamadı.` };
}
