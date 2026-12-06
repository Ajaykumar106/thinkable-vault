/**
 * Thinkable Vault — Security, Auth Tokens, Risk Warning & Credit Scoring Engine
 */
const crypto = require('node:crypto');

const FOUNDER_EMAIL = 'ajaykumarmahto803@gmail.com';
const AUTH_SECRET = process.env.AUTH_SECRET || process.env.SESSION_SECRET || 'thinkable_vault_secure_token_secret_salt_2026';
const FREE_MONTHLY_LIMIT = 10;

function safeEqualHex(a, b) {
  if (!a || !b || a.length !== b.length) return false;
  try {
    return crypto.timingSafeEqual(Buffer.from(a, 'hex'), Buffer.from(b, 'hex'));
  } catch {
    return false;
  }
}

function hashPassword(password, salt = crypto.randomBytes(16).toString('hex')) {
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return { salt, hash };
}

function verifyPassword(password, salt, storedHash) {
  if (!password || !salt || !storedHash) return false;
  const hash = crypto.pbkdf2Sync(password, salt, 1000, 64, 'sha512').toString('hex');
  return safeEqualHex(hash, storedHash);
}

function createSessionToken(userId, durationMs = 180 * 864e5) {
  const expiresAt = Date.now() + durationMs;
  const payload = `${userId}.${expiresAt}`;
  const sig = crypto.createHmac('sha256', AUTH_SECRET).update(payload).digest('hex');
  return { token: `v1.${payload}.${sig}`, expiresAt };
}

function verifySignedToken(token) {
  if (!token || typeof token !== 'string' || !token.startsWith('v1.')) return null;
  const parts = token.split('.');
  if (parts.length !== 4) return null;
  const [, userId, expiresAtStr, sig] = parts;
  const expiresAt = Number(expiresAtStr);
  if (!expiresAt || expiresAt < Date.now()) return null;
  const expectedSig = crypto.createHmac('sha256', AUTH_SECRET).update(`${userId}.${expiresAtStr}`).digest('hex');
  if (!safeEqualHex(sig, expectedSig)) return null;
  return { userId, expires: expiresAt };
}

function getBearerToken(req) {
  const auth = req.headers['authorization'];
  if (auth && auth.startsWith('Bearer ')) return auth.slice(7).trim();
  try {
    const u = new URL(req.url, 'http://localhost');
    return u.searchParams.get('token');
  } catch {
    return null;
  }
}

function sanitizeUser(user) {
  if (!user) return null;
  const { salt: _, hash: __, pinSalt: ___, pinHash: ____, password_salt: _____, password_hash: ______, ...safe } = user;
  return safe;
}

function deterministicVaultId(seed) {
  if (!seed) return 'VID-' + crypto.randomInt(10000, 99999);
  const hash = crypto.createHash('sha256').update(String(seed).trim().toLowerCase()).digest();
  return 'VID-' + (10000 + (hash.readUInt32BE(0) % 90000));
}

async function assignUniqueVaultId(db, seed) {
  let vaultId = deterministicVaultId(seed);
  let tries = 0;
  while ((await db.getUserByVaultId(vaultId)) && tries < 10) {
    vaultId = 'VID-' + crypto.randomInt(10000, 99999);
    tries++;
  }
  return vaultId;
}

function normalizePhone10(raw) {
  let d = String(raw || '').replace(/[^0-9]/g, '');
  if (d.length === 12 && d.startsWith('91')) d = d.slice(2);
  if (d.length === 11 && d.startsWith('0')) d = d.slice(1);
  return /^[6-9]\d{9}$/.test(d) ? d : '';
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
  return safeEqualHex(sig, expected);
}

async function sendSmsOtp(phone10, otp) {
  const fast2smsKey = (process.env.FAST2SMS_API_KEY || '').trim();
  if (fast2smsKey) {
    const res = await fetch('https://www.fast2sms.com/dev/bulkV2', {
      method: 'POST',
      headers: { authorization: fast2smsKey, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        route: 'q',
        message: `Your Thinkable Vault OTP is ${otp}. Valid 10 mins.`,
        language: 'english',
        flash: 0,
        numbers: phone10
      })
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.return === true) return { delivered: true, gateway: 'fast2sms', mode: 'sms_sent' };
    throw new Error(data.message || 'Fast2SMS failed');
  }

  const msg91Key = (process.env.MSG91_AUTH_KEY || '').trim();
  const msg91Tpl = (process.env.MSG91_OTP_TEMPLATE_ID || '').trim();
  if (msg91Key && msg91Tpl) {
    const res = await fetch(`https://control.msg91.com/api/v5/otp?template_id=${encodeURIComponent(msg91Tpl)}&mobile=91${phone10}&otp=${encodeURIComponent(otp)}`, {
      method: 'POST',
      headers: { authkey: msg91Key }
    });
    const data = await res.json().catch(() => ({}));
    if (res.ok && data.type === 'success') return { delivered: true, gateway: 'msg91', mode: 'sms_sent' };
    throw new Error(data.message || 'MSG91 failed');
  }

  return { delivered: false, gateway: 'none', mode: 'test_otp_preview' };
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

function isAgreementParticipant(a, user) {
  if (!a || !user) return false;
  const uEmail = (user.email || '').toLowerCase();
  const uVid = (user.vaultId || '').toUpperCase();
  const uName = (user.fullName || '').toLowerCase();
  const uUser = (user.username || '').toLowerCase();
  if (uEmail && uEmail === FOUNDER_EMAIL) return true;
  return a.creatorId === user.id ||
    (uUser && a.createdBy && a.createdBy.toLowerCase() === uUser) ||
    matchVid(a.partyAVaultId, uVid) ||
    matchVid(a.partyBVaultId, uVid) ||
    (uEmail && ((a.partyAEmail || '').toLowerCase() === uEmail || (a.partyBEmail || '').toLowerCase() === uEmail)) ||
    (uName && ((a.partyA || '').toLowerCase() === uName || (a.partyB || '').toLowerCase() === uName));
}

function filterAgreementsForUser(list, user) {
  if (!user) return [];
  return (list || []).filter(a => isAgreementParticipant(a, user));
}

function computeMonthlyQuota(user, agreements = []) {
  if (!user) return { plan: 'free', month: new Date().toISOString().slice(0, 7), limit: FREE_MONTHLY_LIMIT, used: 0, remaining: FREE_MONTHLY_LIMIT };
  const ym = new Date().toISOString().slice(0, 7);
  const uVid = (user.vaultId || '').toUpperCase();
  const uEmail = (user.email || '').toLowerCase();
  const used = agreements.filter(a => {
    if (!a || !a.created) return false;
    const aYm = new Date(Number(a.created)).toISOString().slice(0, 7);
    if (aYm !== ym) return false;
    return a.creatorId === user.id ||
      (user.username && a.createdBy === user.username) ||
      (uVid && matchVid(a.partyAVaultId, uVid)) ||
      (uEmail && a.partyAEmail && a.partyAEmail.toLowerCase() === uEmail);
  }).length;
  const plan = user.plan || 'free';
  const limit = plan === 'pro' ? null : FREE_MONTHLY_LIMIT;
  return { plan, month: ym, limit, used, remaining: limit === null ? null : Math.max(0, limit - used) };
}

/**
 * Behavioral Trust Score (300 - 900) without needing PAN card.
 * Driven by verified payments, overdue instalments, active exposure, and partner feedback.
 */
function computeCreditScore(user, agreements = []) {
  if (!user) return { score: 750, tier: 'GOOD', badgeText: 'Reliable', settledCount: 0, activeCount: 0, overdueCount: 0, totalBorrowed: 0, totalRepaid: 0, avgRating: null, repaymentRate: 100 };
  const uVid = (user.vaultId || '').toUpperCase();
  const uEmail = (user.email || '').toLowerCase();
  const uName = (user.fullName || '').toLowerCase();

  let score = 740;
  let totalBorrowed = 0;
  let totalRepaid = 0;
  let onTimePayments = 0;
  let overdueCount = 0;
  let settledCount = 0;
  let activeCount = 0;
  let ratingSum = 0;
  let ratingCnt = 0;
  const now = Date.now();

  for (const a of agreements) {
    const isPartyB = (uVid && matchVid(a.partyBVaultId, uVid)) || (uEmail && (a.partyBEmail || '').toLowerCase() === uEmail) || (uName && (a.partyB || '').toLowerCase() === uName);
    const isPartyA = (uVid && matchVid(a.partyAVaultId, uVid)) || (uEmail && (a.partyAEmail || '').toLowerCase() === uEmail) || (uName && (a.partyA || '').toLowerCase() === uName);
    if (!isPartyB && !isPartyA) continue;

    // Collect post-project feedback directed at this user
    if (Array.isArray(a.dossier)) {
      for (const d of a.dossier) {
        if (d && d.kind === 'feedback' && d.targetVaultId && matchVid(d.targetVaultId, uVid)) {
          const r = Number(d.rating || 0);
          if (r >= 1 && r <= 5) {
            ratingSum += r;
            ratingCnt++;
            score += (r - 3) * 15;
          }
        }
      }
    }

    if (!isPartyB) continue;
    const total = Number(a.amount || 0);
    let paid = 0;
    const reps = Array.isArray(a.payments) ? a.payments : [];
    for (const p of reps) {
      if (p.status === 'VERIFIED' || p.status === 'PAID') {
        paid += Number(p.amt || p.amount || 0);
        onTimePayments++;
        score += 12;
      }
    }
    const insts = Array.isArray(a.installments) ? a.installments : [];
    for (const inst of insts) {
      if (inst.status !== 'paid' && inst.status !== 'VERIFIED') {
        const dueTs = inst.dueDate ? new Date(inst.dueDate).getTime() : 0;
        if (dueTs > 0 && dueTs < now) {
          overdueCount++;
          const daysLate = Math.max(1, Math.floor((now - dueTs) / 864e5));
          score -= Math.min(85, 25 + daysLate * 2);
        }
      }
    }
    if (a.due && paid < total - 1 && a.sigA && a.sigB) {
      const dueTs = new Date(a.due).getTime();
      if (dueTs > 0 && dueTs < now && insts.length === 0) {
        overdueCount++;
        score -= 35;
      }
    }

    totalBorrowed += total;
    totalRepaid += paid;
    if (a.sigA && a.sigB) {
      if (total > 0 && paid >= total - 1) {
        settledCount++;
        score += 25;
      } else {
        activeCount++;
      }
    }
  }

  score = Math.max(300, Math.min(900, Math.round(score)));
  let tier = 'GOOD';
  let tierColor = '#2563eb';
  let badgeText = 'Reliable Member';
  if (score >= 780) { tier = 'EXCELLENT'; tierColor = '#059669'; badgeText = 'High Trust (Verified Track Record)'; }
  else if (score >= 690) { tier = 'GOOD'; tierColor = '#2563eb'; badgeText = 'Good Standing'; }
  else if (score >= 600) { tier = 'MODERATE'; tierColor = '#d97706'; badgeText = 'Caution Advised'; }
  else { tier = 'HIGH_RISK'; tierColor = '#dc2626'; badgeText = 'High Risk — Upfront Split Recommended'; }

  const repaymentRate = totalBorrowed > 0 ? Math.min(100, Math.round((totalRepaid / totalBorrowed) * 100)) : 100;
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
    overdueCount,
    avgRating: ratingCnt > 0 ? Number((ratingSum / ratingCnt).toFixed(1)) : null,
    ratingCount: ratingCnt,
    repaymentRate
  };
}

/**
 * Pre-Deal Risk & Warning Check (Deterministic AI Advisor + Warning Gate BEFORE sending).
 */
function analyzeDealRisk({ counterparty, agreements = [], amount = 0, repaymentMode = 'bullet' }) {
  const warnings = [];
  let riskLevel = 'low';

  if (!counterparty) {
    riskLevel = 'high';
    warnings.push('Counterparty has no verified Vault account yet — search and select a registered 5-digit Vault ID or phone first.');
    return { riskLevel, score: null, warnings, recommendation: 'Ask counterparty to sign in with Phone OTP or Google before sending money.' };
  }

  const cs = computeCreditScore(counterparty, agreements);
  const amt = Number(amount || 0);

  if (!counterparty.phone && (!counterparty.email || counterparty.email.endsWith('@phone.thinkable.vault'))) {
    warnings.push('Counterparty only verified one channel (add both email & mobile for stronger proof & PDF delivery).');
  }
  if (cs.overdueCount > 0) {
    riskLevel = 'high';
    warnings.push(`Warning: Counterparty currently has ${cs.overdueCount} overdue commitment(s) in Thinkable Vault.`);
  }
  if (cs.score < 640) {
    riskLevel = 'high';
    warnings.push(`Low Trust Score (${cs.score}/900). Use 50/50 Half-Half instalments or upfront milestone verification instead of full lump-sum credit.`);
  } else if (cs.score < 700 || cs.activeCount >= 2) {
    if (riskLevel === 'low') riskLevel = 'medium';
    warnings.push(`Counterparty has ${cs.activeCount} active unsettled deal(s). Split payment into milestones or Half-Half schedule.`);
  }
  if (amt >= 25000 && repaymentMode === 'bullet' && cs.settledCount === 0) {
    if (riskLevel === 'low') riskLevel = 'medium';
    warnings.push('Large amount (₹25,000+) with no completed history — switching to 50/50 Half-Half or Milestone split reduces default risk.');
  }

  const recommendation = riskLevel === 'high'
    ? 'High Risk: Split into 50/50 milestones & collect first confirmation before releasing full scope/funds.'
    : riskLevel === 'medium'
      ? 'Moderate Risk: Prefer Half-Half / Milestone payouts and set an auto-reminder 24h before due date.'
      : 'Low Risk: Counterparty history looks clean. Auto-alerts and PDF proof will track every payment.';

  return { riskLevel, score: cs.score, tier: cs.tier, badgeText: cs.badgeText, creditProfile: cs, warnings, recommendation };
}

/**
 * Scan user's deals for Upcoming (<= 48h) or Overdue Alerts.
 */
function computeDueAlerts(agreements = []) {
  const now = Date.now();
  const in48h = now + 48 * 3600 * 1000;
  const alerts = [];

  for (const a of agreements) {
    if (!a || !a.sigA || !a.sigB) continue;
    const total = Number(a.amount || 0);
    const verifiedPaid = (a.payments || []).filter(p => p.status === 'VERIFIED' || p.status === 'PAID').reduce((s, p) => s + Number(p.amt || p.amount || 0), 0);
    if (total > 0 && verifiedPaid >= total - 1) continue;

    const remaining = Math.max(0, total - verifiedPaid);
    const insts = Array.isArray(a.installments) ? a.installments : [];
    const nextInst = insts.find(x => x.status !== 'paid' && x.status !== 'VERIFIED');
    const dueStr = nextInst?.dueDate || a.due;
    if (!dueStr) continue;
    const dueTs = new Date(dueStr).getTime();
    if (!dueTs) continue;

    if (dueTs < now) {
      const daysLate = Math.max(1, Math.floor((now - dueTs) / 864e5));
      alerts.push({
        id: a.id,
        title: a.title,
        severity: 'overdue',
        remaining,
        dueDate: dueStr,
        message: `${a.id}: ₹${remaining.toLocaleString('en-IN')} overdue by ${daysLate} day(s). Send pre-escalation reminder or PDF notice.`
      });
    } else if (dueTs <= in48h) {
      const hoursLeft = Math.max(1, Math.ceil((dueTs - now) / 3600000));
      alerts.push({
        id: a.id,
        title: a.title,
        severity: 'upcoming',
        remaining,
        dueDate: dueStr,
        message: `${a.id}: ₹${remaining.toLocaleString('en-IN')} due in ~${hoursLeft}h (${dueStr}).`
      });
    }
  }
  return alerts;
}

module.exports = {
  FOUNDER_EMAIL,
  FREE_MONTHLY_LIMIT,
  hashPassword,
  verifyPassword,
  createSessionToken,
  verifySignedToken,
  getBearerToken,
  sanitizeUser,
  assignUniqueVaultId,
  normalizePhone10,
  createSignedOtpToken,
  verifySignedOtpToken,
  sendSmsOtp,
  matchVid,
  isAgreementParticipant,
  filterAgreementsForUser,
  computeMonthlyQuota,
  computeCreditScore,
  analyzeDealRisk,
  computeDueAlerts
};
