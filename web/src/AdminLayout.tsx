import { useCallback, useEffect, useState } from 'react';
import { NavLink, Outlet, useOutletContext } from 'react-router-dom';
import { api, ApiError, type State } from './api';
import { Login } from './pages/Login';
import { Particles } from './Particles';

export interface Admin {
  state: State;
  reload: () => Promise<void>;
  /** Ejecuta un cambio, muestra el error si falla y recarga. Devuelve si salio bien. */
  act: (change: () => Promise<unknown>) => Promise<boolean>;
}

export const useAdmin = () => useOutletContext<Admin>();

const LINKS = [
  ['/', 'Resumen', '◎'],
  ['/invitados', 'Invitados', '☺'],
  ['/whatsapp', 'WhatsApp', '✉'],
  ['/mesas', 'Mesas', '◯'],
  ['/ajustes', 'Ajustes', '⚙'],
] as const;

export function AdminLayout() {
  const [state, setState] = useState<State | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [error, setError] = useState('');

  const fail = useCallback((err: unknown) => {
    if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
    else setError(err instanceof Error ? err.message : 'Algo salió mal');
  }, []);

  const reload = useCallback(async () => {
    try {
      setState(await api<State>('GET', '/admin/state'));
      setNeedsLogin(false);
    } catch (err) {
      fail(err);
    }
  }, [fail]);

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
    if (state) document.title = state.settings.couple || 'Nuestra boda';
  }, [state]);

  if (needsLogin) return <Login onDone={reload} />;
  if (!state) return <p className="p-10 text-center text-suave">{error || 'Cargando…'}</p>;

  const logout = async () => {
    await api('POST', '/auth/logout');
    setState(null);
    setNeedsLogin(true);
  };

  return (
    <>
      <Particles density={0.25} />
      <nav className="no-imprimir fixed inset-x-0 bottom-0 z-20 border-t border-linea bg-white/85 backdrop-blur-md md:top-0 md:bottom-auto md:border-t-0 md:border-b">
        <div className="mx-auto flex max-w-6xl items-center justify-around gap-1 px-2 py-2 md:justify-start md:px-6">
          <span className="mr-auto hidden truncate font-medium md:block">{state.settings.couple}</span>
          {LINKS.map(([to, label, icon]) => (
            <NavLink
              key={to}
              to={to}
              end
              className={({ isActive }) =>
                `flex flex-col items-center rounded-full px-2 py-1 text-xs transition md:flex-row md:px-4 md:py-2 md:text-sm ${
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
          <button type="button" className="ml-3 hidden cursor-pointer text-sm text-suave hover:text-tinta md:block" onClick={logout}>
            Salir
          </button>
        </div>
      </nav>
      <main className="mx-auto max-w-6xl animate-aparecer px-4 pt-8 pb-28 md:px-6 md:pt-24 md:pb-16">
        <Outlet context={{ state, reload, act } satisfies Admin} />
        <button type="button" className="no-imprimir mt-10 cursor-pointer text-sm text-suave underline md:hidden" onClick={logout}>
          Cerrar sesión
        </button>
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
