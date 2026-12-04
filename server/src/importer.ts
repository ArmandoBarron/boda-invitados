import { readSheet } from 'read-excel-file/node';
import { addGuest, createInvitation, listInvitations, seatGuests, type Status } from './data.js';
import { one, run, tx, type Db } from './db.js';
import { toWhatsApp } from './phone.js';
import { HttpError, normalize } from './util.js';

export const MAX_ROWS = 2000;
const MAX_SEATS = 30;

export const FIELDS = ['name', 'family', 'phone', 'passes', 'group', 'status', 'diet', 'notes', 'table'] as const;
export type Field = (typeof FIELDS)[number];
/** Campo -> indice de columna. */
export type Mapping = Partial<Record<Field, number>>;

export function parseCsv(text: string): string[][] {
  const clean = text.replace(/^﻿/, '');
  const firstLine = clean.split(/\r?\n/, 1)[0]!;
  const delimiter = [',', ';', '\t'].sort((a, b) => firstLine.split(b).length - firstLine.split(a).length)[0]!;
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < clean.length; i++) {
    const c = clean[i]!;
    if (quoted) {
      if (c !== '"') cell += c;
      else if (clean[i + 1] === '"') cell += clean[++i];
      else quoted = false;
    } else if (c === '"' && cell === '') quoted = true;
    else if (c === delimiter) {
      row.push(cell);
      cell = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && clean[i + 1] === '\n') i++;
      rows.push([...row, cell]);
      row = [];
      cell = '';
    } else cell += c;
  }
  if (cell !== '' || row.length) rows.push([...row, cell]);
  return rows;
}

/** Primera hoja de un .xlsx, o un .csv. La primera fila no vacia son los encabezados. */
export async function readFile(filename: string, buffer: Buffer): Promise<{ headers: string[]; rows: string[][] }> {
  let raw: unknown[][];
  if (/\.xlsx$/i.test(filename)) {
    try {
      raw = await readSheet(buffer);
    } catch {
      throw new HttpError(400, 'No se pudo leer el archivo de Excel');
    }
  } else if (/\.(csv|tsv|txt)$/i.test(filename)) {
    const utf8 = buffer.toString('utf8');
    // Excel en Windows suele guardar CSV en Latin-1.
    raw = parseCsv(utf8.includes('�') ? buffer.toString('latin1') : utf8);
  } else {
    throw new HttpError(400, 'Usa un archivo .xlsx o .csv');
  }
  const table = raw
    .map((r) => r.map((c) => (c === null || c === undefined ? '' : String(c).trim())))
    .filter((r) => r.some((c) => c !== ''));
  if (table.length < 2) throw new HttpError(400, 'El archivo no tiene filas de invitados');
  if (table.length - 1 > MAX_ROWS) throw new HttpError(400, `Máximo ${MAX_ROWS} filas por archivo`);
  const width = Math.max(...table.map((r) => r.length));
  const pad = (r: string[]) => Array.from({ length: width }, (_, i) => r[i] ?? '');
  const [headers, ...rows] = table.map(pad);
  return { headers: headers!.map((h, i) => h || `Columna ${i + 1}`), rows };
}

export function parseStatus(value: string): Status {
  const v = normalize(value).replace(/[.!]/g, '');
  if (/^no (se|confirmad|ha |contest|respond)/.test(v)) return 'pendiente';
  if (/^(no\b|declin|cancel|rechaz)/.test(v)) return 'no_asiste';
  if (/^(si\b|confirm|asist|ok$|x$|yes$|✓|✔|✅)/.test(v)) return 'confirmado';
  return 'pendiente';
}

export interface Planned {
  name: string;
  phone: string;
  group: string;
  notes: string;
  guests: { name: string; companion: boolean; status: Status; diet: string; table: string }[];
  warnings: string[];
  duplicate: boolean;
}

/**
 * Convierte filas en invitaciones. Con columna "familia" las filas que la comparten forman una sola
 * invitacion; sin ella cada fila es una. "pases" agrega acompanantes hasta completar el numero.
 */
export function planImport(db: Db, rows: string[][], mapping: Mapping): Planned[] {
  if (mapping.name === undefined) throw new HttpError(400, 'Indica qué columna tiene el nombre');
  const cell = (row: string[], field: Field) => {
    const column = mapping[field];
    return column === undefined ? '' : (row[column] ?? '').trim();
  };

  const groups = new Map<string, string[][]>();
  rows.forEach((row, i) => {
    if (!cell(row, 'name')) return;
    const family = normalize(cell(row, 'family'));
    const key = family ? `f:${family}` : `r:${i}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  });

  const existing = listInvitations(db);
  const names = new Set(existing.map((i) => normalize(i.name)));
  const phones = new Set(existing.map((i) => toWhatsApp(i.phone)).filter(Boolean));

  return [...groups.values()].map((members) => {
    const first = (field: Field) => members.map((r) => cell(r, field)).find(Boolean) ?? '';
    const name = (first('family') || cell(members[0]!, 'name')).slice(0, 120);
    const phone = first('phone').slice(0, 40);
    const warnings: string[] = [];

    const guests = members.map((r) => ({
      name: cell(r, 'name').slice(0, 120),
      companion: false,
      status: parseStatus(cell(r, 'status')),
      diet: cell(r, 'diet').slice(0, 200),
      table: cell(r, 'table').slice(0, 40),
    }));

    const passes = Math.max(0, ...members.map((r) => Math.floor(Number(cell(r, 'passes'))) || 0));
    if (Math.max(passes, guests.length) > MAX_SEATS) warnings.push(`Se limitó a ${MAX_SEATS} pases`);
    guests.splice(MAX_SEATS);
    while (guests.length < Math.min(passes, MAX_SEATS)) {
      guests.push({ ...guests[0]!, name: `Acompañante de ${name}`.slice(0, 120), companion: true, diet: '' });
    }

    const number = toWhatsApp(phone);
    if (!phone) warnings.push('Sin teléfono');
    else if (!number) warnings.push('Teléfono no válido');
    const duplicate = names.has(normalize(name));
    if (duplicate) warnings.push('Ya existe una invitación con ese nombre');
    else if (number && phones.has(number)) warnings.push('Teléfono repetido');
    names.add(normalize(name));
    if (number) phones.add(number);

    return {
      name,
      phone,
      group: first('group').slice(0, 60),
      notes: first('notes').slice(0, 500),
      guests,
      warnings,
      duplicate,
    };
  });
}

/** "3" -> "Mesa 3" */
const tableName = (raw: string) => (/^\d+$/.test(raw) ? `Mesa ${raw}` : raw);

export function commitImport(db: Db, planned: Planned[], defaultCapacity: number): number {
  return tx(db, () => {
    const seats = new Map<string, number[]>();
    for (const p of planned) {
      const invitationId = createInvitation(db, p);
      for (const g of p.guests) {
        const id = addGuest(db, invitationId, g);
        if (g.table && g.status !== 'no_asiste') {
          const name = tableName(g.table);
          seats.set(name, [...(seats.get(name) ?? []), id]);
        }
      }
    }
    // Lo que ya venia acomodado en el archivo manda: si no cabe, la mesa crece.
    for (const [name, ids] of seats) {
      run(db, 'INSERT OR IGNORE INTO tables (name, capacity) VALUES (?, ?)', name, defaultCapacity);
      const { id } = one<{ id: number }>(db, 'SELECT id FROM tables WHERE name = ?', name)!;
      const { n } = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM guests WHERE table_id = ?', id)!;
      run(db, 'UPDATE tables SET capacity = MAX(capacity, ?) WHERE id = ?', n + ids.length, id);
      seatGuests(db, ids, id);
    }
    return planned.length;
  });
}
