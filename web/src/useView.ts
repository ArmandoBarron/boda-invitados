import { useCallback } from 'react';
import { useSearchParams } from 'react-router-dom';

const read = (key: string) => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

const write = (key: string, value: string) => {
  try {
    localStorage.setItem(key, value);
  } catch {
    // Sin almacenamiento: la vista solo dura mientras la URL la conserve.
  }
};

/** Vista elegida (?vista=): la URL manda, luego lo ultimo que se uso en este navegador, luego el valor por defecto. */
export function useView<T extends string>(storageKey: string, options: readonly T[], fallback: () => T): [T, (view: T) => void] {
  const [params, setParams] = useSearchParams();
  const fromUrl = params.get('vista');
  const stored = read(storageKey);
  const view = options.find((o) => o === fromUrl) ?? options.find((o) => o === stored) ?? fallback();

  const choose = useCallback(
    (next: T) => {
      write(storageKey, next);
      setParams(
        (current) => {
          const copy = new URLSearchParams(current);
          copy.set('vista', next);
          return copy;
        },
        { replace: true },
      );
    },
    [storageKey, setParams],
  );

  return [view, choose];
}

/** True en pantallas de tableta o mas grandes. */
export const isWide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 768px)').matches;
