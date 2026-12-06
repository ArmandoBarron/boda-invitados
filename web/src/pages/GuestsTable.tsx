import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { headcount, plural, SIDE_LABEL, STATUS_LABEL, type Invitation, type Side, type Status } from '../api';
import { useEvent } from '../EventLayout';
import { PeerTag, peerColor } from '../PeerBadges';
import { SideBadge, StatusButton, Stepper } from '../ui';

type SortKey = 'name' | 'phone' | 'group' | 'side' | 'passes' | 'status' | 'attending' | 'table' | 'notes';
interface Sort {
  key: SortKey;
  dir: 'asc' | 'desc';
}

const SORT_LABEL: Record<SortKey, string> = {
  name: 'Nombre',
  phone: 'WhatsApp',
  group: 'Grupo',
  side: 'Parentesco',
  passes: 'Pases',
  status: 'Estado',
  attending: 'Asisten',
  table: 'Mesa',
  notes: 'Notas',
};

const collator = new Intl.Collator('es', { numeric: true, sensitivity: 'base' });

const seatedCount = (inv: Invitation) => inv.seats.reduce((n, s) => n + s.count, 0);

interface Props {
  rows: Invitation[];
  groups: string[];
  onEdit: (inv: Invitation) => void;
  onCopy: (inv: Invitation) => void;
  copiedId: number | null;
}

/** Los invitados como una hoja de calculo: ordenar, editar casillas y cambiar varios a la vez. */
export function GuestsTable({ rows, groups, onEdit, onCopy, copiedId }: Props) {
  const { state, path, call, act, peers } = useEvent();
  const [sort, setSort] = useState<Sort | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  /** En el celular las casillas de seleccion solo aparecen si se pide. */
  const [selecting, setSelecting] = useState(false);
  const tables = useMemo(() => new Map(state.tables.map((t) => [t.id, t.name])), [state.tables]);

  const tableName = (inv: Invitation) => inv.seats.map((s) => tables.get(s.tableId) ?? '').join(', ');
  const sortValue = (inv: Invitation, key: SortKey): string | number => {
    switch (key) {
      case 'name': return inv.name;
      case 'phone': return inv.phone;
      case 'group': return inv.group;
      case 'side': return SIDE_LABEL[inv.side];
      case 'passes': return inv.passes;
      case 'status': return STATUS_LABEL[inv.status];
      case 'attending': return inv.status === 'confirmado' ? inv.attending : -1;
      case 'table': return tableName(inv);
      case 'notes': return inv.notes;
    }
  };

  const sorted = useMemo(() => {
    if (!sort) return rows;
    const sign = sort.dir === 'asc' ? 1 : -1;
    return [...rows].sort((a, b) => {
      const x = sortValue(a, sort.key);
      const y = sortValue(b, sort.key);
      const order = typeof x === 'number' && typeof y === 'number' ? x - y : collator.compare(String(x), String(y));
      return order * sign || collator.compare(a.name, b.name);
    });
    // sortValue solo depende de las mesas.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, sort, tables]);

  // Solo cuentan las filas que se ven: lo filtrado no se toca por accidente.
  const chosen = sorted.filter((i) => selected.has(i.id));
  const allChosen = sorted.length > 0 && chosen.length === sorted.length;

  const toggleSort = (key: SortKey) =>
    setSort((s) => (s?.key !== key ? { key, dir: 'asc' } : s.dir === 'asc' ? { key, dir: 'desc' } : null));
  const toggle = (id: number) =>
    setSelected((s) => {
      const next = new Set(s);
      if (!next.delete(id)) next.add(id);
      return next;
    });
  const toggleAll = () => setSelected(allChosen ? new Set() : new Set(sorted.map((i) => i.id)));

  /** Solo viaja lo que cambio: si la otra persona edita otro dato de la misma fila, no se lo pisamos. */
  const save = (inv: Invitation, patch: Partial<Pick<Invitation, 'name' | 'phone' | 'group' | 'side' | 'notes' | 'passes'>>) =>
    act(() => call('PATCH', `/invitations/${inv.id}`, patch));

  /** Quienes tienen abierta esta invitacion para editarla. */
  const editors = (inv: Invitation) => peers.filter((p) => p.focus?.kind === 'invitation' && p.focus.id === inv.id);
  const marker = (inv: Invitation) => {
    const first = editors(inv)[0];
    return first ? { boxShadow: `inset 4px 0 0 ${peerColor(first.user.id)}` } : undefined;
  };

  const answer = (inv: Invitation, status: Status, attending?: number) =>
    act(() => call('PATCH', `/invitations/${inv.id}/answer`, { status, attending }));

  const place = (inv: Invitation, to: number | null) => {
    const from = inv.seats[0]?.tableId ?? null;
    const count = from === null ? headcount(inv) - seatedCount(inv) : inv.seats[0]!.count;
    if (count < 1) return Promise.resolve(false);
    return act(() => call('POST', '/seat', { moves: [{ invitationId: inv.id, count, from, to }] }));
  };

  const bulk = async (body: object) => {
    if (await act(() => call('POST', '/invitations/bulk', { ids: chosen.map((i) => i.id), ...body }))) {
      setSelected(new Set());
    }
  };

  const bulkGroup = () => {
    const group = prompt(`Grupo para ${plural(chosen.length, 'invitación', 'invitaciones')} (déjalo vacío para quitarlo)`, '');
    if (group !== null) void bulk({ action: 'group', group });
  };

  const bulkDelete = () => {
    if (confirm(`¿Borrar ${plural(chosen.length, 'invitación', 'invitaciones')}? No se puede deshacer.`)) {
      void bulk({ action: 'delete' });
    }
  };

  const th = (key: SortKey, className = '') => (
    <th
      scope="col"
      aria-sort={sort?.key === key ? (sort.dir === 'asc' ? 'ascending' : 'descending') : 'none'}
      className={`sticky top-0 z-10 bg-nube px-2 py-2 text-left text-xs font-medium whitespace-nowrap text-suave ${className}`}
    >
      <button type="button" className="cursor-pointer hover:text-tinta" onClick={() => toggleSort(key)}>
        {SORT_LABEL[key]}
        {sort?.key === key ? (sort.dir === 'asc' ? ' ▲' : ' ▼') : ''}
      </button>
    </th>
  );

  const attendingCell = (inv: Invitation) =>
    inv.status === 'confirmado' && inv.passes > 1 ? (
      <span className="flex items-center gap-1 text-sm">
        <Stepper label={`Cuántos asisten de ${inv.name}`} value={inv.attending} min={1} max={inv.passes} onChange={(n) => answer(inv, 'confirmado', n)} />
        <span className="whitespace-nowrap text-suave">de {inv.passes}</span>
      </span>
    ) : (
      <span className="px-2 text-sm text-suave">{inv.status === 'confirmado' ? '1' : '—'}</span>
    );

  return (
    <div className={chosen.length > 0 ? 'pb-28' : ''}>
      {/* Celular: orden y seleccion como controles propios, porque no hay encabezados. */}
      <div className="mb-3 flex flex-wrap items-center gap-2 md:hidden">
        <select
          className="campo w-auto flex-1"
          aria-label="Ordenar por"
          value={sort?.key ?? ''}
          onChange={(e) => setSort(e.target.value ? { key: e.target.value as SortKey, dir: sort?.dir ?? 'asc' } : null)}
        >
          <option value="">Orden: nombre</option>
          {(Object.keys(SORT_LABEL) as SortKey[]).map((k) => (
            <option key={k} value={k}>
              Orden: {SORT_LABEL[k]}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="btn px-3"
          disabled={!sort}
          aria-label={sort?.dir === 'desc' ? 'Orden descendente' : 'Orden ascendente'}
          onClick={() => sort && setSort({ ...sort, dir: sort.dir === 'asc' ? 'desc' : 'asc' })}
        >
          {sort?.dir === 'desc' ? '▼' : '▲'}
        </button>
        <button
          type="button"
          className="btn"
          aria-pressed={selecting}
          onClick={() => {
            setSelecting(!selecting);
            setSelected(new Set());
          }}
        >
          {selecting ? 'Listo' : 'Seleccionar'}
        </button>
        {selecting && (
          <button type="button" className="btn" onClick={toggleAll}>
            {allChosen ? 'Ninguna' : 'Todas'}
          </button>
        )}
      </div>

      {/* Celular: una tarjeta compacta por invitacion. */}
      <ul className="grid grid-cols-[minmax(0,1fr)] gap-2 md:hidden">
        {sorted.map((inv) => (
          <li key={inv.id} className="tarjeta space-y-2 p-3" style={editors(inv)[0] ? { borderColor: peerColor(editors(inv)[0]!.user.id) } : undefined}>
            <div className="flex items-center gap-3">
              {selecting && (
                <input type="checkbox" className="size-6 shrink-0" aria-label={`Elegir ${inv.name}`} checked={selected.has(inv.id)} onChange={() => toggle(inv.id)} />
              )}
              <button type="button" className="min-h-11 min-w-0 flex-1 cursor-pointer text-left" onClick={() => onEdit(inv)}>
                <span className="block truncate font-medium">{inv.name}</span>
                <span className="flex items-center gap-1.5 text-xs text-suave">
                  <span className="truncate">{[inv.phone || 'Sin teléfono', inv.group].filter(Boolean).join(' · ')}</span>
                  <SideBadge side={inv.side} />
                  <PeerTag peers={editors(inv)} verb="edita" />
                </span>
              </button>
              <StatusButton status={inv.status} onChange={(status) => answer(inv, status)} />
            </div>
            <div className="flex items-center justify-between gap-2">
              {inv.status === 'confirmado' && inv.passes > 1 ? (
                attendingCell(inv)
              ) : (
                <span className="text-sm text-suave">{plural(inv.passes, 'lugar', 'lugares')}</span>
              )}
              <TableSelect inv={inv} tables={state.tables} onPlace={place} className="campo w-40 shrink-0" />
            </div>
          </li>
        ))}
      </ul>

      {/* Tableta y escritorio: la hoja de calculo. */}
      <div className="hidden max-h-[calc(100dvh-15rem)] overflow-auto rounded-3xl border border-linea md:block">
        <table className="w-full border-collapse text-sm">
          <thead>
            <tr>
              <th scope="col" className="sticky top-0 z-10 w-10 bg-nube px-2 py-2">
                <input type="checkbox" className="size-4" aria-label="Elegir todas" checked={allChosen} onChange={toggleAll} />
              </th>
              {th('name', 'min-w-36')}
              {th('phone', 'min-w-28')}
              {th('group', 'min-w-24')}
              {th('side', 'min-w-24')}
              {th('passes', 'w-16')}
              {th('status')}
              {th('attending', 'min-w-36')}
              {th('table', 'min-w-28')}
              {th('notes', 'hidden min-w-48 2xl:table-cell')}
              <th scope="col" className="sticky top-0 right-0 z-20 bg-nube px-2 py-2" />
            </tr>
          </thead>
          <tbody>
            {sorted.map((inv) => (
              <tr key={inv.id} className={`border-t border-linea ${selected.has(inv.id) ? 'bg-nube' : 'bg-white hover:bg-nube'}`}>
                <td className="px-2 text-center" style={marker(inv)}>
                  <input type="checkbox" className="size-4" aria-label={`Elegir ${inv.name}`} checked={selected.has(inv.id)} onChange={() => toggle(inv.id)} />
                </td>
                <td className="px-1 py-1">
                  <Cell id={inv.id} label={`Nombre de ${inv.name}`} value={inv.name} required onSave={(name) => save(inv, { name })} />
                </td>
                <td className="px-1 py-1">
                  <Cell id={inv.id} label={`WhatsApp de ${inv.name}`} value={inv.phone} placeholder="Sin teléfono" inputMode="tel" onSave={(phone) => save(inv, { phone })} />
                </td>
                <td className="px-1 py-1">
                  <Cell id={inv.id} label={`Grupo de ${inv.name}`} value={inv.group} list="grupos-tabla" onSave={(group) => save(inv, { group })} />
                </td>
                <td className="px-1 py-1">
                  <select
                    className="celda"
                    aria-label={`Parentesco de ${inv.name}`}
                    value={inv.side}
                    onChange={(e) => void save(inv, { side: e.target.value as Side })}
                  >
                    {(['', 'novio', 'novia', 'ambos'] as const).map((s) => (
                      <option key={s} value={s}>
                        {SIDE_LABEL[s]}
                      </option>
                    ))}
                  </select>
                </td>
                <td className="px-1 py-1">
                  <Cell id={inv.id} label={`Pases de ${inv.name}`} value={String(inv.passes)} number onSave={(passes) => save(inv, { passes: Number(passes) })} />
                </td>
                <td className="px-2 py-1">
                  <StatusButton status={inv.status} onChange={(status) => answer(inv, status)} />
                </td>
                <td className="px-1 py-1">{attendingCell(inv)}</td>
                <td className="px-1 py-1">
                  <TableSelect inv={inv} tables={state.tables} onPlace={place} className="celda" />
                </td>
                <td className="hidden px-1 py-1 2xl:table-cell">
                  <Cell id={inv.id} label={`Notas de ${inv.name}`} value={inv.notes} onSave={(notes) => save(inv, { notes })} />
                </td>
                <td className="sticky right-0 bg-inherit px-2 py-1 whitespace-nowrap shadow-[-8px_0_8px_-8px_rgba(0,0,0,0.12)]">
                  <PeerTag peers={editors(inv)} verb="edita" />{" "}
                  <button type="button" className="btn min-h-9 px-3" onClick={() => onCopy(inv)}>
                    {copiedId === inv.id ? 'Copiado' : 'Link'}
                  </button>{' '}
                  <button type="button" className="btn min-h-9 px-3" onClick={() => onEdit(inv)}>
                    Editar
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <datalist id="grupos-tabla">
          {groups.map((g) => (
            <option key={g} value={g} />
          ))}
        </datalist>
      </div>

      {chosen.length > 0 && (
        <div
          role="toolbar"
          aria-label="Acciones para lo elegido"
          className="no-imprimir fixed inset-x-3 bottom-20 z-10 mx-auto flex max-w-xl flex-wrap items-center gap-2 rounded-3xl bg-tinta p-3 pl-5 text-white shadow-xl md:bottom-6"
        >
          <span className="flex-1 text-sm whitespace-nowrap">{plural(chosen.length, 'elegida', 'elegidas')}</span>
          <select
            className="campo w-auto text-tinta"
            aria-label="Cambiar estado"
            value=""
            onChange={(e) => e.target.value && void bulk({ action: 'answer', status: e.target.value })}
          >
            <option value="">Estado…</option>
            {(Object.keys(STATUS_LABEL) as Status[]).map((s) => (
              <option key={s} value={s}>
                {STATUS_LABEL[s]}
              </option>
            ))}
          </select>
          <select
            className="campo w-auto text-tinta"
            aria-label="Cambiar parentesco"
            value=""
            onChange={(e) => e.target.value && void bulk({ action: 'side', side: e.target.value === 'ninguno' ? '' : e.target.value })}
          >
            <option value="">Parentesco…</option>
            <option value="novio">Novio</option>
            <option value="novia">Novia</option>
            <option value="ambos">Ambos</option>
            <option value="ninguno">Sin definir</option>
          </select>
          <button type="button" className="btn text-tinta" onClick={bulkGroup}>
            Grupo
          </button>
          <button type="button" className="btn text-no" onClick={bulkDelete}>
            Borrar
          </button>
          <button type="button" className="btn text-tinta" aria-label="Quitar selección" onClick={() => setSelected(new Set())}>
            ✕
          </button>
        </div>
      )}

      {sorted.some((i) => i.seats.length > 1) && (
        <p className="mt-3 text-xs text-suave">
          Los grupos repartidos en varias mesas se acomodan desde <Link className="underline" to={path('mesas')}>Mesas</Link>.
        </p>
      )}
    </div>
  );
}

/**
 * Casilla de texto (o numero) que guarda al salir de ella; Esc la deja como estaba. Si la otra persona cambia el
 * dato mientras escribes, tu texto no se borra: solo se actualiza cuando la casilla no tiene el cursor, y no
 * se guarda nada si no escribiste.
 */
function Cell({
  id,
  value,
  label,
  onSave,
  number,
  required,
  list,
  placeholder,
  inputMode,
}: {
  id: number;
  value: string;
  label: string;
  onSave: (value: string) => Promise<boolean>;
  number?: boolean;
  required?: boolean;
  list?: string;
  placeholder?: string;
  inputMode?: 'tel';
}) {
  const { setPresence } = useEvent();
  const input = useRef<HTMLInputElement>(null);
  const typed = useRef(false);

  useEffect(() => {
    if (input.current && document.activeElement !== input.current) input.current.value = value;
  }, [value]);

  return (
    <input
      ref={input}
      className="celda"
      type={number ? 'number' : 'text'}
      min={number ? 1 : undefined}
      max={number ? 30 : undefined}
      list={list}
      placeholder={placeholder}
      inputMode={inputMode}
      aria-label={label}
      defaultValue={value}
      onFocus={() => setPresence({ focus: { kind: 'invitation', id } })}
      onInput={() => {
        typed.current = true;
      }}
      onKeyDown={(e) => {
        if (e.key === 'Enter') e.currentTarget.blur();
        if (e.key === 'Escape') {
          typed.current = false;
          e.currentTarget.value = value;
          e.currentTarget.blur();
        }
      }}
      onBlur={async (e) => {
        const el = e.currentTarget;
        setPresence({ focus: null });
        const next = el.value.trim();
        const edited = typed.current;
        typed.current = false;
        // Sin haber escrito, solo se muestra lo ultimo que hay guardado (puede ser un cambio de la otra persona).
        if (!edited || next === value) {
          el.value = value;
          return;
        }
        const invalid = (required && !next) || (number && !(Number(next) >= 1));
        if (invalid || !(await onSave(next))) el.value = value;
      }}
    />
  );
}

function TableSelect({
  inv,
  tables,
  onPlace,
  className,
}: {
  inv: Invitation;
  tables: { id: number; name: string; locked: boolean }[];
  onPlace: (inv: Invitation, to: number | null) => Promise<boolean>;
  className: string;
}) {
  const names = new Map(tables.map((t) => [t.id, t.name]));
  if (inv.seats.length > 1) {
    return (
      <span className="block px-2 text-sm text-suave" title="Se acomoda desde Mesas">
        {inv.seats.map((s) => `${names.get(s.tableId)} (${s.count})`).join(', ')}
      </span>
    );
  }
  const current = inv.seats[0]?.tableId;
  const pinned = tables.find((t) => t.id === current)?.locked ?? false;
  return (
    <select
      className={className}
      aria-label={`Mesa de ${inv.name}`}
      title={pinned ? 'La mesa está bloqueada: desbloquéala en Mesas para moverlos' : undefined}
      disabled={pinned || (headcount(inv) === 0 && inv.seats.length === 0)}
      value={current ?? ''}
      onChange={(e) => void onPlace(inv, e.target.value ? Number(e.target.value) : null)}
    >
      <option value="">Sin mesa</option>
      {tables.map((t) => (
        <option key={t.id} value={t.id} disabled={t.locked && t.id !== current}>
          {t.name}
          {t.locked ? ' 🔒' : ''}
        </option>
      ))}
    </select>
  );
}
