import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useOutletContext, useParams } from 'react-router-dom';
import { api, ApiError, type Focus, type Peer, type State } from './api';
import { useLive } from './live';
import { Login } from './pages/Login';
import { Particles } from './Particles';
import { PeerAvatars } from './PeerBadges';

export interface EventContext {
  state: State;
  /** Ruta de la web dentro del evento. */
  path: (to?: string) => string;
  /** Peticion a la API del evento. */
  call: <T = unknown>(method: string, url: string, body?: unknown) => Promise<T>;
  /** Ejecuta un cambio, muestra el error si falla y recarga. Devuelve si salio bien. */
  act: (change: () => Promise<unknown>) => Promise<boolean>;
  /** Las demas personas conectadas al evento y lo que hacen. */
  peers: Peer[];
  /** Cuenta a los demas lo que hago: lo que edito y lo que tengo elegido. */
  setPresence: (patch: { view?: string; focus?: Focus | null; selection?: string[] }) => void;
}

export const useEvent = () => useOutletContext<EventContext>();

const LINKS = [
  ['', 'Resumen', '◎'],
  ['invitados', 'Invitados', '☺'],
  ['whatsapp', 'WhatsApp', '✉'],
  ['mesas', 'Mesas', '◯'],
  ['ajustes', 'Ajustes', '⚙'],
  ['equipo', 'Equipo', '☍'],
] as const;

export function EventLayout() {
  const { eventId } = useParams();
  const [state, setState] = useState<State | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState('');

  const call = useCallback(
    <T,>(method: string, url: string, body?: unknown) => api<T>(method, `/admin/events/${Number(eventId)}${url}`, body),
    [eventId],
  );
  const path = useCallback((to = '') => `/e/${eventId}${to && `/${to}`}`, [eventId]);

  const fail = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
    else setError(err instanceof Error ? err.message : 'Algo salió mal');
  }, []);

  const reload = useCallback(async () => {
    try {
      setState(await call<State>('GET', '/state'));
      setNeedsLogin(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 404) setState(null);
      fail(err);
    }
  }, [call, fail]);

  const act = useCallback(
    async (change: () => Promise<unknown>) => {
      setError('');
      try {
        await change();
        return true;
      } catch (err) {
        fail(err);
        return false;
      } finally {
        await reload();
      }
    },
    [fail, reload],
  );

  const live = useLive(Number(eventId), state?.user.id, reload);
  const { setPresence } = live;
  const connected = useRef(false);
  useEffect(() => {
    connected.current = live.connected;
  }, [live.connected]);

  // Pantalla en la que estoy, para que los demas me vean ahi.
  const view = useLocation().pathname.split('/')[3] || 'resumen';
  useEffect(() => setPresence({ view }), [view, setPresence]);

  // Los cambios llegan solos por la conexion en vivo; si esta caida, se refresca al volver a la ventana y cada 30 s.
  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const poll = () => {
      if (!connected.current) refresh();
    };
    const timer = setInterval(poll, 30_000);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [reload]);

  useEffect(() => {
    if (state) document.title = state.event.name;
  }, [state]);

  if (needsLogin) return <Login onDone={reload} />;
  if (!state || state.event.id !== Number(eventId)) {
    return (
      <p className="p-10 text-center text-suave">
        {error || 'Cargando…'}{' '}
        {error && (
          <Link to="/" className="underline">
            Mis eventos
          </Link>
        )}
      </p>
    );
  }

  const links = LINKS.filter(([to]) => to !== 'equipo' || state.event.role === 'dueno');

  return (
    <>
      <Particles density={0.25} />
      <nav className="no-imprimir fixed inset-x-0 bottom-0 z-20 border-t border-linea bg-white/85 backdrop-blur-md md:top-0 md:bottom-auto md:border-t-0 md:border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-around gap-1 px-1 py-2 md:justify-start md:px-6">
          <Link to="/" className="mr-auto hidden min-w-0 items-center gap-2 font-medium md:flex" title="Mis eventos">
            <span aria-hidden className="text-suave">
              ←
            </span>
            <span className="truncate">{state.event.name}</span>
          </Link>
          {links.map(([to, label, icon]) => (
            <NavLink
              key={to}
              to={path(to)}
              end
              className={({ isActive }) =>
                `flex flex-col items-center rounded-full px-1.5 py-1 text-[0.7rem] transition md:flex-row md:px-4 md:py-2 md:text-sm ${
                  isActive ? 'bg-tinta text-white' : 'text-suave hover:bg-nube'
                }`
              }
            >
              <span aria-hidden className="text-base md:hidden">
                {icon}
              </span>
              {label}
            </NavLink>
          ))}
          <div className="ml-3 hidden items-center gap-2 md:flex">
            <PeerAvatars peers={live.peers} />
            {live.lost && <OfflineBadge />}
          </div>
        </div>
      </nav>
      <main className="mx-auto max-w-6xl animate-aparecer px-4 pt-6 pb-28 md:px-6 md:pt-24 md:pb-16">
        <div className="no-imprimir mb-4 flex items-center justify-between gap-3 md:hidden">
          <Link to="/" className="min-w-0 truncate text-sm text-suave">
            ← Mis eventos · {state.event.name}
          </Link>
          <div className="flex shrink-0 items-center gap-2">
            {live.lost && <OfflineBadge />}
            <PeerAvatars peers={live.peers} />
          </div>
        </div>
        <Outlet context={{ state, path, call, act, peers: live.peers, setPresence } satisfies EventContext} />
      </main>
      {/* Lo que hacen los demas, en una linea y sin quitarle el foco a lo que estas haciendo. */}
      <div role="status" aria-live="polite" className="no-imprimir pointer-events-none fixed top-3 right-3 z-30 flex max-w-xs flex-col items-end gap-2 md:top-20">
        {live.notices.map((n) => (
          <p key={n.id} className="pointer-events-auto animate-aparecer rounded-2xl bg-tinta px-4 py-2 text-sm text-white shadow-xl">
            {n.text}
          </p>
        ))}
      </div>
      {error && (
        <div role="alert" className="fixed inset-x-4 bottom-20 z-30 mx-auto flex max-w-lg items-center gap-3 rounded-2xl bg-tinta p-4 text-white shadow-xl md:bottom-6">
          <span className="flex-1">{error}</span>
          <button type="button" className="cursor-pointer underline" onClick={() => setError('')}>
            Cerrar
          </button>
        </div>
      )}
    </>
  );
}

/** Sin la conexion en vivo no se ve lo que hacen los demas, pero todo sigue funcionando (se refresca cada 30 s). */
function OfflineBadge() {
  return (
    <span role="status" className="rounded-full bg-espera-fondo px-2.5 py-1 text-xs font-medium whitespace-nowrap text-espera" title="Se reconecta sola. Mientras tanto la página se actualiza cada 30 segundos.">
      Sin conexión en vivo
    </span>
  );
}
