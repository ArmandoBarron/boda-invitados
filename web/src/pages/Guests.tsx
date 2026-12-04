import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { plural, STATUS_LABEL, type Invitation, type Status } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader, StatusButton, Stepper } from '../ui';
import { ImportDialog } from './ImportDialog';
import { InvitationForm } from './InvitationForm';

const plain = (s: string) => s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

export function Guests() {
  const { state, call, act } = useEvent();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  const [editing, setEditing] = useState<Invitation | 'nueva' | null>(null);
  const [importing, setImporting] = useState(params.has('importar'));
  const [copied, setCopied] = useState<number | null>(null);
  const filter = params.get('estado') as Status | null;
  const tables = new Map(state.tables.map((t) => [t.id, t.name]));
  const groups = [...new Set(state.invitations.map((i) => i.group).filter(Boolean))].sort();

  const query = plain(search.trim());
  const visible = state.invitations.filter(
    (i) =>
      (!group || i.group === group) &&
      (!filter || i.status === filter) &&
      (!query || plain([i.name, i.phone, i.group, i.notes].join(' ')).includes(query)),
  );

  const copy = async (inv: Invitation) => {
    await navigator.clipboard.writeText(`${state.baseUrl}/i/${inv.token}`);
    setCopied(inv.id);
    setTimeout(() => setCopied(null), 1500);
  };

  const answer = (inv: Invitation, status: Status, attending?: number) =>
    act(() => call('PATCH', `/invitations/${inv.id}/answer`, { status, attending }));

  const people = state.invitations.reduce((n, i) => n + i.passes, 0);

  return (
    <>
      <PageHeader title="Invitados" subtitle={`${plural(people, 'lugar', 'lugares')} en ${plural(state.invitations.length, 'invitación', 'invitaciones')}`}>
        <button type="button" className="btn btn-primario" onClick={() => setEditing('nueva')}>
          + Agregar
        </button>
        <button type="button" className="btn" onClick={() => setImporting(true)}>
          Importar
        </button>
        <a className="btn" href={`/api/admin/events/${state.event.id}/export.xlsx`}>
          Exportar
        </a>
      </PageHeader>

      <div className="mb-3 flex flex-col gap-2 sm:flex-row">
        <input className="campo" type="search" placeholder="Buscar por nombre o teléfono…" value={search} onChange={(e) => setSearch(e.target.value)} />
        {groups.length > 0 && (
          <select className="campo sm:w-60" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Grupo">
            <option value="">Todos los grupos</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
      </div>
      <div className="mb-6 flex flex-wrap gap-2">
        {([null, 'pendiente', 'confirmado', 'no_asiste'] as const).map((s) => (
          <button
            key={s ?? 'todos'}
            type="button"
            className="chip"
            aria-pressed={filter === s}
            onClick={() => setParams(s ? { estado: s } : {}, { replace: true })}
          >
            {s ? STATUS_LABEL[s] : 'Todos'}
          </button>
        ))}
      </div>

      <ul className="grid gap-3 lg:grid-cols-2">
        {visible.map((inv) => (
          <li key={inv.id} className="tarjeta">
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h2 className="truncate font-medium">{inv.name}</h2>
                <p className="text-sm text-suave">{[inv.phone || 'Sin teléfono', inv.group].filter(Boolean).join(' · ')}</p>
                <p className="text-xs text-suave">
                  {[
                    inv.respondedAt ? 'Respondió en el link' : inv.openedAt ? 'Abrió el link' : inv.inviteSentAt ? 'Invitación enviada' : 'Sin enviar',
                    ...inv.seats.map((s) => `${tables.get(s.tableId)}${inv.seats.length > 1 ? ` (${s.count})` : ''}`),
                  ].join(' · ')}
                </p>
              </div>
              <div className="flex shrink-0 gap-1">
                <button type="button" className="btn" onClick={() => copy(inv)}>
                  {copied === inv.id ? 'Copiado' : 'Link'}
                </button>
                <button type="button" className="btn" onClick={() => setEditing(inv)}>
                  Editar
                </button>
              </div>
            </div>
            <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-linea pt-3">
              {inv.status === 'confirmado' && inv.passes > 1 ? (
                <span className="flex items-center gap-2 text-sm">
                  Asisten
                  <Stepper label={`Cuántos asisten de ${inv.name}`} value={inv.attending} min={1} max={inv.passes} onChange={(n) => answer(inv, 'confirmado', n)} />
                  de {inv.passes}
                </span>
              ) : (
                <span className="text-sm text-suave">
                  {plural(inv.passes, 'lugar', 'lugares')}
                </span>
              )}
              <StatusButton status={inv.status} onChange={(status) => answer(inv, status)} />
            </div>
            {inv.notes && <p className="mt-2 rounded-xl bg-nube p-2 text-sm text-suave">{inv.notes}</p>}
          </li>
        ))}
      </ul>
      {!visible.length && <p className="py-12 text-center text-suave">No hay invitaciones que mostrar.</p>}

      {editing && <InvitationForm invitation={editing === 'nueva' ? null : editing} groups={groups} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
