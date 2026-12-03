/**
 * Yetki (permission) modülü:
 *  - Kanal izin şablonları (erişim profilleri → PermissionOverwrite listesi)
 *  - Üye rol kontrolleri ve komut yetki denetimi
 */
import {
  MessageFlags,
  OverwriteType,
  PermissionFlagsBits,
  type Guild,
  type GuildMember,
  type OverwriteResolvable,
  type RepliableInteraction,
} from 'discord.js';
import {
  FOUNDER_SERVERS,
  ROLE_BY_KEY,
  ROLE_GROUPS,
  founderRoleKey,
  type AccessProfile,
  type ChannelDef,
  type FounderServer,
  type RoleKey,
} from '../config/kenesData';
import { getRole } from './guildResolver';

const P = PermissionFlagsBits;

export const PERMS = {
  read: [P.ViewChannel, P.ReadMessageHistory],
  write: [P.SendMessages, P.SendMessagesInThreads, P.EmbedLinks, P.AttachFiles, P.AddReactions, P.UseExternalEmojis],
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

const FULL = [...PERMS.read, ...PERMS.write, ...PERMS.voice];

/** Bir erişim profili için temel overwrite derleyicisini döndürür. */
export function profileOverwrites(ctx: PermissionContext, access: AccessProfile): OverwriteBuilder {
  const b = new OverwriteBuilder();
  const everyone = ctx.guild.roles.everyone.id;

  switch (access) {
    case 'announce':
      b.allow(everyone, [...PERMS.read, P.AddReactions]).deny(everyone, PERMS.denyWrite);
      grantRoles(b, ctx, ROLE_GROUPS.core, [...PERMS.write, P.MentionEveryone]);
      break;
    case 'panel':
      b.allow(everyone, PERMS.read).deny(everyone, [...PERMS.denyWrite, P.AddReactions]);
      grantRoles(b, ctx, ROLE_GROUPS.core, PERMS.write);
      break;
    case 'ticketCategory':
      b.deny(everyone, [P.ViewChannel]);
      grantRoles(b, ctx, ROLE_GROUPS.ticketStaff, [...PERMS.read, ...PERMS.write]);
      break;
    case 'archive':
      b.deny(everyone, [P.ViewChannel]);
      grantRoles(b, ctx, ROLE_GROUPS.ticketStaff, PERMS.read);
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

  // Bot gizli kanallarda da her zaman çalışabilmeli.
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
  if (def.writers) grantRoles(b, ctx, def.writers, PERMS.write);
  b.allow(ctx.botId, PERMS.bot, OverwriteType.Member);
  return b.build();
}

/** Ticket kanalı: yalnızca açan kullanıcı + ilgili yetkili ekip + bot. */
export function ticketOverwrites(ctx: PermissionContext, userId: string, staffRoles: readonly RoleKey[]): OverwriteResolvable[] {
  const b = new OverwriteBuilder();
  b.deny(ctx.guild.roles.everyone.id, [P.ViewChannel]);
  b.allow(userId, [...PERMS.read, ...PERMS.write], OverwriteType.Member);
  grantRoles(b, ctx, staffRoles, [...PERMS.read, ...PERMS.write, P.ManageMessages]);
  b.allow(ctx.botId, PERMS.bot, OverwriteType.Member);
  return b.build();
}

/* ------------------------------------------------------------------ */
/* Üye kontrolleri                                                     */
/* ------------------------------------------------------------------ */

export function isAdmin(member: GuildMember): boolean {
  return member.id === member.guild.ownerId || member.permissions.has(P.Administrator);
}

export function hasAnyRole(member: GuildMember, keys: readonly RoleKey[]): boolean {
  return keys.some((k) => {
    const role = getRole(member.guild, k);
    return role ? member.roles.cache.has(role.id) : false;
  });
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

/**
 * Üye gerekli rollerden birine sahip değilse (ve yönetici değilse) kullanıcıya
 * ephemeral uyarı gönderir ve `false` döner.
 */
export async function ensureRoles(
  interaction: RepliableInteraction,
  member: GuildMember,
  keys: readonly RoleKey[],
  { allowAdmin = true }: { allowAdmin?: boolean } = {},
): Promise<boolean> {
  if ((allowAdmin && isAdmin(member)) || hasAnyRole(member, keys)) return true;
  const content = `⛔ Bu işlem için şu rollerden birine sahip olmalısınız: ${roleNames(keys)}`;
  if (interaction.deferred || interaction.replied) await interaction.followUp({ content, flags: MessageFlags.Ephemeral });
  else await interaction.reply({ content, flags: MessageFlags.Ephemeral });
  return false;
}
