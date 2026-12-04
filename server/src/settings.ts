import { z } from 'zod';
import { all, run, tx, type Db } from './db.js';

const date = z.union([z.literal(''), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)]);
const template = z.string().min(1, 'El mensaje no puede quedar vacío').max(1500);

export const settingsSchema = z.object({
  hosts: z.string().max(120),
  date,
  time: z.string().max(40),
  place: z.string().max(200),
  mapUrl: z.union([z.literal(''), z.string().max(500).regex(/^https?:\/\//, 'El mapa debe ser un enlace http(s)')]),
  deadline: date,
  tableCapacity: z.number().int().min(1).max(50),
  tablesPublished: z.boolean(),
  rsvpHeading: z.string().max(80),
  rsvpMessage: z.string().max(600),
  inviteTemplate: template,
  reminderTemplate: template,
  tableTemplate: template,
});

export type Settings = z.infer<typeof settingsSchema>;

export const defaultSettings: Settings = {
  hosts: '',
  date: '',
  time: '',
  place: '',
  mapUrl: '',
  deadline: '',
  tableCapacity: 10,
  tablesPublished: false,
  rsvpHeading: 'Estás invitado',
  rsvpMessage: '',
  inviteTemplate:
    '¡Hola {nombre}! 💍\nQueremos invitarte a {evento} el {fecha} en {lugar}.\nTenemos {pases} para ti. Confírmanos aquí antes del {limite}:\n{link}',
  reminderTemplate: '¡Hola {nombre}! Aún no tenemos tu confirmación para {evento} 🙏\nResponde aquí antes del {limite}:\n{link}',
  tableTemplate: '¡Hola {nombre}! Ya casi es el día 🎉\nTu mesa en {evento}: {mesa}\nDetalles: {link}',
};

export function getSettings(db: Db, eventId: number): Settings {
  const stored = Object.fromEntries(
    all<{ key: string; value: string }>(db, 'SELECT key, value FROM settings WHERE event_id = ?', eventId).map((r) => [
      r.key,
      JSON.parse(r.value),
    ]),
  );
  return { ...defaultSettings, ...stored };
}

export function saveSettings(db: Db, eventId: number, patch: Partial<Settings>): Settings {
  tx(db, () => {
    for (const [key, value] of Object.entries(patch)) {
      run(
        db,
        `INSERT INTO settings (event_id, key, value) VALUES (?, ?, ?)
         ON CONFLICT(event_id, key) DO UPDATE SET value = excluded.value`,
        eventId,
        key,
        JSON.stringify(value),
      );
    }
  });
  return getSettings(db, eventId);
}

/** "2027-03-06" -> "sábado, 6 de marzo de 2027" */
export const longDate = (iso: string) =>
  iso ? new Intl.DateTimeFormat('es-MX', { dateStyle: 'full', timeZone: 'UTC' }).format(new Date(`${iso}T00:00:00Z`)) : '';

/** La fecha limite es inclusiva, segun el calendario de la zona horaria del evento. */
export function rsvpClosed(deadline: string, timeZone: string, at = new Date()): boolean {
  if (!deadline) return false;
  return new Intl.DateTimeFormat('en-CA', { timeZone }).format(at) > deadline;
}
