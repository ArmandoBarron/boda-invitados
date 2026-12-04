import { Link } from 'react-router-dom';
import { headcount, plural } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader } from '../ui';

function daysUntil(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const today = new Date();
  return Math.round((Date.UTC(y!, m! - 1, d!) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}

export function Dashboard() {
  const { state, path } = useEvent();
  const { invitations, settings } = state;
  const sum = (values: number[]) => values.reduce((a, b) => a + b, 0);

  const total = sum(invitations.map((i) => i.passes));
  const confirmed = sum(invitations.map((i) => i.attending));
  const pending = sum(invitations.map((i) => (i.status === 'pendiente' ? i.passes : 0)));
  // Incluye los acompanantes que no vendran de quien si asiste.
  const declined = total - confirmed - pending;

  const cards = [
    { label: 'Confirmados', value: confirmed, to: 'invitados?estado=confirmado', color: 'text-si' },
    { label: 'Pendientes', value: pending, to: 'invitados?estado=pendiente', color: 'text-espera' },
    { label: 'No asisten', value: declined, to: 'invitados?estado=no_asiste', color: 'text-no' },
  ];

  const waiting = invitations.filter((i) => i.status === 'pendiente');
  const notSent = waiting.filter((i) => !i.inviteSentAt).length;
  const noAnswer = waiting.filter((i) => i.inviteSentAt).length;
  const unseated = sum(
    invitations.filter((i) => i.status === 'confirmado').map((i) => headcount(i) - sum(i.seats.map((s) => s.count))),
  );

  const todos = [
    notSent > 0 && { text: `${plural(notSent, 'invitación', 'invitaciones')} sin enviar`, to: 'whatsapp' },
    noAnswer > 0 && { text: `${plural(noAnswer, 'invitación enviada', 'invitaciones enviadas')} sin respuesta`, to: 'whatsapp?tipo=recordatorio' },
    unseated > 0 && { text: `${plural(unseated, 'persona confirmada', 'personas confirmadas')} sin mesa`, to: 'mesas' },
  ].filter((t): t is { text: string; to: string } => Boolean(t));

  const subtitle = [
    settings.date && daysUntil(settings.date) >= 0 && `Faltan ${plural(daysUntil(settings.date), 'día', 'días')} para el evento`,
    settings.deadline &&
      (state.rsvpClosed ? 'Las confirmaciones ya cerraron' : `${plural(daysUntil(settings.deadline), 'día', 'días')} para confirmar`),
  ]
    .filter(Boolean)
    .join(' · ');

  if (!invitations.length) {
    return (
      <section className="py-16 text-center">
        <h1 className="titulo">Empecemos con la lista</h1>
        <p className="mx-auto mt-3 mb-8 max-w-md text-suave">Importa tu Excel o agrega invitados a mano.</p>
        <div className="flex flex-wrap justify-center gap-3">
          <Link to={path('invitados?importar=1')} className="btn btn-primario">
            Importar Excel
          </Link>
          <Link to={path('ajustes')} className="btn">
            Datos del evento
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <PageHeader title={`${confirmed} de ${total} confirmados`} subtitle={subtitle} />
      <div className="mb-6 flex h-3 overflow-hidden rounded-full bg-espera-fondo" role="img" aria-label="Avance de confirmaciones">
        <div className="bg-si transition-all" style={{ width: `${(confirmed / total) * 100}%` }} />
        <div className="ml-auto bg-no/60 transition-all" style={{ width: `${(declined / total) * 100}%` }} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.label} to={path(c.to)} className="tarjeta transition hover:-translate-y-1 hover:shadow-lg">
            <span className="text-suave">{c.label}</span>
            <strong className={`block text-6xl font-medium tracking-tight ${c.color}`}>{c.value}</strong>
          </Link>
        ))}
      </div>
      {todos.length > 0 && (
        <section className="mt-8">
          <h2 className="mb-3 text-xl font-medium">Por hacer</h2>
          <ul className="space-y-2">
            {todos.map((t) => (
              <li key={t.to}>
                <Link to={path(t.to)} className="tarjeta flex justify-between py-4 hover:bg-nube">
                  {t.text}
                  <span aria-hidden>→</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
