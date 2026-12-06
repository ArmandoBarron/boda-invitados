export type Status = 'pendiente' | 'confirmado' | 'no_asiste';
export type MessageType = 'invitacion' | 'recordatorio' | 'mesa';
/** De que lado viene la invitacion; '' = sin definir. */
export type Side = '' | 'novio' | 'novia' | 'ambos';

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
  side: Side;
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
  /** Nota privada del equipo (no la ve el invitado). */
  notes: string;
  /** Bloqueada: no se mueve gente, ni se edita ni se borra. */
  locked: boolean;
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

export const SIDES: readonly Side[] = ['novio', 'novia', 'ambos', ''];

export const SIDE_LABEL: Record<Side, string> = {
  '': 'Sin definir',
  novio: 'Novio',
  novia: 'Novia',
  ambos: 'Ambos',
};

export interface SideStats {
  invitations: number;
  places: number;
  confirmed: number;
  pending: number;
  declined: number;
}

/** Totales por lado, con las mismas cuentas del resumen (lugares = pases). */
export function sideStats(invitations: Pick<Invitation, 'side' | 'passes' | 'status' | 'attending'>[]): Record<Side, SideStats> {
  const stats = Object.fromEntries(
    SIDES.map((s) => [s, { invitations: 0, places: 0, confirmed: 0, pending: 0, declined: 0 }]),
  ) as Record<Side, SideStats>;
  for (const i of invitations) {
    const s = stats[i.side];
    s.invitations += 1;
    s.places += i.passes;
    s.confirmed += i.attending;
    if (i.status === 'pendiente') s.pending += i.passes;
  }
  for (const s of Object.values(stats)) s.declined = s.places - s.confirmed - s.pending;
  return stats;
}

/** Cuanta gente de cada lado hay sentada en una mesa. */
export type SideCounts = Record<Side, number>;

/** Pasa de este porcentaje (de novio + novia) para decir que la mesa es de un lado. */
export const SIDE_MAJORITY = 0.6;

export type TableSide =
  | { kind: 'novio' | 'novia'; of: number; count: number }
  | { kind: 'mixta'; of: number; count: 0 }
  | { kind: 'sin'; of: 0; count: 0 };

/**
 * Mayoria de una mesa: mas del 60 % de las personas sentadas que son del novio o de la novia.
 * "Ambos" y los sin definir no inclinan la balanza; si no pasa ningun lado, es mixta.
 */
export function tableSide(counts: SideCounts): TableSide {
  const of = counts.novio + counts.novia;
  if (of === 0) return { kind: 'sin', of: 0, count: 0 };
  if (counts.novio / of > SIDE_MAJORITY) return { kind: 'novio', of, count: counts.novio };
  if (counts.novia / of > SIDE_MAJORITY) return { kind: 'novia', of, count: counts.novia };
  return { kind: 'mixta', of, count: 0 };
}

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

/** Lo que alguien tiene abierto para editar. */
export interface Focus {
  kind: 'invitation' | 'table';
  id: number;
}

/** Una pestana conectada al evento y lo que hace ahi. */
export interface Peer {
  client: string;
  user: { id: number; name: string };
  view: string;
  focus: Focus | null;
  selection: string[];
}

function newClientId(): string {
  if (typeof crypto.randomUUID === 'function') return crypto.randomUUID();
  // Sin HTTPS (por ejemplo en la red de la casa) no hay randomUUID.
  return Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** Identifica esta pestana ante el servidor: asi sus cambios no se le avisan a ella misma. */
export const CLIENT_ID = newClientId();

export async function api<T = unknown>(method: string, url: string, body?: unknown): Promise<T> {
  const isForm = body instanceof FormData;
  let res: Response;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: { 'x-live-client': CLIENT_ID, ...(body === undefined || isForm ? {} : { 'content-type': 'application/json' }) },
      body: body === undefined ? undefined : isForm ? body : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, 'Sin conexión con el servidor');
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(res.status, data?.error ?? 'Algo salió mal');
  return data as T;
}
