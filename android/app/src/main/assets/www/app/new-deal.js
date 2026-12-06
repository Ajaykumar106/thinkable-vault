/**
 * Thinkable Vault — Create Deal / Work Project + Pre-Deal Trust Risk Warning
 */
import { state, apiFetch, esc, money } from './api.js';

export function renderNewDeal(root, { prefillUser = null, onCreated, onCancel, showToast }) {
  let dealType = 'work';
  let repaymentMode = 'half_half';
  let selectedUser = prefillUser;
  let riskReport = null;
  let milestones = [
    { id: 'ms_1', title: 'Phase 1 Delivery & Files', amount: 5000, status: 'pending' },
    { id: 'ms_2', title: 'Final Handover & Review', amount: 5000, status: 'pending' }
  ];
  let amount = 10000;
  let title = 'Project & Milestone Agreement';
  let due = new Date(Date.now() + 14 * 864e5).toISOString().slice(0, 10);
  let purpose = '';

  const runRiskCheck = async () => {
    const q = selectedUser?.vaultId || root.querySelector('#ndCounterparty')?.value.trim() || '';
    if (!q) return;
    const r = await apiFetch('/api/ai/risk-check', {
      method: 'POST',
      body: JSON.stringify({ query: q, amount, repaymentMode })
    });
    if (r.ok) {
      riskReport = r.data;
      drawRiskBox();
    }
  };

  const drawRiskBox = () => {
    const box = root.querySelector('#ndRiskBox');
    if (!box) return;
    if (!riskReport) { box.innerHTML = ''; return; }
    const cls = riskReport.riskLevel === 'high' ? 'err' : riskReport.riskLevel === 'medium' ? 'warn' : 'ok';
    box.innerHTML = `
      <div class="alert ${cls}" style="margin-top:10px">
        <div class="row">
          <b>Pre-Deal Risk &amp; Trust Check</b>
          ${riskReport.score ? `<span class="pill">Score ${riskReport.score}/900 (${esc(riskReport.tier)})</span>` : ''}
        </div>
        <div style="font-size:12.5px;margin-top:4px">${esc(riskReport.recommendation)}</div>
        ${(riskReport.warnings || []).map(w => `<div style="font-size:12px;margin-top:3px">&bull; ${esc(w)}</div>`).join('')}
      </div>
    `;
  };

  const render = () => {
    const halfAmt = Math.round(amount / 2);
    root.innerHTML = `
      <div class="card">
        <div class="row" style="margin-bottom:12px">
          <div style="font-weight:800;font-size:18px">Create New Deal / Work Project</div>
          <button class="btn btn-sm" id="btnNdCancel">Back</button>
        </div>

        <div class="tabs">
          <button class="tab-btn ${dealType === 'work' ? 'active' : ''}" data-dt="work">Work Project (Milestones)</button>
          <button class="tab-btn ${dealType === 'loan' ? 'active' : ''}" data-dt="loan">Payment / Loan</button>
        </div>

        <label style="margin-top:0">1. Counterparty (Vault ID, Phone, or Email)</label>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="ndCounterparty" value="${esc(selectedUser ? (selectedUser.vaultId || selectedUser.email) : '')}" placeholder="e.g. 70956 or 9876543210 or email@gmail.com" style="flex:1">
          <button class="btn" id="btnNdFind">Verify User</button>
        </div>
        ${selectedUser ? `
          <div style="margin-top:8px;padding:8px 12px;border-radius:10px;background:var(--brand-soft);font-size:13px">
            Matched: <b>${esc(selectedUser.fullName)}</b> (${esc(selectedUser.vaultId)}) &middot; ${esc(selectedUser.email || '')}
          </div>
        ` : ''}
        <div id="ndRiskBox"></div>

        <label>2. Project / Payment Title</label>
        <input id="ndTitle" value="${esc(title)}" placeholder="e.g. Website Build or Mutual Loan">

        <div class="grid-2">
          <div>
            <label>Total Amount (INR)</label>
            <input id="ndAmount" type="number" min="1" value="${amount}">
          </div>
          <div>
            <label>Final Due Date</label>
            <input id="ndDue" type="date" value="${esc(due)}">
          </div>
        </div>

        <label>3. Payment Mode (Full Direct vs Half-Half Split)</label>
        <select id="ndMode">
          <option value="half_half" ${repaymentMode === 'half_half' ? 'selected' : ''}>50/50 Half-Half Split (${money(halfAmt)} + ${money(amount - halfAmt)})</option>
          <option value="bullet" ${repaymentMode === 'bullet' ? 'selected' : ''}>Full Direct Pay (${money(amount)})</option>
          <option value="emi_3" ${repaymentMode === 'emi_3' ? 'selected' : ''}>3 Monthly Instalments</option>
        </select>

        ${dealType === 'work' ? `
          <div style="margin-top:14px;padding:12px;border:1px solid var(--border);border-radius:12px;background:var(--surface-2)">
            <div class="row" style="margin-bottom:8px">
              <b>Work Milestones (${milestones.length} tasks)</b>
              <button class="btn btn-sm" id="btnAddMs">+ Add Task</button>
            </div>
            <div id="msList">
              ${milestones.map((m, idx) => `
                <div style="display:flex;gap:8px;margin-bottom:8px;align-items:center">
                  <input class="ms-title" data-idx="${idx}" value="${esc(m.title)}" placeholder="Task / deliverable name" style="flex:2">
                  <input class="ms-amt" data-idx="${idx}" type="number" value="${m.amount}" placeholder="₹" style="flex:1">
                  <button class="btn btn-danger btn-sm ms-del" data-idx="${idx}">✕</button>
                </div>
              `).join('')}
            </div>
          </div>
        ` : ''}

        <label>Notes / Terms (Optional)</label>
        <textarea id="ndPurpose" rows="2" placeholder="Clear scope or payment expectation...">${esc(purpose)}</textarea>

        <div style="margin-top:16px;display:flex;gap:10px;flex-wrap:wrap">
          <button class="btn btn-primary" id="btnNdSubmit" style="flex:1">Send Project &amp; Email PDF</button>
        </div>
      </div>
    `;

    drawRiskBox();
    root.querySelector('#btnNdCancel').onclick = onCancel;
    root.querySelectorAll('[data-dt]').forEach(b => b.onclick = () => { dealType = b.dataset.dt; render(); });

    const syncInputs = () => {
      title = root.querySelector('#ndTitle')?.value.trim() || title;
      amount = Number(root.querySelector('#ndAmount')?.value || amount);
      due = root.querySelector('#ndDue')?.value || due;
      repaymentMode = root.querySelector('#ndMode')?.value || repaymentMode;
      purpose = root.querySelector('#ndPurpose')?.value || '';
      root.querySelectorAll('.ms-title').forEach(inp => { milestones[Number(inp.dataset.idx)].title = inp.value; });
      root.querySelectorAll('.ms-amt').forEach(inp => { milestones[Number(inp.dataset.idx)].amount = Number(inp.value || 0); });
    };

    root.querySelector('#ndAmount').onchange = () => { syncInputs(); render(); };
    root.querySelector('#ndMode').onchange = () => { syncInputs(); render(); };

    root.querySelector('#btnAddMs')?.addEventListener('click', () => {
      syncInputs();
      milestones.push({ id: 'ms_' + (milestones.length + 1), title: `Task ${milestones.length + 1}`, amount: 0, status: 'pending' });
      render();
    });
    root.querySelectorAll('.ms-del').forEach(b => b.onclick = () => {
      syncInputs();
      milestones.splice(Number(b.dataset.idx), 1);
      render();
    });

    root.querySelector('#btnNdFind').onclick = async () => {
      syncInputs();
      const q = root.querySelector('#ndCounterparty')?.value.trim();
      if (!q) return showToast('Enter Vault ID, phone, or email.');
      const r = await apiFetch(`/api/users/lookup?q=${encodeURIComponent(q)}`);
      if (!r.ok || !r.data.found) {
        selectedUser = null;
        riskReport = null;
        showToast('User not found in Vault.');
        render();
        await runRiskCheck();
        return;
      }
      selectedUser = r.data.user;
      render();
      await runRiskCheck();
    };

    root.querySelector('#btnNdSubmit').onclick = async () => {
      syncInputs();
      const rawCp = root.querySelector('#ndCounterparty')?.value.trim();
      if (!rawCp && !selectedUser) return showToast('Enter or verify a counterparty first.');
      const btn = root.querySelector('#btnNdSubmit');
      btn.disabled = true; btn.textContent = 'Creating & Archiving...';
      const payload = {
        type: dealType,
        title,
        amount,
        due,
        repaymentMode,
        purpose,
        counterpartyQuery: rawCp,
        partyB: selectedUser?.fullName || rawCp,
        partyBVaultId: selectedUser?.vaultId || '',
        partyBEmail: selectedUser?.email || '',
        partyBPhone: selectedUser?.phone || '',
        partyBUpi: selectedUser?.upiId || '',
        milestones: dealType === 'work' ? milestones : []
      };
      const r = await apiFetch('/api/agreements', { method: 'POST', body: JSON.stringify(payload) });
      btn.disabled = false; btn.textContent = 'Send Project & Email PDF';
      if (!r.ok) return showToast(r.data.error || 'Failed to create deal.');
      showToast(`Created #${r.data.agreement.id}! Saved to backend & PDF queued.`);
      onCreated(r.data.agreement);
    };
  };

  render();
  if (selectedUser) runRiskCheck();
}
