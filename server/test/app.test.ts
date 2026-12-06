import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { backup } from '../src/backup.js';
import { parseCsv, parseSide, parseStatus, readFile } from '../src/importer.js';
import { render } from '../src/messages.js';
import { toWhatsApp } from '../src/phone.js';
import { rsvpClosed } from '../src/settings.js';

type Method = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE';
let dir: string;
let ctx: Awaited<ReturnType<typeof buildApp>>;
let cookie: string;
let base: string;

const cookieOf = (res: { headers: Record<string, unknown> }) => String(res.headers['set-cookie']).split(';')[0]!;
const call = async (method: Method, url: string, payload?: object, as: string | null = cookie) => {
  const res = await ctx.app.inject({ method, url, payload, headers: as ? { cookie: as } : {} });
  const json = String(res.headers['content-type']).includes('json');
  return { code: res.statusCode, body: json ? (res.json() as any) : undefined, res };
};
const admin = (method: Method, path: string, payload?: object) => call(method, `${base}${path}`, payload);
const state = async () => (await admin('GET', '/state')).body;
const invite = async (name: string, passes = 1, extra: object = {}) =>
  (await admin('POST', '/invitations', { name, passes, phone: '8112345678', ...extra })).body;
const rsvp = (token: string, payload?: object) => call(payload ? 'POST' : 'GET', `/api/rsvp/${token}`, payload, null);
const move = (invitationId: number, count: number, from: number | null, to: number | null) =>
  admin('POST', '/seat', { moves: [{ invitationId, count, from, to }] });
const login = async (email: string, password: string) =>
  cookieOf(await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email, password } }));

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'boda-'));
  ctx = await buildApp({ dataDir: dir, webDir: join(dir, 'sin-web'), admins: [{ email: 'a@b.mx', password: 'secreta123' }] });
  cookie = await login('A@b.mx', 'secreta123');
  base = `/api/admin/events/${(await call('POST', '/api/admin/events', { name: 'Mi boda' })).body.id}`;
});

afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('utilidades', () => {
  it('normaliza telefonos para wa.me', () => {
    expect(toWhatsApp('81 1234-5678')).toBe('528112345678');
    expect(toWhatsApp('+52 1 81 1234 5678')).toBe('528112345678');
    expect(toWhatsApp('+1 (956) 555-0100')).toBe('19565550100');
    expect(toWhatsApp('12345')).toBeNull();
  });
  it('sustituye variables y deja las desconocidas', () => {
    expect(render('Hola {nombre}, {otra} {toString}', { nombre: 'Ana' })).toBe('Hola Ana, {otra} {toString}');
  });
  it('lee CSV e interpreta estados', () => {
    expect(parseCsv('a;b\r\n"x;1";"di ""hola"""\r\n')).toEqual([['a', 'b'], ['x;1', 'di "hola"']]);
    expect(['Sí', 'confirmado', 'x'].map(parseStatus)).toEqual(Array(3).fill('confirmado'));
    expect(['No', 'no asistirá', 'Canceló'].map(parseStatus)).toEqual(Array(3).fill('no_asiste'));
    expect(['', 'por confirmar', 'no ha contestado', 'sin respuesta'].map(parseStatus)).toEqual(Array(4).fill('pendiente'));
  });
  it('la fecha limite es inclusiva en la zona del evento', () => {
    const at = new Date('2027-01-02T03:00:00Z'); // todavia 1 de enero en Monterrey
    expect(rsvpClosed('2027-01-01', 'America/Monterrey', at)).toBe(false);
    expect(rsvpClosed('2026-12-31', 'America/Monterrey', at)).toBe(true);
  });
});

describe('importar y exportar', () => {
  it('agrupa por familia, cuenta pases, sienta y omite duplicados', async () => {
    const body = {
      rows: [
        ['Ana', 'Pérez', '8112345678', '', 'si', '3'],
        ['Beto', 'Pérez', '', '', '', '3'],
        ['Carla', '', '999', '3', '', ''],
      ],
      mapping: { name: 0, family: 1, phone: 2, passes: 3, status: 4, table: 5 },
    };
    const preview = (await admin('POST', '/import/preview', body)).body;
    expect(preview.map((p: any) => [p.name, p.passes, p.status, p.attending])).toEqual([
      ['Pérez', 2, 'confirmado', 1],
      ['Carla', 3, 'pendiente', 0],
    ]);
    expect(preview[0].notes).toBe('Personas: Ana, Beto');
    expect((await admin('POST', '/import/commit', body)).body.created).toBe(2);
    const s = await state();
    expect(s.tables.map((t: any) => t.name)).toEqual(['Mesa 3']);
    expect(s.invitations.find((i: any) => i.name === 'Pérez').seats[0].count).toBe(1);
    expect((await admin('POST', '/import/commit', body)).body.created).toBe(0);
  });

  it('lo exportado se vuelve a importar igual, incluso con grupos separados', async () => {
    const inv = await invite('Ana', 4, { status: 'confirmado', attending: 3, side: 'novia' });
    await admin('POST', '/tables', { count: 2, capacity: 8 });
    const [a, b] = (await state()).tables;
    await move(inv.id, 2, null, a.id);
    await move(inv.id, 1, null, b.id);
    const { res } = await admin('GET', '/export.xlsx');
    const file = await readFile('invitados.xlsx', res.rawPayload);
    const mapping = { name: 0, phone: 1, passes: 2, group: 3, side: 4, status: 5, attending: 6, table: 7, notes: 8 };
    const [planned] = (await admin('POST', '/import/preview', { rows: file.rows, mapping })).body;
    expect(planned).toMatchObject({ name: 'Ana', passes: 4, status: 'confirmado', attending: 3, side: 'novia' });
    expect(planned.tables).toEqual([{ name: 'Mesa 1', count: 2 }, { name: 'Mesa 2', count: 1 }]);
  });
});

describe('acceso', () => {
  const join_ = async () => {
    const { url } = (await admin('POST', '/team/link')).body;
    return url.split('/unirse/')[1] as string;
  };
  const account = { name: 'Pareja', email: 'pareja@b.mx', password: 'otra-clave-larga' };

  it('exige sesion, rechaza otro origen y frena intentos', async () => {
    expect((await call('GET', `${base}/state`, undefined, null)).code).toBe(401);
    const cross = await ctx.app.inject({
      method: 'POST',
      url: `${base}/released/dismiss`,
      headers: { cookie, origin: 'https://otro.example' },
    });
    expect(cross.statusCode).toBe(403);
    let last = 0;
    for (let i = 0; i < 12; i++) last = (await call('POST', '/api/auth/login', { email: 'a@b.mx', password: 'mala' }, null)).code;
    expect(last).toBe(429);
  });

  it('la pareja se registra con el link, una sola vez, y administra solo ese evento', async () => {
    const otro = (await call('POST', '/api/admin/events', { name: 'XV' })).body.id;
    const token = await join_();
    expect((await call('GET', `/api/join/${token}`, undefined, null)).body.event).toBe('Mi boda');
    expect((await call('POST', `/api/join/${token}`, { ...account, password: 'corta' }, null)).code).toBe(400);
    const joined = await call('POST', `/api/join/${token}`, account, null);
    const partner = cookieOf(joined.res);

    expect((await call('GET', '/api/admin/events', undefined, partner)).body.map((e: any) => e.name)).toEqual(['Mi boda']);
    expect((await call('GET', `${base}/state`, undefined, partner)).code).toBe(200);
    expect((await call('GET', `/api/admin/events/${otro}/state`, undefined, partner)).code).toBe(404);
    expect((await call('GET', `${base}/team`, undefined, partner)).code).toBe(403);
    expect((await call('DELETE', base, { name: 'Mi boda' }, partner)).code).toBe(403);
    expect((await call('POST', `/api/join/${token}`, { ...account, email: 'x@b.mx' }, null)).code).toBe(404);

    const member = (await admin('GET', '/team')).body.find((m: any) => m.role === 'editor');
    await admin('DELETE', `/team/${member.id}`);
    expect((await call('GET', `${base}/state`, undefined, partner)).code).toBe(404);
  });

  it('un link vencido no sirve y una cuenta existente necesita su contraseña', async () => {
    const token = await join_();
    expect((await call('POST', `/api/join/${token}`, { email: 'a@b.mx', password: 'incorrecta-123' }, null)).code).toBe(401);
    ctx.db.exec('UPDATE access_links SET expires_at = 0');
    expect((await call('GET', `/api/join/${token}`, undefined, null)).code).toBe(404);
  });

  it('no deja tocar invitaciones ni mesas de otro evento', async () => {
    const mine = await invite('Ana', 2);
    await admin('POST', '/tables', { capacity: 10 });
    const table = (await state()).tables[0];
    const other = `/api/admin/events/${(await call('POST', '/api/admin/events', { name: 'XV' })).body.id}`;
    expect((await call('PATCH', `${other}/invitations/${mine.id}/answer`, { status: 'no_asiste' })).code).toBe(404);
    expect((await call('PUT', `${other}/tables/${table.id}`, { name: 'x', capacity: 5 })).code).toBe(404);
    const seat = { moves: [{ invitationId: mine.id, count: 1, from: null, to: table.id }] };
    expect((await call('POST', `${other}/seat`, seat)).code).toBe(404);
    await call('DELETE', `${other}/invitations/${mine.id}`);
    expect((await state()).invitations).toHaveLength(1);
  });

  it('cambia la contraseña y borra eventos escribiendo el nombre', async () => {
    const old = await login('a@b.mx', 'secreta123');
    const changed = await call('POST', '/api/auth/password', { current: 'secreta123', next: 'nueva-clave-segura' });
    expect(changed.code).toBe(200);
    expect((await call('GET', '/api/auth/me', undefined, old)).code).toBe(401);
    cookie = cookieOf(changed.res);
    await invite('Ana');
    expect((await admin('DELETE', '', { name: 'otro' })).code).toBe(400);
    expect((await admin('DELETE', '', { name: 'Mi boda' })).code).toBe(200);
    expect((await call('GET', '/api/admin/events')).body).toEqual([]);
  });
});

describe('confirmacion publica', () => {
  it('solo pide asistencia y acompañantes, sin exponer datos privados', async () => {
    const inv = await invite('Ana', 3, { notes: 'secreto' });
    const seen = await rsvp(inv.token);
    expect(JSON.stringify(seen.body)).not.toMatch(/secreto|8112345678/);
    expect(seen.body).toMatchObject({ passes: 3, status: 'pendiente' });

    expect((await rsvp(inv.token, { attending: true, companions: 3 })).code).toBe(400);
    expect((await rsvp(inv.token, { attending: true, companions: 1 })).body).toMatchObject({ status: 'confirmado', attending: 2 });
    expect((await rsvp(inv.token, { attending: false, companions: 1 })).body).toMatchObject({ status: 'no_asiste', attending: 0 });
    const saved = (await state()).invitations[0];
    expect(saved.openedAt).not.toBeNull();
    expect(saved.respondedAt).not.toBeNull();
  });

  it('rechaza token falso y respuestas despues de la fecha', async () => {
    const inv = await invite('Ana');
    expect((await rsvp('nada')).code).toBe(404);
    await admin('PATCH', '/settings', { deadline: '2000-01-01' });
    expect((await rsvp(inv.token, { attending: true })).code).toBe(403);
  });
});

describe('mesas y mensajes', () => {
  it('el grupo va junto, se puede separar y juntar, y libera lugares si bajan', async () => {
    const inv = await invite('Ana', 4);
    await admin('POST', '/tables', { count: 2, capacity: 3 });
    const [a, b] = (await state()).tables;
    const seats = async () => (await state()).invitations[0].seats;

    expect((await move(inv.id, 4, null, a.id)).code).toBe(409);
    expect(await seats()).toEqual([]);
    await admin('PUT', `/tables/${a.id}`, { name: 'Mesa 1', capacity: 6 });
    await move(inv.id, 4, null, a.id);
    await move(inv.id, 1, a.id, b.id);
    expect(await seats()).toEqual([{ tableId: a.id, count: 3 }, { tableId: b.id, count: 1 }]);
    expect((await move(inv.id, 2, b.id, a.id)).code).toBe(409);
    await move(inv.id, 1, b.id, a.id);
    expect(await seats()).toEqual([{ tableId: a.id, count: 4 }]);
    await move(inv.id, 1, a.id, b.id);

    await rsvp(inv.token, { attending: true, companions: 1 });
    expect(await seats()).toEqual([{ tableId: a.id, count: 2 }]);
    expect((await state()).invitations[0].released).toBe('1 en Mesa 2, 1 en Mesa 1');
  });

  it('usa el texto editado con variables y muestra la mesa solo publicada', async () => {
    const inv = await invite('Ana', 3);
    const preview = (await admin('POST', '/messages/preview', { type: 'invitacion', template: '{nombre}|{evento}|{pases}|{acompanantes}' })).body;
    expect(preview).toEqual({ name: 'Ana', text: 'Ana|Mi boda|3 lugares|2 acompañantes' });
    await admin('PATCH', '/settings', { inviteTemplate: 'Qué tal {nombre} {link}', rsvpMessage: 'Te esperamos {nombre}. {mesa}' });
    const [msg] = (await admin('GET', '/messages?type=invitacion')).body;
    expect(msg.text).toContain(`Qué tal Ana http://localhost`);
    expect(msg.number).toBe('528112345678');

    await rsvp(inv.token, { attending: true, companions: 2 });
    await admin('POST', '/tables', { capacity: 10 });
    const table = (await state()).tables[0];
    await move(inv.id, 3, null, table.id);
    expect((await rsvp(inv.token)).body).toMatchObject({ table: '', message: 'Te esperamos Ana. ' });
    await admin('PATCH', '/settings', { tablesPublished: true });
    expect((await rsvp(inv.token)).body.table).toBe('Mesa 1');
    expect((await admin('GET', '/messages?type=mesa')).body[0].text).toContain('Mesa 1');
  });

  it('guarda la posicion de las mesas en el plano y rechaza las de otro evento', async () => {
    await admin('POST', '/tables', { count: 2, capacity: 8 });
    const [a, b] = (await state()).tables;
    expect([a.posX, a.posY]).toEqual([null, null]);

    expect((await admin('POST', '/tables/layout', { positions: [{ id: a.id, x: 0.25, y: 0.5 }, { id: b.id, x: 1, y: 0 }] })).code).toBe(200);
    expect((await state()).tables).toMatchObject([{ posX: 0.25, posY: 0.5 }, { posX: 1, posY: 0 }]);

    await admin('POST', '/tables/layout', { positions: [{ id: a.id, x: null, y: null }] });
    expect((await state()).tables[0]).toMatchObject({ posX: null, posY: null });

    expect((await admin('POST', '/tables/layout', { positions: [{ id: a.id, x: 1.5, y: 0 }] })).code).toBe(400);
    const other = `/api/admin/events/${(await call('POST', '/api/admin/events', { name: 'Otra' })).body.id}`;
    expect((await call('POST', `${other}/tables/layout`, { positions: [{ id: a.id, x: 0.1, y: 0.1 }] })).code).toBe(404);
    expect((await state()).tables[0]).toMatchObject({ posX: null });
  });
});

describe('parentesco', () => {
  it('se guarda al crear y editar, se valida y se cambia en lote', async () => {
    const ana = await invite('Ana', 2, { side: 'novio' });
    const luis = await invite('Luis');
    expect([ana.side, luis.side]).toEqual(['novio', '']);

    const edit = (id: number, side: string) =>
      admin('PUT', `/invitations/${id}`, { name: 'X', passes: 1, side });
    expect((await edit(luis.id, 'novia')).body.side).toBe('novia');
    expect((await edit(luis.id, 'tio')).code).toBe(400);

    await admin('POST', '/invitations/bulk', { action: 'side', ids: [ana.id, luis.id], side: 'ambos' });
    expect((await state()).invitations.map((i: any) => i.side)).toEqual(['ambos', 'ambos']);
    expect((await admin('POST', '/invitations/bulk', { action: 'side', ids: [ana.id], side: 'raro' })).code).toBe(400);
  });

  it('se importa con distintas formas de escribirlo', () => {
    expect(['Novio', 'del novio', 'Novia', 'De la novia', 'Ambos', 'ambas', 'los dos', '', 'primo'].map(parseSide)).toEqual([
      'novio', 'novio', 'novia', 'novia', 'ambos', 'ambos', 'ambos', '', '',
    ]);
  });
});

describe('notas y bloqueo de mesas', () => {
  const setup = async () => {
    const ana = await invite('Ana', 3, { status: 'confirmado', attending: 3 });
    const luis = await invite('Luis', 2, { status: 'confirmado', attending: 2 });
    await admin('POST', '/tables', { count: 2, capacity: 6 });
    const [a, b] = (await state()).tables;
    await move(ana.id, 3, null, a.id);
    return { ana, luis, a, b };
  };
  const tableOf = async (id: number) => (await state()).tables.find((t: any) => t.id === id);

  it('guarda la nota y el bloqueo, y vienen sin bloquear ni nota por defecto', async () => {
    const { a } = await setup();
    expect(await tableOf(a.id)).toMatchObject({ notes: '', locked: false });
    expect((await admin('PATCH', `/tables/${a.id}/meta`, { notes: ' Familia de la novia ', locked: true })).code).toBe(200);
    expect(await tableOf(a.id)).toMatchObject({ notes: 'Familia de la novia', locked: true });
    expect((await admin('PATCH', `/tables/${a.id}/meta`, { notes: 'x'.repeat(301) })).code).toBe(400);
  });

  it('una mesa bloqueada no deja sentar, quitar, editar ni borrar', async () => {
    const { ana, luis, a, b } = await setup();
    await admin('PATCH', `/tables/${a.id}/meta`, { locked: true });

    expect((await move(luis.id, 2, null, a.id)).code).toBe(409);
    expect((await move(ana.id, 3, a.id, null)).code).toBe(409);
    expect((await move(ana.id, 3, a.id, b.id)).code).toBe(409);
    expect((await admin('PUT', `/tables/${a.id}`, { name: 'Otra', capacity: 6 })).code).toBe(409);
    expect((await admin('DELETE', `/tables/${a.id}`)).code).toBe(409);
    const s = await state();
    expect(s.tables).toHaveLength(2);
    expect(s.invitations.find((i: any) => i.id === ana.id).seats).toEqual([{ tableId: a.id, count: 3 }]);
    expect((await move(luis.id, 2, null, b.id)).code).toBe(200);
  });

  it('no deja borrar invitaciones sentadas en una mesa bloqueada, y nota y desbloqueo siguen disponibles', async () => {
    const { ana, luis, a } = await setup();
    await admin('PATCH', `/tables/${a.id}/meta`, { locked: true });

    expect((await admin('DELETE', `/invitations/${ana.id}`)).code).toBe(409);
    expect((await admin('POST', '/invitations/bulk', { action: 'delete', ids: [luis.id, ana.id] })).code).toBe(409);
    expect((await state()).invitations).toHaveLength(2);

    expect((await admin('PATCH', `/tables/${a.id}/meta`, { notes: 'Con nota' })).code).toBe(200);
    expect(await tableOf(a.id)).toMatchObject({ notes: 'Con nota', locked: true });
    await admin('PATCH', `/tables/${a.id}/meta`, { locked: false });
    expect((await admin('DELETE', `/invitations/${ana.id}`)).code).toBe(200);
  });

  it('si un invitado cambia su respuesta, la mesa bloqueada igual libera sus lugares', async () => {
    const { ana, a } = await setup();
    await admin('PATCH', `/tables/${a.id}/meta`, { locked: true });
    await rsvp(ana.token, { attending: true, companions: 0 });
    const inv = (await state()).invitations.find((i: any) => i.id === ana.id);
    expect(inv.seats).toEqual([{ tableId: a.id, count: 1 }]);
    expect(inv.released).toBe('2 en Mesa 1');
  });

  it('la nota de la mesa nunca llega al invitado', async () => {
    const { ana, a } = await setup();
    await admin('PATCH', `/tables/${a.id}/meta`, { notes: 'SECRETO-DEL-EQUIPO' });
    await admin('PATCH', '/settings', { tablesPublished: true });
    const pub = await rsvp(ana.token);
    expect(JSON.stringify(pub.body)).not.toContain('SECRETO-DEL-EQUIPO');
    expect(pub.body.table).toBe('Mesa 1');
    const messages = (await admin('GET', '/messages?type=mesa')).body;
    expect(JSON.stringify(messages)).not.toContain('SECRETO-DEL-EQUIPO');
  });
});

describe('acciones en lote sobre invitaciones', () => {
  it('cambia estado y grupo de varias, y las borra', async () => {
    const [ana, luis, eva] = [await invite('Ana', 2), await invite('Luis', 1), await invite('Eva', 3)];
    const ids = [ana.id, luis.id];

    expect((await admin('POST', '/invitations/bulk', { action: 'answer', ids, status: 'confirmado' })).code).toBe(200);
    expect((await state()).invitations.map((i: any) => [i.name, i.status, i.attending])).toEqual([
      ['Ana', 'confirmado', 2],
      ['Eva', 'pendiente', 0],
      ['Luis', 'confirmado', 1],
    ]);

    await admin('POST', '/invitations/bulk', { action: 'group', ids, group: ' Amigos ' });
    expect((await state()).invitations.map((i: any) => i.group)).toEqual(['Amigos', '', 'Amigos']);

    await admin('POST', '/invitations/bulk', { action: 'delete', ids: [ana.id, eva.id] });
    expect((await state()).invitations.map((i: any) => i.name)).toEqual(['Luis']);
  });

  it('libera lugares si se marca como no asiste y no toca nada si una no existe', async () => {
    const ana = await invite('Ana', 2);
    await admin('POST', '/tables', { capacity: 5 });
    const table = (await state()).tables[0];
    await move(ana.id, 2, null, table.id);

    await admin('POST', '/invitations/bulk', { action: 'answer', ids: [ana.id], status: 'no_asiste' });
    expect((await state()).invitations[0]).toMatchObject({ seats: [], released: '2 en Mesa 1' });

    const res = await admin('POST', '/invitations/bulk', { action: 'delete', ids: [ana.id, 9999] });
    expect(res.code).toBe(404);
    expect((await state()).invitations).toHaveLength(1);
  });

  it('valida la entrada y no llega a invitaciones de otro evento', async () => {
    const ana = await invite('Ana');
    expect((await admin('POST', '/invitations/bulk', { action: 'delete', ids: [] })).code).toBe(400);
    expect((await admin('POST', '/invitations/bulk', { action: 'explotar', ids: [ana.id] })).code).toBe(400);
    expect((await admin('POST', '/invitations/bulk', { action: 'answer', ids: [ana.id], status: 'quizas' })).code).toBe(400);
    const other = `/api/admin/events/${(await call('POST', '/api/admin/events', { name: 'Otra' })).body.id}`;
    expect((await call('POST', `${other}/invitations/bulk`, { action: 'delete', ids: [ana.id] })).code).toBe(404);
    expect((await state()).invitations).toHaveLength(1);
  });
});

describe('migracion desde la v1', () => {
  it('conserva invitaciones, respuestas, mesas y acomodo en el evento "Mi boda"', async () => {
    const old = join(dir, 'v1');
    mkdirSync(old);
    const db = new DatabaseSync(join(old, 'boda.db'));
    db.exec(`
      CREATE TABLE users (id INTEGER PRIMARY KEY, email TEXT NOT NULL UNIQUE, password TEXT NOT NULL);
      CREATE TABLE sessions (token_hash TEXT PRIMARY KEY, user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL);
      CREATE TABLE invitations (id INTEGER PRIMARY KEY, name TEXT, phone TEXT, token TEXT, grp TEXT, notes TEXT,
        invite_sent_at INTEGER, reminder_sent_at INTEGER, table_sent_at INTEGER, opened_at INTEGER, responded_at INTEGER, created_at INTEGER);
      CREATE TABLE tables (id INTEGER PRIMARY KEY, name TEXT UNIQUE, capacity INTEGER);
      CREATE TABLE guests (id INTEGER PRIMARY KEY, invitation_id INTEGER, name TEXT, companion INTEGER, status TEXT, diet TEXT, table_id INTEGER, released_from TEXT);
      CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT);
      INSERT INTO users VALUES (1, 'v1@b.mx', 'x:y');
      INSERT INTO invitations VALUES (7, 'Ana', '811', 'tok7', 'Amigos', '', 5, NULL, NULL, NULL, NULL, 1);
      INSERT INTO invitations VALUES (8, 'Familia Ruiz', '', 'tok8', '', 'nota', NULL, NULL, NULL, NULL, NULL, 1);
      INSERT INTO tables VALUES (3, 'Mesa 1', 10);
      INSERT INTO guests VALUES (1, 7, 'Ana', 0, 'confirmado', '', 3, NULL), (2, 7, 'Acompañante de Ana', 1, 'confirmado', '', 3, NULL),
        (3, 8, 'Luis', 0, 'pendiente', 'sin gluten', NULL, NULL), (4, 8, 'Eva', 0, 'pendiente', '', NULL, NULL);
      INSERT INTO settings VALUES ('couple', '"Sofía y Mateo"'), ('tablesPublished', 'true');
    `);
    db.close();

    const app = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    const all = (sql: string) => app.db.prepare(sql).all().map((r) => ({ ...r }));
    expect(all('SELECT name FROM events')).toEqual([{ name: 'Mi boda' }]);
    expect(all('SELECT user_id, role FROM event_members')).toEqual([{ user_id: 1, role: 'dueno' }]);
    expect(all('SELECT id, token, passes, status, attending, invite_sent_at AS sent FROM invitations ORDER BY id')).toEqual([
      { id: 7, token: 'tok7', passes: 2, status: 'confirmado', attending: 2, sent: 5 },
      { id: 8, token: 'tok8', passes: 2, status: 'pendiente', attending: 0, sent: null },
    ]);
    expect(all('SELECT notes FROM invitations WHERE id = 8')[0]!.notes).toBe('nota · Personas: Luis, Eva · Alimentación: Luis: sin gluten');
    expect(all('SELECT invitation_id, table_id, count FROM seats')).toEqual([{ invitation_id: 7, table_id: 3, count: 2 }]);
    expect(all("SELECT value FROM settings WHERE key = 'hosts'")).toEqual([{ value: '"Sofía y Mateo"' }]);
    expect(all('PRAGMA foreign_key_check')).toEqual([]);
    expect(readdirSync(join(old, 'backups'))).toContain('antes-v2.db');
    await app.app.close();

    // Volver a abrir no migra otra vez.
    const again = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    expect(again.db.prepare('SELECT COUNT(*) AS n FROM events').get()!.n).toBe(1);
    await again.app.close();
  });
});

describe('migracion de la v2 a la v3', () => {
  it('agrega la posicion de las mesas sin perder datos', async () => {
    const old = join(dir, 'v2');
    mkdirSync(old);
    const first = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    first.db.exec(`
      INSERT INTO events (id, name, created_at) VALUES (1, 'Mi boda', 1);
      INSERT INTO tables (id, event_id, name, capacity) VALUES (4, 1, 'Mesa 1', 8);
      ALTER TABLE tables DROP COLUMN pos_x;
      ALTER TABLE tables DROP COLUMN pos_y;
      PRAGMA user_version = 2;
    `);
    await first.app.close();

    const again = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    const rows = again.db.prepare('SELECT id, name, capacity, pos_x, pos_y FROM tables').all().map((r) => ({ ...r }));
    expect(rows).toEqual([{ id: 4, name: 'Mesa 1', capacity: 8, pos_x: null, pos_y: null }]);
    expect(again.db.prepare('PRAGMA user_version').get()!.user_version).toBe(4);
    await again.app.close();
  });

  it('de la v3 agrega parentesco, notas y bloqueo conservando lo que habia', async () => {
    const old = join(dir, 'v3');
    mkdirSync(old);
    const first = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    first.db.exec(`
      INSERT INTO events (id, name, created_at) VALUES (1, 'Mi boda', 1);
      INSERT INTO invitations (id, event_id, name, token, created_at) VALUES (9, 1, 'Ana', 'tok9', 1);
      INSERT INTO tables (id, event_id, name, capacity) VALUES (4, 1, 'Mesa 1', 8);
      ALTER TABLE invitations DROP COLUMN side;
      ALTER TABLE tables DROP COLUMN notes;
      ALTER TABLE tables DROP COLUMN locked;
      PRAGMA user_version = 3;
    `);
    await first.app.close();

    const again = await buildApp({ dataDir: old, webDir: join(dir, 'sin-web'), admins: [] });
    const row = (sql: string) => ({ ...again.db.prepare(sql).get()! });
    expect(row('SELECT name, side FROM invitations')).toEqual({ name: 'Ana', side: '' });
    expect(row('SELECT name, notes, locked FROM tables')).toEqual({ name: 'Mesa 1', notes: '', locked: 0 });
    expect(again.db.prepare('PRAGMA user_version').get()!.user_version).toBe(4);
    expect(() => again.db.exec("UPDATE invitations SET side = 'otro'")).toThrow();
    await again.app.close();
  });
});

describe('colaboracion en vivo', () => {
  type Live = { event: string; data: any };
  const open: { close: () => void }[] = [];

  /** Abre el SSE de una pestana y junta lo que llega. */
  async function listen(client: string, as: string = cookie) {
    if (!ctx.app.server.listening) await ctx.app.listen({ port: 0, host: '127.0.0.1' });
    const { port } = ctx.app.server.address() as { port: number };
    const abort = new AbortController();
    const res = await fetch(`http://127.0.0.1:${port}${base}/live?client=${client}`, { headers: { cookie: as }, signal: abort.signal });
    const events: Live[] = [];
    const stream = { res, events, ended: false, close: () => abort.abort(), waitFor: undefined as unknown as (p: (e: Live) => boolean, ms?: number) => Promise<Live> };
    open.push(stream);
    void (async () => {
      const reader = res.body!.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          for (let i = buffer.indexOf('\n\n'); i >= 0; i = buffer.indexOf('\n\n')) {
            const block = buffer.slice(0, i);
            buffer = buffer.slice(i + 2);
            const name = /^event: (.*)$/m.exec(block)?.[1];
            const data = /^data: (.*)$/m.exec(block)?.[1];
            if (name && data) events.push({ event: name, data: JSON.parse(data) });
          }
        }
      } catch {
        // Cerrada por la prueba.
      }
      stream.ended = true;
    })();
    stream.waitFor = async (match, ms = 2000) => {
      const end = Date.now() + ms;
      for (;;) {
        const found = events.find(match);
        if (found) return found;
        if (Date.now() > end) throw new Error(`No llego: ${JSON.stringify(events)}`);
        await new Promise((r) => setTimeout(r, 20));
      }
    };
    await stream.waitFor((e) => e.event === 'hello');
    return stream;
  }
  const quiet = (ms = 250) => new Promise((r) => setTimeout(r, ms));
  const asClient = (method: Method, url: string, client: string, payload?: object) =>
    ctx.app.inject({ method, url, payload, headers: { cookie, 'x-live-client': client } });

  const partner = async () => {
    const token = ((await admin('POST', '/team/link')).body.url as string).split('/unirse/')[1];
    const joined = await call('POST', `/api/join/${token}`, { name: 'Pareja', email: 'pareja@b.mx', password: 'otra-clave-larga' }, null);
    return cookieOf(joined.res);
  };

  afterEach(() => {
    for (const s of open.splice(0)) s.close();
  });

  it('solo deja entrar a miembros del evento y valida la pestana', async () => {
    expect((await call('GET', `${base}/live?client=pestana-uno`, undefined, null)).code).toBe(401);
    // La pareja es miembro de "Mi boda", no de otro evento del dueno.
    const pareja = await partner();
    const other = (await call('POST', '/api/admin/events', { name: 'XV' })).body.id;
    expect((await call('GET', `/api/admin/events/${other}/live?client=pestana-uno`, undefined, pareja)).code).toBe(404);
    expect((await call('GET', `${base}/live?client=%20mal`)).code).toBe(400);
  });

  it('avisa a la otra pestana de cada cambio, con quien lo hizo y que hizo, y no a la que lo hizo', async () => {
    const ana = await invite('Ana', 2);
    await admin('POST', '/tables', { capacity: 8 });
    const table = (await state()).tables[0];
    const pareja = await partner();
    const mine = await listen('pestana-dueno', cookie);
    const hers = await listen('pestana-pareja', pareja);

    await asClient('PATCH', `${base}/invitations/${ana.id}`, 'pestana-dueno', { phone: '8187654321' });
    const edited = await hers.waitFor((e) => e.event === 'changed');
    expect(edited.data).toMatchObject({ by: { name: 'a' }, text: 'editó a Ana' });

    await asClient('POST', `${base}/seat`, 'pestana-dueno', { moves: [{ invitationId: ana.id, count: 1, from: null, to: table.id }] });
    await hers.waitFor((e) => e.event === 'changed' && e.data.text === `movió a Ana a ${table.name}`);

    await asClient('PATCH', `${base}/tables/${table.id}/meta`, 'pestana-dueno', { locked: true });
    await hers.waitFor((e) => e.data.text === `bloqueó ${table.name}`);

    await quiet();
    expect(mine.events.filter((e) => e.event === 'changed')).toEqual([]);
    // Una consulta o una vista previa no cambian nada, asi que no avisan.
    const before = hers.events.length;
    await asClient('GET', `${base}/state`, 'pestana-dueno');
    await asClient('POST', `${base}/messages/preview`, 'pestana-dueno', { type: 'invitacion', template: 'hola' });
    await quiet();
    expect(hers.events.length).toBe(before);
  });

  it('un cambio que falla no avisa a nadie', async () => {
    const pareja = await partner();
    const hers = await listen('pestana-pareja', pareja);
    expect((await asClient('PUT', `${base}/invitations/9999`, 'pestana-dueno', { name: 'X', passes: 1 })).statusCode).toBe(404);
    await quiet();
    expect(hers.events.filter((e) => e.event === 'changed')).toEqual([]);
  });

  it('cuando un invitado responde desde su link, el equipo lo ve al instante', async () => {
    const ana = await invite('Familia Ruiz', 3);
    const mine = await listen('pestana-dueno');
    await rsvp(ana.token, { attending: true, companions: 1 });
    const seen = await mine.waitFor((e) => e.event === 'changed');
    expect(seen.data).toEqual({ by: { name: 'Familia Ruiz', guest: true }, text: 'confirmó desde su link' });
    await rsvp(ana.token, { attending: false });
    await mine.waitFor((e) => e.data.text === 'avisó que no asistirá');
  });

  it('comparte quien esta conectado, en que pantalla, que edita y que selecciona', async () => {
    const pareja = await partner();
    const mine = await listen('pestana-dueno');
    const hers = await listen('pestana-pareja', pareja);
    await mine.waitFor((e) => e.event === 'presence' && e.data.length === 2);

    const send = (client: string, as: string, payload: object) =>
      ctx.app.inject({ method: 'POST', url: `${base}/presence`, payload: { client, ...payload }, headers: { cookie: as } });
    expect((await send('pestana-pareja', pareja, { view: 'mesas', focus: { kind: 'table', id: 3 }, selection: ['7:libre'] })).json()).toEqual({ ok: true });
    const seen = await mine.waitFor((e) => e.event === 'presence' && e.data.some((p: any) => p.view === 'mesas'));
    expect(seen.data.find((p: any) => p.client === 'pestana-pareja')).toMatchObject({
      user: { name: 'Pareja' },
      view: 'mesas',
      focus: { kind: 'table', id: 3 },
      selection: ['7:libre'],
    });

    // Lo que no se manda no se borra, y null limpia el foco.
    await send('pestana-pareja', pareja, { focus: null });
    await mine.waitFor((e) => e.event === 'presence' && e.data.find((p: any) => p.client === 'pestana-pareja')?.focus === null);
    expect(hers.events.at(-1)!.data.find((p: any) => p.client === 'pestana-pareja').selection).toEqual(['7:libre']);

    // Nadie mueve la presencia de otra persona ni de una pestana que no existe.
    expect((await send('pestana-pareja', cookie, { view: 'x' })).json()).toEqual({ ok: false });
    expect((await send('pestana-nueva1', cookie, { view: 'x' })).json()).toEqual({ ok: false });
    expect((await send('pestana-pareja', pareja, { selection: Array(51).fill('a') })).statusCode).toBe(400);
    expect((await send('pestana-pareja', pareja, { focus: { kind: 'otra', id: 1 } })).statusCode).toBe(400);

    hers.close();
    await mine.waitFor((e) => e.event === 'presence' && e.data.length === 1);
  });

  it('cada persona tiene un maximo de pestanas: la mas vieja cede su lugar', async () => {
    const tabs = [];
    for (let i = 0; i < 6; i++) tabs.push(await listen(`pestana-${i}-abc`));
    await quiet();
    expect(tabs[0]!.ended).toBe(true);
    expect(tabs.slice(1).every((t) => !t.ended)).toBe(true);
    // Reconectar con el mismo id reemplaza la conexion anterior.
    const again = await listen('pestana-3-abc');
    await quiet();
    expect(tabs[3]!.ended).toBe(true);
    expect(again.ended).toBe(false);
  });

  it('cambiar un campo no pisa los otros: la edicion parcial mezcla con lo guardado', async () => {
    const ana = await invite('Ana', 3, { status: 'confirmado', attending: 3, group: 'Amigos' });
    expect((await admin('PATCH', `/invitations/${ana.id}`, { phone: '8187654321' })).body).toMatchObject({ phone: '8187654321', group: 'Amigos' });
    // Otra persona cambia el grupo sin saber del telefono nuevo.
    expect((await admin('PATCH', `/invitations/${ana.id}`, { group: 'Familia', side: 'novia' })).body).toMatchObject({
      phone: '8187654321',
      group: 'Familia',
      side: 'novia',
      name: 'Ana',
      status: 'confirmado',
      attending: 3,
    });
    expect((await admin('PATCH', `/invitations/${ana.id}`, {})).code).toBe(400);
    expect((await admin('PATCH', `/invitations/${ana.id}`, { name: ' ' })).code).toBe(400);
    expect((await admin('PATCH', `/invitations/${ana.id}`, { side: 'tio' })).code).toBe(400);
    expect((await admin('PATCH', `/invitations/9999`, { group: 'x' })).code).toBe(404);
  });

  it('con menos pases libera los lugares que sobran', async () => {
    const ana = await invite('Ana', 3, { status: 'confirmado', attending: 3 });
    await admin('POST', '/tables', { capacity: 8 });
    const table = (await state()).tables[0];
    await move(ana.id, 3, null, table.id);
    const res = await admin('PATCH', `/invitations/${ana.id}`, { passes: 1 });
    expect(res.body).toMatchObject({ passes: 1, attending: 1, seats: [{ tableId: table.id, count: 1 }], released: '2 en Mesa 1' });
  });
});

describe('web compilada', () => {
  it('sirve index.html en la portada y en las rutas de la web, con vista previa en el link', async () => {
    const webDir = join(dir, 'web');
    mkdirSync(join(webDir, 'assets'), { recursive: true });
    writeFileSync(join(webDir, 'index.html'), '<html><head></head><body>app</body></html>');
    writeFileSync(join(webDir, 'assets', 'a.js'), 'ok');
    const inv = await invite('Ana');
    const site = await buildApp({ dataDir: dir, webDir, admins: [] });
    for (const url of ['/', '/e/1/mesas', '/unirse/x', `/i/${inv.token}`]) {
      const res = await site.app.inject(url);
      expect([url, res.statusCode]).toEqual([url, 200]);
      expect(res.body).toContain('app');
    }
    expect((await site.app.inject(`/i/${inv.token}`)).body).toContain('content="Mi boda"');
    expect((await site.app.inject('/assets/a.js')).body).toBe('ok');
    expect((await site.app.inject('/api/nada')).statusCode).toBe(404);
    await site.app.close();
  });
});

describe('respaldo', () => {
  it('deja una copia por dia y conserva las ultimas 30', () => {
    for (let day = 1; day <= 31; day++) backup(ctx.db, dir, new Date(Date.UTC(2027, 0, day, 12)));
    const files = readdirSync(join(dir, 'backups')).sort();
    expect(files).toHaveLength(30);
    expect(files.at(-1)).toBe('boda-2027-01-31.db');
  });
});
