import {
  ActionRowBuilder,
  ChannelType,
  InteractionContextType,
  MessageFlags,
  ModalBuilder,
  SlashCommandBuilder,
  TextInputBuilder,
  TextInputStyle,
  type Guild,
  type ModalSubmitInteraction,
} from 'discord.js';
import { configRepository } from '../database/configRepository';
import {
  buildCharterMessage,
  buildPrinciplesMessages,
  CHARTER_BODY_KEY,
  CHARTER_TITLE_KEY,
  DEFAULT_CHARTER_TITLE,
  type CharterBuildOptions,
} from '../services/contentBuilders';
import { isImageAttachment, MAX_IMAGE_BYTES } from '../utils/assetLoader';
import { channelConfigKey, getCategory, getTextChannel } from '../utils/guildResolver';
import { categoryOverwrites, contextFromGuild } from '../utils/permissions';
import type { SlashCommand } from './types';

/**
 * #ilkeler-ve-calisma-mantigi kanalını (yoksa 📜 KENEŞ BİLGİLENDİRME & DUYURU altında
 * salt okunur olarak oluşturup) 4 bölümlük tam resmi metinle yeniler.
 */
export async function refreshPrinciplesInChannel(
  guild: Guild,
  botUserId: string,
): Promise<{ ok: true; url: string; created: boolean } | { ok: false; error: string }> {
  let channel = getTextChannel(guild, 'ilkeler');
  let created = false;

  if (!channel) {
    try {
      const infoCategory = getCategory(guild, 'cat_bilgi');
      const me = await guild.members.fetchMe();
      channel = await guild.channels.create({
        name: 'ilkeler-ve-calisma-mantigi',
        type: ChannelType.GuildText,
        parent: infoCategory?.id,
        position: 1,
        topic: '⚖️ Squad Türk Keneşi — Yönetim Yapısı, 7 Çalışma Alanı, 5/5 Çalışma Mantığı ve Topluluk Tüzüğü. Salt okunur.',
        permissionOverwrites: categoryOverwrites(contextFromGuild(guild, me.id), 'announce'),
        reason: 'Squad Türk Keneşi — İlkeler ve Çalışma Mantığı kanalı',
      });
      configRepository.set(guild.id, channelConfigKey('ilkeler'), channel.id);
      created = true;
    } catch {
      return { ok: false, error: '`#ilkeler-ve-calisma-mantigi` kanalı oluşturulamadı (kanal izinlerini kontrol edin).' };
    }
  }

  try {
    const recent = await channel.messages.fetch({ limit: 30 }).catch(() => null);
    for (const msg of recent?.filter((m) => m.author.id === botUserId).values() ?? []) {
      await msg.delete().catch(() => undefined);
    }

    let firstUrl = channel.url;
    for (const [i, payload] of buildPrinciplesMessages(guild.id).entries()) {
      const sent = await channel.send(payload);
      if (i === 0) firstUrl = sent.url;
    }
    return { ok: true, url: firstUrl, created };
  } catch {
    return { ok: false, error: 'İlkeler ve çalışma mantığı metni gönderilemedi (kanal izinlerini kontrol edin).' };
  }
}

/** #kenes-tuzugu-bitig kanalındaki eski bot tüzük mesajını yeniler ve sabitler. */
export async function refreshCharterInChannel(
  guild: Guild,
  botUserId: string,
  options: CharterBuildOptions = {},
): Promise<{ ok: true; url: string } | { ok: false; error: string }> {
  const channel = getTextChannel(guild, 'tuzuk');
  if (!channel) {
    return { ok: false, error: '`#kenes-tuzugu-bitig` kanalı bulunamadı. Önce `/kenes-kur` çalıştırın.' };
  }

  try {
    const pins = await channel.messages.fetchPins().catch(() => null);
    for (const { message } of pins?.items ?? []) {
      if (message.author.id === botUserId) await message.delete().catch(() => undefined);
    }
    const recent = await channel.messages.fetch({ limit: 20 }).catch(() => null);
    for (const msg of recent?.filter((m) => m.author.id === botUserId).values() ?? []) {
      await msg.delete().catch(() => undefined);
    }

    const sent = await channel.send(buildCharterMessage(guild, options));
    await sent.pin('Keneş Tüzüğü (Bitig) güncellendi').catch(() => undefined);
    return { ok: true, url: sent.url };
  } catch {
    return { ok: false, error: 'Tüzük mesajı gönderilemedi (kanal izinlerini kontrol edin).' };
  }
}

export const tuzukDuzenleCommand: SlashCommand = {
  data: new SlashCommandBuilder()
    .setName('tuzuk-duzenle')
    .setDescription('#kenes-tuzugu-bitig kanalındaki Keneş Tüzüğü başlığını, metnini veya görselini düzenler.')
    .setContexts(InteractionContextType.Guild)
    .addSubcommand((sc) =>
      sc.setName('metin').setDescription('Çok satırlı form (Modal) açarak tüzük başlığını ve metnini düzenler.'),
    )
    .addSubcommand((sc) =>
      sc
        .setName('gorsel')
        .setDescription('Tüzük kartının afiş görselini günceller.')
        .addAttachmentOption((o) => o.setName('gorsel').setDescription('Yeni afiş görseli (PNG/JPG/WEBP)').setRequired(false))
        .addStringOption((o) =>
          o.setName('yerel_gorsel').setDescription('Veya assets/ klasöründen görsel seçin').setAutocomplete(true).setRequired(false),
        ),
    )
    .addSubcommand((sc) =>
      sc.setName('sifirla').setDescription('Özel düzenlemeleri temizleyip varsayılan Keneş Tüzüğü (Bitig) metnine döner.'),
    )
    .addSubcommand((sc) =>
      sc
        .setName('ilkeler-yenile')
        .setDescription('#ilkeler-ve-calisma-mantigi kanalını (yoksa oluşturur) 4 bölümlük tam tüzükle yeniler.'),
    ),
  policy: { access: 'baskan', commandRoomOnly: true },

  async execute(interaction) {
    const sub = interaction.options.getSubcommand(true);

    if (sub === 'metin') {
      const currentTitle = configRepository.get(interaction.guildId, CHARTER_TITLE_KEY) ?? DEFAULT_CHARTER_TITLE;
      const currentBody = configRepository.get(interaction.guildId, CHARTER_BODY_KEY) ?? '';

      const titleInput = new TextInputBuilder()
        .setCustomId('baslik')
        .setLabel('Tüzük Başlığı')
        .setStyle(TextInputStyle.Short)
        .setRequired(true)
        .setMaxLength(200)
        .setValue(currentTitle.slice(0, 200));

      const bodyInput = new TextInputBuilder()
        .setCustomId('icerik')
        .setLabel('Tüzük Metni (boşsa standart tüzük korunur)')
        .setStyle(TextInputStyle.Paragraph)
        .setRequired(false)
        .setMaxLength(4000)
        .setPlaceholder('Buraya özel tüzük metninizi yazabilirsiniz. Boş bırakırsanız standart Keneş tüzüğü yeni başlıkla yayınlanır.');
      if (currentBody) bodyInput.setValue(currentBody.slice(0, 4000));

      const modal = new ModalBuilder()
        .setCustomId('tuzuk:modal')
        .setTitle('Keneş Tüzüğü (Bitig) Düzenle')
        .addComponents(
          new ActionRowBuilder<TextInputBuilder>().addComponents(titleInput),
          new ActionRowBuilder<TextInputBuilder>().addComponents(bodyInput),
        );

      await interaction.showModal(modal);
      return;
    }

    if (sub === 'gorsel') {
      const image = interaction.options.getAttachment('gorsel');
      const localName = interaction.options.getString('yerel_gorsel');
      if (image && (!isImageAttachment(image) || image.size > MAX_IMAGE_BYTES)) {
        await interaction.reply({ content: '⚠️ `gorsel` en fazla 10 MB boyutunda PNG/JPG/WEBP/GIF olmalıdır.', flags: MessageFlags.Ephemeral });
        return;
      }
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await refreshCharterInChannel(interaction.guild, interaction.client.user.id, {
        customImage: image,
        localAssetName: localName,
      });
      await interaction.editReply(res.ok ? `✅ Keneş Tüzüğü güncellendi: ${res.url}` : `❌ ${res.error}`);
      return;
    }

    if (sub === 'sifirla') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      configRepository.clearPrefix(interaction.guildId, 'charter:');
      const res = await refreshCharterInChannel(interaction.guild, interaction.client.user.id);
      await interaction.editReply(res.ok ? `✅ Varsayılan Keneş Tüzüğü (Bitig) yeniden yayınlandı: ${res.url}` : `❌ ${res.error}`);
      return;
    }

    if (sub === 'ilkeler-yenile') {
      await interaction.deferReply({ flags: MessageFlags.Ephemeral });
      const res = await refreshPrinciplesInChannel(interaction.guild, interaction.client.user.id);
      await interaction.editReply(
        res.ok
          ? `✅ \`#ilkeler-ve-calisma-mantigi\` ${res.created ? 'oluşturuldu ve ' : ''}4 bölümlük tam metin yayınlandı: ${res.url}`
          : `❌ ${res.error}`,
      );
    }
  },
};

/** /tuzuk-duzenle metin modalı gönderildiğinde tüzüğü kaydedip kanalda yeniler. */
export async function handleCharterModal(interaction: ModalSubmitInteraction<'cached'>): Promise<void> {
  const title = interaction.fields.getTextInputValue('baslik').trim();
  const body = interaction.fields.getTextInputValue('icerik').trim();

  await interaction.deferReply({ flags: MessageFlags.Ephemeral });
  configRepository.set(interaction.guildId, CHARTER_TITLE_KEY, title || DEFAULT_CHARTER_TITLE);
  if (body) configRepository.set(interaction.guildId, CHARTER_BODY_KEY, body);
  else configRepository.clearPrefix(interaction.guildId, CHARTER_BODY_KEY);

  const res = await refreshCharterInChannel(interaction.guild, interaction.client.user.id);
  await interaction.editReply(
    res.ok ? `✅ Keneş Tüzüğü (Bitig) güncellendi ve sabitlendi: ${res.url}` : `❌ ${res.error}`,
  );
}
