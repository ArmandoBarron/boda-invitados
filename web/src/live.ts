import { useCallback, useEffect, useRef, useState } from 'react';
import { api, CLIENT_ID, type Focus, type Peer } from './api';

export interface Notice {
  id: number;
  text: string;
}

interface Mine {
  view: string;
  focus: Focus | null;
  selection: string[];
}

const NOTICE_MS = 4000;
const MAX_NOTICES = 3;
/** Los cambios que llegan juntos (una importacion, varios movimientos) se recargan una sola vez. */
const RELOAD_DELAY_MS = 300;
const PRESENCE_DELAY_MS = 300;
const LOST_AFTER_MS = 5000;

/**
 * Conexion en vivo con el evento (Server-Sent Events): avisa cuando otra persona cambia algo, para recargar los
 * datos al instante, y comparte quien esta conectado, que edita y que selecciona. Si se corta, el navegador
 * reintenta solo y al volver recarga; mientras tanto la web sigue refrescandose cada 30 s.
 */
export function useLive(eventId: number, userId: number | undefined, reload: () => Promise<void>) {
  const [peers, setPeers] = useState<Peer[]>([]);
  const [connected, setConnected] = useState(false);
  const [notices, setNotices] = useState<Notice[]>([]);
  const [lost, setLost] = useState(false);
  const reloadRef = useRef(reload);
  const mine = useRef<Mine>({ view: '', focus: null, selection: [] });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const next = useRef(1);

  useEffect(() => {
    reloadRef.current = reload;
  }, [reload]);

  const sendPresence = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      // Si la conexion no esta lista el servidor responde ok: false; al conectar se vuelve a mandar.
      void api('POST', `/admin/events/${eventId}/presence`, { client: CLIENT_ID, ...mine.current }).catch(() => undefined);
    }, PRESENCE_DELAY_MS);
  }, [eventId]);

  /** Lo que hago ahora: pantalla, lo que edito y lo que tengo elegido. Se manda junto y sin saturar. */
  const setPresence = useCallback(
    (patch: Partial<Mine>) => {
      const before = JSON.stringify(mine.current);
      mine.current = { ...mine.current, ...patch };
      if (JSON.stringify(mine.current) !== before) sendPresence();
    },
    [sendPresence],
  );

  useEffect(() => {
    let reloading: ReturnType<typeof setTimeout> | undefined;
    let opened = false;
    const source = new EventSource(`/api/admin/events/${eventId}/live?client=${CLIENT_ID}`);

    source.addEventListener('hello', (e) => {
      setConnected(true);
      setPeers((JSON.parse((e as MessageEvent).data) as { presence: Peer[] }).presence);
      // Al reconectar pudo cambiar algo mientras no escuchaba.
      if (opened) void reloadRef.current();
      opened = true;
      sendPresence();
    });
    source.addEventListener('presence', (e) => setPeers(JSON.parse((e as MessageEvent).data) as Peer[]));
    source.addEventListener('changed', (e) => {
      const { by, text } = JSON.parse((e as MessageEvent).data) as { by: { name: string }; text: string };
      clearTimeout(reloading);
      reloading = setTimeout(() => void reloadRef.current(), RELOAD_DELAY_MS);
      if (!text) return;
      const id = next.current++;
      setNotices((list) => [...list, { id, text: `${by.name} ${text}` }].slice(-MAX_NOTICES));
      setTimeout(() => setNotices((list) => list.filter((n) => n.id !== id)), NOTICE_MS);
    });
    source.onerror = () => setConnected(false);

    return () => {
      source.close();
      clearTimeout(reloading);
      clearTimeout(timer.current);
      setConnected(false);
      setPeers([]);
    };
  }, [eventId, sendPresence]);

  // Un corte de un instante (al cambiar de pantalla, al reiniciar) no merece aviso.
  useEffect(() => {
    if (connected) return setLost(false);
    const wait = setTimeout(() => setLost(true), LOST_AFTER_MS);
    return () => clearTimeout(wait);
  }, [connected]);

  const dismiss = useCallback((id: number) => setNotices((list) => list.filter((n) => n.id !== id)), []);

  /** Las demas personas: mi otra pestana o dispositivo no cuenta como alguien con quien chocar. */
  const others = peers.filter((p) => p.user.id !== userId);
  return { peers: others, connected, lost, notices, dismiss, setPresence };
}
