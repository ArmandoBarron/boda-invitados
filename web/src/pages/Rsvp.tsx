import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { api, type Rsvp as RsvpData, type RsvpGuest, type Status } from '../api';
import { Particles } from '../Particles';

/** Pagina publica de cada invitacion. */
export function Rsvp() {
  const { token } = useParams();
  const [data, setData] = useState<RsvpData | null>(null);
  const [guests, setGuests] = useState<RsvpGuest[]>([]);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const load = (next: RsvpData) => {
    setData(next);
    // El nombre generico de un acompanante se muestra como campo vacio.
    setGuests(next.guests.map((g) => (g.companion && g.name.startsWith('Acompañante') ? { ...g, name: '' } : g)));
    document.title = next.couple;
  };

  useEffect(() => {
    api<RsvpData>('GET', `/rsvp/${encodeURIComponent(token!)}`).then(load, (err: Error) => setError(err.message));
  }, [token]);

  const patch = (id: number, change: Partial<RsvpGuest>) => {
    setGuests((list) => list.map((g) => (g.id === id ? { ...g, ...change } : g)));
    setDone(false);
  };

  const complete = guests.every((g) => g.status !== 'pendiente');

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      load(
        await api<RsvpData>('POST', `/rsvp/${encodeURIComponent(token!)}`, {
          guests: guests.map(({ id, status, name, diet }) => ({ id, status, name, diet })),
        }),
      );
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  if (!data) {
    return <main className="grid min-h-dvh place-items-center p-6 text-center text-suave">{error || 'Cargando…'}</main>;
  }

  const seats = data.guests.filter((g) => g.table);

  return (
    <main className="mx-auto min-h-dvh max-w-lg animate-aparecer px-4 py-12">
      <Particles />
      <header className="mb-10 text-center">
        <p className="mb-3 text-suave">Nos casamos</p>
        <h1 className="titulo">{data.couple}</h1>
        <p className="mt-5 text-lg first-letter:uppercase">{data.date}</p>
        <p className="text-suave">{[data.time, data.place].filter(Boolean).join(' · ')}</p>
        {data.mapUrl && (
          <a className="btn mt-4" href={data.mapUrl} target="_blank" rel="noreferrer">
            Ver mapa
          </a>
        )}
      </header>

      {seats.length > 0 && (
        <section className="tarjeta mb-6 text-center shadow-lg">
          <h2 className="mb-3 text-xl font-medium">Tu mesa</h2>
          {seats.map((g) => (
            <p key={g.id}>
              {g.name}: <strong>{g.table}</strong>
            </p>
          ))}
        </section>
      )}

      <form onSubmit={submit} className="tarjeta space-y-5 bg-white/90 backdrop-blur">
        <div>
          <h2 className="text-2xl font-medium">Hola, {data.name}</h2>
          <p className="text-suave">
            {data.closed
              ? 'Las confirmaciones ya cerraron. Si algo cambió, escríbenos directamente.'
              : `Reservamos ${guests.length === 1 ? '1 lugar' : `${guests.length} lugares`} para ti.${data.deadline ? ` Confirma antes del ${data.deadline}.` : ''}`}
          </p>
        </div>

        {guests.map((g) => (
          <fieldset key={g.id} className="space-y-2 border-t border-linea pt-4" disabled={data.closed}>
            {g.companion ? (
              <input
                className="campo"
                aria-label="Nombre de tu acompañante"
                placeholder="Nombre de tu acompañante"
                value={g.name}
                onChange={(e) => patch(g.id, { name: e.target.value })}
                maxLength={120}
              />
            ) : (
              <p className="font-medium">{g.name}</p>
            )}
            <div className="grid grid-cols-2 gap-2">
              {(
                [
                  ['confirmado', 'Sí asistiré'],
                  ['no_asiste', 'No podré'],
                ] as [Status, string][]
              ).map(([status, label]) => (
                <button key={status} type="button" className="chip justify-center" aria-pressed={g.status === status} onClick={() => patch(g.id, { status })}>
                  {label}
                </button>
              ))}
            </div>
            {g.status === 'confirmado' && (
              <input
                className="campo"
                aria-label="Alergias o preferencias de comida"
                placeholder="Alergias o preferencias de comida (opcional)"
                value={g.diet}
                onChange={(e) => patch(g.id, { diet: e.target.value })}
                maxLength={200}
              />
            )}
          </fieldset>
        ))}

        {error && <p role="alert" className="text-no">{error}</p>}
        {done && (
          <p role="status" className="rounded-2xl bg-si-fondo p-3 text-center text-si">
            ¡Gracias! Guardamos tu respuesta{data.closed ? '' : '; puedes cambiarla antes de la fecha límite'}.
          </p>
        )}
        {!data.closed && (
          <button className="btn btn-primario w-full" disabled={busy || !complete}>
            {!complete ? 'Elige una respuesta por persona' : data.responded ? 'Actualizar respuesta' : 'Enviar confirmación'}
          </button>
        )}
      </form>
    </main>
  );
}
