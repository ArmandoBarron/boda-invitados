import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { sessionUser } from './auth.js';
import type { Config } from './config.js';
import { getInvitation, listTables, setStatus, type Invitation } from './data.js';
import { run, tx, type Db } from './db.js';
import { perIp } from './ratelimit.js';
import { getSettings, longDate, rsvpClosed } from './settings.js';
import { HttpError, now } from './util.js';

const answerInput = z.object({
  guests: z
    .array(
      z.object({
        id: z.number().int(),
        status: z.enum(['confirmado', 'no_asiste']),
        name: z.string().trim().max(120).optional(),
        diet: z.string().trim().max(200).default(''),
      }),
    )
    .min(1)
    .max(30),
});

/** Rutas publicas. El token del link es la unica llave: nunca salen telefonos, notas ni otras invitaciones. */
export function registerRsvp(app: FastifyInstance, db: Db, config: Config): void {
  const find = (token: string): Invitation => {
    const inv = getInvitation(db, 'token', token);
    if (!inv) throw new HttpError(404, 'Este enlace no es válido');
    return inv;
  };

  const view = (inv: Invitation) => {
    const s = getSettings(db);
    const tables = new Map(listTables(db).map((t) => [t.id, t.name]));
    return {
      couple: s.couple,
      date: longDate(s.date),
      time: s.time,
      place: s.place,
      mapUrl: s.mapUrl,
      deadline: longDate(s.deadline),
      closed: rsvpClosed(s.deadline, config.timeZone),
      name: inv.name,
      responded: inv.respondedAt !== null,
      guests: inv.guests.map((g) => ({
        id: g.id,
        name: g.name,
        companion: g.companion,
        status: g.status,
        diet: g.diet,
        table: s.tablesPublished && g.status === 'confirmado' && g.tableId !== null ? (tables.get(g.tableId) ?? null) : null,
      })),
    };
  };

  const limit = perIp(config.rsvpRateMax);

  app.get<{ Params: { token: string } }>('/api/rsvp/:token', limit, async (req) => {
    const inv = find(req.params.token);
    // La vista previa de los novios no cuenta como "abierta".
    if (inv.openedAt === null && !sessionUser(db, req)) {
      run(db, 'UPDATE invitations SET opened_at = ? WHERE id = ?', now(), inv.id);
    }
    return view(inv);
  });

  app.post<{ Params: { token: string } }>('/api/rsvp/:token', limit, async (req) => {
    const inv = find(req.params.token);
    if (rsvpClosed(getSettings(db).deadline, config.timeZone)) {
      throw new HttpError(403, 'Ya pasó la fecha límite. Escríbenos directamente para hacer cambios.');
    }
    const { guests } = answerInput.parse(req.body);
    const own = new Map(inv.guests.map((g) => [g.id, g]));
    tx(db, () => {
      for (const answer of guests) {
        const guest = own.get(answer.id);
        if (!guest) throw new HttpError(400, 'Esa persona no está en tu invitación');
        // Solo se puede poner nombre a los acompanantes.
        const name = guest.companion && answer.name ? answer.name : guest.name;
        run(db, 'UPDATE guests SET name = ?, diet = ? WHERE id = ?', name, answer.diet, guest.id);
        setStatus(db, guest.id, answer.status);
      }
      run(db, 'UPDATE invitations SET responded_at = ? WHERE id = ?', now(), inv.id);
    });
    return view(find(req.params.token));
  });
}
