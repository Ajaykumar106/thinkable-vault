/**
 * Thinkable — Separate Clean Loan View (mPokket/Pocketly) & Tabbed Project Workspace (Parts / Payments / Chat / Receipt)
 */
import { state, apiFetch, esc, money, fd, calcDealTotals, isUserPartyA } from './api.js';
import { renderQrSvg } from './qr.js';

export function renderDealDetail(root, dealId, { onBack, onDealUpdated, showToast }) {
  let deal = (state.deals || []).find(d => d.id === dealId) || null;
  let activeTab = deal?.type === 'work' ? 'parts' : 'repay';
  let activePayIdx = null;
  let activeMsIdx = null;
  let emailTarget = state.user?.email && !state.user.email.endsWith('@phone.thinkable.vault') ? state.user.email : '';
  let emailStatusMsg = '';

  const refreshDeal = async () => {
    const r = await apiFetch(`/api/agreements/${encodeURIComponent(dealId)}`);
    if (r.ok) {
      const changed = JSON.stringify(deal) !== JSON.stringify(r.data);
      deal = r.data;
      onDealUpdated(deal);
      if (changed) render();
    }
  };

  const render = () => {
    if (!deal) {
      root.innerHTML = `<div class="card"><div class="alert warn">Record #${esc(dealId)} not found.</div><button class="btn" id="btnBackMissing">&larr; Back</button></div>`;
      root.querySelector('#btnBackMissing').onclick = onBack;
      return;
    }

    const { total, verifiedPaid, pendingConfirm, left, msDone, msTotal, workPct } = calcDealTotals(deal);
    const isWork = deal.type === 'work';
    const isA = isUserPartyA(deal);
    const isSettled = left <= 1 && deal.sigA && deal.sigB;
    const partner = isA ? `${deal.partyB} (${deal.partyBVaultId || 'Pending'})` : `${deal.partyA} (${deal.partyAVaultId || ''})`;
    const roleLabel = isWork ? (isA ? 'Client' : 'Worker') : (isA ? 'Lender' : 'Borrower');

    const payerIsCurrentUser = isWork ? isA : !isA;
    const receiverUpi = isWork ? deal.partyBUpi : deal.partyAUpi;

    const dossier = Array.isArray(deal.dossier) ? deal.dossier : [];
    const chats = dossier.filter(x => x.kind === 'chat' || x.kind === 'system');
    const feedbacks = dossier.filter(x => x.kind === 'feedback');
    const myFeedback = feedbacks.find(f => f.fromVaultId === state.user?.vaultId);
    const pendingPayments = (deal.payments || []).filter(p => p.status === 'PENDING_CONFIRM');

    // Quick next payable item for 1-tap Hero CTA
    const nextInst = (deal.installments || []).find(i => i.status !== 'paid' && i.status !== 'VERIFIED' && i.status !== 'submitted');

    const renderPaymentsSection = () => `
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <b>Payment Schedule (${deal.repaymentMode === 'half_half' ? '50/50 Half-Half' : deal.repaymentMode === 'bullet' ? 'Full Pay' : 'EMIs'})</b>
          ${pendingConfirm > 0 ? `<span class="pill warn">${money(pendingConfirm)} awaiting confirm</span>` : ''}
        </div>
        <div style="display:grid;gap:8px">
          ${(deal.installments || []).map(inst => {
            const st = String(inst.status || 'pending');
            const isPaid = st === 'paid' || st === 'VERIFIED';
            const isSub = st === 'submitted';
            return `
              <div style="padding:11px 12px;border:1px solid var(--border);border-radius:10px;background:${isPaid ? 'var(--ok-bg)' : 'var(--surface)'}">
                <div class="row">
                  <div>
                    <div style="font-weight:700">${esc(inst.label || `Part ${inst.index}`)} &mdash; ${money(inst.amount)}</div>
                    <div class="muted" style="font-size:12px">Due: ${esc(inst.dueDate || deal.due)} ${inst.utr ? '&middot; UTR: <code>' + esc(inst.utr) + '</code>' : ''}</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center">
                    ${isPaid ? `<span class="pill ok">Paid</span>`
                      : isSub ? `<span class="pill warn">Submitted</span>`
                      : `<span class="pill">Due</span>`}
                    ${!isPaid && !isSub && payerIsCurrentUser ? `<button class="btn btn-primary btn-sm btn-open-pay" data-idx="${inst.index}">Pay ${money(inst.amount)}</button>` : ''}
                  </div>
                </div>
                ${activePayIdx === Number(inst.index) ? (() => {
                  const upiUri = receiverUpi ? `upi://pay?pa=${encodeURIComponent(receiverUpi)}&pn=${encodeURIComponent(isWork ? deal.partyB : deal.partyA)}&am=${inst.amount}&cu=INR&tn=${encodeURIComponent(deal.id)}` : '';
                  const qrMarkup = upiUri ? renderQrSvg(upiUri, 148) : '';
                  return `
                  <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);display:grid;gap:10px">
                    ${receiverUpi ? `
                      <div style="display:flex;gap:14px;align-items:center;flex-wrap:wrap">
                        ${qrMarkup}
                        <div style="flex:1;min-width:170px">
                          <div style="font-weight:700;font-size:13px">Scan &amp; Pay ${money(inst.amount)}</div>
                          <div class="muted" style="margin:3px 0 8px">UPI: <b>${esc(receiverUpi)}</b></div>
                          <a class="btn btn-sm" href="${upiUri}" target="_blank">Open UPI App</a>
                        </div>
                      </div>
                    ` : `<div class="muted">Receiver has not saved a UPI ID in Profile yet — enter UTR after paying directly.</div>`}
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <input id="inPayUtr" placeholder="UPI UTR / Reference No." style="flex:1;min-width:170px">
                      <input id="inPayAmt" type="number" value="${inst.amount}" style="width:110px">
                      <button class="btn btn-ok btn-sm" id="btnSubmitPay">Confirm Paid</button>
                    </div>
                  </div>
                `;
                })() : ''}
              </div>
            `;
          }).join('')}
        </div>

        ${pendingPayments.map(pm => {
          const canConfirm = pm.paidByVaultId !== state.user?.vaultId;
          return `
            <div class="alert warn" style="margin-top:10px;margin-bottom:0">
              <div class="row">
                <div><b>${esc(pm.paidBy)}</b> sent <b>${money(pm.amt || pm.amount)}</b> &middot; UTR: <code>${esc(pm.utr)}</code></div>
                ${canConfirm ? `<button class="btn btn-ok btn-sm btn-confirm-pay" data-pid="${esc(pm.id)}">Confirm Received</button>` : `<span class="pill warn">Waiting Partner Confirm</span>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>
    `;

    const renderPartsSection = () => `
      <div class="card">
        <div class="row" style="margin-bottom:8px">
          <b>Project Parts (${msDone}/${msTotal} Done &middot; ${workPct}%)</b>
          <button class="btn btn-sm" id="btnAddTaskInline">+ Add Part</button>
        </div>
        <div class="progress-track"><div class="progress-fill" style="width:${workPct}%;background:var(--ok)"></div></div>
        <div style="display:grid;gap:8px;margin-top:10px">
          ${(deal.milestones || []).map((m, idx) => {
            const st = m.status || 'pending';
            return `
              <div style="padding:11px 12px;border:1px solid var(--border);border-radius:10px">
                <div class="row">
                  <div>
                    <div style="font-weight:700">${esc(m.title)} ${m.amount ? `(${money(m.amount)})` : ''}</div>
                    <div class="muted" style="font-size:12px">${m.fileName ? `File: <b>${esc(m.fileName)}</b> &middot; ` : ''}${esc(m.note || 'Pending deliverable')}</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center">
                    <span class="pill ${st === 'approved' ? 'ok' : st === 'done' ? 'brand' : 'warn'}">${esc(st.toUpperCase())}</span>
                    ${st === 'pending' ? `<button class="btn btn-sm btn-ms-open" data-idx="${idx}">Mark Done / File</button>` : ''}
                    ${st === 'done' && isA ? `<button class="btn btn-ok btn-sm btn-ms-approve" data-idx="${idx}">Approve</button>` : ''}
                  </div>
                </div>
                ${activeMsIdx === idx ? `
                  <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);display:grid;gap:8px">
                    <input id="inMsFile" value="${esc(m.fileName || '')}" placeholder="File name or Drive/GitHub link">
                    <input id="inMsNote" value="${esc(m.note || '')}" placeholder="Work summary...">
                    <button class="btn btn-primary btn-sm" id="btnMsSubmitDone" data-idx="${idx}">Submit Part Done</button>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>
      </div>
    `;

    const renderChatSection = () => `
      <div class="card">
        <b style="display:block;margin-bottom:8px">Messages &amp; Files (#${esc(deal.id)})</b>
        <div class="chat-box">
          ${chats.length === 0 ? `<div class="muted" style="text-align:center;padding:14px">No messages yet.</div>` : chats.map(c => {
            if (c.kind === 'system') return `<div class="chat-msg sys">${esc(c.text)}</div>`;
            const mine = c.senderVaultId === state.user?.vaultId;
            return `
              <div class="chat-msg ${mine ? 'mine' : ''}">
                <div style="font-size:11px;font-weight:700;color:var(--muted)">${esc(c.sender)} &middot; ${fd(c.ts)}</div>
                <div>${esc(c.text)}</div>
                ${c.fileName ? `<div style="margin-top:3px;font-size:11.5px"><b>File:</b> ${esc(c.fileName)}</div>` : ''}
              </div>
            `;
          }).join('')}
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <input id="inChatText" placeholder="Write message..." style="flex:2;min-width:170px">
          <input id="inChatFile" placeholder="File/link (optional)" style="flex:1;min-width:120px">
          <button class="btn btn-primary btn-sm" id="btnSendChat">Send</button>
        </div>
      </div>
    `;

    const renderReceiptSection = () => `
      <div class="card">
        <b style="display:block;margin-bottom:10px">Official Receipt, Gmail PDF &amp; WhatsApp</b>
        <div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center">
          <button class="btn btn-sm" id="btnDownloadPdf">Download PDF</button>
          <input id="inEmailPdfTo" value="${esc(emailTarget)}" placeholder="Gmail address..." style="width:auto;min-width:190px;padding:7px 10px;font-size:13px">
          <button class="btn btn-primary btn-sm" id="btnEmailPdf">Send Receipt PDF to Gmail</button>
          <button class="btn btn-sm" id="btnShareWa" style="color:#047857;border-color:#a7f3d0">WhatsApp Summary</button>
          <button class="btn btn-sm" id="btnCopyPublicLink">Copy 1-Tap Link</button>
        </div>
        ${emailStatusMsg ? `<div class="alert ${emailStatusMsg.startsWith('Error') ? 'err' : 'ok'}" style="margin-top:10px;margin-bottom:0">${esc(emailStatusMsg)}</div>` : ''}
      </div>

      ${(isSettled || (isWork && msTotal > 0 && msDone === msTotal)) ? `
        <div class="card" style="border:1px solid #a7f3d0">
          <b style="display:block;margin-bottom:8px">Partner Feedback &amp; Score</b>
          ${feedbacks.map(f => `
            <div class="alert ok" style="margin-bottom:8px">
              <b>${esc(f.fromName)}</b> rated <b>${esc(f.targetName)}</b>: ${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)} (${f.rating}/5)
              ${f.comment ? `<div>"${esc(f.comment)}"</div>` : ''}
            </div>
          `).join('')}
          ${!myFeedback ? `
            <div class="row" style="gap:8px">
              <select id="inFbRating" style="width:auto">
                <option value="5">5 ★ Excellent</option>
                <option value="4">4 ★ Good</option>
                <option value="3">3 ★ Average</option>
                <option value="2">2 ★ Issue</option>
                <option value="1">1 ★ Unresolved</option>
              </select>
              <input id="inFbComment" placeholder="Short feedback..." style="flex:1">
              <button class="btn btn-ok btn-sm" id="btnSubmitFb">Submit Rating</button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    `;

    root.innerHTML = `
      <div class="row" style="margin-bottom:10px">
        <button class="btn btn-sm" id="btnDetailBack">&larr; Back</button>
        <div style="display:flex;gap:6px">
          <span class="pill brand">${esc(roleLabel)}</span>
          <span class="pill ${isSettled ? 'ok' : deal.sigB ? 'brand' : 'warn'}">${isSettled ? 'Settled' : deal.sigB ? 'Active' : 'Pending Accept'}</span>
        </div>
      </div>

      <!-- Compact Hero Card -->
      <div class="card">
        <div class="row">
          <div>
            <div style="font-weight:800;font-size:18px">${esc(deal.title)} <span class="muted">#${esc(deal.id)}</span></div>
            <div class="muted">${esc(partner)} &middot; Due ${fd(deal.due)}</div>
          </div>
          <div style="text-align:right">
            <div style="font-weight:800;font-size:22px">${money(total)}</div>
            <div style="font-size:12px;color:var(--ok);font-weight:700">${money(verifiedPaid)} paid &middot; ${money(left)} left</div>
          </div>
        </div>

        ${!deal.sigB && !isA ? `
          <button class="btn btn-primary btn-full" id="btnAcceptDeal" style="margin-top:12px">Accept ${isWork ? 'Project' : 'Loan'}</button>
        ` : (payerIsCurrentUser && nextInst && activeTab !== 'payments' && activeTab !== 'repay') ? `
          <button class="btn btn-primary btn-sm" id="btnHeroQuickPay" style="margin-top:10px">Pay ${esc(nextInst.label || 'Now')} (${money(nextInst.amount)}) &rarr;</button>
        ` : ''}
      </div>

      <!-- Separate Clean Tabs Inside Project vs Simple Loan -->
      ${isWork ? `
        <div class="sub-tabs">
          <button class="sub-tab ${activeTab === 'parts' ? 'active' : ''}" data-st="parts">1. Parts (${msDone}/${msTotal})</button>
          <button class="sub-tab ${activeTab === 'payments' ? 'active' : ''}" data-st="payments">2. Payments (${money(verifiedPaid)}/${money(total)})</button>
          <button class="sub-tab ${activeTab === 'chat' ? 'active' : ''}" data-st="chat">3. Chat &amp; Files</button>
          <button class="sub-tab ${activeTab === 'receipt' ? 'active' : ''}" data-st="receipt">4. Receipt &amp; Gmail</button>
        </div>
        ${activeTab === 'parts' ? renderPartsSection() : activeTab === 'payments' ? renderPaymentsSection() : activeTab === 'chat' ? renderChatSection() : renderReceiptSection()}
      ` : `
        <div class="sub-tabs">
          <button class="sub-tab ${activeTab === 'repay' || activeTab === 'payments' ? 'active' : ''}" data-st="repay">Repayment Plan</button>
          <button class="sub-tab ${activeTab === 'chat' ? 'active' : ''}" data-st="chat">Messages</button>
          <button class="sub-tab ${activeTab === 'receipt' ? 'active' : ''}" data-st="receipt">Receipt &amp; Gmail PDF</button>
        </div>
        ${activeTab === 'chat' ? renderChatSection() : activeTab === 'receipt' ? renderReceiptSection() : renderPaymentsSection()}
      `}
    `;

    root.querySelector('#btnDetailBack').onclick = onBack;
    root.querySelectorAll('[data-st]').forEach(b => b.onclick = () => { activeTab = b.dataset.st; render(); });
    root.querySelector('#btnHeroQuickPay')?.addEventListener('click', () => {
      activeTab = isWork ? 'payments' : 'repay';
      activePayIdx = Number(nextInst.index);
      render();
    });

    root.querySelector('#btnAcceptDeal')?.addEventListener('click', async () => {
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/accept`, { method: 'POST', body: '{}' });
      if (!r.ok) return showToast(r.data.error || 'Failed.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Accepted!'); render();
    });

    root.querySelectorAll('.btn-open-pay').forEach(b => b.onclick = () => {
      activePayIdx = activePayIdx === Number(b.dataset.idx) ? null : Number(b.dataset.idx);
      render();
    });

    root.querySelector('#btnSubmitPay')?.addEventListener('click', async () => {
      const utr = root.querySelector('#inPayUtr')?.value.trim() || ('UTR' + Date.now().toString().slice(-8));
      const amt = Number(root.querySelector('#inPayAmt')?.value || 0);
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/pay`, {
        method: 'POST',
        body: JSON.stringify({ amount: amt, installmentIndex: activePayIdx, utr, mode: 'UPI' })
      });
      if (!r.ok) return showToast(r.data.error || 'Failed.');
      deal = r.data.agreement; activePayIdx = null; onDealUpdated(deal); showToast('Payment submitted!'); render();
    });

    root.querySelectorAll('.btn-confirm-pay').forEach(b => b.onclick = async () => {
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({ paymentId: b.dataset.pid })
      });
      if (!r.ok) return showToast(r.data.error || 'Failed.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Payment confirmed!'); render();
    });

    root.querySelectorAll('.btn-ms-open').forEach(b => b.onclick = () => {
      activeMsIdx = activeMsIdx === Number(b.dataset.idx) ? null : Number(b.dataset.idx);
      render();
    });

    root.querySelector('#btnMsSubmitDone')?.addEventListener('click', async (e) => {
      const idx = Number(e.target.dataset.idx);
      const fileName = root.querySelector('#inMsFile')?.value.trim() || '';
      const note = root.querySelector('#inMsNote')?.value.trim() || 'Completed';
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/milestone`, {
        method: 'POST',
        body: JSON.stringify({ index: idx, status: 'done', fileName, note })
      });
      if (!r.ok) return showToast(r.data.error || 'Failed.');
      deal = r.data.agreement; activeMsIdx = null; onDealUpdated(deal); showToast('Part marked Done!'); render();
    });

    root.querySelectorAll('.btn-ms-approve').forEach(b => b.onclick = async () => {
      const idx = Number(b.dataset.idx);
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/milestone`, {
        method: 'POST',
        body: JSON.stringify({ index: idx, status: 'approved' })
      });
      if (!r.ok) return showToast(r.data.error || 'Failed.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Part approved!'); render();
    });

    root.querySelector('#btnAddTaskInline')?.addEventListener('click', async () => {
      const t = prompt('Part name:');
      if (!t || !t.trim()) return;
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/milestone`, {
        method: 'POST',
        body: JSON.stringify({ title: t.trim(), amount: 0, status: 'pending' })
      });
      if (r.ok) { deal = r.data.agreement; onDealUpdated(deal); render(); }
    });

    root.querySelector('#btnSendChat')?.addEventListener('click', async () => {
      const text = root.querySelector('#inChatText')?.value.trim() || '';
      const fileName = root.querySelector('#inChatFile')?.value.trim() || '';
      if (!text && !fileName) return;
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/message`, {
        method: 'POST',
        body: JSON.stringify({ text, fileName })
      });
      if (r.ok) { deal = r.data.agreement; onDealUpdated(deal); render(); }
    });

    root.querySelector('#btnDownloadPdf')?.addEventListener('click', async () => {
      const res = await fetch(`/api/agreements/${encodeURIComponent(deal.id)}/pdf`, {
        headers: { Authorization: `Bearer ${state.token}` }
      });
      if (!res.ok) return showToast('Could not generate PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `Thinkable-${deal.id}.pdf`; a.click();
      URL.revokeObjectURL(url);
    });

    root.querySelector('#btnEmailPdf')?.addEventListener('click', async () => {
      emailTarget = root.querySelector('#inEmailPdfTo')?.value.trim() || '';
      if (!emailTarget || !emailTarget.includes('@')) return showToast('Enter a valid Gmail.');
      const btn = root.querySelector('#btnEmailPdf');
      btn.disabled = true; btn.textContent = 'Sending...';
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/email-pdf`, {
        method: 'POST',
        body: JSON.stringify({ to: emailTarget })
      });
      emailStatusMsg = (r.ok && r.data.status === 'sent')
        ? `Sent ${r.data.attachment} to ${r.data.recipient} (${r.data.messageId || 'ok'}).`
        : `Error: ${r.data.error || r.data.status || 'Delivery failed.'}`;
      render();
    });

    root.querySelector('#btnShareWa')?.addEventListener('click', () => {
      const link = `${location.origin}/p/${encodeURIComponent(deal.id)}`;
      const msg = `*Thinkable #${deal.id}* (${deal.title})\nAmount: ${money(total)} | Paid: ${money(verifiedPaid)} | Left: ${money(left)}\nAccept / View in 10 sec: ${link}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    });

    root.querySelector('#btnCopyPublicLink')?.addEventListener('click', async () => {
      const link = `${location.origin}/p/${encodeURIComponent(deal.id)}`;
      try { await navigator.clipboard.writeText(link); showToast('1-Tap invite link copied!'); }
      catch { showToast(link); }
    });

    root.querySelector('#btnSubmitFb')?.addEventListener('click', async () => {
      const rating = Number(root.querySelector('#inFbRating')?.value || 5);
      const comment = root.querySelector('#inFbComment')?.value.trim() || '';
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment })
      });
      if (r.ok) { deal = r.data.agreement; onDealUpdated(deal); showToast('Rating saved!'); render(); }
    });
  };

  render();
  refreshDeal();
}
