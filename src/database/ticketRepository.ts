import type { TicketTypeKey } from '../config/kenesData';
import { db, now } from './db';

export interface TicketRecord {
  id: number;
  guild_id: string;
  channel_id: string | null;
  user_id: string;
  type: TicketTypeKey;
  status: 'open' | 'closed';
  created_at: number;
  closed_at: number | null;
  closed_by: string | null;
}

export const ticketRepository = {
  create(guildId: string, userId: string, type: TicketTypeKey): TicketRecord {
    const info = db
      .prepare('INSERT INTO tickets (guild_id, user_id, type, created_at) VALUES (?, ?, ?, ?)')
      .run(guildId, userId, type, now());
    return this.get(Number(info.lastInsertRowid))!;
  },

  get(id: number): TicketRecord | undefined {
    return db.prepare('SELECT * FROM tickets WHERE id = ?').get(id) as TicketRecord | undefined;
  },

  findOpen(guildId: string, userId: string, type: TicketTypeKey): TicketRecord | undefined {
    return db
      .prepare(`SELECT * FROM tickets WHERE guild_id = ? AND user_id = ? AND type = ? AND status = 'open' ORDER BY id DESC LIMIT 1`)
      .get(guildId, userId, type) as TicketRecord | undefined;
  },

  setChannel(id: number, channelId: string): void {
    db.prepare('UPDATE tickets SET channel_id = ? WHERE id = ?').run(channelId, id);
  },

  /** Açık talebi kapatır; zaten kapalıysa false döner (çift tıklama koruması). */
  close(id: number, closedBy: string): boolean {
    const res = db
      .prepare(`UPDATE tickets SET status = 'closed', closed_at = ?, closed_by = ? WHERE id = ? AND status = 'open'`)
      .run(now(), closedBy, id);
    return res.changes > 0;
  },

  delete(id: number): void {
    db.prepare('DELETE FROM tickets WHERE id = ?').run(id);
  },

  /** /kenes-kur sonrası artık var olmayan kanallara ait açık talepleri kapatır. */
  closeAllOpen(guildId: string, closedBy: string): void {
    db.prepare(`UPDATE tickets SET status = 'closed', closed_at = ?, closed_by = ? WHERE guild_id = ? AND status = 'open'`).run(
      now(),
      closedBy,
      guildId,
    );
  },
};
