import type { TicketTypeKey } from '../config/kenesData';
import { db, now } from './db';

export type TicketStatus = 'OPEN' | 'CLOSED';

export interface TicketRecord {
  id: number;
  guild_id: string;
  channel_id: string | null;
  user_id: string;
  type: TicketTypeKey;
  status: TicketStatus;
  created_at: number;
  closed_at: number | null;
  closed_by: string | null;
  log_channel_id: string | null;
  log_message_id: string | null;
  rating: number | null;
  rated_at: number | null;
}

export const ticketRepository = {
  create(guildId: string, userId: string, type: TicketTypeKey): TicketRecord {
    const info = db
      .prepare(`INSERT INTO tickets (guild_id, user_id, type, status, created_at) VALUES (?, ?, ?, 'OPEN', ?)`)
      .run(guildId, userId, type, now());
    return this.get(Number(info.lastInsertRowid))!;
  },

  get(id: number): TicketRecord | undefined {
    return db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) as TicketRecord | undefined;
  },

  findOpen(guildId: string, userId: string, type: TicketTypeKey): TicketRecord | undefined {
    return db
      .prepare(`SELECT * FROM tickets WHERE guild_id = ? AND user_id = ? AND type = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1`)
      .get(guildId, userId, type) as TicketRecord | undefined;
  },

  findOpenByChannel(channelId: string): TicketRecord | undefined {
    return db
      .prepare(`SELECT * FROM tickets WHERE channel_id = ? AND status = 'OPEN' ORDER BY id DESC LIMIT 1`)
      .get(channelId) as TicketRecord | undefined;
  },

  setChannel(id: number, channelId: string): void {
    db.prepare('UPDATE tickets SET channel_id = ? WHERE id = ?').run(channelId, id);
  },

  setLogMessage(id: number, logChannelId: string, logMessageId: string): void {
    db.prepare('UPDATE tickets SET log_channel_id = ?, log_message_id = ? WHERE id = ?').run(logChannelId, logMessageId, id);
  },

  /** DM üzerinden gelen 1–5 memnuniyet puanını kaydeder (yalnızca bir kez). */
  setRating(id: number, rating: number): boolean {
    const res = db
      .prepare('UPDATE tickets SET rating = ?, rated_at = ? WHERE id = ? AND rating IS NULL')
      .run(rating, now(), id);
    return res.changes > 0;
  },

  /** Açık talebi CLOSED olarak kapatır; zaten kapalıysa false döner. */
  close(id: number, closedBy: string): boolean {
    const res = db
      .prepare(`UPDATE tickets SET status = 'CLOSED', closed_at = ?, closed_by = ? WHERE id = ? AND status = 'OPEN'`)
      .run(now(), closedBy, id);
    return res.changes > 0;
  },

  delete(id: number): void {
    db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
  },

  /** /kenes-kur sonrası artık var olmayan kanallara ait açık talepleri kapatır. */
  closeAllOpen(guildId: string, closedBy: string): void {
    db.prepare(`UPDATE tickets SET status = 'CLOSED', closed_at = ?, closed_by = ? WHERE guild_id = ? AND status = 'OPEN'`).run(
      now(),
      closedBy,
      guildId,
    );
  },
};
