import { DndContext, MouseSensor, TouchSensor, useDraggable, useDroppable, useSensor, useSensors, type DragEndEvent } from '@dnd-kit/core';
import { useState, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { useAdmin } from '../AdminLayout';
import { api, type Guest, type Table } from '../api';
import { PageHeader } from '../ui';

type Person = Guest & { family: string; invitationId: number };

export function Tables() {
  const { state, act } = useAdmin();
  const [selected, setSelected] = useState<number[]>([]);
  const [withPending, setWithPending] = useState(false);
  const [count, setCount] = useState(1);
  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 8 } }),
  );

  const people: Person[] = state.invitations.flatMap((i) => i.guests.map((g) => ({ ...g, family: i.name, invitationId: i.id })));
  const unseated = people.filter((p) => p.tableId === null && (p.status === 'confirmado' || (withPending && p.status === 'pendiente')));
  const families = new Map<number, Person[]>();
  for (const p of unseated) families.set(p.invitationId, [...(families.get(p.invitationId) ?? []), p]);
  const released = people.filter((p) => p.releasedFrom);
  const capacity = state.tables.reduce((n, t) => n + t.capacity, 0);
  const seated = people.filter((p) => p.tableId !== null).length;

  const move = async (guestIds: number[], tableId: number | null) => {
    if (!guestIds.length) return;
    setSelected([]);
    await act(() => api('POST', '/admin/seat', { guestIds, tableId }));
  };

  const toggle = (id: number) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));

  const onDragEnd = ({ active, over }: DragEndEvent) => {
    if (!over) return;
    const id = Number(active.id);
    // Arrastrar a una persona seleccionada mueve toda la seleccion.
    const ids = selected.includes(id) ? selected : [id];
    const tableId = over.id === 'libre' ? null : Number(over.id);
    if (ids.some((x) => people.find((p) => p.id === x)?.tableId !== tableId)) void move(ids, tableId);
  };

  const chip = (p: Person) => <PersonChip key={p.id} person={p} selected={selected.includes(p.id)} onToggle={toggle} />;

  return (
    <DndContext sensors={sensors} onDragEnd={onDragEnd}>
      <PageHeader title="Mesas" subtitle={`${seated} sentados · ${capacity} lugares en ${state.tables.length} mesas`}>
        <label className="flex items-center gap-2 text-sm text-suave">
          Agregar
          <input className="campo w-20" type="number" min={1} max={60} value={count} onChange={(e) => setCount(Number(e.target.value))} />
        </label>
        <button
          type="button"
          className="btn btn-primario"
          onClick={() => act(() => api('POST', '/admin/tables', { count, capacity: state.settings.tableCapacity }))}
        >
          + Mesa{count > 1 ? 's' : ''}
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
          <button
            type="button"
            className="btn"
            onClick={() => act(() => api('PATCH', '/admin/settings', { tablesPublished: !state.settings.tablesPublished }))}
          >
            {state.settings.tablesPublished ? 'Ocultar mesas' : 'Publicar mesas'}
          </button>
          {state.settings.tablesPublished && (
            <Link className="btn btn-primario" to="/whatsapp?tipo=mesa">
              Avisar por WhatsApp
            </Link>
          )}
        </div>
      </div>

      {released.length > 0 && (
        <div role="status" className="no-imprimir mb-6 rounded-3xl bg-no-fondo p-4 text-sm text-no">
          {released.map((p) => (
            <p key={p.id}>
              {p.name} ya no asiste y liberó su lugar en {p.releasedFrom}.
            </p>
          ))}
          <button type="button" className="mt-2 cursor-pointer underline" onClick={() => act(() => api('POST', '/admin/released/dismiss'))}>
            Enterado
          </button>
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-[18rem_1fr]">
        <DropZone id="libre" className="no-imprimir tarjeta self-start lg:sticky lg:top-20 lg:max-h-[calc(100dvh-6rem)] lg:overflow-auto">
          <h2 className="font-medium">Sin mesa ({unseated.length})</h2>
          <label className="my-2 flex items-center gap-2 text-sm text-suave">
            <input type="checkbox" checked={withPending} onChange={(e) => setWithPending(e.target.checked)} />
            Incluir pendientes
          </label>
          <p className="mb-3 text-xs text-suave">Arrastra a una mesa, o toca a las personas y luego la mesa.</p>
          {[...families].map(([invitationId, members]) => (
            <div key={invitationId} className="mb-3">
              <button
                type="button"
                className="mb-1 cursor-pointer text-xs text-suave underline-offset-2 hover:underline"
                onClick={() => setSelected(members.map((m) => m.id))}
              >
                {members[0]!.family}
                {members.length > 1 && ' · elegir todos'}
              </button>
              <div className="flex flex-wrap gap-1.5">{members.map(chip)}</div>
            </div>
          ))}
          {!unseated.length && <p className="text-sm text-suave">Todos tienen mesa.</p>}
        </DropZone>

        <div className="grid content-start gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {state.tables.map((table) => (
            <TableCard
              key={table.id}
              table={table}
              members={people.filter((p) => p.tableId === table.id)}
              selected={selected.length}
              onPlace={() => move(selected, table.id)}
              chip={chip}
            />
          ))}
          {!state.tables.length && <p className="text-suave">Agrega tus mesas para empezar a acomodar.</p>}
        </div>
      </div>

      {selected.length > 0 && (
        <div className="no-imprimir fixed inset-x-4 bottom-20 z-10 mx-auto flex max-w-md items-center gap-3 rounded-full bg-tinta py-2 pr-2 pl-5 text-white shadow-xl md:bottom-6">
          <span className="flex-1 text-sm">{selected.length} elegidos · toca una mesa</span>
          <button type="button" className="btn text-tinta" onClick={() => move(selected, null)}>
            Quitar de mesa
          </button>
          <button type="button" className="btn text-tinta" aria-label="Cancelar" onClick={() => setSelected([])}>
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

function PersonChip({ person, selected, onToggle }: { person: Person; selected: boolean; onToggle: (id: number) => void }) {
  const { setNodeRef, attributes, listeners, transform, isDragging } = useDraggable({ id: person.id });
  return (
    <button
      ref={setNodeRef}
      type="button"
      {...attributes}
      {...listeners}
      aria-pressed={selected}
      title={person.family}
      onClick={() => onToggle(person.id)}
      className={`chip max-w-full select-none ${selected ? '' : 'bg-white'} ${person.status === 'pendiente' ? 'border-dashed' : ''} ${isDragging ? 'relative z-30 shadow-xl' : ''}`}
      style={transform ? { transform: `translate(${transform.x}px, ${transform.y}px)` } : undefined}
    >
      <span className="truncate">{person.name}</span>
    </button>
  );
}

function TableCard({
  table,
  members,
  selected,
  onPlace,
  chip,
}: {
  table: Table;
  members: Person[];
  selected: number;
  onPlace: () => void;
  chip: (p: Person) => ReactNode;
}) {
  const { act } = useAdmin();

  const edit = () => {
    const name = prompt('Nombre de la mesa', table.name);
    if (!name) return;
    const capacity = Number(prompt('¿Cuántos lugares?', String(table.capacity)));
    if (!capacity) return;
    void act(() => api('PUT', `/admin/tables/${table.id}`, { name, capacity }));
  };

  const remove = () => {
    if (confirm(`¿Borrar ${table.name}? Sus invitados quedarán sin mesa.`)) void act(() => api('DELETE', `/admin/tables/${table.id}`));
  };

  const seats = Array.from({ length: table.capacity }, (_, i) => {
    const angle = (i / table.capacity) * 2 * Math.PI - Math.PI / 2;
    return { x: 50 + 43 * Math.cos(angle), y: 50 + 43 * Math.sin(angle), taken: i < members.length };
  });

  return (
    <DropZone id={table.id} className="tarjeta animate-aparecer transition hover:shadow-lg">
      <svg viewBox="0 0 100 100" className="mx-auto w-36" role="img" aria-label={`${members.length} de ${table.capacity} lugares ocupados`}>
        <circle cx="50" cy="50" r="31" fill="var(--color-nube)" stroke="var(--color-linea)" />
        {seats.map((s, i) => (
          <circle key={i} cx={s.x} cy={s.y} r={Math.min(6, 110 / table.capacity)} fill={s.taken ? 'var(--color-acento)' : 'white'} stroke="var(--color-acento)" />
        ))}
        <text x="50" y="55" textAnchor="middle" fontSize="14" fill="var(--color-tinta)">
          {members.length}/{table.capacity}
        </text>
      </svg>
      <h2 className="mt-2 mb-2 text-center text-lg font-medium">{table.name}</h2>
      <div className="no-imprimir flex flex-wrap justify-center gap-1.5">{members.map(chip)}</div>
      <ul className="hidden text-center print:block">
        {members.map((m) => (
          <li key={m.id}>
            {m.name}
            {m.diet && ` (${m.diet})`}
          </li>
        ))}
      </ul>
      {selected > 0 && (
        <button type="button" className="btn btn-primario mt-3 w-full" onClick={onPlace}>
          Sentar aquí ({selected})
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
