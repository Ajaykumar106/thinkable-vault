/**
 * Thinkable Vault — Modular Enterprise HTTP Router
 * Delegates Auth -> auth.cjs | Deals/Milestones/PDF/Risk -> deals.cjs | Security -> security.cjs
 */
const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');

(function loadDotEnv() {
  const candidates = [path.join(__dirname, '.env'), path.join(__dirname, '..', '..', '.env')];
  for (const envPath of candidates) {
    if (!fs.existsSync(envPath)) continue;
    for (const line of fs.readFileSync(envPath, 'utf8').split(/\r?\n/)) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith('#')) continue;
      const eq = trimmed.indexOf('=');
      if (eq < 1) continue;
      const k = trimmed.slice(0, eq).trim();
      const v = trimmed.slice(eq + 1).trim();
      if (!process.env[k]) process.env[k] = v;
    }
  }
})();

const db = require('./db.cjs');
const mailer = require('./mailer.cjs');
mailer.setDatabase(db);

const sec = require('./security.cjs');
const { handleAuthRoute, resolveUser, sendJson } = require('./auth.cjs');
const { handleDealsRoute } = require('./deals.cjs');
const { handleMoneyRoute } = require('./money.cjs');

const ROOT_DIR = fs.existsSync(path.join(__dirname, 'index.html')) ? __dirname : path.join(__dirname, '..', '..');
const PORT = process.env.PORT || 3000;
const sseClients = new Set();

function broadcast(event, data) {
  const payload = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const c of sseClients) {
    try {
      if (c.res.writableEnded || !c.res.writable) {
        sseClients.delete(c);
        continue;
      }
      c.res.write(payload);
    } catch {
      sseClients.delete(c);
    }
  }
}

function getIp(req) {
  const raw = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
  return String(raw).split(',')[0].trim().replace(/^::ffff:/, '');
}

function readBody(req) {
  return new Promise((resolve) => {
    let raw = '';
    req.on('data', c => { raw += c; if (raw.length > 5e6) req.destroy(); });
    req.on('end', () => { try { resolve(JSON.parse(raw || '{}')); } catch { resolve({}); } });
  });
}

function getPreferredIP() {
  try {
    const nets = os.networkInterfaces();
    for (const n of Object.keys(nets)) {
      for (const a of nets[n]) {
        if (a.family === 'IPv4' && !a.internal && a.address.startsWith('192.168.')) return a.address;
      }
    }
  } catch {}
  return 'localhost';
}

const MIME_MAP = {
  '.js': 'application/javascript; charset=utf-8',
  '.mjs': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.html': 'text/html; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml'
};

const requestHandler = async (req, res) => {
  try {
    const rawUrl = req.headers['x-forwarded-url'] || req.headers['x-matched-path'] || req.originalUrl || req.url || '/';
    const u = new URL(rawUrl, 'http://localhost');
    let p = u.pathname;

    if (p === '/api' || p === '/api/') {
      const sub = u.searchParams.get('0') || u.searchParams.get('path');
      if (sub) p = '/api/' + sub.replace(/^\/+/, '');
      else if (req.headers['x-matched-path']?.startsWith('/api/')) p = req.headers['x-matched-path'];
    }
    if (p.startsWith('/api/index.cjs') || p.startsWith('/api/index.js')) {
      p = p.replace(/\/api\/index\.(cjs|js)/, '') || '/';
    }

    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

    // ── Static Frontend Files ──
    if (p === '/' || p === '/index.html' || p.startsWith('/p/')) {
      const file = path.join(ROOT_DIR, 'index.html');
      if (fs.existsSync(file)) {
        res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
        return res.end(fs.readFileSync(file));
      }
    }

    if (p.startsWith('/app/')) {
      const rel = path.normalize(p.replace(/^\/app\//, '')).replace(/^(\.\.(\/|\\|$))+/, '');
      const full = path.join(ROOT_DIR, 'app', rel);
      if (full.startsWith(path.join(ROOT_DIR, 'app')) && fs.existsSync(full) && fs.statSync(full).isFile()) {
        const ext = path.extname(full).toLowerCase();
        res.writeHead(200, { 'Content-Type': MIME_MAP[ext] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
        return res.end(fs.readFileSync(full));
      }
      res.writeHead(404);
      return res.end('Module not found');
    }

    if (p === '/privacy' || p === '/privacy.html') {
      const f = path.join(ROOT_DIR, 'privacy.html');
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(f)); }
    }
    if (p === '/terms' || p === '/terms.html') {
      const f = path.join(ROOT_DIR, 'terms.html');
      if (fs.existsSync(f)) { res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); return res.end(fs.readFileSync(f)); }
    }
    if (p === '/manifest.json') {
      const f = path.join(ROOT_DIR, 'manifest.json');
      res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
      return res.end(fs.existsSync(f) ? fs.readFileSync(f) : JSON.stringify({ name: 'Thinkable Vault', short_name: 'Vault', start_url: '/', display: 'standalone' }));
    }
    if (p === '/sw.js') {
      res.writeHead(200, { 'Content-Type': 'application/javascript' });
      return res.end(`self.addEventListener('install',()=>self.skipWaiting());self.addEventListener('activate',()=>clients.claim());`);
    }
    if (p.startsWith('/icons/') || p === '/favicon.ico') {
      const filename = p === '/favicon.ico' ? 'favicon.png' : path.basename(p);
      const filePath = path.join(ROOT_DIR, 'icons', filename);
      if (fs.existsSync(filePath)) {
        res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
        return res.end(fs.readFileSync(filePath));
      }
    }

    // ── Health / Info / Test Email ──
    if (p === '/api/status' && req.method === 'GET') {
      return sendJson(res, 200, { ok: true, cloudDatabase: db.isCloudConnected(), lastError: db.getLastCloudError ? db.getLastCloudError() : null, timestamp: new Date().toISOString() });
    }
    if (p === '/api/info' && req.method === 'GET') {
      const cloudOk = db.isCloudConnected() || (await db.pingCloud());
      return sendJson(res, 200, { ip: getPreferredIP(), port: PORT, cloudDatabase: cloudOk, cloudError: cloudOk ? null : (db.getLastCloudError ? db.getLastCloudError() : null) });
    }
    if (p === '/api/test-email') {
      const to = (u.searchParams.get('to') || sec.FOUNDER_EMAIL).trim().toLowerCase();
      const name = (u.searchParams.get('name') || 'Ajay Kumar Mahto').trim();
      const type = (u.searchParams.get('type') || '').trim();
      const result = await mailer.sendDirectTestEmail({ to, name, type });
      return sendJson(res, 200, result);
    }
    if (p === '/api/emails' && req.method === 'GET') {
      const user = await resolveUser(db, req);
      if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
      return sendJson(res, 200, await db.getEmailNotifications(user.email || '', 30));
    }

    // ── Authenticated SSE Real-Time Sync ──
    if (p === '/api/events') {
      const user = await resolveUser(db, req);
      if (!user) return sendJson(res, 401, { ok: false, error: 'Authentication required for live stream.' });
      res.writeHead(200, { 'Content-Type': 'text/event-stream', 'Cache-Control': 'no-cache', Connection: 'keep-alive' });
      const client = { res, userId: user.id };
      sseClients.add(client);
      const cleanup = () => { sseClients.delete(client); clearInterval(hb); };
      req.on('close', cleanup);
      res.on('error', cleanup);
      const list = sec.filterAgreementsForUser(await db.getAgreements(), user);
      res.write(`event: init\ndata: ${JSON.stringify({ agreements: list })}\n\n`);
      const hb = setInterval(() => {
        try { if (!res.writableEnded && res.writable) res.write(':\n\n'); else cleanup(); } catch { cleanup(); }
      }, 20000);
      return;
    }

    // ── Modular Route Dispatch ──
    const ctx = { db, mailer, readBody, broadcast, getIp };
    if (await handleAuthRoute(req, res, p, u, ctx) !== false) return;
    if (await handleMoneyRoute(req, res, p, u, ctx) !== false) return;
    if (await handleDealsRoute(req, res, p, u, ctx) !== false) return;

    return sendJson(res, 404, { ok: false, error: 'Endpoint not found' });
  } catch (err) {
    console.error('[Global Request Error]', err);
    if (!res.headersSent) return sendJson(res, 500, { ok: false, error: err.message || 'Server error' });
  }
};

const server = http.createServer(requestHandler);
async function startServer() {
  await db.init();
  return server.listen(PORT, '0.0.0.0', () => {
    console.log(`Thinkable Vault running -> http://localhost:${PORT}`);
  });
}
if (require.main === module) {
  startServer();
}

requestHandler.startServer = startServer;
module.exports = requestHandler;
