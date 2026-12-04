import { useCallback, useEffect, useState } from 'react';
import { isLocal, type Member } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader } from '../ui';

export function Team() {
  const { state, call, act } = useEvent();
  const [members, setMembers] = useState<Member[]>([]);
  const [url, setUrl] = useState('');
  const [copied, setCopied] = useState(false);
  const owner = state.event.role === 'dueno';

  const load = useCallback(async () => {
    if (owner) setMembers(await call<Member[]>('GET', '/team').catch(() => []));
  }, [call, owner]);

  // `state` cambia con cada refresco: asi aparece quien se acaba de unir.
  useEffect(() => {
    void load();
  }, [load, state]);

  if (!owner) return <p className="text-suave">Solo quien creó el evento administra el equipo.</p>;

  const generate = () =>
    act(async () => {
      setUrl((await call<{ url: string }>('POST', '/team/link')).url);
      setCopied(false);
    });

  const message = `Te invito a administrar "${state.event.name}". Regístrate aquí (el link sirve una vez y vence en 7 días): ${url}`;

  return (
    <>
      <PageHeader title="Equipo" subtitle="Quién puede administrar este evento." />
      <section className="tarjeta mb-6">
        <h2 className="mb-1 text-xl font-medium">Invitar a alguien</h2>
        <p className="mb-4 text-sm text-suave">
          Podrá administrar invitados, mensajes y mesas. No puede borrar el evento ni manejar el equipo.
        </p>
        {isLocal(state.baseUrl) && (
          <p className="mb-4 rounded-2xl bg-espera-fondo p-4 text-sm text-espera">
            La app todavía no está publicada: este link solo abre en esta computadora.
          </p>
        )}
        <button type="button" className="btn btn-primario" onClick={generate}>
          Generar link de acceso
        </button>
        {url && (
          <div className="mt-4 space-y-2">
            <input className="campo" readOnly value={url} aria-label="Link de acceso" onFocus={(e) => e.target.select()} />
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="btn"
                onClick={async () => {
                  await navigator.clipboard.writeText(url);
                  setCopied(true);
                }}
              >
                {copied ? 'Copiado' : 'Copiar'}
              </button>
              <a className="btn" href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noreferrer">
                Enviar por WhatsApp
              </a>
            </div>
          </div>
        )}
      </section>

      <ul className="space-y-2">
        {members.map((m) => (
          <li key={m.id} className="tarjeta flex items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <span className="block truncate font-medium">{m.name || m.email}</span>
              <span className="block truncate text-sm text-suave">
                {m.role === 'dueno' ? 'Creó el evento' : 'Administra'} · {m.email}
              </span>
            </div>
            {m.role === 'editor' && (
              <button
                type="button"
                className="btn text-no"
                onClick={() => confirm(`¿Quitar el acceso a ${m.email}?`) && act(() => call('DELETE', `/team/${m.id}`))}
              >
                Quitar
              </button>
            )}
          </li>
        ))}
      </ul>
    </>
  );
}
