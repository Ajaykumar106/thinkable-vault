/**
 * Thinkable — Modular App Entry & Router (Activity | Money | Public /p/ Invite | Profile)
 */
import { state, apiFetch, saveSession, cacheDealsLocally, esc } from './api.js';
import { renderAuth } from './auth.js';
import { renderHome } from './home.js';
import { renderNewDeal } from './new-deal.js';
import { renderDealDetail } from './deal-detail.js';
import { renderProfile } from './profile.js';
import { renderMoney } from './money.js';
import { renderPublicPreview } from './public-preview.js';

const headerEl = document.getElementById('appHeader');
const mainEl = document.getElementById('appMain');
const mobileNavEl = document.getElementById('appMobileNav');

let toastTimer = null;
function showToast(msg) {
  let el = document.getElementById('appToast');
  if (!el) {
    el = document.createElement('div');
    el.id = 'appToast';
    el.className = 'toast';
    document.body.appendChild(el);
  }
  el.textContent = msg;
  el.style.display = 'block';
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { el.style.display = 'none'; }, 3400);
}

function getDeepLinkedDealId() {
  const pm = location.pathname.match(/^\/p\/([^/]+)$/);
  if (pm) return decodeURIComponent(pm[1]);
  return new URLSearchParams(location.search).get('deal') || '';
}

async function syncBackend() {
  if (!state.token) return false;
  const me = await apiFetch('/api/auth/me');
  if (!me.ok) {
    if (me.status === 401) saveSession('', null);
    return Boolean(state.user);
  }
  saveSession(state.token, me.data.user);
  const dealsRes = await apiFetch('/api/agreements');
  if (dealsRes.ok && Array.isArray(dealsRes.data)) cacheDealsLocally(dealsRes.data);
  apiFetch('/api/alerts').then(alertsRes => {
    if (alertsRes.ok && Array.isArray(alertsRes.data.alerts) && alertsRes.data.alerts.length > 0) {
      state.alerts = alertsRes.data.alerts;
      if (state.view === 'home') renderApp();
    }
  });
  return true;
}

function renderChrome() {
  if (!state.user) {
    headerEl.innerHTML = '';
    mobileNavEl.innerHTML = '';
    return;
  }
  headerEl.innerHTML = `
    <div class="brand" id="navLogo">
      <img src="/icons/favicon.png" alt="Logo">
      <span>Thinkable</span>
      <span class="vid-pill">${esc(state.user.vaultId)}</span>
    </div>
    <div class="header-actions desktop-only">
      <button class="nav-btn ${state.view === 'home' ? 'active' : ''}" data-nav="home">Activity</button>
      <button class="nav-btn ${state.view === 'money' ? 'active' : ''}" data-nav="money">Money &amp; Savings</button>
      <button class="nav-btn ${state.view === 'new' ? 'active' : ''}" data-nav="new">+ New</button>
      <button class="nav-btn ${state.view === 'profile' ? 'active' : ''}" data-nav="profile">${esc(state.user.fullName.split(' ')[0])}</button>
    </div>
  `;
  mobileNavEl.innerHTML = `
    <button class="${state.view === 'home' ? 'active' : ''}" data-nav="home">Activity</button>
    <button class="${state.view === 'money' ? 'active' : ''}" data-nav="money">Money</button>
    <button class="${state.view === 'new' ? 'active' : ''}" data-nav="new">+ New</button>
    <button class="${state.view === 'profile' ? 'active' : ''}" data-nav="profile">Profile</button>
  `;

  document.querySelectorAll('[data-nav]').forEach(b => {
    b.onclick = () => { state.view = b.dataset.nav; renderApp(); };
  });
  document.getElementById('navLogo')?.addEventListener('click', () => { state.view = 'home'; renderApp(); });
}

let forceStandardLogin = false;

function renderApp() {
  renderChrome();
  const deepId = getDeepLinkedDealId();
  if (!state.user) {
    if (deepId && !forceStandardLogin) {
      renderPublicPreview(mainEl, deepId, {
        showToast,
        onSignInClick: () => { forceStandardLogin = true; renderApp(); },
        onAuthenticated: async (dealId) => {
          await syncBackend();
          state.selectedDealId = dealId;
          state.view = 'detail';
          renderApp();
        }
      });
      return;
    }

    renderAuth(mainEl, {
      showToast,
      onAuthenticated: async () => {
        forceStandardLogin = false;
        await syncBackend();
        const urlDeal = getDeepLinkedDealId();
        if (urlDeal) { state.selectedDealId = urlDeal; state.view = 'detail'; }
        else state.view = 'home';
        renderApp();
      }
    });
    return;
  }

  if (state.view === 'money') {
    renderMoney(mainEl, { showToast });
    return;
  }

  if (state.view === 'new') {
    renderNewDeal(mainEl, {
      prefillUser: state.prefillCounterparty,
      initialType: state.prefillType || 'loan',
      showToast,
      onCancel: () => { state.prefillCounterparty = null; state.prefillType = null; state.view = 'home'; renderApp(); },
      onCreated: (deal) => {
        state.prefillCounterparty = null;
        state.prefillType = null;
        cacheDealsLocally([deal, ...state.deals.filter(x => x.id !== deal.id)]);
        state.selectedDealId = deal.id;
        state.view = 'detail';
        renderApp();
      }
    });
    return;
  }

  if (state.view === 'detail' && state.selectedDealId) {
    renderDealDetail(mainEl, state.selectedDealId, {
      showToast,
      onBack: () => { state.view = 'home'; syncBackend().then(renderApp); },
      onDealUpdated: (updated) => {
        cacheDealsLocally(state.deals.map(x => x.id === updated.id ? updated : x));
      }
    });
    return;
  }

  if (state.view === 'profile') {
    renderProfile(mainEl, {
      showToast,
      onLogout: () => {
        saveSession('', null);
        state.view = 'home';
        renderApp();
      }
    });
    return;
  }

  renderHome(mainEl, {
    showToast,
    onOpenDeal: (id) => { state.selectedDealId = id; state.view = 'detail'; renderApp(); },
    onNewDealWithUser: (user, dealType = 'loan') => {
      state.prefillCounterparty = user || null;
      state.prefillType = dealType;
      state.view = 'new';
      renderApp();
    }
  });
}

(async () => {
  const urlDeal = getDeepLinkedDealId();
  if (state.token) {
    renderApp();
    await syncBackend();
    if (urlDeal && state.user) { state.selectedDealId = urlDeal; state.view = 'detail'; }
  }
  renderApp();
})();
