import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { api, type Settings } from '../api';
import { useEvent } from '../EventLayout';
import { Field, PageHeader } from '../ui';

type TextKey = 'hosts' | 'time' | 'place' | 'mapUrl' | 'date' | 'deadline' | 'rsvpHeading';

export function SettingsPage() {
  const { state, call, act } = useEvent();
  const navigate = useNavigate();
  // Copia local: el refresco automatico no debe pisar lo que se esta escribiendo.
  const [form, setForm] = useState<Settings>(state.settings);
  const [name, setName] = useState(state.event.name);
  const [saved, setSaved] = useState(false);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Las mesas se publican en Mesas y los mensajes se editan en WhatsApp: no se pisan desde aqui.
    const { tablesPublished: _p, inviteTemplate: _i, reminderTemplate: _r, tableTemplate: _t, ...changes } = form;
    setSaved(
      await act(async () => {
        await call('PATCH', '', { name });
        await call('PATCH', '/settings', changes);
      }),
    );
  };

  const remove = async () => {
    const typed = prompt(`Se borrarán invitados, mesas y respuestas.\nPara confirmar escribe: ${state.event.name}`);
    if (typed === null) return;
    try {
      await api('DELETE', `/admin/events/${state.event.id}`, { name: typed });
      navigate('/');
    } catch (err) {
      alert((err as Error).message);
    }
  };

  const text = (key: TextKey, label: string, type = 'text', hint?: string) => (
    <Field label={label} hint={hint}>
      <input className="campo" type={type} value={form[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );

  return (
    <>
      <PageHeader title="Ajustes" />
      <form onSubmit={submit} className="space-y-6">
        <section className="tarjeta grid gap-3 sm:grid-cols-2">
          <Field label="Nombre del evento">
            <input className="campo" value={name} onChange={(e) => (setName(e.target.value), setSaved(false))} required maxLength={120} />
          </Field>
          {text('hosts', 'Anfitriones', 'text', 'Ej. Ana y Luis')}
          {text('date', 'Fecha', 'date')}
          {text('time', 'Hora', 'text', 'Ej. 6:00 p. m.')}
          {text('place', 'Lugar')}
          {text('mapUrl', 'Enlace del mapa', 'url')}
          {text('deadline', 'Fecha límite para confirmar', 'date')}
          <Field label="Lugares por mesa nueva">
            <input className="campo" type="number" min={1} max={50} value={form.tableCapacity} onChange={(e) => set('tableCapacity', Number(e.target.value))} />
          </Field>
        </section>

        <section className="tarjeta space-y-3">
          <div>
            <h2 className="text-xl font-medium">Página de confirmación</h2>
            <p className="text-sm text-suave">Lo que ve cada invitado al abrir su link. El texto admite variables como {'{nombre}'} o {'{pases}'}.</p>
          </div>
          {text('rsvpHeading', 'Encabezado', 'text', 'Ej. Nos casamos')}
          <Field label="Mensaje para el invitado">
            <textarea className="campo" rows={3} maxLength={600} value={form.rsvpMessage} onChange={(e) => set('rsvpMessage', e.target.value)} />
          </Field>
        </section>

        <div className="flex items-center gap-3">
          <button className="btn btn-primario">Guardar</button>
          {saved && <span role="status" className="text-si">Guardado ✓</span>}
        </div>
      </form>

      {state.event.role === 'dueno' && (
        <button type="button" className="mt-12 cursor-pointer text-sm text-no underline" onClick={remove}>
          Borrar este evento
        </button>
      )}
    </>
  );
}
