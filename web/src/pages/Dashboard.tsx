import { Link } from 'react-router-dom';
import { useAdmin } from '../AdminLayout';
import { PageHeader } from '../ui';

function daysUntil(iso: string) {
  const [y, m, d] = iso.split('-').map(Number);
  const today = new Date();
  return Math.round((Date.UTC(y!, m! - 1, d!) - Date.UTC(today.getFullYear(), today.getMonth(), today.getDate())) / 86_400_000);
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

export function Dashboard() {
  const { state } = useAdmin();
  const { invitations, settings } = state;
  const guests = invitations.flatMap((i) => i.guests);
  const count = (status: string) => guests.filter((g) => g.status === status).length;
  const confirmed = count('confirmado');

  const cards = [
    { label: 'Confirmados', value: confirmed, to: '/invitados?estado=confirmado', color: 'text-si' },
    { label: 'Pendientes', value: count('pendiente'), to: '/invitados?estado=pendiente', color: 'text-espera' },
    { label: 'No asisten', value: count('no_asiste'), to: '/invitados?estado=no_asiste', color: 'text-no' },
  ];

  const pendingInvitations = invitations.filter((i) => i.guests.some((g) => g.status === 'pendiente'));
  const notSent = pendingInvitations.filter((i) => !i.inviteSentAt).length;
  const noAnswer = pendingInvitations.filter((i) => i.inviteSentAt).length;
  const unseated = guests.filter((g) => g.status === 'confirmado' && g.tableId === null).length;

  const todos = [
    notSent > 0 && { text: `${plural(notSent, 'invitación', 'invitaciones')} sin enviar`, to: '/whatsapp' },
    noAnswer > 0 && { text: `${plural(noAnswer, 'invitación enviada', 'invitaciones enviadas')} sin respuesta`, to: '/whatsapp?tipo=recordatorio' },
    unseated > 0 && { text: `${plural(unseated, 'persona confirmada', 'personas confirmadas')} sin mesa`, to: '/mesas' },
  ].filter((t): t is { text: string; to: string } => Boolean(t));

  const subtitle = [
    settings.date && daysUntil(settings.date) >= 0 && `Faltan ${plural(daysUntil(settings.date), 'día', 'días')} para la boda`,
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
          <Link to="/invitados?importar=1" className="btn btn-primario">
            Importar Excel
          </Link>
          <Link to="/ajustes" className="btn">
            Datos de la boda
          </Link>
        </div>
      </section>
    );
  }

  return (
    <>
      <PageHeader title={`${confirmed} de ${guests.length} confirmados`} subtitle={subtitle} />
      <div className="mb-6 flex h-3 overflow-hidden rounded-full bg-espera-fondo" role="img" aria-label="Avance de confirmaciones">
        <div className="bg-si transition-all" style={{ width: `${(confirmed / guests.length) * 100}%` }} />
        <div className="ml-auto bg-no/60 transition-all" style={{ width: `${(count('no_asiste') / guests.length) * 100}%` }} />
      </div>
      <div className="grid gap-4 sm:grid-cols-3">
        {cards.map((c) => (
          <Link key={c.label} to={c.to} className="tarjeta transition hover:-translate-y-1 hover:shadow-lg">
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
                <Link to={t.to} className="tarjeta flex justify-between py-4 hover:bg-nube">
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
