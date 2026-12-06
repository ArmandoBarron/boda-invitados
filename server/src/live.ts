import type { ServerResponse } from 'node:http';

/** Quien hace algo: un miembro del evento (o, en `guest`, un invitado que responde desde su link). */
export interface Who {
  id: number;
  name: string;
}

/** Lo que alguien tiene abierto para editar. */
export interface Focus {
  kind: 'invitation' | 'table';
  id: number;
}

export interface Presence {
  client: string;
  user: Who;
  /** Pantalla: resumen, invitados, mesas... */
  view: string;
  focus: Focus | null;
  /** Claves de las fichas elegidas en Mesas. */
  selection: string[];
}

export type Patch = Partial<Pick<Presence, 'view' | 'focus' | 'selection'>>;

interface Connection {
  eventId: number;
  presence: Presence;
  res: ServerResponse;
  heartbeat: NodeJS.Timeout;
  openedAt: number;
}

/** Cuantas pestanas abiertas por persona y por evento; la mas vieja cede su lugar. */
export const MAX_PER_USER = 5;
export const MAX_PER_EVENT = 20;
export const HEARTBEAT_MS = 20_000;

/**
 * Quien esta conectado a cada evento y a quien avisar cuando algo cambia. Todo en memoria:
 * la app corre en un solo proceso y la presencia se vuelve a armar sola cuando las pestanas se reconectan.
 */
export class LiveHub {
  private events = new Map<number, Map<string, Connection>>();

  /** Abre la conexion SSE de una pestana. Si esa pestana ya tenia una, la reemplaza. */
  connect(eventId: number, user: Who, client: string, res: ServerResponse): void {
    const conns = this.events.get(eventId) ?? new Map<string, Connection>();
    this.events.set(eventId, conns);
    this.drop(eventId, client);

    const ofUser = [...conns.values()].filter((c) => c.presence.user.id === user.id);
    for (const old of ofUser.sort((a, b) => a.openedAt - b.openedAt).slice(0, Math.max(0, ofUser.length - MAX_PER_USER + 1))) {
      this.drop(eventId, old.presence.client);
    }
    if (conns.size >= MAX_PER_EVENT) {
      const oldest = [...conns.values()].sort((a, b) => a.openedAt - b.openedAt)[0];
      if (oldest) this.drop(eventId, oldest.presence.client);
    }

    const presence: Presence = { client, user, view: '', focus: null, selection: [] };
    const heartbeat = setInterval(() => this.write(res, ': ping\n\n'), HEARTBEAT_MS);
    heartbeat.unref();
    conns.set(client, { eventId, presence, res, heartbeat, openedAt: Date.now() });
    res.on('close', () => {
      // Solo si sigue siendo esta misma conexion (una reconexion con el mismo id ya la reemplazo).
      if (this.events.get(eventId)?.get(client)?.res === res) this.drop(eventId, client);
    });

    this.send(res, 'hello', { client, presence: this.presence(eventId) });
    this.broadcastPresence(eventId);
  }

  /** Actualiza lo que hace una pestana. Devuelve false si esa pestana no esta conectada con esa cuenta. */
  update(eventId: number, userId: number, client: string, patch: Patch): boolean {
    const conn = this.events.get(eventId)?.get(client);
    if (!conn || conn.presence.user.id !== userId) return false;
    Object.assign(conn.presence, patch);
    this.broadcastPresence(eventId);
    return true;
  }

  presence(eventId: number): Presence[] {
    return [...(this.events.get(eventId)?.values() ?? [])].map((c) => c.presence);
  }

  /** Avisa a todas las pestanas del evento, menos a la que origino el cambio. */
  publish(eventId: number, event: string, data: unknown, exceptClient?: string): void {
    for (const [client, conn] of this.events.get(eventId) ?? []) {
      if (client !== exceptClient) this.send(conn.res, event, data);
    }
  }

  closeAll(): void {
    for (const [eventId, conns] of [...this.events]) {
      for (const client of [...conns.keys()]) this.drop(eventId, client, false);
    }
  }

  private drop(eventId: number, client: string, announce = true): void {
    const conns = this.events.get(eventId);
    const conn = conns?.get(client);
    if (!conns || !conn) return;
    clearInterval(conn.heartbeat);
    conns.delete(client);
    if (!conns.size) this.events.delete(eventId);
    try {
      conn.res.end();
    } catch {
      // Ya estaba cerrada.
    }
    if (announce) this.broadcastPresence(eventId);
  }

  private broadcastPresence(eventId: number): void {
    this.publish(eventId, 'presence', this.presence(eventId));
  }

  private send(res: ServerResponse, event: string, data: unknown): void {
    this.write(res, `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  }

  private write(res: ServerResponse, chunk: string): void {
    if (res.writable) res.write(chunk);
  }
}
