import crypto from 'node:crypto';
import { neon } from '@neondatabase/serverless';

export const sql = process.env.DATABASE_URL ? neon(process.env.DATABASE_URL) : null;
const COOKIE = 'underwater_session';
const STATE_COOKIE = 'underwater_oauth_state';
const isProd = process.env.NODE_ENV === 'production' || Boolean(process.env.VERCEL);

export function json(data, status = 200, headers = {}) {
  return new Response(JSON.stringify(data), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers } });
}
export function cookie(name, value, maxAge) {
  return `${name}=${value}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${maxAge}${isProd ? '; Secure' : ''}`;
}
function secret() {
  const value = process.env.SESSION_SECRET;
  if (!value || value.length < 32) throw new Error('SESSION_SECRET debe tener al menos 32 caracteres.');
  return value;
}
function sign(value) {
  return crypto.createHmac('sha256', secret()).update(value).digest('base64url');
}
export function seal(value) {
  const body = Buffer.from(JSON.stringify(value)).toString('base64url');
  return `${body}.${sign(body)}`;
}
export function unseal(value) {
  if (!value || !value.includes('.')) return null;
  const [body, signature] = value.split('.');
  const expected = sign(body);
  const a = Buffer.from(signature || '');
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
  try {
    const data = JSON.parse(Buffer.from(body, 'base64url').toString());
    if (!data.exp || data.exp < Date.now()) return null;
    return data;
  } catch { return null; }
}
export function getCookies(request) {
  return Object.fromEntries((request.headers.get('cookie') || '').split(';').map(x => x.trim()).filter(Boolean).map(x => { const i = x.indexOf('='); return [x.slice(0, i), x.slice(i + 1)]; }));
}
export function session(request) {
  return unseal(getCookies(request)[COOKIE]);
}
export function sessionCookie(user) {
  return cookie(COOKIE, seal({ user, exp: Date.now() + 7 * 864e5 }), 7 * 86400);
}
export function clearSessionCookie() { return cookie(COOKIE, '', 0); }
export function stateCookie(state) { return cookie(STATE_COOKIE, seal({ state, exp: Date.now() + 10 * 60 * 1000 }), 600); }
export function clearStateCookie() { return cookie(STATE_COOKIE, '', 0); }
export function isAdmin(user) {
  const ids = (process.env.ADMIN_DISCORD_IDS || '').split(',').map(x => x.trim()).filter(Boolean);
  return Boolean(user && ids.includes(user.id));
}
export async function isStaff(user) {
  if (!user) return false;
  if (isAdmin(user)) return true;
  if (!sql) return false;
  const rows = await sql`SELECT discord_id FROM whitelist_staff WHERE discord_id = ${user.id} LIMIT 1`;
  return rows.length > 0;
}
export async function canManageWhitelist(user) { return isAdmin(user) || await isStaff(user); }
export async function ensureDb() {
  if (!process.env.DATABASE_URL) throw new Error('Falta DATABASE_URL. Conecta Neon a Vercel.');
  await sql`CREATE TABLE IF NOT EXISTS whitelist_staff (
    discord_id TEXT PRIMARY KEY,
    display_name TEXT NOT NULL DEFAULT '',
    added_by TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
  )`;
  await sql`CREATE TABLE IF NOT EXISTS whitelist_submissions (
    id BIGSERIAL PRIMARY KEY,
    applicant_id TEXT NOT NULL,
    applicant_username TEXT NOT NULL,
    applicant_avatar TEXT,
    payload JSONB NOT NULL,
    status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','approved','rejected')),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    decided_at TIMESTAMPTZ,
    decided_by TEXT
  )`;
}
export async function notifyApplicant(discordId, approved, characterName) {
  const token = process.env.DISCORD_BOT_TOKEN;
  if (!token) return;
  const dm = await fetch('https://discord.com/api/v10/users/@me/channels', {
    method: 'POST', headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ recipient_id: discordId })
  });
  if (!dm.ok) return;
  const channel = await dm.json();
  await fetch(`https://discord.com/api/v10/channels/${channel.id}/messages`, {
    method: 'POST', headers: { Authorization: `Bot ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ content: approved
      ? `✅ ¡Felicidades! Tu whitelist de **UnderWater RP** para **${characterName}** ha sido aprobada.`
      : `❌ Tu whitelist de **UnderWater RP** para **${characterName}** no ha sido aprobada. Puedes revisar las normas y volver a intentarlo.` })
  });
}
