/**
 * SQLite bağlantısı ve şema göçleri (better-sqlite3, senkron ve atomik).
 */
import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';
import { createLogger } from '../utils/logger';

const log = createLogger('db');

const DB_PATH = path.resolve(process.cwd(), process.env.DATABASE_PATH ?? path.join('data', 'kenes.db'));
fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

export const db: Database.Database = new Database(DB_PATH);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.pragma('busy_timeout = 5000');

const MIGRATIONS: string[] = [
  /* v1 */ `
  CREATE TABLE IF NOT EXISTS guild_config (
    guild_id TEXT NOT NULL,
    key      TEXT NOT NULL,
    value    TEXT NOT NULL,
    PRIMARY KEY (guild_id, key)
  );

  CREATE TABLE IF NOT EXISTS bans (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id       TEXT    NOT NULL,
    player_name    TEXT    NOT NULL,
    steam_id64     TEXT    NOT NULL,
    reason         TEXT    NOT NULL,
    evidence_url   TEXT    NOT NULL,
    evidence_image TEXT,
    published_by   TEXT    NOT NULL,
    channel_id     TEXT,
    message_id     TEXT,
    created_at     INTEGER NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS idx_bans_guild_steam ON bans (guild_id, steam_id64);
  CREATE INDEX IF NOT EXISTS idx_bans_guild_name ON bans (guild_id, player_name COLLATE NOCASE);

  CREATE TABLE IF NOT EXISTS proposals (
    id              INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id        TEXT    NOT NULL,
    title           TEXT    NOT NULL,
    description     TEXT    NOT NULL,
    category        TEXT    NOT NULL,
    author_id       TEXT    NOT NULL,
    logo_name       TEXT,
    image_name      TEXT,
    channel_id      TEXT,
    message_id      TEXT,
    status          TEXT    NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'vetoed')),
    announcement_id TEXT,
    created_at      INTEGER NOT NULL,
    resolved_at     INTEGER
  );

  CREATE TABLE IF NOT EXISTS proposal_votes (
    proposal_id INTEGER NOT NULL REFERENCES proposals (id) ON DELETE CASCADE,
    founder_key TEXT    NOT NULL,
    voter_id    TEXT    NOT NULL,
    vote        TEXT    NOT NULL CHECK (vote IN ('approve', 'veto')),
    note        TEXT,
    voted_at    INTEGER NOT NULL,
    PRIMARY KEY (proposal_id, founder_key)
  );

  CREATE TABLE IF NOT EXISTS elections (
    id             INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id       TEXT    NOT NULL,
    title          TEXT    NOT NULL,
    channel_id     TEXT,
    message_id     TEXT,
    logo_name      TEXT,
    eligible_count INTEGER NOT NULL,
    threshold      INTEGER NOT NULL,
    status         TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'decided', 'closed')),
    winner_id      TEXT,
    created_by     TEXT    NOT NULL,
    created_at     INTEGER NOT NULL,
    resolved_at    INTEGER
  );

  CREATE TABLE IF NOT EXISTS election_candidates (
    election_id  INTEGER NOT NULL REFERENCES elections (id) ON DELETE CASCADE,
    candidate_id TEXT    NOT NULL,
    display_name TEXT    NOT NULL,
    position     INTEGER NOT NULL,
    PRIMARY KEY (election_id, candidate_id)
  );

  CREATE TABLE IF NOT EXISTS election_votes (
    election_id  INTEGER NOT NULL REFERENCES elections (id) ON DELETE CASCADE,
    voter_id     TEXT    NOT NULL,
    candidate_id TEXT    NOT NULL,
    voted_at     INTEGER NOT NULL,
    PRIMARY KEY (election_id, voter_id)
  );

  CREATE TABLE IF NOT EXISTS tickets (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT    NOT NULL,
    channel_id TEXT,
    user_id    TEXT    NOT NULL,
    type       TEXT    NOT NULL,
    status     TEXT    NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'closed')),
    created_at INTEGER NOT NULL,
    closed_at  INTEGER,
    closed_by  TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets (guild_id, user_id, type, status);
  `,
  /* v2: ticket status 'OPEN'/'CLOSED' standardı + ortak ban video eki sütunu */ `
  ALTER TABLE bans ADD COLUMN evidence_video TEXT;

  CREATE TABLE tickets_v2 (
    id         INTEGER PRIMARY KEY AUTOINCREMENT,
    guild_id   TEXT    NOT NULL,
    channel_id TEXT,
    user_id    TEXT    NOT NULL,
    type       TEXT    NOT NULL,
    status     TEXT    NOT NULL DEFAULT 'OPEN' CHECK (status IN ('OPEN', 'CLOSED')),
    created_at INTEGER NOT NULL,
    closed_at  INTEGER,
    closed_by  TEXT
  );
  INSERT INTO tickets_v2 (id, guild_id, channel_id, user_id, type, status, created_at, closed_at, closed_by)
    SELECT id, guild_id, channel_id, user_id, type,
      CASE WHEN UPPER(status) = 'CLOSED' THEN 'CLOSED' ELSE 'OPEN' END,
      created_at, closed_at, closed_by
    FROM tickets;
  DROP TABLE tickets;
  ALTER TABLE tickets_v2 RENAME TO tickets;
  CREATE INDEX IF NOT EXISTS idx_tickets_user ON tickets (guild_id, user_id, type, status);
  `,
  /* v3: ticket arşiv log mesajı, memnuniyet puanı ve kanal indeksi */ `
  ALTER TABLE tickets ADD COLUMN log_channel_id TEXT;
  ALTER TABLE tickets ADD COLUMN log_message_id TEXT;
  ALTER TABLE tickets ADD COLUMN rating         INTEGER;
  ALTER TABLE tickets ADD COLUMN rated_at       INTEGER;
  CREATE INDEX IF NOT EXISTS idx_tickets_channel ON tickets (channel_id, status);
  `,
];

export function runMigrations(): void {
  const current = db.pragma('user_version', { simple: true }) as number;
  for (let v = current; v < MIGRATIONS.length; v++) {
    db.transaction(() => {
      db.exec(MIGRATIONS[v]!);
      db.pragma(`user_version = ${v + 1}`);
    })();
    log.info(`Şema sürümü ${v + 1} uygulandı.`);
  }
  log.info(`Veritabanı hazır: ${DB_PATH}`);
}

export const now = (): number => Date.now();
