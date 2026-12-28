import { handleRequest } from '../lib/api-handler.js';

// Vercel Node.js adapter: translates Node IncomingMessage/ServerResponse
// to the Web Request/Response interface used by the application.
export default async function handler(req, res) {
  try {
    const protocol = String(req.headers['x-forwarded-proto'] || 'https').split(',')[0].trim();
    const host = String(req.headers['x-forwarded-host'] || req.headers.host || 'localhost').split(',')[0].trim();
    const url = new URL(req.url || '/', `${protocol}://${host}`);
    const headers = new Headers();
    for (const [key, value] of Object.entries(req.headers || {})) {
      if (value === undefined) continue;
      headers.set(key, Array.isArray(value) ? value.join(', ') : String(value));
    }

    let body;
    const method = String(req.method || 'GET').toUpperCase();
    if (!['GET', 'HEAD'].includes(method)) {
      if (req.body !== undefined) {
        if (Buffer.isBuffer(req.body) || typeof req.body === 'string') body = req.body;
        else body = JSON.stringify(req.body);
      }
    }

    const request = new Request(url, {
      method,
      headers,
      ...(body !== undefined ? { body } : {})
    });
    const response = await handleRequest(request);

    res.statusCode = response.status;
    response.headers.forEach((value, key) => {
      if (key.toLowerCase() !== 'set-cookie') res.setHeader(key, value);
    });
    const cookies = typeof response.headers.getSetCookie === 'function'
      ? response.headers.getSetCookie()
      : (response.headers.get('set-cookie') ? [response.headers.get('set-cookie')] : []);
    if (cookies.length) res.setHeader('Set-Cookie', cookies);

    const buffer = Buffer.from(await response.arrayBuffer());
    res.end(buffer);
  } catch (error) {
    console.error('UnderWater API adapter error:', error);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ error: 'Error interno de la API. Revisa los logs de Vercel.' }));
    } else {
      res.end();
    }
  }
}
