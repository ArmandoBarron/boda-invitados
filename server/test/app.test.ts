import { mkdirSync, mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildApp } from '../src/app.js';
import { backup } from '../src/backup.js';
import { parseCsv, parseStatus, readFile } from '../src/importer.js';
import { toWhatsApp, waLink } from '../src/phone.js';
import { rsvpClosed } from '../src/settings.js';

let dir: string;
let ctx: Awaited<ReturnType<typeof buildApp>>;
let cookie: string;

const call = async (method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', url: string, payload?: object, auth = true) => {
  const res = await ctx.app.inject({ method, url, payload, headers: auth ? { cookie } : {} });
  const json = String(res.headers['content-type']).includes('json');
  return { code: res.statusCode, body: json ? (res.json() as any) : undefined, res };
};
const state = async () => (await call('GET', '/api/admin/state')).body;
const family = (names: string[], extra: object = {}) => ({
  name: `Familia ${names[0]}`,
  phone: '8112345678',
  guests: names.map((name, i) => ({ name, companion: i > 0 })),
  ...extra,
});

beforeEach(async () => {
  dir = mkdtempSync(join(tmpdir(), 'boda-'));
  ctx = await buildApp({ dataDir: dir, webDir: join(dir, 'sin-web'), admins: [{ email: 'a@b.mx', password: 'secreta123' }] });
  const login = await ctx.app.inject({ method: 'POST', url: '/api/auth/login', payload: { email: 'A@b.mx', password: 'secreta123' } });
  cookie = String(login.headers['set-cookie']).split(';')[0]!;
});

afterEach(async () => {
  await ctx.app.close();
  rmSync(dir, { recursive: true, force: true });
});

describe('telefonos', () => {
  it('normaliza para wa.me', () => {
    expect(toWhatsApp('81 1234-5678')).toBe('528112345678');
    expect(toWhatsApp('+52 1 81 1234 5678')).toBe('528112345678');
    expect(toWhatsApp('+1 (956) 555-0100')).toBe('19565550100');
    expect(toWhatsApp('12345')).toBeNull();
    expect(waLink('8112345678', 'Hola & adiós')).toBe('https://wa.me/528112345678?text=Hola%20%26%20adi%C3%B3s');
  });
});

describe('importador', () => {
  it('lee CSV con comillas y punto y coma', () => {
    expect(parseCsv('a;b\r\n"x;1";"di ""hola"""\r\n')).toEqual([['a', 'b'], ['x;1', 'di "hola"']]);
  });

  it('interpreta estados', () => {
    expect(['Sí', 'confirmado', 'x'].map(parseStatus)).toEqual(Array(3).fill('confirmado'));
    expect(['No', 'no asistirá', 'Canceló'].map(parseStatus)).toEqual(Array(3).fill('no_asiste'));
    expect(['', 'por confirmar', 'no ha contestado', 'sin respuesta'].map(parseStatus)).toEqual(Array(4).fill('pendiente'));
  });

  it('agrupa por familia, completa pases, sienta y omite duplicados', async () => {
    const body = {
      rows: [
        ['Ana', 'Pérez', '8112345678', '', 'si', '3'],
        ['Beto', 'Pérez', '', '', '', '3'],
        ['Carla', '', '999', '3', '', ''],
      ],
      mapping: { name: 0, family: 1, phone: 2, passes: 3, status: 4, table: 5 },
    };
    const preview = (await call('POST', '/api/admin/import/preview', body)).body;
    expect(preview.map((p: any) => [p.name, p.guests.length])).toEqual([['Pérez', 2], ['Carla', 3]]);
    expect(preview[1].warnings).toContain('Teléfono no válido');
    expect((await call('POST', '/api/admin/import/commit', body)).body.created).toBe(2);
    expect((await state()).tables.map((t: any) => t.name)).toEqual(['Mesa 3']);
    expect((await call('POST', '/api/admin/import/commit', body)).body.created).toBe(0);
  });

  it('lee de vuelta el Excel exportado', async () => {
    await call('POST', '/api/admin/invitations', family(['Ana', 'Beto']));
    const { res } = await call('GET', '/api/admin/export.xlsx');
    const file = await readFile('invitados.xlsx', res.rawPayload);
    expect(file.headers[0]).toBe('Nombre');
    expect(file.rows.map((r) => r[0])).toEqual(['Ana', 'Beto']);
  });
});

describe('acceso', () => {
  it('exige sesion y rechaza otro origen', async () => {
    expect((await call('GET', '/api/admin/state', undefined, false)).code).toBe(401);
    const cross = await ctx.app.inject({
      method: 'POST',
      url: '/api/admin/released/dismiss',
      headers: { cookie, origin: 'https://otro.example' },
    });
    expect(cross.statusCode).toBe(403);
  });

  it('frena los intentos de contraseña', async () => {
    let last = 0;
    for (let i = 0; i < 12; i++) {
      last = (await call('POST', '/api/auth/login', { email: 'a@b.mx', password: 'mala' }, false)).code;
    }
    expect(last).toBe(429);
  });
});

describe('confirmacion publica', () => {
  it('confirma, nombra acompañantes y no expone datos privados', async () => {
    const inv = (await call('POST', '/api/admin/invitations', family(['Ana', 'Acompañante'], { notes: 'secreto' }))).body;
    const url = `/api/rsvp/${inv.token}`;
    const seen = await call('GET', url, undefined, false);
    expect(JSON.stringify(seen.body)).not.toMatch(/secreto|8112345678/);

    const [ana, plus] = inv.guests;
    const answer = {
      guests: [
        { id: ana.id, status: 'confirmado', name: 'Otro nombre' },
        { id: plus.id, status: 'confirmado', name: 'Luis', diet: 'vegetariano' },
      ],
    };
    const done = await call('POST', url, answer, false);
    expect(done.body.guests.map((g: any) => g.name)).toEqual(['Ana', 'Luis']);
    const saved = (await state()).invitations[0];
    expect(saved.openedAt).not.toBeNull();
    expect(saved.respondedAt).not.toBeNull();
  });

  it('no deja responder por otros, ni con token falso, ni despues de la fecha', async () => {
    const a = (await call('POST', '/api/admin/invitations', family(['Ana']))).body;
    const b = (await call('POST', '/api/admin/invitations', family(['Beto']))).body;
    const foreign = { guests: [{ id: b.guests[0].id, status: 'confirmado' }] };
    expect((await call('POST', `/api/rsvp/${a.token}`, foreign, false)).code).toBe(400);
    expect((await call('GET', '/api/rsvp/nada', undefined, false)).code).toBe(404);
    await call('PATCH', '/api/admin/settings', { deadline: '2000-01-01' });
    expect((await call('POST', `/api/rsvp/${b.token}`, foreign, false)).code).toBe(403);
  });

  it('la fecha limite es inclusiva en la zona de la boda', () => {
    const at = new Date('2027-01-02T03:00:00Z'); // todavia 1 de enero en Monterrey
    expect(rsvpClosed('2027-01-01', 'America/Monterrey', at)).toBe(false);
    expect(rsvpClosed('2026-12-31', 'America/Monterrey', at)).toBe(true);
  });
});

describe('mesas y mensajes', () => {
  it('respeta la capacidad, libera al no asistir y avisa la mesa solo publicada', async () => {
    const inv = (await call('POST', '/api/admin/invitations', family(['Ana', 'Beto', 'Caro']))).body;
    const ids = inv.guests.map((g: any) => g.id);
    await call('POST', '/api/admin/tables', { capacity: 2 });
    const table = (await state()).tables[0];
    expect((await call('POST', '/api/admin/seat', { guestIds: ids, tableId: table.id })).code).toBe(409);
    expect((await state()).invitations[0].guests.every((g: any) => g.tableId === null)).toBe(true);

    expect((await call('POST', '/api/admin/seat', { guestIds: ids.slice(0, 2), tableId: table.id })).code).toBe(200);
    await call('PATCH', `/api/admin/guests/${ids[0]}`, { status: 'confirmado' });
    await call('PATCH', `/api/admin/guests/${ids[1]}`, { status: 'no_asiste' });
    const beto = (await state()).invitations[0].guests[1];
    expect([beto.tableId, beto.releasedFrom]).toEqual([null, 'Mesa 1']);

    const rsvp = () => call('GET', `/api/rsvp/${inv.token}`, undefined, false);
    expect((await rsvp()).body.guests[0].table).toBeNull();
    await call('PATCH', '/api/admin/settings', { tablesPublished: true });
    expect((await rsvp()).body.guests[0].table).toBe('Mesa 1');

    const [msg] = (await call('GET', '/api/admin/messages?type=mesa')).body;
    expect(msg.text).toContain('Ana: Mesa 1');
    expect(msg.url).toMatch(/^https:\/\/wa\.me\/528112345678\?text=/);
  });
});

describe('web compilada', () => {
  it('sirve index.html en la portada y en las rutas de la web, con vista previa en el link', async () => {
    const webDir = join(dir, 'web');
    mkdirSync(join(webDir, 'assets'), { recursive: true });
    writeFileSync(join(webDir, 'index.html'), '<html><head></head><body>app</body></html>');
    writeFileSync(join(webDir, 'assets', 'a.js'), 'ok');
    const site = await buildApp({ dataDir: join(dir, 'sitio'), webDir });
    for (const url of ['/', '/invitados', '/i/abc']) {
      const res = await site.app.inject(url);
      expect([url, res.statusCode]).toEqual([url, 200]);
      expect(res.body).toContain('app');
    }
    expect((await site.app.inject('/i/abc')).body).toContain('og:title');
    expect((await site.app.inject('/assets/a.js')).body).toBe('ok');
    expect((await site.app.inject('/api/nada')).statusCode).toBe(404);
    await site.app.close();
  });
});

describe('respaldo', () => {
  it('deja una copia por dia y conserva las ultimas 30', () => {
    for (let day = 1; day <= 31; day++) backup(ctx.db, dir, new Date(Date.UTC(2027, 0, day, 12)));
    backup(ctx.db, dir, new Date('2027-01-31T20:00:00Z'));
    const files = readdirSync(join(dir, 'backups')).sort();
    expect(files).toHaveLength(30);
    expect(files.at(-1)).toBe('boda-2027-01-31.db');
  });
});
