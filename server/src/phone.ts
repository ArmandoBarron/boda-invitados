/**
 * Numero en formato internacional sin "+" (lo que pide wa.me), o null si no parece un telefono.
 * Sin lada de pais se asume Mexico (52). El "1" que antes se anteponia a los moviles ya no va.
 */
export function toWhatsApp(raw: string): string | null {
  const international = raw.trim().startsWith('+');
  let d = raw.replace(/\D/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  else if (!international && d.length === 10) d = `52${d}`;
  if (d.length === 13 && d.startsWith('521')) d = `52${d.slice(3)}`;
  if (d.startsWith('52') && d.length !== 12) return null;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

export const waLink = (phone: string, text: string): string | null => {
  const number = toWhatsApp(phone);
  return number ? `https://wa.me/${number}?text=${encodeURIComponent(text)}` : null;
};
