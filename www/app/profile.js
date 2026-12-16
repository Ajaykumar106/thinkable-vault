/**
 * Thinkable Vault — Profile, UPI Settings, Backend Health (DB/S3/Auth) & Founder Panel
 */
import { state, apiFetch, saveSession, esc } from './api.js';

export function renderProfile(root, { onLogout, showToast }) {
  let sysStatus = null;
  let adminUsers = null;
  const isFounder = (state.user?.email || '').toLowerCase() === 'ajaykumarmahto803@gmail.com';

  const loadData = async () => {
    if (isFounder) {
      const [s, u] = await Promise.all([apiFetch('/api/system/status'), apiFetch('/api/admin/users')]);
      if (s.ok) sysStatus = s.data;
      if (u.ok) adminUsers = u.data;
      render();
    }
  };

  const render = () => {
    const u = state.user || {};
    root.innerHTML = `
      <div class="grid-2">
        <div class="card">
          <div style="font-weight:800;font-size:17px;margin-bottom:4px">${esc(u.fullName)}</div>
          <div style="margin-bottom:12px">
            <span class="pill brand">${esc(u.vaultId)}</span>
            <span class="pill ok">${esc(u.kycTier || 'Verified')}</span>
          </div>
          <label style="margin-top:0">Full Name</label>
          <input id="pName" value="${esc(u.fullName || '')}">
          <label>Mobile Number</label>
          <input id="pPhone" value="${esc(u.phone || '')}" placeholder="10-digit Indian mobile">
          <label>UPI ID (for direct 0% fee payments)</label>
          <input id="pUpi" value="${esc(u.upiId || '')}" placeholder="name@okaxis or mobile@upi">
          <button class="btn btn-primary btn-full" id="btnSaveProf" style="margin-top:14px">Save Profile &amp; UPI</button>
          <button class="btn btn-danger btn-full" id="btnProfSignOut" style="margin-top:8px">Sign Out</button>
        </div>

        ${isFounder ? `
          <div class="card">
            <div style="font-weight:800;font-size:16px;margin-bottom:8px">Founder System Status</div>
            ${!sysStatus ? `<div class="muted">Loading system diagnostics...</div>` : `
              <div style="display:grid;gap:8px;font-size:13px">
                <div class="row"><span>Device Offline Cache</span><span class="pill ok">Active</span></div>
                <div class="row"><span>Neon Cloud Database</span><span class="pill ${sysStatus.database.connected ? 'ok' : 'err'}">${sysStatus.database.connected ? 'Connected' : 'Offline'}</span></div>
                <div class="row"><span>AWS S3 File Storage</span><span class="pill ${sysStatus.storage.s3Configured ? 'ok' : 'warn'}">${sysStatus.storage.s3Configured ? `Connected (${esc(sysStatus.storage.bucket)})` : 'Waiting AWS Env Keys'}</span></div>
                <div class="row"><span>Gmail PDF Dispatch</span><span class="pill ${sysStatus.email.resendConfigured || sysStatus.email.smtpConfigured ? 'ok' : 'warn'}">${sysStatus.email.smtpConfigured ? 'SMTP + Resend Live' : sysStatus.email.resendConfigured ? 'Resend Live' : 'Not Configured'}</span></div>
                <div class="row"><span>Phone OTP SMS</span><span class="pill ${sysStatus.auth.smsGatewayLive ? 'ok' : 'warn'}">${sysStatus.auth.smsGatewayLive ? 'SMS Gateway Live' : 'Preview OTP Mode'}</span></div>
                <div class="row"><span>Auth Token Security</span><span class="pill ok">Signed HMAC + PBKDF2</span></div>
              </div>
            `}
          </div>
        ` : `
          <div class="card">
            <div style="font-weight:800;font-size:16px;margin-bottom:8px">Share Your Vault ID</div>
            <div class="muted" style="margin-bottom:10px">Share your 5-digit ID <b>${esc(u.vaultId)}</b> with clients or friends so they can send loans, projects, or instant UPI requests.</div>
            <div style="padding:12px;border-radius:10px;background:var(--brand-soft);font-size:13px">
              <b>Account Sync:</b> Saved on this device + cloud synced
            </div>
          </div>
        `}
      </div>

      ${isFounder ? `
        <div class="card" style="border:1px solid var(--brand)">
          <div class="row" style="margin-bottom:8px">
            <div style="font-weight:800;font-size:16px;color:var(--brand-dark)">Founder Directory: Registered Users (${adminUsers?.total ?? '...'})</div>
            <button class="btn btn-sm" id="btnRefreshAdmin">Refresh</button>
          </div>
          <div style="max-height:220px;overflow-y:auto;display:grid;gap:6px;margin-bottom:14px">
            ${(adminUsers?.users || []).map(x => `
              <div style="padding:8px 10px;border:1px solid var(--border);border-radius:8px;font-size:12.5px" class="row">
                <div><b>${esc(x.fullName)}</b> <span class="pill brand">${esc(x.vaultId)}</span></div>
                <div class="muted">${esc(x.email || '')} ${x.phone ? '&middot; +91 ' + esc(x.phone) : ''}</div>
              </div>
            `).join('')}
          </div>
          <div style="border-top:1px solid var(--border);padding-top:12px">
            <label style="margin-top:0">Email Update to All Registered Users</label>
            <input id="bcSubj" placeholder="Subject" style="margin-bottom:8px">
            <textarea id="bcMsg" rows="2" placeholder="Write announcement..."></textarea>
            <button class="btn btn-primary btn-sm" id="btnSendBc" style="margin-top:8px">Send Email Update</button>
          </div>
        </div>
      ` : ''}
    `;

    root.querySelector('#btnSaveProf').onclick = async () => {
      const fullName = root.querySelector('#pName').value.trim();
      const phone = root.querySelector('#pPhone').value.trim();
      const upiId = root.querySelector('#pUpi').value.trim();
      const r = await apiFetch('/api/users/profile', { method: 'POST', body: JSON.stringify({ fullName, phone, upiId }) });
      if (!r.ok) return showToast(r.data.error || 'Failed to save.');
      saveSession(state.token, r.data.user);
      showToast('Profile saved to device & Neon DB.');
      render();
    };

    root.querySelector('#btnProfSignOut').onclick = onLogout;
    root.querySelector('#btnRefreshAdmin')?.addEventListener('click', loadData);
    root.querySelector('#btnSendBc')?.addEventListener('click', async () => {
      const subject = root.querySelector('#bcSubj').value.trim() || 'Thinkable Vault Update';
      const message = root.querySelector('#bcMsg').value.trim();
      if (!message) return showToast('Enter a message.');
      const r = await apiFetch('/api/admin/broadcast', { method: 'POST', body: JSON.stringify({ subject, message, recipientEmail: 'ALL' }) });
      if (r.ok) showToast(`Update sent to ${r.data.queuedCount} user(s).`);
      else showToast(r.data.error || 'Broadcast failed.');
    });
  };

  render();
  loadData();
}
