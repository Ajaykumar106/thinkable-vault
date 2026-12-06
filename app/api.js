/**
 * Thinkable Vault — API Client, Offline Device Cache & Formatting Utilities
 */
const TOKEN_KEY = 'tv_auth_token';
const USER_KEY = 'tv_auth_user';
const CACHE_PREFIX = 'tv_deals_cache_';

export const state = {
  token: localStorage.getItem(TOKEN_KEY) || '',
  user: (() => { try { return JSON.parse(localStorage.getItem(USER_KEY) || 'null'); } catch { return null; } })(),
  deals: [],
  alerts: [],
  view: 'home',
  selectedDealId: null,
  prefillCounterparty: null
};

export function saveSession(token, user) {
  state.token = token || '';
  state.user = user || null;
  if (token) localStorage.setItem(TOKEN_KEY, token); else localStorage.removeItem(TOKEN_KEY);
  if (user) localStorage.setItem(USER_KEY, JSON.stringify(user)); else localStorage.removeItem(USER_KEY);
  if (user?.vaultId) {
    try {
      state.deals = JSON.parse(localStorage.getItem(CACHE_PREFIX + user.vaultId) || '[]');
    } catch { state.deals = []; }
  } else {
    state.deals = [];
  }
}

export function cacheDealsLocally(deals) {
  state.deals = Array.isArray(deals) ? deals : [];
  if (state.user?.vaultId) {
    try { localStorage.setItem(CACHE_PREFIX + state.user.vaultId, JSON.stringify(state.deals)); } catch {}
  }
}

export async function apiFetch(path, opts = {}) {
  const headers = { ...(opts.headers || {}) };
  if (opts.body && !(opts.body instanceof FormData) && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }
  if (state.token) headers['Authorization'] = `Bearer ${state.token}`;
  try {
    const signal = opts.signal || (typeof AbortSignal !== 'undefined' && AbortSignal.timeout ? AbortSignal.timeout(12000) : undefined);
    const res = await fetch(path, { ...opts, headers, signal });
    const text = await res.text();
    let data = {};
    try { data = text ? JSON.parse(text) : {}; } catch { data = { ok: false, error: text || `HTTP ${res.status}` }; }
    if (res.status === 401 && !path.startsWith('/api/auth/')) {
      saveSession('', null);
    }
    return { ok: res.ok && data.ok !== false, status: res.status, data };
  } catch (err) {
    return { ok: false, status: 0, data: { ok: false, error: err?.message || 'Network unavailable' } };
  }
}

export function esc(str) {
  return String(str ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

export function money(n) {
  return '₹' + Math.round(Number(n || 0)).toLocaleString('en-IN');
}

export function fd(val) {
  if (!val) return '-';
  const d = new Date(val);
  return Number.isNaN(d.getTime()) ? String(val) : d.toLocaleDateString('en-IN', { day: '2-digit', month: 'short', year: 'numeric' });
}

export function calcDealTotals(deal) {
  const total = Number(deal?.amount || 0);
  const payments = Array.isArray(deal?.payments) ? deal.payments : [];
  const verifiedPaid = payments.filter(p => p.status === 'VERIFIED' || p.status === 'PAID').reduce((s, p) => s + Number(p.amt || p.amount || 0), 0);
  const pendingConfirm = payments.filter(p => p.status === 'PENDING_CONFIRM').reduce((s, p) => s + Number(p.amt || p.amount || 0), 0);
  const left = Math.max(0, total - verifiedPaid);
  const ms = Array.isArray(deal?.milestones) ? deal.milestones : [];
  const msDone = ms.filter(m => m.status === 'done' || m.status === 'approved').length;
  const workPct = ms.length > 0 ? Math.round((msDone / ms.length) * 100) : (left <= 1 && deal?.sigA && deal?.sigB ? 100 : 0);
  return { total, verifiedPaid, pendingConfirm, left, msDone, msTotal: ms.length, workPct };
}

export function isUserPartyA(deal, user = state.user) {
  if (!deal || !user) return false;
  const uv = (user.vaultId || '').toUpperCase();
  const pv = (deal.partyAVaultId || '').toUpperCase();
  if (uv && pv) return uv === pv;
  return (user.email || '').toLowerCase() === (deal.partyAEmail || '').toLowerCase();
}
