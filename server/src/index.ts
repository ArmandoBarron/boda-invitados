import { buildApp } from './app.js';
import { backup } from './backup.js';

const { app, db, config } = await buildApp();

if (config.admins.length === 0) {
  console.warn('Sin ADMIN_EMAIL/ADMIN_PASSWORD: si la base es nueva, nadie podrá iniciar sesión.');
}

const runBackup = () => {
  try {
    backup(db, config.dataDir);
  } catch (err) {
    console.error('No se pudo respaldar:', err);
  }
};
runBackup();
setInterval(runBackup, 3600 * 1000).unref();

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => void app.close().then(() => process.exit(0)));
}

await app.listen({ port: config.port, host: '0.0.0.0' });
console.log(`Servidor en http://localhost:${config.port}`);
