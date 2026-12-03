import { db, now } from './db';

export type ElectionStatus = 'open' | 'decided' | 'closed';

export interface ElectionRecord {
  id: number;
  guild_id: string;
  title: string;
  channel_id: string | null;
  message_id: string | null;
  logo_name: string | null;
  eligible_count: number;
  threshold: number;
  status: ElectionStatus;
  winner_id: string | null;
  created_by: string;
  created_at: number;
  resolved_at: number | null;
}

export interface CandidateRecord {
  election_id: number;
  candidate_id: string;
  display_name: string;
  position: number;
}

export interface CandidateTally extends CandidateRecord {
  votes: number;
}

export type ElectionVoteResult =
  | { ok: true; election: ElectionRecord; tally: CandidateTally[]; totalVotes: number; changed: boolean; decided: boolean }
  | { ok: false; reason: 'not_found' | 'closed' | 'invalid_candidate' | 'duplicate' };

function tallyOf(electionId: number): CandidateTally[] {
  return db
    .prepare(
      `SELECT c.*, COUNT(v.voter_id) AS votes
       FROM election_candidates c
       LEFT JOIN election_votes v ON v.election_id = c.election_id AND v.candidate_id = c.candidate_id
       WHERE c.election_id = ?
       GROUP BY c.candidate_id
       ORDER BY c.position`,
    )
    .all(electionId) as CandidateTally[];
}

export const electionRepository = {
  create(input: {
    guildId: string;
    title: string;
    eligibleCount: number;
    threshold: number;
    createdBy: string;
    logoName: string | null;
    candidates: { id: string; displayName: string }[];
  }): ElectionRecord {
    return db.transaction(() => {
      const info = db
        .prepare(
          `INSERT INTO elections (guild_id, title, eligible_count, threshold, created_by, logo_name, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
        )
        .run(input.guildId, input.title, input.eligibleCount, input.threshold, input.createdBy, input.logoName, now());
      const id = Number(info.lastInsertRowid);
      const stmt = db.prepare('INSERT INTO election_candidates (election_id, candidate_id, display_name, position) VALUES (?, ?, ?, ?)');
      input.candidates.forEach((c, i) => stmt.run(id, c.id, c.displayName, i));
      return db.prepare('SELECT * FROM elections WHERE id = ?').get(id) as ElectionRecord;
    })();
  },

  get(id: number): ElectionRecord | undefined {
    return db.prepare('SELECT * FROM elections WHERE id = ?').get(id) as ElectionRecord | undefined;
  },

  findOpen(guildId: string): ElectionRecord | undefined {
    return db.prepare(`SELECT * FROM elections WHERE guild_id = ? AND status = 'open' ORDER BY id DESC LIMIT 1`).get(guildId) as
      | ElectionRecord
      | undefined;
  },

  tally: tallyOf,

  totalVotes(electionId: number): number {
    return (db.prepare('SELECT COUNT(*) AS c FROM election_votes WHERE election_id = ?').get(electionId) as { c: number }).c;
  },

  attachMessage(id: number, channelId: string, messageId: string): void {
    db.prepare('UPDATE elections SET channel_id = ?, message_id = ? WHERE id = ?').run(channelId, messageId, id);
  },

  delete(id: number): void {
    db.prepare('DELETE FROM elections WHERE id = ?').run(id);
  },

  /** Oy ver / oyu değiştir. Bir aday eşiğe ulaştığında seçim otomatik sonuçlanır. */
  castVote: db.transaction((electionId: number, voterId: string, candidateId: string): ElectionVoteResult => {
    const election = db.prepare('SELECT * FROM elections WHERE id = ?').get(electionId) as ElectionRecord | undefined;
    if (!election) return { ok: false, reason: 'not_found' };
    if (election.status !== 'open') return { ok: false, reason: 'closed' };

    const candidate = db
      .prepare('SELECT 1 FROM election_candidates WHERE election_id = ? AND candidate_id = ?')
      .get(electionId, candidateId);
    if (!candidate) return { ok: false, reason: 'invalid_candidate' };

    const existing = db
      .prepare('SELECT candidate_id FROM election_votes WHERE election_id = ? AND voter_id = ?')
      .get(electionId, voterId) as { candidate_id: string } | undefined;
    if (existing?.candidate_id === candidateId) return { ok: false, reason: 'duplicate' };

    db.prepare(
      `INSERT INTO election_votes (election_id, voter_id, candidate_id, voted_at) VALUES (?, ?, ?, ?)
       ON CONFLICT (election_id, voter_id) DO UPDATE SET candidate_id = excluded.candidate_id, voted_at = excluded.voted_at`,
    ).run(electionId, voterId, candidateId, now());

    const tally = tallyOf(electionId);
    const leader = [...tally].sort((a, b) => b.votes - a.votes)[0];
    let decided = false;
    if (leader && leader.votes >= election.threshold) {
      db.prepare(`UPDATE elections SET status = 'decided', winner_id = ?, resolved_at = ? WHERE id = ?`).run(
        leader.candidate_id,
        now(),
        electionId,
      );
      decided = true;
    }
    const updated = db.prepare('SELECT * FROM elections WHERE id = ?').get(electionId) as ElectionRecord;
    const totalVotes = (db.prepare('SELECT COUNT(*) AS c FROM election_votes WHERE election_id = ?').get(electionId) as { c: number }).c;
    return { ok: true, election: updated, tally, totalVotes, changed: Boolean(existing), decided };
  }),

  /** Seçimi elle sonuçlandırır: eşiği geçen aday varsa kazanır, yoksa seçim sonuçsuz kapanır. */
  finalize: db.transaction((electionId: number): { election: ElectionRecord; tally: CandidateTally[] } | null => {
    const election = db.prepare('SELECT * FROM elections WHERE id = ?').get(electionId) as ElectionRecord | undefined;
    if (!election || election.status !== 'open') return null;
    const tally = tallyOf(electionId);
    const sorted = [...tally].sort((a, b) => b.votes - a.votes);
    const leader = sorted[0];
    const tie = sorted[1] && leader && sorted[1].votes === leader.votes;
    if (leader && !tie && leader.votes >= election.threshold) {
      db.prepare(`UPDATE elections SET status = 'decided', winner_id = ?, resolved_at = ? WHERE id = ?`).run(leader.candidate_id, now(), electionId);
    } else {
      db.prepare(`UPDATE elections SET status = 'closed', resolved_at = ? WHERE id = ?`).run(now(), electionId);
    }
    return { election: db.prepare('SELECT * FROM elections WHERE id = ?').get(electionId) as ElectionRecord, tally };
  }),
};
