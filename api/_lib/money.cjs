/**
 * Thinkable — Daily Expenses & Savings Goals Routes + Color-Coded Analytics
 */
const crypto = require('node:crypto');
const sec = require('./security.cjs');
const { resolveUser, sendJson } = require('./auth.cjs');

const CATEGORY_COLORS = {
  Food: '#f59e0b',
  Travel: '#3b82f6',
  Bills: '#ef4444',
  Shopping: '#ec4899',
  Rent: '#8b5cf6',
  Health: '#06b6d4',
  Other: '#64748b',
  Savings: '#10b981'
};

async function handleMoneyRoute(req, res, p, u, { db, readBody }) {
  if (p === '/api/money') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Sign in required.' });

    if (req.method === 'GET') {
      const entries = await db.getMoneyEntries(user.id);
      const ym = new Date().toISOString().slice(0, 7);

      let totalSpent = 0;
      let totalSaved = 0;
      let monthlySpent = 0;
      let monthlySaved = 0;
      const catMap = {};
      const goalMap = {};

      for (const e of entries) {
        const amt = Number(e.amount || 0);
        const isMonth = String(e.date || '').startsWith(ym);
        if (e.kind === 'saving') {
          totalSaved += amt;
          if (isMonth) monthlySaved += amt;
          const gName = e.goalName || 'General Savings';
          if (!goalMap[gName]) goalMap[gName] = { name: gName, saved: 0, target: Number(e.targetAmount || 0), color: '#10b981' };
          goalMap[gName].saved += amt;
          if (Number(e.targetAmount || 0) > goalMap[gName].target) goalMap[gName].target = Number(e.targetAmount || 0);
        } else {
          totalSpent += amt;
          if (isMonth) monthlySpent += amt;
          const cat = e.category || 'Other';
          if (!catMap[cat]) catMap[cat] = { category: cat, amount: 0, color: e.color || CATEGORY_COLORS[cat] || '#64748b' };
          catMap[cat].amount += amt;
        }
      }

      // Compute active owed amount across deals to calculate Safe Lending Buffer
      const myDeals = sec.filterAgreementsForUser(await db.getAgreements(), user);
      let activeYouOwe = 0;
      for (const d of myDeals) {
        const verified = (d.payments || []).filter(x => x.status === 'VERIFIED').reduce((s, x) => s + Number(x.amt || x.amount || 0), 0);
        const left = Math.max(0, Number(d.amount || 0) - verified);
        const isA = sec.matchVid(d.partyAVaultId, user.vaultId);
        const payer = d.type === 'work' ? isA : !isA;
        if (payer) activeYouOwe += left;
      }

      const breakdown = Object.values(catMap).sort((a, b) => b.amount - a.amount);
      if (totalSaved > 0) {
        breakdown.push({ category: 'Savings', amount: totalSaved, color: '#10b981' });
      }

      return sendJson(res, 200, {
        ok: true,
        summary: {
          totalSpent,
          totalSaved,
          monthlySpent,
          monthlySaved,
          safeToLend: Math.max(0, totalSaved - activeYouOwe)
        },
        breakdown,
        goals: Object.values(goalMap),
        entries: entries.slice(0, 100)
      });
    }

    if (req.method === 'POST') {
      const body = await readBody(req);
      const kind = body.kind === 'saving' ? 'saving' : 'expense';
      const amount = Number(body.amount || 0);
      if (amount <= 0) return sendJson(res, 400, { ok: false, error: 'Enter an amount greater than 0.' });

      const category = kind === 'saving' ? 'Savings' : (String(body.category || 'Other').trim() || 'Other');
      const color = body.color || CATEGORY_COLORS[category] || '#64748b';
      const entry = {
        id: 'mon_' + Date.now().toString(36) + crypto.randomBytes(2).toString('hex'),
        userId: user.id,
        kind,
        category,
        color,
        amount,
        goalName: kind === 'saving' ? String(body.goalName || 'General Savings').trim() : '',
        targetAmount: kind === 'saving' ? Math.max(0, Number(body.targetAmount || 0)) : 0,
        note: String(body.note || '').trim().slice(0, 120),
        date: String(body.date || new Date().toISOString().slice(0, 10)),
        createdAt: Date.now()
      };
      await db.saveMoneyEntry(entry);
      return sendJson(res, 200, { ok: true, entry });
    }
  }

  const delM = p.match(/^\/api\/money\/([^/]+)$/);
  if (delM && req.method === 'DELETE') {
    const user = await resolveUser(db, req);
    if (!user) return sendJson(res, 401, { ok: false, error: 'Unauthorized' });
    await db.deleteMoneyEntry(user.id, delM[1]);
    return sendJson(res, 200, { ok: true });
  }

  return false;
}

module.exports = { handleMoneyRoute };
