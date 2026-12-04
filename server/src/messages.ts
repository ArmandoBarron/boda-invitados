import type { Invitation, Table } from './data.js';
import { waLink } from './phone.js';
import { longDate, type Settings } from './settings.js';

export const MESSAGE_TYPES = ['invitacion', 'recordatorio', 'mesa'] as const;
export type MessageType = (typeof MESSAGE_TYPES)[number];

export const SENT_COLUMN = {
  invitacion: 'invite_sent_at',
  recordatorio: 'reminder_sent_at',
  mesa: 'table_sent_at',
} as const;

export function render(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match);
}

/** "• Ana: Mesa 3" por cada confirmado sentado. */
export function seatingText(inv: Invitation, tables: Table[]): string {
  const names = new Map(tables.map((t) => [t.id, t.name]));
  return inv.guests
    .filter((g) => g.status === 'confirmado' && g.tableId !== null)
    .map((g) => `• ${g.name}: ${names.get(g.tableId!)}`)
    .join('\n');
}

/** A quien le toca cada tipo de mensaje. */
function applies(type: MessageType, inv: Invitation, seating: string): boolean {
  if (type === 'mesa') return seating !== '';
  const pending = inv.guests.some((g) => g.status === 'pendiente');
  return type === 'invitacion' ? pending : pending && inv.inviteSentAt !== null;
}

export function buildMessages(
  type: MessageType,
  invitations: Invitation[],
  tables: Table[],
  settings: Settings,
  baseUrl: string,
) {
  const template = {
    invitacion: settings.inviteTemplate,
    recordatorio: settings.reminderTemplate,
    mesa: settings.tableTemplate,
  }[type];
  return invitations.flatMap((inv) => {
    const seating = seatingText(inv, tables);
    if (!applies(type, inv, seating)) return [];
    const passes = inv.guests.length;
    const text = render(template, {
      nombre: inv.name,
      novios: settings.couple,
      pases: passes === 1 ? '1 lugar' : `${passes} lugares`,
      fecha: longDate(settings.date),
      hora: settings.time,
      lugar: settings.place,
      limite: longDate(settings.deadline),
      mesa: seating,
      link: `${baseUrl}/i/${inv.token}`,
    });
    const sentAt = { invitacion: inv.inviteSentAt, recordatorio: inv.reminderSentAt, mesa: inv.tableSentAt }[type];
    return [{ invitationId: inv.id, name: inv.name, phone: inv.phone, text, url: waLink(inv.phone, text), sentAt }];
  });
}
