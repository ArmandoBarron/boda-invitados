import { useState, type FormEvent } from 'react';
import { api } from '../api';
import { Particles } from '../Particles';
import { Field } from '../ui';

export function Login({ onDone }: { onDone: () => Promise<void> }) {
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setBusy(true);
    setError('');
    try {
      await api('POST', '/auth/login', { email: form.get('email'), password: form.get('password') });
      await onDone();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="grid min-h-dvh place-items-center p-6">
      <Particles />
      <div className="w-full max-w-sm animate-aparecer text-center">
        <h1 className="titulo">Nuestra boda</h1>
        <p className="mt-3 mb-8 text-suave">Invitados, confirmaciones y mesas.</p>
        <form onSubmit={submit} className="tarjeta space-y-4 bg-white/90 text-left backdrop-blur">
          <Field label="Correo">
            <input className="campo" name="email" type="email" autoComplete="username" required />
          </Field>
          <Field label="Contraseña">
            <input className="campo" name="password" type="password" autoComplete="current-password" required />
          </Field>
          {error && <p role="alert" className="text-sm text-no">{error}</p>}
          <button className="btn btn-primario w-full" disabled={busy}>
            Entrar
          </button>
        </form>
      </div>
    </main>
  );
}
