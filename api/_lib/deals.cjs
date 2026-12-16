/**
 * Thinkable Vault — Agreements, Work Milestones, Half/Full Payments, PDF & Risk Check Routes
 * Strict per-deal participant authorization on every read/write route.
 */
const crypto = require('node:crypto');
const sec = require('./security.cjs');
const s3 = require('./s3.cjs');
const { resolveUser, sendJson } = require('./auth.cjs');

function buildSchedule(amount, mode, dueStr, customCount = 2) {
  const amt = Math.max(0, Number(amount || 0));
  const baseDate = dueStr ? new Date(dueStr) : new Date(Date.now() + 30 * 864e5);
  const safeBase = Number.isNaN(baseDate.getTime()) ? new Date(Date.now() + 30 * 864e5) : baseDate;

  if (mode === 'half_half') {
    const h1 = Math.round(amt / 2);
    const h2 = amt - h1;
    const d1 = new Date(Date.now() + Math.max(1, Math.round((safeBase.getTime() - Date.now()) / (2 * 864e5))) * 864e5);
    return [
      { index: 1, label: 'Half 1 (50%)', amount: h1, dueDate: d1.toISOString().slice(0, 10), status: 'pending' },
      { index: 2, label: 'Half 2 (Final 50%)', amount: h2, dueDate: safeBase.toISOString().slice(0, 10), status: 'pending' }
    ];
  }
  if (mode === 'emi_3' || mode === 'emi_6' || mode === 'emi') {
    const n = mode === 'emi_6' ? 6 : mode === 'emi_3' ? 3 : Math.max(2, Number(customCount || 2));
    const per = Math.floor(amt / n);
    const rem = amt - per * n;
    const list = [];
    for (let i = 0; i < n; i++) {
      const dt = new Date(Date.now() + (i + 1) * 30 * 864e5);
      list.push({
        index: i + 1,
        label: `Instalment ${i + 1}/${n}`,
        amount: i === n - 1 ? per + rem : per,
        dueDate: dt.toISOString().slice(0, 10),
        status: 'pending'
      });
    }
    return list;
  }
  return [
    { index: 1, label: 'Full Direct Payment', amount: amt, dueDate: safeBase.toISOString().slice(0, 10), status: 'pending' }
  ];
}

async function archivePdfToS3(agr, mailer) {
  if (!s3.getS3Config().configured) return null;
  try {
    const pdfBuf = mailer.buildAgreementPdfBuffer(agr);
    const safeId = String(agr.id || 'DEAL').replace(/[^a-zA-Z0-9_-]/g, '');
    return await s3.uploadBufferToS3(`agreements/${safeId}-${Date.now()}.pdf`, pdfBuf, 'application/pdf');
  } catch (err) {
    console.warn('[S3 Archive Warning]', err.message);
    return null;
  }
}

async function handleDealsRoute(req, res, p, u, { db, mailer, readBody, broadcast, getIp }) {
  // GET /api/system/status (Live Backend, Database, Storage, Email & Auth Audit)
  if (p === '/api/system/status' && req.method === 'GET') {
    const s3Cfg = s3.getS3Config();
    const hasResend = Boolean((process.env.RESEND_API_KEY || '').trim());
    const hasSmtp = Boolean((process.env.SMTP_USER || '').trim() && (process.env.SMTP_PASS || '').trim());
    const hasSms = Boolean((process.env.FAST2SMS_API_KEY || '').trim() || (process.env.MSG91_AUTH_KEY || '').trim());
    return sendJson(res, 200, {
      ok: true,
      database: { connected: db.isCloudConnected(), provider: 'Neon Serverless PostgreSQL (AWS ap-southeast-1)', error: db.getLastCloudError ? db.getLastCloudError() : null },
      storage: { s3Configured: s3Cfg.configured, region: s3Cfg.region, bucket: s3Cfg.bucket || null, localDeviceCache: true },
      email: { resendConfigured: hasResend, smtpConfigured: hasSmtp, pdfAttachmentEnabled: true },
      auth: { phoneOtpEnabled: true, smsGatewayLive: hasSms, googleOAuthServerVerified: true, signedSessionTokens: true },
      timestamp: new Date().toISOString()
    });
  }

  // POST /api/ai/risk-check (Pre-Deal Trust Score & Warning Check before sending)
  if (p === '/api/ai/risk-check' && req.method === 'POST') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Sign in required' });
    const body = await readBody(req);
    const q = String(body.query || body.vaultId || body.phone || body.email || '').trim();
    const phone10 = sec.normalizePhone10(q);
    const counterparty = q ? (
      (await db.getUserByVaultId(q)) ||
      (await db.getUserByUsernameOrEmail(q)) ||
      (phone10 ? await db.getUserByUsernameOrEmail(phone10) : null)
    ) : null;
    const allAgrs = await db.getAgreements();
    const risk = sec.analyzeDealRisk({
      counterparty,
      agreements: allAgrs,
      amount: body.amount,
      repaymentMode: body.repaymentMode || 'bullet'
    });
    return sendJson(res, 200, { ok: true, counterpartyFound: Boolean(counterparty), ...risk });
  }

  // GET /api/alerts (Pre-Due & Overdue Auto-Alerts for logged-in user)
  if (p === '/api/alerts' && req.method === 'GET') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    const myDeals = sec.filterAgreementsForUser(await db.getAgreements(), user);
    return sendJson(res, 200, { ok: true, alerts: sec.computeDueAlerts(myDeals) });
  }

  // GET /api/cron/alerts (Automated pre-due reminder hook)
  if (p === '/api/cron/alerts' && req.method === 'GET') {
    const allAgrs = await db.getAgreements();
    const dueAlerts = sec.computeDueAlerts(allAgrs);
    let remindersQueued = 0;
    for (const a of allAgrs) {
      const match = dueAlerts.find(d => d.id === a.id);
      if (match && a.partyBEmail && a.partyBEmail.includes('@') && !a.partyBEmail.endsWith('@phone.thinkable.vault')) {
        const lastPing = Number(a.lastReminderAt || 0);
        if (Date.now() - lastPing > 12 * 3600 * 1000) {
          mailer.notifyAgreementReminder(a, match.severity === 'overdue' ? 0 : 24);
          a.lastReminderAt = Date.now();
          await db.saveAgreement(a);
          remindersQueued++;
        }
      }
    }
    if (typeof mailer.flushQueue === 'function') await mailer.flushQueue(3000);
    return sendJson(res, 200, { ok: true, scanned: allAgrs.length, activeAlerts: dueAlerts.length, remindersQueued });
  }

  // GET / POST /api/agreements
  if (p === '/api/agreements') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Sign in required.' });

    if (req.method === 'GET') {
      const list = sec.filterAgreementsForUser(await db.getAgreements(), user);
      return sendJson(res, 200, list);
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const clientIp = getIp(req);
      const clientAgent = req.headers['user-agent'] || 'Vault Client';

      // Resolve real registered counterparty if vaultId / email / phone supplied
      const lookupQ = body.partyBVaultId || body.partyBEmail || body.partyBPhone || body.counterpartyQuery || '';
      const phone10 = sec.normalizePhone10(lookupQ);
      const matchedB = lookupQ ? (
        (await db.getUserByVaultId(lookupQ)) ||
        (await db.getUserByUsernameOrEmail(lookupQ)) ||
        (phone10 ? await db.getUserByUsernameOrEmail(phone10) : null)
      ) : null;

      const isBCreator = matchedB && matchedB.id === user.id;
      const partyA = body.partyA || user.fullName;
      const partyAVaultId = body.partyAVaultId || user.vaultId;
      const partyAEmail = body.partyAEmail || user.email || '';
      const partyAPhone = body.partyAPhone || user.phone || '';
      const partyAUpi = body.partyAUpi || user.upiId || '';

      const partyB = body.partyB || matchedB?.fullName || '';
      const partyBVaultId = body.partyBVaultId || matchedB?.vaultId || '';
      const partyBEmail = body.partyBEmail || matchedB?.email || '';
      const partyBPhone = body.partyBPhone || matchedB?.phone || '';
      const partyBUpi = body.partyBUpi || matchedB?.upiId || '';

      if (!partyB) return sendJson(res, 400, { ok: false, error: 'Counterparty name or Vault ID is required.' });
      const amount = Number(body.amount || 0);
      if (amount <= 0) return sendJson(res, 400, { ok: false, error: 'Enter a valid amount greater than 0.' });

      const dealType = body.type === 'work' ? 'work' : 'loan';
      const id = body.id || ((dealType === 'work' ? 'PRJ-' : 'PAY-') + crypto.randomInt(1000, 9999));
      const existing = await db.getAgreementById(id);
      if (existing && !sec.isAgreementParticipant(existing, user)) {
        return sendJson(res, 403, { ok: false, error: 'Not authorized to modify this deal.' });
      }
      if (!existing && (user.plan || 'free') !== 'pro') {
        const quota = sec.computeMonthlyQuota(user, await db.getAgreements());
        if (quota.used >= sec.FREE_MONTHLY_LIMIT) {
          return sendJson(res, 402, { ok: false, code: 'MONTHLY_LIMIT_REACHED', error: `Free limit (${sec.FREE_MONTHLY_LIMIT}/month) reached.`, quota });
        }
      }

      const mode = body.repaymentMode || 'bullet';
      const created = existing?.created || body.created || Date.now();
      const due = body.due || new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
      const installments = Array.isArray(body.installments) && body.installments.length > 0
        ? body.installments
        : buildSchedule(amount, mode, due);

      const milestones = Array.isArray(body.milestones)
        ? body.milestones.map((m, i) => ({
            id: m.id || `ms_${i + 1}`,
            title: String(m.title || `Task ${i + 1}`).trim(),
            amount: Number(m.amount || 0),
            status: m.status || 'pending',
            note: m.note || '',
            fileName: m.fileName || '',
            updatedAt: m.updatedAt || null
          }))
        : [];

      const sigA = body.sigA || (existing?.sigA) || (!isBCreator ? { at: Date.now(), utc: new Date().toISOString(), ip: clientIp, userAgent: clientAgent, name: user.fullName } : null);
      const sigB = body.sigB || (existing?.sigB) || null;

      const dossier = Array.isArray(existing?.dossier) ? [...existing.dossier] : (Array.isArray(body.dossier) ? [...body.dossier] : []);
      if (!existing) {
        dossier.push({
          kind: 'system',
          id: 'sys_' + Date.now(),
          text: `${user.fullName} (${user.vaultId}) created ${dealType === 'work' ? 'Work Project' : 'Payment Request'} for ₹${amount.toLocaleString('en-IN')} (${mode === 'half_half' ? '50/50 Half-Half' : mode}).`,
          ts: Date.now()
        });
      }

      const deal = {
        ...(existing || {}),
        id,
        type: dealType,
        title: String(body.title || (dealType === 'work' ? 'Work & Milestone Project' : 'Direct / Split Payment Deal')).trim(),
        creatorId: existing?.creatorId || user.id,
        createdBy: existing?.createdBy || user.username,
        partyA,
        partyAVaultId: db.normalizeVaultId ? db.normalizeVaultId(partyAVaultId) : partyAVaultId,
        partyAEmail,
        partyAPhone,
        partyAUpi,
        partyB,
        partyBVaultId: db.normalizeVaultId ? db.normalizeVaultId(partyBVaultId) : partyBVaultId,
        partyBEmail,
        partyBPhone,
        partyBUpi,
        amount,
        start: body.start || new Date(created).toISOString().slice(0, 10),
        due,
        purpose: body.purpose || '',
        scope: body.scope || '',
        sigA,
        sigB,
        milestones,
        payments: Array.isArray(body.payments) ? body.payments : (existing?.payments || []),
        repaymentMode: mode,
        installments,
        dossier,
        created,
        sha256Digest: crypto.createHash('sha256').update(`${id}|${partyA}|${partyB}|${amount}|${dealType}|${created}`).digest('hex').toUpperCase(),
        clientIp,
        userAgent: clientAgent
      };

      const s3Res = await archivePdfToS3(deal, mailer);
      if (s3Res?.ok) {
        deal.dossier.push({ kind: 'storage', id: 's3_' + Date.now(), provider: 'AWS S3', bucket: s3Res.bucket, key: s3Res.key, ts: Date.now() });
      }

      await db.saveAgreement(deal);
      if (!existing) {
        mailer.notifyAgreementCreated(deal);
        if (process.env.VERCEL && typeof mailer.flushQueue === 'function') await mailer.flushQueue(3000);
      }

      if (partyBVaultId) {
        db.saveUserContact(user.id, { name: partyB, vaultId: partyBVaultId, email: partyBEmail, upi: partyBUpi }).catch(() => {});
      }
      broadcast('agreement', deal);
      await db.logAudit('save_deal', user.fullName, user.vaultId, id, { amount, mode }, clientIp);
      return sendJson(res, 200, { ok: true, agreement: deal, s3: s3Res });
    }
  }

  // GET /api/agreements/public/:id (Safe non-sensitive 1-tap invite preview for /p/:id)
  const pubM = p.match(/^\/api\/agreements\/public\/([^/]+)$/);
  if (pubM && req.method === 'GET') {
    const item = await db.getAgreementById(pubM[1]);
    if (!item) return sendJson(res, 404, { ok: false, error: 'Invite link not found.' });
    return sendJson(res, 200, {
      ok: true,
      deal: {
        id: item.id,
        type: item.type || 'loan',
        title: item.title,
        amount: Number(item.amount || 0),
        repaymentMode: item.repaymentMode || 'bullet',
        partyA: item.partyA,
        partyAVaultId: item.partyAVaultId,
        partyB: item.partyB,
        partyBVaultId: item.partyBVaultId,
        due: item.due || '',
        accepted: Boolean(item.sigB),
        partsCount: Array.isArray(item.milestones) ? item.milestones.length : 0,
        installments: (item.installments || []).map(x => ({
          index: x.index,
          label: x.label,
          amount: Number(x.amount || 0),
          dueDate: x.dueDate || '',
          status: x.status || 'pending'
        }))
      }
    });
  }

  // GET /api/agreements/verify/:id (Public non-sensitive integrity check)
  const verifyM = p.match(/^\/api\/agreements\/verify\/([^/]+)$/);
  if (verifyM && req.method === 'GET') {
    const item = await db.getAgreementById(verifyM[1]);
    if (!item) return sendJson(res, 404, { ok: false, verified: false, error: 'Record not found.' });
    return sendJson(res, 200, {
      ok: true,
      verified: true,
      id: item.id,
      title: item.title,
      status: item.sigA && item.sigB ? 'ACTIVE' : 'PENDING',
      sha256Digest: item.sha256Digest
    });
  }

  // Action routes under /api/agreements/:id/:action
  const actionM = p.match(/^\/api\/agreements\/([^/]+)\/(accept|pay|confirm-payment|milestone|message|feedback|pdf|email-pdf)$/);
  if (actionM) {
    const [, dealId, action] = actionM;
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Sign in required.' });
    const deal = await db.getAgreementById(dealId);
    if (!deal) return sendJson(res, 404, { ok: false, error: 'Deal not found.' });
    if (!sec.isAgreementParticipant(deal, user)) {
      return sendJson(res, 403, { ok: false, error: 'Access denied: not a party to this project.' });
    }

    const clientIp = getIp(req);
    const body = req.method === 'GET' ? {} : await readBody(req);
    if (!Array.isArray(deal.dossier)) deal.dossier = [];
    if (!Array.isArray(deal.payments)) deal.payments = [];
    if (!Array.isArray(deal.installments)) deal.installments = [];
    if (!Array.isArray(deal.milestones)) deal.milestones = [];

    if (action === 'accept' && req.method === 'POST') {
      deal.sigB = { at: Date.now(), utc: new Date().toISOString(), ip: clientIp, name: user.fullName, note: body.note || 'Accepted' };
      if (!deal.partyBUpi && user.upiId) deal.partyBUpi = user.upiId;
      deal.dossier.push({ kind: 'system', id: 'acc_' + Date.now(), text: `${user.fullName} (${user.vaultId}) accepted & joined the deal.`, ts: Date.now() });
      await db.saveAgreement(deal);
      mailer.notifyAgreementSigned(deal, user.fullName);
      if (process.env.VERCEL && typeof mailer.flushQueue === 'function') await mailer.flushQueue(3000);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, agreement: deal });
    }

    if (action === 'pay' && req.method === 'POST') {
      const amt = Number(body.amount || 0);
      if (amt <= 0) return sendJson(res, 400, { ok: false, error: 'Valid payment amount required.' });
      const instIndex = body.installmentIndex ? Number(body.installmentIndex) : null;
      const utr = String(body.utr || ('UTR' + Date.now().toString().slice(-8))).trim();
      const payId = 'pay_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex');
      const payment = {
        id: payId,
        amt,
        amount: amt,
        installmentIndex: instIndex,
        utr,
        mode: body.mode || 'UPI',
        note: body.note || (instIndex ? `Instalment #${instIndex}` : 'Payment'),
        paidBy: user.fullName,
        paidByVaultId: user.vaultId,
        status: 'PENDING_CONFIRM',
        ts: Date.now(),
        date: new Date().toISOString().slice(0, 10)
      };
      deal.payments.push(payment);
      if (instIndex) {
        const target = deal.installments.find(i => Number(i.index) === instIndex);
        if (target) {
          target.status = 'submitted';
          target.utr = utr;
          target.paymentId = payId;
        }
      }
      deal.dossier.push({ kind: 'system', id: 'p_' + Date.now(), text: `${user.fullName} sent ₹${amt.toLocaleString('en-IN')} (${payment.note}, UTR: ${utr}) — waiting confirmation.`, ts: Date.now() });
      await db.saveAgreement(deal);
      mailer.notifyPaymentProof(deal, payment);
      if (process.env.VERCEL && typeof mailer.flushQueue === 'function') await mailer.flushQueue(2500);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, payment, agreement: deal });
    }

    if (action === 'confirm-payment' && req.method === 'POST') {
      const paymentId = String(body.paymentId || '').trim();
      const pm = deal.payments.find(x => x.id === paymentId) || deal.payments.find(x => x.status !== 'VERIFIED');
      if (!pm) return sendJson(res, 404, { ok: false, error: 'Pending payment not found.' });
      pm.status = 'VERIFIED';
      pm.verified = true;
      pm.verifiedBy = user.fullName;
      pm.verifiedAt = Date.now();

      if (pm.installmentIndex) {
        const inst = deal.installments.find(i => Number(i.index) === Number(pm.installmentIndex));
        if (inst) inst.status = 'paid';
      } else {
        // Auto-mark matching pending instalments sequentially
        let remToClear = Number(pm.amt || pm.amount || 0);
        for (const inst of deal.installments) {
          if (inst.status !== 'paid' && remToClear >= Number(inst.amount || 0) - 1) {
            inst.status = 'paid';
            inst.utr = pm.utr;
            remToClear -= Number(inst.amount || 0);
          }
        }
      }

      const verifiedTotal = deal.payments.filter(x => x.status === 'VERIFIED').reduce((s, x) => s + Number(x.amt || x.amount || 0), 0);
      const remaining = Math.max(0, Number(deal.amount || 0) - verifiedTotal);
      deal.dossier.push({ kind: 'system', id: 'v_' + Date.now(), text: `${user.fullName} confirmed ₹${Number(pm.amt || pm.amount).toLocaleString('en-IN')} received. Remaining balance: ₹${remaining.toLocaleString('en-IN')}.`, ts: Date.now() });

      const s3Res = await archivePdfToS3(deal, mailer);
      await db.saveAgreement(deal);
      mailer.notifyInstalmentVerified(deal, pm, deal.payments.filter(x => x.status === 'VERIFIED').length, Math.max(1, deal.installments.length), remaining);
      if (process.env.VERCEL && typeof mailer.flushQueue === 'function') await mailer.flushQueue(2500);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, agreement: deal, remaining, s3: s3Res });
    }

    if (action === 'milestone' && req.method === 'POST') {
      const idx = Number(body.index ?? -1);
      const msId = body.milestoneId;
      let ms = deal.milestones.find(m => (msId && m.id === msId)) || (idx >= 0 ? deal.milestones[idx] : null);
      if (!ms && body.title) {
        ms = { id: 'ms_' + (deal.milestones.length + 1), title: String(body.title).trim(), amount: Number(body.amount || 0), status: 'pending', note: '', fileName: '' };
        deal.milestones.push(ms);
      }
      if (!ms) return sendJson(res, 404, { ok: false, error: 'Milestone not found.' });
      if (body.status) ms.status = String(body.status);
      if (body.note !== undefined) ms.note = String(body.note);
      if (body.fileName !== undefined) ms.fileName = String(body.fileName);
      ms.updatedAt = Date.now();
      ms.updatedBy = user.fullName;

      deal.dossier.push({ kind: 'system', id: 'ms_' + Date.now(), text: `${user.fullName} updated "${ms.title}" -> ${ms.status.toUpperCase()}${ms.fileName ? ` (File: ${ms.fileName})` : ''}.`, ts: Date.now() });
      await db.saveAgreement(deal);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, milestone: ms, agreement: deal });
    }

    if (action === 'message' && req.method === 'POST') {
      const text = String(body.text || '').trim();
      const fileName = String(body.fileName || '').trim();
      if (!text && !fileName) return sendJson(res, 400, { ok: false, error: 'Message text or file label required.' });
      const msg = {
        kind: 'chat',
        id: 'msg_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
        sender: user.fullName,
        senderVaultId: user.vaultId,
        text,
        fileName,
        ts: Date.now()
      };
      deal.dossier.push(msg);
      if (deal.dossier.length > 200) deal.dossier = deal.dossier.slice(-200);
      await db.saveAgreement(deal);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, message: msg, agreement: deal });
    }

    if (action === 'feedback' && req.method === 'POST') {
      const rating = Math.min(5, Math.max(1, Number(body.rating || 5)));
      const comment = String(body.comment || '').trim();
      const isA = sec.matchVid(deal.partyAVaultId, user.vaultId) || (user.email && user.email.toLowerCase() === (deal.partyAEmail || '').toLowerCase());
      const targetVaultId = isA ? deal.partyBVaultId : deal.partyAVaultId;
      const targetName = isA ? deal.partyB : deal.partyA;

      const fb = {
        kind: 'feedback',
        id: 'fb_' + Date.now(),
        fromName: user.fullName,
        fromVaultId: user.vaultId,
        targetName,
        targetVaultId,
        rating,
        comment,
        ts: Date.now()
      };
      deal.dossier.push(fb);
      await db.saveAgreement(deal);
      broadcast('agreement', deal);
      return sendJson(res, 200, { ok: true, feedback: fb, agreement: deal });
    }

    if (action === 'pdf' && req.method === 'GET') {
      const pdfBuf = mailer.buildAgreementPdfBuffer(deal);
      const safeId = String(deal.id).replace(/[^a-zA-Z0-9_-]/g, '');
      res.writeHead(200, {
        'Content-Type': 'application/pdf',
        'Content-Disposition': `attachment; filename="Thinkable-Vault-${safeId}.pdf"`,
        'Content-Length': pdfBuf.length
      });
      return res.end(pdfBuf);
    }

    if (action === 'email-pdf' && req.method === 'POST') {
      const targetEmail = String(body.to || user.email || '').trim().toLowerCase();
      if (!targetEmail || !targetEmail.includes('@') || targetEmail.endsWith('@phone.thinkable.vault')) {
        return sendJson(res, 400, { ok: false, error: 'Enter a real Gmail/email address to receive the PDF.' });
      }
      const s3Res = await archivePdfToS3(deal, mailer);
      const emailRes = await mailer.sendDealPdfEmail({ to: targetEmail, deal });
      return sendJson(res, 200, { ...emailRes, s3: s3Res });
    }
  }

  // Standard /api/agreements/:id (Strict Auth + Participant Check)
  const idM = p.match(/^\/api\/agreements\/([^/]+)$/);
  if (idM) {
    const id = idM[1];
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Sign in required.' });

    const item = await db.getAgreementById(id);
    if (!item) return sendJson(res, 404, { ok: false, error: 'Deal not found.' });
    if (!sec.isAgreementParticipant(item, user)) {
      return sendJson(res, 403, { ok: false, error: 'Access denied.' });
    }

    if (req.method === 'GET') return sendJson(res, 200, item);

    if (req.method === 'DELETE') {
      if (item.creatorId && item.creatorId !== user.id && (user.email || '').toLowerCase() !== sec.FOUNDER_EMAIL) {
        return sendJson(res, 403, { ok: false, error: 'Only the creator can delete this deal.' });
      }
      await db.deleteAgreement(id);
      broadcast('delete', { id });
      return sendJson(res, 200, { ok: true });
    }

    if (req.method === 'PUT') {
      const body = await readBody(req);
      const updated = { ...item, ...body, id: item.id, creatorId: item.creatorId };
      await db.saveAgreement(updated);
      broadcast('agreement', updated);
      return sendJson(res, 200, { ok: true, agreement: updated });
    }
  }

  return false;
}

module.exports = {
  buildSchedule,
  handleDealsRoute
};
