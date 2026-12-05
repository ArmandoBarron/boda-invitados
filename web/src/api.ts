export type Status = 'pendiente' | 'confirmado' | 'no_asiste';
export type MessageType = 'invitacion' | 'recordatorio' | 'mesa';

export interface Seat {
  tableId: number;
  count: number;
}

export interface Invitation {
  id: number;
  name: string;
  phone: string;
  token: string;
  group: string;
  notes: string;
  passes: number;
  status: Status;
  attending: number;
  released: string | null;
  inviteSentAt: number | null;
  reminderSentAt: number | null;
  tableSentAt: number | null;
  openedAt: number | null;
  respondedAt: number | null;
  seats: Seat[];
}

export interface Table {
  id: number;
  name: string;
  capacity: number;
  /** Posicion en el plano (0 a 1); null mientras no se acomode a mano. */
  posX: number | null;
  posY: number | null;
}

export interface Settings {
  hosts: string;
  date: string;
  time: string;
  place: string;
  mapUrl: string;
  deadline: string;
  tableCapacity: number;
  tablesPublished: boolean;
  rsvpHeading: string;
  rsvpMessage: string;
  inviteTemplate: string;
  reminderTemplate: string;
  tableTemplate: string;
}

export interface EventSummary {
  id: number;
  name: string;
  role: 'dueno' | 'editor';
  invitations: number;
  confirmed: number;
}

export interface State {
  event: { id: number; name: string; role: 'dueno' | 'editor' };
  user: { id: number; email: string; name: string };
  settings: Settings;
  invitations: Invitation[];
  tables: Table[];
  baseUrl: string;
  rsvpClosed: boolean;
}

export interface Message {
  invitationId: number;
  name: string;
  phone: string;
  number: string | null;
  text: string;
  sentAt: number | null;
}

export interface Planned {
  name: string;
  phone: string;
  group: string;
  passes: number;
  status: Status;
  attending: number;
  tables: { name: string; count: number }[];
  warnings: string[];
  duplicate: boolean;
}

export interface Member {
  id: number;
  name: string;
  email: string;
  role: 'dueno' | 'editor';
}

export interface Rsvp {
  event: string;
  hosts: string;
  heading: string;
  message: string;
  date: string;
  time: string;
  place: string;
  mapUrl: string;
  deadline: string;
  closed: boolean;
  name: string;
  passes: number;
  status: Status;
  attending: number;
  responded: boolean;
  table: string;
}

export const STATUS_LABEL: Record<Status, string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  no_asiste: 'No asiste',
};

/** Lugares que ocupa el grupo (igual que en el servidor). */
export const headcount = (i: Pick<Invitation, 'status' | 'attending' | 'passes'>) =>
  i.status === 'confirmado' ? i.attending : i.status === 'pendiente' ? i.passes : 0;

/** Minusculas y sin acentos, para buscar y ordenar. */
export const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export const plural =(n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export const waUrl = (number: string, text: string) => `https://wa.me/${number}?text=${encodeURIComponent(text)}`;

export const isLocal = (url: string) => /\/\/(localhost|127\.)/.test(url);

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: body === undefined || isForm ? undefined : { 'content-type': 'application/json' },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Algo salió mal');
  return data as T;
}
