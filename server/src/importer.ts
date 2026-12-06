import { readSheet } from 'read-excel-file/node';
import {
  createInvitation,
  headcount,
  listInvitations,
  MAX_PASSES,
  moveSeats,
  seatedAt,
  setAnswer,
  type Side,
  type Status,
} from './data.js';
import { one, run, tx, type Db } from './db.js';
import { toWhatsApp } from './phone.js';
import { HttpError, normalize } from './util.js';

export const MAX_ROWS = 2000;

export const FIELDS = ['name', 'family', 'phone', 'passes', 'group', 'side', 'status', 'attending', 'notes', 'table'] as const;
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

/** "Novio", "de la novia", "Ambos"... -> lado; lo que no se reconoce queda sin definir. */
export function parseSide(value: string): Side {
  const v = normalize(value).replace(/[.!]/g, '');
  if (/^(ambos|ambas|los dos|comun|ambos lados)/.test(v)) return 'ambos';
  if (/^(novio|del novio|el novio|groom)/.test(v)) return 'novio';
  if (/^(novia|de la novia|la novia|bride)/.test(v)) return 'novia';
  return '';
}

/** "3" -> Mesa 3; "Mesa 1 (3), Mesa 2 (1)" (como lo exporta la app) -> dos partes. */
function parseTables(value: string): { name: string; count?: number }[] {
  return value
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean)
    .map((part) => {
      const match = /^(.*?)\s*\((\d+)\)$/.exec(part);
      const name = (match ? match[1]! : part).slice(0, 40);
      return { name: /^\d+$/.test(name) ? `Mesa ${name}` : name, count: match ? Number(match[2]) : undefined };
    });
}

export interface Planned {
  name: string;
  phone: string;
  group: string;
  side: Side;
  notes: string;
  passes: number;
  status: Status;
  attending: number;
  tables: { name: string; count: number }[];
  warnings: string[];
  duplicate: boolean;
}

/**
 * Convierte filas en invitaciones. Con columna "familia" las filas que la comparten forman una sola
 * invitacion (una persona por fila); sin ella cada fila es una, con sus pases.
 */
export function planImport(db: Db, eventId: number, rows: string[][], mapping: Mapping): Planned[] {
  if (mapping.name === undefined) throw new HttpError(400, 'Indica qué columna tiene el nombre');
  const cell = (row: string[], field: Field) => {
    const column = mapping[field];
    return column === undefined ? '' : (row[column] ?? '').trim();
  };
  const number = (row: string[], field: Field) => Math.max(0, Math.floor(Number(cell(row, field))) || 0);

  const groups = new Map<string, string[][]>();
  rows.forEach((row, i) => {
    if (!cell(row, 'name')) return;
    const family = normalize(cell(row, 'family'));
    const key = family ? `f:${family}` : `r:${i}`;
    groups.set(key, [...(groups.get(key) ?? []), row]);
  });

  const existing = listInvitations(db, eventId);
  const names = new Set(existing.map((i) => normalize(i.name)));
  const phones = new Set(existing.map((i) => toWhatsApp(i.phone)).filter(Boolean));

  return [...groups.values()].map((members) => {
    const first = (field: Field) => members.map((r) => cell(r, field)).find(Boolean) ?? '';
    const name = (first('family') || cell(members[0]!, 'name')).slice(0, 120);
    const phone = first('phone').slice(0, 40);
    const warnings: string[] = [];

    const declared = Math.max(members.length, ...members.map((r) => number(r, 'passes')));
    const passes = Math.min(MAX_PASSES, declared);
    if (declared > MAX_PASSES) warnings.push(`Se limitó a ${MAX_PASSES} pases`);

    const statuses = members.map((r) => parseStatus(cell(r, 'status')));
    const yes = statuses.filter((s) => s === 'confirmado').length;
    const status: Status = yes ? 'confirmado' : statuses.every((s) => s === 'no_asiste') ? 'no_asiste' : 'pendiente';
    let attending = 0;
    if (status === 'confirmado') {
      // Una sola fila confirmada vale por todos sus pases; varias filas se cuentan una por una.
      attending = Math.min(passes, number(members[0]!, 'attending') || (members.length === 1 ? passes : yes));
    }

    const seats = new Map<string, number>();
    const going = headcount({ status, attending, passes });
    let free = going;
    members.forEach((row, i) => {
      for (const t of parseTables(cell(row, 'table'))) {
        if (members.length > 1 && statuses[i] === 'no_asiste') continue;
        const count = Math.min(free, t.count ?? (members.length === 1 ? going : 1));
        if (count > 0) seats.set(t.name, (seats.get(t.name) ?? 0) + count);
        free -= count;
      }
    });

    const others = members.length > 1 ? members.map((r) => cell(r, 'name')).filter((n) => n !== name) : [];
    const notes = [first('notes'), others.length ? `Personas: ${others.join(', ')}` : ''].filter(Boolean).join(' · ');

    const valid = toWhatsApp(phone);
    if (!phone) warnings.push('Sin teléfono');
    else if (!valid) warnings.push('Teléfono no válido');
    const duplicate = names.has(normalize(name));
    if (duplicate) warnings.push('Ya existe una invitación con ese nombre');
    else if (valid && phones.has(valid)) warnings.push('Teléfono repetido');
    names.add(normalize(name));
    if (valid) phones.add(valid);

    return {
      name,
      phone,
      group: first('group').slice(0, 60),
      side: parseSide(first('side')),
      notes: notes.slice(0, 500),
      passes,
      status,
      attending,
      tables: [...seats].map(([table, count]) => ({ name: table, count })),
      warnings,
      duplicate,
    };
  });
}

export function commitImport(db: Db, eventId: number, planned: Planned[], defaultCapacity: number): number {
  return tx(db, () => {
    for (const p of planned) {
      const id = createInvitation(db, eventId, p);
      setAnswer(db, id, p.status, p.attending);
      for (const t of p.tables) {
        run(db, 'INSERT OR IGNORE INTO tables (event_id, name, capacity) VALUES (?, ?, ?)', eventId, t.name, defaultCapacity);
        const table = one<{ id: number }>(db, 'SELECT id FROM tables WHERE event_id = ? AND name = ?', eventId, t.name)!;
        // Lo que ya venia acomodado en el archivo manda: si no cabe, la mesa crece.
        run(db, 'UPDATE tables SET capacity = MAX(capacity, ?) WHERE id = ?', seatedAt(db, table.id) + t.count, table.id);
        moveSeats(db, eventId, id, t.count, null, table.id);
      }
    }
    return planned.length;
  });
}
