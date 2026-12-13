/**
 * Thinkable — Tap-First Quick Loan (mPokket/Pocketly style) OR Work Project Creator (No Sarkari Form Bloat)
 */
import { apiFetch, esc, money } from './api.js';

export function renderNewDeal(root, { prefillUser = null, initialType = 'loan', onCreated, onCancel, showToast }) {
  let dealType = initialType === 'work' ? 'work' : 'loan';
  let amount = dealType === 'loan' ? 2000 : 10000;
  let repaymentMode = dealType === 'loan' ? 'half_half' : 'half_half';
  let dueDays = 15;
  let selectedUser = prefillUser;
  let cpQuery = prefillUser ? (prefillUser.vaultId || prefillUser.phone || prefillUser.email) : '';
  let title = dealType === 'loan' ? 'Quick Personal Loan' : 'Website / App Work';
  let parts = [
    { id: 'ms_1', title: 'Part 1 — Design & Setup', amount: 5000, status: 'pending' },
    { id: 'ms_2', title: 'Part 2 — Final Delivery', amount: 5000, status: 'pending' }
  ];
  let riskWarning = null;

  const checkRiskQuietly = async (q) => {
    if (!q) return;
    const r = await apiFetch('/api/ai/risk-check', {
      method: 'POST',
      body: JSON.stringify({ query: q, amount, repaymentMode })
    });
    if (r.ok && r.data.riskLevel !== 'low' && r.data.warnings?.length) {
      riskWarning = r.data.warnings[0];
      const box = root.querySelector('#ndRiskWarn');
      if (box) { box.textContent = riskWarning; box.style.display = 'block'; }
    } else {
      riskWarning = null;
      const box = root.querySelector('#ndRiskWarn');
      if (box) box.style.display = 'none';
    }
  };

  const render = () => {
    const half = Math.round(amount / 2);
    const dueStr = new Date(Date.now() + dueDays * 864e5).toISOString().slice(0, 10);

    root.innerHTML = `
      <div class="card" style="max-width:540px;margin:0 auto">
        <div class="row" style="margin-bottom:12px">
          <div style="font-weight:800;font-size:18px">${dealType === 'loan' ? 'Quick Loan' : 'New Work Project'}</div>
          <button class="btn btn-sm" id="btnNdCancel">Cancel</button>
        </div>

        <div class="tabs">
          <button class="tab-btn ${dealType === 'loan' ? 'active' : ''}" data-dt="loan">Quick Loan</button>
          <button class="tab-btn ${dealType === 'work' ? 'active' : ''}" data-dt="work">Work Project (Parts)</button>
        </div>

        ${dealType === 'loan' ? `
          <!-- mPokket / Pocketly Tap-First Loan Flow -->
          <div class="big-amt-box">
            <div class="kpi-label">Loan Amount (INR)</div>
            <input id="inLoanAmt" class="big-amt-input" type="number" min="100" value="${amount}">
          </div>

          <div class="chip-grid">
            ${[1000, 2000, 5000, 10000].map(v => `
              <button type="button" class="chip-btn amt-chip ${amount === v ? 'active' : ''}" data-amt="${v}">${money(v)}</button>
            `).join('')}
          </div>

          <label>Pay Back Plan</label>
          <div class="chip-grid" style="grid-template-columns:repeat(3,minmax(0,1fr))">
            <button type="button" class="chip-btn mode-chip ${repaymentMode === 'bullet' ? 'active' : ''}" data-m="bullet" data-days="15">Full (15 Days)</button>
            <button type="button" class="chip-btn mode-chip ${repaymentMode === 'half_half' ? 'active' : ''}" data-m="half_half" data-days="30">50/50 (${money(half)}x2)</button>
            <button type="button" class="chip-btn mode-chip ${repaymentMode === 'emi_3' ? 'active' : ''}" data-m="emi_3" data-days="90">3 EMIs</button>
          </div>
        ` : `
          <!-- Clean Work Project Parts Flow -->
          <label style="margin-top:0">Project Title</label>
          <input id="inProjTitle" value="${esc(title)}" placeholder="e.g. Logo + Website">

          <div class="grid-2">
            <div>
              <label>Total Budget (INR)</label>
              <input id="inProjAmt" type="number" min="100" value="${amount}">
            </div>
            <div>
              <label>Payment Split</label>
              <select id="inProjMode">
                <option value="half_half" ${repaymentMode === 'half_half' ? 'selected' : ''}>50/50 Half-Half (${money(half)} + ${money(amount - half)})</option>
                <option value="bullet" ${repaymentMode === 'bullet' ? 'selected' : ''}>Full on Completion (${money(amount)})</option>
                <option value="emi_3" ${repaymentMode === 'emi_3' ? 'selected' : ''}>3 Parts</option>
              </select>
            </div>
          </div>

          <div style="margin-top:12px;padding:12px;background:var(--surface-2);border-radius:12px">
            <div class="row" style="margin-bottom:8px">
              <b>Project Parts (${parts.length})</b>
              <button type="button" class="btn btn-sm" id="btnAddPart">+ Add Part</button>
            </div>
            ${parts.map((p, i) => `
              <div style="display:flex;gap:8px;margin-bottom:8px">
                <input class="p-title" data-i="${i}" value="${esc(p.title)}" placeholder="Part ${i + 1} work" style="flex:2">
                <input class="p-amt" data-i="${i}" type="number" value="${p.amount}" placeholder="₹" style="flex:1">
                <button type="button" class="btn btn-danger btn-sm p-del" data-i="${i}">✕</button>
              </div>
            `).join('')}
          </div>
        `}

        <label>Who? (5-digit Vault ID, Mobile, or Email)</label>
        <div style="display:flex;gap:8px">
          <input id="inCpQuery" value="${esc(cpQuery)}" placeholder="e.g. 70956 or 9876543210" style="flex:1">
          <button type="button" class="btn" id="btnFindCp">Verify</button>
        </div>

        ${selectedUser ? `
          <div style="margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--brand-soft);font-size:13px">
            <b>${esc(selectedUser.fullName)}</b> (${esc(selectedUser.vaultId)}) &middot; Score ${selectedUser.creditScore?.score || 740}
          </div>
        ` : ''}

        <div id="ndRiskWarn" class="alert warn" style="display:${riskWarning ? 'block' : 'none'};margin-top:8px;margin-bottom:0">${esc(riskWarning || '')}</div>

        <button class="btn btn-primary btn-full" id="btnSendDeal" style="margin-top:16px;padding:13px;font-size:15px">
          ${dealType === 'loan' ? `Send ${money(amount)} Loan Request` : `Create Project (${money(amount)})`}
        </button>
      </div>
    `;

    root.querySelector('#btnNdCancel').onclick = onCancel;
    root.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => {
      dealType = b.dataset.dt;
      if (dealType === 'loan') { amount = 2000; title = 'Quick Personal Loan'; }
      else { amount = 10000; title = 'Website / App Work'; }
      render();
    });

    const syncWorkInputs = () => {
      if (dealType === 'loan') {
        amount = Math.max(100, Number(root.querySelector('#inLoanAmt')?.value || amount));
      } else {
        title = root.querySelector('#inProjTitle')?.value.trim() || title;
        amount = Math.max(100, Number(root.querySelector('#inProjAmt')?.value || amount));
        repaymentMode = root.querySelector('#inProjMode')?.value || repaymentMode;
        root.querySelectorAll('.p-title').forEach(x => { parts[Number(x.dataset.i)].title = x.value; });
        root.querySelectorAll('.p-amt').forEach(x => { parts[Number(x.dataset.i)].amount = Number(x.value || 0); });
      }
      cpQuery = root.querySelector('#inCpQuery')?.value.trim() || cpQuery;
    };

    root.querySelectorAll('.amt-chip').forEach(b => b.onclick = () => {
      amount = Number(b.dataset.amt);
      render();
    });
    root.querySelectorAll('.mode-chip').forEach(b => b.onclick = () => {
      syncWorkInputs();
      repaymentMode = b.dataset.m;
      dueDays = Number(b.dataset.days || 15);
      render();
    });
    root.querySelector('#inLoanAmt')?.addEventListener('change', e => {
      amount = Math.max(100, Number(e.target.value || 1000));
      render();
    });
    root.querySelector('#inProjAmt')?.addEventListener('change', () => { syncWorkInputs(); render(); });
    root.querySelector('#inProjMode')?.addEventListener('change', () => { syncWorkInputs(); render(); });
    root.querySelector('#btnAddPart')?.addEventListener('click', () => {
      syncWorkInputs();
      parts.push({ id: 'ms_' + (parts.length + 1), title: `Part ${parts.length + 1}`, amount: 0, status: 'pending' });
      render();
    });
    root.querySelectorAll('.p-del').forEach(b => b.onclick = () => {
      syncWorkInputs();
      parts.splice(Number(b.dataset.i), 1);
      render();
    });

    root.querySelector('#btnFindCp').onclick = async () => {
      syncWorkInputs();
      if (!cpQuery) return showToast('Enter ID or mobile.');
      const r = await apiFetch(`/api/users/lookup?q=${encodeURIComponent(cpQuery)}`);
      if (!r.ok || !r.data.found) {
        selectedUser = null;
        showToast('User not found.');
        render();
        return;
      }
      selectedUser = r.data.user;
      render();
      checkRiskQuietly(selectedUser.vaultId);
    };

    root.querySelector('#btnSendDeal').onclick = async () => {
      syncWorkInputs();
      if (!cpQuery && !selectedUser) return showToast('Enter who you are sending to.');
      const btn = root.querySelector('#btnSendDeal');
      btn.disabled = true; btn.textContent = 'Sending...';
      const payload = {
        type: dealType,
        title: dealType === 'loan' ? `Loan ${money(amount)}` : title,
        amount,
        due: dueStr,
        repaymentMode,
        counterpartyQuery: cpQuery,
        partyB: selectedUser?.fullName || cpQuery,
        partyBVaultId: selectedUser?.vaultId || '',
        partyBEmail: selectedUser?.email || '',
        partyBPhone: selectedUser?.phone || '',
        partyBUpi: selectedUser?.upiId || '',
        milestones: dealType === 'work' ? parts : []
      };
      const r = await apiFetch('/api/agreements', { method: 'POST', body: JSON.stringify(payload) });
      btn.disabled = false;
      if (!r.ok) { render(); return showToast(r.data.error || 'Could not create.'); }
      showToast(`${dealType === 'loan' ? 'Loan' : 'Project'} #${r.data.agreement.id} created!`);
      onCreated(r.data.agreement);
    };
  };

  render();
  if (selectedUser?.vaultId) checkRiskQuietly(selectedUser.vaultId);
}
