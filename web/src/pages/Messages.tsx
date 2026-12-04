import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAdmin } from '../AdminLayout';
import { api, type Message, type MessageType } from '../api';
import { PageHeader } from '../ui';

const TYPES: Record<MessageType, string> = { invitacion: 'Invitación', recordatorio: 'Recordatorio', mesa: 'Mesa asignada' };

const EMPTY: Record<MessageType, string> = {
  invitacion: 'No hay invitaciones con personas pendientes.',
  recordatorio: 'Nadie a quien recordar: aparecen aquí las invitaciones ya enviadas que siguen pendientes.',
  mesa: 'Todavía no hay confirmados con mesa.',
};

export function Messages() {
  const { state, act } = useAdmin();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tipo') as MessageType;
  const type: MessageType = requested in TYPES ? requested : 'invitacion';
  const [loaded, setLoaded] = useState<{ type: MessageType; list: Message[] } | null>(null);
  const [skipped, setSkipped] = useState<number[]>([]);

  // Se vuelve a pedir cuando cambia el estado (envios marcados, respuestas, mesas).
  useEffect(() => {
    let stale = false;
    api<Message[]>('GET', `/admin/messages?type=${type}`).then(
      (list) => !stale && setLoaded({ type, list }),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [type, state]);

  const list = loaded?.type === type ? loaded.list : [];
  const unsent = list.filter((m) => !m.sentAt);
  const queue = unsent.filter((m) => m.url && !skipped.includes(m.invitationId));
  const next = queue[0];
  const withoutPhone = unsent.filter((m) => !m.url).length;
  const blocked = type === 'mesa' && !state.settings.tablesPublished;
  const local = /\/\/(localhost|127\.)/.test(state.baseUrl);

  const mark = (id: number, sent: boolean) => act(() => api('POST', `/admin/invitations/${id}/sent`, { type, sent }));

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Se abre el chat con el mensaje listo; tú das Enviar." />
      <div className="mb-6 flex flex-wrap gap-2">
        {(Object.keys(TYPES) as MessageType[]).map((t) => (
          <button
            key={t}
            type="button"
            className="chip"
            aria-pressed={type === t}
            onClick={() => {
              setSkipped([]);
              setParams({ tipo: t }, { replace: true });
            }}
          >
            {TYPES[t]}
          </button>
        ))}
      </div>

      {local && (
        <p className="mb-4 rounded-2xl bg-espera-fondo p-4 text-sm text-espera">
          Los links apuntan a <strong>{state.baseUrl}</strong>, que tus invitados no pueden abrir. Publica la app y configura PUBLIC_URL
          antes de enviar en serio.
        </p>
      )}

      {blocked ? (
        <div className="tarjeta text-center">
          <p className="mb-4 text-suave">Publica las mesas para poder avisar. Mientras tanto, nadie ve su mesa en el link.</p>
          <Link to="/mesas" className="btn btn-primario">
            Ir a Mesas
          </Link>
        </div>
      ) : (
        <>
          {next ? (
            <section className="tarjeta mb-8 shadow-lg">
              <p className="text-sm text-suave">
                Siguiente de {queue.length} por enviar · {next.phone}
              </p>
              <h2 className="mb-3 text-2xl font-medium">{next.name}</h2>
              <p className="mb-4 rounded-2xl rounded-tl-none bg-si-fondo p-4 break-words whitespace-pre-wrap">{next.text}</p>
              <div className="flex flex-wrap gap-2">
                <a className="btn btn-primario" href={next.url!} target="_blank" rel="noreferrer" onClick={() => mark(next.invitationId, true)}>
                  Abrir en WhatsApp
                </a>
                <button type="button" className="btn" onClick={() => setSkipped((s) => [...s, next.invitationId])}>
                  Saltar
                </button>
              </div>
            </section>
          ) : (
            loaded && <p className="tarjeta mb-8 text-center text-suave">{list.length ? 'No queda nada en la cola. 🎉' : EMPTY[type]}</p>
          )}
          {withoutPhone > 0 && <p className="mb-4 text-sm text-espera">⚠ {withoutPhone} sin teléfono válido (corrígelo en Invitados).</p>}

          <ul className="space-y-2">
            {list.map((m) => (
              <li key={m.invitationId} className="tarjeta flex flex-wrap items-center justify-between gap-2 py-3">
                <div>
                  <span className="font-medium">{m.name}</span>
                  <span className="block text-sm text-suave">
                    {m.sentAt ? `Enviado el ${new Date(m.sentAt).toLocaleDateString('es-MX')}` : m.url ? 'Sin enviar' : 'Teléfono no válido'}
                  </span>
                </div>
                <div className="flex gap-2">
                  {m.url && (
                    <a className="btn" href={m.url} target="_blank" rel="noreferrer" onClick={() => mark(m.invitationId, true)}>
                      {m.sentAt ? 'Reenviar' : 'Enviar'}
                    </a>
                  )}
                  <button type="button" className="btn" onClick={() => mark(m.invitationId, !m.sentAt)}>
                    {m.sentAt ? 'Desmarcar' : 'Ya enviado'}
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </>
      )}
    </>
  );
}
