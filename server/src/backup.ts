import { existsSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Db } from './db.js';

const KEEP = 30;

/** Una copia consistente por dia en DATA_DIR/backups; se conservan las ultimas 30. */
export function backup(db: Db, dataDir: string, at = new Date()): void {
  const dir = join(dataDir, 'backups');
  mkdirSync(dir, { recursive: true });
  const file = join(dir, `boda-${at.toISOString().slice(0, 10)}.db`);
  if (!existsSync(file)) db.prepare('VACUUM INTO ?').run(file);
  const old = readdirSync(dir)
    .filter((f) => /^boda-\d{4}-\d{2}-\d{2}\.db$/.test(f))
    .sort()
    .slice(0, -KEEP);
  for (const f of old) rmSync(join(dir, f));
}
