import { resolve } from 'node:path';

export interface Admin {
  email: string;
  password: string;
}

export interface Config {
  port: number;
  dataDir: string;
  webDir: string;
  publicUrl: string;
  cookieSecure: boolean;
  timeZone: string;
  admins: Admin[];
  authRateMax: number;
  rsvpRateMax: number;
}

export function loadConfig(overrides: Partial<Config> = {}): Config {
  const e = process.env;
  const admins = [
    { email: e.ADMIN_EMAIL, password: e.ADMIN_PASSWORD },
    { email: e.ADMIN2_EMAIL, password: e.ADMIN2_PASSWORD },
  ].filter((a): a is Admin => Boolean(a.email && a.password));
  return {
    port: Number(e.PORT || 3000),
    dataDir: resolve(e.DATA_DIR || '../data'),
    webDir: resolve(e.WEB_DIR || '../web/dist'),
    publicUrl: (e.PUBLIC_URL || '').replace(/\/+$/, ''),
    cookieSecure: e.COOKIE_SECURE === 'true',
    timeZone: e.APP_TZ || 'America/Monterrey',
    admins,
    authRateMax: Number(e.AUTH_RATE_MAX || 10),
    rsvpRateMax: Number(e.RSVP_RATE_MAX || 60),
    ...overrides,
  };
}
