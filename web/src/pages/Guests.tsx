import { useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { headcount, plain, plural, SIDES, STATUS_LABEL, type Invitation, type Side, type Status } from '../api';
import { useEvent } from '../EventLayout';
import { PeerTag } from '../PeerBadges';
import { PageHeader, SideBadge, StatusButton, Stepper } from '../ui';
import { isWide, useView } from '../useView';
import { GuestsTable } from './GuestsTable';
import { ImportDialog } from './ImportDialog';
import { InvitationForm } from './InvitationForm';

const VIEWS = ['tarjetas', 'tabla'] as const;
const VIEW_LABEL = { tarjetas: 'Tarjetas', tabla: 'Tabla' } as const;

export function Guests() {
  const { state, call, act, peers } = useEvent();
  const [params, setParams] = useSearchParams();
  const [view, setView] = useView('boda:vista-invitados', VIEWS, () => (isWide() ? 'tabla' : 'tarjetas'));
  const [search, setSearch] = useState('');
  const [group, setGroup] = useState('');
  /** '' = todas, 'libre' = con gente sin mesa, o el id de una mesa. */
  const [tableFilter, setTableFilter] = useState('');
  const [showFilters, setShowFilters] = useState(false);
  const [editing, setEditing] = useState<Invitation | 'nueva' | null>(null);
  const [importing, setImporting] = useState(params.has('importar'));
  const [copied, setCopied] = useState<number | null>(null);
  const filter = params.get('estado') as Status | null;
  /** ?parentesco=novio|novia|ambos|ninguno (ninguno = sin definir). */
  const sideParam = params.get('parentesco');
  const sideFilter: Side | 'ninguno' | null = sideParam === 'ninguno' || SIDES.some((s) => s && s === sideParam) ? (sideParam as Side | 'ninguno') : null;
  const tables = new Map(state.tables.map((t) => [t.id, t.name]));
  const groups = [...new Set(state.invitations.map((i) => i.group).filter(Boolean))].sort();

  const query = plain(search.trim());
  const atTable = (i: Invitation) => {
    if (!tableFilter) return true;
    if (tableFilter === 'libre') return headcount(i) > i.seats.reduce((n, s) => n + s.count, 0);
    return i.seats.some((s) => s.tableId === Number(tableFilter));
  };
  const visible = state.invitations.filter(
    (i) =>
      (!group || i.group === group) &&
      (!filter || i.status === filter) &&
      (!sideFilter || i.side === (sideFilter === 'ninguno' ? '' : sideFilter)) &&
      atTable(i) &&
      (!query || plain([i.name, i.phone, i.group, i.notes].join(' ')).includes(query)),
  );
  const activeFilters = [group, filter, tableFilter, sideFilter].filter(Boolean).length;

  const setStatusFilter = (status: Status | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (status) next.set('estado', status);
        else next.delete('estado');
        return next;
      },
      { replace: true },
    );

  const setSideFilter = (value: string) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        if (value) next.set('parentesco', value);
        else next.delete('parentesco');
        return next;
      },
      { replace: true },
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

      <div className="mb-3 flex gap-2">
        <input className="campo" type="search" placeholder="Buscar por nombre o teléfono…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <button type="button" className="btn sm:hidden" aria-expanded={showFilters} onClick={() => setShowFilters(!showFilters)}>
          Filtros{activeFilters > 0 ? ` (${activeFilters})` : ''}
        </button>
        <div role="group" aria-label="Vista" className="hidden shrink-0 gap-1 sm:flex">
          {VIEWS.map((v) => (
            <button key={v} type="button" className="chip min-h-11" aria-pressed={view === v} onClick={() => setView(v)}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
      </div>

      {/* En el celular los filtros se pliegan para no ocupar media pantalla. */}
      <div className={`${showFilters ? 'flex' : 'hidden'} mb-3 flex-col gap-2 sm:flex sm:flex-row`}>
        {groups.length > 0 && (
          <select className="campo sm:w-60" value={group} onChange={(e) => setGroup(e.target.value)} aria-label="Grupo">
            <option value="">Todos los grupos</option>
            {groups.map((g) => (
              <option key={g}>{g}</option>
            ))}
          </select>
        )}
        <select className="campo sm:w-60" value={sideFilter ?? ''} onChange={(e) => setSideFilter(e.target.value)} aria-label="Parentesco">
          <option value="">Todo parentesco</option>
          <option value="novio">Del novio</option>
          <option value="novia">De la novia</option>
          <option value="ambos">De ambos</option>
          <option value="ninguno">Sin definir</option>
        </select>
        {state.tables.length > 0 && (
          <select className="campo sm:w-60" value={tableFilter} onChange={(e) => setTableFilter(e.target.value)} aria-label="Mesa">
            <option value="">Todas las mesas</option>
            <option value="libre">Sin mesa</option>
            {state.tables.map((t) => (
              <option key={t.id} value={t.id}>
                {t.name}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className={`${showFilters ? 'flex' : 'hidden'} mb-6 flex-wrap gap-2 sm:flex`}>
        {([null, 'pendiente', 'confirmado', 'no_asiste'] as const).map((s) => (
          <button key={s ?? 'todos'} type="button" className="chip" aria-pressed={filter === s} onClick={() => setStatusFilter(s)}>
            {s ? STATUS_LABEL[s] : 'Todos'}
          </button>
        ))}
      </div>

      {/* Siempre al alcance: en el celular solo se alterna aqui. */}
      <div role="group" aria-label="Vista" className="mb-4 flex gap-1 sm:hidden">
        {VIEWS.map((v) => (
          <button key={v} type="button" className="chip flex-1 justify-center" aria-pressed={view === v} onClick={() => setView(v)}>
            {VIEW_LABEL[v]}
          </button>
        ))}
      </div>

      {view === 'tabla' ? (
        <GuestsTable rows={visible} groups={groups} onEdit={setEditing} onCopy={copy} copiedId={copied} />
      ) : (
        <ul className="grid grid-cols-[minmax(0,1fr)] gap-3 lg:grid-cols-[repeat(2,minmax(0,1fr))]">
          {visible.map((inv) => (
            <li key={inv.id} className="tarjeta">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="flex items-center gap-2 font-medium">
                    <span className="truncate">{inv.name}</span>
                    <SideBadge side={inv.side} />
                    <PeerTag peers={peers.filter((p) => p.focus?.kind === 'invitation' && p.focus.id === inv.id)} verb="edita" />
                  </h2>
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
                  <span className="text-sm text-suave">{plural(inv.passes, 'lugar', 'lugares')}</span>
                )}
                <StatusButton status={inv.status} onChange={(status) => answer(inv, status)} />
              </div>
              {inv.notes && <p className="mt-2 rounded-xl bg-nube p-2 text-sm text-suave">{inv.notes}</p>}
            </li>
          ))}
        </ul>
      )}
      {!visible.length && <p className="py-12 text-center text-suave">No hay invitaciones que mostrar.</p>}

      {editing && <InvitationForm invitation={editing === 'nueva' ? null : editing} groups={groups} onClose={() => setEditing(null)} />}
      {importing && <ImportDialog onClose={() => setImporting(false)} />}
    </>
  );
}
