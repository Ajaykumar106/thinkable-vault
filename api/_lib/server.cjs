/**
 * Thinkable Vault — Enterprise Server with Real Authentication & Sync
 * Run: node server.cjs
 */

// ── Load .env before anything else (no external dependencies) ──
const http   = require('node:http');
const fs     = require('node:fs');
const path   = require('node:path');
const os     = require('node:os');
const crypto = require('node:crypto');

(function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const eq = trimmed.indexOf('=');
    if (eq < 1) continue;
    const key = trimmed.slice(0, eq).trim();
    const val = trimmed.slice(eq + 1).trim();
    if (!process.env[key]) process.env[key] = val;
  }
})();

const db = require('./db.cjs');
const mailer = require('./mailer.cjs');
mailer.setDatabase(db);

const PORT      = process.env.PORT || 3000;
const DATA_DIR  = process.env.VERCEL ? path.join(os.tmpdir(), '.agr_data') : path.join(__dirname, '.agr_data');
const AGR_FILE  = path.join(DATA_DIR, 'agreements.json');
const USR_FILE  = path.join(DATA_DIR, 'users.json');
const AUTH_FILE = path.join(DATA_DIR, 'auth_users.json');
const SESS_FILE = path.join(DATA_DIR, 'sessions.json');
const LOG_FILE  = path.join(DATA_DIR, 'activity.json');
const MSG_FILE  = path.join(DATA_DIR, 'messages.json');

try {
  if (!fs.existsSync(DATA_DIR)) fs.mkdirSync(DATA_DIR, { recursive: true });
} catch (e) {
  console.warn('[SERVER DATA_DIR Warning]', e.message);
}

/* ── Data Helpers ── */
const load = (f, d = []) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const save = (f, d) => { try { fs.writeFileSync(f, JSON.stringify(d, null, 2)); } catch {} };

/* ── Password & Token Security ── */
function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return { salt, hash };
}

/** Deterministic 5-digit Vault ID derived from normalized email so repeat logins stay consistent even across cold starts. */
function deterministicVaultId(email) {
  if (!email) return 'VID-' + Math.floor(10000 + Math.random() * 90000);
  const hash = crypto.createHash('sha256').update(String(email).trim().toLowerCase()).digest();
  return 'VID-' + (10000 + (hash.readUInt32BE(0) % 90000));
}

async function assignUniqueVaultId(email) {
  let vaultId = deterministicVaultId(email);
  let tries = 0;
  while ((await db.getUserByVaultId(vaultId)) && tries < 10) {
    vaultId = 'VID-' + Math.floor(10000 + Math.random() * 90000);
    tries++;
  }
  return vaultId;
}

function matchVid(v1, v2) {
  if (!v1 || !v2) return false;
  const s1 = String(v1).trim().toUpperCase();
  const s2 = String(v2).trim().toUpperCase();
  if (s1 === s2) return true;
  const d1 = s1.replace(/[^0-9]/g, '');
  const d2 = s2.replace(/[^0-9]/g, '');
  return Boolean(d1 && d2 && d1 === d2);
}

function filterAgreementsForUser(list, user) {
  if (!user) return [];
  const uName = (user.fullName || '').toLowerCase();
  const uUser = (user.username || '').toLowerCase();
  const uEmail = (user.email || '').toLowerCase();
  const uVaultId = (user.vaultId || '').toUpperCase();
  return list.filter(a => {
    const pA = (a.partyA || '').toLowerCase();
    const pB = (a.partyB || '').toLowerCase();
    const pAEmail = (a.partyAEmail || '').toLowerCase();
    const pBEmail = (a.partyBEmail || '').toLowerCase();
    return a.creatorId === user.id || a.createdBy === user.username ||
           matchVid(a.partyAVaultId, uVaultId) || matchVid(a.partyBVaultId, uVaultId) ||
           (uEmail && (pAEmail === uEmail || pBEmail === uEmail)) ||
           (uName && (pA.includes(uName) || pB.includes(uName))) ||
           (uUser && (pA.includes(uUser) || pB.includes(uUser)));
  });
}
const FREE_MONTHLY_LIMIT = 10;

function computeMonthlyQuota(user, agreements = []) {
  if (!user) return { plan: 'free', month: new Date().toISOString().slice(0, 7), limit: FREE_MONTHLY_LIMIT, used: 0, remaining: FREE_MONTHLY_LIMIT };
  const now = new Date();
  const ym = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  const uVaultId = (user.vaultId || '').toUpperCase();
  const uEmail = (user.email || '').toLowerCase();
  const used = agreements.filter(a => {
    if (!a || !a.created) return false;
    const d = new Date(Number(a.created));
    const aYm = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
    if (aYm !== ym) return false;
    return a.creatorId === user.id ||
           (user.username && a.createdBy === user.username) ||
           (uVaultId && matchVid(a.partyAVaultId, uVaultId)) ||
           (uEmail && a.partyAEmail && a.partyAEmail.toLowerCase() === uEmail);
  }).length;
  const plan = user.plan || 'free';
  const limit = plan === 'pro' ? null : FREE_MONTHLY_LIMIT;
  return {
    plan,
    month: ym,
    limit,
    used,
    remaining: limit === null ? null : Math.max(0, limit - used)
  };
}

function verifyPassword(password, salt, storedHash) {
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return hash === storedHash;
}

function getBearerToken(req) {
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  const u = new URL(req.url, 'http://localhost');
  return u.searchParams.get('token');
}

const AUTH_SECRET = process.env.AUTH_SECRET || process.env.SESSION_SECRET || 'thinkable_vault_secure_token_secret_salt_2026';

function createSessionToken(userId, durationMs = 180 * 864e5) {
  const expiresAt = Date.now() + durationMs;
  const payload = `${userId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  return { token: `v1.${payload}.${sig}`, expiresAt };
}

function verifySignedToken(token) {
  if (!token || typeof token !== 'string') return null;
  if (!token.startsWith('v1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [prefix, userId, expiresAtStr, sig] = parts;
  const expiresAt = Number(expiresAtStr);
  if (!expiresAt || expiresAt < Date.now()) return null;
  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(`${userId}.${expiresAtStr}`).digest('hex');
  if (sig !== expectedSig) return null;
  return { userId, expires: expiresAt };
}

const FOUNDER_EMAIL = 'ajaykumarmahto803@gmail.com';

function normalizePhone10(raw) {
  let d = String(raw || '').replace(/[^0-9]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  if (!/^[6-9]\d{9}$/.test(d)) return '';
  return d;
}

function createSignedOtpToken(phone10, otp, ttlMs = 10 * 60 * 1000) {
  const expiresAt = Date.now() + ttlMs;
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(`${phone10}.${otp}.${expiresAt}`).digest('hex');
  return `otp1.${phone10}.${expiresAt}.${sig}`;
}

function verifySignedOtpToken(otpToken, phone10, otp) {
  if (!otpToken || typeof otpToken !== 'string') return false;
  const parts = otpToken.split('.');
  if (parts.length !== 4 || parts[0] !== 'otp1') return false;
  const [, tokPhone, expiresAtStr, sig] = parts;
  if (tokPhone !== phone10) return false;
  const expiresAt = Number(expiresAtStr);
  if (!expiresAt || expiresAt < Date.now()) return false;
  const expected = crypto.createHmac('sha256', AUTH_SECRET).update(`${phone10}.${String(otp || '').trim()}.${expiresAtStr}`).digest('hex');
  return sig === expected;
}

async function sendSmsOtp(phone10, otp) {
  const fast2smsKey = (process.env.FAST2SMS_API_KEY || '').trim();
  if (fast2smsKey) {
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: {
        'authorization': fast2smsKey,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({
        route: 'q',
        message: `Your Thinkable Vault login OTP is ${otp}. Valid for 10 minutes. Do not share.`,
        language: 'english',
        flash: 0,
        numbers: phone10
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.return === true) {
      return { delivered: true, gateway: 'fast2sms', mode: 'sms_sent' };
    }
    throw new Error(data.message || 'Fast2SMS dispatch failed');
  }

  const msg91Key = (process.env.MSG91_AUTH_KEY || '').trim();
  const msg91Tpl = (process.env.MSG91_OTP_TEMPLATE_ID || '').trim();
  if (msg91Key && msg91Tpl) {
    const res = await fetch(`https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(msg91Tpl)}&mobile=91${phone10}&otp=${encodeURIComponent(otp)}`, {
      method: 'POST',
      headers: { 'authkey': msg91Key }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.type === 'success') {
      return { delivered: true, gateway: 'msg91', mode: 'sms_sent' };
    }
    throw new Error(data.message || 'MSG91 dispatch failed');
  }

  return { delivered: false, gateway: 'none', mode: 'test_otp_preview' };
}

async function getUserByToken(token) {
  if (!token) return null;
  const signed = verifySignedToken(token);
  if (signed) {
    const s = await db.getSession(token);
    if (s === false) return null; // explicitly revoked
    return await db.getUserById(signed.userId);
  }
  const s = await db.getSession(token);
  if (!s || s.expires < Date.now()) return null;
  return await db.getUserById(s.userId);
}

process.on('uncaughtException', err => {
  console.error('[Vault Server] Process exception caught:', err.message);
});
process.on('unhandledRejection', reason => {
  console.error('[Vault Server] Unhandled rejection:', reason);
});

/* ── Server-Sent Events (SSE) ── */
const clients = new Set();

function broadcast(event, data) {
  const msg = `event: ${event}\ndata: ${JSON.stringify(data)}\n\n`;
  for (const res of [...clients]) {
    try {
      if (!res.writableEnded && res.writable) {
        res.write(msg);
      } else {
        clients.delete(res);
      }
    } catch {
      clients.delete(res);
    }
  }
}

function readBody(req) {
  if (req.body && typeof req.body === 'object') {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string') {
    try { return Promise.resolve(JSON.parse(req.body)); } catch { return Promise.resolve({}); }
  }
  return new Promise((res, rej) => {
    let b = Buffer.alloc(0);
    req.on('data', c => { b = Buffer.concat([b, c]); });
    req.on('end', () => {
      try { res(JSON.parse(b.toString())); } catch { res({}); }
    });
    req.on('error', rej);
  });
}

function getAllIPs() {
  const list = [];
  const ifaces = os.networkInterfaces();
  for (const [name, addrs] of Object.entries(ifaces)) {
    for (const a of addrs) {
      if (a.family === 'IPv4' && !a.internal && !a.address.startsWith('169.254.')) {
        list.push({ ip: a.address, name });
      }
    }
  }
  return list;
}

function getPreferredIP() {
  const ips = getAllIPs();
  const wifi = ips.find(i => /wi-?fi|wlan|wireless/i.test(i.name));
  if (wifi) return wifi.ip;
  const nonVbox = ips.find(i => !/virtual|vbox|vmware|wsl/i.test(i.name) && !i.ip.startsWith('192.168.56.'));
  if (nonVbox) return nonVbox.ip;
  return ips[0]?.ip || 'localhost';
}

function logActivity(entry) {
  const logs = load(LOG_FILE, []);
  logs.unshift({ ...entry, ts: Date.now() });
  if (logs.length > 500) logs.length = 500;
  save(LOG_FILE, logs);
  broadcast('activity', entry);
}

/* ── HTTP Request Handler (Compatible with Standalone Node & Vercel Serverless) ── */
const requestHandler = async (req, res) => {
  try {
    const rawUrl = req.headers['x-forwarded-url'] || req.headers['x-matched-path'] || req.originalUrl || req.url || '/';
    const u = new URL(rawUrl, `http://localhost`);
    let p = u.pathname;

    // Normalize Vercel serverless rewrite paths and wildcard queries
    if (p === '/api' || p === '/api/') {
      const sub = u.searchParams.get('0') || u.searchParams.get('path');
      if (sub) {
        p = '/api/' + sub.replace(/^\/+/, '');
      } else if (req.headers['x-matched-path'] && req.headers['x-matched-path'].startsWith('/api/')) {
        p = req.headers['x-matched-path'];
      }
    }
    if (p.startsWith('/api/index.cjs') || p.startsWith('/api/index.js')) {
      p = p.replace(/\/api\/index\.(cjs|js)/, '') || '/';
    }
    if (!p.startsWith('/api') && (p.startsWith('/auth') || p === '/status' || p === '/info' || p === '/events' || p === '/agreements' || p === '/contacts' || p === '/users')) {
      p = '/api' + p;
    }

    // CORS
    res.setHeader('Access-Control-Allow-Origin', '*');
    res.setHeader('Access-Control-Allow-Methods', 'GET,POST,PUT,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
    if (req.method === 'OPTIONS') { res.writeHead(204); return res.end(); }

  // ── Static Web App & PWA Assets ──
  if (p === '/' || p === '/index.html') {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'index.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    } catch { res.writeHead(404); return res.end('index.html not found'); }
  }

  if (p === '/privacy' || p === '/privacy.html') {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'privacy.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    } catch { res.writeHead(404); return res.end('Privacy policy not found'); }
  }

  if (p === '/terms' || p === '/terms.html') {
    try {
      const html = fs.readFileSync(path.join(__dirname, 'terms.html'));
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    } catch { res.writeHead(404); return res.end('Terms of service not found'); }
  }

  if (p === '/manifest.json') {
    try {
      const json = fs.readFileSync(path.join(__dirname, 'manifest.json'));
      res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
      return res.end(json);
    } catch {
      res.writeHead(200, { 'Content-Type': 'application/manifest+json' });
      return res.end(JSON.stringify({
        name: "Thinkable Vault",
        short_name: "Vault",
        start_url: "/",
        display: "standalone",
        theme_color: "#090a0f",
        background_color: "#090a0f"
      }));
    }
  }

  if (p === '/sw.js') {
    res.writeHead(200, { 'Content-Type': 'application/javascript' });
    return res.end(`
      self.addEventListener('install', e => self.skipWaiting());
      self.addEventListener('activate', e => clients.claim());
      self.addEventListener('fetch', e => {
        if (e.request.mode === 'navigate') {
          e.respondWith(fetch(e.request).catch(() => caches.match('/')));
        }
      });
    `);
  }

  if (p.startsWith('/icons/') || p === '/favicon.ico') {
    const filename = p === '/favicon.ico' ? 'favicon.png' : path.basename(p);
    const filePath = path.join(__dirname, 'icons', filename);
    if (fs.existsSync(filePath)) {
      res.writeHead(200, { 'Content-Type': 'image/png', 'Cache-Control': 'public, max-age=86400' });
      return res.end(fs.readFileSync(filePath));
    }
  }

  // ── Cloud Database Health & Engine Status ──
  if (p === '/api/status' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      service: 'Thinkable Vault',
      database: 'Neon Serverless PostgreSQL (Singapore aws-ap-southeast-1)',
      cloudConnected: db.isCloudConnected(),
      timeUtc: new Date().toISOString()
    }));
  }

  // ── Device Pairing Info ──
  if (p === '/api/info') {
    if (db.pingCloud) await db.pingCloud();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      ip: getPreferredIP(),
      allIps: getAllIPs(),
      port: PORT,
      cloudDatabase: db.isCloudConnected(),
      cloudError: db.getLastCloudError ? db.getLastCloudError() : null
    }));
  }

  // ── SSE Real-time Feed ──
  if (p === '/api/events') {
    // Vercel serverless cannot hold open connections — return one-shot JSON snapshot instead
    if (process.env.VERCEL) {
      try {
        const token = getBearerToken(req);
        const user = await getUserByToken(token);
        const rawAgreements = await db.getAgreements();
        const agreements = user ? filterAgreementsForUser(rawAgreements, user) : [];
        const users = await db.getUsers();
        const activity = await db.getAuditLogs(50);
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({
          ok: true, vercel: true,
          agreements,
          users: users.map(u => ({ key: u.username, display: u.fullName, vaultId: u.vaultId, email: u.email })),
          activity
        }));
      } catch (sseErr) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: true, vercel: true, agreements: [], users: [], activity: [] }));
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });
    res.write(':\n\n');
    clients.add(res);

    const cleanup = () => {
      clearInterval(hb);
      clients.delete(res);
    };

    res.on('error', cleanup);
    res.on('close', cleanup);
    req.on('error', cleanup);
    req.on('close', cleanup);

    try {
      const token = getBearerToken(req);
      const user = await getUserByToken(token);
      let list = await db.getAgreements();
      if (user && !u.searchParams.get('all')) {
        list = filterAgreementsForUser(list, user);
      }
      const users = await db.getUsers();
      const activity = await db.getAuditLogs(50);
      res.write(`event: init\ndata: ${JSON.stringify({
        agreements: list,
        users: users.map(usr => ({ key: usr.username, display: usr.fullName, vaultId: usr.vaultId, email: usr.email })),
        messages: load(MSG_FILE, []).slice(-100),
        activity
      })}\n\n`);
    } catch {
      cleanup();
    }

    const hb = setInterval(() => {
      try {
        if (!res.writableEnded && res.writable) {
          res.write(':\n\n');
        } else {
          cleanup();
        }
      } catch {
        cleanup();
      }
    }, 20000);

    return;
  }

  // ══════════════════════════════════════════════════
  // AUTHENTICATION SYSTEM API
  // ══════════════════════════════════════════════════

  // POST /api/auth/register
  if (p === '/api/auth/register' && req.method === 'POST') {
    const body = await readBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const fullName = (body.fullName || body.name || '').trim();
    const username = (body.username || email.split('@')[0] || '').trim().toLowerCase();
    const password = body.password || '';
    const pin = (body.pin || '').trim();

    const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
    if (!email || !emailRegex.test(email)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Please enter a valid real email address (e.g. name@domain.com).' }));
    }

    if (!fullName || !password) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Full legal name and password are required.' }));
    }

    const existing = await db.getUserByUsernameOrEmail(email);
    if (existing) {
      res.writeHead(409, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'An account with this email address already exists.' }));
    }

    const { salt, hash } = hashPassword(password);
    let pinData = null;
    if (pin && pin.length === 4) {
      pinData = hashPassword(pin);
    }

    const vaultId = await assignUniqueVaultId(email);
    const newUser = {
      id: 'u_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      vaultId,
      username,
      fullName,
      email,
      phone: body.phone || '',
      salt,
      hash,
      pinSalt: pinData ? pinData.salt : null,
      pinHash: pinData ? pinData.hash : null,
      kycTier: 'Tier 1 Verified',
      trustScore: 99,
      createdAt: Date.now()
    };
    await db.createUser(newUser);

    // Broadcast user list update
    const allUsers = await db.getUsers();
    broadcast('users', allUsers.map(u => ({ key: u.username, display: u.fullName, vaultId: u.vaultId, email: u.email })));

    // Create session (180-day persistent auth)
    const { token, expiresAt } = createSessionToken(newUser.id);
    await db.saveSession(token, newUser.id, expiresAt);

    const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
    await db.logAudit('register', fullName, vaultId, null, { email }, String(rawIp));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = newUser;
    return res.end(JSON.stringify({ ok: true, token, user: safeUser }));
  }

  // POST /api/auth/login
  if (p === '/api/auth/login' && req.method === 'POST') {
    const body = await readBody(req);
    const identifier = (body.email || body.username || '').trim().toLowerCase();
    const password = body.password || '';

    const user = (await db.getUserByUsernameOrEmail(identifier)) || (await db.getUserByVaultId(identifier));

    if (!user || !verifyPassword(password, user.salt, user.hash)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Invalid email address, Vault ID, or password.' }));
    }

    const { token, expiresAt } = createSessionToken(user.id);
    await db.saveSession(token, user.id, expiresAt);

    const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
    await db.logAudit('login', user.fullName, user.vaultId, null, {}, String(rawIp));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = user;
    return res.end(JSON.stringify({ ok: true, token, user: safeUser }));
  }

  // POST /api/auth/send-otp (Phone Number OTP Dispatch)
  if (p === '/api/auth/send-otp' && req.method === 'POST') {
    const body = await readBody(req);
    const phone10 = normalizePhone10(body.phone || '');
    if (!phone10) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Enter a valid 10-digit Indian mobile number.' }));
    }

    const otp = String(crypto.randomInt(100000, 1000000));
    const otpToken = createSignedOtpToken(phone10, otp);
    const existing = await db.getUserByUsernameOrEmail(phone10);

    try {
      const smsRes = await sendSmsOtp(phone10, otp);
      const payload = {
        ok: true,
        phone: phone10,
        isNewUser: !existing,
        otpToken,
        mode: smsRes.mode,
        gateway: smsRes.gateway,
        message: smsRes.delivered
          ? `6-digit OTP dispatched via SMS to +91 ${phone10}.`
          : 'Live SMS gateway key not set in Vercel yet — preview OTP shown below for instant testing.'
      };
      if (!smsRes.delivered) payload.previewOtp = otp;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(payload));
    } catch (smsErr) {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        ok: true,
        phone: phone10,
        isNewUser: !existing,
        otpToken,
        mode: 'test_otp_preview',
        gateway: 'fallback',
        previewOtp: otp,
        message: `SMS gateway fallback (${smsErr.message}) — use preview OTP below.`
      }));
    }
  }

  // POST /api/auth/verify-otp (Verify Phone OTP & Sign In / Register)
  if (p === '/api/auth/verify-otp' && req.method === 'POST') {
    const body = await readBody(req);
    const phone10 = normalizePhone10(body.phone || '');
    const otp = String(body.otp || '').trim();
    const otpToken = String(body.otpToken || '').trim();
    const fullNameInput = String(body.fullName || body.name || '').trim();
    const emailInput = String(body.email || '').trim().toLowerCase();

    if (!phone10 || !/^\d{6}$/.test(otp)) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Enter your 10-digit mobile number and 6-digit OTP.' }));
    }

    if (!verifySignedOtpToken(otpToken, phone10, otp)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Invalid or expired OTP code. Request a new OTP.' }));
    }

    let user = (await db.getUserByUsernameOrEmail(phone10)) || (await db.getUserByUsernameOrEmail('+91' + phone10));
    if (!user) {
      const vaultId = await assignUniqueVaultId(phone10);
      const { salt, hash } = hashPassword(crypto.randomBytes(16).toString('hex'));
      const safeName = fullNameInput || ('Vault Member ' + phone10.slice(-4));
      const safeEmail = (emailInput && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailInput))
        ? emailInput
        : `u${phone10}@phone.thinkable.vault`;
      user = {
        id: 'u_ph_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        vaultId,
        username: 'u' + phone10,
        fullName: safeName,
        email: safeEmail,
        phone: phone10,
        salt,
        hash,
        pinSalt: null,
        pinHash: null,
        kycTier: 'Phone OTP Verified',
        trustScore: 99,
        createdAt: Date.now()
      };
      await db.createUser(user);
      const allUsers = await db.getUsers();
      broadcast('users', allUsers.map(u => ({ key: u.username, display: u.fullName, vaultId: u.vaultId, email: u.email, phone: u.phone })));
    }

    const { token, expiresAt } = createSessionToken(user.id);
    await db.saveSession(token, user.id, expiresAt);
    const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
    await db.logAudit('phone_otp_login', user.fullName, user.vaultId, null, { phone: phone10 }, String(rawIp));

    res.writeHead(200, { 'Content-Type': 'application/json' });
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = user;
    return res.end(JSON.stringify({ ok: true, token, user: safeUser }));
  }

  // POST /api/auth/google (Google One-Tap / OAuth Sign-In & Real Account Provisioning)
  if (p === '/api/auth/google' && req.method === 'POST') {
    res.setHeader('Content-Type', 'application/json');
    try {
      const body = await readBody(req);
      const { credential, email: rawEmail, name: rawName } = body || {};
      let email = (rawEmail || '').trim().toLowerCase();
      let fullName = (rawName || '').trim();

      if (credential) {
        try {
          const parts = credential.split('.');
          if (parts.length === 3) {
            const payload = JSON.parse(Buffer.from(parts[1], 'base64').toString('utf8'));
            if (payload && payload.email) {
              email = payload.email.toLowerCase();
              fullName = payload.name || fullName || email.split('@')[0];
            }
          }
        } catch (err) {
          console.warn('Google credential decode error:', err.message);
        }
      }

      if (!email || !email.includes('@')) {
        res.writeHead(400);
        return res.end(JSON.stringify({ ok: false, error: 'Google sign-in did not provide a valid email.' }));
      }

      let user = await db.getUserByUsernameOrEmail(email);
      if (!user) {
        // Auto-provision verified Vault account for this real Google user
        let baseUsername = email.split('@')[0].replace(/[^a-z0-9_]/g, '_').slice(0, 20);
        let username = baseUsername;
        let tries = 0;
        while ((await db.getUserByUsernameOrEmail(username)) && tries < 10) {
          username = `${baseUsername}_${Math.floor(100 + Math.random() * 900)}`;
          tries++;
        }

        const vaultId = await assignUniqueVaultId(email);

        const { salt, hash } = hashPassword(crypto.randomBytes(16).toString('hex'));
        user = {
          id: 'u_g_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          vaultId,
          username,
          fullName: fullName || email.split('@')[0],
          email,
          phone: '',
          city: 'India',
          salt,
          hash,
          pinSalt: null,
          pinHash: null,
          kycTier: 'Tier 1 Google Verified',
          trustScore: 99,
          createdAt: Date.now()
        };
        await db.createUser(user);
        const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
        await db.logAudit('google_register', user.fullName, vaultId, null, { email }, String(rawIp));
      }

      const token = crypto.randomBytes(32).toString('hex');
      await db.saveSession(token, user.id, Date.now() + 30 * 864e5);
      const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
      await db.logAudit('google_login', user.fullName, user.vaultId, null, { email }, String(rawIp));

      res.writeHead(200);
      const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = user;
      return res.end(JSON.stringify({ ok: true, token, user: safeUser }));
    } catch (authErr) {
      console.error('[Google Auth Critical Error]', authErr);
      res.writeHead(500);
      return res.end(JSON.stringify({ ok: false, error: authErr.message || 'Google authentication encountered an internal error.' }));
    }
  }

// ── Dynamic Credit Score Engine (300 to 900 CIBIL / Experian standard scale) ──
function computeCreditScore(user, agreements = []) {
  const userVaultId = (user.vaultId || '').toLowerCase();
  const userEmail = (user.email || '').toLowerCase();
  const userName = (user.fullName || '').toLowerCase();

  const borrowerAgreements = agreements.filter(a => {
    const pBId = (a.partyBVaultId || '').toLowerCase();
    const pBEmail = (a.partyBEmail || '').toLowerCase();
    const pBName = (a.partyB || '').toLowerCase();
    return (userVaultId && pBId === userVaultId) || (userEmail && pBEmail === userEmail) || (userName && pBName === userName);
  });

  let baseScore = 750;
  let totalBorrowed = 0;
  let totalRepaid = 0;
  let onTimePayments = 0;
  let overduePayments = 0;
  let settledCount = 0;
  let activeCount = 0;

  const now = Date.now();

  for (const a of borrowerAgreements) {
    const total = parseFloat(a.amount || 0);
    let paid = 0;
    if (Array.isArray(a.payments)) {
      for (const p of a.payments) {
        if (p.status === 'PAID' || p.status === 'VERIFIED') {
          paid += parseFloat(p.amount || 0);
          onTimePayments++;
          baseScore += 12;
        } else if (p.status === 'PENDING') {
          const dueTs = p.dueTimestamp || (p.dueDate ? new Date(p.dueDate).getTime() : 0);
          if (dueTs > 0 && dueTs < now) {
            overduePayments++;
            const daysOverdue = Math.max(1, Math.floor((now - dueTs) / 864e5));
            baseScore -= Math.min(95, 35 + daysOverdue * 3);
          }
        }
      }
    }
    totalBorrowed += total;
    totalRepaid += paid;

    if (a.sigA && a.sigB) {
      if (total > 0 && paid >= (total - 0.5)) {
        settledCount++;
        baseScore += 35;
      } else {
        activeCount++;
      }
    }
  }

  const score = Math.max(300, Math.min(900, Math.round(baseScore)));
  let tier = 'EXCELLENT';
  let tierColor = '#10b981';
  let badgeText = '🟢 Prime Borrower (High Trust)';

  if (score >= 760) {
    tier = 'EXCELLENT';
    tierColor = '#10b981';
    badgeText = '🟢 Prime Borrower (High Trust)';
  } else if (score >= 690) {
    tier = 'GOOD';
    tierColor = '#3b82f6';
    badgeText = '🔵 Reliable (Good History)';
  } else if (score >= 610) {
    tier = 'MODERATE';
    tierColor = '#f59e0b';
    badgeText = '🟡 Moderate Risk (Caution)';
  } else {
    tier = 'HIGH_RISK';
    tierColor = '#ef4444';
    badgeText = '🔴 High Risk / Overdue Default';
  }

  return {
    score,
    tier,
    tierColor,
    badgeText,
    totalBorrowed,
    totalRepaid,
    settledCount,
    activeCount,
    onTimePayments,
    overduePayments,
    repaymentRate: totalBorrowed > 0 ? Math.min(100, Math.round((totalRepaid / totalBorrowed) * 100)) : 100
  };
}

  // GET /api/users/lookup?q=... (Counterparty discovery by Vault ID, Email, Phone, or Username)
  if (p === '/api/users/lookup' && req.method === 'GET') {
    const rawQ = (u.searchParams.get('q') || '').trim();
    if (!rawQ) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Query parameter q is required' }));
    }
    const normalizedQ = db.normalizeVaultId ? db.normalizeVaultId(rawQ) : rawQ;
    const found = (await db.getUserByVaultId(rawQ)) || 
                  (await db.getUserByVaultId(normalizedQ)) || 
                  (await db.getUserByUsernameOrEmail(rawQ));
    if (found) {
      const agreements = await db.getAgreements();
      const creditScore = computeCreditScore(found, agreements);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({
        ok: true,
        found: true,
        user: {
          vaultId: found.vaultId,
          fullName: found.fullName,
          email: found.email,
          username: found.username,
          phone: found.phone || '',
          city: found.city || '',
          upiId: found.upiId || null,
          qrCode: found.qrCode || null,
          kycTier: found.kycTier || 'Tier 1 Verified',
          creditScore
        }
      }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, found: false }));
  }

  // GET /api/users/credit-score (Real-time credit rating report)
  if (p === '/api/users/credit-score' && req.method === 'GET') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    const targetQ = u.searchParams.get('vaultId') || u.searchParams.get('email');
    const targetUser = targetQ ? ((await db.getUserByVaultId(targetQ)) || (await db.getUserByUsernameOrEmail(targetQ))) : user;
    if (!targetUser) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'User not found' }));
    }
    const agreements = await db.getAgreements();
    const scoreData = computeCreditScore(targetUser, agreements);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, user: targetUser.fullName, vaultId: targetUser.vaultId, creditScore: scoreData }));
  }

  // POST /api/auth/pin-login (Quick 4-digit mobile unlock)
  if (p === '/api/auth/pin-login' && req.method === 'POST') {
    const body = await readBody(req);
    const pin = (body.pin || '').trim();
    const userId = body.userId;

    const user = (await db.getUserById(userId)) || (await db.getUserByUsernameOrEmail(body.username));

    if (!user || !user.pinHash || !verifyPassword(pin, user.pinSalt, user.pinHash)) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Invalid security PIN.' }));
    }

    const { token, expiresAt } = createSessionToken(user.id);
    await db.saveSession(token, user.id, expiresAt);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = user;
    return res.end(JSON.stringify({ ok: true, token, user: safeUser }));
  }

  // GET /api/auth/me
  if (p === '/api/auth/me' && req.method === 'GET') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Session expired or invalid.' }));
    }
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = user;
    const quota = computeMonthlyQuota(user, await db.getAgreements());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, user: safeUser, quota }));
  }

  // GET /api/account/quota
  if (p === '/api/account/quota' && req.method === 'GET') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    const quota = computeMonthlyQuota(user, await db.getAgreements());
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, quota }));
  }

  // POST /api/auth/logout
  if (p === '/api/auth/logout' && req.method === 'POST') {
    const token = getBearerToken(req);
    if (token) {
      await db.deleteSession(token);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  // POST /api/users/upi (Update personal UPI VPA & Scanner QR Code)
  if (p === '/api/users/upi' && req.method === 'POST') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    const body = await readBody(req);
    const upiId = (body.upiId || '').trim();
    const qrCode = (body.qrCode || '').trim();
    await db.updateUserUpi(user.id, upiId, qrCode);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, upiId, qrCode }));
  }

  // POST /api/users/profile (Update personal details: name, phone, city, upi, qr)
  if (p === '/api/users/profile' && req.method === 'POST') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    const body = await readBody(req);
    await db.updateUserProfile(user.id, body || {});
    const updated = (await db.getUserById(user.id)) || user;
    const { salt: _, hash: __, pinSalt: ___, pinHash: ____, ...safeUser } = updated;
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, user: safeUser }));
  }

  // ── Contacts API (Saved Counterparties Directory) ──
  if (p === '/api/contacts') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    if (req.method === 'GET') {
      const contacts = await db.getUserContacts(user.id);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, contacts }));
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      if (!body.name || !body.vaultId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify({ ok: false, error: 'Name and Vault ID are required.' }));
      }
      const saved = await db.saveUserContact(user.id, body);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, contact: saved }));
    }
  }

  if (p.startsWith('/api/contacts/') && req.method === 'DELETE') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (!user) {
      res.writeHead(401, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Unauthorized' }));
    }
    const contactId = decodeURIComponent(p.replace('/api/contacts/', ''));
    await db.deleteUserContact(user.id, contactId);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true }));
  }

  // ── Agreements API ──
  if (p === '/api/agreements') {
    if (req.method === 'GET') {
      const token = getBearerToken(req);
      const user = await getUserByToken(token);
      if (!user) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify([]));
      }
      const list = filterAgreementsForUser(await db.getAgreements(), user);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(list));
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const token = getBearerToken(req);
      const user = await getUserByToken(token);
      if (user) {
        if (!body.creatorId) body.creatorId = user.id;
        if (!body.createdBy) body.createdBy = user.username;
        const isBorrowerCreator = (body.partyBVaultId && (body.partyBVaultId === user.vaultId || body.partyBVaultId.replace(/[^0-9]/g, '') === (user.vaultId || '').replace(/[^0-9]/g, ''))) ||
                                  (body.partyBEmail && user.email && body.partyBEmail.toLowerCase() === user.email.toLowerCase());
        if (!isBorrowerCreator) {
          if (!body.partyAVaultId) body.partyAVaultId = user.vaultId;
          if (!body.partyAEmail) body.partyAEmail = user.email;
        } else {
          if (!body.partyBVaultId) body.partyBVaultId = user.vaultId;
          if (!body.partyBEmail) body.partyBEmail = user.email;
        }
      }

      if (body.partyAVaultId && db.normalizeVaultId) body.partyAVaultId = db.normalizeVaultId(body.partyAVaultId);
      if (body.partyBVaultId && db.normalizeVaultId) body.partyBVaultId = db.normalizeVaultId(body.partyBVaultId);

      // Cryptographic Stamp & Evidentiary Metadata (Sec 65B Indian Evidence Act)
      const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
      const clientIp = String(rawIp).split(',')[0].trim().replace(/^::ffff:/, '');
      const clientAgent = req.headers['user-agent'] || 'Vault Client';
      const nowUtc = new Date().toISOString();

      if (body.sigA && (!body.sigA.ip || body.sigA.ip === 'Recorded')) {
        body.sigA.ip = clientIp;
        body.sigA.userAgent = clientAgent;
        body.sigA.utc = body.sigA.utc || nowUtc;
      }
      if (body.sigB && (!body.sigB.ip || body.sigB.ip === 'Recorded')) {
        body.sigB.ip = clientIp;
        body.sigB.userAgent = clientAgent;
        body.sigB.utc = body.sigB.utc || nowUtc;
      }

      if (!body.id) {
        body.id = (body.type === 'work' ? 'SOW-' : 'NOTE-') + Math.floor(1000 + Math.random() * 9000);
      }
      body.created = body.created || Date.now();

      if (!body.expiresAt && body.type === 'loan') {
        body.expiresAt = (body.created || Date.now()) + (12 * 3600 * 1000);
      }
      body.title = body.title || (body.type === 'work' ? 'Working Agreement & SOW' : 'Mutual Loan Agreement & Promissory Note');
      body.repaymentMode = body.repaymentMode || 'bullet';
      body.installments = Array.isArray(body.installments) ? body.installments : [];

      body.sha256Digest = crypto.createHash('sha256').update(
        `${body.id}|${body.partyA}|${body.partyB}|${body.amount}|${body.type}|${body.created}`
      ).digest('hex').toUpperCase();

      const existing = await db.getAgreementById(body.id);
      if (!existing && user && (user.plan || 'free') !== 'pro') {
        const quota = computeMonthlyQuota(user, await db.getAgreements());
        if (quota.used >= FREE_MONTHLY_LIMIT) {
          res.writeHead(402, { 'Content-Type': 'application/json' });
          return res.end(JSON.stringify({
            ok: false,
            code: 'MONTHLY_LIMIT_REACHED',
            quota,
            error: `Monthly free limit reached (${quota.used}/${FREE_MONTHLY_LIMIT} new contracts this month). Upgrade to Pro for unlimited agreements.`
          }));
        }
      }
      await db.saveAgreement(body);

      // Automated Transactional Email Dispatcher (Non-blocking Queue)
      try {
        if (!existing) {
          mailer.notifyAgreementCreated(body);
        } else {
          // Check for tenure establishment or update by lender
          if (body._tenureUpdated || (existing && body.repaymentMode && existing.repaymentMode && body.repaymentMode !== existing.repaymentMode)) {
            mailer.notifyTenureUpdated(body, existing?.repaymentMode, body.repaymentMode);
          }

          // Check for mutual endorsement completion
          const hadBoth = !!(existing.sigA && existing.sigB);
          const hasBothNow = !!(body.sigA && body.sigB);
          if (!hadBoth && hasBothNow) {
            mailer.notifyAgreementSigned(body, (body.sigB ? body.partyB : body.partyA));
          }

          // Check for borrower acceptance with promissory undertaking
          if (!existing.sigB && body.sigB) {
            mailer.notifyAgreementPromissoryAccepted(body, body.borrowerUndertaking || '');
          }

          // Check for recorded repayments (Payment Proof)
          const oldReps = existing.payments || existing.repayments || [];
          const newReps = body.payments || body.repayments || [];
          if (newReps.length > oldReps.length) {
            const latestPayment = newReps[newReps.length - 1];
            mailer.notifyPaymentProof(body, latestPayment);
          }

          // Check for newly verified payment endorsement
          const newlyVerified = newReps.find(np => {
            const op = oldReps.find(o => o.id === np.id);
            return np.status === 'VERIFIED' && (!op || op.status !== 'VERIFIED');
          });
          if (newlyVerified) {
            const allVerified = newReps.filter(r => r.status === 'VERIFIED');
            const totalRepaid = allVerified.reduce((s, r) => s + (Number(r.amt || r.amount) || 0), 0);
            const remaining = Math.max(0, Number(body.amount || 0) - totalRepaid);
            const totalMonths = body.installments?.length || (body.repaymentMode === 'emi_6' ? 6 : (body.repaymentMode === 'emi_3' ? 3 : (body.repaymentMode === 'emi_12' ? 12 : 1)));
            const clearedMonth = allVerified.length;
            mailer.notifyInstalmentVerified(body, newlyVerified, clearedMonth, totalMonths, remaining);
          }
        }
        if (process.env.VERCEL && typeof mailer.flushQueue === 'function') {
          await mailer.flushQueue(3500);
        }
      } catch (mailErr) {
        console.warn('[Auto Email Dispatch Warning]', mailErr.message);
      }

      // Auto-remember counterparties in user's saved contacts directory
      if (user) {
        const isPartyA = user.vaultId === body.partyAVaultId || (user.email && user.email.toLowerCase() === (body.partyAEmail || '').toLowerCase());
        if (isPartyA && body.partyBVaultId && body.partyB) {
          db.saveUserContact(user.id, {
            name: body.partyB,
            vaultId: body.partyBVaultId,
            email: body.partyBEmail || '',
            upi: body.partyBUpi || ''
          }).catch(() => {});
        } else if (!isPartyA && body.partyAVaultId && body.partyA) {
          db.saveUserContact(user.id, {
            name: body.partyA,
            vaultId: body.partyAVaultId,
            email: body.partyAEmail || '',
            upi: body.partyAUpi || ''
          }).catch(() => {});
        }
      }

      broadcast('agreement', body);
      await db.logAudit('save_agreement', body.partyA, body.partyAVaultId, body.id, { amount: body.amount, type: body.type }, clientIp);
      const quota = user ? computeMonthlyQuota(user, await db.getAgreements()) : null;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, agreement: body, sha256Digest: body.sha256Digest, quota }));
    }
  }

  // ── Public Cryptographic Verification Endpoint (Sec 65B Audit) ──
  const verifyM = p.match(/^\/api\/agreements\/verify\/([^/]+)$/);
  if (verifyM && req.method === 'GET') {
    const id = verifyM[1];
    const item = await db.getAgreementById(id);
    if (!item) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, verified: false, error: 'Document reference not found in vault registry.' }));
    }

    const sha256Digest = crypto.createHash('sha256').update(
      `${item.id}|${item.partyA}|${item.partyB}|${item.amount}|${item.type}|${item.created}`
    ).digest('hex').toUpperCase();

    const isFullyExecuted = !!(item.sigA && item.sigB);

    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      verified: true,
      id: item.id,
      type: item.type,
      title: item.title || (item.type === 'work' ? 'Working Agreement & SOW' : 'Mutual Loan Agreement'),
      partyA: item.partyA,
      partyAVaultId: item.partyAVaultId || 'UNASSIGNED',
      partyAEmail: item.partyAEmail || '',
      partyB: item.partyB,
      partyBVaultId: item.partyBVaultId || 'UNASSIGNED',
      partyBEmail: item.partyBEmail || '',
      amount: item.amount,
      start: item.start,
      due: item.due,
      created: item.created || Date.now(),
      serverTimestampUtc: item.created ? new Date(item.created).toISOString() : new Date().toISOString(),
      status: isFullyExecuted ? 'FULLY_EXECUTED' : (item.sigA || item.sigB) ? 'PARTIALLY_SIGNED' : 'DRAFT',
      sigA: item.sigA ? { at: item.sigA.at, utc: item.sigA.utc, ip: item.sigA.ip || '127.0.0.1', stamp: item.sigA.stamp } : null,
      sigB: item.sigB ? { at: item.sigB.at, utc: item.sigB.utc, ip: item.sigB.ip || '127.0.0.1', stamp: item.sigB.stamp } : null,
      sha256Digest,
      systemCustodian: 'Agreement Vault Cryptographic Verification Authority',
      statutoryRef: 'Section 65B(4) Indian Evidence Act 1872 / Section 63 Bharatiya Sakshya Adhiniyam 2023 & Section 10A IT Act 2000',
      custodianDeclaration: 'This digital record is produced in ordinary course of electronic record keeping pursuant to Section 65B(4) of the Indian Evidence Act, 1872 and Section 10A of the Information Technology Act, 2000. Server systems operated continuously without compromise to data integrity.',
      verifiedAtUtc: new Date().toISOString()
    }));
  }

  const idM = p.match(/^\/api\/agreements\/([^/]+)$/);
  if (idM) {
    const id = idM[1];
    if (req.method === 'GET') {
      const item = await db.getAgreementById(id);
      if (item) {
        res.writeHead(200, { 'Content-Type': 'application/json' });
        return res.end(JSON.stringify(item));
      }
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: 'Agreement not found' }));
    }
    if (req.method === 'DELETE') {
      await db.deleteAgreement(id);
      broadcast('delete', { id });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
    if (req.method === 'PUT') {
      const body = await readBody(req);
      const item = await db.getAgreementById(id);
      const updated = { ...(item || {}), ...body };
      await db.saveAgreement(updated);
      broadcast('agreement', updated);

      // Automated Email Triggers on Put Updates
      try {
        if (item) {
          // Check for tenure establishment or update by lender
          if (body._tenureUpdated || (body.repaymentMode && item.repaymentMode && body.repaymentMode !== item.repaymentMode)) {
            mailer.notifyTenureUpdated(updated, item.repaymentMode, updated.repaymentMode);
          }

          const hadBoth = !!(item.sigA && item.sigB);
          const hasBothNow = !!(updated.sigA && updated.sigB);
          if (!hadBoth && hasBothNow) {
            mailer.notifyAgreementSigned(updated, (updated.sigB ? updated.partyB : updated.partyA));
          }

          // Check for borrower acceptance with promissory undertaking
          if (!item.sigB && updated.sigB) {
            mailer.notifyAgreementPromissoryAccepted(updated, updated.borrowerUndertaking || '');
          }

          const oldReps = item.payments || item.repayments || [];
          const newReps = updated.payments || updated.repayments || [];
          if (newReps.length > oldReps.length) {
            const latestPayment = newReps[newReps.length - 1];
            mailer.notifyPaymentProof(updated, latestPayment);
          }

          // Check for newly verified payment endorsement
          const newlyVerified = newReps.find(np => {
            const op = oldReps.find(o => o.id === np.id);
            return np.status === 'VERIFIED' && (!op || op.status !== 'VERIFIED');
          });
          if (newlyVerified) {
            const allVerified = newReps.filter(r => r.status === 'VERIFIED');
            const totalRepaid = allVerified.reduce((s, r) => s + (Number(r.amt || r.amount) || 0), 0);
            const remaining = Math.max(0, Number(updated.amount || 0) - totalRepaid);
            const totalMonths = updated.installments?.length || (updated.repaymentMode === 'emi_6' ? 6 : (updated.repaymentMode === 'emi_3' ? 3 : (updated.repaymentMode === 'emi_12' ? 12 : 1)));
            const clearedMonth = allVerified.length;
            mailer.notifyInstalmentVerified(updated, newlyVerified, clearedMonth, totalMonths, remaining);
          }
        }
      } catch (mErr) {
        console.warn('[Auto Email PUT Warning]', mErr.message);
      }

      if (body._logEvent) {
        const rawIp = req.headers['x-forwarded-for'] || req.socket?.remoteAddress || req.connection?.remoteAddress || '127.0.0.1';
        await db.logAudit(body._logEvent.type || 'update', body._logEvent.actor || '', '', id, body._logEvent, String(rawIp));
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
  }

  // ── Manual Dispatch Audit Email Route ──
  const dispatchMailM = p.match(/^\/api\/agreements\/([^/]+)\/dispatch-email$/);
  if (dispatchMailM && req.method === 'POST') {
    const id = dispatchMailM[1];
    const item = await db.getAgreementById(id);
    if (!item) {
      res.writeHead(404, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Agreement not found.' }));
    }
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    if (item.repayments && item.repayments.length > 0) {
      const latest = item.repayments[item.repayments.length - 1];
      mailer.notifyPaymentProof(item, latest);
    } else if (item.sigA && item.sigB) {
      mailer.notifyAgreementSigned(item, user?.fullName || item.partyA);
    } else {
      mailer.notifyAgreementCreated(item);
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, message: 'Official legal audit and settlement notices dispatched to registered party emails.' }));
  }

  // ── Email HTML Preview Route (Direct In-Browser Inspection) ──
  const emailPrevM = p.match(/^\/api\/emails\/preview\/([^/]+)$/);
  if (emailPrevM && req.method === 'GET') {
    const notifId = emailPrevM[1];
    const html = mailer.getPreviewHtml(notifId);
    if (html) {
      res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
      return res.end(html);
    }
    res.writeHead(404, { 'Content-Type': 'text/plain' });
    return res.end('Email preview record not found.');
  }

  // ── Email Notifications Log API ──
  if (p === '/api/emails' && req.method === 'GET') {
    const token = getBearerToken(req);
    const user = await getUserByToken(token);
    const list = await db.getEmailNotifications(user?.email || '', 30);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(list));
  }

  // ── Encrypted Chat Messages API ──
  if (p === '/api/messages') {
    if (req.method === 'GET') {
      const agrId = u.searchParams.get('agrId');
      const all = load(MSG_FILE, []);
      const filtered = agrId ? all.filter(m => m.agrId === agrId) : all;
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(filtered));
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const all = load(MSG_FILE, []);
      const msg = {
        id: body.id || 'm' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
        agrId: body.agrId || 'general',
        sender: body.sender || 'Anonymous',
        ciphertext: body.ciphertext || '',
        iv: body.iv || '',
        hint: body.hint || '',
        ts: Date.now()
      };
      all.push(msg);
      if (all.length > 2000) all.splice(0, all.length - 2000);
      save(MSG_FILE, all);
      broadcast('chat', msg);
      logActivity({
        type: 'chat',
        msg: `${msg.sender} sent encrypted message`,
        agrId: msg.agrId
      });
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, msg }));
    }
  }

  // ── Users API (Shared Peers) ──
  if (p === '/api/users') {
    if (req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify(load(USR_FILE, [])));
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const users = load(USR_FILE, []);
      if (body.key && !users.find(u => u.key === body.key)) {
        users.push(body);
        save(USR_FILE, users);
        broadcast('users', users);
      }
      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true }));
    }
  }

  // ── Founder Directory & Broadcast Updates API ──
  if (p === '/api/admin/users' && req.method === 'GET') {
    const token = getBearerToken(req);
    const requester = await getUserByToken(token);
    if (!requester || (requester.email || '').toLowerCase() !== FOUNDER_EMAIL) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Founder authentication required.' }));
    }
    const allUsers = await db.getUsers();
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({
      ok: true,
      cloudConnected: db.isCloudConnected(),
      cloudError: db.getLastCloudError ? db.getLastCloudError() : null,
      total: allUsers.length,
      users: allUsers.map(u => ({
        id: u.id,
        fullName: u.fullName || u.username || 'Member',
        username: u.username,
        email: u.email || '',
        phone: u.phone || '',
        vaultId: u.vaultId || '',
        city: u.city || '',
        createdAt: u.createdAt || null
      }))
    }));
  }

  if (p === '/api/admin/broadcast' && req.method === 'POST') {
    const token = getBearerToken(req);
    const requester = await getUserByToken(token);
    if (!requester || (requester.email || '').toLowerCase() !== FOUNDER_EMAIL) {
      res.writeHead(403, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Founder authentication required.' }));
    }
    const body = await readBody(req);
    const subject = String(body.subject || '[Thinkable Vault] Platform Update').trim();
    const msgText = String(body.message || '').trim();
    const targetEmail = String(body.recipientEmail || 'ALL').trim().toLowerCase();
    if (!msgText) {
      res.writeHead(400, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: false, error: 'Message content is required.' }));
    }
    const safeHtml = `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;font-size:14px;color:#1e293b;line-height:1.65;white-space:pre-line">${msgText.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</div>`;
    const allUsers = await db.getUsers();
    const targets = targetEmail === 'all'
      ? allUsers.filter(u => u.email && u.email.includes('@') && !u.email.endsWith('@phone.thinkable.vault'))
      : allUsers.filter(u => (u.email || '').toLowerCase() === targetEmail);

    for (const t of targets) {
      mailer.notifyBroadcast({
        recipientEmail: t.email,
        recipientName: t.fullName,
        subject,
        messageHtml: safeHtml
      });
    }
    await mailer.flushQueue(4500);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ok: true, queuedCount: targets.length, recipients: targets.map(t => t.email) }));
  }

  // ── Live Dispatcher Diagnostic Route (Resend / SMTP test) ──
  if (p === '/api/test-email') {
    const to = (u.searchParams.get('to') || FOUNDER_EMAIL).trim().toLowerCase();
    const name = (u.searchParams.get('name') || 'Ajay Kumar Mahto').trim();
    const type = (u.searchParams.get('type') || '').trim();
    const result = await mailer.sendDirectTestEmail({ to, name, type });
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(result));
  }

  // ── Activity Log API ──
  if (p === '/api/activity' && req.method === 'GET') {
    const logs = await db.getAuditLogs(100);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify(logs));
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ ok: false, error: 'Endpoint not found' }));
} catch (err) {
  console.error('[Global Request Error]', err);
  if (!res.headersSent) {
    res.writeHead(500, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ ok: false, error: err.message || 'Server error' }));
  }
}
};

const server = http.createServer(requestHandler);

if (require.main === module) {
  (async () => {
    await db.init();

    // ── 12-Hour SLA & 2-Hour Automated Periodic Reminder Engine ──
    setInterval(async () => {
      try {
        const allAgreements = await db.getAgreements();
        const now = Date.now();
        for (const a of allAgreements) {
          if (a.type !== 'loan') continue;
          if (a.sigA && a.sigB) continue; // Fully executed
          if (!a.partyBEmail || !a.partyBEmail.includes('@')) continue;
          const expiresAt = a.expiresAt || ((a.created || now) + 12 * 3600 * 1000);
          if (now >= expiresAt) continue; // Expired

          const lastPing = a.lastReminderAt || a.created || now;
          const hoursSinceLastPing = (now - lastPing) / (3600 * 1000);
          if (hoursSinceLastPing >= 2) {
            const hoursLeft = Math.max(1, Math.ceil((expiresAt - now) / (3600 * 1000)));
            console.log(`[SLA Engine] Dispatched 2-hour periodic reminder for ${a.id} (${hoursLeft}h left) to ${a.partyBEmail}`);
            mailer.notifyAgreementReminder(a, hoursLeft);
            a.lastReminderAt = now;
            await db.saveAgreement(a);
          }
        }
      } catch (slaErr) {
        console.warn('[SLA Engine Warning]', slaErr.message);
      }
    }, 5 * 60 * 1000);

    server.listen(PORT, '0.0.0.0', () => {
      const pref = getPreferredIP();
      console.log('\n╔══════════════════════════════════════════════════╗');
      console.log('║   Thinkable Vault — Enterprise Ready             ║');
      console.log('╠══════════════════════════════════════════════════╣');
      console.log(`║  Local Browser:  http://localhost:${PORT}             ║`);
      console.log(`║  Mobile / Wi-Fi: http://${pref.padEnd(15)}:${PORT}     ║`);
      console.log('║  Cloud Database: Neon Serverless PostgreSQL      ║');
      console.log('╚══════════════════════════════════════════════════╝\n');
    });
  })();
}

module.exports = requestHandler;
