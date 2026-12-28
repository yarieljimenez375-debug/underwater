import crypto from 'node:crypto';
import { sql, json, cookie, getCookies, session, sessionCookie, clearSessionCookie, stateCookie, clearStateCookie, isAdmin, canManageWhitelist, ensureDb, notifyApplicant } from '../lib/server.js';

const DISCORD_API = 'https://discord.com/api/v10';
const FRONT = '/';
function baseUrl(request) {
  const configured = process.env.APP_URL?.replace(/\/$/, '');
  if (configured) return configured;
  return `${request.headers.get('x-forwarded-proto') || 'https'}://${request.headers.get('x-forwarded-host') || request.headers.get('host')}`;
}
function redirect(url, headers = {}) { return new Response(null, { status: 302, headers: { location: url, 'cache-control': 'no-store', ...headers } }); }
function requiredEnv() {
  for (const key of ['DISCORD_CLIENT_ID','DISCORD_CLIENT_SECRET','SESSION_SECRET','DATABASE_URL']) if (!process.env[key]) throw new Error(`Falta configurar ${key} en Vercel.`);
}
async function discordFetch(url, options) {
  const response = await fetch(url, options);
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error_description || data.message || 'Error comunicando con Discord.');
  return data;
}
function validPayload(p) {
  const fields = ['ooc_nombre','ooc_edad','ic_nombre','ic_nacionalidad','ic_edad','ic_sexo','ic_historia','rp_mg','rp_pg','rp_dm_rk','rp_nvl','rp_rde_ck','rp_vdm_bj','rp_cl','rp_medo','rp_bd_zs','rp_situacion'];
  return p && typeof p === 'object' && fields.every(k => typeof p[k] === 'string' && p[k].trim().length > 0 && p[k].length <= 5000)
    && p.ooc_nombre.length <= 100 && p.ic_nombre.length <= 100 && p.ic_historia.length >= 25 && p.ic_historia.length <= 75
    && /^\d{1,3}$/.test(p.ooc_edad) && /^\d{1,3}$/.test(p.ic_edad) && ['Masculino','Femenino'].includes(p.ic_sexo);
}
async function notifyWebhook(item, status) {
  const url = status === 'approved' ? process.env.WEBHOOK_APPROVED : process.env.WEBHOOK_REJECTED;
  if (!url) return;
  const approved = status === 'approved';
  await fetch(url, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({
    content: `<@${item.applicant_id}>`, embeds: [{ title: approved ? '✅ WHITELIST APROBADA' : '❌ WHITELIST DESAPROBADA', color: approved ? 2278750 : 15548997,
      description: approved ? `Tu solicitud de UnderWater RP para **${item.payload.ic_nombre}** fue aprobada.` : `Tu solicitud de UnderWater RP para **${item.payload.ic_nombre}** no fue aprobada.`, timestamp: new Date().toISOString() }]
  }) }).catch(() => {});
}
export default async function handler(request) {
  const url = new URL(request.url);
  const path = url.pathname.replace(/^\/api/, '').replace(/\/$/, '') || '/';
  const method = request.method;
  try {
    if (path === '/auth/discord' && method === 'GET') {
      requiredEnv();
      const state = crypto.randomBytes(24).toString('hex');
      const callback = `${baseUrl(request)}/api/auth/callback`;
      const params = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, response_type: 'code', redirect_uri: callback, scope: 'identify', state });
      return redirect(`https://discord.com/oauth2/authorize?${params}`, { 'set-cookie': stateCookie(state) });
    }
    if (path === '/auth/callback' && method === 'GET') {
      requiredEnv();
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      const saved = getCookies(request).underwater_oauth_state;
      const { unseal } = await import('../lib/server.js');
      const stateData = unseal(saved);
      if (!code || !state || !stateData || stateData.state !== state) return redirect('/?auth=invalid', { 'set-cookie': clearStateCookie() });
      const callback = `${baseUrl(request)}/api/auth/callback`;
      const form = new URLSearchParams({ client_id: process.env.DISCORD_CLIENT_ID, client_secret: process.env.DISCORD_CLIENT_SECRET, grant_type: 'authorization_code', code, redirect_uri: callback });
      const tokens = await discordFetch(`${DISCORD_API}/oauth2/token`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, body: form });
      const user = await discordFetch(`${DISCORD_API}/users/@me`, { headers: { Authorization: `Bearer ${tokens.access_token}` } });
      const safeUser = { id: user.id, username: user.username, global_name: user.global_name || user.username, avatar: user.avatar ? `https://cdn.discordapp.com/avatars/${user.id}/${user.avatar}.png` : null };
      const headers = new Headers({ location: '/?auth=success', 'cache-control': 'no-store' });
      headers.append('set-cookie', sessionCookie(safeUser));
      headers.append('set-cookie', clearStateCookie());
      return new Response(null, { status: 302, headers });
    }
    if (path === '/auth/logout' && method === 'POST') return json({ ok: true }, 200, { 'set-cookie': clearSessionCookie() });
    if (path === '/me' && method === 'GET') {
      const current = session(request);
      if (current) await ensureDb();
      return json({ user: current?.user || null, admin: current ? await canManageWhitelist(current.user) : false, owner: current ? isAdmin(current.user) : false });
    }
    if (path === '/submissions' && method === 'POST') {
      const current = session(request);
      if (!current) return json({ error: 'Inicia sesión con Discord para enviar tu whitelist.' }, 401);
      const payload = await request.json();
      if (!validPayload(payload)) return json({ error: 'Revisa el formulario. Hay campos incompletos o con formato incorrecto.' }, 400);
      await ensureDb();
      const existing = await sql`SELECT id FROM whitelist_submissions WHERE applicant_id = ${current.user.id} AND status = 'pending' LIMIT 1`;
      if (existing.length) return json({ error: 'Ya tienes una solicitud pendiente. Espera la respuesta del equipo.' }, 409);
      const result = await sql`INSERT INTO whitelist_submissions (applicant_id, applicant_username, applicant_avatar, payload) VALUES (${current.user.id}, ${current.user.username}, ${current.user.avatar}, ${JSON.stringify(payload)}::jsonb) RETURNING id, status, created_at`;
      const webhook = process.env.WEBHOOK_SUBMIT;
      if (webhook) await fetch(webhook, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ content: `Nueva whitelist de <@${current.user.id}>`, embeds: [{ title: '📋 Nueva solicitud - UnderWater RP', color: 2450155, fields: [{ name: 'OOC', value: `${payload.ooc_nombre} (${payload.ooc_edad})` }, { name: 'Personaje', value: payload.ic_nombre }, { name: 'Discord', value: `${current.user.username} (${current.user.id})` }], timestamp: new Date().toISOString() }] }) }).catch(() => {});
      return json({ ok: true, submission: result[0] }, 201);
    }
    if (path === '/submissions' && method === 'GET') {
      const current = session(request);
      if (!current || !(await canManageWhitelist(current.user))) return json({ error: 'No autorizado.' }, 403);
      await ensureDb();
      const rows = await sql`SELECT id, applicant_id, applicant_username, applicant_avatar, payload, status, created_at, decided_at, decided_by FROM whitelist_submissions ORDER BY created_at DESC LIMIT 300`;
      return json({ submissions: rows });
    }
    if (path === '/staff' && method === 'GET') {
      const current = session(request);
      if (!current || !isAdmin(current.user)) return json({ error: 'Solo el administrador principal puede gestionar el staff.' }, 403);
      await ensureDb();
      const rows = await sql`SELECT discord_id, display_name, added_by, created_at FROM whitelist_staff ORDER BY created_at DESC`;
      return json({ staff: rows });
    }
    if (path === '/staff' && method === 'POST') {
      const current = session(request);
      if (!current || !isAdmin(current.user)) return json({ error: 'Solo el administrador principal puede agregar staff.' }, 403);
      const body = await request.json();
      const discordId = String(body.discord_id || '').trim();
      const displayName = String(body.display_name || '').trim().slice(0, 80);
      if (!/^\d{17,20}$/.test(discordId)) return json({ error: 'Introduce un ID de Discord válido (17 a 20 números).' }, 400);
      if (isAdmin({ id: discordId })) return json({ error: 'Ese usuario ya es administrador principal.' }, 409);
      await ensureDb();
      await sql`INSERT INTO whitelist_staff (discord_id, display_name, added_by) VALUES (${discordId}, ${displayName}, ${current.user.id}) ON CONFLICT (discord_id) DO UPDATE SET display_name = EXCLUDED.display_name`;
      return json({ ok: true });
    }
    const removeStaff = path.match(/^\/staff\/(\d+)$/);
    if (removeStaff && method === 'DELETE') {
      const current = session(request);
      if (!current || !isAdmin(current.user)) return json({ error: 'Solo el administrador principal puede quitar staff.' }, 403);
      await ensureDb();
      await sql`DELETE FROM whitelist_staff WHERE discord_id = ${removeStaff[1]}`;
      return json({ ok: true });
    }
    const decisionMatch = path.match(/^\/submissions\/(\d+)\/(approve|reject)$/);
    if (decisionMatch && method === 'POST') {
      const current = session(request);
      if (!current || !(await canManageWhitelist(current.user))) return json({ error: 'No autorizado.' }, 403);
      await ensureDb();
      const id = Number(decisionMatch[1]);
      const status = decisionMatch[2] === 'approve' ? 'approved' : 'rejected';
      const rows = await sql`UPDATE whitelist_submissions SET status = ${status}, decided_at = NOW(), decided_by = ${current.user.id} WHERE id = ${id} AND status = 'pending' RETURNING id, applicant_id, applicant_username, payload, status`;
      if (!rows.length) return json({ error: 'Solicitud no encontrada o ya fue revisada.' }, 404);
      const item = rows[0];
      await Promise.allSettled([notifyWebhook(item, status), notifyApplicant(item.applicant_id, status === 'approved', item.payload.ic_nombre)]);
      return json({ ok: true, status });
    }
    return json({ error: 'Ruta no encontrada.' }, 404);
  } catch (error) {
    console.error(error);
    return json({ error: error.message || 'Error interno del servidor.' }, 500);
  }
}
