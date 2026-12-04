import { useCallback, useEffect, useState } from 'react';
import { Link, NavLink, Outlet, useOutletContext, useParams } from 'react-router-dom';
import { api, ApiError, type State } from './api';
import { Login } from './pages/Login';
import { Particles } from './Particles';

export interface EventContext {
  state: State;
  /** Ruta de la web dentro del evento. */
  path: (to?: string) => string;
  /** Peticion a la API del evento. */
  call: <T = unknown>(method: string, url: string, body?: unknown) => Promise<T>;
  /** Ejecuta un cambio, muestra el error si falla y recarga. Devuelve si salio bien. */
  act: (change: () => Promise<unknown>) => Promise<boolean>;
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

  // Las confirmaciones llegan solas: se refresca al volver a la ventana y cada 30 s.
  useEffect(() => {
    void reload();
    const refresh = () => {
      if (document.visibilityState === 'visible') void reload();
    };
    const timer = setInterval(refresh, 30_000);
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
        </div>
      </nav>
      <main className="mx-auto max-w-6xl animate-aparecer px-4 pt-6 pb-28 md:px-6 md:pt-24 md:pb-16">
        <Link to="/" className="no-imprimir mb-4 block text-sm text-suave md:hidden">
          ← Mis eventos · {state.event.name}
        </Link>
        <Outlet context={{ state, path, call, act } satisfies EventContext} />
      </main>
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
