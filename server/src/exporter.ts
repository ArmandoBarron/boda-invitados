import writeXlsxFile from 'write-excel-file/node';
import { headcount, listInvitations, listTables } from './data.js';
import type { Db } from './db.js';

const STATUS = { pendiente: 'Pendiente', confirmado: 'Confirmado', no_asiste: 'No asiste' };
const SIDE = { '': '', novio: 'Novio', novia: 'Novia', ambos: 'Ambos' };

/** Mismas columnas que entiende el importador. */
export function exportXlsx(db: Db, eventId: number): Promise<Buffer> {
  const tables = new Map(listTables(db, eventId).map((t) => [t.id, t.name]));
  const header = ['Nombre', 'Teléfono', 'Pases', 'Grupo', 'Parentesco', 'Confirmación', 'Asisten', 'Mesa', 'Notas'];
  const rows = listInvitations(db, eventId).map((inv) => {
    const whole = inv.seats.length === 1 && inv.seats[0]!.count >= headcount(inv);
    return [
      inv.name,
      inv.phone,
      String(inv.passes),
      inv.group,
      SIDE[inv.side],
      STATUS[inv.status],
      inv.status === 'confirmado' ? String(inv.attending) : '',
      inv.seats.map((s) => (whole ? tables.get(s.tableId) : `${tables.get(s.tableId)} (${s.count})`)).join(', '),
      inv.notes,
    ];
  });
  const data = [
    header.map((value) => ({ value, type: String, fontWeight: 'bold' as const })),
    // Siempre como texto: Excel no debe interpretar nada como formula ni redondear telefonos.
    ...rows.map((r) => r.map((value) => ({ value, type: String }))),
  ];
  return writeXlsxFile(data, { columns: header.map(() => ({ width: 22 })) }).toBuffer();
}
