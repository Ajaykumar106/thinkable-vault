/**
 * Thinkable Vault — Two-Sided Project & Payment Room
 * Shows both parties' roles, Half-Half/Full payments, Work milestones, Isolated Chat, PDF in Gmail & Feedback.
 */
import { state, apiFetch, esc, money, fd, calcDealTotals, isUserPartyA } from './api.js';

export function renderDealDetail(root, dealId, { onBack, onDealUpdated, showToast }) {
  let deal = (state.deals || []).find(d => d.id === dealId) || null;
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
      root.innerHTML = `<div class="card"><div class="alert warn">Project #${esc(dealId)} not found.</div><button class="btn" id="btnBackMissing">&larr; Back Home</button></div>`;
      root.querySelector('#btnBackMissing').onclick = onBack;
      return;
    }

    const { total, verifiedPaid, pendingConfirm, left, msDone, msTotal, workPct } = calcDealTotals(deal);
    const isA = isUserPartyA(deal);
    const isSettled = left <= 1 && deal.sigA && deal.sigB;
    const yourRole = deal.type === 'work' ? (isA ? 'Client (Party A)' : 'Worker (Party B)') : (isA ? 'Lender / Sender (Party A)' : 'Borrower (Party B)');
    const partner = isA ? `${deal.partyB} (${deal.partyBVaultId || 'Pending'})` : `${deal.partyA} (${deal.partyAVaultId || ''})`;

    const dossier = Array.isArray(deal.dossier) ? deal.dossier : [];
    const chats = dossier.filter(x => x.kind === 'chat' || x.kind === 'system');
    const feedbacks = dossier.filter(x => x.kind === 'feedback');
    const myFeedback = feedbacks.find(f => f.fromVaultId === state.user?.vaultId);
    const s3Logs = dossier.filter(x => x.kind === 'storage');

    // Who is expected to pay? In work deals Client (A) pays Worker (B); in loan deals Borrower (B) repays Lender (A).
    const payerIsCurrentUser = deal.type === 'work' ? isA : !isA;
    const receiverUpi = deal.type === 'work' ? deal.partyBUpi : deal.partyAUpi;

    root.innerHTML = `
      <div class="row" style="margin-bottom:12px">
        <button class="btn btn-sm" id="btnDetailBack">&larr; All Projects</button>
        <div style="display:flex;gap:6px;flex-wrap:wrap">
          <span class="pill brand">Your Role: ${esc(yourRole)}</span>
          <span class="pill ${isSettled ? 'ok' : deal.sigB ? 'brand' : 'warn'}">${isSettled ? 'Settled' : deal.sigB ? 'Active' : 'Waiting Accept'}</span>
        </div>
      </div>

      <!-- Summary Card -->
      <div class="card">
        <div class="row">
          <div>
            <div style="font-weight:800;font-size:19px">${esc(deal.title)} <span class="muted" style="font-family:monospace">#${esc(deal.id)}</span></div>
            <div class="muted" style="margin-top:3px">Counterparty: <b>${esc(partner)}</b> &middot; Due: <b>${fd(deal.due)}</b></div>
          </div>
          <div style="text-align:right">
            <div style="font-weight:800;font-size:22px">${money(total)}</div>
            <div style="font-size:12px;color:var(--ok);font-weight:700">${money(verifiedPaid)} confirmed &middot; ${money(left)} left</div>
          </div>
        </div>

        ${deal.purpose ? `<div class="muted" style="margin-top:10px;padding-top:10px;border-top:1px solid var(--border)">${esc(deal.purpose)}</div>` : ''}

        ${!deal.sigB && !isA ? `
          <div class="alert warn" style="margin-top:12px;margin-bottom:0">
            <div class="row">
              <div><b>Action Required:</b> Review the amount, milestones, and split schedule, then accept to activate.</div>
              <button class="btn btn-primary btn-sm" id="btnAcceptDeal">Accept &amp; Join</button>
            </div>
          </div>
        ` : ''}

        <!-- PDF / Gmail / WhatsApp Bar -->
        <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px;padding-top:12px;border-top:1px solid var(--border);align-items:center">
          <button class="btn btn-sm" id="btnDownloadPdf">Download PDF</button>
          <input id="inEmailPdfTo" value="${esc(emailTarget)}" placeholder="Gmail for PDF..." style="width:auto;min-width:190px;padding:6px 10px;font-size:12.5px">
          <button class="btn btn-primary btn-sm" id="btnEmailPdf">Send PDF to Gmail</button>
          <button class="btn btn-sm" id="btnShareWa" style="color:#047857;border-color:#a7f3d0">Share WhatsApp Summary</button>
        </div>
        ${emailStatusMsg ? `<div class="alert ${emailStatusMsg.startsWith('Error') ? 'err' : 'ok'}" style="margin-top:10px;margin-bottom:0;font-size:12.5px">${esc(emailStatusMsg)}</div>` : ''}
        ${s3Logs.length > 0 ? `<div class="muted" style="margin-top:6px;font-size:11.5px">AWS S3 Archived: <code>${esc(s3Logs[s3Logs.length - 1].key)}</code></div>` : ''}
      </div>

      <!-- Payments & Half-Half Instalments -->
      <div class="card">
        <div class="row" style="margin-bottom:10px">
          <div>
            <div style="font-weight:800;font-size:15.5px">Payments &amp; Instalments (${deal.repaymentMode === 'half_half' ? '50/50 Half-Half' : deal.repaymentMode === 'bullet' ? 'Full Direct' : 'Instalments'})</div>
            <div class="muted">Payer submits UTR/UPI &rarr; Receiver confirms so both balances stay accurate.</div>
          </div>
          ${pendingConfirm > 0 ? `<span class="pill warn">${money(pendingConfirm)} awaiting confirmation</span>` : ''}
        </div>

        <div style="display:grid;gap:8px">
          ${(deal.installments || []).map(inst => {
            const st = String(inst.status || 'pending');
            const isPaid = st === 'paid' || st === 'VERIFIED';
            const isSub = st === 'submitted';
            return `
              <div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px;background:${isPaid ? 'var(--ok-bg)' : 'var(--surface)'}">
                <div class="row">
                  <div>
                    <div style="font-weight:700;font-size:14px">${esc(inst.label || `Part ${inst.index}`)} &mdash; ${money(inst.amount)}</div>
                    <div class="muted" style="font-size:12px">Due: ${esc(inst.dueDate || deal.due)} ${inst.utr ? '&middot; UTR: <code>' + esc(inst.utr) + '</code>' : ''}</div>
                  </div>
                  <div style="display:flex;gap:6px;align-items:center">
                    ${isPaid ? `<span class="pill ok">Paid &amp; Confirmed</span>`
                      : isSub ? `<span class="pill warn">Submitted (Wait Confirm)</span>`
                      : `<span class="pill">Pending</span>`}
                    ${!isPaid && !isSub && payerIsCurrentUser ? `
                      <button class="btn btn-primary btn-sm btn-open-pay" data-idx="${inst.index}" data-amt="${inst.amount}">Pay ${money(inst.amount)}</button>
                    ` : ''}
                  </div>
                </div>
                ${activePayIdx === Number(inst.index) ? `
                  <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);display:grid;gap:8px">
                    ${receiverUpi ? `<div class="muted">Receiver UPI ID: <b>${esc(receiverUpi)}</b> <a class="btn btn-sm" href="upi://pay?pa=${encodeURIComponent(receiverUpi)}&am=${inst.amount}&cu=INR&tn=${encodeURIComponent(deal.id)}" target="_blank">Open UPI App</a></div>` : ''}
                    <div style="display:flex;gap:8px;flex-wrap:wrap">
                      <input id="inPayUtr" placeholder="Enter 12-digit UPI UTR / Ref No." style="flex:1;min-width:170px">
                      <input id="inPayAmt" type="number" value="${inst.amount}" style="width:110px">
                      <button class="btn btn-ok btn-sm" id="btnSubmitPay">Submit Payment</button>
                    </div>
                  </div>
                ` : ''}
              </div>
            `;
          }).join('')}
        </div>

        <!-- Receiver Confirmation List -->
        ${(deal.payments || []).filter(p => p.status === 'PENDING_CONFIRM').map(pm => {
          const canConfirm = pm.paidByVaultId !== state.user?.vaultId;
          return `
            <div class="alert warn" style="margin-top:10px;margin-bottom:0">
              <div class="row">
                <div>
                  <b>${esc(pm.paidBy)}</b> logged <b>${money(pm.amt || pm.amount)}</b> (${esc(pm.note || 'Payment')}) &middot; UTR: <code>${esc(pm.utr)}</code>
                </div>
                ${canConfirm ? `<button class="btn btn-ok btn-sm btn-confirm-pay" data-pid="${esc(pm.id)}">Confirm Received</button>` : `<span class="pill warn">Waiting Partner Confirm</span>`}
              </div>
            </div>
          `;
        }).join('')}
      </div>

      <!-- Work Milestones & File Deliverables -->
      ${(deal.type === 'work' || msTotal > 0) ? `
        <div class="card">
          <div class="row" style="margin-bottom:8px">
            <div>
              <div style="font-weight:800;font-size:15.5px">Work Progress &amp; Files (${msDone}/${msTotal} Done &middot; ${workPct}%)</div>
              <div class="muted">Track exact deliverable progress and files inside this project only.</div>
            </div>
            <button class="btn btn-sm" id="btnAddTaskInline">+ Add Task</button>
          </div>
          <div class="progress-track"><div class="progress-fill" style="width:${workPct}%;background:var(--ok)"></div></div>
          <div style="display:grid;gap:8px;margin-top:10px">
            ${(deal.milestones || []).map((m, idx) => {
              const st = m.status || 'pending';
              return `
                <div style="padding:10px 12px;border:1px solid var(--border);border-radius:10px">
                  <div class="row">
                    <div>
                      <div style="font-weight:700">${esc(m.title)} ${m.amount ? `(${money(m.amount)})` : ''}</div>
                      <div class="muted" style="font-size:12px">
                        ${m.fileName ? `File/Link: <b>${esc(m.fileName)}</b> &middot; ` : ''}${esc(m.note || 'No deliverable note yet')}
                      </div>
                    </div>
                    <div style="display:flex;gap:6px;align-items:center">
                      <span class="pill ${st === 'approved' ? 'ok' : st === 'done' ? 'brand' : 'warn'}">${esc(st.toUpperCase())}</span>
                      ${st === 'pending' ? `<button class="btn btn-sm btn-ms-open" data-idx="${idx}">Mark Done / Add File</button>` : ''}
                      ${st === 'done' && isA ? `<button class="btn btn-ok btn-sm btn-ms-approve" data-idx="${idx}">Approve Work</button>` : ''}
                    </div>
                  </div>
                  ${activeMsIdx === idx ? `
                    <div style="margin-top:10px;padding-top:10px;border-top:1px dashed var(--border);display:grid;gap:8px">
                      <input id="inMsFile" value="${esc(m.fileName || '')}" placeholder="File name or Drive/GitHub link (e.g. build-v1.zip)">
                      <input id="inMsNote" value="${esc(m.note || '')}" placeholder="Short summary of work completed...">
                      <button class="btn btn-primary btn-sm" id="btnMsSubmitDone" data-idx="${idx}">Submit Deliverable Done</button>
                    </div>
                  ` : ''}
                </div>
              `;
            }).join('')}
          </div>
        </div>
      ` : ''}

      <!-- Isolated Per-Project Messages & Audit Feed -->
      <div class="card">
        <div style="font-weight:800;font-size:15.5px;margin-bottom:8px">Project Messages &amp; File Updates (#${esc(deal.id)})</div>
        <div class="chat-box" id="dealChatBox">
          ${chats.length === 0 ? `<div class="muted" style="text-align:center;padding:14px">No messages in this project yet.</div>` : chats.map(c => {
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
          <input id="inChatText" placeholder="Write project update..." style="flex:2;min-width:170px">
          <input id="inChatFile" placeholder="File/ref (optional)" style="flex:1;min-width:120px">
          <button class="btn btn-primary btn-sm" id="btnSendChat">Send</button>
        </div>
      </div>

      <!-- Post-Project Completion Feedback -->
      ${(isSettled || (msTotal > 0 && msDone === msTotal)) ? `
        <div class="card" style="border:1px solid #a7f3d0">
          <div style="font-weight:800;font-size:15.5px;margin-bottom:6px">Project Feedback &amp; Partner Rating</div>
          ${feedbacks.map(f => `
            <div class="alert ok" style="margin-bottom:8px">
              <b>${esc(f.fromName)}</b> rated <b>${esc(f.targetName)}</b>: ${'★'.repeat(f.rating)}${'☆'.repeat(5 - f.rating)} (${f.rating}/5)
              ${f.comment ? `<div style="margin-top:2px">"${esc(f.comment)}"</div>` : ''}
            </div>
          `).join('')}
          ${!myFeedback ? `
            <div class="row" style="gap:8px">
              <select id="inFbRating" style="width:auto">
                <option value="5">5 ★ Excellent</option>
                <option value="4">4 ★ Good</option>
                <option value="3">3 ★ Average</option>
                <option value="2">2 ★ Late / Issue</option>
                <option value="1">1 ★ Unresolved</option>
              </select>
              <input id="inFbComment" placeholder="Share feedback to improve future trust score..." style="flex:1">
              <button class="btn btn-ok btn-sm" id="btnSubmitFb">Submit Feedback</button>
            </div>
          ` : ''}
        </div>
      ` : ''}
    `;

    root.querySelector('#btnDetailBack').onclick = onBack;

    root.querySelector('#btnAcceptDeal')?.addEventListener('click', async () => {
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/accept`, { method: 'POST', body: '{}' });
      if (!r.ok) return showToast(r.data.error || 'Failed to accept.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Project accepted & active!'); render();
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
      if (!r.ok) return showToast(r.data.error || 'Payment log failed.');
      deal = r.data.agreement; activePayIdx = null; onDealUpdated(deal); showToast('Payment submitted for confirmation!'); render();
    });

    root.querySelectorAll('.btn-confirm-pay').forEach(b => b.onclick = async () => {
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/confirm-payment`, {
        method: 'POST',
        body: JSON.stringify({ paymentId: b.dataset.pid })
      });
      if (!r.ok) return showToast(r.data.error || 'Confirm failed.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Payment confirmed & balance updated!'); render();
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
      if (!r.ok) return showToast(r.data.error || 'Update failed.');
      deal = r.data.agreement; activeMsIdx = null; onDealUpdated(deal); showToast('Milestone marked Done!'); render();
    });

    root.querySelectorAll('.btn-ms-approve').forEach(b => b.onclick = async () => {
      const idx = Number(b.dataset.idx);
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/milestone`, {
        method: 'POST',
        body: JSON.stringify({ index: idx, status: 'approved' })
      });
      if (!r.ok) return showToast(r.data.error || 'Approval failed.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Milestone approved!'); render();
    });

    root.querySelector('#btnAddTaskInline')?.addEventListener('click', async () => {
      const t = prompt('New task / milestone title:');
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
      if (!r.ok) return showToast(r.data.error || 'Failed to send.');
      deal = r.data.agreement; onDealUpdated(deal); render();
    });

    root.querySelector('#btnDownloadPdf')?.addEventListener('click', async () => {
      const res = await fetch(`/api/agreements/${encodeURIComponent(deal.id)}/pdf`, {
        headers: { Authorization: `Bearer ${state.token}` }
      });
      if (!res.ok) return showToast('Could not generate PDF.');
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url; a.download = `Thinkable-Vault-${deal.id}.pdf`; a.click();
      URL.revokeObjectURL(url);
    });

    root.querySelector('#btnEmailPdf')?.addEventListener('click', async () => {
      emailTarget = root.querySelector('#inEmailPdfTo')?.value.trim() || '';
      if (!emailTarget || !emailTarget.includes('@')) return showToast('Enter a valid Gmail address.');
      const btn = root.querySelector('#btnEmailPdf');
      btn.disabled = true; btn.textContent = 'Sending PDF...';
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/email-pdf`, {
        method: 'POST',
        body: JSON.stringify({ to: emailTarget })
      });
      if (r.ok && r.data.status === 'sent') {
        emailStatusMsg = `PDF (${r.data.attachment}, ${r.data.pdfBytes} bytes) delivered to ${r.data.recipient} via ${r.data.provider} (ID: ${r.data.messageId || 'ok'}).`;
      } else {
        emailStatusMsg = `Error: ${r.data.error || r.data.status || 'Could not send email (add Gmail SMTP credentials in Vercel to deliver to any 2nd party email).'}`;
      }
      render();
    });

    root.querySelector('#btnShareWa')?.addEventListener('click', () => {
      const link = `${location.origin}/?deal=${encodeURIComponent(deal.id)}`;
      const msg = `*Thinkable Vault Project #${deal.id}*\n${deal.title}\nParties: ${deal.partyA} <-> ${deal.partyB}\nAmount: ${money(total)} | Paid: ${money(verifiedPaid)} | Left: ${money(left)}\nWork: ${msDone}/${msTotal} tasks done\nOpen in Vault: ${link}`;
      window.open(`https://wa.me/?text=${encodeURIComponent(msg)}`, '_blank', 'noopener');
    });

    root.querySelector('#btnSubmitFb')?.addEventListener('click', async () => {
      const rating = Number(root.querySelector('#inFbRating')?.value || 5);
      const comment = root.querySelector('#inFbComment')?.value.trim() || '';
      const r = await apiFetch(`/api/agreements/${encodeURIComponent(deal.id)}/feedback`, {
        method: 'POST',
        body: JSON.stringify({ rating, comment })
      });
      if (!r.ok) return showToast(r.data.error || 'Failed to save feedback.');
      deal = r.data.agreement; onDealUpdated(deal); showToast('Feedback saved & Trust Score updated!'); render();
    });
  };

  render();
  refreshDeal();
}
