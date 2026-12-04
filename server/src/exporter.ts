import writeXlsxFile from 'write-excel-file/node';
import { listInvitations, listTables } from './data.js';
import type { Db } from './db.js';

const STATUS = { pendiente: 'Pendiente', confirmado: 'Confirmado', no_asiste: 'No asiste' };

/** Mismas columnas que entiende el importador. */
export function exportXlsx(db: Db): Promise<Buffer> {
  const tables = new Map(listTables(db).map((t) => [t.id, t.name]));
  const header = ['Nombre', 'Familia', 'Teléfono', 'Grupo', 'Estado', 'Alimentación', 'Mesa', 'Notas'];
  const rows = listInvitations(db).flatMap((inv) =>
    inv.guests.map((g) => [
      g.name,
      inv.name,
      inv.phone,
      inv.group,
      STATUS[g.status],
      g.diet,
      g.tableId === null ? '' : (tables.get(g.tableId) ?? ''),
      inv.notes,
    ]),
  );
  const data = [
    header.map((value) => ({ value, type: String, fontWeight: 'bold' as const })),
    // Siempre como texto: Excel no debe interpretar nada como formula ni redondear telefonos.
    ...rows.map((r) => r.map((value) => ({ value, type: String }))),
  ];
  return writeXlsxFile(data, { columns: header.map(() => ({ width: 22 })) }).toBuffer();
}
