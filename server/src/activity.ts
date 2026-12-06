import type { FastifyRequest } from 'fastify';
import { one, type Db } from './db.js';

const nameOf = (db: Db, table: 'invitations' | 'tables', id: number) =>
  one<{ name: string }>(db, `SELECT name FROM ${table} WHERE id = ?`, id)?.name;

const count = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/**
 * Frase corta de lo que hizo una peticion que cambia datos ("movió a Familia Ruiz a Mesa 2"), para el aviso
 * que ve la otra persona. '' = avisar que algo cambio sin mostrar texto; null = no cambia nada, no avisar.
 * Se llama despues de responder, asi que los nombres ya son los nuevos.
 */
export function describeChange(db: Db, req: FastifyRequest): string | null {
  const route = (req.routeOptions.url ?? '').replace('/api/admin/events/:eventId', '') || '/';
  const params = (req.params ?? {}) as Record<string, string>;
  const body = (req.body ?? {}) as Record<string, unknown>;
  const id = Number(params.id);
  const invitation = () => nameOf(db, 'invitations', id) ?? 'una invitación';
  const table = () => nameOf(db, 'tables', id) ?? 'una mesa';

  switch (`${req.method} ${route}`) {
    case 'POST /invitations':
      return `agregó a ${typeof body.name === 'string' && body.name ? body.name : 'un invitado'}`;
    case 'PUT /invitations/:id':
    case 'PATCH /invitations/:id':
      return `editó a ${invitation()}`;
    case 'DELETE /invitations/:id':
      return 'borró una invitación';
    case 'PATCH /invitations/:id/answer':
      return `cambió la respuesta de ${invitation()}`;
    case 'POST /invitations/:id/sent':
      return `marcó un mensaje de ${invitation()}`;
    case 'POST /invitations/bulk': {
      const n = Array.isArray(body.ids) ? new Set(body.ids).size : 0;
      return `${body.action === 'delete' ? 'borró' : 'actualizó'} ${count(n, 'invitación', 'invitaciones')}`;
    }
    case 'POST /tables':
      return 'agregó mesas';
    case 'PUT /tables/:id':
      return `editó ${table()}`;
    case 'DELETE /tables/:id':
      return 'borró una mesa';
    case 'PATCH /tables/:id/meta':
      if (body.locked === true) return `bloqueó ${table()}`;
      if (body.locked === false) return `desbloqueó ${table()}`;
      return `cambió la nota de ${table()}`;
    case 'POST /tables/layout':
      return 'acomodó las mesas';
    case 'POST /seat': {
      const moves = Array.isArray(body.moves) ? (body.moves as { invitationId?: number; to?: number | null }[]) : [];
      if (moves.length !== 1) return `movió ${count(moves.length, 'grupo', 'grupos')}`;
      const who = nameOf(db, 'invitations', Number(moves[0]!.invitationId)) ?? 'un grupo';
      const to = moves[0]!.to == null ? undefined : nameOf(db, 'tables', Number(moves[0]!.to));
      return to ? `movió a ${who} a ${to}` : `sacó a ${who} de su mesa`;
    }
    case 'PATCH /settings':
      return 'cambió los ajustes';
    case 'PATCH /':
      return 'cambió el nombre del evento';
    case 'POST /import/commit':
      return 'importó invitados';
    // No cambian nada.
    case 'POST /presence':
    case 'POST /import/parse':
    case 'POST /import/preview':
    case 'POST /messages/preview':
      return null;
    default:
      return '';
  }
}
