# Invitaciones de eventos

Lista de invitados por evento, confirmaciones por WhatsApp (con página personal para responder) y acomodo en mesas.

## Probarla en tu compu

1. Copia `.env.example` como `.env` y pon al menos `ADMIN_EMAIL` y `ADMIN_PASSWORD`.
2. `docker compose up -d --build`
3. Abre http://localhost:3200

## Cómo se usa

1. **Mis eventos**: crea un evento o entra a uno.
2. **Ajustes**: nombre, anfitriones, fecha, lugar, fecha límite y lo que dice la página de confirmación.
3. **Invitados**: cada invitación es un grupo con sus pases. Impórtalos de Excel (.xlsx) o CSV: una fila por invitación con una columna de pases, o una fila por persona con una columna "Familia". La vista **Tabla** funciona como una hoja de cálculo: ordena con los encabezados, edita nombre, teléfono, grupo, pases, estado, asistentes y mesa directo en la fila, y marca varias casillas para cambiar su estado o grupo, o borrarlas, de una vez. Marca de qué lado viene cada invitación (**Parentesco**: novio, novia o ambos) para filtrar y para ver estadísticas en el Resumen; también se importa y exporta. En el celular cada fila es una tarjeta compacta y los filtros se pliegan en un botón.
4. **WhatsApp**: edita los textos con variables (`{nombre}`, `{pases}`, `{link}`…). "Abrir en WhatsApp" abre el chat con el mensaje listo; tú das Enviar.
5. **Mesas**: cada ficha es un grupo que se mueve junto; para separarlo, tócala y elige cuántos mover. En la vista **Plano** arrastra cada mesa desde su asa (⠿) para acomodarla como en el salón; "Ordenar en cuadrícula" la regresa al orden automático. Cada mesa dice si es mayoritariamente del novio, de la novia o mixta (más del 60 % de un lado). En **Editar** puedes dejar una nota privada (solo la ve el equipo, nunca el invitado) y **bloquear** la mesa: nadie entra ni sale, y no se puede renombrar, cambiar ni borrar hasta desbloquearla. Al terminar, **Publicar mesas** y avisa por WhatsApp.
6. **Equipo**: genera un link de un solo uso para que otra persona se registre y administre el evento. Cada persona entra con su cuenta y trabajan **en vivo**: los datos y las estadísticas se actualizan solos en cerca de un segundo, arriba se ven los avatares de quien está conectado (y en qué pantalla), una etiqueta marca el invitado o la mesa que la otra persona está editando, sus fichas elegidas en Mesas se ven con su color, y un aviso corto dice qué cambió ("Ana movió a Familia Ruiz a Mesa 2"). Si alguien edita el mismo dato al mismo tiempo, gana el último en guardar, pero lo que estás escribiendo nunca se borra por un cambio ajeno. Si se corta la conexión en vivo, aparece "Sin conexión en vivo", se reconecta sola y mientras tanto todo se refresca cada 30 segundos.

La cuenta de `.env` es la primera; las demás solo se crean con esos links.

## Publicarla (servidor casero)

Los links solo funcionan para tus invitados si la app está publicada.

1. En Cloudflare Zero Trust crea un túnel, agrega el hostname (p. ej. `boda.tudominio.com`) apuntando a `http://app:3000` y copia su token.
2. En el `.env` del servidor: `PUBLIC_URL`, `COOKIE_SECURE=true`, `CLOUDFLARE_TUNNEL_TOKEN` y tu cuenta.
3. `docker compose --profile tunnel up -d --build`

Deploy automático (opcional): registra un runner self-hosted con la etiqueta `boda`, crea el environment `produccion` con sus variables y secretos (ver `.github/workflows/deploy.yml`) y publica con `git push origin main:produccion`.

## Datos y respaldos

Todo está en `boda.db` dentro del volumen `boda-data`. Se guarda una copia diaria en `backups/` (últimas 30), en el mismo disco: de vez en cuando usa **Exportar** y guarda el Excel en otro lado.

Para restaurar: detén la app, copia `backups/boda-AAAA-MM-DD.db` sobre `boda.db`, borra `boda.db-wal` y `boda.db-shm`, y arranca de nuevo.

La contraseña de una cuenta no cambia al editar `.env` después de creada: se cambia en **Mis eventos → Cambiar contraseña**.

Al actualizar desde la primera versión, los datos pasan solos al evento "Mi boda" (copia previa en `backups/antes-v2.db`).

## Desarrollo

Node 24 o más nuevo. En `server/`: `npm ci`, `npm run dev`, `npm test`. En `web/`: `npm ci`, `npm run dev` (http://localhost:5173).
