import { useState } from 'react';
import { plural, STATUS_LABEL, type Planned } from '../api';
import { useEvent } from '../EventLayout';
import { Field, Modal } from '../ui';

const FIELDS = [
  { key: 'name', label: 'Nombre *', guess: /nombre|invitado|name/ },
  { key: 'family', label: 'Familia (junta filas en una invitación)', guess: /familia|invitacion/ },
  { key: 'phone', label: 'Teléfono', guess: /tel|cel|whats|phone|numero de/ },
  { key: 'passes', label: 'Pases / lugares', guess: /pase|lugares|boletos|personas|cantidad/ },
  { key: 'group', label: 'Grupo', guess: /grupo|categoria/ },
  { key: 'side', label: 'Parentesco (novio / novia / ambos)', guess: /parentesco|lado|relacion|novio|novia/ },
  { key: 'attending', label: 'Cuántos asisten', guess: /^(asisten|cuantos)/ },
  { key: 'status', label: 'Confirmación', guess: /estado|estatus|confirm|asist/ },
  { key: 'notes', label: 'Notas', guess: /nota|coment|observ/ },
  { key: 'table', label: 'Mesa', guess: /mesa/ },
] as const;

type Mapping = Partial<Record<(typeof FIELDS)[number]['key'], number>>;

function guessMapping(headers: string[]): Mapping {
  const clean = headers.map((h) => h.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase());
  const used = new Set<number>();
  const mapping: Mapping = {};
  // El nombre va al final: "Nombre de familia" debe quedar como familia.
  for (const field of [...FIELDS.slice(1), FIELDS[0]]) {
    const i = clean.findIndex((h, index) => !used.has(index) && field.guess.test(h));
    if (i >= 0) {
      mapping[field.key] = i;
      used.add(i);
    }
  }
  return mapping;
}

export function ImportDialog({ onClose }: { onClose: () => void }) {
  const { call, act } = useEvent();
  const [file, setFile] = useState<{ headers: string[]; rows: string[][] } | null>(null);
  const [mapping, setMapping] = useState<Mapping>({});
  const [preview, setPreview] = useState<Planned[] | null>(null);
  const [skip, setSkip] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const guard = async (work: () => Promise<void>) => {
    setBusy(true);
    setError('');
    try {
      await work();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const upload = (selected: File) =>
    guard(async () => {
      const form = new FormData();
      form.append('file', selected);
      const parsed = await call<{ headers: string[]; rows: string[][] }>('POST', '/import/parse', form);
      setFile(parsed);
      setMapping(guessMapping(parsed.headers));
      setPreview(null);
    });

  const body = () => ({ rows: file!.rows, mapping, skipDuplicates: skip });
  const toCreate = preview?.filter((p) => !(skip && p.duplicate)) ?? [];

  return (
    <Modal title="Importar invitados" onClose={onClose}>
      <div className="space-y-4">
        <Field label="Archivo .xlsx o .csv" hint="En Google Sheets: Archivo → Descargar → Microsoft Excel (.xlsx). Se lee la primera hoja.">
          <input className="campo" type="file" accept=".xlsx,.csv,.tsv,.txt" onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])} />
        </Field>

        {file && (
          <>
            <p className="text-sm text-suave">{file.rows.length} filas. Indica qué columna es cada dato:</p>
            <div className="grid gap-2 sm:grid-cols-2">
              {FIELDS.map((f) => (
                <Field key={f.key} label={f.label}>
                  <select
                    className="campo"
                    value={mapping[f.key] ?? ''}
                    onChange={(e) => {
                      const next = { ...mapping };
                      if (e.target.value === '') delete next[f.key];
                      else next[f.key] = Number(e.target.value);
                      setMapping(next);
                      setPreview(null);
                    }}
                  >
                    <option value="">— No está —</option>
                    {file.headers.map((h, i) => (
                      <option key={i} value={i}>
                        {h}
                      </option>
                    ))}
                  </select>
                </Field>
              ))}
            </div>
            <button
              type="button"
              className="btn"
              disabled={busy || mapping.name === undefined}
              onClick={() => guard(async () => setPreview(await call<Planned[]>('POST', '/import/preview', body())))}
            >
              Ver vista previa
            </button>
          </>
        )}

        {preview && (
          <>
            <div className="max-h-64 overflow-auto rounded-2xl border border-linea">
              <ul className="divide-y divide-linea text-sm">
                {preview.map((p, i) => (
                  <li key={i} className={`p-3 ${skip && p.duplicate ? 'opacity-40' : ''}`}>
                    <strong className="font-medium">{p.name}</strong>
                    <span className="text-suave">
                      {' '}
                      · {p.phone || 'sin teléfono'} · {plural(p.passes, 'lugar', 'lugares')}
                    </span>
                    <div className="text-suave">
                      {[
                        STATUS_LABEL[p.status] + (p.status === 'confirmado' ? `: ${p.attending}` : ''),
                        ...p.tables.map((t) => `${t.name} (${t.count})`),
                      ].join(' · ')}
                    </div>
                    {p.warnings.length > 0 && <div className="text-espera">⚠ {p.warnings.join(' · ')}</div>}
                  </li>
                ))}
              </ul>
            </div>
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={skip} onChange={(e) => setSkip(e.target.checked)} />
              Omitir las que ya existen con el mismo nombre
            </label>
            <button
              type="button"
              className="btn btn-primario w-full"
              disabled={busy || !toCreate.length}
              onClick={() =>
                guard(async () => {
                  if (await act(() => call('POST', '/import/commit', body()))) onClose();
                  else setError('No se pudo importar');
                })
              }
            >
              Importar {toCreate.length} invitaciones ({toCreate.reduce((n, p) => n + p.passes, 0)} lugares)
            </button>
          </>
        )}
        {error && <p role="alert" className="text-no">{error}</p>}
      </div>
    </Modal>
  );
}
