import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { describeChange } from './activity.js';
import { requireUser, type User } from './auth.js';
import type { Config } from './config.js';
import {
  assertNotInLockedTable,
  assertUnlocked,
  createInvitation,
  listInvitations,
  listTables,
  MAX_PASSES,
  moveSeats,
  requireInvitation,
  requireTable,
  seatedAt,
  setAnswer,
  SIDES,
  STATUSES,
} from './data.js';
import { all, one, run, tx, type Db } from './db.js';
import { exportXlsx } from './exporter.js';
import type { LiveHub } from './live.js';
import { commitImport, FIELDS, MAX_ROWS, planImport, readFile } from './importer.js';
import { createAccessLink } from './members.js';
import { buildMessages, MESSAGE_TYPES, render, SENT_COLUMN, TEMPLATE_KEY, variables } from './messages.js';
import { getSettings, rsvpClosed, saveSettings, settingsSchema } from './settings.js';
import { HttpError, now } from './util.js';

const status = z.enum(STATUSES);
const id = z.coerce.number().int();
const param = (req: FastifyRequest, key: string) => id.parse((req.params as Record<string, string>)[key]);

const eventName = z.object({ name: z.string().trim().min(1, 'Falta el nombre del evento').max(120) });

const invitationInput = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(120),
  phone: z.string().trim().max(40).default(''),
  group: z.string().trim().max(60).default(''),
  side: z.enum(SIDES).default(''),
  notes: z.string().trim().max(500).default(''),
  passes: z.number().int().min(1, 'Al menos 1 pase').max(MAX_PASSES),
  status: status.default('pendiente'),
  attending: z.number().int().min(0).max(MAX_PASSES).optional(),
});

const invitationPatch = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(120).optional(),
  phone: z.string().trim().max(40).optional(),
  group: z.string().trim().max(60).optional(),
  side: z.enum(SIDES).optional(),
  notes: z.string().trim().max(500).optional(),
  passes: z.number().int().min(1, 'Al menos 1 pase').max(MAX_PASSES).optional(),
});

const tableInput = z.object({
  name: z.string().trim().min(1, 'Falta el nombre').max(40),
  capacity: z.number().int().min(1).max(50),
});

const importInput = z.object({
  rows: z.array(z.array(z.string().max(1000)).max(60)).max(MAX_ROWS),
  mapping: z.partialRecord(z.enum(FIELDS), z.number().int().min(0).max(59)),
  skipDuplicates: z.boolean().default(true),
});

type BaseUrl = (req: FastifyRequest) => string;

/** Rutas privadas: todo lo que cuelga de /api/admin exige sesion. */
export function registerAdmin(app: FastifyInstance, db: Db, config: Config, baseUrl: BaseUrl, hub: LiveHub): void {
  app.register(
    async (admin) => {
      admin.addHook('onRequest', async (req) => {
        requireUser(db, req);
      });

      admin.get('/events', async (req) =>
        all(
          db,
          `SELECT e.id, e.name, m.role,
             (SELECT COUNT(*) FROM invitations i WHERE i.event_id = e.id) AS invitations,
             (SELECT COALESCE(SUM(attending), 0) FROM invitations i WHERE i.event_id = e.id) AS confirmed
           FROM events e JOIN event_members m ON m.event_id = e.id
           WHERE m.user_id = ? ORDER BY e.id`,
          requireUser(db, req).id,
        ),
      );

      admin.post('/events', async (req) => {
        const { name } = eventName.parse(req.body);
        const user = requireUser(db, req);
        const eventId = tx(db, () => {
          const created = Number(run(db, 'INSERT INTO events (name, created_at) VALUES (?, ?)', name, now()).lastInsertRowid);
          run(db, "INSERT INTO event_members (event_id, user_id, role) VALUES (?, ?, 'dueno')", created, user.id);
          return created;
        });
        return { id: eventId };
      });

      admin.register(async (event) => registerEvent(event, db, config, baseUrl, hub), { prefix: '/events/:eventId' });
    },
    { prefix: '/api/admin' },
  );
}

/** Todo lo de un evento. Quien no es miembro recibe 404, como si no existiera. */
function registerEvent(app: FastifyInstance, db: Db, config: Config, baseUrl: BaseUrl, hub: LiveHub): void {
  const access = (req: FastifyRequest) => {
    const user = requireUser(db, req);
    const found = one<{ id: number; name: string; role: 'dueno' | 'editor' }>(
      db,
      `SELECT e.id, e.name, m.role FROM events e JOIN event_members m ON m.event_id = e.id
       WHERE e.id = ? AND m.user_id = ?`,
      param(req, 'eventId'),
      user.id,
    );
    if (!found) throw new HttpError(404, 'El evento no existe');
    return { event: found, user };
  };
  const eventId = (req: FastifyRequest) => access(req).event.id;
  const owner = (req: FastifyRequest) => {
    const found = access(req);
    if (found.event.role !== 'dueno') throw new HttpError(403, 'Solo quien creó el evento puede hacer esto');
    return found;
  };

  app.addHook('onRequest', async (req) => {
    access(req);
  });

  // --- En vivo: quien esta conectado y avisos de que algo cambio ---
  const displayName = (user: User) => user.name.trim() || user.email.split('@')[0]!;
  const clientId = z.string().regex(/^[\w-]{8,64}$/);
  const liveClient = (req: FastifyRequest) => {
    const header = req.headers['x-live-client'];
    return typeof header === 'string' && clientId.safeParse(header).success ? header : undefined;
  };

  app.get('/live', async (req, reply) => {
    const { event, user } = access(req);
    const client = clientId.parse((req.query as Record<string, unknown>).client);
    reply.hijack();
    const raw = reply.raw;
    raw.writeHead(200, {
      'content-type': 'text/event-stream; charset=utf-8',
      'cache-control': 'no-cache, no-transform',
      connection: 'keep-alive',
      // Que ni nginx ni el tunel guarden los avisos hasta juntar un bloque.
      'x-accel-buffering': 'no',
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
    });
    req.raw.socket.setTimeout(0);
    req.raw.socket.setNoDelay(true);
    raw.write('retry: 3000\n\n');
    hub.connect(event.id, { id: user.id, name: displayName(user) }, client, raw);
    return reply;
  });

  app.post('/presence', async (req) => {
    const { event, user } = access(req);
    const body = z
      .object({
        client: clientId,
        view: z.string().max(30).optional(),
        focus: z.object({ kind: z.enum(['invitation', 'table']), id: z.number().int() }).nullable().optional(),
        selection: z.array(z.string().max(40)).max(50).optional(),
      })
      .parse(req.body);
    const { client, ...patch } = body;
    const defined = Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined));
    return { ok: hub.update(event.id, user.id, client, defined) };
  });

  // Despues de cada cambio exitoso, las demas pestanas del evento vuelven a pedir los datos.
  app.addHook('onResponse', async (req, reply) => {
    if (req.method === 'GET' || req.method === 'HEAD' || reply.statusCode >= 400) return;
    try {
      const { event, user } = access(req);
      const text = describeChange(db, req);
      if (text !== null) hub.publish(event.id, 'changed', { by: { id: user.id, name: displayName(user) }, text }, liveClient(req));
    } catch {
      // El evento ya no existe o la sesion se cerro: no hay a quien avisar.
    }
  });

  app.get('/state', async (req) => {
    const { event, user } = access(req);
    const settings = getSettings(db, event.id);
    return {
      event,
      user,
      settings,
      invitations: listInvitations(db, event.id),
      tables: listTables(db, event.id),
      baseUrl: baseUrl(req),
      rsvpClosed: rsvpClosed(settings.deadline, config.timeZone),
    };
  });

  app.patch('/', async (req) => {
    run(db, 'UPDATE events SET name = ? WHERE id = ?', eventName.parse(req.body).name, eventId(req));
    return { ok: true };
  });

  app.delete('/', async (req) => {
    const { event } = owner(req);
    if (eventName.parse(req.body).name !== event.name) throw new HttpError(400, 'El nombre no coincide');
    run(db, 'DELETE FROM events WHERE id = ?', event.id);
    return { ok: true };
  });

  // --- Equipo ---
  app.get('/team', async (req) =>
    all(
      db,
      `SELECT u.id, u.name, u.email, m.role FROM event_members m JOIN users u ON u.id = m.user_id
       WHERE m.event_id = ? ORDER BY m.role, u.id`,
      owner(req).event.id,
    ),
  );

  app.post('/team/link', async (req) => {
    const token = createAccessLink(db, owner(req).event.id);
    return { url: `${baseUrl(req)}/unirse/${token}` };
  });

  app.delete('/team/:userId', async (req) => {
    run(db, "DELETE FROM event_members WHERE event_id = ? AND user_id = ? AND role = 'editor'", owner(req).event.id, param(req, 'userId'));
    return { ok: true };
  });

  // --- Invitaciones ---
  app.post('/invitations', async (req) => {
    const event = eventId(req);
    const input = invitationInput.parse(req.body);
    const created = tx(db, () => {
      const invitationId = createInvitation(db, event, input);
      setAnswer(db, invitationId, input.status, input.attending);
      return invitationId;
    });
    return requireInvitation(db, event, created);
  });

  app.put('/invitations/:id', async (req) => {
    const event = eventId(req);
    const invitation = requireInvitation(db, event, param(req, 'id'));
    const input = invitationInput.parse(req.body);
    tx(db, () => {
      run(
        db,
        'UPDATE invitations SET name = ?, phone = ?, grp = ?, side = ?, notes = ?, passes = ? WHERE id = ?',
        input.name,
        input.phone,
        input.group,
        input.side,
        input.notes,
        input.passes,
        invitation.id,
      );
      setAnswer(db, invitation.id, input.status, input.attending);
    });
    return requireInvitation(db, event, invitation.id);
  });

  // Cambia solo los campos que llegan: dos personas editando datos distintos de la misma fila no se pisan.
  app.patch('/invitations/:id', async (req) => {
    const event = eventId(req);
    const invitation = requireInvitation(db, event, param(req, 'id'));
    const patch = invitationPatch.parse(req.body);
    if (!Object.keys(patch).length) throw new HttpError(400, 'No hay nada que cambiar');
    const next = { ...invitation, ...patch };
    tx(db, () => {
      run(
        db,
        'UPDATE invitations SET name = ?, phone = ?, grp = ?, side = ?, notes = ?, passes = ? WHERE id = ?',
        next.name,
        next.phone,
        next.group,
        next.side,
        next.notes,
        next.passes,
        invitation.id,
      );
      // Con menos pases puede sobrar gente sentada.
      if (patch.passes !== undefined) setAnswer(db, invitation.id, invitation.status, invitation.attending || undefined);
    });
    return requireInvitation(db, event, invitation.id);
  });

  app.delete('/invitations/:id', async (req) => {
    const event = eventId(req);
    const invitationId = param(req, 'id');
    tx(db, () => {
      assertNotInLockedTable(db, event, [invitationId]);
      run(db, 'DELETE FROM invitations WHERE id = ? AND event_id = ?', invitationId, event);
    });
    return { ok: true };
  });

  app.patch('/invitations/:id/answer', async (req) => {
    const body = z.object({ status, attending: z.number().int().min(1).max(MAX_PASSES).optional() }).parse(req.body);
    const invitation = requireInvitation(db, eventId(req), param(req, 'id'));
    tx(db, () => setAnswer(db, invitation.id, body.status, body.attending));
    return { ok: true };
  });

  // Misma accion para varias invitaciones a la vez (la tabla de invitados).
  app.post('/invitations/bulk', async (req) => {
    const event = eventId(req);
    const ids = z.array(z.number().int()).min(1).max(200);
    const body = z
      .discriminatedUnion('action', [
        z.object({ action: z.literal('answer'), ids, status }),
        z.object({ action: z.literal('group'), ids, group: z.string().trim().max(60) }),
        z.object({ action: z.literal('side'), ids, side: z.enum(SIDES) }),
        z.object({ action: z.literal('delete'), ids }),
      ])
      .parse(req.body);
    tx(db, () => {
      // Todo o nada: si alguna no existe (o es de otro evento) no se toca ninguna.
      const invitations = [...new Set(body.ids)].map((invitationId) => requireInvitation(db, event, invitationId));
      if (body.action === 'delete') assertNotInLockedTable(db, event, invitations.map((i) => i.id));
      for (const invitation of invitations) {
        if (body.action === 'answer') setAnswer(db, invitation.id, body.status);
        else if (body.action === 'group') run(db, 'UPDATE invitations SET grp = ? WHERE id = ?', body.group, invitation.id);
        else if (body.action === 'side') run(db, 'UPDATE invitations SET side = ? WHERE id = ?', body.side, invitation.id);
        else run(db, 'DELETE FROM invitations WHERE id = ?', invitation.id);
      }
    });
    return { ok: true };
  });

  app.post('/invitations/:id/sent', async (req) => {
    const body = z.object({ type: z.enum(MESSAGE_TYPES), sent: z.boolean() }).parse(req.body);
    const invitation = requireInvitation(db, eventId(req), param(req, 'id'));
    run(db, `UPDATE invitations SET ${SENT_COLUMN[body.type]} = ? WHERE id = ?`, body.sent ? now() : null, invitation.id);
    return { ok: true };
  });

  // --- Mesas ---
  app.post('/tables', async (req) => {
    const event = eventId(req);
    const body = z
      .object({ count: z.number().int().min(1).max(60).default(1), capacity: z.number().int().min(1).max(50) })
      .parse(req.body);
    tx(db, () => {
      // Usa los primeros numeros libres.
      for (let n = 1, created = 0; created < body.count; n++) {
        const result = run(db, 'INSERT OR IGNORE INTO tables (event_id, name, capacity) VALUES (?, ?, ?)', event, `Mesa ${n}`, body.capacity);
        created += Number(result.changes);
      }
    });
    return { ok: true };
  });

  app.put('/tables/:id', async (req) => {
    const event = eventId(req);
    const table = requireTable(db, event, param(req, 'id'));
    assertUnlocked(table);
    const input = tableInput.parse(req.body);
    const seated = seatedAt(db, table.id);
    if (input.capacity < seated) throw new HttpError(409, `Ya hay ${seated} personas sentadas en esta mesa`);
    if (one(db, 'SELECT 1 FROM tables WHERE event_id = ? AND name = ? AND id <> ?', event, input.name, table.id)) {
      throw new HttpError(409, 'Ya hay una mesa con ese nombre');
    }
    run(db, 'UPDATE tables SET name = ?, capacity = ? WHERE id = ?', input.name, input.capacity, table.id);
    return { ok: true };
  });

  app.delete('/tables/:id', async (req) => {
    const event = eventId(req);
    const table = one<{ id: number }>(db, 'SELECT id FROM tables WHERE id = ? AND event_id = ?', param(req, 'id'), event);
    if (table) assertUnlocked(requireTable(db, event, table.id));
    run(db, 'DELETE FROM tables WHERE id = ? AND event_id = ?', param(req, 'id'), event);
    return { ok: true };
  });

  // Nota privada y bloqueo: siempre se pueden cambiar, incluso con la mesa bloqueada (si no, no habria como desbloquearla).
  app.patch('/tables/:id/meta', async (req) => {
    const table = requireTable(db, eventId(req), param(req, 'id'));
    const body = z.object({ notes: z.string().trim().max(300).optional(), locked: z.boolean().optional() }).parse(req.body);
    run(db, 'UPDATE tables SET notes = ?, locked = ? WHERE id = ?', body.notes ?? table.notes, (body.locked ?? table.locked) ? 1 : 0, table.id);
    return { ok: true };
  });

  // Posicion de las mesas en el plano; null las devuelve al acomodo automatico.
  app.post('/tables/layout', async (req) => {
    const event = eventId(req);
    const coordinate = z.number().min(0).max(1).nullable();
    const body = z
      .object({ positions: z.array(z.object({ id: z.number().int(), x: coordinate, y: coordinate })).min(1).max(100) })
      .parse(req.body);
    tx(db, () => {
      for (const p of body.positions) {
        const table = requireTable(db, event, p.id);
        run(db, 'UPDATE tables SET pos_x = ?, pos_y = ? WHERE id = ?', p.x, p.y, table.id);
      }
    });
    return { ok: true };
  });

  app.post('/seat', async (req) => {
    const event = eventId(req);
    const body = z
      .object({
        moves: z
          .array(
            z.object({
              invitationId: z.number().int(),
              count: z.number().int().min(1).max(MAX_PASSES),
              from: z.number().int().nullable(),
              to: z.number().int().nullable(),
            }),
          )
          .min(1)
          .max(50),
      })
      .parse(req.body);
    tx(db, () => {
      for (const m of body.moves) moveSeats(db, event, m.invitationId, m.count, m.from, m.to);
    });
    return { ok: true };
  });

  app.post('/released/dismiss', async (req) => {
    run(db, 'UPDATE invitations SET released = NULL WHERE event_id = ?', eventId(req));
    return { ok: true };
  });

  // --- Mensajes y ajustes ---
  const context = (req: FastifyRequest) => {
    const { event } = access(req);
    return {
      event,
      settings: getSettings(db, event.id),
      invitations: listInvitations(db, event.id),
      tables: listTables(db, event.id),
    };
  };

  app.get('/messages', async (req) => {
    const { type } = z.object({ type: z.enum(MESSAGE_TYPES) }).parse(req.query);
    const c = context(req);
    return buildMessages(type, c.settings[TEMPLATE_KEY[type]], c.invitations, c.tables, c.settings, c.event.name, baseUrl(req));
  });

  // Como se veria un texto sin guardar, con un invitado real de ejemplo.
  app.post('/messages/preview', async (req) => {
    const body = z.object({ type: z.enum(MESSAGE_TYPES), template: z.string().max(1500) }).parse(req.body);
    const c = context(req);
    const sample =
      c.invitations.find((i) => (body.type === 'mesa' ? i.seats.length > 0 : i.status === 'pendiente')) ?? c.invitations[0];
    if (!sample) return { name: null, text: '' };
    return { name: sample.name, text: render(body.template, variables(sample, c.tables, c.settings, c.event.name, baseUrl(req))) };
  });

  app.patch('/settings', async (req) => saveSettings(db, eventId(req), settingsSchema.partial().parse(req.body)));

  // --- Importar / exportar ---
  app.post('/import/parse', async (req) => {
    const file = await req.file();
    if (!file) throw new HttpError(400, 'Falta el archivo');
    return readFile(file.filename, await file.toBuffer());
  });

  app.post('/import/preview', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
    const body = importInput.parse(req.body);
    return planImport(db, eventId(req), body.rows, body.mapping);
  });

  app.post('/import/commit', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
    const event = eventId(req);
    const body = importInput.parse(req.body);
    const planned = planImport(db, event, body.rows, body.mapping).filter((p) => !(body.skipDuplicates && p.duplicate));
    return { created: commitImport(db, event, planned, getSettings(db, event).tableCapacity) };
  });

  app.get('/export.xlsx', async (req, reply) => {
    reply
      .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
      .header('content-disposition', 'attachment; filename="invitados.xlsx"');
    return exportXlsx(db, eventId(req));
  });
}
