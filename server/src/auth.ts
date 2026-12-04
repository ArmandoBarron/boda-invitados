import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import type { Config } from './config.js';
import { one, run, type Db } from './db.js';
import { perIp } from './ratelimit.js';
import { hashPassword, HttpError, newToken, now, sha256, verifyPassword } from './util.js';

const COOKIE = 'boda_session';
const SESSION_MS = 30 * 24 * 3600 * 1000;

/** Crea las cuentas configuradas que no existan. No cambia la contrasena de una ya creada. */
export function ensureAdmins(db: Db, config: Config): void {
  for (const { email, password } of config.admins) {
    run(db, 'INSERT OR IGNORE INTO users (email, password) VALUES (?, ?)', email.trim().toLowerCase(), hashPassword(password));
  }
}

export function sessionUser(db: Db, req: FastifyRequest): { id: number; email: string } | undefined {
  const token = req.cookies[COOKIE];
  if (!token) return undefined;
  return one(
    db,
    `SELECT u.id, u.email FROM sessions s JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    sha256(token),
    now(),
  );
}

export function registerAuth(app: FastifyInstance, db: Db, config: Config): void {
  const credentials = z.object({ email: z.string().max(200), password: z.string().max(200) });
  // Se compara contra algo aunque el correo no exista, para no revelar cuales existen.
  const decoy = hashPassword(newToken());

  app.post('/api/auth/login', perIp(config.authRateMax), async (req, reply) => {
    const { email, password } = credentials.parse(req.body);
    const user = one<{ id: number; email: string; password: string }>(
      db,
      'SELECT * FROM users WHERE email = ?',
      email.trim().toLowerCase(),
    );
    const ok = verifyPassword(password, user?.password ?? decoy);
    if (!user || !ok) throw new HttpError(401, 'Correo o contraseña incorrectos');
    const token = newToken();
    run(db, 'DELETE FROM sessions WHERE expires_at <= ?', now());
    run(db, 'INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)', sha256(token), user.id, now() + SESSION_MS);
    reply.setCookie(COOKIE, token, {
      path: '/',
      httpOnly: true,
      sameSite: 'lax',
      secure: config.cookieSecure,
      maxAge: SESSION_MS / 1000,
    });
    return { email: user.email };
  });

  app.post('/api/auth/logout', async (req, reply) => {
    const token = req.cookies[COOKIE];
    if (token) run(db, 'DELETE FROM sessions WHERE token_hash = ?', sha256(token));
    reply.clearCookie(COOKIE, { path: '/' });
    return { ok: true };
  });

  app.get('/api/auth/me', async (req) => {
    const user = sessionUser(db, req);
    if (!user) throw new HttpError(401, 'Inicia sesión');
    return { email: user.email };
  });
}
