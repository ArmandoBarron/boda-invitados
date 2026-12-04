import { all, one, run, type Db } from './db.js';
import { HttpError, newToken, now } from './util.js';

export type Status = 'pendiente' | 'confirmado' | 'no_asiste';

export interface Guest {
  id: number;
  invitationId: number;
  name: string;
  companion: boolean;
  status: Status;
  diet: string;
  tableId: number | null;
  releasedFrom: string | null;
}

export interface Invitation {
  id: number;
  name: string;
  phone: string;
  token: string;
  group: string;
  notes: string;
  inviteSentAt: number | null;
  reminderSentAt: number | null;
  tableSentAt: number | null;
  openedAt: number | null;
  respondedAt: number | null;
  guests: Guest[];
}

export interface Table {
  id: number;
  name: string;
  capacity: number;
}

const GUEST_COLUMNS = `id, invitation_id AS invitationId, name, companion, status, diet,
  table_id AS tableId, released_from AS releasedFrom`;
const INVITATION_COLUMNS = `id, name, phone, token, grp AS "group", notes, invite_sent_at AS inviteSentAt,
  reminder_sent_at AS reminderSentAt, table_sent_at AS tableSentAt, opened_at AS openedAt, responded_at AS respondedAt`;

const toGuest = (g: Guest): Guest => ({ ...g, companion: Boolean(g.companion) });

export function listInvitations(db: Db): Invitation[] {
  const byInvitation = new Map<number, Guest[]>();
  for (const g of all<Guest>(db, `SELECT ${GUEST_COLUMNS} FROM guests ORDER BY id`)) {
    const list = byInvitation.get(g.invitationId) ?? [];
    list.push(toGuest(g));
    byInvitation.set(g.invitationId, list);
  }
  return all<Invitation>(db, `SELECT ${INVITATION_COLUMNS} FROM invitations ORDER BY name COLLATE NOCASE, id`).map(
    (i) => ({ ...i, guests: byInvitation.get(i.id) ?? [] }),
  );
}

export function getInvitation(db: Db, where: 'id' | 'token', value: number | string): Invitation | undefined {
  const inv = one<Invitation>(db, `SELECT ${INVITATION_COLUMNS} FROM invitations WHERE ${where} = ?`, value);
  if (!inv) return undefined;
  const guests = all<Guest>(db, `SELECT ${GUEST_COLUMNS} FROM guests WHERE invitation_id = ? ORDER BY id`, inv.id);
  return { ...inv, guests: guests.map(toGuest) };
}

export const listTables = (db: Db) => all<Table>(db, 'SELECT id, name, capacity FROM tables ORDER BY id');

export function createInvitation(db: Db, input: { name: string; phone: string; group: string; notes: string }): number {
  const result = run(
    db,
    'INSERT INTO invitations (name, phone, token, grp, notes, created_at) VALUES (?, ?, ?, ?, ?, ?)',
    input.name,
    input.phone,
    newToken(16),
    input.group,
    input.notes,
    now(),
  );
  return Number(result.lastInsertRowid);
}

export function addGuest(
  db: Db,
  invitationId: number,
  g: { name: string; companion: boolean; status?: Status; diet?: string },
): number {
  const result = run(
    db,
    'INSERT INTO guests (invitation_id, name, companion, status, diet) VALUES (?, ?, ?, ?, ?)',
    invitationId,
    g.name,
    g.companion ? 1 : 0,
    g.status ?? 'pendiente',
    g.diet ?? '',
  );
  return Number(result.lastInsertRowid);
}

/** Cambia el estado; quien no asiste libera su lugar y queda anotado para avisar en Mesas. */
export function setStatus(db: Db, guestId: number, status: Status): void {
  if (status === 'no_asiste') {
    run(
      db,
      `UPDATE guests SET released_from = COALESCE((SELECT name FROM tables WHERE tables.id = guests.table_id), released_from),
         table_id = NULL, status = ? WHERE id = ?`,
      status,
      guestId,
    );
  } else {
    run(db, 'UPDATE guests SET status = ?, released_from = NULL WHERE id = ?', status, guestId);
  }
}

/** Sienta (o levanta, con tableId null) a varios invitados sin pasar la capacidad. Llamar dentro de tx(). */
export function seatGuests(db: Db, guestIds: number[], tableId: number | null): void {
  const table = tableId === null ? null : one<Table>(db, 'SELECT id, name, capacity FROM tables WHERE id = ?', tableId);
  if (table === undefined) throw new HttpError(404, 'La mesa no existe');
  for (const id of new Set(guestIds)) {
    const guest = one<{ name: string; status: Status }>(db, 'SELECT name, status FROM guests WHERE id = ?', id);
    if (!guest) throw new HttpError(404, 'El invitado no existe');
    if (table && guest.status === 'no_asiste') throw new HttpError(409, `${guest.name} no asistirá`);
    run(db, 'UPDATE guests SET table_id = ?, released_from = NULL WHERE id = ?', tableId, id);
  }
  if (table) {
    const { n } = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM guests WHERE table_id = ?', table.id)!;
    if (n > table.capacity) {
      throw new HttpError(409, `No caben: ${table.name} es de ${table.capacity} lugares y quedarían ${n}`);
    }
  }
}
