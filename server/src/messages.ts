import { headcount, type Invitation, type Table } from './data.js';
import { toWhatsApp } from './phone.js';
import { longDate, type Settings } from './settings.js';

export const MESSAGE_TYPES = ['invitacion', 'recordatorio', 'mesa'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const SENT_COLUMN = {
  invitacion: 'invite_sent_at',
  recordatorio: 'reminder_sent_at',
  mesa: 'table_sent_at',
} as const;

export const TEMPLATE_KEY = {
  invitacion: 'inviteTemplate',
  recordatorio: 'reminderTemplate',
  mesa: 'tableTemplate',
} as const;

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** Lo que no es una variable conocida se deja tal cual, para que el error se vea. */
export function render(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => (Object.hasOwn(values, key) ? values[key]! : match));
}

/** "Mesa 3", o "Mesa 3 (2 personas) y Mesa 4 (1 persona)" si el grupo quedo separado. */
export function seatingText(inv: Invitation, tables: Table[]): string {
  const names = new Map(tables.map((t) => [t.id, t.name]));
  const [first] = inv.seats;
  if (!first) return '';
  if (inv.seats.length === 1 && first.count >= headcount(inv)) return names.get(first.tableId)!;
  return new Intl.ListFormat('es').format(
    inv.seats.map((s) => `${names.get(s.tableId)} (${plural(s.count, 'persona', 'personas')})`),
  );
}

export function variables(
  inv: Invitation,
  tables: Table[],
  settings: Settings,
  event: string,
  baseUrl: string,
): Record<string, string> {
  const companions = inv.passes - 1;
  return {
    nombre: inv.name,
    evento: event,
    anfitriones: settings.hosts,
    novios: settings.hosts,
    pases: plural(inv.passes, 'lugar', 'lugares'),
    acompanantes: companions ? plural(companions, 'acompañante', 'acompañantes') : 'sin acompañantes',
    asisten: plural(headcount(inv), 'persona', 'personas'),
    fecha: longDate(settings.date),
    hora: settings.time,
    lugar: settings.place,
    limite: longDate(settings.deadline),
    mesa: seatingText(inv, tables),
    link: `${baseUrl}/i/${inv.token}`,
  };
}

/** A quien le toca cada tipo de mensaje. */
function applies(type: MessageType, inv: Invitation): boolean {
  if (type === 'mesa') return inv.status === 'confirmado' && inv.seats.length > 0;
  return inv.status === 'pendiente' && (type === 'invitacion' || inv.inviteSentAt !== null);
}

export function buildMessages(
  type: MessageType,
  template: string,
  invitations: Invitation[],
  tables: Table[],
  settings: Settings,
  event: string,
  baseUrl: string,
) {
  return invitations
    .filter((inv) => applies(type, inv))
    .map((inv) => ({
      invitationId: inv.id,
      name: inv.name,
      phone: inv.phone,
      number: toWhatsApp(inv.phone),
      text: render(template, variables(inv, tables, settings, event, baseUrl)),
      sentAt: { invitacion: inv.inviteSentAt, recordatorio: inv.reminderSentAt, mesa: inv.tableSentAt }[type],
    }));
}
