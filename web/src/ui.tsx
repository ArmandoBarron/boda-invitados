import { useEffect, useRef, type ReactNode } from 'react';
import { SIDE_LABEL, STATUS_LABEL, type Side, type Status } from './api';

export function Modal({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    if (!ref.current?.open) ref.current?.showModal();
  }, []);
  return (
    <dialog
      ref={ref}
      onClose={onClose}
      className="m-auto max-h-[92dvh] w-[min(42rem,calc(100%-1rem))] animate-aparecer rounded-3xl border border-linea p-5 text-tinta backdrop:bg-tinta/30 backdrop:backdrop-blur-sm sm:p-7"
    >
      <div className="mb-5 flex items-start justify-between gap-4">
        <h2 className="text-2xl font-medium tracking-tight">{title}</h2>
        <button type="button" className="btn" onClick={onClose} aria-label="Cerrar">
          ✕
        </button>
      </div>
      {children}
    </dialog>
  );
}

const STATUS_STYLE: Record<Status, string> = {
  pendiente: 'bg-espera-fondo text-espera',
  confirmado: 'bg-si-fondo text-si',
  no_asiste: 'bg-no-fondo text-no',
};

const NEXT: Record<Status, Status> = { pendiente: 'confirmado', confirmado: 'no_asiste', no_asiste: 'pendiente' };

/** Un toque pasa al siguiente estado. */
export function StatusButton({ status, onChange }: { status: Status; onChange: (next: Status) => void }) {
  return (
    <button
      type="button"
      title="Toca para cambiar"
      onClick={() => onChange(NEXT[status])}
      className={`min-h-9 min-w-28 cursor-pointer rounded-full px-3 text-sm font-medium transition active:scale-95 ${STATUS_STYLE[status]}`}
    >
      {STATUS_LABEL[status]}
    </button>
  );
}

export const SIDE_STYLE: Record<Side, string> = {
  '': 'bg-nube text-suave',
  novio: 'bg-novio-fondo text-novio',
  novia: 'bg-novia-fondo text-novia',
  ambos: 'bg-nube text-tinta',
};

/** Etiqueta de parentesco; sin definir no ocupa lugar. */
export function SideBadge({ side }: { side: Side }) {
  if (!side) return null;
  return (
    <span className={`inline-flex items-center rounded-full px-2 py-0.5 text-xs font-medium whitespace-nowrap ${SIDE_STYLE[side]}`}>
      {SIDE_LABEL[side]}
    </span>
  );
}

export function Stepper({
  value,
  min,
  max,
  label,
  onChange,
}: {
  value: number;
  min: number;
  max: number;
  label: string;
  onChange: (next: number) => void;
}) {
  const button = 'size-9 cursor-pointer rounded-full border border-linea bg-white text-lg text-tinta disabled:cursor-default disabled:opacity-35';
  return (
    <span role="group" aria-label={label} className="inline-flex items-center gap-2">
      <button type="button" className={button} aria-label="Menos" disabled={value <= min} onClick={() => onChange(value - 1)}>
        −
      </button>
      <span className="min-w-6 text-center tabular-nums">{value}</span>
      <button type="button" className={button} aria-label="Más" disabled={value >= max} onClick={() => onChange(value + 1)}>
        +
      </button>
    </span>
  );
}

export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  return (
    <header className="mb-8 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="titulo">{title}</h1>
        {subtitle && <p className="mt-2 text-suave">{subtitle}</p>}
      </div>
      {children && <div className="no-imprimir flex flex-wrap gap-2">{children}</div>}
    </header>
  );
}

export const Field = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <label className="block">
    <span className="mb-1 block text-sm text-suave">{label}</span>
    {children}
    {hint && <span className="mt-1 block text-xs text-suave">{hint}</span>}
  </label>
);
