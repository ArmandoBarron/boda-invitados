import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { newPassword, sessionUser, startSession } from './auth.js';
import type { Config } from './config.js';
import { one, run, tx, type Db } from './db.js';
import { perIp } from './ratelimit.js';
import { hashPassword, HttpError, newToken, now, sha256, verifyPassword } from './util.js';

const LINK_MS = 7 * 24 * 3600 * 1000;

/** Link de un solo uso para administrar un evento. Solo se guarda su huella. */
export function createAccessLink(db: Db, eventId: number): string {
  const token = newToken(24);
  run(db, 'INSERT INTO access_links (token_hash, event_id, expires_at) VALUES (?, ?, ?)', sha256(token), eventId, now() + LINK_MS);
  return token;
}

/** Rutas publicas de /api/join: la unica forma de crear una cuenta. */
export function registerJoin(app: FastifyInstance, db: Db, config: Config): void {
  const find = (token: string) => {
    const link = one<{ eventId: number; event: string }>(
      db,
      `SELECT e.id AS eventId, e.name AS event FROM access_links l JOIN events e ON e.id = l.event_id
       WHERE l.token_hash = ? AND l.used_at IS NULL AND l.expires_at > ?`,
      sha256(token),
      now(),
    );
    if (!link) throw new HttpError(404, 'Este enlace ya se usó o venció. Pide uno nuevo.');
    return link;
  };
  const limit = perIp(config.authRateMax);

  app.get<{ Params: { token: string } }>('/api/join/:token', limit, async (req) => ({
    event: find(req.params.token).event,
    user: sessionUser(db, req)?.email ?? null,
  }));

  const account = z.object({
    name: z.string().trim().max(80).default(''),
    email: z.email('Correo no válido').max(200),
    password: z.string().max(200),
  });

  app.post<{ Params: { token: string } }>('/api/join/:token', limit, async (req, reply) => {
    const { eventId } = find(req.params.token);
    const current = sessionUser(db, req);
    const userId = tx(db, () => {
      let id = current?.id;
      if (id === undefined) {
        const input = account.parse(req.body);
        const email = input.email.trim().toLowerCase();
        const existing = one<{ id: number; password: string }>(db, 'SELECT id, password FROM users WHERE email = ?', email);
        if (existing) {
          if (!verifyPassword(input.password, existing.password)) {
            throw new HttpError(401, 'Ese correo ya tiene cuenta: escribe su contraseña');
          }
          id = existing.id;
        } else {
          if (!input.name) throw new HttpError(400, 'Escribe tu nombre');
          const password = hashPassword(newPassword.parse(input.password));
          id = Number(run(db, 'INSERT INTO users (email, password, name) VALUES (?, ?, ?)', email, password, input.name).lastInsertRowid);
        }
      }
      run(db, "INSERT OR IGNORE INTO event_members (event_id, user_id, role) VALUES (?, ?, 'editor')", eventId, id);
      run(db, 'UPDATE access_links SET used_at = ? WHERE token_hash = ?', now(), sha256(req.params.token));
      return id;
    });
    if (!current) startSession(db, config, reply, userId);
    return { eventId };
  });
}
