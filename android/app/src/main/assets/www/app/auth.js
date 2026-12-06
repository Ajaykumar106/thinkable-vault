/**
 * Thinkable Vault — Clean PayPal-Style Auth View (Phone OTP, Email/ID Login, Register)
 */
import { apiFetch, saveSession, esc } from './api.js';

export function renderAuth(root, { onAuthenticated, showToast }) {
  let tab = 'phone';
  let otpToken = '';

  const render = () => {
    root.innerHTML = `
      <div class="auth-wrap">
        <div class="card" style="padding:26px 22px">
          <div style="text-align:center;margin-bottom:18px">
            <img src="/icons/favicon.png" alt="Logo" style="width:44px;height:44px;border-radius:10px;margin-bottom:8px">
            <div style="font-size:21px;font-weight:800;letter-spacing:-0.02em;color:var(--brand-dark)">Thinkable Vault</div>
            <div class="muted" style="margin-top:4px">Simple two-party payments, work milestones &amp; PDF proof</div>
          </div>

          <div class="tabs">
            <button class="tab-btn ${tab === 'phone' ? 'active' : ''}" data-tab="phone">Phone OTP</button>
            <button class="tab-btn ${tab === 'login' ? 'active' : ''}" data-tab="login">Email / ID</button>
            <button class="tab-btn ${tab === 'register' ? 'active' : ''}" data-tab="register">Sign Up</button>
          </div>

          <div id="authErr" class="alert err" style="display:none"></div>

          ${tab === 'phone' ? `
            <label style="margin-top:0">Indian Mobile (+91)</label>
            <div style="display:flex;gap:8px;align-items:center">
              <span class="pill" style="padding:10px 12px;font-size:13px">+91</span>
              <input id="inPhone" type="tel" maxlength="10" placeholder="98XXXXXXXX" inputmode="numeric">
            </div>
            <div id="otpBox" style="display:none;margin-top:12px">
              <div id="otpPreview" class="alert ok" style="display:none"></div>
              <label style="margin-top:0">6-Digit OTP</label>
              <input id="inOtp" maxlength="6" inputmode="numeric" placeholder="6-digit code" style="text-align:center;font-weight:800;letter-spacing:0.25em">
              <div id="otpNewFields" style="display:none">
                <label>Your Full Name (New Account)</label>
                <input id="inOtpName" placeholder="e.g. Rahul Sharma">
                <label>Email (Optional, for Gmail PDF receipts)</label>
                <input id="inOtpEmail" type="email" placeholder="name@gmail.com">
              </div>
              <button class="btn btn-primary btn-full" id="btnVerifyOtp" style="margin-top:14px">Verify &amp; Continue</button>
            </div>
            <button class="btn btn-primary btn-full" id="btnSendOtp" style="margin-top:14px">Send OTP</button>
          ` : tab === 'login' ? `
            <label style="margin-top:0">Email, Phone, or Vault ID</label>
            <input id="inLoginId" placeholder="name@gmail.com or VID-18189">
            <label>Password</label>
            <input id="inLoginPass" type="password" placeholder="Enter password">
            <button class="btn btn-primary btn-full" id="btnDoLogin" style="margin-top:16px">Sign In</button>
          ` : `
            <label style="margin-top:0">Full Name</label>
            <input id="inRegName" placeholder="Your full name">
            <label>Email Address (for PDF receipts)</label>
            <input id="inRegEmail" type="email" placeholder="you@gmail.com">
            <label>Mobile Number (Optional)</label>
            <input id="inRegPhone" type="tel" maxlength="10" placeholder="10-digit mobile">
            <label>Password (6+ chars)</label>
            <input id="inRegPass" type="password" placeholder="Choose a password">
            <button class="btn btn-primary btn-full" id="btnDoRegister" style="margin-top:16px">Create Free Account</button>
          `}
        </div>
      </div>
    `;

    root.querySelectorAll('[data-tab]').forEach(b => {
      b.onclick = () => { tab = b.dataset.tab; render(); };
    });

    const showErr = (msg) => {
      const box = root.querySelector('#authErr');
      if (box) { box.textContent = msg; box.style.display = 'block'; }
    };

    const btnSendOtp = root.querySelector('#btnSendOtp');
    if (btnSendOtp) {
      btnSendOtp.onclick = async () => {
        const phone = (root.querySelector('#inPhone')?.value || '').replace(/[^0-9]/g, '');
        if (!/^[6-9]\d{9}$/.test(phone)) return showErr('Enter a valid 10-digit Indian mobile number.');
        btnSendOtp.disabled = true; btnSendOtp.textContent = 'Sending...';
        const r = await apiFetch('/api/auth/send-otp', { method: 'POST', body: JSON.stringify({ phone }) });
        btnSendOtp.disabled = false; btnSendOtp.textContent = 'Resend OTP';
        if (!r.ok) return showErr(r.data.error || 'Could not send OTP.');
        otpToken = r.data.otpToken || '';
        root.querySelector('#otpBox').style.display = 'block';
        root.querySelector('#otpNewFields').style.display = r.data.isNewUser ? 'block' : 'none';
        const prev = root.querySelector('#otpPreview');
        if (r.data.previewOtp) {
          prev.innerHTML = `<b>Preview OTP:</b> <code>${esc(r.data.previewOtp)}</code> <span style="font-size:11.5px">(Add FAST2SMS_API_KEY in Vercel for carrier SMS)</span>`;
          prev.style.display = 'block';
        }
      };
    }

    const btnVerifyOtp = root.querySelector('#btnVerifyOtp');
    if (btnVerifyOtp) {
      btnVerifyOtp.onclick = async () => {
        const phone = (root.querySelector('#inPhone')?.value || '').replace(/[^0-9]/g, '');
        const otp = (root.querySelector('#inOtp')?.value || '').trim();
        const fullName = (root.querySelector('#inOtpName')?.value || '').trim();
        const email = (root.querySelector('#inOtpEmail')?.value || '').trim();
        btnVerifyOtp.disabled = true; btnVerifyOtp.textContent = 'Verifying...';
        const r = await apiFetch('/api/auth/verify-otp', {
          method: 'POST',
          body: JSON.stringify({ phone, otp, otpToken, fullName, email })
        });
        btnVerifyOtp.disabled = false; btnVerifyOtp.textContent = 'Verify & Continue';
        if (!r.ok) return showErr(r.data.error || 'Invalid OTP.');
        saveSession(r.data.token, r.data.user);
        showToast(`Signed in as ${r.data.user.fullName} (${r.data.user.vaultId})`);
        onAuthenticated();
      };
    }

    const btnDoLogin = root.querySelector('#btnDoLogin');
    if (btnDoLogin) {
      btnDoLogin.onclick = async () => {
        const username = root.querySelector('#inLoginId')?.value.trim();
        const password = root.querySelector('#inLoginPass')?.value || '';
        if (!username || !password) return showErr('Enter credentials.');
        btnDoLogin.disabled = true; btnDoLogin.textContent = 'Signing in...';
        const r = await apiFetch('/api/auth/login', { method: 'POST', body: JSON.stringify({ username, password }) });
        btnDoLogin.disabled = false; btnDoLogin.textContent = 'Sign In';
        if (!r.ok) return showErr(r.data.error || 'Login failed.');
        saveSession(r.data.token, r.data.user);
        showToast(`Welcome back, ${r.data.user.fullName}`);
        onAuthenticated();
      };
    }

    const btnDoReg = root.querySelector('#btnDoRegister');
    if (btnDoReg) {
      btnDoReg.onclick = async () => {
        const fullName = root.querySelector('#inRegName')?.value.trim();
        const email = root.querySelector('#inRegEmail')?.value.trim();
        const phone = root.querySelector('#inRegPhone')?.value.trim();
        const password = root.querySelector('#inRegPass')?.value || '';
        if (!fullName || !email || password.length < 6) return showErr('Name, valid email, and 6+ char password required.');
        btnDoReg.disabled = true; btnDoReg.textContent = 'Creating...';
        const r = await apiFetch('/api/auth/register', { method: 'POST', body: JSON.stringify({ fullName, email, phone, password }) });
        btnDoReg.disabled = false; btnDoReg.textContent = 'Create Free Account';
        if (!r.ok) return showErr(r.data.error || 'Registration failed.');
        saveSession(r.data.token, r.data.user);
        showToast(`Account created! Vault ID: ${r.data.user.vaultId}`);
        onAuthenticated();
      };
    }
  };

  render();
}
