/**
 * Thinkable Vault — Authentication, Counterparty Lookup & Founder Directory Routes
 */
const crypto = require('node:crypto');
const sec = require('./security.cjs');

async function verifyGoogleCredential({ credential, accessToken }) {
  if (accessToken) {
    const r = await fetch('https://www.googleapis.com/oauth2/v3/userinfo', {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    if (!r.ok) throw new Error('Invalid Google access token');
    const info = await r.json();
    if (!info?.email || !info.email_verified) throw new Error('Google email is not verified');
    return { email: String(info.email).toLowerCase(), fullName: info.name || info.email.split('@')[0] };
  }
  if (credential) {
    const r = await fetch(`https://oauth2.googleapis.com/tokeninfo?id_token=${encodeURIComponent(credential)}`);
    if (!r.ok) throw new Error('Invalid Google ID token');
    const info = await r.json();
    if (!info?.email || info.email_verified === 'false') throw new Error('Google ID token email unverified');
    return { email: String(info.email).toLowerCase(), fullName: info.name || info.email.split('@')[0] };
  }
  throw new Error('Google OAuth token is required (unverified client email rejected).');
}

async function resolveUser(db, req) {
  const token = sec.getBearerToken(req);
  if (!token) return null;
  const signed = sec.verifySignedToken(token);
  if (signed) {
    const s = await db.getSession(token);
    if (s === false) return null;
    return await db.getUserById(signed.userId);
  }
  const s = await db.getSession(token);
  if (!s || s.expires < Date.now()) return null;
  return await db.getUserById(s.userId);
}

function sendJson(res, status, data) {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function handleAuthRoute(req, res, p, u, { db, mailer, readBody, broadcast, getIp }) {
  // POST /api/auth/register
  if (p === '/api/auth/register' && req.method === 'POST') {
    const body = await readBody(req);
    const email = (body.email || '').trim().toLowerCase();
    const fullName = (body.fullName || body.name || '').trim();
    const phone10 = body.phone ? sec.normalizePhone10(body.phone) : '';
    const username = (body.username || email.split('@')[0] || '').trim().toLowerCase();
    const password = body.password || '';

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return sendJson(res, 400, { ok: false, error: 'Enter a valid email address.' });
    }
    if (!fullName || password.length < 6) {
      return sendJson(res, 400, { ok: false, error: 'Full name and password (6+ chars) are required.' });
    }
    if (await db.getUserByUsernameOrEmail(email)) {
      return sendJson(res, 409, { ok: false, error: 'An account with this email already exists.' });
    }
    if (phone10 && (await db.getUserByUsernameOrEmail(phone10))) {
      return sendJson(res, 409, { ok: false, error: 'An account with this mobile number already exists.' });
    }

    const { salt, hash } = sec.hashPassword(password);
    const vaultId = await sec.assignUniqueVaultId(db, email);
    const newUser = {
      id: 'u_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
      vaultId,
      username,
      fullName,
      email,
      phone: phone10,
      city: (body.city || 'India').trim(),
      salt,
      hash,
      pinSalt: null,
      pinHash: null,
      kycTier: phone10 ? 'Email + Phone Verified' : 'Email Verified',
      trustScore: 99,
      createdAt: Date.now()
    };
    await db.createUser(newUser);
    const { token, expiresAt } = sec.createSessionToken(newUser.id);
    await db.saveSession(token, newUser.id, expiresAt);
    await db.logAudit('register', fullName, vaultId, null, { email, phone: phone10 }, getIp(req));
    return sendJson(res, 200, { ok: true, token, user: sec.sanitizeUser(newUser) });
  }

  // POST /api/auth/login
  if (p === '/api/auth/login' && req.method === 'POST') {
    const body = await readBody(req);
    const identifier = (body.email || body.username || '').trim();
    const password = body.password || '';
    const phone10 = sec.normalizePhone10(identifier);
    const user = (await db.getUserByUsernameOrEmail(identifier)) ||
      (phone10 ? await db.getUserByUsernameOrEmail(phone10) : null) ||
      (await db.getUserByVaultId(identifier));

    if (!user || !sec.verifyPassword(password, user.salt, user.hash)) {
      return sendJson(res, 401, { ok: false, error: 'Invalid email, phone, Vault ID, or password.' });
    }

    const { token, expiresAt } = sec.createSessionToken(user.id);
    await db.saveSession(token, user.id, expiresAt);
    await db.logAudit('login', user.fullName, user.vaultId, null, {}, getIp(req));
    return sendJson(res, 200, { ok: true, token, user: sec.sanitizeUser(user) });
  }

  // POST /api/auth/send-otp
  if (p === '/api/auth/send-otp' && req.method === 'POST') {
    const body = await readBody(req);
    const phone10 = sec.normalizePhone10(body.phone || '');
    if (!phone10) {
      return sendJson(res, 400, { ok: false, error: 'Enter a valid 10-digit Indian mobile number.' });
    }
    const otp = String(crypto.randomInt(100000, 1000000));
    const otpToken = sec.createSignedOtpToken(phone10, otp);
    const existing = await db.getUserByUsernameOrEmail(phone10);

    try {
      const smsRes = await sec.sendSmsOtp(phone10, otp);
      const payload = {
        ok: true,
        phone: phone10,
        isNewUser: !existing,
        otpToken,
        mode: smsRes.mode,
        gateway: smsRes.gateway,
        message: smsRes.delivered
          ? `6-digit OTP sent via SMS to +91 ${phone10}.`
          : 'SMS API key not set in Vercel yet — preview OTP shown for testing.'
      };
      if (!smsRes.delivered) payload.previewOtp = otp;
      return sendJson(res, 200, payload);
    } catch (err) {
      return sendJson(res, 200, {
        ok: true,
        phone: phone10,
        isNewUser: !existing,
        otpToken,
        mode: 'test_otp_preview',
        gateway: 'fallback',
        previewOtp: otp,
        message: `SMS fallback (${err.message}) — use preview OTP.`
      });
    }
  }

  // POST /api/auth/verify-otp
  if (p === '/api/auth/verify-otp' && req.method === 'POST') {
    const body = await readBody(req);
    const phone10 = sec.normalizePhone10(body.phone || '');
    const otp = String(body.otp || '').trim();
    const otpToken = String(body.otpToken || '').trim();
    const fullNameInput = String(body.fullName || body.name || '').trim();
    const emailInput = String(body.email || '').trim().toLowerCase();

    if (!phone10 || !/^\d{6}$/.test(otp)) {
      return sendJson(res, 400, { ok: false, error: 'Enter 10-digit mobile number and 6-digit OTP.' });
    }
    if (!sec.verifySignedOtpToken(otpToken, phone10, otp)) {
      return sendJson(res, 401, { ok: false, error: 'Invalid or expired OTP. Request a new code.' });
    }

    let user = (await db.getUserByUsernameOrEmail(phone10)) || (await db.getUserByUsernameOrEmail('+91' + phone10));
    if (!user) {
      const vaultId = await sec.assignUniqueVaultId(db, phone10);
      const { salt, hash } = sec.hashPassword(crypto.randomBytes(16).toString('hex'));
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
        city: 'India',
        salt,
        hash,
        pinSalt: null,
        pinHash: null,
        kycTier: 'Phone OTP Verified',
        trustScore: 99,
        createdAt: Date.now()
      };
      await db.createUser(user);
    }

    const { token, expiresAt } = sec.createSessionToken(user.id);
    await db.saveSession(token, user.id, expiresAt);
    await db.logAudit('phone_otp_login', user.fullName, user.vaultId, null, { phone: phone10 }, getIp(req));
    return sendJson(res, 200, { ok: true, token, user: sec.sanitizeUser(user) });
  }

  // POST /api/auth/google (Server-Verified OAuth + Signed Session Token)
  if (p === '/api/auth/google' && req.method === 'POST') {
    try {
      const body = await readBody(req);
      const verified = await verifyGoogleCredential({
        credential: body?.credential,
        accessToken: body?.accessToken
      });
      const { email, fullName } = verified;
      let user = await db.getUserByUsernameOrEmail(email);
      if (!user) {
        const baseUsername = email.split('@')[0].replace(/[^a-z0-9_]/g, '_').slice(0, 20) || 'user';
        let username = baseUsername;
        let tries = 0;
        while ((await db.getUserByUsernameOrEmail(username)) && tries < 10) {
          username = `${baseUsername}_${crypto.randomInt(100, 999)}`;
          tries++;
        }
        const vaultId = await sec.assignUniqueVaultId(db, email);
        const { salt, hash } = sec.hashPassword(crypto.randomBytes(16).toString('hex'));
        user = {
          id: 'u_g_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex'),
          vaultId,
          username,
          fullName,
          email,
          phone: '',
          city: 'India',
          salt,
          hash,
          pinSalt: null,
          pinHash: null,
          kycTier: 'Google Verified',
          trustScore: 99,
          createdAt: Date.now()
        };
        await db.createUser(user);
      }
      const { token, expiresAt } = sec.createSessionToken(user.id);
      await db.saveSession(token, user.id, expiresAt);
      await db.logAudit('google_login', user.fullName, user.vaultId, null, { email }, getIp(req));
      return sendJson(res, 200, { ok: true, token, user: sec.sanitizeUser(user) });
    } catch (err) {
      return sendJson(res, 401, { ok: false, error: err.message || 'Google verification failed.' });
    }
  }

  // GET /api/auth/me
  if (p === '/api/auth/me' && req.method === 'GET') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Session expired or invalid.' });
    const allAgrs = await db.getAgreements();
    const quota = sec.computeMonthlyQuota(user, allAgrs);
    const creditScore = sec.computeCreditScore(user, allAgrs);
    return sendJson(res, 200, { ok: true, user: sec.sanitizeUser(user), quota, creditScore });
  }

  // GET /api/users/lookup?q=... (Exact lookup by Vault ID, Phone, Email, or Username)
  if (p === '/api/users/lookup' && req.method === 'GET') {
    const rawQ = (u.searchParams.get('q') || '').trim();
    if (!rawQ) return sendJson(res, 400, { ok: false, error: 'Query parameter q is required' });
    const phone10 = sec.normalizePhone10(rawQ);
    const normalizedQ = db.normalizeVaultId ? db.normalizeVaultId(rawQ) : rawQ;

    let found = (await db.getUserByVaultId(rawQ)) ||
      (await db.getUserByVaultId(normalizedQ)) ||
      (await db.getUserByUsernameOrEmail(rawQ)) ||
      (phone10 ? await db.getUserByUsernameOrEmail(phone10) : null);

    // Fallback search across users by partial name if nothing matched exact ID/phone/email
    if (!found && rawQ.length >= 3) {
      const all = await db.getUsers();
      const ql = rawQ.toLowerCase();
      found = all.find(x => (x.fullName || '').toLowerCase().includes(ql) || (x.vaultId || '').toLowerCase().includes(ql)) || null;
    }

    if (!found) return sendJson(res, 200, { ok: true, found: false });

    const agreements = await db.getAgreements();
    const creditScore = sec.computeCreditScore(found, agreements);
    return sendJson(res, 200, {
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
        kycTier: found.kycTier || 'Verified Member',
        creditScore
      }
    });
  }

  // GET /api/users/search?q=... (List matching verified members for quick select)
  if (p === '/api/users/search' && req.method === 'GET') {
    const requester = await resolveUser(db, req);
    if (!requester) return sendJson(res, 401, { ok: false, error: 'Sign in required to search users.' });
    const rawQ = (u.searchParams.get('q') || '').trim().toLowerCase();
    const all = await db.getUsers();
    const agrs = await db.getAgreements();
    const filtered = all.filter(x => {
      if (x.id === requester.id) return false;
      if (!rawQ) return true;
      return (x.vaultId || '').toLowerCase().includes(rawQ) ||
        (x.fullName || '').toLowerCase().includes(rawQ) ||
        (x.email || '').toLowerCase().includes(rawQ) ||
        (x.phone || '').includes(rawQ.replace(/[^0-9]/g, '') || '__none__');
    }).slice(0, 12);

    return sendJson(res, 200, {
      ok: true,
      users: filtered.map(x => ({
        vaultId: x.vaultId,
        fullName: x.fullName,
        email: x.email,
        phone: x.phone || '',
        upiId: x.upiId || '',
        kycTier: x.kycTier || 'Verified Member',
        creditScore: sec.computeCreditScore(x, agrs)
      }))
    });
  }

  // POST /api/users/profile
  if (p === '/api/users/profile' && req.method === 'POST') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    const body = await readBody(req);
    const fields = {
      fullName: body.fullName !== undefined ? String(body.fullName).trim() : undefined,
      phone: body.phone !== undefined ? (sec.normalizePhone10(body.phone) || String(body.phone).trim()) : undefined,
      city: body.city !== undefined ? String(body.city).trim() : undefined,
      upiId: body.upiId !== undefined ? String(body.upiId).trim() : undefined,
      qrCode: body.qrCode !== undefined ? String(body.qrCode).trim() : undefined
    };
    await db.updateUserProfile(user.id, fields);
    const updated = await db.getUserById(user.id);
    return sendJson(res, 200, { ok: true, user: sec.sanitizeUser(updated || { ...user, ...fields }) });
  }

  // GET / POST / DELETE /api/contacts
  if (p === '/api/contacts') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, contacts: await db.getUserContacts(user.id) });
    }
    if (req.method === 'POST') {
      const body = await readBody(req);
      const saved = await db.saveUserContact(user.id, body);
      return sendJson(res, 200, { ok: true, contact: saved });
    }
  }

  if (p.startsWith('/api/contacts/') && req.method === 'DELETE') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    const contactId = decodeURIComponent(p.replace('/api/contacts/', ''));
    await db.deleteUserContact(user.id, contactId);
    return sendJson(res, 200, { ok: true });
  }

  // Founder Directory & Broadcast Updates
  if (p === '/api/admin/users' && req.method === 'GET') {
    const requester = await resolveUser(db, req);
    if (!requester || (requester.email || '').toLowerCase() !== sec.FOUNDER_EMAIL) {
      return sendJson(res, 403, { ok: false, error: 'Founder authentication required.' });
    }
    const allUsers = await db.getUsers();
    return sendJson(res, 200, {
      ok: true,
      cloudConnected: db.isCloudConnected(),
      cloudError: db.getLastCloudError ? db.getLastCloudError() : null,
      total: allUsers.length,
      users: allUsers.map(x => ({
        id: x.id,
        fullName: x.fullName || x.username || 'Member',
        username: x.username,
        email: x.email || '',
        phone: x.phone || '',
        vaultId: x.vaultId || '',
        city: x.city || '',
        createdAt: x.createdAt || null
      }))
    });
  }

  if (p === '/api/admin/broadcast' && req.method === 'POST') {
    const requester = await resolveUser(db, req);
    if (!requester || (requester.email || '').toLowerCase() !== sec.FOUNDER_EMAIL) {
      return sendJson(res, 403, { ok: false, error: 'Founder authentication required.' });
    }
    const body = await readBody(req);
    const subject = String(body.subject || '[Thinkable Vault] Platform Update').trim();
    const msgText = String(body.message || '').trim();
    const targetEmail = String(body.recipientEmail || 'ALL').trim().toLowerCase();
    if (!msgText) return sendJson(res, 400, { ok: false, error: 'Message content is required.' });
    const safeHtml = `<div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;padding:14px;font-size:14px;color:#1e293b;line-height:1.65;white-space:pre-line">${msgText.replace(/[<>&]/g, c => ({ '<': '&lt;', '>': '&gt;', '&': '&amp;' }[c]))}</div>`;
    const allUsers = await db.getUsers();
    const targets = targetEmail === 'all'
      ? allUsers.filter(x => x.email && x.email.includes('@') && !x.email.endsWith('@phone.thinkable.vault'))
      : allUsers.filter(x => (x.email || '').toLowerCase() === targetEmail);

    for (const t of targets) {
      mailer.notifyBroadcast({ recipientEmail: t.email, recipientName: t.fullName, subject, messageHtml: safeHtml });
    }
    if (typeof mailer.flushQueue === 'function') await mailer.flushQueue(4500);
    return sendJson(res, 200, { ok: true, queuedCount: targets.length, recipients: targets.map(t => t.email) });
  }

  return false;
}

module.exports = {
  resolveUser,
  sendJson,
  handleAuthRoute
};
