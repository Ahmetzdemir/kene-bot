/**
 * /kenes-kur — Squad Türk Keneşi sunucu mimarisini sıfırdan kurar.
 *
 * Akış: kanalları sil → botun yönetebildiği rolleri sil → @everyone temel yetkileri
 * → rolleri oluştur & sırala → kategorileri / kanalları izinleriyle oluştur →
 * tüzüğü gönder & sabitle → destek panelini gönder → rapor.
 */
import {
  ChannelType,
  PermissionsBitField,
  type CategoryChannel,
  type Guild,
  type NonThreadGuildBasedChannel,
  type Role,
  type TextChannel,
} from 'discord.js';
import {
  CATEGORY_DEFS,
  EVERYONE_BASE_PERMISSIONS,
  getExtraBotManagerRoleIds,
  getProtectedChannelIds,
  KENES,
  ROLE_DEFS,
  type CategoryKey,
  type ChannelKey,
  type RoleKey,
} from '../config/kenesData';
import { configRepository } from '../database/configRepository';
import { ticketRepository } from '../database/ticketRepository';
import { channelConfigKey, roleConfigKey } from '../utils/guildResolver';
import { createLogger } from '../utils/logger';
import { categoryOverwrites, channelOverwrites, sanitizeRolePermissions, type PermissionContext } from '../utils/permissions';
import { buildCharterMessage, buildCommandRoomGuide, buildPrinciplesMessages, buildTicketPanel } from './contentBuilders';

const log = createLogger('setup');

export interface SetupReport {
  deletedChannels: number;
  protectedChannels: string[];
  failedChannelDeletes: string[];
  deletedRoles: number;
  skippedRoles: string[];
  createdRoles: number;
  createdChannels: number;
  warnings: string[];
  durationMs: number;
  charterChannelId: string | null;
  reportChannelId: string | null;
}

const inProgress = new Set<string>();

export function isSetupRunning(guildId: string): boolean {
  return inProgress.has(guildId);
}

type Progress = (step: string) => Promise<void>;

export async function runKenesSetup(guild: Guild, executorId: string, progress: Progress): Promise<SetupReport> {
  if (inProgress.has(guild.id)) throw new Error('Bu sunucuda zaten devam eden bir kurulum var.');
  inProgress.add(guild.id);
  const started = Date.now();
  const report: SetupReport = {
    deletedChannels: 0,
    protectedChannels: [],
    failedChannelDeletes: [],
    deletedRoles: 0,
    skippedRoles: [],
    createdRoles: 0,
    createdChannels: 0,
    warnings: [],
    durationMs: 0,
    charterChannelId: null,
    reportChannelId: null,
  };

  try {
    const me = await guild.members.fetchMe();
    const reason = `${KENES.shortName} kurulumu — başlatan: ${executorId}`;

    /* 1) Kanalları temizle (korunan kanallara KESİNLİKLE dokunma) ----- */
    await progress('🧹 Mevcut kanallar ve kategoriler temizleniyor (korunan kanallar korunuyor)…');
    const protectedIds = getProtectedChannelIds();
    const channels = await guild.channels.fetch();
    const allChannels = [...channels.values()].filter((c): c is NonThreadGuildBasedChannel => c !== null);

    // Korunan bir kanal bir kategorinin altındaysa o kategoriye de dokunulmaz (izin/yapı bozulmasın).
    const protectedParentIds = new Set<string>();
    for (const ch of allChannels) {
      if (protectedIds.has(ch.id) && ch.parentId) protectedParentIds.add(ch.parentId);
    }

    const ordered = allChannels.sort(
      (a, b) => Number(a.type === ChannelType.GuildCategory) - Number(b.type === ChannelType.GuildCategory),
    );
    for (const channel of ordered) {
      if (protectedIds.has(channel.id)) {
        report.protectedChannels.push(`<#${channel.id}> (\`${channel.name}\`)`);
        log.info(`Korunan kanal atlandı (dokunulmadı): #${channel.name} (${channel.id})`);
        continue;
      }
      if (protectedParentIds.has(channel.id)) {
        report.protectedChannels.push(`📁 \`${channel.name}\` (korunan kanalın kategorisi)`);
        log.info(`Korunan kanal kategorisi atlandı: ${channel.name} (${channel.id})`);
        continue;
      }
      try {
        await channel.delete(reason);
        report.deletedChannels++;
      } catch (err) {
        report.failedChannelDeletes.push(channel.name);
        log.warn(`Kanal silinemedi: ${channel.name}`, err);
      }
    }

    /* 2) Rolleri temizle ---------------------------------------------- */
    await progress('🧹 Botun yetkisi altındaki roller temizleniyor…');
    const protectedRoleIds = getExtraBotManagerRoleIds();
    const roles = await guild.roles.fetch();
    for (const role of roles.values()) {
      if (role.id === guild.id || role.managed || protectedRoleIds.has(role.id)) continue;
      if (!role.editable) {
        report.skippedRoles.push(role.name);
        continue;
      }
      try {
        await role.delete(reason);
        report.deletedRoles++;
      } catch (err) {
        report.skippedRoles.push(role.name);
        log.warn(`Rol silinemedi: ${role.name}`, err);
      }
    }
    configRepository.clearPrefix(guild.id, 'role:');
    configRepository.clearPrefix(guild.id, 'channel:');
    ticketRepository.closeAllOpen(guild.id, me.id);

    /* 3) @everyone temel yetkileri ------------------------------------ */
    try {
      await guild.roles.everyone.setPermissions(new PermissionsBitField(sanitizeRolePermissions(EVERYONE_BASE_PERMISSIONS)), reason);
    } catch (err) {
      report.warnings.push('@everyone temel yetkileri güncellenemedi.');
      log.warn('@everyone yetkileri ayarlanamadı', err);
    }

    /* 4) Rolleri oluştur ---------------------------------------------- */
    await progress('🎖️ Keneş rolleri oluşturuluyor…');
    const createdRoles = new Map<RoleKey, Role>();
    for (const def of ROLE_DEFS) {
      const role = await guild.roles.create({
        name: def.name,
        colors: { primaryColor: def.color },
        hoist: def.hoist,
        mentionable: def.mentionable,
        permissions: new PermissionsBitField(sanitizeRolePermissions(def.permissions)),
        reason,
      });
      createdRoles.set(def.key, role);
      configRepository.set(guild.id, roleConfigKey(def.key), role.id);
      report.createdRoles++;
    }

    // Hiyerarşi: ROLE_DEFS sırası en üstten en alta; tümü botun rolünün altında kalır.
    try {
      const botTop = (await guild.members.fetchMe()).roles.highest.position;
      const total = ROLE_DEFS.length;
      if (botTop > total) {
        await guild.roles.setPositions(
          ROLE_DEFS.map((def, i) => ({ role: createdRoles.get(def.key)!.id, position: total - i })),
        );
      } else {
        report.warnings.push('Bot rolü yeterince yüksek olmadığından rol sıralaması atlandı.');
      }
    } catch (err) {
      report.warnings.push('Rol hiyerarşisi otomatik sıralanamadı; lütfen Sunucu Ayarları > Roller bölümünden kontrol edin.');
      log.warn('Rol sıralaması başarısız', err);
    }

    /* 5) Kategoriler & kanallar --------------------------------------- */
    await progress('🏗️ Kategoriler, kanallar ve izinler kuruluyor…');
    const ctx: PermissionContext = {
      guild,
      botId: me.id,
      roleId: (k) => createdRoles.get(k)?.id ?? null,
    };
    const textChannels = new Map<ChannelKey, TextChannel>();
    const categories = new Map<CategoryKey, CategoryChannel>();

    for (const cat of CATEGORY_DEFS) {
      const category = await guild.channels.create({
        name: cat.name,
        type: ChannelType.GuildCategory,
        permissionOverwrites: categoryOverwrites(ctx, cat.access),
        reason,
      });
      categories.set(cat.key, category);
      configRepository.set(guild.id, channelConfigKey(cat.key), category.id);
      report.createdChannels++;

      for (const def of cat.channels) {
        const overwrites = channelOverwrites(ctx, cat.access, def);
        if (def.type === 'voice') {
          const voice = await guild.channels.create({
            name: def.name,
            type: ChannelType.GuildVoice,
            parent: category.id,
            permissionOverwrites: overwrites,
            reason,
          });
          configRepository.set(guild.id, channelConfigKey(def.key), voice.id);
        } else {
          const text = await guild.channels.create({
            name: def.name,
            type: ChannelType.GuildText,
            parent: category.id,
            topic: def.topic,
            permissionOverwrites: overwrites,
            reason,
          });
          textChannels.set(def.key, text);
          configRepository.set(guild.id, channelConfigKey(def.key), text.id);
        }
        report.createdChannels++;
      }
    }

    // Sistem kanalı (Discord'un katılım mesajları) → genel sohbet
    const general = textChannels.get('genelSohbet');
    if (general) await guild.setSystemChannel(general, reason).catch(() => report.warnings.push('Sistem kanalı ayarlanamadı.'));

    /* 6) Tüzük & destek paneli ---------------------------------------- */
    await progress('📜 Keneş Bitigi (tüzük) ve destek paneli gönderiliyor…');
    const charterChannel = textChannels.get('tuzuk');
    if (charterChannel) {
      const charter = await charterChannel.send(buildCharterMessage(guild));
      await charter.pin(reason).catch(() => report.warnings.push('Tüzük mesajı sabitlenemedi.'));
      report.charterChannelId = charterChannel.id;
    }
    const principlesChannel = textChannels.get('ilkeler');
    if (principlesChannel) {
      for (const payload of buildPrinciplesMessages(guild.id)) {
        await principlesChannel.send(payload);
      }
    }
    const panelChannel = textChannels.get('destekPanel');
    if (panelChannel) await panelChannel.send(buildTicketPanel());

    const commandRoom = textChannels.get('komutOdasi');
    if (commandRoom) await commandRoom.send(buildCommandRoomGuide());

    report.reportChannelId = commandRoom?.id ?? textChannels.get('heyetIstisare')?.id ?? null;
    report.durationMs = Date.now() - started;
    log.info(
      `Kurulum tamamlandı (${guild.name}): ${report.createdRoles} rol, ${report.createdChannels} kanal, ${report.durationMs} ms`,
    );
    return report;
  } finally {
    inProgress.delete(guild.id);
  }
}
