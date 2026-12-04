import { useEffect, useState, type FormEvent } from 'react';
import { useParams } from 'react-router-dom';
import { api, plural, type Rsvp as RsvpData } from '../api';
import { Particles } from '../Particles';

/** Pagina publica de cada invitacion: solo si asiste y con cuantos acompanantes. */
export function Rsvp() {
  const { token } = useParams();
  const url = `/rsvp/${encodeURIComponent(token!)}`;
  const [data, setData] = useState<RsvpData | null>(null);
  const [attending, setAttending] = useState<boolean | null>(null);
  const [companions, setCompanions] = useState<number | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState(false);

  const load = (next: RsvpData) => {
    setData(next);
    setAttending(next.status === 'pendiente' ? null : next.status === 'confirmado');
    setCompanions(next.status === 'confirmado' ? next.attending - 1 : null);
    document.title = next.event;
  };

  useEffect(() => {
    api<RsvpData>('GET', url).then(load, (err: Error) => setError(err.message));
  }, [url]);

  if (!data) {
    return <main className="grid min-h-dvh place-items-center p-6 text-center text-suave">{error || 'Cargando…'}</main>;
  }

  const max = data.passes - 1;
  const complete = attending === false || (attending === true && (max === 0 || companions !== null));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      load(await api<RsvpData>('POST', url, { attending, companions: attending ? (companions ?? 0) : 0 }));
      setDone(true);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="mx-auto min-h-dvh max-w-lg animate-aparecer px-4 py-12">
      <Particles />
      <header className="mb-10 text-center">
        {data.heading && <p className="mb-3 text-suave">{data.heading}</p>}
        <h1 className="titulo">{data.event}</h1>
        {data.hosts && <p className="mt-2 text-xl">{data.hosts}</p>}
        <p className="mt-5 text-lg first-letter:uppercase">{data.date}</p>
        <p className="text-suave">{[data.time, data.place].filter(Boolean).join(' · ')}</p>
        {data.mapUrl && (
          <a className="btn mt-4" href={data.mapUrl} target="_blank" rel="noreferrer">
            Ver mapa
          </a>
        )}
      </header>

      {data.table && (
        <section className="tarjeta mb-6 text-center shadow-lg">
          <h2 className="text-suave">Tu mesa</h2>
          <p className="text-2xl font-medium">{data.table}</p>
        </section>
      )}

      <form onSubmit={submit} className="tarjeta space-y-5 bg-white/90 backdrop-blur">
        <div>
          <h2 className="text-2xl font-medium">Hola, {data.name}</h2>
          {data.message && <p className="mt-1 whitespace-pre-wrap">{data.message}</p>}
          <p className="text-suave">
            {data.closed
              ? 'Las confirmaciones ya cerraron. Si algo cambió, escríbenos directamente.'
              : `Reservamos ${plural(data.passes, 'lugar', 'lugares')} para ti.${data.deadline ? ` Confirma antes del ${data.deadline}.` : ''}`}
          </p>
        </div>

        <fieldset className="space-y-4" disabled={data.closed}>
          <legend className="mb-2 font-medium">¿Asistirás?</legend>
          <div className="grid grid-cols-2 gap-2">
            {(
              [
                [true, 'Sí asistiré'],
                [false, 'No podré'],
              ] as const
            ).map(([value, label]) => (
              <button
                key={label}
                type="button"
                className="chip min-h-12 justify-center text-base"
                aria-pressed={attending === value}
                onClick={() => {
                  setAttending(value);
                  setDone(false);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {attending && max > 0 && (
            <div className="animate-aparecer">
              <p className="mb-2 font-medium" id="acompanantes">
                ¿Cuántos acompañantes van contigo?
              </p>
              <div className="flex flex-wrap gap-2" role="group" aria-labelledby="acompanantes">
                {Array.from({ length: max + 1 }, (_, n) => (
                  <button
                    key={n}
                    type="button"
                    className="chip min-h-12 min-w-12 justify-center text-base"
                    aria-pressed={companions === n}
                    onClick={() => {
                      setCompanions(n);
                      setDone(false);
                    }}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
          )}
        </fieldset>

        {error && <p role="alert" className="text-no">{error}</p>}
        {done && (
          <p role="status" className="rounded-2xl bg-si-fondo p-3 text-center text-si">
            ¡Gracias! Guardamos tu respuesta; puedes cambiarla antes de la fecha límite.
          </p>
        )}
        {!data.closed && (
          <button className="btn btn-primario w-full" disabled={busy || !complete}>
            {data.responded ? 'Actualizar respuesta' : 'Enviar confirmación'}
          </button>
        )}
      </form>
    </main>
  );
}
