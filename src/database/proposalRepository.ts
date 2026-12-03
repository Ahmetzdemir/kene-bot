import { DECISION_RULES, type FounderKey, type ProposalCategory } from '../config/kenesData';
import { db, now } from './db';

export type ProposalStatus = 'pending' | 'approved' | 'vetoed';
export type VoteValue = 'approve' | 'veto';

export interface ProposalRecord {
  id: number;
  guild_id: string;
  title: string;
  description: string;
  category: ProposalCategory;
  author_id: string;
  logo_name: string | null;
  image_name: string | null;
  channel_id: string | null;
  message_id: string | null;
  status: ProposalStatus;
  announcement_id: string | null;
  created_at: number;
  resolved_at: number | null;
}

export interface ProposalVoteRecord {
  proposal_id: number;
  founder_key: FounderKey;
  voter_id: string;
  vote: VoteValue;
  note: string | null;
  voted_at: number;
}

export type CastVoteResult =
  | { ok: true; proposal: ProposalRecord; votes: ProposalVoteRecord[]; transitioned: ProposalStatus | null }
  | { ok: false; reason: 'not_found' | 'closed' | 'duplicate' | 'already_by_server'; existing?: ProposalVoteRecord };

export const proposalRepository = {
  create(input: {
    guildId: string;
    title: string;
    description: string;
    category: ProposalCategory;
    authorId: string;
    logoName: string | null;
    imageName: string | null;
  }): ProposalRecord {
    const info = db
      .prepare(
        `INSERT INTO proposals (guild_id, title, description, category, author_id, logo_name, image_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(input.guildId, input.title, input.description, input.category, input.authorId, input.logoName, input.imageName, now());
    return this.get(Number(info.lastInsertRowid))!;
  },

  get(id: number): ProposalRecord | undefined {
    return db.prepare('SELECT * FROM proposals WHERE id = ?').get(id) as ProposalRecord | undefined;
  },

  votes(id: number): ProposalVoteRecord[] {
    return db.prepare('SELECT * FROM proposal_votes WHERE proposal_id = ? ORDER BY voted_at').all(id) as ProposalVoteRecord[];
  },

  attachMessage(id: number, channelId: string, messageId: string): void {
    db.prepare('UPDATE proposals SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id);
  },

  setAnnouncement(id: number, messageId: string): void {
    db.prepare('UPDATE proposals SET announcement_id = ? WHERE id = ?').run(messageId, id);
  },

  delete(id: number): void {
    db.prepare('DELETE FROM proposals WHERE id = ?').run(id);
  },

  /**
   * Atomik oy verme. Kurallar:
   * - Her kurucu sunucu adına yalnızca 1 oy sayılır.
   * - Verilen Tamga (onay) sonradan Vetoya çevrilebilir; Veto kesindir.
   * - Tek veto → karar anında kilitlenir (vetoed).
   * - 5/5 onay → karar kabul edilir (approved).
   */
  castVote: db.transaction(
    (proposalId: number, founderKey: FounderKey, voterId: string, vote: VoteValue, note: string | null): CastVoteResult => {
      const proposal = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId) as ProposalRecord | undefined;
      if (!proposal) return { ok: false, reason: 'not_found' };
      if (proposal.status !== 'pending') return { ok: false, reason: 'closed' };

      const existing = db
        .prepare('SELECT * FROM proposal_votes WHERE proposal_id = ? AND founder_key = ?')
        .get(proposalId, founderKey) as ProposalVoteRecord | undefined;

      if (existing) {
        if (existing.vote === vote) {
          return { ok: false, reason: existing.voter_id === voterId ? 'duplicate' : 'already_by_server', existing };
        }
        // approve → veto geçişine izin verilir (aynı sunucunun herhangi bir baş yöneticisi)
      }

      db.prepare(
        `INSERT INTO proposal_votes (proposal_id, founder_key, voter_id, vote, note, voted_at)
         VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (proposal_id, founder_key) DO UPDATE SET voter_id = excluded.voter_id, vote = excluded.vote,
           note = excluded.note, voted_at = excluded.voted_at`,
      ).run(proposalId, founderKey, voterId, vote, note, now());

      const votes = db.prepare('SELECT * FROM proposal_votes WHERE proposal_id = ? ORDER BY voted_at').all(proposalId) as ProposalVoteRecord[];
      let transitioned: ProposalStatus | null = null;

      if (vote === 'veto') transitioned = 'vetoed';
      else if (votes.filter((v) => v.vote === 'approve').length >= DECISION_RULES.unanimityRequired) transitioned = 'approved';

      if (transitioned) {
        db.prepare('UPDATE proposals SET status = ?, resolved_at = ? WHERE id = ?').run(transitioned, now(), proposalId);
      }

      const updated = db.prepare('SELECT * FROM proposals WHERE id = ?').get(proposalId) as ProposalRecord;
      return { ok: true, proposal: updated, votes, transitioned };
    },
  ),
};
