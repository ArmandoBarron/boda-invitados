import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { headcount, plural, type Status, type Table } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader, Stepper } from '../ui';

/** Parte de una invitacion que esta junta: en una mesa, o sin mesa (from = null). */
interface Part {
  key: string;
  invitationId: number;
  name: string;
  from: number | null;
  count: number;
  status: Status;
  split: boolean;
}

export function Tables() {
  const { state, path, call, act } = useEvent();
  const [selected, setSelected] = useState<string[]>([]);
  /** Cuantos mover cuando hay una sola parte elegida (para separar). */
  const [partial, setPartial] = useState<number | null>(null);
  const [withPending, setWithPending] = useState(false);
  const [adding, setAdding] = useState(1);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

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
    }));
  });
  const unseated = parts.filter((p) => p.from === null && (p.status === 'confirmado' || (withPending && p.status === 'pendiente')));
  const chosen = parts.filter((p) => selected.includes(p.key));
  const one = chosen.length === 1 ? chosen[0]! : null;
  const moving = one ? Math.min(partial ?? one.count, one.count) : chosen.reduce((n, p) => n + p.count, 0);
  const released = state.invitations.filter((i) => i.released);
  const capacity = state.tables.reduce((n, t) => n + t.capacity, 0);
  const seated = parts.reduce((n, p) => n + (p.from === null ? 0 : p.count), 0);

  const choose = (keys: string[]) => {
    setSelected(keys);
    setPartial(null);
  };
  const toggle = (key: string) => choose(selected.includes(key) ? selected.filter((k) => k !== key) : [...selected, key]);

  const move = async (list: Part[], to: number | null) => {
    const single = list.length === 1 && one?.key === list[0]!.key;
    const moves = list
      .filter((p) => p.from !== to)
      .map((p) => ({ invitationId: p.invitationId, from: p.from, to, count: single ? moving : p.count }));
    if (!moves.length) return;
    choose([]);
    await act(() => call('POST', '/seat', { moves }));
  };

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    // Arrastrar una ficha elegida mueve toda la seleccion.
    const key = String(active.id);
    const list = selected.includes(key) ? chosen : parts.filter((p) => p.key === key);
    void move(list, over.id === 'libre' ? null : Number(over.id));
  };

  const chip = (p: Part) => <PartChip key={p.key} part={p} selected={selected.includes(p.key)} onToggle={toggle} />;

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

function PartChip({ part, selected, onToggle }: { part: Part; selected: boolean; onToggle: (key: string) => void }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: part.key });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-pressed={selected}
      title={part.split ? 'Grupo separado' : undefined}
      onClick={() => onToggle(part.key)}
      className={`chip max-w-full select-none ${selected ? '' : 'bg-white'} ${part.status === 'pendiente' ? 'border-dashed' : ''} ${isDragging ? 'relative z-30 shadow-xl' : ''}`}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
    >
      <span className="truncate">{part.name}</span>
      <strong className="font-medium">×{part.count}</strong>
      {part.split && <span aria-label="grupo separado">✂</span>}
    </button>
  );
}

function TableCard({
  table,
  members,
  moving,
  onPlace,
  chip,
}: {
  table: Table;
  members: Part[];
  moving: number;
  onPlace: () => void;
  chip: (p: Part) => ReactNode;
}) {
  const { call, act } = useEvent();
  const taken = members.reduce((n, p) => n + p.count, 0);

  const edit = () => {
    const name = prompt('Nombre de la mesa', table.name);
    if (!name) return;
    const capacity = Number(prompt('¿Cuántos lugares?', String(table.capacity)));
    if (!capacity) return;
    void act(() => call('PUT', `/tables/${table.id}`, { name, capacity }));
  };

  const remove = () => {
    if (confirm(`¿Borrar ${table.name}? Sus invitados quedarán sin mesa.`)) void act(() => call('DELETE', `/tables/${table.id}`));
  };

  const seats = Array.from({ length: table.capacity }, (_, i) => {
    const angle = (i / table.capacity) * 2 * Math.PI - Math.PI / 2;
    return { x: 50 + 43 * Math.cos(angle), y: 50 + 43 * Math.sin(angle), taken: i < taken };
  });

  return (
    <DropZone id={table.id} className="tarjeta animate-aparecer transition hover:shadow-lg">
      <svg viewBox="0 0 100 100" className="mx-auto w-36" role="img" aria-label={`${table.name}: ${taken} de ${table.capacity} lugares ocupados`}>
        <circle cx="50" cy="50" r="31" fill="var(--color-nube)" stroke="var(--color-linea)" />
        {seats.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={Math.min(6, 110 / table.capacity)} fill={s.taken ? 'var(--color-acento)' : 'white'} stroke="var(--color-acento)" />
        ))}
        <text x="50" y="55" textAnchor="middle" fontSize="14" fill="var(--color-tinta)">
          {taken}/{table.capacity}
        </text>
      </svg>
      <h2 className="mt-2 mb-2 text-center text-lg font-medium">{table.name}</h2>
      <div className="no-imprimir flex flex-wrap justify-center gap-1.5">{members.map(chip)}</div>
      <ul className="hidden text-center print:block">
        {members.map((m) => (
          <li key={m.key}>
            {m.name} ×{m.count}
          </li>
        ))}
      </ul>
      {moving > 0 && (
        <button type="button" className="btn btn-primario mt-3 w-full" onClick={onPlace}>
          Sentar aquí ({moving})
        </button>
      )}
      <div className="no-imprimir mt-3 flex justify-center gap-4 text-xs text-suave">
        <button type="button" className="cursor-pointer hover:underline" onClick={edit}>
          Editar
        </button>
        <button type="button" className="cursor-pointer hover:underline" onClick={remove}>
          Borrar
        </button>
      </div>
    </DropZone>
  );
}
