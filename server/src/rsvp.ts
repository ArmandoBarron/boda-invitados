import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { sessionUser } from './auth.js';
import type { Config } from './config.js';
import { invitationByToken, listTables, MAX_PASSES, setAnswer, type Invitation } from './data.js';
import { one, run, tx, type Db } from './db.js';
import type { LiveHub } from './live.js';
import { render, seatingText, variables } from './messages.js';
import { perIp } from './ratelimit.js';
import { getSettings, longDate, rsvpClosed } from './settings.js';
import { HttpError, now } from './util.js';

const answerInput = z.object({
  attending: z.boolean(),
  companions: z.number().int().min(0).max(MAX_PASSES).default(0),
});

export const eventNameOf = (db: Db, eventId: number) => one<{ name: string }>(db, 'SELECT name FROM events WHERE id = ?', eventId)!.name;

/** Rutas publicas. El token del link es la unica llave: nunca salen telefonos, notas ni otras invitaciones. */
export function registerRsvp(
  app: FastifyInstance,
  db: Db,
  config: Config,
  baseUrl: (req: FastifyRequest) => string,
  hub: LiveHub,
): void {
  const find = (token: string): Invitation => {
    const inv = invitationByToken(db, token);
    if (!inv) throw new HttpError(404, 'Este enlace no es válido');
    return inv;
  };

  const view = (inv: Invitation, url: string) => {
    const s = getSettings(db, inv.eventId);
    const event = eventNameOf(db, inv.eventId);
    const tables = listTables(db, inv.eventId);
    const published = s.tablesPublished && inv.status === 'confirmado';
    return {
      event,
      hosts: s.hosts,
      heading: s.rsvpHeading,
      // Sin publicar mesas, {mesa} no revela nada.
      message: render(s.rsvpMessage, { ...variables(inv, tables, s, event, url), ...(published ? {} : { mesa: '' }) }),
      date: longDate(s.date),
      time: s.time,
      place: s.place,
      mapUrl: s.mapUrl,
      deadline: longDate(s.deadline),
      closed: rsvpClosed(s.deadline, config.timeZone),
      name: inv.name,
      passes: inv.passes,
      status: inv.status,
      attending: inv.attending,
      responded: inv.respondedAt !== null,
      table: published ? seatingText(inv, tables) : '',
    };
  };

  const limit = perIp(config.rsvpRateMax);

  app.get<{ Params: { token: string } }>('/api/rsvp/:token', limit, async (req) => {
    const inv = find(req.params.token);
    // La vista previa de los anfitriones no cuenta como "abierta".
    if (inv.openedAt === null && !sessionUser(db, req)) {
      run(db, 'UPDATE invitations SET opened_at = ? WHERE id = ?', now(), inv.id);
    }
    return view(inv, baseUrl(req));
  });

  app.post<{ Params: { token: string } }>('/api/rsvp/:token', limit, async (req) => {
    const inv = find(req.params.token);
    if (rsvpClosed(getSettings(db, inv.eventId).deadline, config.timeZone)) {
      throw new HttpError(403, 'Ya pasó la fecha límite. Escríbenos directamente para hacer cambios.');
    }
    const answer = answerInput.parse(req.body);
    if (answer.attending && answer.companions > inv.passes - 1) {
      throw new HttpError(400, `Tu invitación es para máximo ${inv.passes - 1} acompañantes`);
    }
    tx(db, () => {
      setAnswer(db, inv.id, answer.attending ? 'confirmado' : 'no_asiste', 1 + answer.companions);
      run(db, 'UPDATE invitations SET responded_at = ? WHERE id = ?', now(), inv.id);
    });
    // Quien administra el evento ve la respuesta (y las estadisticas) al instante.
    hub.publish(inv.eventId, 'changed', {
      by: { name: inv.name, guest: true },
      text: answer.attending ? 'confirmó desde su link' : 'avisó que no asistirá',
    });
    return view(find(req.params.token), baseUrl(req));
  });
}
