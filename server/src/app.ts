import cookie from '@fastify/cookie';
import multipart from '@fastify/multipart';
import rateLimit from '@fastify/rate-limit';
import fastifyStatic from '@fastify/static';
import Fastify, { type FastifyRequest } from 'fastify';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { ZodError } from 'zod';
import { registerAdmin } from './admin.js';
import { ensureAdmins, registerAuth } from './auth.js';
import { loadConfig, type Config } from './config.js';
import { invitationByToken } from './data.js';
import { openDb } from './db.js';
import { LiveHub } from './live.js';
import { registerJoin } from './members.js';
import { TRUSTED_PROXIES } from './ratelimit.js';
import { eventNameOf, registerRsvp } from './rsvp.js';
import { getSettings, longDate } from './settings.js';

const escapeHtml = (s: string) =>
  s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

export async function buildApp(overrides: Partial<Config> = {}) {
  const config = loadConfig(overrides);
  const db = openDb(config.dataDir);
  ensureAdmins(db, config);

  const hub = new LiveHub();
  const app = Fastify({ trustProxy: TRUSTED_PROXIES, logger: false });
  await app.register(cookie);
  await app.register(multipart, { limits: { fileSize: 3 * 1024 * 1024, files: 1 } });
  await app.register(rateLimit, { global: false });

  app.setErrorHandler((err: Error & { statusCode?: number }, _req, reply) => {
    if (err instanceof ZodError) return reply.code(400).send({ error: err.issues[0]?.message ?? 'Datos no válidos' });
    const code = err.statusCode ?? 500;
    if (code >= 500) console.error(err);
    const message = code === 429 ? 'Demasiados intentos, espera un minuto' : code >= 500 ? 'Algo salió mal' : err.message;
    return reply.code(code).send({ error: message });
  });

  // Contra CSRF desde otros subdominios (para el navegador son "el mismo sitio").
  app.addHook('onRequest', async (req, reply) => {
    const origin = req.headers.origin;
    if (req.method === 'GET' || req.method === 'HEAD' || !origin) return;
    if (URL.canParse(origin) && new URL(origin).host === req.headers.host) return;
    return reply.code(403).send({ error: 'Origen no permitido' });
  });

  app.addHook('onSend', async (_req, reply) => {
    reply.header('x-content-type-options', 'nosniff');
    reply.header('x-frame-options', 'DENY');
    // El token de RSVP va en la URL: que no viaje a otros sitios.
    reply.header('referrer-policy', 'no-referrer');
  });

  const baseUrl = (req: FastifyRequest) => config.publicUrl || `${req.protocol}://${req.host}`;

  app.get('/api/health', async () => ({ ok: true }));
  registerAuth(app, db, config);
  registerAdmin(app, db, config, baseUrl, hub);
  registerJoin(app, db, config);
  registerRsvp(app, db, config, baseUrl, hub);

  const indexFile = join(config.webDir, 'index.html');
  if (existsSync(indexFile)) {
    // wildcard: false -> una ruta por archivo; "/" y las rutas de la web caen en index.html (abajo).
    await app.register(fastifyStatic, { root: config.webDir, index: false, wildcard: false });
    const index = readFileSync(indexFile, 'utf8');
    app.setNotFoundHandler((req, reply) => {
      if (req.method !== 'GET' || req.url.startsWith('/api/')) return reply.code(404).send({ error: 'No encontrado' });
      let html = index;
      // Vista previa del link en WhatsApp: solo datos generales del evento.
      const token = /^\/i\/([\w-]+)/.exec(req.url)?.[1];
      const inv = token ? invitationByToken(db, token) : undefined;
      if (inv) {
        const s = getSettings(db, inv.eventId);
        const title = eventNameOf(db, inv.eventId);
        const description = [longDate(s.date), s.place].filter(Boolean).join(' · ') || 'Confirma tu asistencia';
        const meta =
          `<meta property="og:title" content="${escapeHtml(title)}">` +
          `<meta property="og:description" content="${escapeHtml(description)}">` +
          '<meta name="robots" content="noindex">';
        html = html.replace('</head>', () => `${meta}</head>`);
      }
      return reply.type('text/html; charset=utf-8').header('cache-control', 'no-cache').send(html);
    });
  }

  app.addHook('onClose', async () => {
    hub.closeAll();
    db.close();
  });
  return { app, db, config, hub };
}
