import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { headcount, plural, SIDE_LABEL, tableSide, type Side, type SideCounts, type Status, type Table } from '../api';
import { useEvent } from '../EventLayout';
import { Field, Modal, PageHeader, SIDE_STYLE, Stepper } from '../ui';
import type { Peer } from '../api';
import { PeerTag, peerColor } from '../PeerBadges';
import { useView } from '../useView';

const VIEWS = ['rejilla', 'plano'] as const;
const VIEW_LABEL = { rejilla: 'Rejilla', plano: 'Plano' } as const;

/** Mesas por fila cuando todavia no se acomodan a mano. */
const COLUMNS = 3;
const CARD_ROWS_REM = 24;
const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

/** Donde va cada mesa en el plano: la guardada, o su lugar en una cuadricula. */
function position(table: Table, index: number, total: number) {
  if (table.posX !== null && table.posY !== null) return { x: table.posX, y: table.posY };
  return { x: ((index % COLUMNS) + 0.5) / Math.min(COLUMNS, total), y: (Math.floor(index / COLUMNS) + 0.5) / Math.ceil(total / COLUMNS) };
}

/** Parte de una invitacion que esta junta: en una mesa, o sin mesa (from = null). */
interface Part {
  key: string;
  invitationId: number;
  name: string;
  from: number | null;
  count: number;
  status: Status;
  split: boolean;
  side: Side;
  /** Esta en una mesa bloqueada: no se puede mover. */
  locked: boolean;
}

export function Tables() {
  const { state, path, call, act, peers, setPresence } = useEvent();
  const [selected, setSelected] = useState<string[]>([]);
  /** Cuantos mover cuando hay una sola parte elegida (para separar). */
  const [partial, setPartial] = useState<number | null>(null);
  const [withPending, setWithPending] = useState(false);
  const [adding, setAdding] = useState(1);
  const [view, setView] = useView('boda:vista-mesas', VIEWS, () => 'rejilla');
  const canvas = useRef<HTMLDivElement>(null);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const lockedIds = new Set(state.tables.filter((t) => t.locked).map((t) => t.id));
  const parts: Part[] = state.invitations.flatMap((inv) => {
    const free = headcount(inv) - inv.seats.reduce((n, s) => n + s.count, 0);
    const places = [...inv.seats.map((s) => ({ from: s.tableId as number | null, count: s.count }))];
    if (free > 0) places.push({ from: null, count: free });
    return places.map((p) => ({
      ...p,
      key: `${inv.id}:${p.from ?? 'libre'}`,
      invitationId: inv.id,
      name: inv.name,
      status: inv.status,
      split: places.length > 1,
      side: inv.side,
      locked: p.from !== null && lockedIds.has(p.from),
    }));
  });
  const unseated = parts.filter((p) => p.from === null && (p.status === 'confirmado' || (withPending && p.status === 'pendiente')));
  const chosen = parts.filter((p) => selected.includes(p.key));
  const one = chosen.length === 1 ? chosen[0]! : null;
  const moving = one ? Math.min(partial ?? one.count, one.count) : chosen.reduce((n, p) => n + p.count, 0);
  const released = state.invitations.filter((i) => i.released);
  const capacity = state.tables.reduce((n, t) => n + t.capacity, 0);
  const seated = parts.reduce((n, p) => n + (p.from === null ? 0 : p.count), 0);

  useEffect(() => {
    const alive = new Set(parts.map((p) => p.key));
    setSelected((keys) => (keys.every((k) => alive.has(k)) ? keys : keys.filter((k) => alive.has(k))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [state.invitations]);
  useEffect(() => {
    setPresence({ selection: selected });
    return () => setPresence({ selection: [] });
  }, [selected, setPresence]);

  const choose = (keys: string[]) => {
    setSelected(keys);
    setPartial(null);
  };
  const toggle = (key: string) => choose(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  const move = async (list: Part[], to: number | null) => {
    const single = list.length === 1 && one?.key === list[0]!.key;
    const moves = list
      .filter((p) => p.from !== to && !p.locked)
      .map((p) => ({ invitationId: p.invitationId, from: p.from, to, count: single ? moving : p.count }));
    if (!moves.length) return;
    choose([]);
    await act(() => call('POST', '/seat', { moves }));
  };

  /** Guarda posiciones del plano (null las devuelve a la cuadricula), de 100 en 100 que es lo que acepta el servidor. */
  const saveLayout = (positions: { id: number; x: number | null; y: number | null }[]) =>
    act(async () => {
      for (let i = 0; i < positions.length; i += 100) await call('POST', '/tables/layout', { positions: positions.slice(i, i + 100) });
    });

  const dropTable = (tableId: number, dx: number, dy: number) => {
    const rect = canvas.current?.getBoundingClientRect();
    if (!rect?.width || !rect.height) return;
    const total = state.tables.length;
    // Al acomodar la primera a mano se fijan tambien las demas, para que no se muevan solas.
    const positions = state.tables.flatMap((table, index) => {
      const p = position(table, index, total);
      if (table.id === tableId) {
        return [{ id: table.id, x: clamp(p.x + dx / rect.width, 0.08, 0.92), y: clamp(p.y + dy / rect.height, 0.06, 0.94) }];
      }
      return table.posX === null || table.posY === null ? [{ id: table.id, x: p.x, y: p.y }] : [];
    });
    void saveLayout(positions);
  };

  const onDragEnd = ({ active, over, delta }: DragEndEvent) => {
    if (String(active.id).startsWith('mesa:')) {
      dropTable(Number(String(active.id).slice(5)), delta.x, delta.y);
      return;
    }
    if (!over) return;
    // Arrastrar una ficha elegida mueve toda la seleccion.
    const key = String(active.id);
    const list = selected.includes(key) ? chosen : parts.filter((p) => p.key === key);
    void move(list, over.id === 'libre' ? null : Number(over.id));
  };

  const chip = (p: Part) => (
    <PartChip key={p.key} part={p} selected={selected.includes(p.key)} onToggle={toggle} watchers={peers.filter((x) => x.selection.includes(p.key))} />
  );

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <PageHeader title="Mesas" subtitle={`${seated} sentados · ${capacity} lugares en ${plural(state.tables.length, 'mesa', 'mesas')}`}>
        <label className="flex items-center gap-2 text-sm text-suave">
          Agregar
          <input className="campo w-20" type="number" min={1} max={60} value={adding} onChange={(e) => setAdding(Number(e.target.value))} />
        </label>
        <button
          type="button"
          className="btn btn-primario"
          onClick={() => act(() => call('POST', '/tables', { count: adding, capacity: state.settings.tableCapacity }))}
        >
          + Mesa{adding > 1 ? 's' : ''}
        </button>
        <div role="group" aria-label="Vista" className="flex gap-1">
          {VIEWS.map((v) => (
            <button key={v} type="button" className="chip min-h-11" aria-pressed={view === v} onClick={() => setView(v)}>
              {VIEW_LABEL[v]}
            </button>
          ))}
        </div>
        {view === 'plano' && (
          <button
            type="button"
            className="btn"
            disabled={state.tables.every((t) => t.posX === null)}
            onClick={() => saveLayout(state.tables.map((t) => ({ id: t.id, x: null, y: null })))}
          >
            Ordenar en cuadrícula
          </button>
        )}
        <button type="button" className="btn" onClick={() => print()} disabled={!seated}>
          Imprimir
        </button>
      </PageHeader>

      <div className="no-imprimir mb-6 flex flex-wrap items-center justify-between gap-3 rounded-3xl bg-nube p-4">
        <p className="text-sm">
          {state.settings.tablesPublished
            ? 'Mesas publicadas: cada invitado ve la suya en su link.'
            : 'Mesas sin publicar: los invitados aún no las ven.'}
        </p>
        <div className="flex flex-wrap gap-2">
          <button type="button" className="btn" onClick={() => act(() => call('PATCH', '/settings', { tablesPublished: !state.settings.tablesPublished }))}>
            {state.settings.tablesPublished ? 'Ocultar mesas' : 'Publicar mesas'}
          </button>
          {state.settings.tablesPublished && (
            <Link className="btn btn-primario" to={path('whatsapp?tipo=mesa')}>
              Avisar por WhatsApp
            </Link>
          )}
        </div>
      </div>

      {released.length > 0 && (
        <div role="status" className="no-imprimir mb-6 rounded-3xl bg-no-fondo p-4 text-sm text-no">
          {released.map((i) => (
            <p key={i.id}>
              {i.name} cambió su respuesta y liberó lugares: {i.released}.
            </p>
          ))}
          <button type="button" className="mt-2 cursor-pointer underline" onClick={() => act(() => call('POST', '/released/dismiss'))}>
            Enterado
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <DropZone id="libre" className="no-imprimir tarjeta self-start lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-auto">
          <h2 className="font-medium">Sin mesa ({unseated.reduce((n, p) => n + p.count, 0)})</h2>
          <label className="my-2 flex items-center gap-2 text-sm text-suave">
            <input type="checkbox" checked={withPending} onChange={(e) => setWithPending(e.target.checked)} />
            Incluir pendientes
          </label>
          <p className="mb-3 text-xs text-suave">Cada ficha es un grupo que va junto. Arrástrala a una mesa, o tócala y luego toca la mesa.</p>
          <div className="flex flex-wrap gap-1.5">{unseated.map(chip)}</div>
          {!unseated.length && <p className="text-sm text-suave">Todos tienen mesa.</p>}
        </DropZone>

        {view === 'plano' && state.tables.length > 0 ? (
          // En pantallas chicas el plano conserva su tamano y se recorre con el dedo dentro de su marco.
          <div className="min-w-0 overflow-x-auto rounded-3xl border border-dashed border-linea bg-nube/50">
            <div ref={canvas} className="relative min-w-176" style={{ height: `${CARD_ROWS_REM * Math.ceil(state.tables.length / COLUMNS)}rem` }}>
              {state.tables.map((table, index) => (
                <TableCard
                  key={table.id}
                  table={table}
                  plano={position(table, index, state.tables.length)}
                  members={parts.filter((p) => p.from === table.id)}
                  moving={chosen.some((p) => p.from !== table.id) ? moving : 0}
                  onPlace={() => move(chosen, table.id)}
                  chip={chip}
                />
              ))}
            </div>
          </div>
        ) : (
          <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {state.tables.map((table) => (
              <TableCard
                key={table.id}
                table={table}
                members={parts.filter((p) => p.from === table.id)}
                moving={chosen.some((p) => p.from !== table.id) ? moving : 0}
                onPlace={() => move(chosen, table.id)}
                chip={chip}
              />
            ))}
            {!state.tables.length && <p className="text-suave">Agrega tus mesas para empezar a acomodar.</p>}
          </div>
        )}
      </div>

      {chosen.length > 0 && (
        <div className="no-imprimir fixed inset-x-3 bottom-20 z-10 mx-auto flex max-w-lg flex-wrap items-center gap-2 rounded-3xl bg-tinta p-3 pl-5 text-white shadow-xl md:bottom-6">
          <div className="flex-1 text-sm">
            {one && one.count > 1 ? (
              <span className="flex flex-wrap items-center gap-2">
                Mover
                <Stepper label="Cuántos mover" value={moving} min={1} max={one.count} onChange={setPartial} />
                de {one.count} · toca una mesa
              </span>
            ) : (
              `${plural(moving, 'persona', 'personas')} · toca una mesa`
            )}
          </div>
          {chosen.some((p) => p.from !== null) && (
            <button type="button" className="btn text-tinta" onClick={() => move(chosen, null)}>
              Quitar de mesa
            </button>
          )}
          <button type="button" className="btn text-tinta" aria-label="Cancelar" onClick={() => choose([])}>
            ✕
          </button>
        </div>
      )}
    </DndContext>
  );
}

function DropZone({ id, className, children }: { id: string | number; className: string; children: ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id });
  return (
    <section ref={setNodeRef} className={`${className} ${isOver ? 'ring-2 ring-acento' : ''}`}>
      {children}
    </section>
  );
}

const DOT: Record<Side, string> = { '': 'hidden', novio: 'bg-novio', novia: 'bg-novia', ambos: 'bg-suave' };

function PartChip({ part, selected, onToggle, watchers }: { part: Part; selected: boolean; onToggle: (key: string) => void; watchers: Peer[] }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: part.key, disabled: part.locked });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-pressed={selected}
      aria-disabled={part.locked || undefined}
      title={[part.split && 'Grupo separado', part.side && `Parentesco: ${SIDE_LABEL[part.side]}`, part.locked && 'Mesa bloqueada'].filter(Boolean).join(' · ') || undefined}
      onClick={() => !part.locked && onToggle(part.key)}
      className={`chip max-w-full select-none ${part.locked ? 'cursor-default' : ''} ${selected ? '' : 'bg-white'} ${part.status === 'pendiente' ? 'border-dashed' : ''} ${isDragging ? 'relative z-30 shadow-xl' : ''}`}
      style={{
        ...(transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : {}),
        ...(watchers[0] ? { outline: `2px solid ${peerColor(watchers[0].user.id)}`, outlineOffset: '2px' } : {}),
      }}
    >
      <span aria-hidden className={`size-2 shrink-0 rounded-full ${DOT[part.side]}`} />
      <span className="truncate">{part.name}</span>
      {part.side && <span className="sr-only">{SIDE_LABEL[part.side]}</span>}
      <strong className="font-medium">×{part.count}</strong>
      {watchers.map((w) => (
        <span key={w.user.id} className="rounded-full px-1.5 text-[0.7rem] font-medium text-white" style={{ backgroundColor: peerColor(w.user.id) }}>
          {w.user.name}
        </span>
      ))}
      {part.split && <span aria-label="grupo separado">✂</span>}
    </button>
  );
}

function TableCard({
  table,
  plano,
  members,
  moving,
  onPlace,
  chip,
}: {
  table: Table;
  /** Posicion (0 a 1) cuando se muestra en el plano; sin ella va en la rejilla. */
  plano?: { x: number; y: number };
  members: Part[];
  moving: number;
  onPlace: () => void;
  chip: (p: Part) => ReactNode;
}) {
  const { call, act, peers } = useEvent();
  const [editing, setEditing] = useState(false);
  const editors = peers.filter((p) => p.focus?.kind === 'table' && p.focus.id === table.id);
  const taken = members.reduce((n, p) => n + p.count, 0);
  const counts = members.reduce<SideCounts>((c, p) => ({ ...c, [p.side]: c[p.side] + p.count }), { '': 0, novio: 0, novia: 0, ambos: 0 });
  const majority = tableSide(counts);
  // La mesa recibe fichas (droppable) y, en el plano, se arrastra desde su asa (draggable).
  const drop = useDroppable({ id: table.id });
  const drag = useDraggable({ id: `mesa:${table.id}`, disabled: !plano });
  const ref = (node: HTMLElement | null) => {
    drop.setNodeRef(node);
    drag.setNodeRef(node);
  };
  const style = plano
    ? {
        left: `${plano.x * 100}%`,
        top: `${plano.y * 100}%`,
        transform: `translate(-50%, -50%) translate(${drag.transform?.x ?? 0}px, ${drag.transform?.y ?? 0}px)`,
      }
    : undefined;

  const toggleLock = () => void act(() => call('PATCH', `/tables/${table.id}/meta`, { locked: !table.locked }));

  const remove = () => {
    if (confirm(`¿Borrar ${table.name}? Sus invitados quedarán sin mesa.`)) void act(() => call('DELETE', `/tables/${table.id}`));
  };

  const seats = Array.from({ length: table.capacity }, (_, i) => {
    const angle = (i / table.capacity) * 2 * Math.PI - Math.PI / 2;
    return { x: 50 + 43 * Math.cos(angle), y: 50 + 43 * Math.sin(angle), taken: i < taken };
  });

  return (
    <section
      ref={ref}
      style={style}
      className={`tarjeta transition hover:shadow-lg ${plano ? 'absolute w-56 bg-white' : 'relative animate-aparecer'} ${drag.isDragging ? 'z-30 shadow-xl' : ''} ${drop.isOver ? 'ring-2 ring-acento' : ''}`}
    >
      <button
        type="button"
        aria-pressed={table.locked}
        aria-label={table.locked ? `Desbloquear ${table.name}` : `Bloquear ${table.name}`}
        title={table.locked ? 'Bloqueada: toca para desbloquear' : 'Bloquear para que no cambie'}
        onClick={toggleLock}
        className={`no-imprimir absolute top-1 left-1 grid size-11 cursor-pointer place-items-center rounded-full text-lg hover:bg-nube ${table.locked ? '' : 'opacity-40 hover:opacity-100'}`}
      >
        {table.locked ? '🔒' : '🔓'}
      </button>
      {plano && (
        <button
          type="button"
          {...drag.attributes}
          {...drag.listeners}
          aria-label={`Mover ${table.name} en el plano`}
          title="Arrastra para acomodar la mesa"
          className="no-imprimir absolute top-1 right-1 grid size-11 cursor-grab touch-none place-items-center rounded-full text-lg text-suave hover:bg-nube active:cursor-grabbing"
        >
          ⠿
        </button>
      )}
      <svg viewBox="0 0 100 100" className={`mx-auto ${plano ? 'w-28' : 'w-36'}`} role="img" aria-label={`${table.name}: ${taken} de ${table.capacity} lugares ocupados`}>
        <circle cx="50" cy="50" r="31" fill="var(--color-nube)" stroke="var(--color-linea)" />
        {seats.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={Math.min(6, 110 / table.capacity)} fill={s.taken ? 'var(--color-acento)' : 'white'} stroke="var(--color-acento)" />
        ))}
        <text x="50" y="55" textAnchor="middle" fontSize="14" fill="var(--color-tinta)">
          {taken}/{table.capacity}
        </text>
      </svg>
      <h2 className="mt-2 mb-1 text-center text-lg font-medium">{table.name}</h2>
      <div className="mb-2 flex flex-col items-center gap-1 text-xs">
        <p className="flex flex-wrap justify-center gap-1.5">
          {majority.kind !== 'sin' && (
            <span className={`rounded-full px-2 py-0.5 font-medium ${majority.kind === 'mixta' ? 'border border-linea bg-nube text-tinta' : SIDE_STYLE[majority.kind]}`}>
              {majority.kind === 'mixta' ? 'Mixta' : `Mayoría ${majority.kind} · ${majority.count} de ${majority.of}`}
            </span>
          )}
          {table.locked && <span className="rounded-full bg-tinta px-2 py-0.5 font-medium text-white">🔒 Bloqueada</span>}
          <PeerTag peers={editors} verb="edita" />
        </p>
        {taken > 0 && (
          <p className="text-suave">
            {(['novio', 'novia', 'ambos', ''] as const)
              .filter((s) => counts[s] > 0)
              .map((s) => `${SIDE_LABEL[s]} ${counts[s]}`)
              .join(' · ')}
          </p>
        )}
      </div>
      <div className="no-imprimir flex flex-wrap justify-center gap-1.5">{members.map(chip)}</div>
      <ul className="hidden text-center print:block">
        {members.map((m) => (
          <li key={m.key}>
            {m.name} ×{m.count}
          </li>
        ))}
      </ul>
      {table.notes && (
        <p className="no-imprimir mt-2 rounded-xl bg-nube p-2 text-center text-xs whitespace-pre-wrap text-suave">
          <span className="font-medium text-tinta">Nota:</span> {table.notes}
        </p>
      )}
      {moving > 0 && !table.locked && (
        <button type="button" className="btn btn-primario mt-3 w-full" onClick={onPlace}>
          Sentar aquí ({moving})
        </button>
      )}
      <div className="no-imprimir mt-3 flex justify-center gap-4 text-xs text-suave">
        <button type="button" className="min-h-11 cursor-pointer px-2 hover:underline" onClick={() => setEditing(true)}>
          {table.locked ? 'Nota' : 'Editar'}
        </button>
        {!table.locked && (
          <button type="button" className="min-h-11 cursor-pointer px-2 hover:underline" onClick={remove}>
            Borrar
          </button>
        )}
      </div>
      {editing && <TableDialog table={table} taken={taken} onClose={() => setEditing(false)} />}
    </section>
  );
}

/** Nombre, capacidad, nota privada y bloqueo de una mesa. */
function TableDialog({ table, taken, onClose }: { table: Table; taken: number; onClose: () => void }) {
  const { call, act, setPresence } = useEvent();
  useEffect(() => {
    setPresence({ focus: { kind: 'table', id: table.id } });
    return () => setPresence({ focus: null });
  }, [table.id, setPresence]);
  const [name, setName] = useState(table.name);
  const [capacity, setCapacity] = useState(table.capacity);
  const [notes, setNotes] = useState(table.notes);
  const [locked, setLocked] = useState(table.locked);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const ok = await act(async () => {
      // Con la mesa bloqueada el nombre y la capacidad no se tocan; la nota y el bloqueo siempre se pueden.
      if (!table.locked) await call('PUT', `/tables/${table.id}`, { name, capacity });
      await call('PATCH', `/tables/${table.id}/meta`, { notes, locked });
    });
    setBusy(false);
    if (ok) onClose();
  };

  return (
    <Modal title={table.locked ? `${table.name} (bloqueada)` : 'Editar mesa'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre">
            <input className="campo" value={name} onChange={(e) => setName(e.target.value)} required maxLength={40} disabled={table.locked} />
          </Field>
          <Field label="Lugares" hint={taken > 0 ? `Hay ${taken} sentados` : undefined}>
            <input
              className="campo"
              type="number"
              min={Math.max(1, taken)}
              max={50}
              value={capacity}
              onChange={(e) => setCapacity(Number(e.target.value))}
              required
              disabled={table.locked}
            />
          </Field>
        </div>
        {table.locked && <p className="text-sm text-suave">Para cambiar el nombre o los lugares, primero desbloquea la mesa y guarda.</p>}
        <Field label="Nota privada" hint="Solo la ve el equipo: no sale en el link del invitado ni en los mensajes de WhatsApp.">
          <textarea className="campo min-h-24" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={300} placeholder="Ej. Tíos de Monterrey, cerca de la pista" />
        </Field>
        <label className="flex items-start gap-3 rounded-2xl bg-nube p-3 text-sm">
          <input type="checkbox" className="mt-0.5 size-5 shrink-0" checked={locked} onChange={(e) => setLocked(e.target.checked)} />
          <span>
            <strong className="font-medium">Bloquear esta mesa</strong>
            <span className="block text-suave">Nadie podrá sentarse ni salir de ella, y no se podrá renombrar, cambiar su capacidad ni borrar. La nota se puede seguir editando.</span>
          </span>
        </label>
        <div className="flex justify-end">
          <button className="btn btn-primario" disabled={busy}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
