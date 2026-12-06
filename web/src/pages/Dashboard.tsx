import { Link } from 'react-router-dom';
import { headcount, plural, SIDE_LABEL, sideStats, type Side } from '../api';
import { useEvent } from '../EventLayout';
import { PageHeader, SIDE_STYLE } from '../ui';

const SIDE_LINK: Record<Side, string> = { novio: 'novio', novia: 'novia', ambos: 'ambos', '': 'ninguno' };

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

  const bySide = sideStats(invitations);
  const sides = (['novio', 'novia', 'ambos', ''] as const).filter((s) => bySide[s].invitations > 0);
  const anySide = sides.some((s) => s !== '');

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
            <strong key={c.value} className={`block animate-aparecer text-6xl font-medium tracking-tight ${c.color}`}>
              {c.value}
            </strong>
          </Link>
        ))}
      </div>
      <section className="mt-8" aria-labelledby="por-parentesco">
        <h2 id="por-parentesco" className="mb-3 text-xl font-medium">
          Por parentesco
        </h2>
        {anySide ? (
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            {sides.map((s) => {
              const st = bySide[s];
              return (
                <Link key={s} to={path(`invitados?parentesco=${SIDE_LINK[s]}`)} className="tarjeta transition hover:-translate-y-1 hover:shadow-lg">
                  <span className={`inline-flex rounded-full px-2.5 py-0.5 text-sm font-medium ${SIDE_STYLE[s]}`}>{SIDE_LABEL[s]}</span>
                  <strong key={st.places} className="mt-2 block animate-aparecer text-4xl font-medium tracking-tight">
                    {st.places}
                  </strong>
                  <span className="text-sm text-suave">
                    {plural(st.places, 'lugar', 'lugares')} en {plural(st.invitations, 'invitación', 'invitaciones')}
                  </span>
                  <div className="mt-3 flex h-2 overflow-hidden rounded-full bg-nube" role="img" aria-label={`${st.confirmed} confirmados, ${st.pending} pendientes, ${st.declined} no asisten`}>
                    <div className="bg-si" style={{ width: `${(st.confirmed / st.places) * 100}%` }} />
                    <div className="bg-espera/40" style={{ width: `${(st.pending / st.places) * 100}%` }} />
                    <div className="bg-no/60" style={{ width: `${(st.declined / st.places) * 100}%` }} />
                  </div>
                  <p className="mt-2 flex flex-wrap gap-x-3 text-sm">
                    <span className="text-si">{st.confirmed} confirmados</span>
                    <span className="text-espera">{st.pending} pendientes</span>
                    <span className="text-no">{st.declined} no asisten</span>
                  </p>
                </Link>
              );
            })}
          </div>
        ) : (
          <Link to={path('invitados')} className="tarjeta flex justify-between py-4 hover:bg-nube">
            Define de qué lado es cada invitación (novio, novia o ambos) para ver estas estadísticas
            <span aria-hidden>→</span>
          </Link>
        )}
      </section>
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
