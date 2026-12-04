export type Status = 'pendiente' | 'confirmado' | 'no_asiste';
export type MessageType = 'invitacion' | 'recordatorio' | 'mesa';

export interface Guest {
  id: number;
  name: string;
  companion: boolean;
  status: Status;
  diet: string;
  tableId: number | null;
  releasedFrom: string | null;
}

export interface Invitation {
  id: number;
  name: string;
  phone: string;
  token: string;
  group: string;
  notes: string;
  inviteSentAt: number | null;
  reminderSentAt: number | null;
  tableSentAt: number | null;
  openedAt: number | null;
  respondedAt: number | null;
  guests: Guest[];
}

export interface Table {
  id: number;
  name: string;
  capacity: number;
}

export interface Settings {
  couple: string;
  date: string;
  time: string;
  place: string;
  mapUrl: string;
  deadline: string;
  tableCapacity: number;
  tablesPublished: boolean;
  inviteTemplate: string;
  reminderTemplate: string;
  tableTemplate: string;
}

export interface State {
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
  text: string;
  url: string | null;
  sentAt: number | null;
}

export interface Planned {
  name: string;
  phone: string;
  group: string;
  guests: { name: string; status: Status }[];
  warnings: string[];
  duplicate: boolean;
}

export interface RsvpGuest {
  id: number;
  name: string;
  companion: boolean;
  status: Status;
  diet: string;
  table: string | null;
}

export interface Rsvp {
  couple: string;
  date: string;
  time: string;
  place: string;
  mapUrl: string;
  deadline: string;
  closed: boolean;
  name: string;
  responded: boolean;
  guests: RsvpGuest[];
}

export const STATUS_LABEL: Record<Status, string> = {
  pendiente: 'Pendiente',
  confirmado: 'Confirmado',
  no_asiste: 'No asiste',
};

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
