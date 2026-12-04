import { useState, type FormEvent } from 'react';
import { useAdmin } from '../AdminLayout';
import { api, STATUS_LABEL, type Invitation, type Status } from '../api';
import { Field, Modal } from '../ui';

interface Draft {
  key: number;
  id?: number;
  name: string;
  companion: boolean;
  status: Status;
  diet: string;
}

let nextKey = -1;
const emptyGuest = (companion: boolean, name = ''): Draft => ({ key: nextKey--, name, companion, status: 'pendiente', diet: '' });

export function InvitationForm({ invitation, groups, onClose }: { invitation: Invitation | null; groups: string[]; onClose: () => void }) {
  const { act } = useAdmin();
  const [name, setName] = useState(invitation?.name ?? '');
  const [phone, setPhone] = useState(invitation?.phone ?? '');
  const [group, setGroup] = useState(invitation?.group ?? '');
  const [notes, setNotes] = useState(invitation?.notes ?? '');
  const [guests, setGuests] = useState<Draft[]>(invitation?.guests.map((g) => ({ ...g, key: g.id })) ?? [emptyGuest(false)]);
  const [busy, setBusy] = useState(false);

  const patch = (key: number, change: Partial<Draft>) =>
    setGuests((list) => list.map((g) => (g.key === key ? { ...g, ...change } : g)));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      name,
      phone,
      group,
      notes,
      // Si la primera persona se deja en blanco, es quien da nombre a la invitacion.
      guests: guests.map(({ key: _key, ...g }, i) => ({
        ...g,
        name: g.name.trim() || (i === 0 ? name : `Acompañante de ${name}`),
      })),
    };
    const ok = await act(() =>
      invitation ? api('PUT', `/admin/invitations/${invitation.id}`, body) : api('POST', '/admin/invitations', body),
    );
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!confirm(`¿Borrar la invitación de ${invitation!.name}?`)) return;
    if (await act(() => api('DELETE', `/admin/invitations/${invitation!.id}`))) onClose();
  };

  return (
    <Modal title={invitation ? 'Editar invitación' : 'Nueva invitación'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre de la invitación" hint="Persona o familia, como saldrá en el saludo">
            <input className="campo" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="WhatsApp" hint="10 dígitos, o con + y lada de país">
            <input className="campo" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Grupo">
            <input className="campo" list="grupos" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Familia de la novia…" maxLength={60} />
            <datalist id="grupos">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </Field>
          <Field label="Notas privadas">
            <input className="campo" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
          </Field>
        </div>

        <fieldset className="space-y-2">
          <legend className="mb-2 font-medium">Lugares ({guests.length})</legend>
          {guests.map((g, i) => (
            <div key={g.key} className="grid grid-cols-[1fr_auto] gap-2 rounded-2xl bg-nube p-2 sm:grid-cols-[2fr_1fr_1.2fr_auto]">
              <input
                className="campo"
                aria-label="Nombre"
                value={g.name}
                placeholder={i === 0 ? name || 'Nombre' : 'Acompañante (el invitado puede poner su nombre)'}
                onChange={(e) => patch(g.key, { name: e.target.value })}
                maxLength={120}
              />
              <button
                type="button"
                className="btn row-start-1 sm:order-last sm:row-auto"
                aria-label="Quitar"
                disabled={guests.length === 1}
                onClick={() => setGuests((list) => list.filter((x) => x.key !== g.key))}
              >
                ✕
              </button>
              <select className="campo" aria-label="Estado" value={g.status} onChange={(e) => patch(g.key, { status: e.target.value as Status })}>
                {Object.entries(STATUS_LABEL).map(([value, label]) => (
                  <option key={value} value={value}>
                    {label}
                  </option>
                ))}
              </select>
              <input className="campo" aria-label="Alimentación" placeholder="Alergias, menú…" value={g.diet} onChange={(e) => patch(g.key, { diet: e.target.value })} maxLength={200} />
            </div>
          ))}
          <button type="button" className="btn" disabled={guests.length >= 30} onClick={() => setGuests((list) => [...list, emptyGuest(true)])}>
            + Agregar lugar
          </button>
        </fieldset>

        <div className="flex justify-between gap-2">
          {invitation ? (
            <button type="button" className="btn text-no" onClick={remove}>
              Borrar
            </button>
          ) : (
            <span />
          )}
          <button className="btn btn-primario" disabled={busy}>
            Guardar
          </button>
        </div>
      </form>
    </Modal>
  );
}
