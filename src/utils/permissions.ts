/**
 * Yetki (permission) modülü:
 *  - Kanal izin şablonları (erişim profilleri → PermissionOverwrite listesi)
 *  - Rol izin temizleyici (ManageChannels/ManageRoles/ManageGuild/Administrator yasağı)
 *  - Komut erişim & özel komut odası (#kenes-komut-odasi) middleware'i
 */
import {
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  type ChatInputCommandInteraction,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  type RepliableInteraction,
} from 'discord.js';
import {
  FORBIDDEN_ROLE_PERMISSIONS,
  FOUNDER_SERVERS,
  getExtraBotManagerRoleIds,
  ROLE_BY_KEY,
  ROLE_GROUPS,
  founderRoleKey,
  type AccessProfile,
  type ChannelDef,
  type FounderServer,
  type RoleKey,
} from '../config/kenesData';
import { getRole, getTextChannel } from './guildResolver';

const P = PermissionFlagsBits;
const FORBIDDEN_SET = new Set<bigint>(FORBIDDEN_ROLE_PERMISSIONS);

export const PERMS = {
  read: [P.ViewChannel, P.ReadMessageHistory],
  write: [P.SendMessages, P.SendMessagesInThreads, P.EmbedLinks, P.AttachFiles, P.AddReactions, P.UseExternalEmojis],
  presidentWrite: [P.ViewChannel, P.ReadMessageHistory, P.SendMessages, P.AttachFiles, P.EmbedLinks, P.ManageMessages],
  voice: [P.Connect, P.Speak, P.UseVAD, P.Stream],
  denyWrite: [P.SendMessages, P.SendMessagesInThreads, P.CreatePublicThreads, P.CreatePrivateThreads],
  bot: [
    P.ViewChannel,
    P.ReadMessageHistory,
    P.SendMessages,
    P.EmbedLinks,
    P.AttachFiles,
    P.ManageMessages,
    P.ManageChannels,
    P.Connect,
  ],
} as const;

/**
 * Herhangi bir sunucu rolünden kanal/rol/sunucu yönetimi ve yönetici
 * yetkilerini kesin olarak ayıklar.
 */
export function sanitizeRolePermissions(perms: readonly bigint[]): bigint[] {
  return perms.filter((p) => !FORBIDDEN_SET.has(p));
}

/* ------------------------------------------------------------------ */
/* Overwrite birleştirici                                              */
/* ------------------------------------------------------------------ */

/** allow/deny çakışmalarını en son çağrıya göre çözen overwrite derleyicisi. */
export class OverwriteBuilder {
  private readonly entries = new Map<string, { type: OverwriteType; allow: Set<bigint>; deny: Set<bigint> }>();

  private entry(id: string, type: OverwriteType) {
    let e = this.entries.get(id);
    if (!e) {
      e = { type, allow: new Set(), deny: new Set() };
      this.entries.set(id, e);
    }
    return e;
  }

  allow(id: string | null | undefined, perms: readonly bigint[], type: OverwriteType = OverwriteType.Role): this {
    if (!id) return this;
    const e = this.entry(id, type);
    for (const p of perms) {
      // Hiçbir role kanal overwrite'ı ile dahi yasak yönetim yetkisi verilemez.
      if (type === OverwriteType.Role && FORBIDDEN_SET.has(p)) continue;
      e.allow.add(p);
      e.deny.delete(p);
    }
    return this;
  }

  deny(id: string | null | undefined, perms: readonly bigint[], type: OverwriteType = OverwriteType.Role): this {
    if (!id) return this;
    const e = this.entry(id, type);
    for (const p of perms) {
      e.deny.add(p);
      e.allow.delete(p);
    }
    return this;
  }

  /** Zaten görebilen her rolden belirtilen yetkileri kaldırır. */
  denyForAllRoles(perms: readonly bigint[], except: readonly string[] = []): this {
    for (const [id, e] of this.entries) {
      if (e.type === OverwriteType.Role && !except.includes(id)) this.deny(id, perms);
    }
    return this;
  }

  build(): OverwriteResolvable[] {
    return [...this.entries].map(([id, e]) => ({ id, type: e.type, allow: [...e.allow], deny: [...e.deny] }));
  }
}

/* ------------------------------------------------------------------ */
/* Erişim profilleri                                                   */
/* ------------------------------------------------------------------ */

export interface PermissionContext {
  guild: Guild;
  botId: string;
  roleId: (key: RoleKey) => string | null;
}

export function contextFromGuild(guild: Guild, botId: string): PermissionContext {
  return { guild, botId, roleId: (k) => getRole(guild, k)?.id ?? null };
}

function grantRoles(b: OverwriteBuilder, ctx: PermissionContext, keys: readonly RoleKey[], perms: readonly bigint[]) {
  for (const k of keys) b.allow(ctx.roleId(k), perms);
}

function grantExtraBotManagers(b: OverwriteBuilder, ctx: PermissionContext, perms: readonly bigint[]) {
  for (const id of getExtraBotManagerRoleIds()) {
    if (ctx.guild.roles.cache.has(id)) b.allow(id, perms);
  }
}

const FULL = [...PERMS.read, ...PERMS.write, ...PERMS.voice];

/** Bir erişim profili için temel overwrite derleyicisini döndürür. */
export function profileOverwrites(ctx: PermissionContext, access: AccessProfile): OverwriteBuilder {
  const b = new OverwriteBuilder();
  const everyone = ctx.guild.roles.everyone.id;

  switch (access) {
    case 'announce':
      b.allow(everyone, [...PERMS.read, P.AddReactions]).deny(everyone, PERMS.denyWrite);
      grantRoles(b, ctx, ROLE_GROUPS.core, PERMS.presidentWrite);
      break;
    case 'panel':
      b.allow(everyone, PERMS.read).deny(everyone, [...PERMS.denyWrite, P.AddReactions]);
      grantRoles(b, ctx, ROLE_GROUPS.core, PERMS.presidentWrite);
      break;
    case 'commandRoom':
      b.deny(everyone, [P.ViewChannel, P.SendMessages]);
      b.allow(ctx.roleId('baskan'), [...PERMS.presidentWrite, P.UseApplicationCommands]);
      grantExtraBotManagers(b, ctx, [...PERMS.presidentWrite, P.UseApplicationCommands]);
      break;
    case 'ticketCategory':
      b.deny(everyone, [P.ViewChannel]);
      grantRoles(b, ctx, ROLE_GROUPS.ticketStaff, [...PERMS.read, ...PERMS.write]);
      grantExtraBotManagers(b, ctx, [...PERMS.read, ...PERMS.write, P.ManageMessages]);
      break;
    case 'archive':
      b.deny(everyone, [P.ViewChannel]);
      grantRoles(b, ctx, ROLE_GROUPS.ticketStaff, PERMS.read);
      grantExtraBotManagers(b, ctx, PERMS.read);
      b.denyForAllRoles(PERMS.denyWrite, [everyone]);
      break;
    case 'open':
      b.allow(everyone, FULL);
      break;
    case 'toy':
      b.deny(everyone, [P.ViewChannel, P.Connect]);
      grantRoles(b, ctx, ROLE_GROUPS.toy, FULL);
      break;
    case 'heyet':
      b.deny(everyone, [P.ViewChannel, P.Connect]);
      grantRoles(b, ctx, ROLE_GROUPS.heyet, FULL);
      break;
    case 'work':
      b.deny(everyone, [P.ViewChannel, P.Connect]);
      grantRoles(b, ctx, ROLE_GROUPS.work, FULL);
      break;
    case 'security':
      b.deny(everyone, [P.ViewChannel, P.Connect]);
      grantRoles(b, ctx, ROLE_GROUPS.security, FULL);
      break;
  }

  // Bot gizli kanallarda da her zaman çalışabilmeli (yalnızca bot üyesi için).
  b.allow(ctx.botId, PERMS.bot, OverwriteType.Member);
  return b;
}

export function categoryOverwrites(ctx: PermissionContext, access: AccessProfile): OverwriteResolvable[] {
  return profileOverwrites(ctx, access).build();
}

/** Kategori profili + kanal özel kuralları (readOnly, writers, extraRoles). */
export function channelOverwrites(ctx: PermissionContext, access: AccessProfile, def: ChannelDef): OverwriteResolvable[] {
  const b = profileOverwrites(ctx, access);
  if (def.extraRoles) grantRoles(b, ctx, def.extraRoles, FULL);
  if (def.readOnly) b.denyForAllRoles(PERMS.denyWrite, [ctx.guild.roles.everyone.id]);
  if (def.writers) grantRoles(b, ctx, def.writers, PERMS.presidentWrite);
  b.allow(ctx.botId, PERMS.bot, OverwriteType.Member);
  return b.build();
}

/** Ticket kanalı: yalnızca açan kullanıcı + ilgili yetkili ekip + ek bot yöneticileri + bot. */
export function ticketOverwrites(ctx: PermissionContext, userId: string, staffRoles: readonly RoleKey[]): OverwriteResolvable[] {
  const b = new OverwriteBuilder();
  b.deny(ctx.guild.roles.everyone.id, [P.ViewChannel]);
  b.allow(userId, [...PERMS.read, ...PERMS.write], OverwriteType.Member);
  grantRoles(b, ctx, staffRoles, [...PERMS.read, ...PERMS.write, P.ManageMessages]);
  grantExtraBotManagers(b, ctx, [...PERMS.read, ...PERMS.write, P.ManageMessages]);
  b.allow(ctx.botId, PERMS.bot, OverwriteType.Member);
  return b.build();
}

/* ------------------------------------------------------------------ */
/* Üye kontrolleri ve komut yetki middleware'i                         */
/* ------------------------------------------------------------------ */

export function isGuildOwner(member: GuildMember): boolean {
  return member.id === member.guild.ownerId;
}

export function hasAnyRole(member: GuildMember, keys: readonly RoleKey[]): boolean {
  return keys.some((k) => {
    const role = getRole(member.guild, k);
    return role ? member.roles.cache.has(role.id) : false;
  });
}

/** Üye tanımlı ek bot yönetici rollerinden birine sahip mi? */
export function hasExtraBotManagerRole(member: GuildMember): boolean {
  for (const id of getExtraBotManagerRoleIds()) {
    if (member.roles.cache.has(id)) return true;
  }
  return false;
}

/** Keneş Başkanı, yetkili ek bot yönetici rolü veya Sunucu Sahibi. */
export function isKenesPresidentOrOwner(member: GuildMember): boolean {
  return isGuildOwner(member) || hasAnyRole(member, ['baskan']) || hasExtraBotManagerRole(member);
}

/** Üyenin bağlı olduğu kurucu sunucu(lar) — etiket rollerine göre. */
export function founderServersOf(member: GuildMember): FounderServer[] {
  return FOUNDER_SERVERS.filter((f) => {
    const role = getRole(member.guild, founderRoleKey(f.key));
    return role ? member.roles.cache.has(role.id) : false;
  });
}

export function roleNames(keys: readonly RoleKey[]): string {
  return keys.map((k) => `\`${ROLE_BY_KEY.get(k)?.name ?? k}\``).join(', ');
}

export interface CommandPolicy {
  /**
   * - `public`: Herkes kullanabilir (örn. /ban-sorgula)
   * - `owner`: Yalnızca Sunucu Sahibi (örn. /kenes-kur)
   * - `baskan`: Yalnızca `Keneş Başkanı` rolüne sahip kişi veya Sunucu Sahibi
   */
  access: 'public' | 'owner' | 'baskan';
  /** `true` ise komut yalnızca `#kenes-komut-odasi` kanalında çalışır. */
  commandRoomOnly?: boolean;
}

async function replyEphemeral(interaction: RepliableInteraction, content: string): Promise<void> {
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
  else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
}

/**
 * Merkezi slash komutu yetki ve kanal middleware'i.
 * - Yetkisiz rol veya başka bir yönetici komutu çalıştıramaz.
 * - Yönetim komutları `#kenes-komut-odasi` dışındaki kanallarda engellenir.
 */
export async function enforceCommandAccess(
  interaction: ChatInputCommandInteraction<'cached'>,
  policy: CommandPolicy,
): Promise<boolean> {
  if (policy.access === 'owner' && !isGuildOwner(interaction.member)) {
    await replyEphemeral(interaction, '⛔ Bu komutu yalnızca **Sunucu Sahibi** çalıştırabilir.');
    return false;
  }

  if (policy.access === 'baskan' && !isKenesPresidentOrOwner(interaction.member)) {
    await replyEphemeral(
      interaction,
      '⛔ Bu komutu yalnızca `Keneş Başkanı` rolüne sahip kişi (veya Sunucu Sahibi) kullanabilir.',
    );
    return false;
  }

  if (policy.commandRoomOnly) {
    const commandRoom = getTextChannel(interaction.guild, 'komutOdasi');
    if (!commandRoom) {
      await replyEphemeral(
        interaction,
        '⛔ `#kenes-komut-odasi` kanalı bulunamadı. Önce Sunucu Sahibi `/kenes-kur` ile sunucu yapısını kurmalıdır.',
      );
      return false;
    }
    if (interaction.channelId !== commandRoom.id) {
      await replyEphemeral(interaction, `⛔ Bu komut yalnızca ${commandRoom} (\`#kenes-komut-odasi\`) kanalından kullanılabilir.`);
      return false;
    }
  }

  return true;
}

/** Etkileşimlerde (örn. butonlar) belirli rollerin varlığını denetler. */
export async function ensureRoles(
  interaction: RepliableInteraction,
  member: GuildMember,
  keys: readonly RoleKey[],
  { allowOwner = true }: { allowOwner?: boolean } = {},
): Promise<boolean> {
  if ((allowOwner && isGuildOwner(member)) || hasAnyRole(member, keys)) return true;
  await replyEphemeral(interaction, `⛔ Bu işlem için şu rollerden birine sahip olmalısınız: ${roleNames(keys)}`);
  return false;
}
