/**
 * Thinkable — Simple PayPal/Pocketly Activity, Separate Loan & Work Filters, Live User Lookup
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
      if (filter === 'loans' && d.type === 'work') return false;
      if (filter === 'projects' && d.type !== 'work') return false;
      if (filter === 'pending' && !isPendingAccept && pendingConfirm === 0 && isSettled) return false;
      if (dateFilter) {
        const dStr = new Date(Number(d.created || 0)).toISOString().slice(0, 10);
        if (dStr !== dateFilter) return false;
      }
      return true;
    });

    root.innerHTML = `
      ${(state.alerts && state.alerts.length > 0) ? `
        <div class="alert warn">
          <b>Due Alerts (${state.alerts.length}):</b> ${esc(state.alerts[0].message)}
        </div>
      ` : ''}

      <!-- Balance Cards -->
      <div class="grid-2" style="margin-bottom:12px">
        <div class="card" style="margin:0;border-left:4px solid var(--ok)">
          <div class="kpi-label">To Receive</div>
          <div class="kpi-value" style="color:var(--ok)">${money(owedToYou)}</div>
        </div>
        <div class="card" style="margin:0;border-left:4px solid var(--brand)">
          <div class="kpi-label">To Pay</div>
          <div class="kpi-value" style="color:var(--brand-dark)">${money(youOwe)}</div>
        </div>
      </div>

      <!-- 1-Tap Quick Actions (Pocketly Loan vs Work Project) -->
      <div class="grid-2" style="margin-bottom:14px">
        <button class="btn btn-primary" id="btnQuickLoan" style="padding:13px;font-size:14.5px">+ Quick Loan (Cash / Split)</button>
        <button class="btn" id="btnNewWorkProj" style="padding:13px;font-size:14.5px;border-color:var(--brand);color:var(--brand-dark)">+ New Work Project (Parts)</button>
      </div>

      <!-- Simple User Finder -->
      <div class="card" style="padding:14px 16px">
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="inLookupQ" value="${esc(lookupQuery)}" placeholder="Find user by 5-digit ID (e.g. 18189) or Mobile..." style="flex:1;min-width:200px">
          <button class="btn btn-primary" id="btnRunLookup">Find</button>
        </div>
        ${lookupResult ? (lookupResult.found ? `
          <div style="margin-top:10px;padding:10px 12px;border-radius:10px;background:var(--brand-soft)" class="row">
            <div>
              <b>${esc(lookupResult.user.fullName)}</b> <span class="pill brand">${esc(lookupResult.user.vaultId)}</span>
              <span class="pill ${lookupResult.user.creditScore.score >= 690 ? 'ok' : 'warn'}">Score ${lookupResult.user.creditScore.score}</span>
            </div>
            <div style="display:flex;gap:6px">
              <button class="btn btn-primary btn-sm" id="btnFoundLoan">Give Loan</button>
              <button class="btn btn-sm" id="btnFoundProj">Start Project</button>
            </div>
          </div>
        ` : `<div class="muted" style="margin-top:8px;color:var(--err)">No registered user found for "${esc(lookupQuery)}".</div>`) : ''}
      </div>

      <!-- Clean Activity Feed -->
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <div style="font-weight:800;font-size:16px">Activity (${filtered.length})</div>
          <input type="date" id="inHomeDate" value="${esc(dateFilter)}" style="width:auto;min-width:140px;padding:6px 10px;font-size:12.5px">
        </div>

        <div class="tabs" style="margin-bottom:12px">
          <button class="tab-btn ${filter === 'all' ? 'active' : ''}" data-f="all">All</button>
          <button class="tab-btn ${filter === 'loans' ? 'active' : ''}" data-f="loans">Loans</button>
          <button class="tab-btn ${filter === 'projects' ? 'active' : ''}" data-f="projects">Projects</button>
          <button class="tab-btn ${filter === 'pending' ? 'active' : ''}" data-f="pending">Action Needed</button>
        </div>

        ${filtered.length === 0 ? `
          <div style="text-align:center;padding:22px 10px" class="muted">No records here yet. Tap <b>+ Quick Loan</b> or <b>+ New Work Project</b> above.</div>
        ` : filtered.map(d => {
          const { total, verifiedPaid, pendingConfirm, left, msDone, msTotal } = calcDealTotals(d);
          const isA = isUserPartyA(d);
          const isWork = d.type === 'work';
          const other = isA ? d.partyB : d.partyA;
          const isSettled = left <= 1 && d.sigA && d.sigB;
          const badge = !d.sigB ? '<span class="pill warn">Pending Accept</span>'
            : pendingConfirm > 0 ? '<span class="pill warn">Confirm Payment</span>'
            : isSettled ? '<span class="pill ok">Settled</span>'
            : '<span class="pill brand">Active</span>';
          const pct = total > 0 ? Math.min(100, Math.round((verifiedPaid / total) * 100)) : 0;

          return `
            <div class="card deal-item" data-id="${esc(d.id)}" style="margin-bottom:10px;cursor:pointer;padding:14px">
              <div class="row">
                <div>
                  <span class="pill ${isWork ? 'brand' : ''}" style="font-size:10.5px;margin-bottom:4px">${isWork ? 'WORK PROJECT' : 'LOAN'}</span>
                  <div style="font-weight:800;font-size:15px">${esc(d.title)} <span class="muted">#${esc(d.id)}</span></div>
                  <div class="muted" style="font-size:12.5px">${esc(other)} &middot; ${fd(d.created)}</div>
                </div>
                <div style="text-align:right">
                  <div style="font-weight:800;font-size:17px">${money(total)}</div>
                  <div style="margin-top:3px">${badge}</div>
                </div>
              </div>
              <div style="margin-top:8px">
                <div class="row" style="font-size:12px;color:var(--muted)">
                  <span>Paid: <b style="color:var(--ok)">${money(verifiedPaid)}</b> &middot; Left: <b>${money(left)}</b></span>
                  ${isWork && msTotal > 0 ? `<span>Parts: <b>${msDone}/${msTotal} Done</b></span>` : ''}
                </div>
                <div class="progress-track"><div class="progress-fill" style="width:${pct}%;background:${isSettled ? 'var(--ok)' : 'var(--brand)'}"></div></div>
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const doLookup = async () => {
      lookupQuery = root.querySelector('#inLookupQ')?.value.trim() || '';
      if (!lookupQuery) return showToast('Enter ID or mobile number.');
      const r = await apiFetch(`/api/users/lookup?q=${encodeURIComponent(lookupQuery)}`);
      if (r.ok) { lookupResult = r.data; render(); }
    };

    root.querySelector('#btnQuickLoan').onclick = () => onNewDealWithUser(null, 'loan');
    root.querySelector('#btnNewWorkProj').onclick = () => onNewDealWithUser(null, 'work');
    root.querySelector('#btnRunLookup').onclick = doLookup;
    root.querySelector('#inLookupQ').onkeydown = e => { if (e.key === 'Enter') doLookup(); };
    root.querySelector('#btnFoundLoan')?.addEventListener('click', () => onNewDealWithUser(lookupResult.user, 'loan'));
    root.querySelector('#btnFoundProj')?.addEventListener('click', () => onNewDealWithUser(lookupResult.user, 'work'));
    root.querySelectorAll('[data-f]').forEach(b => b.onclick = () => { filter = b.dataset.f; render(); });
    root.querySelector('#inHomeDate').onchange = e => { dateFilter = e.target.value; render(); };
    root.querySelectorAll('.deal-item').forEach(el => el.onclick = () => onOpenDeal(el.dataset.id));
  };

  render();
}
