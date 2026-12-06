import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { SCHEMA, type Db } from './db.js';

const VERSION = 4;

type Row = Record<string, any>;

const rows = (db: Db, sql: string) => db.prepare(sql).all() as Row[];
const exists = (db: Db, table: string) =>
  Boolean(db.prepare("SELECT 1 FROM sqlite_master WHERE type = 'table' AND name = ?").get(table));

/** Crea el esquema o convierte una base v1 (una sola boda, cada persona por separado). */
export function migrate(db: Db, dataDir: string): void {
  const { user_version: version } = db.prepare('PRAGMA user_version').get() as { user_version: number };
  if (version >= VERSION) return;
  const isV1 = exists(db, 'guests');

  if (isV1) {
    const dir = join(dataDir, 'backups');
    mkdirSync(dir, { recursive: true });
    const copy = join(dir, 'antes-v2.db');
    if (!existsSync(copy)) db.prepare('VACUUM INTO ?').run(copy);
  }

  db.exec('PRAGMA foreign_keys = OFF');
  db.exec('BEGIN IMMEDIATE');
  try {
    if (isV1) fromV1(db);
    else if (version >= 2) {
      if (version < 3) toV3(db);
      toV4(db);
    } else db.exec(SCHEMA);
    db.exec(`PRAGMA user_version = ${VERSION}`);
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

/** v3: posicion de cada mesa en el plano (nula hasta que se acomoda). */
function toV3(db: Db): void {
  const columns = rows(db, 'PRAGMA table_info(tables)').map((c) => c.name);
  if (!columns.includes('pos_x')) db.exec('ALTER TABLE tables ADD COLUMN pos_x REAL');
  if (!columns.includes('pos_y')) db.exec('ALTER TABLE tables ADD COLUMN pos_y REAL');
}

/** v4: parentesco de cada invitacion, y nota y bloqueo de cada mesa. */
function toV4(db: Db): void {
  const has = (table: string, column: string) => rows(db, `PRAGMA table_info(${table})`).some((c) => c.name === column);
  if (!has('invitations', 'side')) {
    db.exec("ALTER TABLE invitations ADD COLUMN side TEXT NOT NULL DEFAULT '' CHECK (side IN ('','novio','novia','ambos'))");
  }
  if (!has('tables', 'notes')) db.exec("ALTER TABLE tables ADD COLUMN notes TEXT NOT NULL DEFAULT ''");
  if (!has('tables', 'locked')) db.exec('ALTER TABLE tables ADD COLUMN locked INTEGER NOT NULL DEFAULT 0');
}

function fromV1(db: Db): void {
  const users = rows(db, 'SELECT id FROM users');
  const invitations = rows(db, 'SELECT * FROM invitations');
  const guests = rows(db, 'SELECT * FROM guests ORDER BY id');
  const tables = rows(db, 'SELECT * FROM tables');
  const settings = rows(db, 'SELECT * FROM settings');

  db.exec('DROP TABLE guests; DROP TABLE invitations; DROP TABLE tables; DROP TABLE settings;');
  db.exec("ALTER TABLE users ADD COLUMN name TEXT NOT NULL DEFAULT ''");
  db.exec(SCHEMA);
  if (!users.length && !invitations.length) return;

  const eventId = Number(db.prepare('INSERT INTO events (name, created_at) VALUES (?, ?)').run('Mi boda', Date.now()).lastInsertRowid);
  for (const u of users) {
    db.prepare("INSERT INTO event_members (event_id, user_id, role) VALUES (?, ?, 'dueno')").run(eventId, u.id);
  }

  const setting = db.prepare('INSERT OR REPLACE INTO settings (event_id, key, value) VALUES (?, ?, ?)');
  setting.run(eventId, 'rsvpHeading', JSON.stringify('Nos casamos'));
  for (const s of settings) {
    if (s.key === 'couple') {
      // "Nuestra boda" era el valor por defecto, no el nombre de los novios.
      const couple = JSON.parse(s.value);
      if (couple !== 'Nuestra boda') setting.run(eventId, 'hosts', s.value);
    } else setting.run(eventId, s.key, s.value);
  }

  for (const t of tables) {
    db.prepare('INSERT INTO tables (id, event_id, name, capacity) VALUES (?, ?, ?, ?)').run(t.id, eventId, t.name, t.capacity);
  }

  for (const inv of invitations) {
    const people = guests.filter((g) => g.invitation_id === inv.id);
    const confirmed = people.filter((g) => g.status === 'confirmado');
    const pending = people.filter((g) => g.status === 'pendiente');
    const status = confirmed.length ? 'confirmado' : pending.length || !people.length ? 'pendiente' : 'no_asiste';

    // Lo que ya no tiene campo propio (nombres y alergias) se conserva en las notas.
    const names = people
      .map((g) => g.name as string)
      .filter((n) => n !== inv.name && !n.startsWith('Acompañante'));
    const diets = people.filter((g) => g.diet).map((g) => `${g.name}: ${g.diet}`);
    const notes = [inv.notes, names.length && `Personas: ${names.join(', ')}`, diets.length && `Alimentación: ${diets.join('; ')}`]
      .filter(Boolean)
      .join(' · ');

    db.prepare(
      `INSERT INTO invitations (id, event_id, name, phone, token, grp, notes, passes, status, attending,
         invite_sent_at, reminder_sent_at, table_sent_at, opened_at, responded_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      inv.id,
      eventId,
      inv.name,
      inv.phone,
      inv.token,
      inv.grp,
      notes,
      Math.max(1, people.length),
      status,
      confirmed.length,
      inv.invite_sent_at,
      inv.reminder_sent_at,
      inv.table_sent_at,
      inv.opened_at,
      inv.responded_at,
      inv.created_at,
    );

    const counted = status === 'confirmado' ? confirmed : status === 'pendiente' ? pending : [];
    const perTable = new Map<number, number>();
    for (const g of counted) {
      if (g.table_id !== null) perTable.set(g.table_id, (perTable.get(g.table_id) ?? 0) + 1);
    }
    for (const [tableId, count] of perTable) {
      db.prepare('INSERT INTO seats (invitation_id, table_id, count) VALUES (?, ?, ?)').run(inv.id, tableId, count);
    }
  }
}
