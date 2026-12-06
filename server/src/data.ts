import { all, one, run, type Db } from './db.js';
import { HttpError, newToken, now } from './util.js';

export const STATUSES = ['pendiente', 'confirmado', 'no_asiste'] as const;
export type Status = (typeof STATUSES)[number];
export const MAX_PASSES = 30;
/** Lado de la familia: '' = sin definir. */
export const SIDES = ['', 'novio', 'novia', 'ambos'] as const;
export type Side = (typeof SIDES)[number];

export interface Seat {
  tableId: number;
  count: number;
}

export interface Invitation {
  id: number;
  eventId: number;
  name: string;
  phone: string;
  token: string;
  group: string;
  side: Side;
  notes: string;
  passes: number;
  status: Status;
  attending: number;
  released: string | null;
  inviteSentAt: number | null;
  reminderSentAt: number | null;
  tableSentAt: number | null;
  openedAt: number | null;
  respondedAt: number | null;
  seats: Seat[];
}

export interface Table {
  id: number;
  name: string;
  capacity: number;
  /** Posicion en el plano, de 0 a 1; null mientras la mesa no se haya acomodado. */
  posX: number | null;
  posY: number | null;
  /** Nota privada del equipo: nunca sale en el link del invitado ni en los mensajes. */
  notes: string;
  /** Bloqueada: nadie entra ni sale, y no se edita ni se borra. */
  locked: boolean;
}

export interface InvitationInput {
  name: string;
  phone: string;
  group: string;
  side: Side;
  notes: string;
  passes: number;
}

const COLUMNS = `id, event_id AS eventId, name, phone, token, grp AS "group", side, notes, passes, status, attending, released,
  invite_sent_at AS inviteSentAt, reminder_sent_at AS reminderSentAt, table_sent_at AS tableSentAt,
  opened_at AS openedAt, responded_at AS respondedAt`;

/** Lugares que ocupa el grupo: los que confirmaron, o todos sus pases mientras no responda. */
export const headcount = (i: { status: Status; attending: number; passes: number }) =>
  i.status === 'confirmado' ? i.attending : i.status === 'pendiente' ? i.passes : 0;

const seatsOf = (db: Db, invitationId: number) =>
  all<Seat>(db, 'SELECT table_id AS tableId, count FROM seats WHERE invitation_id = ? ORDER BY table_id', invitationId);

export function listInvitations(db: Db, eventId: number): Invitation[] {
  const seats = new Map<number, Seat[]>();
  for (const s of all<Seat & { invitationId: number }>(
    db,
    `SELECT s.invitation_id AS invitationId, s.table_id AS tableId, s.count FROM seats s
     JOIN invitations i ON i.id = s.invitation_id WHERE i.event_id = ? ORDER BY s.table_id`,
    eventId,
  )) {
    seats.set(s.invitationId, [...(seats.get(s.invitationId) ?? []), { tableId: s.tableId, count: s.count }]);
  }
  return all<Invitation>(db, `SELECT ${COLUMNS} FROM invitations WHERE event_id = ? ORDER BY name COLLATE NOCASE, id`, eventId).map(
    (i) => ({ ...i, seats: seats.get(i.id) ?? [] }),
  );
}

const withSeats = (db: Db, inv: Invitation | undefined) => inv && { ...inv, seats: seatsOf(db, inv.id) };

/** Siempre por evento: un id de otro evento no existe aqui. */
export function requireInvitation(db: Db, eventId: number, id: number): Invitation {
  const inv = withSeats(db, one<Invitation>(db, `SELECT ${COLUMNS} FROM invitations WHERE id = ? AND event_id = ?`, id, eventId));
  if (!inv) throw new HttpError(404, 'La invitación no existe');
  return inv;
}

export const invitationByToken = (db: Db, token: string) =>
  withSeats(db, one<Invitation>(db, `SELECT ${COLUMNS} FROM invitations WHERE token = ?`, token));

const TABLE_COLUMNS = 'id, name, capacity, pos_x AS posX, pos_y AS posY, notes, locked';

/** SQLite guarda el bloqueo como 0/1. */
const asTable = (row: Omit<Table, 'locked'> & { locked: number }): Table => ({ ...row, locked: row.locked !== 0 });

export const listTables = (db: Db, eventId: number) =>
  all<Omit<Table, 'locked'> & { locked: number }>(db, `SELECT ${TABLE_COLUMNS} FROM tables WHERE event_id = ? ORDER BY id`, eventId).map(asTable);

export function requireTable(db: Db, eventId: number, id: number): Table {
  const row = one<Omit<Table, 'locked'> & { locked: number }>(db, `SELECT ${TABLE_COLUMNS} FROM tables WHERE id = ? AND event_id = ?`, id, eventId);
  if (!row) throw new HttpError(404, 'La mesa no existe');
  return asTable(row);
}

/** Una mesa bloqueada no admite cambios. */
export function assertUnlocked(table: Pick<Table, 'name' | 'locked'>): void {
  if (table.locked) throw new HttpError(409, `${table.name} está bloqueada`);
}

/** Primera mesa bloqueada donde esta sentada alguna de estas invitaciones (para no borrarlas). */
export function lockedTableOf(db: Db, eventId: number, invitationIds: number[]): string | undefined {
  if (!invitationIds.length) return undefined;
  return one<{ name: string }>(
    db,
    `SELECT t.name FROM seats s JOIN tables t ON t.id = s.table_id
     WHERE t.locked = 1 AND t.event_id = ? AND s.invitation_id IN (${invitationIds.map(() => '?').join(',')}) ORDER BY t.id LIMIT 1`,
    eventId,
    ...invitationIds,
  )?.name;
}

/** Borrar una invitacion sacaria a su gente de la mesa: no se permite si esa mesa esta bloqueada. */
export function assertNotInLockedTable(db: Db, eventId: number, invitationIds: number[]): void {
  const name = lockedTableOf(db, eventId, invitationIds);
  if (name) throw new HttpError(409, `Hay invitados sentados en ${name}, que está bloqueada`);
}

export const seatedAt = (db: Db, tableId: number) =>
  one<{ n: number }>(db, 'SELECT COALESCE(SUM(count), 0) AS n FROM seats WHERE table_id = ?', tableId)!.n;

export function createInvitation(db: Db, eventId: number, input: InvitationInput): number {
  const result = run(
    db,
    'INSERT INTO invitations (event_id, name, phone, token, grp, side, notes, passes, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
    eventId,
    input.name,
    input.phone,
    newToken(16),
    input.group,
    input.side,
    input.notes,
    input.passes,
    now(),
  );
  return Number(result.lastInsertRowid);
}

/** Cambia la respuesta y libera los lugares que sobren. Llamar dentro de tx(). */
export function setAnswer(db: Db, invitationId: number, status: Status, attending?: number): void {
  const inv = one<{ passes: number; attending: number }>(db, 'SELECT passes, attending FROM invitations WHERE id = ?', invitationId)!;
  const going = status === 'confirmado' ? Math.min(inv.passes, Math.max(1, attending ?? (inv.attending || inv.passes))) : 0;
  run(db, 'UPDATE invitations SET status = ?, attending = ? WHERE id = ?', status, going, invitationId);
  trimSeats(db, invitationId);
}

/** Si el grupo se hizo mas chico, quita lugares (primero de la parte mas pequena) y lo anota para avisar. */
export function trimSeats(db: Db, invitationId: number): void {
  const inv = one<{ status: Status; attending: number; passes: number }>(
    db,
    'SELECT status, attending, passes FROM invitations WHERE id = ?',
    invitationId,
  )!;
  const seats = all<Seat & { name: string }>(
    db,
    `SELECT s.table_id AS tableId, s.count, t.name FROM seats s JOIN tables t ON t.id = s.table_id
     WHERE s.invitation_id = ? ORDER BY s.count, s.table_id DESC`,
    invitationId,
  );
  let excess = seats.reduce((n, s) => n + s.count, 0) - headcount(inv);
  const freed: string[] = [];
  for (const seat of seats) {
    if (excess <= 0) break;
    const out = Math.min(excess, seat.count);
    excess -= out;
    freed.push(`${out} en ${seat.name}`);
    if (out === seat.count) run(db, 'DELETE FROM seats WHERE invitation_id = ? AND table_id = ?', invitationId, seat.tableId);
    else run(db, 'UPDATE seats SET count = count - ? WHERE invitation_id = ? AND table_id = ?', out, invitationId, seat.tableId);
  }
  if (freed.length) run(db, 'UPDATE invitations SET released = ? WHERE id = ?', freed.join(', '), invitationId);
}

/**
 * Mueve personas de una invitacion entre "sin mesa" (null) y mesas, sin pasar la capacidad.
 * Mover una parte separa al grupo; llevarlo a una mesa donde ya hay parte de el lo junta. Llamar dentro de tx().
 */
export function moveSeats(
  db: Db,
  eventId: number,
  invitationId: number,
  count: number,
  from: number | null,
  to: number | null,
): void {
  if (from === to) return;
  const inv = requireInvitation(db, eventId, invitationId);
  const table = to === null ? null : requireTable(db, eventId, to);
  // Una mesa bloqueada no deja entrar ni salir a nadie.
  if (from !== null) assertUnlocked(requireTable(db, eventId, from));
  if (table) assertUnlocked(table);
  const available =
    from === null
      ? headcount(inv) - inv.seats.reduce((n, s) => n + s.count, 0)
      : (inv.seats.find((s) => s.tableId === from)?.count ?? 0);
  if (count > available) {
    throw new HttpError(409, inv.status === 'no_asiste' ? `${inv.name} no asistirá` : `${inv.name} no tiene ${count} personas ahí`);
  }
  if (from !== null) {
    if (count === available) run(db, 'DELETE FROM seats WHERE invitation_id = ? AND table_id = ?', invitationId, from);
    else run(db, 'UPDATE seats SET count = count - ? WHERE invitation_id = ? AND table_id = ?', count, invitationId, from);
  }
  if (table) {
    run(
      db,
      `INSERT INTO seats (invitation_id, table_id, count) VALUES (?, ?, ?)
       ON CONFLICT(invitation_id, table_id) DO UPDATE SET count = count + excluded.count`,
      invitationId,
      table.id,
      count,
    );
    const total = seatedAt(db, table.id);
    if (total > table.capacity) {
      throw new HttpError(409, `No caben: ${table.name} es de ${table.capacity} lugares y quedarían ${total}`);
    }
  }
  run(db, 'UPDATE invitations SET released = NULL WHERE id = ?', invitationId);
}
