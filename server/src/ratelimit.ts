import type { FastifyRequest } from 'fastify';
import { isIP } from 'node:net';

/** Proxies en los que se confia para X-Forwarded-For: solo redes locales (tunel, Docker, proxy propio). */
export const TRUSTED_PROXIES = 'loopback, linklocal, uniquelocal';

/** IP del visitante. Detras de Cloudflare llega en CF-Connecting-IP (el puerto solo escucha en local). */
export function clientIp(req: FastifyRequest): string {
  const cf = req.headers['cf-connecting-ip'];
  return typeof cf === 'string' && isIP(cf) ? cf : req.ip;
}

export const perIp = (max: number) => ({
  config: { rateLimit: { max, timeWindow: '1 minute', keyGenerator: (req: FastifyRequest) => `ip:${clientIp(req)}` } },
});
