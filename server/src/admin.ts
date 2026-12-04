import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sessionUser } from './auth.js';
import type { Config } from './config.js';
import { addGuest, createInvitation, getInvitation, listInvitations, listTables, seatGuests, setStatus } from './data.js';
import { one, run, tx, type Db } from './db.js';
import { exportXlsx } from './exporter.js';
import { commitImport, FIELDS, MAX_ROWS, planImport, readFile } from './importer.js';
import { buildMessages, MESSAGE_TYPES, SENT_COLUMN } from './messages.js';
import { getSettings, rsvpClosed, saveSettings, settingsSchema } from './settings.js';
import { HttpError, now } from './util.js';

const status = z.enum(['pendiente', 'confirmado', 'no_asiste']);
const name = z.string().trim().min(1, 'Falta el nombre').max(120);
const idParam = z.object({ id: z.coerce.number().int() });
const idOf = (req: FastifyRequest) => idParam.parse(req.params).id;

const invitationInput = z.object({
  name,
  phone: z.string().trim().max(40).default(''),
  group: z.string().trim().max(60).default(''),
  notes: z.string().trim().max(500).default(''),
  guests: z
    .array(
      z.object({
        id: z.number().int().optional(),
        name,
        companion: z.boolean().default(false),
        status: status.default('pendiente'),
        diet: z.string().trim().max(200).default(''),
      }),
    )
    .min(1, 'Agrega al menos una persona')
    .max(30),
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

/** Rutas privadas: todo lo que cuelga de /api/admin exige sesion. */
export function registerAdmin(app: FastifyInstance, db: Db, config: Config, baseUrl: (req: FastifyRequest) => string): void {
  app.register(
    async (admin) => {
      admin.addHook('onRequest', async (req) => {
        if (!sessionUser(db, req)) throw new HttpError(401, 'Inicia sesión');
      });

      admin.get('/state', async (req) => {
        const settings = getSettings(db);
        return {
          settings,
          invitations: listInvitations(db),
          tables: listTables(db),
          baseUrl: baseUrl(req),
          rsvpClosed: rsvpClosed(settings.deadline, config.timeZone),
        };
      });

      // --- Invitaciones ---
      const saveGuests = (invitationId: number, guests: z.infer<typeof invitationInput>['guests']) => {
        const current = new Set(getInvitation(db, 'id', invitationId)!.guests.map((g) => g.id));
        for (const g of guests) {
          if (g.id === undefined) {
            addGuest(db, invitationId, g);
            continue;
          }
          if (!current.delete(g.id)) throw new HttpError(400, 'Invitado de otra invitación');
          run(db, 'UPDATE guests SET name = ?, companion = ?, diet = ? WHERE id = ?', g.name, g.companion ? 1 : 0, g.diet, g.id);
          setStatus(db, g.id, g.status);
        }
        for (const removed of current) run(db, 'DELETE FROM guests WHERE id = ?', removed);
      };

      admin.post('/invitations', async (req) => {
        const input = invitationInput.parse(req.body);
        const id = tx(db, () => {
          const created = createInvitation(db, input);
          saveGuests(created, input.guests);
          return created;
        });
        return getInvitation(db, 'id', id);
      });

      admin.put('/invitations/:id', async (req) => {
        const id = idOf(req);
        const input = invitationInput.parse(req.body);
        if (!getInvitation(db, 'id', id)) throw new HttpError(404, 'La invitación no existe');
        tx(db, () => {
          run(
            db,
            'UPDATE invitations SET name = ?, phone = ?, grp = ?, notes = ? WHERE id = ?',
            input.name,
            input.phone,
            input.group,
            input.notes,
            id,
          );
          saveGuests(id, input.guests);
        });
        return getInvitation(db, 'id', id);
      });

      admin.delete('/invitations/:id', async (req) => {
        run(db, 'DELETE FROM invitations WHERE id = ?', idOf(req));
        return { ok: true };
      });

      admin.post('/invitations/:id/sent', async (req) => {
        const body = z.object({ type: z.enum(MESSAGE_TYPES), sent: z.boolean() }).parse(req.body);
        run(db, `UPDATE invitations SET ${SENT_COLUMN[body.type]} = ? WHERE id = ?`, body.sent ? now() : null, idOf(req));
        return { ok: true };
      });

      admin.patch('/guests/:id', async (req) => {
        const id = idOf(req);
        const body = z.object({ status }).parse(req.body);
        if (!one(db, 'SELECT 1 FROM guests WHERE id = ?', id)) throw new HttpError(404, 'El invitado no existe');
        setStatus(db, id, body.status);
        return { ok: true };
      });

      // --- Mesas ---
      admin.post('/tables', async (req) => {
        const body = z
          .object({ count: z.number().int().min(1).max(60).default(1), capacity: z.number().int().min(1).max(50) })
          .parse(req.body);
        tx(db, () => {
          // Usa los primeros numeros libres.
          for (let n = 1, created = 0; created < body.count; n++) {
            created += Number(run(db, 'INSERT OR IGNORE INTO tables (name, capacity) VALUES (?, ?)', `Mesa ${n}`, body.capacity).changes);
          }
        });
        return { ok: true };
      });

      admin.put('/tables/:id', async (req) => {
        const id = idOf(req);
        const input = tableInput.parse(req.body);
        const { n } = one<{ n: number }>(db, 'SELECT COUNT(*) AS n FROM guests WHERE table_id = ?', id)!;
        if (input.capacity < n) throw new HttpError(409, `Ya hay ${n} personas sentadas en esta mesa`);
        if (one(db, 'SELECT 1 FROM tables WHERE name = ? AND id <> ?', input.name, id)) {
          throw new HttpError(409, 'Ya hay una mesa con ese nombre');
        }
        run(db, 'UPDATE tables SET name = ?, capacity = ? WHERE id = ?', input.name, input.capacity, id);
        return { ok: true };
      });

      admin.delete('/tables/:id', async (req) => {
        run(db, 'DELETE FROM tables WHERE id = ?', idOf(req));
        return { ok: true };
      });

      admin.post('/seat', async (req) => {
        const body = z
          .object({ guestIds: z.array(z.number().int()).min(1).max(30), tableId: z.number().int().nullable() })
          .parse(req.body);
        tx(db, () => seatGuests(db, body.guestIds, body.tableId));
        return { ok: true };
      });

      admin.post('/released/dismiss', async () => {
        run(db, 'UPDATE guests SET released_from = NULL');
        return { ok: true };
      });

      // --- Mensajes y ajustes ---
      admin.get('/messages', async (req) => {
        const { type } = z.object({ type: z.enum(MESSAGE_TYPES) }).parse(req.query);
        return buildMessages(type, listInvitations(db), listTables(db), getSettings(db), baseUrl(req));
      });

      admin.patch('/settings', async (req) => saveSettings(db, settingsSchema.partial().parse(req.body)));

      // --- Importar / exportar ---
      admin.post('/import/parse', async (req) => {
        const file = await req.file();
        if (!file) throw new HttpError(400, 'Falta el archivo');
        return readFile(file.filename, await file.toBuffer());
      });

      admin.post('/import/preview', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
        const body = importInput.parse(req.body);
        return planImport(db, body.rows, body.mapping);
      });

      admin.post('/import/commit', { bodyLimit: 5 * 1024 * 1024 }, async (req) => {
        const body = importInput.parse(req.body);
        const planned = planImport(db, body.rows, body.mapping).filter((p) => !(body.skipDuplicates && p.duplicate));
        return { created: commitImport(db, planned, getSettings(db).tableCapacity) };
      });

      admin.get('/export.xlsx', async (_req, reply) => {
        reply
          .header('content-type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet')
          .header('content-disposition', 'attachment; filename="invitados-boda.xlsx"');
        return exportXlsx(db);
      });
    },
    { prefix: '/api/admin' },
  );
}
