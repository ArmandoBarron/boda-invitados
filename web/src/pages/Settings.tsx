import { useState, type FormEvent } from 'react';
import { useAdmin } from '../AdminLayout';
import { api, type Settings } from '../api';
import { Field, PageHeader } from '../ui';

const TEMPLATES = [
  ['inviteTemplate', 'Invitación'],
  ['reminderTemplate', 'Recordatorio'],
  ['tableTemplate', 'Mesa asignada'],
] as const;

export function SettingsPage() {
  const { state, act } = useAdmin();
  // Copia local: el refresco automatico no debe pisar lo que se esta escribiendo.
  const [form, setForm] = useState<Settings>(state.settings);
  const [saved, setSaved] = useState(false);

  const set = <K extends keyof Settings>(key: K, value: Settings[K]) => {
    setForm((f) => ({ ...f, [key]: value }));
    setSaved(false);
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // "Mesas publicadas" se maneja en Mesas.
    const { tablesPublished: _ignored, ...changes } = form;
    setSaved(await act(() => api('PATCH', '/admin/settings', changes)));
  };

  const text = (key: 'couple' | 'time' | 'place' | 'mapUrl' | 'date' | 'deadline', label: string, type = 'text', hint?: string) => (
    <Field label={label} hint={hint}>
      <input className="campo" type={type} value={form[key]} onChange={(e) => set(key, e.target.value)} />
    </Field>
  );

  return (
    <>
      <PageHeader title="Ajustes" />
      <form onSubmit={submit} className="space-y-6">
        <section className="tarjeta grid gap-3 sm:grid-cols-2">
          {text('couple', 'Novios', 'text', 'Ej. Ana y Luis')}
          {text('place', 'Lugar')}
          {text('date', 'Fecha de la boda', 'date')}
          {text('time', 'Hora', 'text', 'Ej. 6:00 p. m.')}
          {text('mapUrl', 'Enlace del mapa', 'url')}
          {text('deadline', 'Fecha límite para confirmar', 'date')}
          <Field label="Lugares por mesa nueva">
            <input className="campo" type="number" min={1} max={50} value={form.tableCapacity} onChange={(e) => set('tableCapacity', Number(e.target.value))} />
          </Field>
        </section>

        <section className="tarjeta space-y-4">
          <div>
            <h2 className="text-xl font-medium">Mensajes de WhatsApp</h2>
            <p className="text-sm text-suave">
              Se reemplazan: {'{nombre} {novios} {pases} {fecha} {hora} {lugar} {limite} {mesa} {link}'}
            </p>
          </div>
          {TEMPLATES.map(([key, label]) => (
            <Field key={key} label={label}>
              <textarea className="campo" rows={6} value={form[key]} onChange={(e) => set(key, e.target.value)} required maxLength={1500} />
            </Field>
          ))}
        </section>

        <div className="flex items-center gap-3">
          <button className="btn btn-primario">Guardar</button>
          {saved && <span role="status" className="text-si">Guardado ✓</span>}
        </div>
      </form>
    </>
  );
}
