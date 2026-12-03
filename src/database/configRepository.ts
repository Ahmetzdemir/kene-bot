import { db } from './db';

/** Sunucu bazlı anahtar/değer yapılandırması (rol ve kanal ID'leri). */
export const configRepository = {
  get(guildId: string, key: string): string | null {
    const row = db.prepare('SELECT value FROM guild_config WHERE guild_id = ? AND key = ?').get(guildId, key) as
      | { value: string }
      | undefined;
    return row?.value ?? null;
  },

  set(guildId: string, key: string, value: string): void {
    db.prepare(
      `INSERT INTO guild_config (guild_id, key, value) VALUES (?, ?, ?)
       ON CONFLICT (guild_id, key) DO UPDATE SET value = excluded.value`,
    ).run(guildId, key, value);
  },

  setMany(guildId: string, entries: Record<string, string>): void {
    const stmt = db.prepare(
      `INSERT INTO guild_config (guild_id, key, value) VALUES (?, ?, ?)
       ON CONFLICT (guild_id, key) DO UPDATE SET value = excluded.value`,
    );
    db.transaction(() => {
      for (const [k, v] of Object.entries(entries)) stmt.run(guildId, k, v);
    })();
  },

  clearPrefix(guildId: string, prefix: string): void {
    db.prepare('DELETE FROM guild_config WHERE guild_id = ? AND key LIKE ?').run(guildId, `${prefix}%`);
  },
};
