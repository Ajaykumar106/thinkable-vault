/**
 * Thinkable Vault — PayPal-Style Home Activity, Live User Lookup & Pre-Due Alerts
 */
import { state, apiFetch, esc, money, fd, calcDealTotals, isUserPartyA } from './api.js';

export function renderHome(root, { onOpenDeal, onNewDealWithUser, showToast }) {
  let filter = 'all';
  let dateFilter = '';
  let lookupResult = null;
  let lookupQuery = '';

  const render = () => {
    const deals = state.deals || [];
    let owedToYou = 0;
    let youOwe = 0;

    for (const d of deals) {
      const { left } = calcDealTotals(d);
      const isReceiver = d.type === 'work' ? !isUserPartyA(d) : isUserPartyA(d);
      if (isReceiver) owedToYou += left;
      else youOwe += left;
    }

    const filtered = deals.filter(d => {
      const { left, pendingConfirm } = calcDealTotals(d);
      const isPendingAccept = !d.sigB;
      const isSettled = left <= 1 && d.sigA && d.sigB;
      if (filter === 'pending' && !isPendingAccept && pendingConfirm === 0) return false;
      if (filter === 'active' && (isSettled || isPendingAccept)) return false;
      if (filter === 'settled' && !isSettled) return false;
      if (dateFilter) {
        const dStr = new Date(Number(d.created || 0)).toISOString().slice(0, 10);
        if (dStr !== dateFilter) return false;
      }
      return true;
    });

    root.innerHTML = `
      ${(state.alerts && state.alerts.length > 0) ? `
        <div class="alert warn">
          <div style="font-weight:800;margin-bottom:4px">Pre-Due &amp; Overdue Auto-Alerts (${state.alerts.length})</div>
          ${state.alerts.slice(0, 3).map(a => `<div style="font-size:12.5px;margin-top:3px">&bull; ${esc(a.message)}</div>`).join('')}
        </div>
      ` : ''}

      <!-- Summary Cards -->
      <div class="grid-2" style="margin-bottom:14px">
        <div class="card" style="margin:0;border-left:4px solid var(--ok)">
          <div class="kpi-label">Money Owed To You</div>
          <div class="kpi-value" style="color:var(--ok)">${money(owedToYou)}</div>
        </div>
        <div class="card" style="margin:0;border-left:4px solid var(--brand)">
          <div class="kpi-label">You Owe / To Pay</div>
          <div class="kpi-value" style="color:var(--brand-dark)">${money(youOwe)}</div>
        </div>
      </div>

      <!-- Find Registered User by Vault ID / Phone / Email -->
      <div class="card">
        <div class="row" style="margin-bottom:8px">
          <div style="font-weight:800;font-size:15px">Find Verified User &amp; Trust Score</div>
          <span class="pill brand">Live Neon Lookup</span>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="inLookupQ" value="${esc(lookupQuery)}" placeholder="Enter 5-digit Vault ID (e.g. 18189), Phone (9876543210), or Email..." style="flex:1;min-width:210px">
          <button class="btn btn-primary" id="btnRunLookup">Search User</button>
        </div>
        ${lookupResult ? (lookupResult.found ? `
          <div style="margin-top:12px;padding:12px;border:1px solid #bfdbfe;background:var(--brand-soft);border-radius:12px">
            <div class="row">
              <div>
                <div style="font-weight:800;font-size:15px">${esc(lookupResult.user.fullName)} <span class="pill brand">${esc(lookupResult.user.vaultId)}</span></div>
                <div class="muted" style="margin-top:3px">
                  ${esc(lookupResult.user.email || '')} ${lookupResult.user.phone ? '&middot; +91 ' + esc(lookupResult.user.phone) : ''}
                  ${lookupResult.user.upiId ? '&middot; UPI: ' + esc(lookupResult.user.upiId) : ''}
                </div>
                <div style="margin-top:6px;display:flex;gap:6px;flex-wrap:wrap">
                  <span class="pill ${lookupResult.user.creditScore.score >= 690 ? 'ok' : 'warn'}">
                    Trust Score: ${lookupResult.user.creditScore.score}/900 (${esc(lookupResult.user.creditScore.tier)})
                  </span>
                  <span class="pill">${lookupResult.user.creditScore.settledCount} Settled &middot; ${lookupResult.user.creditScore.overdueCount} Overdue</span>
                </div>
              </div>
              <button class="btn btn-primary btn-sm" id="btnStartWithFound">Start Deal &rarr;</button>
            </div>
          </div>
        ` : `
          <div class="alert warn" style="margin-top:10px;margin-bottom:0">No registered user found for "<b>${esc(lookupQuery)}</b>". Ask them to sign in once via Phone OTP or Email to get a 5-digit Vault ID.</div>
        `) : ''}
      </div>

      <!-- Projects & Payments List -->
      <div class="card">
        <div class="row" style="margin-bottom:12px">
          <div style="font-weight:800;font-size:16px">Your Projects &amp; Payments (${filtered.length})</div>
          <button class="btn btn-primary btn-sm" id="btnHomeNew">+ New Request / Project</button>
        </div>

        <div class="row" style="margin-bottom:12px">
          <div class="tabs" style="margin:0;flex:1;min-width:240px">
            <button class="tab-btn ${filter === 'all' ? 'active' : ''}" data-f="all">All</button>
            <button class="tab-btn ${filter === 'pending' ? 'active' : ''}" data-f="pending">Action Needed</button>
            <button class="tab-btn ${filter === 'active' ? 'active' : ''}" data-f="active">Active</button>
            <button class="tab-btn ${filter === 'settled' ? 'active' : ''}" data-f="settled">Settled</button>
          </div>
          <input type="date" id="inHomeDate" value="${esc(dateFilter)}" style="width:auto;min-width:150px" title="Filter by created date">
        </div>

        ${filtered.length === 0 ? `
          <div style="text-align:center;padding:28px 12px">
            <div style="font-weight:700;font-size:15px">No matching projects yet</div>
            <div class="muted" style="margin:6px 0 14px">Search a counterparty above or create your first half-half payment or work milestone project.</div>
            <button class="btn btn-primary" id="btnEmptyNew">+ Create First Deal</button>
          </div>
        ` : filtered.map(d => {
          const { total, verifiedPaid, pendingConfirm, left, msDone, msTotal, workPct } = calcDealTotals(d);
          const isA = isUserPartyA(d);
          const other = isA ? `${d.partyB} (${d.partyBVaultId || 'Pending'})` : `${d.partyA} (${d.partyAVaultId || ''})`;
          const isSettled = left <= 1 && d.sigA && d.sigB;
          const badge = !d.sigB
            ? '<span class="pill warn">Waiting Accept</span>'
            : pendingConfirm > 0
              ? '<span class="pill warn">Confirm Payment</span>'
              : isSettled
                ? '<span class="pill ok">Settled</span>'
                : '<span class="pill brand">Active</span>';
          const modeTxt = d.repaymentMode === 'half_half' ? '50/50 Split' : d.repaymentMode === 'bullet' ? 'Full Direct' : 'Instalments';
          const paidPct = total > 0 ? Math.min(100, Math.round((verifiedPaid / total) * 100)) : 0;

          return `
            <div class="card deal-item" data-id="${esc(d.id)}" style="margin-bottom:10px;cursor:pointer;border:1px solid var(--border)">
              <div class="row">
                <div>
                  <div style="font-weight:800;font-size:15px">${esc(d.title)} <span class="muted" style="font-family:monospace">#${esc(d.id)}</span></div>
                  <div class="muted" style="margin-top:2px">${isA ? 'To / Worker' : 'From / Client'}: <b>${esc(other)}</b> &middot; ${modeTxt} &middot; Created ${fd(d.created)}</div>
                </div>
                <div style="text-align:right">
                  <div style="font-weight:800;font-size:17px">${money(total)}</div>
                  <div style="margin-top:3px">${badge}</div>
                </div>
              </div>
              <div style="margin-top:10px">
                <div class="row" style="font-size:12px;color:var(--muted)">
                  <span>Paid: <b style="color:var(--ok)">${money(verifiedPaid)}</b> &middot; Left: <b>${money(left)}</b> (${paidPct}%)</span>
                  ${msTotal > 0 ? `<span>Work: <b>${msDone}/${msTotal} tasks done (${workPct}%)</b></span>` : ''}
                </div>
                <div class="progress-track">
                  <div class="progress-fill" style="width:${paidPct}%;background:${isSettled ? 'var(--ok)' : 'var(--brand)'}"></div>
                </div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const doLookup = async () => {
      lookupQuery = root.querySelector('#inLookupQ')?.value.trim() || '';
      if (!lookupQuery) return showToast('Enter a Vault ID, phone, or email.');
      const r = await apiFetch(`/api/users/lookup?q=${encodeURIComponent(lookupQuery)}`);
      if (!r.ok) return showToast(r.data.error || 'Lookup failed.');
      lookupResult = r.data;
      render();
    };

    root.querySelector('#btnRunLookup')?.addEventListener('click', doLookup);
    root.querySelector('#inLookupQ')?.addEventListener('keydown', e => { if (e.key === 'Enter') doLookup(); });
    root.querySelector('#btnStartWithFound')?.addEventListener('click', () => {
      if (lookupResult?.user) onNewDealWithUser(lookupResult.user);
    });
    root.querySelector('#btnHomeNew')?.addEventListener('click', () => onNewDealWithUser(null));
    root.querySelector('#btnEmptyNew')?.addEventListener('click', () => onNewDealWithUser(null));
    root.querySelectorAll('[data-f]').forEach(b => b.addEventListener('click', () => { filter = b.dataset.f; render(); }));
    root.querySelector('#inHomeDate')?.addEventListener('change', e => { dateFilter = e.target.value; render(); });
    root.querySelectorAll('.deal-item').forEach(el => el.addEventListener('click', () => onOpenDeal(el.dataset.id)));
  };

  render();
}
