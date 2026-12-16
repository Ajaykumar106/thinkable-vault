/**
 * Thinkable — 1-Tap Public Shareable Deal Preview (/p/:id) with Inline Phone OTP Accept
 */
import { apiFetch, saveSession, esc, money, fd } from './api.js';

export async function renderPublicPreview(root, dealId, { onAuthenticated, onSignInClick, showToast }) {
  root.innerHTML = `<div class="auth-wrap"><div class="card" style="text-align:center;padding:28px"><div class="muted">Loading deal #${esc(dealId)}...</div></div></div>`;

  const r = await apiFetch(`/api/agreements/public/${encodeURIComponent(dealId)}`);
  if (!r.ok || !r.data.deal) {
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="card" style="text-align:center;padding:24px">
          <div style="font-weight:800;font-size:17px;margin-bottom:6px">Link Not Found</div>
          <div class="muted" style="margin-bottom:14px">This deal link (#${esc(dealId)}) does not exist or was removed.</div>
          <button class="btn btn-primary" id="btnPubGoLogin">Go to Sign In</button>
        </div>
      </div>
    `;
    root.querySelector('#btnPubGoLogin').onclick = onSignInClick;
    return;
  }

  const d = r.data.deal;
  let otpToken = '';

  const renderCard = () => {
    const modeLabel = d.repaymentMode === 'half_half' ? '50/50 Half-Half Split' : d.repaymentMode === 'bullet' ? 'Full Direct Pay' : 'Instalments';
    root.innerHTML = `
      <div class="auth-wrap" style="max-width:460px">
        <div class="card" style="padding:24px">
          <div style="text-align:center;margin-bottom:14px">
            <img src="/icons/favicon.png" alt="Logo" style="width:40px;height:40px;border-radius:10px;margin-bottom:6px">
            <div class="pill brand">${d.type === 'work' ? 'WORK PROJECT INVITE' : 'LOAN / PAYMENT REQUEST'}</div>
            <div style="font-weight:800;font-size:20px;margin-top:8px">${esc(d.title)}</div>
            <div class="muted">#${esc(d.id)} &middot; From <b>${esc(d.partyA)}</b> (${esc(d.partyAVaultId || '')})</div>
          </div>

          <div class="big-amt-box" style="margin-bottom:14px">
            <div class="kpi-label">Total Amount</div>
            <div style="font-size:32px;font-weight:900;color:var(--brand-dark)">${money(d.amount)}</div>
            <div class="muted" style="margin-top:2px">${esc(modeLabel)} &middot; Due ${fd(d.due)}${d.partsCount > 0 ? ` &middot; ${d.partsCount} Parts` : ''}</div>
          </div>

          <div id="pubErr" class="alert err" style="display:none"></div>

          <div style="font-weight:700;font-size:13.5px;margin-bottom:6px">Quick Accept with Mobile OTP (10 sec)</div>
          <div style="display:flex;gap:8px;align-items:center">
            <span class="pill" style="padding:10px 12px">+91</span>
            <input id="pubPhone" type="tel" maxlength="10" inputmode="numeric" placeholder="Enter your 10-digit mobile">
          </div>

          <div id="pubOtpStep2" style="display:none;margin-top:10px">
            <div id="pubOtpPrev" class="alert ok" style="display:none"></div>
            <input id="pubOtpCode" maxlength="6" inputmode="numeric" placeholder="6-digit OTP" style="text-align:center;font-weight:800;letter-spacing:0.25em;margin-bottom:8px">
            <div id="pubNewNameWrap" style="display:none;margin-bottom:8px">
              <input id="pubNewName" placeholder="Your Full Name">
            </div>
            <button class="btn btn-ok btn-full" id="btnPubVerify">Verify &amp; Open Project</button>
          </div>

          <button class="btn btn-primary btn-full" id="btnPubSendOtp" style="margin-top:12px">Send OTP to View &amp; Accept</button>
          <button class="btn btn-full" id="btnPubOtherLogin" style="margin-top:8px">Sign In with Email / Password instead</button>
        </div>
      </div>
    `;

    const showErr = (msg) => {
      const box = root.querySelector('#pubErr');
      if (box) { box.textContent = msg; box.style.display = 'block'; }
    };

    root.querySelector('#btnPubOtherLogin').onclick = onSignInClick;
    root.querySelector('#btnPubSendOtp').onclick = async () => {
      const phone = (root.querySelector('#pubPhone')?.value || '').replace(/[^0-9]/g, '');
      if (!/^[6-9]\d{9}$/.test(phone)) return showErr('Enter a valid 10-digit mobile number.');
      const btn = root.querySelector('#btnPubSendOtp');
      btn.disabled = true; btn.textContent = 'Sending...';
      const sr = await apiFetch('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ phone }) });
      btn.disabled = false; btn.textContent = 'Resend OTP';
      if (!sr.ok) return showErr(sr.data.error || 'Failed.');
      otpToken = sr.data.otpToken || '';
      root.querySelector('#pubOtpStep2').style.display = 'block';
      root.querySelector('#pubNewNameWrap').style.display = sr.data.isNewUser ? 'block' : 'none';
      if (sr.data.previewOtp) {
        const pv = root.querySelector('#pubOtpPrev');
        pv.innerHTML = `<b>Quick OTP:</b> <code>${esc(sr.data.previewOtp)}</code>`;
        pv.style.display = 'block';
      }
    };

    root.querySelector('#btnPubVerify').onclick = async () => {
      const phone = (root.querySelector('#pubPhone')?.value || '').replace(/[^0-9]/g, '');
      const otp = (root.querySelector('#pubOtpCode')?.value || '').trim();
      const fullName = (root.querySelector('#pubNewName')?.value || '').trim();
      const btn = root.querySelector('#btnPubVerify');
      btn.disabled = true; btn.textContent = 'Opening...';
      const vr = await apiFetch('/api/auth/verify-otp', {
        method: 'POST',
        body: JSON.stringify({ phone, otp, otpToken, fullName })
      });
      btn.disabled = false; btn.textContent = 'Verify & Open Project';
      if (!vr.ok) return showErr(vr.data.error || 'Invalid OTP.');
      saveSession(vr.data.token, vr.data.user);
      showToast(`Signed in as ${vr.data.user.fullName}`);
      onAuthenticated(d.id);
    };
  };

  renderCard();
}
