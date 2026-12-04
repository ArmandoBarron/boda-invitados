import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';

export type Db = DatabaseSync;
type Param = string | number | null;

export function openDb(dataDir: string): Db {
  mkdirSync(dataDir, { recursive: true });
  const db = new DatabaseSync(join(dataDir, 'boda.db'));
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY,
      email TEXT NOT NULL UNIQUE,
      password TEXT NOT NULL
    );
    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS invitations (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      phone TEXT NOT NULL DEFAULT '',
      token TEXT NOT NULL UNIQUE,
      grp TEXT NOT NULL DEFAULT '',
      notes TEXT NOT NULL DEFAULT '',
      invite_sent_at INTEGER,
      reminder_sent_at INTEGER,
      table_sent_at INTEGER,
      opened_at INTEGER,
      responded_at INTEGER,
      created_at INTEGER NOT NULL
    );
    CREATE TABLE IF NOT EXISTS tables (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL UNIQUE,
      capacity INTEGER NOT NULL
    );
    -- Un invitado = un lugar. Los pases de una invitacion son sus filas aqui.
    CREATE TABLE IF NOT EXISTS guests (
      id INTEGER PRIMARY KEY,
      invitation_id INTEGER NOT NULL REFERENCES invitations(id) ON DELETE CASCADE,
      name TEXT NOT NULL,
      companion INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'pendiente' CHECK (status IN ('pendiente','confirmado','no_asiste')),
      diet TEXT NOT NULL DEFAULT '',
      table_id INTEGER REFERENCES tables(id) ON DELETE SET NULL,
      released_from TEXT
    );
    CREATE INDEX IF NOT EXISTS guests_invitation ON guests(invitation_id);
    CREATE TABLE IF NOT EXISTS settings (
      key TEXT PRIMARY KEY,
      value TEXT NOT NULL
    );
  `);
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
