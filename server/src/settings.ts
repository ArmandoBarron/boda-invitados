import { z } from 'zod';
import { all, run, tx, type Db } from './db.js';

const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);

export const settingsSchema = z.object({
  couple: z.string().max(120),
  date,
  time: z.string().max(40),
  place: z.string().max(200),
  mapUrl: z.union([z.literal(''), z.string().max(500).regex(/^https?:\/\//, 'El mapa debe ser un enlace http(s)')]),
  deadline: date,
  tableCapacity: z.number().int().min(1).max(50),
  tablesPublished: z.boolean(),
  inviteTemplate: z.string().min(1).max(1500),
  reminderTemplate: z.string().min(1).max(1500),
  tableTemplate: z.string().min(1).max(1500),
});

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  couple: 'Nuestra boda',
  date: '',
  time: '',
  place: '',
  mapUrl: '',
  deadline: '',
  tableCapacity: 10,
  tablesPublished: false,
  inviteTemplate:
    '¡Hola {nombre}! 💍\nQueremos invitarte a nuestra boda el {fecha} en {lugar}.\nTenemos {pases} para ti. Confírmanos aquí antes del {limite}:\n{link}\n\n{novios}',
  reminderTemplate:
    '¡Hola {nombre}! Aún no tenemos tu confirmación para la boda 🙏\nResponde aquí antes del {limite}:\n{link}',
  tableTemplate: '¡Hola {nombre}! Ya casi es el día 🎉\nTu lugar en la boda:\n{mesa}\nDetalles: {link}',
};

export function getSettings(db: Db): Settings {
  const stored = Object.fromEntries(
    all<{ key: string; value: string }>(db, 'SELECT key, value FROM settings').map((r) => [r.key, JSON.parse(r.value)]),
  );
  return { ...defaultSettings, ...stored };
}

export function saveSettings(db: Db, patch: Partial<Settings>): Settings {
  tx(db, () => {
    for (const [key, value] of Object.entries(patch)) {
      run(
        db,
        'INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value',
        key,
        JSON.stringify(value),
      );
    }
  });
  return getSettings(db);
}

/** "2027-03-06" -> "sábado, 6 de marzo de 2027" */
export const longDate = (iso: string) =>
  iso ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)) : '';

/** La fecha limite es inclusiva, segun el calendario de la zona horaria de la boda. */
export function rsvpClosed(deadline: string, timeZone: string, at = new Date()): boolean {
  if (!deadline) return false;
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at) > deadline;
}
