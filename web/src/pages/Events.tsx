import { useCallback, useEffect, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { api, ApiError, plural, type EventSummary } from '../api';
import { Particles } from '../Particles';
import { Field, Modal, PageHeader } from '../ui';
import { Login } from './Login';

export function Events() {
  const navigate = useNavigate();
  const [events, setEvents] = useState<EventSummary[] | null>(null);
  const [needsLogin, setNeedsLogin] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');
  const [changing, setChanging] = useState(false);

  const load = useCallback(async () => {
    try {
      setEvents(await api<EventSummary[]>('GET', '/admin/events'));
      setNeedsLogin(false);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) setNeedsLogin(true);
      else setError((err as Error).message);
    }
  }, []);

  useEffect(() => {
    document.title = 'Mis eventos';
    void load();
  }, [load]);

  if (needsLogin) return <Login onDone={load} />;
  if (!events) return <p className="p-10 text-center text-suave">{error || 'Cargando…'}</p>;

  const create = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      const { id } = await api<{ id: number }>('POST', '/admin/events', { name });
      navigate(`/e/${id}/ajustes`);
    } catch (err) {
      setError((err as Error).message);
    }
  };

  const logout = async () => {
    await api('POST', '/auth/logout');
    setEvents(null);
    setNeedsLogin(true);
  };

  return (
    <main className="mx-auto max-w-4xl animate-aparecer px-4 py-12">
      <Particles density={0.5} />
      <PageHeader title="Mis eventos">
        <button type="button" className="btn" onClick={() => setChanging(true)}>
          Cambiar contraseña
        </button>
        <button type="button" className="btn" onClick={logout}>
          Salir
        </button>
      </PageHeader>

      <ul className="grid gap-4 sm:grid-cols-2">
        {events.map((event) => (
          <li key={event.id}>
            <Link to={`/e/${event.id}`} className="tarjeta block transition hover:-translate-y-1 hover:shadow-lg">
              <h2 className="text-2xl font-medium tracking-tight">{event.name}</h2>
              <p className="text-suave">
                {plural(event.invitations, 'invitación', 'invitaciones')} · {plural(event.confirmed, 'confirmado', 'confirmados')}
              </p>
              {event.role === 'editor' && <p className="mt-1 text-xs text-suave">Compartido contigo</p>}
            </Link>
          </li>
        ))}
      </ul>

      <form onSubmit={create} className="tarjeta mt-6 flex flex-col gap-3 sm:flex-row sm:items-end">
        <div className="flex-1">
          <Field label={events.length ? 'Nuevo evento' : 'Crea tu primer evento'}>
            <input className="campo" value={name} onChange={(e) => setName(e.target.value)} placeholder="Ej. Nuestra boda" required maxLength={120} />
          </Field>
        </div>
        <button className="btn btn-primario">Crear</button>
      </form>
      {error && <p role="alert" className="mt-3 text-no">{error}</p>}
      {changing && <PasswordDialog onClose={() => setChanging(false)} />}
    </main>
  );
}

function PasswordDialog({ onClose }: { onClose: () => void }) {
  const [message, setMessage] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    if (form.get('next') !== form.get('repeat')) return setMessage('Las contraseñas nuevas no coinciden');
    try {
      await api('POST', '/auth/password', { current: form.get('current'), next: form.get('next') });
      setDone(true);
      setMessage('Contraseña cambiada. Se cerraron tus otras sesiones.');
    } catch (err) {
      setMessage((err as Error).message);
    }
  };

  return (
    <Modal title="Cambiar contraseña" onClose={onClose}>
      <form onSubmit={submit} className="space-y-3">
        <Field label="Contraseña actual">
          <input className="campo" name="current" type="password" autoComplete="current-password" required />
        </Field>
        <Field label="Contraseña nueva" hint="Mínimo 10 caracteres">
          <input className="campo" name="next" type="password" autoComplete="new-password" minLength={10} required />
        </Field>
        <Field label="Repite la nueva">
          <input className="campo" name="repeat" type="password" autoComplete="new-password" required />
        </Field>
        {message && <p role="status" className={done ? 'text-si' : 'text-no'}>{message}</p>}
        <button className="btn btn-primario" disabled={done}>
          Guardar
        </button>
      </form>
    </Modal>
  );
}
