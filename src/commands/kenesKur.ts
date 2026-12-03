import {
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  ComponentType,
  InteractionContextType,
  MessageFlags,
  PermissionFlagsBits,
  SlashCommandBuilder,
} from 'discord.js';
import { COLORS, getProtectedChannelIds, KENES } from '../config/kenesData';
import { isSetupRunning, runKenesSetup } from '../services/setupService';
import { kenesEmbed } from '../utils/embeds';
import { createLogger } from '../utils/logger';
import type { SlashCommand } from './types';

const log = createLogger('cmd:kenes-kur');

export const kenesKurCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('kenes-kur')
    .setDescription('⚠️ Sunucuyu sıfırlar ve Squad Türk Keneşi mimarisini (roller, kanallar, izinler) kurar.')
    .setDefaultMemberPermissions(PermissionFlagsBits.Administrator)
    .setContexts(InteractionContextType.Guild),
  policy: { access: 'owner' },

  async execute(interaction) {
    if (isSetupRunning(interaction.guildId)) {
      await interaction.reply({ content: '⏳ Bu sunucuda zaten bir kurulum devam ediyor.', flags: MessageFlags.Ephemeral });
      return;
    }
    const me = await interaction.guild.members.fetchMe();
    if (!me.permissions.has(PermissionFlagsBits.Administrator)) {
      await interaction.reply({
        content: '⚠️ Kurulum için botun **Yönetici (Administrator)** yetkisine sahip olması ve rolünün en üstte bulunması gerekir.',
        flags: MessageFlags.Ephemeral,
      });
      return;
    }

    const protectedIds = getProtectedChannelIds();
    const protectedInGuild = [...protectedIds]
      .map((id) => interaction.guild.channels.cache.get(id))
      .filter((c) => c !== undefined);

    const warn = kenesEmbed(COLORS.danger)
      .setTitle('⚠️ Keneş Kurulum Onayı')
      .setDescription(
        [
          `**Mevcut kanallar ve roller sıfırlanıp ${KENES.shortName} sunucu mimarisi kurulacak, onaylıyor musunuz?**`,
          '',
          '• Korunan kanallar hariç tüm kanallar ve kategoriler **silinecek**.',
          '• Botun rolünün altındaki tüm roller **silinecek** (entegrasyon rolleri korunur).',
          '• Roller, kategoriler, kanallar ve izinler otomatik oluşturulacak; tüzük ve destek paneli gönderilecek.',
          ...(protectedInGuild.length
            ? ['', `🛡️ **Korunan Kanallar (kesinlikle dokunulmayacak):** ${protectedInGuild.map((c) => `<#${c.id}>`).join(', ')}`]
            : []),
          '',
          'Bu işlem **geri alınamaz**. 60 saniye içinde onay vermezseniz işlem iptal edilir.',
        ].join('\n'),
      );
    const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
      new ButtonBuilder().setCustomId('kur:confirm').setLabel('Evet, Keneş\'i Kur').setEmoji('🏗️').setStyle(ButtonStyle.Danger),
      new ButtonBuilder().setCustomId('kur:cancel').setLabel('Vazgeç').setStyle(ButtonStyle.Secondary),
    );

    await interaction.reply({ embeds: [warn], components: [row], flags: MessageFlags.Ephemeral });
    const prompt = await interaction.fetchReply();

    let decision;
    try {
      decision = await prompt.awaitMessageComponent({
        componentType: ComponentType.Button,
        time: 60_000,
        filter: (i) => i.user.id === interaction.user.id,
      });
    } catch {
      await interaction.editReply({ content: '⌛ Süre doldu, kurulum iptal edildi.', embeds: [], components: [] }).catch(() => undefined);
      return;
    }

    if (decision.customId !== 'kur:confirm') {
      await decision.update({ content: '❎ Kurulum iptal edildi.', embeds: [], components: [] });
      return;
    }
    await decision.update({ content: '🏗️ Kurulum başladı…', embeds: [], components: [] });

    // Komutun çalıştırıldığı kanal da silineceği için ilerleme mesajları "best effort" gönderilir.
    const progress = async (step: string) => {
      await interaction.editReply({ content: step }).catch(() => undefined);
    };

    try {
      const report = await runKenesSetup(interaction.guild, interaction.user.id, progress);
      const summary = kenesEmbed(COLORS.success)
        .setTitle('✅ Squad Türk Keneşi kurulumu tamamlandı')
        .setDescription(`Kurulumu başlatan: ${interaction.user}`)
        .addFields(
          { name: 'Silinen', value: `${report.deletedChannels} kanal • ${report.deletedRoles} rol`, inline: true },
          { name: 'Oluşturulan', value: `${report.createdChannels} kanal/kategori • ${report.createdRoles} rol`, inline: true },
          { name: 'Süre', value: `${(report.durationMs / 1000).toFixed(1)} sn`, inline: true },
        );
      if (report.protectedChannels.length) {
        summary.addFields({ name: '🛡️ Korunan Kanallar (dokunulmadı)', value: report.protectedChannels.join('\n').slice(0, 1024) });
      }
      if (report.skippedRoles.length)
        summary.addFields({ name: 'Silinemeyen roller (bot rolünün üstünde)', value: report.skippedRoles.slice(0, 20).join(', ').slice(0, 1024) });
      if (report.failedChannelDeletes.length)
        summary.addFields({ name: 'Silinemeyen kanallar', value: report.failedChannelDeletes.slice(0, 20).join(', ').slice(0, 1024) });
      if (report.warnings.length) summary.addFields({ name: 'Uyarılar', value: report.warnings.join('\n').slice(0, 1024) });
      summary.addFields({
        name: 'Sonraki adımlar',
        value:
          '1) Başkan seçilene dek veya acil durumda yönetim komutlarını `#kenes-komut-odasi` kanalından çalıştırın.\n2) Kurucu sunucu yöneticilerine `Kurucu Sunucu Yöneticisi` + kendi etiket rolünü verin.\n3) Temsilci rollerini dağıtın; hiçbir rolde kanal/rol/sunucu yönetimi yetkisi yoktur.\n4) `assets/` klasörüne logoları ekleyip `#kenes-komut-odasi` içinden `/ticket-panel-kur` ile paneli yenileyebilirsiniz.',
      });

      const reportChannel = report.reportChannelId ? interaction.guild.channels.cache.get(report.reportChannelId) : null;
      if (reportChannel?.isTextBased()) await reportChannel.send({ embeds: [summary] }).catch(() => undefined);
      await interaction.user.send({ embeds: [summary] }).catch(() => undefined);
      await interaction.editReply({ content: '', embeds: [summary] }).catch(() => undefined);
    } catch (err) {
      log.error('Kurulum başarısız', err);
      const msg = `❌ Kurulum sırasında hata oluştu: ${(err as Error).message}`;
      await interaction.editReply({ content: msg }).catch(() => undefined);
      await interaction.user.send(msg).catch(() => undefined);
    }
  },
};
