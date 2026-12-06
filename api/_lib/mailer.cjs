/**
 * Thinkable Vault — Enterprise Transactional Email Engine
 * Auto Gmail / SMTP / Resend Dispatcher for Legal Instruments & Payment Proof
 * Designed for high concurrency, zero-crash resilience, and bank-grade HTML templates.
 */

const tls = require('node:tls');
const net = require('node:net');
const https = require('node:https');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const os = require('node:os');

// Ensure email preview folder exists
const PREVIEW_DIR = process.env.VERCEL ? path.join(os.tmpdir(), '.agr_data', 'emails') : path.join(__dirname, '.agr_data', 'emails');
try {
  if (!fs.existsSync(PREVIEW_DIR)) fs.mkdirSync(PREVIEW_DIR, { recursive: true });
} catch {}

// Environment Configuration
function getConfig() {
  return {
    smtpHost: process.env.SMTP_HOST || 'smtp.gmail.com',
    smtpPort: parseInt(process.env.SMTP_PORT || '465', 10),
    smtpUser: process.env.SMTP_USER || '',
    smtpPass: process.env.SMTP_PASS || '',
    smtpFrom: process.env.SMTP_FROM || (process.env.SMTP_USER ? `"Thinkable Vault" <${process.env.SMTP_USER}>` : '"Thinkable Vault" <notifications@thinkable.vault>'),
    resendApiKey: process.env.RESEND_API_KEY || '',
    appUrl: process.env.APP_URL || 'http://localhost:3000'
  };
}

/* ─── Modern Bank-Grade HTML Templates ─── */

function wrapEmailHtml({ title, preheader, badge, badgeColor = '#4361ee', bodyContent, actionUrl, actionText, footerNote }) {
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <title>${title}</title>
  <style>
    body { margin:0; padding:0; background-color:#f4f6fb; font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif; color:#1e293b; line-height:1.6; }
    table { border-collapse:collapse; }
    .wrapper { width:100%; max-width:600px; margin:24px auto; background:#ffffff; border-radius:16px; overflow:hidden; box-shadow:0 10px 30px rgba(0,0,0,0.06); border:1px solid #e2e8f0; }
    .header { background:linear-gradient(135deg, #1e1b4b 0%, #312e81 50%, #4338ca 100%); padding:32px 28px; text-align:center; color:#ffffff; }
    .logo-badge { display:inline-flex; align-items:center; gap:8px; background:rgba(255,255,255,0.12); padding:6px 14px; border-radius:99px; font-size:12px; font-weight:700; letter-spacing:0.05em; text-transform:uppercase; margin-bottom:12px; }
    .title { margin:0; font-size:22px; font-weight:800; letter-spacing:-0.02em; color:#ffffff; }
    .content { padding:32px 28px; }
    .pill { display:inline-block; padding:4px 12px; border-radius:99px; font-size:12px; font-weight:800; text-transform:uppercase; letter-spacing:0.04em; background:${badgeColor}15; color:${badgeColor}; margin-bottom:16px; border:1px solid ${badgeColor}30; }
    .metrics-card { background:#f8fafc; border:1px solid #e2e8f0; border-radius:12px; padding:18px; margin:20px 0; }
    .metric-row { display:flex; justify-content:space-between; padding:8px 0; border-bottom:1px solid #edf2f7; font-size:13.5px; }
    .metric-row:last-child { border-bottom:none; padding-bottom:0; }
    .metric-label { color:#64748b; font-weight:600; }
    .metric-val { color:#0f172a; font-weight:700; text-align:right; }
    .amount-hero { text-align:center; padding:22px; background:linear-gradient(180deg, #ecfdf5 0%, #f0fdf4 100%); border:1px solid #bbf7d0; border-radius:14px; margin:20px 0; }
    .amount-label { font-size:12px; font-weight:800; color:#15803d; text-transform:uppercase; letter-spacing:0.05em; margin-bottom:4px; }
    .amount-value { font-size:32px; font-weight:900; color:#166534; letter-spacing:-0.03em; }
    .btn-action { display:inline-block; width:100%; box-sizing:border-box; background:linear-gradient(135deg, #4338ca 0%, #3730a3 100%); color:#ffffff !important; text-align:center; padding:14px 24px; border-radius:10px; font-weight:800; font-size:14px; text-decoration:none; margin:24px 0 12px; box-shadow:0 4px 14px rgba(67,56,202,0.35); }
    .audit-box { background:#f1f5f9; border-radius:8px; padding:12px 14px; font-size:11.5px; color:#475569; margin-top:20px; font-family:ui-monospace,SFMono-Regular,Consolas,monospace; line-height:1.5; }
    .footer { background:#f8fafc; padding:24px 28px; text-align:center; font-size:11.5px; color:#94a3b8; border-top:1px solid #e2e8f0; line-height:1.6; }
    .footer-links { margin-top:10px; }
    .footer-links a { color:#64748b; text-decoration:none; margin:0 8px; font-weight:600; }
  </style>
</head>
<body>
  <div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${preheader || title}</div>
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
    <tr>
      <td align="center">
        <div class="wrapper">
          <div class="header">
            <div class="logo-badge">🛡️ Thinkable Agreement Vault</div>
            <h1 class="title">${title}</h1>
          </div>
          <div class="content">
            ${badge ? `<div class="pill">${badge}</div>` : ''}
            ${bodyContent}
            ${actionUrl ? `<a href="${actionUrl}" class="btn-action" target="_blank">${actionText || 'View Instrument in Vault →'}</a>` : ''}
            ${footerNote ? `<div class="audit-box">${footerNote}</div>` : ''}
          </div>
          <div class="footer">
            <div>This automated legal notice was cryptographically sealed by <b>Thinkable Agreement Vault</b>.</div>
            <div>Valid and legally binding under Section 65B of the Indian Evidence Act, 1872 &amp; Information Technology Act, 2000.</div>
            <div class="footer-links">
              <a href="${actionUrl || '#'}">View Instrument</a> • 
              <a href="${actionUrl || '#'}">Sec 65B Certificate</a> • 
              <a href="#">Support Desk</a>
            </div>
          </div>
        </div>
      </td>
    </tr>
  </table>
</body>
</html>`;
}

function formatInr(num) {
  const n = Number(num || 0);
  return '₹' + n.toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

function generateLoanInstallmentsFallback(agr) {
  if (agr.type !== 'loan') return [];
  const mode = agr.repaymentMode || 'emi_6';
  const months = mode === 'emi_6' ? 6 : (mode === 'emi_3' ? 3 : (mode === 'emi_12' ? 12 : 1));
  const amt = Number(agr.amount || 0);
  const rate = Number(agr.rate || 0);
  const interest = Math.round(amt * (rate / 100) * (months / 12));
  const total = amt + interest;
  const emi = Math.round(total / months);
  const start = agr.start ? new Date(agr.start) : new Date();

  const list = [];
  for (let i = 1; i <= months; i++) {
    const d = new Date(start);
    d.setMonth(d.getMonth() + i);
    const isLast = i === months;
    list.push({
      idx: i,
      month: `Month ${i} of ${months}`,
      dueDate: d.toISOString().split('T')[0],
      amt: isLast ? (total - emi * (months - 1)) : emi,
      status: 'PENDING'
    });
  }
  return list;
}

function renderInstallmentsTableHtml(installments) {
  if (!Array.isArray(installments) || installments.length === 0) return '';
  return `
    <div style="margin-top:16px;background:#f8fafc;border:1.5px solid #cbd5e1;border-radius:10px;padding:14px">
      <div style="font-weight:800;font-size:12px;color:#1e293b;margin-bottom:8px;text-transform:uppercase;letter-spacing:0.05em">
        📅 SCHEDULED REPAYMENT DATES &amp; EMI BREAKDOWN (${installments.length} INSTALMENTS):
      </div>
      <table style="width:100%;border-collapse:collapse;font-size:12px">
        <thead>
          <tr style="background:#edf2f7;color:#475569;font-weight:700">
            <th style="padding:6px 8px;text-align:left;border-bottom:1px solid #cbd5e1">Instalment</th>
            <th style="padding:6px 8px;text-align:left;border-bottom:1px solid #cbd5e1">Due Date</th>
            <th style="padding:6px 8px;text-align:right;border-bottom:1px solid #cbd5e1">Amount Due</th>
          </tr>
        </thead>
        <tbody>
          ${installments.map(inst => `
            <tr style="border-bottom:1px solid #f1f5f9">
              <td style="padding:6px 8px;font-weight:600;color:#0f172a">${inst.month || `Instalment ${inst.idx}`}</td>
              <td style="padding:6px 8px;color:#475569"><b>${inst.dueDate || 'Scheduled'}</b></td>
              <td style="padding:6px 8px;text-align:right;font-weight:700;color:#059669">${formatInr(inst.amt)}</td>
            </tr>
          `).join('')}
        </tbody>
      </table>
    </div>
  `;
}

/* ─── Specific Transactional Templates ─── */

function getAgreementCreatedTemplate(agr, config, recipientRole = 'borrower', recipientName = '') {
  const isLoan = agr.type === 'loan';
  const title = agr.title || (isLoan ? 'Mutual Loan Agreement & Promissory Note' : 'Working Agreement & SOW');
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const isPartyA = recipientRole === 'lender';

  const installments = Array.isArray(agr.installments) && agr.installments.length > 0
    ? agr.installments
    : generateLoanInstallmentsFallback(agr);
  const tenureMonths = installments.length || (agr.repaymentMode === 'emi_6' ? 6 : (agr.repaymentMode === 'emi_3' ? 3 : (agr.repaymentMode === 'emi_12' ? 12 : 1)));

  let greetingHeader = '';
  let guidanceBox = '';

  if (isLoan) {
    if (isPartyA) {
      greetingHeader = `
        <p style="font-size:15px;color:#334155;margin-top:0">
          Hello <b>${agr.partyA}</b> (Lender / Creditor),
        </p>
        <p style="font-size:14px;color:#475569">
          <b>${agr.partyB}</b> (${agr.partyBVaultId || 'Borrower'}) has submitted a loan request for <b>${formatInr(agr.amount)}</b> on Thinkable Vault.
        </p>
      `;
      guidanceBox = `
        <div style="background:#eef2ff;border-left:4px solid #4f46e5;padding:12px 14px;border-radius:6px;margin:12px 0;font-size:13px;color:#3730a3">
          <b>⚙️ Lender Terms Decision:</b> As the Lender, you have full control to confirm or adjust the repayment tenure (e.g., 6 Months EMI, 3 Months, or Lump-sum) and interest rate before executing the instrument. Review the proposed scheduled dates below.
        </div>
      `;
    } else {
      greetingHeader = `
        <p style="font-size:15px;color:#334155;margin-top:0">
          Hello <b>${agr.partyB}</b> (Borrower / Debtor),
        </p>
        <p style="font-size:14px;color:#475569">
          Your loan request for <b>${formatInr(agr.amount)}</b> with <b>${agr.partyA}</b> has been registered in the Thinkable Vault registry.
        </p>
      `;
      guidanceBox = `
        <div style="background:#f0fdf4;border-left:4px solid #16a34a;padding:12px 14px;border-radius:6px;margin:12px 0;font-size:13px;color:#166534">
          <b>📋 Repayment Schedule (${tenureMonths} Months):</b> The proposed schedule has been recorded. Lender ${agr.partyA} has the option to confirm or fine-tune tenure before final digital endorsement.
        </div>
      `;
    }
  } else {
    greetingHeader = `
      <p style="font-size:15px;color:#334155;margin-top:0">
        Hello <b>${recipientName || agr.partyB || 'Valued Counterparty'}</b>,
      </p>
      <p style="font-size:14px;color:#475569">
        <b>${agr.partyA}</b> has initiated a mutual legal instrument with you on Thinkable Vault. Your review and cryptographic digital endorsement are requested.
      </p>
    `;
  }

  const bodyContent = `
    ${greetingHeader}
    ${guidanceBox}

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Instrument Title</span>
        <span class="metric-val">${title}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Instrument ID</span>
        <span class="metric-val" style="font-family:monospace">${agr.id}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Total Principal / Value</span>
        <span class="metric-val" style="color:#059669;font-size:15px">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Lender (Party A)</span>
        <span class="metric-val">${agr.partyA} <small>(${agr.partyAVaultId || 'Party A'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Borrower (Party B)</span>
        <span class="metric-val">${agr.partyB} <small>(${agr.partyBVaultId || 'Party B'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Disbursal Date</span>
        <span class="metric-val">${agr.start || 'On Execution'}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Maturity Date</span>
        <span class="metric-val">${agr.due || 'Scheduled'}</span>
      </div>
    </div>

    ${isLoan ? renderInstallmentsTableHtml(installments) : ''}

    <p style="font-size:13.5px;color:#475569;margin-top:16px">
      To view the full agreement terms and track status in real-time, click the secure link below:
    </p>
  `;

  const subject = isLoan
    ? (isPartyA
        ? `[Action Required] Loan Application from ${agr.partyB}: Review ${tenureMonths}-Month Tenure & Dates (${agr.id})`
        : `[Vault Confirmation] Loan Request Submitted to ${agr.partyA} (${agr.id})`)
    : `[Action Required] New Agreement Drafted: ${title} (${agr.id})`;

  return {
    subject,
    preheader: isLoan
      ? `${agr.partyB} loan application of ${formatInr(agr.amount)} (${tenureMonths}-Month EMI). Review scheduled dates.`
      : `${agr.partyA} drafted an agreement with you for ${formatInr(agr.amount)}. Review and sign now.`,
    badge: isLoan ? `Lending Instrument · ${tenureMonths}-Month Schedule` : 'Draft Instrument · Signing Required',
    badgeColor: '#4361ee',
    bodyContent,
    actionUrl: viewUrl,
    actionText: isPartyA ? 'Review Loan & Confirm Tenure →' : 'View Agreement & Schedule Dates →',
    footerNote: `🔒 Cryptographic Checksum: SHA-256 integrity digest computed on initiation. Immutable ledger entry timestamped.`
  };
}

function getTenureUpdatedTemplate(agr, previousMode, newMode, config) {
  const isLoan = agr.type === 'loan';
  const title = agr.title || (isLoan ? 'Mutual Loan Agreement & Promissory Note' : 'Working Agreement');
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const installments = Array.isArray(agr.installments) && agr.installments.length > 0
    ? agr.installments
    : generateLoanInstallmentsFallback(agr);

  const months = installments.length || 6;
  const emiAmt = installments[0]?.amt || Math.round(agr.amount / months);

  const bodyContent = `
    <div style="background:#eef2ff;border:1.5px solid #c7d2fe;border-radius:12px;padding:18px;margin-bottom:18px">
      <div style="font-weight:800;color:#3730a3;font-size:15px">
        ⚙️ REPAYMENT TENURE &amp; SCHEDULE CONFIRMED BY LENDER
      </div>
      <div style="font-size:13.5px;color:#4338ca;margin-top:4px">
        Lender <b>${agr.partyA}</b> has established the formal repayment schedule: <b>${months} Monthly EMIs (${formatInr(emiAmt)} / mo)</b>.
      </div>
    </div>

    <p style="font-size:15px;color:#334155;margin-top:0">
      Dear Vault Member,
    </p>
    <p style="font-size:14px;color:#475569">
      The repayment terms and scheduled instalment dates for <b>${title}</b> (${agr.id}) have been confirmed. Both parties can inspect the immutable schedule and due dates below.
    </p>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Principal Amount</span>
        <span class="metric-val" style="color:#059669;font-weight:800">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Repayment Tenure</span>
        <span class="metric-val" style="font-weight:800;color:#4338ca">${months} Months (${formatInr(emiAmt)} / mo)</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Disbursal Date</span>
        <span class="metric-val">${agr.start || 'Disbursed'}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Final Maturity Date</span>
        <span class="metric-val">${agr.due}</span>
      </div>
    </div>

    ${renderInstallmentsTableHtml(installments)}
  `;

  return {
    subject: `[Schedule Confirmed] ${months}-Month Repayment Dates Established: ${title} (${agr.id})`,
    preheader: `Lender established ${months}-Month EMI schedule (${formatInr(emiAmt)}/mo). Inspect scheduled dates.`,
    badge: `⚙️ ${months}-Month EMI Schedule Active`,
    badgeColor: '#4f46e5',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'Review Schedule & Counterpart Status →',
    footerNote: `🔒 Cryptographically sealed under Section 65B Evidence Act. All dates synchronized across both party vaults.`
  };
}

function getAgreementSignedTemplate(agr, signerName, config) {
  const isLoan = agr.type === 'loan';
  const title = agr.title || (isLoan ? 'Mutual Loan Agreement & Promissory Note' : 'Working Agreement & SOW');
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const installments = Array.isArray(agr.installments) && agr.installments.length > 0
    ? agr.installments
    : generateLoanInstallmentsFallback(agr);

  const bodyContent = `
    <p style="font-size:15px;color:#334155;margin-top:0">
      Dear Vault Member,
    </p>
    <p style="font-size:14px;color:#475569">
      Mutual digital endorsement has been successfully completed for <b>${title}</b> (${agr.id}). The agreement is now fully active, legally binding, and secured in the Vault.
    </p>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Agreement Title</span>
        <span class="metric-val">${title}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Agreement ID</span>
        <span class="metric-val" style="font-family:monospace">${agr.id}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Committed Principal</span>
        <span class="metric-val" style="color:#059669">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Parties Bound</span>
        <span class="metric-val">${agr.partyA} ⇄ ${agr.partyB}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Latest Signer</span>
        <span class="metric-val">${signerName || 'Both Parties'}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Status</span>
        <span class="metric-val" style="color:#059669">✓ Mutually Executed (Active)</span>
      </div>
    </div>

    ${isLoan ? renderInstallmentsTableHtml(installments) : ''}
  `;

  return {
    subject: `[Mutually Executed] Agreement Active: ${title} (${agr.id})`,
    preheader: `Both parties have digitally endorsed ${title}. The contract is now active and legally binding.`,
    badge: '✓ Mutually Executed · Legally Binding',
    badgeColor: '#059669',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'View Active Agreement & Download PDF →',
    footerNote: `📜 Section 65B Electronic Evidence Record active. Cryptographically sealed under Indian Evidence Act, 1872.`
  };
}

function getPaymentProofTemplate(agr, payment, config) {
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const amt = Number(payment.amount || 0);
  const utr = payment.utr || 'DIRECT-SETTLEMENT';
  const dateStr = payment.date || new Date().toLocaleString('en-IN', { timeZone: 'Asia/Kolkata' });

  // Compute remaining principal
  const allPays = agr.payments || agr.repayments || [];
  const totalRepaid = allPays.reduce((s, r) => s + (Number(r.amount) || 0), 0);
  const remaining = Math.max(0, Number(agr.amount || 0) - totalRepaid);

  const bodyContent = `
    <div class="amount-hero">
      <div class="amount-label">Payment Amount Settled</div>
      <div class="amount-value">${formatInr(amt)}</div>
      <div style="font-size:12px;color:#15803d;font-weight:700;margin-top:6px">⚡ Instant UPI / Bank Settlement Confirmed</div>
    </div>

    <p style="font-size:14px;color:#475569">
      A repayment instalment has been logged against Agreement <b>${agr.id}</b> (${agr.title}) with verified bank transaction details.
    </p>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Bank Reference / UTR</span>
        <span class="metric-val" style="font-family:monospace;color:#1e40af;font-size:14px">${utr}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Settlement Date</span>
        <span class="metric-val">${dateStr}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Payer (Borrower)</span>
        <span class="metric-val">${agr.partyB} <small>(${agr.partyBVaultId || 'Party B'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Payee (Lender)</span>
        <span class="metric-val">${agr.partyA} <small>(${agr.partyAVaultId || 'Party A'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Agreement Total</span>
        <span class="metric-val">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Total Repaid to Date</span>
        <span class="metric-val" style="color:#059669">${formatInr(totalRepaid)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Remaining Principal Balance</span>
        <span class="metric-val" style="color:#dc2626;font-size:14.5px">${formatInr(remaining)}</span>
      </div>
    </div>

    <p style="font-size:13px;color:#64748b;line-height:1.5">
      The payee can inspect the transaction in the Vault ledger and mark it as formally verified. Both parties can generate the updated Section 65B Electronic Evidence Certificate at any time.
    </p>
  `;

  return {
    subject: `[Payment Receipt] ${formatInr(amt)} Settled for ${agr.id} (Ref: ${utr})`,
    preheader: `Payment proof of ${formatInr(amt)} recorded with UTR ${utr}. View your official settlement receipt.`,
    badge: '⚡ UPI Payment Recorded',
    badgeColor: '#16a34a',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'View Cryptographic Payment Audit →',
    footerNote: `🏦 UTR: ${utr} · Timestamp: ${dateStr} · Section 65B Certificate generation enabled.`
  };
}

function getAgreementReminderTemplate(agr, hoursLeft, config) {
  const isLoan = agr.type === 'loan';
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const hoursText = hoursLeft <= 1 ? 'Under 1 hour' : `${hoursLeft} hours`;

  const bodyContent = `
    <div style="background:#fef2f2;border:1.5px solid #fecaca;border-radius:12px;padding:16px;margin-bottom:18px">
      <div style="font-weight:800;color:#991b1b;font-size:14.5px;display:flex;align-items:center;gap:6px">
        ⏳ 12-HOUR SLA ACCEPTANCE WINDOW ACTIVE
      </div>
      <div style="font-size:13px;color:#b91c1c;margin-top:4px">
        This legal instrument requires your acceptance within 12 hours. <b>${hoursText} remaining</b> before terms expire.
      </div>
    </div>

    <p style="font-size:15px;color:#334155;margin-top:0">
      Hello <b>${agr.partyB || 'Valued Counterparty'}</b>,
    </p>
    <p style="font-size:14px;color:#475569">
      This is a scheduled 2-hour status notification regarding the pending agreement drafted by <b>${agr.partyA}</b> (${agr.partyAVaultId || 'Party A'}).
    </p>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Instrument Title</span>
        <span class="metric-val">${agr.title}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Instrument ID</span>
        <span class="metric-val" style="font-family:monospace">${agr.id}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Total Principal</span>
        <span class="metric-val" style="color:#059669;font-size:15px">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Lender</span>
        <span class="metric-val">${agr.partyA}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Remaining Time</span>
        <span class="metric-val" style="color:#b91c1c;font-weight:800">${hoursText}</span>
      </div>
    </div>

    <p style="font-size:13.5px;color:#475569">
      Affix your digital signature below to execute this binding contract and confirm your promissory repayment undertaking.
    </p>
  `;

  return {
    subject: `[Reminder - ${hoursText} Left] Action Required: ${agr.title} (${agr.id})`,
    preheader: `Periodic reminder: ${hoursText} remaining to review and accept the loan agreement for ${formatInr(agr.amount)} from ${agr.partyA}.`,
    badge: `SLA Reminder · ${hoursText} Remaining`,
    badgeColor: '#dc2626',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'Review & Accept Agreement Now →',
    footerNote: `Automated periodic reminder dispatched pursuant to Thinkable Agreement Vault SLA Protocol.`
  };
}

function getPromissoryAcceptedTemplate(agr, undertaking, config) {
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const bodyContent = `
    <div style="background:#f0fdf4;border:1.5px solid #bbf7d0;border-radius:12px;padding:18px;margin-bottom:18px">
      <div style="font-weight:800;color:#166534;font-size:15px">
        LOAN AGREEMENT ACCEPTED &amp; PROMISSORY UNDERTAKING EXECUTED
      </div>
      <div style="font-size:13.5px;color:#15803d;margin-top:6px;font-style:italic">
        "${undertaking || 'I promise to repay the loan sum and interest according to schedule. Thank you!'}"
      </div>
    </div>

    <p style="font-size:15px;color:#334155;margin-top:0">
      Dear <b>${agr.partyA}</b>,
    </p>
    <p style="font-size:14px;color:#475569">
      Great news! <b>${agr.partyB}</b> (${agr.partyBVaultId || 'Borrower'}) has reviewed, accepted, and digitally sealed Mutual Loan Agreement <b>${agr.id}</b> with their formal promissory undertaking.
    </p>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Agreement ID</span>
        <span class="metric-val" style="font-family:monospace">${agr.id}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Borrower</span>
        <span class="metric-val"><b>${agr.partyB}</b> <small>(${agr.partyBVaultId || 'Party B'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Principal Disbursed</span>
        <span class="metric-val" style="color:#059669;font-weight:800;font-size:15px">${formatInr(agr.amount)}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Maturity Date</span>
        <span class="metric-val">${agr.due}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Legal Status</span>
        <span class="metric-val" style="color:#059669">✓ Executed &amp; Legally Enforceable</span>
      </div>
    </div>
  `;

  return {
    subject: `[Agreement Accepted] ${agr.partyB} signed Loan Note ${agr.id} with Promissory Pledge`,
    preheader: `${agr.partyB} accepted the loan agreement of ${formatInr(agr.amount)} and executed promissory undertaking.`,
    badge: '✓ Formally Accepted &amp; Executed',
    badgeColor: '#059669',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'View Fully Executed Note &amp; Ledger →',
    footerNote: `📜 Section 65B Certificate active. Promissory undertaking recorded in immutable audit log.`
  };
}

function getInstalmentVerifiedTemplate(agr, payment, clearedMonth, totalMonths, remainingBalance, config) {
  const viewUrl = `${config.appUrl}/?action=view&id=${encodeURIComponent(agr.id)}`;
  const amt = Number(payment.amt || payment.amount || 0);
  const monthText = clearedMonth && totalMonths ? `Month ${clearedMonth} of ${totalMonths}` : 'Instalment';

  const bodyContent = `
    <div style="background:#ecfdf5;border:1.5px solid #a7f3d0;border-radius:12px;padding:18px;margin-bottom:18px">
      <div style="font-weight:800;color:#065f46;font-size:15px">
        ✓ REPAYMENT ENDORSED &amp; VERIFIED BY LENDER
      </div>
      <div style="font-size:13.5px;color:#047857;margin-top:6px">
        Your payment of <b>${formatInr(amt)}</b> has been formally verified by <b>${agr.partyA}</b>. ${clearedMonth && totalMonths ? `<b>${monthText} cleared!</b>` : ''}
      </div>
    </div>

    <div class="amount-hero">
      <div class="amount-label">Verified Repayment</div>
      <div class="amount-value">${formatInr(amt)}</div>
      <div style="font-size:12.5px;color:#15803d;font-weight:700;margin-top:6px">Remaining Balance: ${formatInr(remainingBalance)}</div>
    </div>

    <div class="metrics-card">
      <div class="metric-row">
        <span class="metric-label">Agreement Reference</span>
        <span class="metric-val" style="font-family:monospace">${agr.id}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Lender (Endorser)</span>
        <span class="metric-val"><b>${agr.partyA}</b> <small>(${agr.partyAVaultId || 'Party A'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Borrower</span>
        <span class="metric-val"><b>${agr.partyB}</b> <small>(${agr.partyBVaultId || 'Party B'})</small></span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Payment Reference</span>
        <span class="metric-val" style="font-family:monospace">${payment.note || payment.utr || 'Direct Payment'}</span>
      </div>
      <div class="metric-row">
        <span class="metric-label">Remaining Balance</span>
        <span class="metric-val" style="color:${remainingBalance <= 0.01 ? '#059669' : '#dc2626'};font-weight:800">
          ${remainingBalance <= 0.01 ? '✓ FULLY SATISFIED (₹0.00)' : formatInr(remainingBalance)}
        </span>
      </div>
    </div>
  `;

  return {
    subject: `[Payment Verified] ${formatInr(amt)} Confirmed for ${agr.id} (${monthText} Cleared)`,
    preheader: `Lender ${agr.partyA} has verified your repayment of ${formatInr(amt)}. Remaining balance: ${formatInr(remainingBalance)}.`,
    badge: '✓ Lender Verified &amp; Endorsed',
    badgeColor: '#059669',
    bodyContent,
    actionUrl: viewUrl,
    actionText: 'View Updated Loan Ledger &amp; Balance →',
    footerNote: `🏦 Endorsement recorded in cryptographic ledger. Section 65B Electronic Certificate updated.`
  };
}

/* ─── Pure-Node Zero-Dependency PDF 1.4 Generator ─── */

function pdfAscii(str) {
  return String(str || '')
    .replace(/₹/g, 'INR ')
    .replace(/[—–]/g, '-')
    .replace(/[•·]/g, '*')
    .replace(/[^\x20-\x7E]/g, ' ')
    .replace(/\\/g, '\\\\')
    .replace(/\(/g, '\\(')
    .replace(/\)/g, '\\)');
}

function wrapTextLines(text, maxChars) {
  const words = String(text || '').replace(/\s+/g, ' ').trim().split(' ');
  const lines = [];
  let cur = '';
  for (const w of words) {
    if (!cur) cur = w;
    else if ((cur + ' ' + w).length <= maxChars) cur += ' ' + w;
    else { lines.push(cur); cur = w; }
  }
  if (cur) lines.push(cur);
  return lines;
}

function buildAgreementPdfBuffer(agr) {
  const a = agr || {};
  const ops = [];
  const amtNum = Number(String(a.amount || 0).replace(/[^0-9.]/g, '')) || 0;
  const amtStr = 'INR ' + amtNum.toLocaleString('en-IN');
  const refId = String(a.id || 'TV-NOTE-001');
  const title = String(a.title || 'Digital Loan & Promissory Note');
  const modeLabel = (a.repaymentMode || 'bullet') === 'emi' ? 'Monthly Installment (EMI) Plan' : 'Single / Bullet Maturity';
  const createdStr = a.created ? new Date(a.created).toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' }) : new Date().toLocaleDateString('en-IN');
  const dueStr = a.dueDate || 'As Mutually Agreed';
  const statusStr = a.signed ? 'LEGALLY EXECUTED & SEALED' : 'DRAFT / AWAITING COUNTER-SIGNATURE';
  const digest = String(a.sha256Digest || crypto.createHash('sha256').update(refId + '|' + amtNum + '|' + (a.partyA || '') + '|' + (a.partyB || '')).digest('hex'));

  const textLine = (font, size, x, y, str, r = 0.06, g = 0.09, b = 0.16) => {
    ops.push(`BT /${font} ${size} Tf ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg 1 0 0 1 ${x} ${y} Tm (${pdfAscii(str)}) Tj ET`);
  };
  const rectFill = (x, y, w, h, r, g, b) => {
    ops.push(`q ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} rg ${x} ${y} ${w} ${h} re f Q`);
  };
  const rectStroke = (x, y, w, h, r, g, b, lw = 0.8) => {
    ops.push(`q ${lw} w ${r.toFixed(3)} ${g.toFixed(3)} ${b.toFixed(3)} RG ${x} ${y} ${w} ${h} re S Q`);
  };

  // Page outer border
  rectStroke(28, 28, 539, 786, 0.82, 0.85, 0.90, 1);

  // Header Banner
  rectFill(28, 738, 539, 76, 0.06, 0.09, 0.16);
  textLine('F2', 17, 46, 784, 'THINKABLE DIGITAL AGREEMENT VAULT', 1, 1, 1);
  textLine('F1', 9.5, 46, 766, 'Electronic Promissory Note & Dual-Party Repayment Record (IT Act Sec 10A / Sec 65B)', 0.78, 0.84, 0.95);
  textLine('F2', 10, 46, 749, `REF: ${refId}   |   DATE: ${createdStr}`, 0.38, 0.72, 0.98);

  // Status Badge Bar
  rectFill(42, 704, 511, 22, a.signed ? 0.92 : 0.99, a.signed ? 0.98 : 0.95, a.signed ? 0.94 : 0.88);
  rectStroke(42, 704, 511, 22, a.signed ? 0.06 : 0.85, a.signed ? 0.65 : 0.45, a.signed ? 0.45 : 0.05, 0.8);
  textLine('F2', 10, 52, 711, `STATUS: ${statusStr}`, a.signed ? 0.02 : 0.70, a.signed ? 0.45 : 0.32, a.signed ? 0.30 : 0.02);

  // Instrument Title & Principal Box
  textLine('F2', 13, 44, 676, title.slice(0, 74), 0.06, 0.09, 0.16);
  rectFill(42, 622, 511, 44, 0.96, 0.97, 0.99);
  rectStroke(42, 622, 511, 44, 0.80, 0.84, 0.92, 0.8);
  textLine('F1', 9, 54, 650, 'PRINCIPAL AMOUNT', 0.39, 0.45, 0.55);
  textLine('F2', 15, 54, 632, amtStr, 0.10, 0.30, 0.78);
  textLine('F1', 9, 250, 650, 'REPAYMENT PLAN', 0.39, 0.45, 0.55);
  textLine('F2', 10.5, 250, 633, modeLabel, 0.06, 0.09, 0.16);
  textLine('F1', 9, 430, 650, 'DUE / MATURITY', 0.39, 0.45, 0.55);
  textLine('F2', 10.5, 430, 633, dueStr.slice(0, 18), 0.06, 0.09, 0.16);

  // Party Cards
  rectStroke(42, 536, 248, 72, 0.82, 0.85, 0.90, 0.8);
  textLine('F2', 9, 52, 592, 'PARTY A (LENDER / CREDITOR)', 0.26, 0.38, 0.93);
  textLine('F2', 11, 52, 575, String(a.partyA || 'Lender').slice(0, 34), 0.06, 0.09, 0.16);
  textLine('F1', 9, 52, 560, `Vault ID: ${a.partyAVaultId || 'VID-PENDING'}`, 0.35, 0.41, 0.50);
  textLine('F1', 8.5, 52, 546, `Email: ${String(a.partyAEmail || 'Not linked').slice(0, 36)}`, 0.35, 0.41, 0.50);

  rectStroke(305, 536, 248, 72, 0.82, 0.85, 0.90, 0.8);
  textLine('F2', 9, 315, 592, 'PARTY B (BORROWER / OBLIGOR)', 0.06, 0.52, 0.38);
  textLine('F2', 11, 315, 575, String(a.partyB || 'Borrower').slice(0, 34), 0.06, 0.09, 0.16);
  textLine('F1', 9, 315, 560, `Vault ID: ${a.partyBVaultId || 'VID-PENDING'}`, 0.35, 0.41, 0.50);
  textLine('F1', 8.5, 315, 546, `Email: ${String(a.partyBEmail || 'Not linked').slice(0, 36)}`, 0.35, 0.41, 0.50);

  // Terms & Undertaking
  let curY = 514;
  textLine('F2', 10, 44, curY, 'COVENANTS & PROMISSORY TERMS', 0.06, 0.09, 0.16);
  curY -= 16;
  const termLines = wrapTextLines(
    a.terms || 'Borrower promises to repay the Principal Amount strictly in accordance with the agreed schedule with verified UPI/Bank UTR proof logged in Thinkable Vault.',
    90
  ).slice(0, 6);
  for (const line of termLines) {
    textLine('F1', 9.2, 44, curY, line, 0.22, 0.27, 0.35);
    curY -= 13;
  }

  if (a.borrowerUndertaking) {
    curY -= 6;
    textLine('F2', 9.5, 44, curY, 'BORROWER SIGNED UNDERTAKING:', 0.06, 0.52, 0.38);
    curY -= 13;
    const uLines = wrapTextLines(a.borrowerUndertaking, 90).slice(0, 3);
    for (const line of uLines) {
      textLine('F1', 9, 44, curY, line, 0.22, 0.27, 0.35);
      curY -= 12;
    }
  }

  // Installment / Payment Ledger Summary
  curY -= 10;
  textLine('F2', 10, 44, curY, 'PAYMENT SCHEDULE & WORK MILESTONES', 0.06, 0.09, 0.16);
  curY -= 14;
  const instList = Array.isArray(a.installments) ? a.installments : [];
  const payList = Array.isArray(a.payments) ? a.payments : [];
  const msList = Array.isArray(a.milestones) ? a.milestones : [];
  if (instList.length > 0) {
    for (const inst of instList.slice(0, 5)) {
      const st = String(inst.status || 'pending').toUpperCase();
      const lbl = inst.label || `Part ${inst.index || inst.month || '-'}`;
      const row = `${lbl}: INR ${Number(inst.amount || 0).toLocaleString('en-IN')} | Due: ${inst.dueDate || '-'} | Status: ${st}${inst.utr ? ' | UTR: ' + inst.utr : ''}`;
      textLine('F1', 8.8, 48, curY, row.slice(0, 95), 0.22, 0.27, 0.35);
      curY -= 12;
    }
  } else if (payList.length > 0) {
    for (const pm of payList.slice(0, 5)) {
      const row = `${pm.date || ''} | INR ${Number(pm.amount || pm.amt || 0).toLocaleString('en-IN')} | Mode: ${pm.mode || 'UPI'} | UTR: ${pm.utr || 'N/A'} | ${pm.verified || pm.status === 'VERIFIED' ? 'VERIFIED' : 'PENDING'}`;
      textLine('F1', 8.8, 48, curY, row.slice(0, 95), 0.22, 0.27, 0.35);
      curY -= 12;
    }
  } else {
    textLine('F1', 9, 48, curY, 'No payments logged yet. First verified UTR payment updates this ledger.', 0.42, 0.47, 0.55);
    curY -= 12;
  }

  if (msList.length > 0 && curY > 210) {
    curY -= 4;
    const doneMs = msList.filter(m => m.status === 'done' || m.status === 'approved').length;
    textLine('F2', 9.5, 44, curY, `WORK MILESTONES (${doneMs}/${msList.length} COMPLETED):`, 0.06, 0.09, 0.16);
    curY -= 12;
    for (const ms of msList.slice(0, 4)) {
      if (curY < 165) break;
      const row = `- ${ms.title || 'Task'} | INR ${Number(ms.amount || 0).toLocaleString('en-IN')} | ${String(ms.status || 'pending').toUpperCase()}${ms.fileName ? ' | File: ' + ms.fileName : ''}`;
      textLine('F1', 8.5, 48, curY, row.slice(0, 95), 0.22, 0.27, 0.35);
      curY -= 11;
    }
  }

  const sigLabel = (s) => {
    if (!s) return 'Pending';
    if (typeof s === 'string') return s.slice(0, 28);
    return (s.name || 'Signed') + (s.utc ? ' ' + String(s.utc).slice(0, 10) : '');
  };

  // Cryptographic Signature & Legal Seal Footer
  rectFill(42, 74, 511, 78, 0.96, 0.97, 0.99);
  rectStroke(42, 74, 511, 78, 0.78, 0.82, 0.89, 0.8);
  textLine('F2', 9.5, 54, 136, 'CRYPTOGRAPHIC INTEGRITY & EXECUTION SEAL', 0.06, 0.09, 0.16);
  textLine('F1', 8.5, 54, 121, `Party A: ${sigLabel(a.sigA)}   |   Party B: ${sigLabel(a.sigB)}`, 0.22, 0.27, 0.35);
  textLine('F1', 8, 54, 106, `SHA-256 Digest: ${digest}`, 0.35, 0.41, 0.50);
  textLine('F1', 8, 54, 91, 'Issued by Thinkable Vault (https://thinkable-vault.vercel.app) under Indian Contract Act 1872 & IT Act Sec 10A.', 0.35, 0.41, 0.50);
  textLine('F1', 7.5, 44, 48, `Generated UTC: ${new Date().toISOString()}   |   Immutable Digital Copy Attached via Automated Mail Engine`, 0.45, 0.50, 0.58);

  const streamBody = ops.join('\n');
  const objects = [
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 4 0 R /F2 5 0 R >> >> /Contents 6 0 R >>\nendobj\n',
    '4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n',
    `6 0 obj\n<< /Length ${Buffer.byteLength(streamBody, 'latin1')} >>\nstream\n${streamBody}\nendstream\nendobj\n`
  ];

  let pdf = '%PDF-1.4\n';
  const offsets = [0];
  for (const obj of objects) {
    offsets.push(Buffer.byteLength(pdf, 'latin1'));
    pdf += obj;
  }
  const xrefOffset = Buffer.byteLength(pdf, 'latin1');
  pdf += `xref\n0 ${objects.length + 1}\n`;
  pdf += '0000000000 65535 f \n';
  for (let i = 1; i <= objects.length; i++) {
    pdf += String(offsets[i]).padStart(10, '0') + ' 00000 n \n';
  }
  pdf += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`;
  return Buffer.from(pdf, 'latin1');
}

/* ─── Zero-Dependency Native SMTP Client (RFC 5321) ─── */

function wrapBase64(b64) {
  return b64.replace(/(.{76})/g, '$1\r\n');
}

function sendViaNativeSmtp({ host, port, user, pass, from, to, subject, html, attachments = [] }) {
  return new Promise((resolve, reject) => {
    let socket;
    const isSsl = port === 465;
    const boundary = '----=_Part_' + Date.now().toString(36) + '_' + crypto.randomBytes(4).toString('hex');
    const fromClean = from.includes('<') ? from.match(/<([^>]+)>/)[1] : from;
    const toClean = to.includes('<') ? to.match(/<([^>]+)>/)[1] : to;

    const headers = [
      `From: ${from}`,
      `To: ${to}`,
      `Subject: =?UTF-8?B?${Buffer.from(subject).toString('base64')}?=`,
      'MIME-Version: 1.0',
      `Date: ${new Date().toUTCString()}`,
      `Message-ID: <${Date.now()}.${crypto.randomBytes(8).toString('hex')}@${host}>`
    ];

    let bodyParts;
    if (Array.isArray(attachments) && attachments.length > 0) {
      headers.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
      const parts = [
        `--${boundary}`,
        'Content-Type: text/html; charset=UTF-8',
        'Content-Transfer-Encoding: base64',
        '',
        wrapBase64(Buffer.from(html).toString('base64'))
      ];
      for (const att of attachments) {
        const fname = String(att.filename || 'document.pdf').replace(/["\r\n]/g, '');
        const b64 = Buffer.isBuffer(att.contentBuffer)
          ? att.contentBuffer.toString('base64')
          : Buffer.from(att.contentBuffer || '').toString('base64');
        parts.push(
          `--${boundary}`,
          `Content-Type: ${att.contentType || 'application/pdf'}; name="${fname}"`,
          `Content-Disposition: attachment; filename="${fname}"`,
          'Content-Transfer-Encoding: base64',
          '',
          wrapBase64(b64)
        );
      }
      parts.push(`--${boundary}--`, '');
      bodyParts = parts.join('\r\n');
    } else {
      headers.push('Content-Type: text/html; charset=UTF-8', 'Content-Transfer-Encoding: base64');
      bodyParts = wrapBase64(Buffer.from(html).toString('base64')) + '\r\n';
    }

    const emailRaw = [...headers, '', bodyParts].join('\r\n');

    let step = 0;
    let buffer = '';

    const handleData = (chunk) => {
      buffer += chunk.toString();
      const lines = buffer.split('\r\n');
      buffer = lines.pop(); // keep last incomplete chunk

      for (const line of lines) {
        if (!line) continue;
        const code = parseInt(line.slice(0, 3), 10);
        const isMulti = line[3] === '-';
        if (isMulti) continue; // wait for final line of multiline response

        switch (step) {
          case 0: // Server greeting (220)
            if (code === 220) {
              step = 1;
              socket.write(`EHLO thinkable.vault\r\n`);
            } else {
              socket.end();
              return reject(new Error(`SMTP Greeting failed: ${line}`));
            }
            break;

          case 1: // EHLO response (250)
            if (code === 250) {
              if (user && pass) {
                step = 2;
                socket.write(`AUTH LOGIN\r\n`);
              } else {
                step = 5;
                socket.write(`MAIL FROM:<${fromClean}>\r\n`);
              }
            } else {
              socket.end();
              return reject(new Error(`EHLO failed: ${line}`));
            }
            break;

          case 2: // AUTH LOGIN response (334 Username)
            if (code === 334) {
              step = 3;
              socket.write(Buffer.from(user).toString('base64') + '\r\n');
            } else {
              socket.end();
              return reject(new Error(`AUTH LOGIN failed: ${line}`));
            }
            break;

          case 3: // Username accepted, expects password (334 Password)
            if (code === 334) {
              step = 4;
              socket.write(Buffer.from(pass).toString('base64') + '\r\n');
            } else {
              socket.end();
              return reject(new Error(`Username rejected: ${line}`));
            }
            break;

          case 4: // Password accepted (235)
            if (code === 235) {
              step = 5;
              socket.write(`MAIL FROM:<${fromClean}>\r\n`);
            } else {
              socket.end();
              return reject(new Error(`Authentication failed (Check Gmail App Password): ${line}`));
            }
            break;

          case 5: // MAIL FROM response (250)
            if (code === 250) {
              step = 6;
              socket.write(`RCPT TO:<${toClean}>\r\n`);
            } else {
              socket.end();
              return reject(new Error(`MAIL FROM rejected: ${line}`));
            }
            break;

          case 6: // RCPT TO response (250)
            if (code === 250) {
              step = 7;
              socket.write(`DATA\r\n`);
            } else {
              socket.end();
              return reject(new Error(`Recipient rejected (${toClean}): ${line}`));
            }
            break;

          case 7: // DATA response (354)
            if (code === 354) {
              step = 8;
              socket.write(emailRaw + '\r\n.\r\n');
            } else {
              socket.end();
              return reject(new Error(`DATA start failed: ${line}`));
            }
            break;

          case 8: // Data accepted (250)
            if (code === 250) {
              step = 9;
              socket.write(`QUIT\r\n`);
              socket.end();
              return resolve({ ok: true, messageId: line });
            } else {
              socket.end();
              return reject(new Error(`Email body rejected: ${line}`));
            }
            break;
        }
      }
    };

    const options = { host, port, rejectUnauthorized: false, timeout: 12000 };
    if (isSsl) {
      socket = tls.connect(options, () => {
        // Connected
      });
    } else {
      socket = net.connect(options, () => {
        // Plain socket, STARTTLS could be negotiated if needed
      });
    }

    socket.on('data', handleData);
    socket.on('error', (err) => reject(err));
    socket.on('timeout', () => {
      socket.destroy();
      reject(new Error(`SMTP Connection timeout to ${host}:${port}`));
    });
  });
}

/* ─── Resend API Transport (Alternative) ─── */
async function sendViaResend({ apiKey, from, to, subject, html, attachments = [] }) {
  const payload = { from, to: [to], subject, html };
  if (Array.isArray(attachments) && attachments.length > 0) {
    payload.attachments = attachments.map(a => ({
      filename: a.filename,
      content: Buffer.isBuffer(a.contentBuffer)
        ? a.contentBuffer.toString('base64')
        : Buffer.from(a.contentBuffer || '').toString('base64')
    }));
  }
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      'Authorization': `Bearer ${apiKey.trim()}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify(payload)
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.message || `Resend API error (HTTP ${res.status}): ${JSON.stringify(data)}`);
  }
  return { ok: true, messageId: data.id };
}

/* ─── High-Concurrency Queue & Dispatch Engine ─── */

const emailQueue = [];
let isProcessingQueue = false;
let dbRef = null;

function setDatabaseReference(database) {
  dbRef = database;
}

async function processQueue() {
  if (isProcessingQueue) return;
  isProcessingQueue = true;

  while (emailQueue.length > 0) {
    const job = emailQueue.shift();
    const config = getConfig();
    const notifId = 'notif_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');

    try {
      let templateData;
      const attachments = [];
      if (job.type === 'agreement_created') {
        templateData = getAgreementCreatedTemplate(job.agreement, config, job.recipientRole, job.recipientName);
      } else if (job.type === 'tenure_updated') {
        templateData = getTenureUpdatedTemplate(job.agreement, job.previousMode, job.newMode, config);
      } else if (job.type === 'agreement_signed') {
        templateData = getAgreementSignedTemplate(job.agreement, job.signerName, config);
      } else if (job.type === 'payment_proof') {
        templateData = getPaymentProofTemplate(job.agreement, job.payment, config);
      } else if (job.type === 'agreement_reminder') {
        templateData = getAgreementReminderTemplate(job.agreement, job.hoursLeft, config);
      } else if (job.type === 'promissory_accepted') {
        templateData = getPromissoryAcceptedTemplate(job.agreement, job.undertaking, config);
      } else if (job.type === 'instalment_verified') {
        templateData = getInstalmentVerifiedTemplate(job.agreement, job.payment, job.clearedMonth, job.totalMonths, job.remainingBalance, config);
      } else if (job.type === 'custom_broadcast') {
        templateData = {
          subject: job.subject || '[Thinkable Vault] Platform Update',
          title: job.title || 'Thinkable Vault Update',
          preheader: job.preheader || 'Important announcement from Thinkable Vault.',
          badge: 'OFFICIAL UPDATE',
          badgeColor: '#4361ee',
          bodyContent: job.bodyContent || '<p>Update from Thinkable Vault.</p>',
          actionUrl: config.appUrl,
          actionText: 'Open Thinkable Vault',
          footerNote: 'Sent to registered Thinkable Vault account holders.'
        };
      } else {
        console.warn('[Mailer] Unknown email job type:', job.type);
        continue;
      }

      if (job.agreement && job.type !== 'custom_broadcast') {
        try {
          const safeId = String(job.agreement.id || 'NOTE').replace(/[^a-zA-Z0-9_-]/g, '');
          attachments.push({
            filename: `Thinkable-Vault-${safeId}.pdf`,
            contentBuffer: buildAgreementPdfBuffer(job.agreement),
            contentType: 'application/pdf'
          });
        } catch (pdfErr) {
          console.warn('[Mailer PDF Build Error]', pdfErr.message);
        }
      }

      const fullHtml = wrapEmailHtml(templateData);
      const subject = templateData.subject;
      const to = job.recipientEmail;
      const name = job.recipientName || '';
      const vaultId = job.recipientVaultId || '';

      // Save HTML preview file for developer inspection / instant review
      const previewFile = path.join(PREVIEW_DIR, `${notifId}.html`);
      try { fs.writeFileSync(previewFile, fullHtml, 'utf8'); } catch {}

      let status = 'logged_simulated';
      let provider = 'simulated';
      let errorMsg = null;

      // 1. Try Resend if configured; fallback to Gmail SMTP if Resend restricts recipient
      if (config.resendApiKey) {
        try {
          const fromAddress = (config.smtpFrom && config.smtpFrom.includes('@') && !config.smtpFrom.includes('thinkable.vault'))
            ? config.smtpFrom
            : 'Thinkable Vault <onboarding@resend.dev>';
          await sendViaResend({
            apiKey: config.resendApiKey,
            from: fromAddress,
            to,
            subject,
            html: fullHtml,
            attachments
          });
          status = 'sent';
          provider = 'resend';
        } catch (err) {
          console.warn('[Mailer Resend Error]', err.message);
          errorMsg = err.message;
        }
      }
      // 2. Try SMTP / Gmail if credentials configured (either primary or Resend fallback)
      if (status !== 'sent' && config.smtpUser && config.smtpPass) {
        try {
          await sendViaNativeSmtp({
            host: config.smtpHost,
            port: config.smtpPort,
            user: config.smtpUser,
            pass: config.smtpPass,
            from: config.smtpFrom,
            to,
            subject,
            html: fullHtml,
            attachments
          });
          status = 'sent';
          provider = config.smtpHost.includes('gmail') ? 'gmail_smtp' : 'custom_smtp';
          errorMsg = null;
        } catch (err) {
          console.warn('[Mailer SMTP Error]', err.message);
          errorMsg = err.message;
          status = 'failed';
        }
      } else if (status !== 'sent' && !errorMsg) {
        // Simulated / Zero-config mode: Logs to database and generates live preview
        status = 'logged_simulated';
        provider = 'local_vault_engine';
      }

      // Persist notification record in Neon PostgreSQL & local cache
      const record = {
        id: notifId,
        agreementId: job.agreement?.id || null,
        type: job.type,
        recipientEmail: to,
        recipientName: name,
        recipientVaultId: vaultId,
        subject,
        status,
        provider,
        errorMessage: errorMsg,
        metadata: {
          agreementTitle: job.agreement?.title,
          amount: job.agreement?.amount,
          utr: job.payment?.utr || null,
          previewUrl: `/api/emails/preview/${notifId}`
        },
        createdAt: Date.now(),
        sentAt: status === 'sent' ? Date.now() : null
      };

      if (dbRef && typeof dbRef.logEmailNotification === 'function') {
        await dbRef.logEmailNotification(record);
      }

      console.log(`[Auto Gmail Service] ${status.toUpperCase()} (${provider}) -> ${to} [${subject}]`);

    } catch (err) {
      console.error('[Mailer Queue Worker Error]', err);
    }

    // Small delay between sends to honor provider rate limits
    await new Promise(r => setTimeout(r, 80));
  }

  isProcessingQueue = false;
}

/**
 * Public Dispatch Functions (Non-blocking, High Throughput)
 */
const mailer = {
  setDatabase(database) {
    setDatabaseReference(database);
  },

  /** Flush queued emails before serverless response ends (safe timeout cap for Vercel Lambda). */
  async flushQueue(timeoutMs = 3500) {
    if (emailQueue.length === 0 && !isProcessingQueue) return;
    await Promise.race([
      processQueue().catch(() => {}),
      new Promise(r => setTimeout(r, timeoutMs))
    ]);
  },

  /**
   * Dispatch when a new agreement is drafted or requested
   */
  notifyAgreementCreated(agreement) {
    if (!agreement) return;
    // Dispatch to Party B (Borrower / Designated Signee)
    if (agreement.partyBEmail && agreement.partyBEmail.includes('@')) {
      emailQueue.push({
        type: 'agreement_created',
        agreement,
        recipientEmail: agreement.partyBEmail.trim().toLowerCase(),
        recipientName: agreement.partyB,
        recipientRole: 'borrower',
        recipientVaultId: agreement.partyBVaultId
      });
    }
    // Also dispatch to Party A (Lender / Initiator)
    if (agreement.partyAEmail && agreement.partyAEmail.includes('@')) {
      emailQueue.push({
        type: 'agreement_created',
        agreement,
        recipientEmail: agreement.partyAEmail.trim().toLowerCase(),
        recipientName: agreement.partyA,
        recipientRole: 'lender',
        recipientVaultId: agreement.partyAVaultId
      });
    }
    processQueue().catch(() => {});
  },

  /**
   * Dispatch when Lender confirms or updates repayment tenure
   */
  notifyTenureUpdated(agreement, previousMode, newMode) {
    if (!agreement) return;
    const recipients = [
      { email: agreement.partyAEmail, name: agreement.partyA, vid: agreement.partyAVaultId, role: 'lender' },
      { email: agreement.partyBEmail, name: agreement.partyB, vid: agreement.partyBVaultId, role: 'borrower' }
    ];
    for (const r of recipients) {
      if (r.email && r.email.includes('@')) {
        emailQueue.push({
          type: 'tenure_updated',
          agreement,
          previousMode,
          newMode,
          recipientEmail: r.email.trim().toLowerCase(),
          recipientName: r.name,
          recipientRole: r.role,
          recipientVaultId: r.vid
        });
      }
    }
    processQueue().catch(() => {});
  },

  /**
   * Dispatch when an agreement is signed / mutually endorsed
   */
  notifyAgreementSigned(agreement, signerName) {
    if (!agreement) return;
    const recipients = [
      { email: agreement.partyAEmail, name: agreement.partyA, vid: agreement.partyAVaultId },
      { email: agreement.partyBEmail, name: agreement.partyB, vid: agreement.partyBVaultId }
    ];

    for (const r of recipients) {
      if (r.email && r.email.includes('@')) {
        emailQueue.push({
          type: 'agreement_signed',
          agreement,
          signerName,
          recipientEmail: r.email.trim().toLowerCase(),
          recipientName: r.name,
          recipientVaultId: r.vid
        });
      }
    }
    processQueue().catch(() => {});
  },

  /**
   * Dispatch official payment proof & tax/audit settlement notice
   */
  notifyPaymentProof(agreement, payment) {
    if (!agreement || !payment) return;
    const recipients = [
      { email: agreement.partyAEmail, name: agreement.partyA, vid: agreement.partyAVaultId },
      { email: agreement.partyBEmail, name: agreement.partyB, vid: agreement.partyBVaultId }
    ];

    for (const r of recipients) {
      if (r.email && r.email.includes('@')) {
        emailQueue.push({
          type: 'payment_proof',
          agreement,
          payment,
          recipientEmail: r.email.trim().toLowerCase(),
          recipientName: r.name,
          recipientVaultId: r.vid
        });
      }
    }
    processQueue().catch(() => {});
  },

  /**
   * Dispatch 2-hour periodic SLA reminder to designated signee
   */
  notifyAgreementReminder(agreement, hoursRemaining) {
    if (!agreement) return;
    if (agreement.partyBEmail && agreement.partyBEmail.includes('@')) {
      emailQueue.push({
        type: 'agreement_reminder',
        agreement,
        hoursLeft: hoursRemaining,
        recipientEmail: agreement.partyBEmail.trim().toLowerCase(),
        recipientName: agreement.partyB,
        recipientVaultId: agreement.partyBVaultId
      });
      processQueue().catch(() => {});
    }
  },

  /**
   * Dispatch formal acceptance notification with borrower promissory oath
   */
  notifyAgreementPromissoryAccepted(agreement, undertakingText) {
    if (!agreement) return;
    if (agreement.partyAEmail && agreement.partyAEmail.includes('@')) {
      emailQueue.push({
        type: 'promissory_accepted',
        agreement,
        undertaking: undertakingText,
        recipientEmail: agreement.partyAEmail.trim().toLowerCase(),
        recipientName: agreement.partyA,
        recipientVaultId: agreement.partyAVaultId
      });
      processQueue().catch(() => {});
    }
  },

  /**
   * Dispatch lender verification endorsement receipt for an instalment
   */
  notifyInstalmentVerified(agreement, payment, clearedMonth, totalMonths, remainingBalance) {
    if (!agreement || !payment) return;
    if (agreement.partyBEmail && agreement.partyBEmail.includes('@')) {
      emailQueue.push({
        type: 'instalment_verified',
        agreement,
        payment,
        clearedMonth,
        totalMonths,
        remainingBalance,
        recipientEmail: agreement.partyBEmail.trim().toLowerCase(),
        recipientName: agreement.partyB,
        recipientVaultId: agreement.partyBVaultId
      });
      processQueue().catch(() => {});
    }
  },

  /**
   * Queue a founder announcement / update broadcast email
   */
  notifyBroadcast({ recipientEmail, recipientName, subject, messageHtml }) {
    if (!recipientEmail || !recipientEmail.includes('@')) return;
    emailQueue.push({
      type: 'custom_broadcast',
      recipientEmail: recipientEmail.trim().toLowerCase(),
      recipientName: recipientName || 'Thinkable Vault User',
      subject: subject || '[Thinkable Vault] Platform Update',
      title: subject || 'Thinkable Vault Announcement',
      bodyContent: `<p style="font-size:15px;color:#1e293b;line-height:1.6">Hello <b>${recipientName || 'Vault Member'}</b>,</p>${messageHtml}`
    });
    processQueue().catch(() => {});
  },

  buildAgreementPdfBuffer,

  /**
   * Send a direct test email (pass type='loan' to receive a realistic sample Loan Agreement with PDF attachment)
   */
  async sendDirectTestEmail({ to, name = 'Valued User', type = '' }) {
    const config = getConfig();
    const notifId = 'notif_test_' + Date.now().toString(36) + crypto.randomBytes(3).toString('hex');
    const isLoanSample = String(type || '').toLowerCase() === 'loan';
    const attachments = [];
    let subject;
    let fullHtml;
    let attachmentName = null;

    if (isLoanSample) {
      const sampleAgr = {
        id: 'NOTE-7842',
        title: 'Mutual Friendly Loan & Promissory Note (Sample Verification)',
        amount: 25000,
        partyA: name || 'Ajay Kumar Mahto',
        partyAVaultId: 'VID-18189',
        partyAEmail: to,
        partyB: 'Rahul Sharma (Sample Counterparty)',
        partyBVaultId: 'VID-44246',
        partyBEmail: 'borrower-demo@thinkable.vault',
        dueDate: '30 Jun 2027',
        repaymentMode: 'emi',
        signed: true,
        sigA: 'Ajay Kumar Mahto · E-Signed',
        sigB: 'Rahul Sharma · Counter-Signed',
        terms: 'Borrower acknowledges receipt of INR 25,000 and agrees to repay in 6 equal monthly EMI instalments of INR 4,167 via UPI with verified UTR tracking in Thinkable Vault.',
        borrowerUndertaking: 'I unconditionally undertake to pay each monthly EMI on or before the 5th of each month and upload valid UPI UTR transaction proof.',
        installments: [
          { index: 1, amount: 4167, dueDate: '05 Jan 2027', status: 'verified', utr: '412098765432' },
          { index: 2, amount: 4167, dueDate: '05 Feb 2027', status: 'pending' },
          { index: 3, amount: 4167, dueDate: '05 Mar 2027', status: 'pending' }
        ],
        created: Date.now()
      };
      attachmentName = 'Thinkable-Vault-NOTE-7842.pdf';
      attachments.push({
        filename: attachmentName,
        contentBuffer: buildAgreementPdfBuffer(sampleAgr),
        contentType: 'application/pdf'
      });
      const tpl = getAgreementSignedTemplate(sampleAgr, sampleAgr.partyB, config);
      subject = `[Loan PDF Attached] ${tpl.subject}`;
      fullHtml = wrapEmailHtml(tpl);
    } else {
      subject = `[Thinkable Vault Verified] Live Legal Instrument Email Dispatch Test · ${new Date().toLocaleDateString('en-IN')}`;
      const bodyContent = `
        <p style="font-size:15px;color:#1e293b;line-height:1.6">
          Hello <b>${name}</b>,
        </p>
        <p style="font-size:14px;color:#334155;line-height:1.6">
          This is an official verification notice confirming that your <b>Thinkable Agreement Vault</b> automated email dispatcher is live and functioning in production.
        </p>
        <div style="background:#f8fafc;border:1px solid #e2e8f0;border-left:4px solid #4361ee;border-radius:8px;padding:12px 14px;margin:14px 0">
          <div style="font-size:12px;font-weight:700;color:#64748b;text-transform:uppercase;letter-spacing:0.05em">Dispatch Engine</div>
          <div style="font-size:14px;font-weight:800;color:#0f172a;margin-top:2px">
            ${config.resendApiKey ? 'Resend High-Speed Cloud API' : (config.smtpUser ? 'Native Secure Gmail SMTP' : 'Local Vault Simulation Engine')}
          </div>
          <div style="font-size:12px;color:#64748b;margin-top:4px">
            Timestamp: ${new Date().toISOString()} · Recipient: ${to}
          </div>
        </div>
        <p style="font-size:13px;color:#64748b;line-height:1.6">
          Every digital promissory note, repayment schedule, and settlement receipt created in your vault will now be automatically sealed with a PDF copy attached.
        </p>
      `;
      fullHtml = wrapEmailHtml({
        title: 'Thinkable Vault Live Dispatch Test',
        preheader: 'Verification of your automated legal contract dispatch engine.',
        badge: 'LIVE DISPATCH VERIFIED',
        badgeColor: '#10b981',
        bodyContent,
        actionUrl: config.appUrl,
        actionText: 'Open Thinkable Vault',
        footerNote: 'This is an automated legal compliance verification message generated by Thinkable Vault.'
      });
    }

    let status = 'logged_simulated';
    let provider = 'simulated';
    let errorMsg = null;
    let messageId = null;

    if (config.resendApiKey) {
      try {
        const fromAddress = (config.smtpFrom && config.smtpFrom.includes('@') && !config.smtpFrom.includes('thinkable.vault'))
          ? config.smtpFrom
          : 'Thinkable Vault <onboarding@resend.dev>';
        const r = await sendViaResend({
          apiKey: config.resendApiKey,
          from: fromAddress,
          to,
          subject,
          html: fullHtml,
          attachments
        });
        status = 'sent';
        provider = 'resend';
        messageId = r.messageId;
      } catch (err) {
        errorMsg = err.message;
        status = 'failed';
        provider = 'resend';
      }
    }
    if (status !== 'sent' && config.smtpUser && config.smtpPass) {
      try {
        await sendViaNativeSmtp({
          host: config.smtpHost,
          port: config.smtpPort,
          user: config.smtpUser,
          pass: config.smtpPass,
          from: config.smtpFrom,
          to,
          subject,
          html: fullHtml,
          attachments
        });
        status = 'sent';
        provider = config.smtpHost.includes('gmail') ? 'gmail_smtp' : 'custom_smtp';
        errorMsg = null;
      } catch (err) {
        errorMsg = err.message;
        status = 'failed';
        provider = 'custom_smtp';
      }
    }

    const record = {
      id: notifId,
      agreementId: null,
      type: isLoanSample ? 'dispatch_loan_pdf_sample' : 'dispatch_test',
      recipientEmail: to,
      recipientName: name,
      recipientVaultId: null,
      subject,
      status,
      provider,
      errorMessage: errorMsg,
      metadata: { messageId, attachment: attachmentName, previewUrl: `/api/emails/preview/${notifId}` },
      createdAt: Date.now(),
      sentAt: status === 'sent' ? Date.now() : null
    };

    if (dbRef && typeof dbRef.logEmailNotification === 'function') {
      await dbRef.logEmailNotification(record);
    }

    return {
      ok: status === 'sent',
      status,
      provider,
      messageId,
      attachment: attachmentName,
      recipient: to,
      error: errorMsg,
      hasApiKey: !!config.resendApiKey,
      timestamp: new Date().toISOString()
    };
  },

  /**
   * Direct synchronous dispatch of a Deal/Project PDF directly to an email inbox
   */
  async sendDealPdfEmail({ to, deal }) {
    const config = getConfig();
    const pdfBuf = buildAgreementPdfBuffer(deal);
    const safeId = String(deal?.id || 'DEAL').replace(/[^a-zA-Z0-9_-]/g, '');
    const attachmentName = `Thinkable-Vault-${safeId}.pdf`;
    const subject = `[Thinkable Vault PDF] ${deal?.title || 'Project Deal'} (${deal?.id || ''})`;
    const verifiedPaid = (deal?.payments || []).filter(p => p.status === 'VERIFIED').reduce((s, p) => s + Number(p.amt || p.amount || 0), 0);
    const remaining = Math.max(0, Number(deal?.amount || 0) - verifiedPaid);
    const bodyContent = `
      <p style="font-size:15px;color:#1e293b;line-height:1.6">
        Attached is your official <b>Thinkable Vault PDF Record</b> for <b>${deal?.title || 'Agreement'}</b> (<code>${deal?.id || ''}</code>).
      </p>
      <table style="width:100%;border-collapse:collapse;background:#f8fafc;border:1px solid #e2e8f0;border-radius:8px;margin:12px 0;font-size:13px">
        <tr><td style="padding:8px 12px;color:#64748b">Party A</td><td style="padding:8px 12px;font-weight:700">${deal?.partyA || ''} (${deal?.partyAVaultId || ''})</td></tr>
        <tr><td style="padding:8px 12px;color:#64748b">Party B</td><td style="padding:8px 12px;font-weight:700">${deal?.partyB || ''} (${deal?.partyBVaultId || ''})</td></tr>
        <tr><td style="padding:8px 12px;color:#64748b">Total Value</td><td style="padding:8px 12px;font-weight:700">₹${Number(deal?.amount || 0).toLocaleString('en-IN')}</td></tr>
        <tr><td style="padding:8px 12px;color:#64748b">Confirmed Paid / Remaining</td><td style="padding:8px 12px;font-weight:700;color:#059669">₹${verifiedPaid.toLocaleString('en-IN')} paid &middot; ₹${remaining.toLocaleString('en-IN')} left</td></tr>
      </table>
      <p style="font-size:13px;color:#475569">The PDF attachment <b>${attachmentName}</b> includes full milestone status, instalment receipts, and SHA-256 verification digest.</p>
    `;
    const fullHtml = wrapEmailHtml({
      title: 'Deal PDF Attached',
      preheader: `${deal?.id || ''} PDF record attached.`,
      badge: 'PDF ATTACHED',
      badgeColor: '#0070ba',
      bodyContent,
      actionUrl: config.appUrl,
      actionText: 'Open Project in Thinkable Vault',
      footerNote: 'Official PDF copy exported from Thinkable Vault.'
    });

    const attachments = [{ filename: attachmentName, contentBuffer: pdfBuf, contentType: 'application/pdf' }];
    let status = 'logged_simulated';
    let provider = 'simulated';
    let errorMsg = null;
    let messageId = null;

    if (config.resendApiKey) {
      try {
        const fromAddress = (config.smtpFrom && config.smtpFrom.includes('@') && !config.smtpFrom.includes('thinkable.vault'))
          ? config.smtpFrom
          : 'Thinkable Vault <onboarding@resend.dev>';
        const r = await sendViaResend({ apiKey: config.resendApiKey, from: fromAddress, to, subject, html: fullHtml, attachments });
        status = 'sent';
        provider = 'resend';
        messageId = r.messageId;
      } catch (err) {
        errorMsg = err.message;
        status = 'failed';
        provider = 'resend';
      }
    }
    if (status !== 'sent' && config.smtpUser && config.smtpPass) {
      try {
        await sendViaNativeSmtp({ host: config.smtpHost, port: config.smtpPort, user: config.smtpUser, pass: config.smtpPass, from: config.smtpFrom, to, subject, html: fullHtml, attachments });
        status = 'sent';
        provider = config.smtpHost.includes('gmail') ? 'gmail_smtp' : 'custom_smtp';
        errorMsg = null;
      } catch (err) {
        errorMsg = err.message;
        status = 'failed';
        provider = 'custom_smtp';
      }
    }
    return { ok: status === 'sent', status, provider, messageId, recipient: to, attachment: attachmentName, pdfBytes: pdfBuf.length, error: errorMsg };
  },

  /**
   * Retrieve preview file contents for browser display
   */
  getPreviewHtml(notifId) {
    try {
      const p = path.join(PREVIEW_DIR, `${notifId}.html`);
      if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
    } catch {}
    return null;
  }
};

module.exports = mailer;
