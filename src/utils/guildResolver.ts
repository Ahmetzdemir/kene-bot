/**
 * Kurulumda oluşturulan rol / kanal ID'lerini veritabanından çözümler.
 * ID bulunamazsa isimle eşleştirme yapılır (elle kurulmuş sunucular için yedek).
 */
import { ChannelType, type CategoryChannel, type Guild, type Role, type TextChannel } from 'discord.js';
import {
  CATEGORY_DEFS,
  ROLE_BY_KEY,
  type CategoryKey,
  type ChannelKey,
  type RoleKey,
} from '../config/kenesData';
import { configRepository } from '../database/configRepository';

export const roleConfigKey = (key: RoleKey) => `role:${key}`;
export const channelConfigKey = (key: ChannelKey | CategoryKey) => `channel:${key}`;

const CHANNEL_NAMES = new Map<string, string>();
for (const cat of CATEGORY_DEFS) {
  CHANNEL_NAMES.set(cat.key, cat.name);
  for (const ch of cat.channels) CHANNEL_NAMES.set(ch.key, ch.name);
}

export function getRole(guild: Guild, key: RoleKey): Role | null {
  const id = configRepository.get(guild.id, roleConfigKey(key));
  const byId = id ? guild.roles.cache.get(id) : undefined;
  if (byId) return byId;
  const name = ROLE_BY_KEY.get(key)?.name;
  return (name && guild.roles.cache.find((r) => r.name === name)) || null;
}

export function getRoleIds(guild: Guild, keys: readonly RoleKey[]): string[] {
  return keys.map((k) => getRole(guild, k)?.id).filter((id): id is string => Boolean(id));
}

export function getTextChannel(guild: Guild, key: ChannelKey): TextChannel | null {
  const id = configRepository.get(guild.id, channelConfigKey(key));
  const byId = id ? guild.channels.cache.get(id) : undefined;
  if (byId?.type === ChannelType.GuildText) return byId;
  const name = CHANNEL_NAMES.get(key);
  const byName = guild.channels.cache.find((c) => c.type === ChannelType.GuildText && c.name === name);
  return (byName as TextChannel | undefined) ?? null;
}

export function getCategory(guild: Guild, key: CategoryKey): CategoryChannel | null {
  const id = configRepository.get(guild.id, channelConfigKey(key));
  const byId = id ? guild.channels.cache.get(id) : undefined;
  if (byId?.type === ChannelType.GuildCategory) return byId;
  const name = CHANNEL_NAMES.get(key);
  const byName = guild.channels.cache.find((c) => c.type === ChannelType.GuildCategory && c.name === name);
  return (byName as CategoryChannel | undefined) ?? null;
}

export function channelDisplayName(key: ChannelKey): string {
  return `#${CHANNEL_NAMES.get(key) ?? key}`;
}
