import { useState, type FormEvent } from 'react';
import { SIDE_LABEL, SIDES, STATUS_LABEL, type Invitation, type Side, type Status } from '../api';
import { useEvent } from '../EventLayout';
import { Field, Modal } from '../ui';

export function InvitationForm({ invitation, groups, onClose }: { invitation: Invitation | null; groups: string[]; onClose: () => void }) {
  const { call, act } = useEvent();
  const [name, setName] = useState(invitation?.name ?? '');
  const [phone, setPhone] = useState(invitation?.phone ?? '');
  const [group, setGroup] = useState(invitation?.group ?? '');
  const [side, setSide] = useState<Side>(invitation?.side ?? '');
  const [notes, setNotes] = useState(invitation?.notes ?? '');
  const [passes, setPasses] = useState(invitation?.passes ?? 1);
  const [status, setStatus] = useState<Status>(invitation?.status ?? 'pendiente');
  const [attending, setAttending] = useState(invitation?.attending || invitation?.passes || 1);
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    const body = {
      name,
      phone,
      group,
      side,
      notes,
      passes,
      status,
      attending: status === 'confirmado' ? Math.min(attending, passes) : undefined,
    };
    const ok = await act(() => (invitation ? call('PUT', `/invitations/${invitation.id}`, body) : call('POST', '/invitations', body)));
    setBusy(false);
    if (ok) onClose();
  };

  const remove = async () => {
    if (!confirm(`¿Borrar la invitación de ${invitation!.name}?`)) return;
    if (await act(() => call('DELETE', `/invitations/${invitation!.id}`))) onClose();
  };

  return (
    <Modal title={invitation ? 'Editar invitación' : 'Nueva invitación'} onClose={onClose}>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Nombre" hint="Persona o familia, como saldrá en el saludo">
            <input className="campo" value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} />
          </Field>
          <Field label="WhatsApp" hint="10 dígitos, o con + y lada de país">
            <input className="campo" type="tel" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={40} />
          </Field>
          <Field label="Pases" hint="Lugares en total, contando a quien invitas">
            <input className="campo" type="number" min={1} max={30} value={passes} onChange={(e) => setPasses(Number(e.target.value))} required />
          </Field>
          <Field label="Grupo">
            <input className="campo" list="grupos" value={group} onChange={(e) => setGroup(e.target.value)} placeholder="Familia, amigos…" maxLength={60} />
            <datalist id="grupos">
              {groups.map((g) => (
                <option key={g} value={g} />
              ))}
            </datalist>
          </Field>
          <Field label="Parentesco" hint="De qué lado viene: sirve para filtrar y para las estadísticas">
            <select className="campo" value={side} onChange={(e) => setSide(e.target.value as Side)}>
              {[...SIDES].reverse().map((s) => (
                <option key={s} value={s}>
                  {SIDE_LABEL[s]}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Confirmación">
            <select className="campo" value={status} onChange={(e) => setStatus(e.target.value as Status)}>
              {Object.entries(STATUS_LABEL).map(([value, label]) => (
                <option key={value} value={value}>
                  {label}
                </option>
              ))}
            </select>
          </Field>
          {status === 'confirmado' && (
            <Field label="Cuántos asisten">
              <input className="campo" type="number" min={1} max={passes} value={Math.min(attending, passes)} onChange={(e) => setAttending(Number(e.target.value))} required />
            </Field>
          )}
        </div>
        <Field label="Notas privadas">
          <input className="campo" value={notes} onChange={(e) => setNotes(e.target.value)} maxLength={500} />
        </Field>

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
