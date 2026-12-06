import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { migrate } from './migrate.js';

export type Db = DatabaseSync;
type Param = string | number | null;

export const SCHEMA = `
  CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY,
    email TEXT NOT NULL UNIQUE,
    password TEXT NOT NULL,
    name TEXT NOT NULL DEFAULT ''
  );
  CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    created_at INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS event_members (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    role TEXT NOT NULL CHECK (role IN ('dueno','editor')),
    PRIMARY KEY (event_id, user_id)
  );
  CREATE TABLE IF NOT EXISTS access_links (
    token_hash TEXT PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL,
    used_at INTEGER
  );
  -- Una invitacion es un grupo que se sienta junto: "passes" lugares (incluye al titular).
  CREATE TABLE IF NOT EXISTS invitations (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    phone TEXT NOT NULL DEFAULT '',
    token TEXT NOT NULL UNIQUE,
    grp TEXT NOT NULL DEFAULT '',
    -- De que lado viene: '' (sin definir), 'novio', 'novia' o 'ambos'.
    side TEXT NOT NULL DEFAULT '' CHECK (side IN ('','novio','novia','ambos')),
    notes TEXT NOT NULL DEFAULT '',
    passes INTEGER NOT NULL DEFAULT 1,
    status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','confirmado','no_asiste')),
    attending INTEGER NOT NULL DEFAULT 0,
    released TEXT,
    invite_sent_at INTEGER,
    reminder_sent_at INTEGER,
    table_sent_at INTEGER,
    opened_at INTEGER,
    responded_at INTEGER,
    created_at INTEGER NOT NULL
  );
  CREATE INDEX IF NOT EXISTS invitations_event ON invitations(event_id);
  CREATE TABLE IF NOT EXISTS tables (
    id INTEGER PRIMARY KEY,
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    capacity INTEGER NOT NULL,
    pos_x REAL,
    pos_y REAL,
    -- Nota privada del equipo y bloqueo contra cambios de gente, edicion o borrado.
    notes TEXT NOT NULL DEFAULT '',
    locked INTEGER NOT NULL DEFAULT 0,
    UNIQUE (event_id, name)
  );
  -- Cuantas personas de una invitacion van en cada mesa (varias filas = grupo separado).
  CREATE TABLE IF NOT EXISTS seats (
    invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
    table_id INTEGER NOT NULL REFERENCES tables(id) ON DELETE CASCADE,
    count INTEGER NOT NULL CHECK (count > 0),
    PRIMARY KEY (invitation_id, table_id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    event_id INTEGER NOT NULL REFERENCES events(id) ON DELETE CASCADE,
    key TEXT NOT NULL,
    value TEXT NOT NULL,
    PRIMARY KEY (event_id, key)
  );
`;

export function openDb(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'boda.db'));
  db.exec('PRAGMA journal_mode = WAL; PRAGMA busy_timeout = 5000;');
  migrate(db, dataDir);
  db.exec('PRAGMA foreign_keys = ON;');
  return db;
}

/** Todo o nada. No anidar. */
export function tx<T>(db: Db, fn: () => T): T {
  db.exec('BEGIN IMMEDIATE');
  try {
    const result = fn();
    db.exec('COMMIT');
    return result;
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

export const all = <T>(db: Db, sql: string, ...params: Param[]) => db.prepare(sql).all(...params) as unknown as T[];
export const one = <T>(db: Db, sql: string, ...params: Param[]) => db.prepare(sql).get(...params) as unknown as T | undefined;
export const run = (db: Db, sql: string, ...params: Param[]) => db.prepare(sql).run(...params);
