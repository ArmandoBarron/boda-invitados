import { useEffect, useState, type FormEvent } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { api } from '../api';
import { Particles } from '../Particles';
import { Field } from '../ui';

/** Llegada por el link de acceso: registrarse (o entrar) y quedar como administrador del evento. */
export function Join() {
  const { token } = useParams();
  const navigate = useNavigate();
  const url = `/join/${encodeURIComponent(token!)}`;
  const [info, setInfo] = useState<{ event: string; user: string | null } | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<{ event: string; user: string | null }>('GET', url).then(setInfo, (err: Error) => setError(err.message));
  }, [url]);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = Object.fromEntries(new FormData(e.currentTarget));
    setBusy(true);
    setError('');
    try {
      const { eventId } = await api<{ eventId: number }>('POST', url, form);
      navigate(`/e/${eventId}`, { replace: true });
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <Particles />
      <div className="w-full max-w-sm animate-aparecer text-center">
        {!info ? (
          <p className="text-suave">{error || 'Cargando…'}</p>
        ) : (
          <>
            <p className="text-suave">Te invitaron a administrar</p>
            <h1 className="titulo mb-8">{info.event}</h1>
            <form onSubmit={submit} className="tarjeta space-y-4 bg-white/90 text-left backdrop-blur">
              {info.user ? (
                <p>
                  Entraste como <strong>{info.user}</strong>.
                </p>
              ) : (
                <>
                  <Field label="Tu nombre">
                    <input className="campo" name="name" autoComplete="name" maxLength={80} />
                  </Field>
                  <Field label="Correo">
                    <input className="campo" name="email" type="email" autoComplete="username" required />
                  </Field>
                  <Field label="Contraseña" hint="Cuenta nueva: mínimo 10 caracteres. Si ya tienes cuenta, usa tu contraseña.">
                    <input className="campo" name="password" type="password" autoComplete="new-password" required />
                  </Field>
                </>
              )}
              {error && <p role="alert" className="text-sm text-no">{error}</p>}
              <button className="btn btn-primario w-full" disabled={busy}>
                {info.user ? 'Aceptar' : 'Registrarme'}
              </button>
            </form>
          </>
        )}
      </div>
    </main>
  );
}
