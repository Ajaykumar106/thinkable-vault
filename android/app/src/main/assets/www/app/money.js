/**
 * Thinkable — Daily Expenses & Savings Goals (Color-Coded Donut + Category Bars + Safe-to-Lend)
 */
import { state, apiFetch, esc, money, fd } from './api.js';

const MONEY_CACHE_PREFIX = 'tv_money_cache_';

const EXPENSE_CATS = [
  { name: 'Food', color: '#f59e0b', label: 'Food' },
  { name: 'Travel', color: '#3b82f6', label: 'Travel' },
  { name: 'Bills', color: '#ef4444', label: 'Bills' },
  { name: 'Shopping', color: '#ec4899', label: 'Shopping' },
  { name: 'Rent', color: '#8b5cf6', label: 'Rent' },
  { name: 'Other', color: '#64748b', label: 'Other' }
];

function buildDonutSvg(breakdown = [], total = 0) {
  if (!total || breakdown.length === 0) {
    return `<svg viewBox="0 0 120 120" width="132" height="132">
      <circle cx="60" cy="60" r="44" fill="none" stroke="#e2e8f0" stroke-width="16"></circle>
      <text x="60" y="64" text-anchor="middle" font-size="11" font-weight="700" fill="#64748b">No Data</text>
    </svg>`;
  }
  const r = 44;
  const c = 2 * Math.PI * r;
  let offset = 0;
  const slices = breakdown.map(item => {
    const val = Number(item.amount || 0);
    const len = (val / total) * c;
    const el = `<circle cx="60" cy="60" r="${r}" fill="none" stroke="${esc(item.color)}" stroke-width="16" stroke-dasharray="${len.toFixed(2)} ${(c - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 60 60)"></circle>`;
    offset += len;
    return el;
  }).join('');

  return `<svg viewBox="0 0 120 120" width="132" height="132">
    <circle cx="60" cy="60" r="${r}" fill="none" stroke="#f1f5f9" stroke-width="16"></circle>
    ${slices}
    <text x="60" y="57" text-anchor="middle" font-size="9" font-weight="700" fill="#64748b">TOTAL</text>
    <text x="60" y="71" text-anchor="middle" font-size="12" font-weight="800" fill="#0f172a">${esc(money(total))}</text>
  </svg>`;
}

export function renderMoney(root, { showToast }) {
  const cacheKey = MONEY_CACHE_PREFIX + (state.user?.vaultId || 'anon');
  let payload = (() => {
    try { return JSON.parse(localStorage.getItem(cacheKey) || 'null'); } catch { return null; }
  })() || { summary: { totalSpent: 0, totalSaved: 0, monthlySpent: 0, monthlySaved: 0, safeToLend: 0 }, breakdown: [], goals: [], entries: [] };

  let entryKind = 'expense';
  let selCat = 'Food';
  let goalName = 'Emergency Fund';
  let targetAmt = 20000;

  const sync = async () => {
    const r = await apiFetch('/api/money');
    if (r.ok) {
      payload = r.data;
      try { localStorage.setItem(cacheKey, JSON.stringify(payload)); } catch {}
      render();
    }
  };

  const render = () => {
    const s = payload.summary || {};
    const breakdown = payload.breakdown || [];
    const goals = payload.goals || [];
    const entries = payload.entries || [];
    const totalActivity = breakdown.reduce((sum, x) => sum + Number(x.amount || 0), 0);

    root.innerHTML = `
      <!-- Top Summary KPIs -->
      <div class="grid-3" style="margin-bottom:14px">
        <div class="card" style="margin:0;border-left:4px solid #10b981">
          <div class="kpi-label">Total Saved</div>
          <div class="kpi-value" style="color:#059669">${money(s.totalSaved)}</div>
          <div class="muted" style="font-size:11.5px">This month: ${money(s.monthlySaved)}</div>
        </div>
        <div class="card" style="margin:0;border-left:4px solid #ef4444">
          <div class="kpi-label">Spent (Month)</div>
          <div class="kpi-value" style="color:#dc2626">${money(s.monthlySpent)}</div>
          <div class="muted" style="font-size:11.5px">All time: ${money(s.totalSpent)}</div>
        </div>
        <div class="card" style="margin:0;border-left:4px solid var(--brand)">
          <div class="kpi-label">Safe to Lend</div>
          <div class="kpi-value" style="color:var(--brand-dark)">${money(s.safeToLend)}</div>
          <div class="muted" style="font-size:11.5px">Savings minus active owed</div>
        </div>
      </div>

      <!-- Color-Coded Spending & Savings Chart -->
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <b>Spending &amp; Savings Breakdown</b>
          <span class="pill ok">Live Analytics</span>
        </div>
        <div style="display:flex;gap:18px;align-items:center;flex-wrap:wrap">
          <div style="flex:0 0 auto;margin:0 auto">${buildDonutSvg(breakdown, totalActivity)}</div>
          <div style="flex:1;min-width:220px;display:grid;gap:8px">
            ${breakdown.length === 0 ? `<div class="muted">Log your first expense or saving below to see your color chart.</div>` : breakdown.map(b => {
              const pct = totalActivity > 0 ? Math.round((Number(b.amount) / totalActivity) * 100) : 0;
              return `
                <div>
                  <div class="row" style="font-size:12.5px">
                    <span style="display:flex;align-items:center;gap:6px;font-weight:700">
                      <span style="width:10px;height:10px;border-radius:99px;background:${esc(b.color)};display:inline-block"></span>
                      ${esc(b.category)}
                    </span>
                    <span><b>${money(b.amount)}</b> <span class="muted">(${pct}%)</span></span>
                  </div>
                  <div class="progress-track" style="height:6px;margin:4px 0 0">
                    <div class="progress-fill" style="width:${pct}%;background:${esc(b.color)}"></div>
                  </div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      </div>

      <!-- Quick Log Expense or Saving -->
      <div class="card">
        <div class="tabs">
          <button class="tab-btn ${entryKind === 'expense' ? 'active' : ''}" data-mk="expense">+ Log Expense</button>
          <button class="tab-btn ${entryKind === 'saving' ? 'active' : ''}" data-mk="saving">+ Add Saving Goal</button>
        </div>

        ${entryKind === 'expense' ? `
          <div style="display:flex;gap:6px;flex-wrap:wrap;margin-bottom:10px">
            ${EXPENSE_CATS.map(c => `
              <button type="button" class="chip-btn m-cat ${selCat === c.name ? 'active' : ''}" data-cat="${esc(c.name)}" style="padding:6px 12px;font-size:12.5px;border-color:${selCat === c.name ? c.color : 'var(--border)'}">
                <span style="display:inline-block;width:8px;height:8px;border-radius:99px;background:${c.color};margin-right:4px"></span>${esc(c.label)}
              </button>
            `).join('')}
          </div>
        ` : `
          <div class="grid-2" style="margin-bottom:8px">
            <div>
              <label style="margin-top:0">Goal Name</label>
              <input id="inGoalName" value="${esc(goalName)}" placeholder="e.g. Emergency Fund">
            </div>
            <div>
              <label style="margin-top:0">Target Goal (₹)</label>
              <input id="inGoalTarget" type="number" value="${targetAmt}" placeholder="20000">
            </div>
          </div>
        `}

        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="inMoneyAmt" type="number" min="1" placeholder="Amount (₹)" style="width:140px">
          <input id="inMoneyNote" placeholder="Short note (optional)" style="flex:1;min-width:160px">
          <button class="btn ${entryKind === 'saving' ? 'btn-ok' : 'btn-primary'}" id="btnAddMoney">
            ${entryKind === 'saving' ? 'Save Now' : 'Add Expense'}
          </button>
        </div>
      </div>

      <!-- Savings Goals Progress -->
      ${goals.length > 0 ? `
        <div class="card">
          <b style="display:block;margin-bottom:10px">Savings Goals</b>
          <div style="display:grid;gap:10px">
            ${goals.map(g => {
              const pct = g.target > 0 ? Math.min(100, Math.round((g.saved / g.target) * 100)) : 100;
              return `
                <div>
                  <div class="row" style="font-size:13px">
                    <b>${esc(g.name)}</b>
                    <span><b style="color:#059669">${money(g.saved)}</b> ${g.target > 0 ? `/ ${money(g.target)} (${pct}%)` : ''}</span>
                  </div>
                  <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:#10b981"></div></div>
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Recent Entries -->
      <div class="card">
        <b style="display:block;margin-bottom:10px">Recent Entries (${entries.length})</b>
        ${entries.length === 0 ? `<div class="muted">No entries logged yet.</div>` : `
          <div style="display:grid;gap:8px">
            ${entries.slice(0, 20).map(e => `
              <div class="row" style="padding:8px 10px;border:1px solid var(--border);border-radius:10px">
                <div style="display:flex;align-items:center;gap:8px">
                  <span style="width:10px;height:10px;border-radius:99px;background:${esc(e.color || '#64748b')};display:inline-block"></span>
                  <div>
                    <div style="font-weight:700;font-size:13.5px">${esc(e.kind === 'saving' ? (e.goalName || 'Savings') : e.category)}${e.note ? ' &middot; ' + esc(e.note) : ''}</div>
                    <div class="muted" style="font-size:11.5px">${fd(e.date)}</div>
                  </div>
                </div>
                <div style="display:flex;align-items:center;gap:8px">
                  <b style="color:${e.kind === 'saving' ? '#059669' : '#dc2626'}">${e.kind === 'saving' ? '+' : '-'}${money(e.amount)}</b>
                  <button class="btn btn-sm m-del" data-id="${esc(e.id)}" style="padding:3px 8px;font-size:11px">✕</button>
                </div>
              </div>
            `).join('')}
          </div>
        `}
      </div>
    `;

    root.querySelectorAll('[data-mk]').forEach(b => b.onclick = () => { entryKind = b.dataset.mk; render(); });
    root.querySelectorAll('.m-cat').forEach(b => b.onclick = () => { selCat = b.dataset.cat; render(); });

    root.querySelector('#btnAddMoney').onclick = async () => {
      const amount = Number(root.querySelector('#inMoneyAmt')?.value || 0);
      const note = root.querySelector('#inMoneyNote')?.value.trim() || '';
      if (amount <= 0) return showToast('Enter a valid amount.');
      if (entryKind === 'saving') {
        goalName = root.querySelector('#inGoalName')?.value.trim() || 'General Savings';
        targetAmt = Number(root.querySelector('#inGoalTarget')?.value || 0);
      }
      const btn = root.querySelector('#btnAddMoney');
      btn.disabled = true; btn.textContent = 'Saving...';
      const r = await apiFetch('/api/money', {
        method: 'POST',
        body: JSON.stringify({
          kind: entryKind,
          category: entryKind === 'saving' ? 'Savings' : selCat,
          amount,
          goalName: entryKind === 'saving' ? goalName : '',
          targetAmount: entryKind === 'saving' ? targetAmt : 0,
          note
        })
      });
      if (!r.ok) { btn.disabled = false; render(); return showToast(r.data.error || 'Could not save.'); }
      showToast(entryKind === 'saving' ? `Added ${money(amount)} to ${goalName}!` : `Logged ${money(amount)} expense.`);
      await sync();
    };

    root.querySelectorAll('.m-del').forEach(b => b.onclick = async () => {
      const r = await apiFetch(`/api/money/${encodeURIComponent(b.dataset.id)}`, { method: 'DELETE' });
      if (r.ok) { showToast('Removed entry.'); await sync(); }
    });
  };

  render();
  sync();
}
