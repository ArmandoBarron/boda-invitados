import type { Peer } from './api';

/** Un color estable por persona. Sin azul ni rosa: esos ya significan novio y novia. */
const COLORS = ['#0f766e', '#c2410c', '#6d28d9', '#4d7c0f', '#a16207', '#0e7490'];
export const peerColor = (userId: number) => COLORS[Math.abs(userId) % COLORS.length]!;

const VIEW_LABEL: Record<string, string> = {
  resumen: 'Resumen',
  invitados: 'Invitados',
  whatsapp: 'WhatsApp',
  mesas: 'Mesas',
  ajustes: 'Ajustes',
  equipo: 'Equipo',
};
export const viewLabel = (view: string) => VIEW_LABEL[view] ?? '';

/** Quienes estan conectados, una vez por persona aunque tengan varias pestanas. */
export function PeerAvatars({ peers }: { peers: Peer[] }) {
  const people = [...new Map(peers.map((p) => [p.user.id, p])).values()];
  if (!people.length) return null;
  return (
    <ul className="no-imprimir flex items-center -space-x-1.5" aria-label="Conectados ahora">
      {people.map((p) => {
        const where = viewLabel(p.view);
        const label = where ? `${p.user.name} · en ${where}` : p.user.name;
        return (
          <li
            key={p.user.id}
            title={label}
            aria-label={label}
            className="grid size-8 place-items-center rounded-full border-2 border-white text-sm font-medium text-white"
            style={{ backgroundColor: peerColor(p.user.id) }}
          >
            {p.user.name.charAt(0).toUpperCase()}
          </li>
        );
      })}
    </ul>
  );
}

/** Etiqueta con el nombre de quien esta haciendo algo ahi ("Ana edita"). */
export function PeerTag({ peers, verb }: { peers: Peer[]; verb: string }) {
  const people = [...new Map(peers.map((p) => [p.user.id, p])).values()];
  if (!people.length) return null;
  return (
    <>
      {people.map((p) => (
        <span
          key={p.user.id}
          className="no-imprimir inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap text-white"
          style={{ backgroundColor: peerColor(p.user.id) }}
        >
          {p.user.name} {verb}
        </span>
      ))}
    </>
  );
}
