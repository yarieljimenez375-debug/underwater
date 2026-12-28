# UnderWater RP — Whitelist con Discord OAuth y Staff

Proyecto para Vercel con API serverless, Discord OAuth2 y PostgreSQL en Neon.

## Funciones
- Login de jugadores mediante Discord OAuth2 (`identify`).
- Solicitudes persistentes en PostgreSQL.
- Panel privado para administrador principal y staff.
- El administrador principal puede agregar y quitar staff por ID de Discord.
- El staff puede revisar, aprobar y rechazar solicitudes; no puede administrar otros miembros.
- Notificaciones mediante los webhooks configurados en Vercel y DM opcional con bot.

## Discord OAuth2
En Discord Developer Portal → OAuth2 → Redirects registra exactamente:
`https://TU-DOMINIO.vercel.app/api/auth/callback`

## Variables de Vercel (Project → Settings → Environment Variables)
- `APP_URL`: dominio público de UnderWater RP.
- `DISCORD_CLIENT_ID`: Client ID de tu aplicación.
- `DISCORD_CLIENT_SECRET`: Client Secret guardado solo en Vercel.
- `SESSION_SECRET`: cadena aleatoria de al menos 32 caracteres.
- `DATABASE_URL`: conexión PostgreSQL de Neon.
- `ADMIN_DISCORD_IDS`: `1367616344303992882` (administrador principal).
- `WEBHOOK_SUBMIT`: webhook opcional para avisar de nuevas solicitudes.
- `WEBHOOK_APPROVED`: webhook del canal donde se anuncian las whitelists aprobadas.
- `WEBHOOK_REJECTED`: webhook del canal donde se anuncian las whitelists rechazadas.

### Configurar los dos webhooks de decisión
En Vercel → Project → Settings → Environment Variables crea:
1. `WEBHOOK_APPROVED` y pega la URL del webhook de **aprobadas** que proporcionaste.
2. `WEBHOOK_REJECTED` y pega la URL del webhook de **rechazadas** que proporcionaste.

No pegues estas URLs en `index.html`, GitHub ni en archivos públicos. Después de guardar las variables, vuelve a desplegar el proyecto (Deployments → Redeploy). El servidor las consulta cuando un staff pulsa Aprobar o Rechazar.
- `DISCORD_BOT_TOKEN`: opcional, para mensajes privados mediante bot.

No coloques Client Secret, tokens ni URLs privadas de webhooks en `index.html`. Si el Client Secret se compartió en un chat, regenéralo en Discord Developer Portal y actualiza el valor en Vercel.

## Base de datos
Crea una base PostgreSQL en https://neon.tech/ y coloca su connection string en `DATABASE_URL`. Las tablas `whitelist_submissions` y `whitelist_staff` se crean automáticamente.

## Despliegue
1. Sube el contenido de esta carpeta a un repositorio privado de GitHub.
2. Importa el repositorio en https://vercel.com/new.
3. Usa Framework Preset `Other`; deja Build Command y Output Directory vacíos; Install Command `npm install`.
4. Configura las variables de entorno y despliega.
5. Verifica que el Redirect URI de Discord coincida exactamente con el dominio final.

## Gestión del staff
Inicia sesión con el Discord ID principal `1367616344303992882`. En el panel aparecerá **Gestión de Staff**. Introduce el ID numérico de Discord y, opcionalmente, un nombre/cargo. El miembro deberá iniciar sesión con esa misma cuenta para entrar al panel.
