import { db, now } from './db';

export interface BanRecord {
  id: number;
  guild_id: string;
  player_name: string;
  steam_id64: string;
  reason: string;
  evidence_url: string;
  evidence_image: string | null;
  evidence_video: string | null;
  published_by: string;
  channel_id: string | null;
  message_id: string | null;
  created_at: number;
}

export interface NewBan {
  guildId: string;
  playerName: string;
  steamId64: string;
  reason: string;
  evidenceUrl: string;
  evidenceImage: string | null;
  evidenceVideo?: string | null;
  publishedBy: string;
}

export const banRepository = {
  findBySteamId(guildId: string, steamId64: string): BanRecord | undefined {
    return db.prepare('SELECT * FROM bans WHERE guild_id = ? AND steam_id64 = ?').get(guildId, steamId64) as BanRecord | undefined;
  },

  searchByName(guildId: string, name: string, limit = 10): BanRecord[] {
    const escaped = name.replace(/[\\%_]/g, (c) => `\\${c}`);
    return db
      .prepare(
        `SELECT * FROM bans WHERE guild_id = ? AND player_name LIKE ? ESCAPE '\\' COLLATE NOCASE
         ORDER BY created_at DESC LIMIT ?`,
      )
      .all(guildId, `%${escaped}%`, limit) as BanRecord[];
  },

  count(guildId: string): number {
    return (db.prepare('SELECT COUNT(*) AS c FROM bans WHERE guild_id = ?').get(guildId) as { c: number }).c;
  },

  create(input: NewBan): BanRecord {
    const info = db
      .prepare(
        `INSERT INTO bans (guild_id, player_name, steam_id64, reason, evidence_url, evidence_image, evidence_video, published_by, created_at)
         VALUES (@guildId, @playerName, @steamId64, @reason, @evidenceUrl, @evidenceImage, @evidenceVideo, @publishedBy, @createdAt)`,
      )
      .run({ ...input, evidenceVideo: input.evidenceVideo ?? null, createdAt: now() });
    return db.prepare('SELECT * FROM bans WHERE id = ?').get(info.lastInsertRowid) as BanRecord;
  },

  attachMessage(id: number, channelId: string, messageId: string): void {
    db.prepare('UPDATE bans SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id);
  },

  delete(id: number): void {
    db.prepare('DELETE FROM bans WHERE id = ?').run(id);
  },
};
