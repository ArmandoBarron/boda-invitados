# Invitaciones de boda

Lista de invitados, confirmaciones por WhatsApp (con página personal para responder) y acomodo en mesas.

## Probarla en tu compu

1. Copia `.env.example` como `.env` y pon al menos `ADMIN_EMAIL` y `ADMIN_PASSWORD`.
2. `docker compose up -d --build`
3. Abre http://localhost:3200

## Cómo se usa

1. **Ajustes**: novios, fecha, lugar, fecha límite y los textos de los mensajes.
2. **Invitados → Importar**: tu Excel (.xlsx) o CSV. Una fila por persona (con una columna "Familia" para agruparlas) o una fila por familia con una columna de pases.
3. **WhatsApp**: "Abrir en WhatsApp" abre el chat con el mensaje listo; tú das Enviar. Cada invitado confirma en su link.
4. **Mesas**: crea las mesas y arrastra a la gente. Al terminar, **Publicar mesas** y avisa desde WhatsApp.

## Publicarla (servidor casero)

Los links solo funcionan para tus invitados si la app está publicada.

1. En Cloudflare Zero Trust crea un túnel, agrega el hostname (p. ej. `boda.tudominio.com`) apuntando a `http://app:3000` y copia su token.
2. En el `.env` del servidor: `PUBLIC_URL`, `COOKIE_SECURE=true`, `CLOUDFLARE_TUNNEL_TOKEN` y las cuentas.
3. `docker compose --profile tunnel up -d --build`

Deploy automático (opcional): registra un runner self-hosted con la etiqueta `boda`, crea el environment `produccion` con sus variables y secretos (ver `.github/workflows/deploy.yml`) y publica con `git push origin main:produccion`.

## Datos y respaldos

Todo está en `boda.db` dentro del volumen `boda-data`. Se guarda una copia diaria en `backups/` (últimas 30), en el mismo disco: de vez en cuando usa **Exportar** y guarda el Excel en otro lado.

Para restaurar: detén la app, copia `backups/boda-AAAA-MM-DD.db` sobre `boda.db`, borra `boda.db-wal` y `boda.db-shm`, y arranca de nuevo.

La contraseña de una cuenta no cambia al editar `.env` después de creada.

## Desarrollo

Node 24 o más nuevo. En `server/`: `npm ci`, `npm run dev`, `npm test`. En `web/`: `npm ci`, `npm run dev` (http://localhost:5173).
