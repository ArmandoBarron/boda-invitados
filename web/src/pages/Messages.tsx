import { useEffect, useRef, useState } from 'react';
import { useSearchParams, Link } from 'react-router-dom';
import { isLocal, waUrl, type Message, type MessageType } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader } from '../ui';

const TYPES = {
  invitacion: { label: 'Invitación', key: 'inviteTemplate' },
  recordatorio: { label: 'Recordatorio', key: 'reminderTemplate' },
  mesa: { label: 'Mesa asignada', key: 'tableTemplate' },
} as const;

const VARIABLES = [
  ['nombre', 'a quien va el mensaje'],
  ['evento', 'nombre del evento'],
  ['anfitriones', 'quienes invitan'],
  ['pases', 'lugares reservados'],
  ['acompanantes', 'acompañantes posibles'],
  ['asisten', 'cuántos van'],
  ['fecha', 'fecha del evento'],
  ['hora', 'hora'],
  ['lugar', 'lugar'],
  ['limite', 'fecha límite para confirmar'],
  ['mesa', 'su mesa'],
  ['link', 'su enlace personal'],
] as const;

const EMPTY: Record<MessageType, string> = {
  invitacion: 'No hay invitaciones pendientes.',
  recordatorio: 'Nadie a quien recordar: aparecen aquí las invitaciones ya enviadas que siguen pendientes.',
  mesa: 'Todavía no hay confirmados con mesa.',
};

export function Messages() {
  const { state, path, call, act } = useEvent();
  const [params, setParams] = useSearchParams();
  const requested = params.get('tipo') as MessageType;
  const type: MessageType = requested in TYPES ? requested : 'invitacion';
  const [loaded, setLoaded] = useState<{ type: MessageType; list: Message[] } | null>(null);
  const [skipped, setSkipped] = useState<number[]>([]);
  /** Texto cambiado solo para una persona, sin tocar la plantilla. */
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [editingOne, setEditingOne] = useState(false);

  // Se vuelve a pedir cuando cambia el estado (envios marcados, respuestas, mesas, plantillas).
  useEffect(() => {
    let stale = false;
    call<Message[]>('GET', `/messages?type=${type}`).then(
      (list) => !stale && setLoaded({ type, list }),
      () => {},
    );
    return () => {
      stale = true;
    };
  }, [call, type, state]);

  const list = loaded?.type === type ? loaded.list : [];
  const textOf = (m: Message) => custom[`${type}:${m.invitationId}`] ?? m.text;
  const unsent = list.filter((m) => !m.sentAt);
  const queue = unsent.filter((m) => m.number && !skipped.includes(m.invitationId));
  const next = queue[0];
  const withoutPhone = unsent.filter((m) => !m.number).length;
  const blocked = type === 'mesa' && !state.settings.tablesPublished;

  const mark = (id: number, sent: boolean) => {
    setEditingOne(false);
    void act(() => call('POST', `/invitations/${id}/sent`, { type, sent }));
  };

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
              setEditingOne(false);
              setParams({ tipo: t }, { replace: true });
            }}
          >
            {TYPES[t].label}
          </button>
        ))}
      </div>

      <TemplateEditor key={type} type={type} />

      {isLocal(state.baseUrl) && (
        <p className="mb-4 rounded-2xl bg-espera-fondo p-4 text-sm text-espera">
          Los links apuntan a <strong>{state.baseUrl}</strong>, que tus invitados no pueden abrir. Publica la app antes de enviar en serio.
        </p>
      )}

      {blocked ? (
        <div className="tarjeta text-center">
          <p className="mb-4 text-suave">Publica las mesas para poder avisar. Mientras tanto, nadie ve su mesa en el link.</p>
          <Link to={path('mesas')} className="btn btn-primario">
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
              {editingOne ? (
                <textarea
                  className="campo mb-4"
                  rows={7}
                  aria-label={`Mensaje para ${next.name}`}
                  value={textOf(next)}
                  onChange={(e) => setCustom((c) => ({ ...c, [`${type}:${next.invitationId}`]: e.target.value }))}
                />
              ) : (
                <p className="mb-4 rounded-2xl rounded-tl-none bg-si-fondo p-4 break-words whitespace-pre-wrap">{textOf(next)}</p>
              )}
              <div className="flex flex-wrap gap-2">
                <a className="btn btn-primario" href={waUrl(next.number!, textOf(next))} target="_blank" rel="noreferrer" onClick={() => mark(next.invitationId, true)}>
                  Abrir en WhatsApp
                </a>
                <button type="button" className="btn" onClick={() => setEditingOne((v) => !v)}>
                  {editingOne ? 'Listo' : 'Editar solo este mensaje'}
                </button>
                <button
                  type="button"
                  className="btn"
                  onClick={() => {
                    setEditingOne(false);
                    setSkipped((s) => [...s, next.invitationId]);
                  }}
                >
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
                    {m.sentAt ? `Enviado el ${new Date(m.sentAt).toLocaleDateString('es-MX')}` : m.number ? 'Sin enviar' : 'Teléfono no válido'}
                  </span>
                </div>
                <div className="flex gap-2">
                  {m.number && (
                    <a className="btn" href={waUrl(m.number, textOf(m))} target="_blank" rel="noreferrer" onClick={() => mark(m.invitationId, true)}>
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

/** La plantilla del tipo elegido, con botones para insertar variables y vista previa. */
function TemplateEditor({ type }: { type: MessageType }) {
  const { state, call, act } = useEvent();
  const saved = state.settings[TYPES[type].key];
  // null = sin cambios propios: se muestra lo guardado, aunque lo cambie otra persona.
  const [draft, setDraft] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ name: string | null; text: string } | null>(null);
  const area = useRef<HTMLTextAreaElement>(null);
  const text = draft ?? saved;
  const dirty = text !== saved;

  useEffect(() => {
    const timer = setTimeout(() => {
      call<{ name: string | null; text: string }>('POST', '/messages/preview', { type, template: text }).then(setPreview, () => {});
    }, 250);
    return () => clearTimeout(timer);
  }, [call, type, text, state]);

  const insert = (variable: string) => {
    const el = area.current!;
    const token = `{${variable}}`;
    const { selectionStart: start, selectionEnd: end } = el;
    setDraft(text.slice(0, start) + token + text.slice(end));
    requestAnimationFrame(() => {
      el.focus();
      el.setSelectionRange(start + token.length, start + token.length);
    });
  };

  const save = async () => {
    if (await act(() => call('PATCH', '/settings', { [TYPES[type].key]: text }))) setDraft(null);
  };

  return (
    <details className="tarjeta mb-6" open>
      <summary className="cursor-pointer text-xl font-medium">Texto del mensaje</summary>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        <div>
          <textarea ref={area} className="campo" rows={8} maxLength={1500} aria-label="Plantilla" value={text} onChange={(e) => setDraft(e.target.value)} />
          <p className="mt-2 mb-1 text-xs text-suave">Toca para insertar donde está el cursor:</p>
          <div className="flex flex-wrap gap-1.5">
            {VARIABLES.map(([variable, help]) => (
              <button key={variable} type="button" className="chip min-h-8 px-2.5 text-xs" title={help} onClick={() => insert(variable)}>
                {`{${variable}}`}
              </button>
            ))}
          </div>
        </div>
        <div>
          <p className="mb-1 text-sm text-suave">{preview?.name ? `Así lo verá ${preview.name}` : 'Agrega invitados para ver un ejemplo'}</p>
          <p data-testid="vista-previa" className="min-h-24 rounded-2xl rounded-tl-none bg-si-fondo p-4 break-words whitespace-pre-wrap">
            {preview?.text}
          </p>
        </div>
      </div>
      {!text.includes('{link}') && <p className="mt-3 text-sm text-espera">⚠ Sin {'{link}'} no podrán confirmar desde el mensaje.</p>}
      <div className="mt-4 flex flex-wrap items-center gap-2">
        <button type="button" className="btn btn-primario" disabled={!dirty || !text.trim()} onClick={save}>
          Guardar texto
        </button>
        {dirty && (
          <>
            <button type="button" className="btn" onClick={() => setDraft(null)}>
              Descartar
            </button>
            <span className="text-sm text-suave">Los mensajes de abajo usan el texto guardado.</span>
          </>
        )}
      </div>
    </details>
  );
}
