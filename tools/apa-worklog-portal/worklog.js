/* =========================================================================
   a2MDS Consulting - APA Collaboration Portal Frontend (worklog.js)
   Backend: 100% Supabase (Auth + PostgREST + RLS + Edge Function)
   ========================================================================= */

const APA_SUPABASE_URL = 'https://vdsgczytxokselfcqwmu.supabase.co';
const APA_SUPABASE_KEY = 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';
const APA_AI_FUNCTION_URL = `${APA_SUPABASE_URL}/functions/v1/apa-ai-summarize`;
const APA_2FA_FUNCTION_URL = `${APA_SUPABASE_URL}/functions/v1/verify-device-2fa`;

const CONTRACT_TARGET_HOURS = 50.0;
const DEVICE_ID_KEY = 'a2mds_device_id';
const STORAGE_KEYS = {
  accessToken: 'apa_sb_access_token',
  refreshToken: 'apa_sb_refresh_token',
  role: 'apa_portal_role',
  user: 'apa_portal_user',
  userName: 'apa_portal_user_name'
};

function getOrCreateApaDeviceId() {
  try {
    let deviceId = localStorage.getItem(DEVICE_ID_KEY);
    if (!deviceId) {
      deviceId = (window.crypto && typeof window.crypto.randomUUID === 'function')
        ? window.crypto.randomUUID()
        : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
      localStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
    return deviceId;
  } catch {
    return 'fallback_device_id';
  }
}

const APA_DEVICE_ID = getOrCreateApaDeviceId();

// =========================================================================
// DROPDOWN OPTIONS (Edit here to add, remove, or reorder options)
// =========================================================================
const DROPDOWN_OPTIONS = {
  logCategories: [
    'Solution',
    'IMDS',
    'Regulation',
    'Responsible Minerals',
    'Marketing',
    'Weekly meeting',
    'Others'
  ],
  minuteStatuses: [
    'In progress',
    'Pending',
    'Done',
    'TBD',
    'Cancelled'
  ],
  gcStatuses: [
    'In progress',
    'Delivered',
    'Planned',
    'Implemented',
    'By Design',
    'Not Feasible',
    'On Hold',
    'Func. Check'
  ]
};

const MONTH_NAMES_SHORT = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const MONTH_NAMES_FULL = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
const TAB_IDS = {
  monthly: { btn: 'btnApaTabMonthly', pane: 'apaPaneMonthly' },
  log: { btn: 'btnApaTabLog', pane: 'apaPaneLog' },
  minutes: { btn: 'btnApaTabMinutes', pane: 'apaPaneMinutes' },
  greencheck: { btn: 'btnApaTabGreenCheck', pane: 'apaPaneGreenCheck' }
};

let apaState = {
  token: '',
  refreshToken: '',
  role: 'viewer',
  userId: '',
  userName: '',
  logs: [],
  minutes: [],
  greencheck: [],
  lastUpdated: '',
  selectedMonth: '',
  invoiceConfigCache: null,
  logSelectedCategories: new Set(),
  minSelectedStatuses: new Set(),
  gcSelectedMainMenus: new Set(),
  gcSelectedRegulations: new Set(),
  gcSelectedStatuses: new Set(),
  pagination: {
    log: { page: 1, pageSize: 50 },
    minutes: { page: 1, pageSize: 50 },
    greencheck: { page: 1, pageSize: 50 }
  }
};

const filterTimers = {};
let pendingApaDeleteCallback = null;
let isSyncingApaData = false;
let lastApaSyncAtMs = 0;
const AUTO_SYNC_COOLDOWN_MS = 15000;

const $ = (id) => document.getElementById(id);

// =========================================================================
// 1. INITIALIZATION, EVENT DELEGATION & SUPABASE AUTHENTICATION
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  bindDelegatedEvents();
  if ($('btnViewSheetData')) $('btnViewSheetData').style.display = 'none';

  const savedToken = sessionStorage.getItem(STORAGE_KEYS.accessToken) || '';
  if (savedToken) {
    const isDeviceValid = await checkApaDevice2faStatus(savedToken);
    if (isDeviceValid) {
      apaState.token = savedToken;
      apaState.refreshToken = sessionStorage.getItem(STORAGE_KEYS.refreshToken) || '';
      apaState.role = sessionStorage.getItem(STORAGE_KEYS.role) || 'viewer';
      apaState.userId = sessionStorage.getItem(STORAGE_KEYS.user) || '';
      apaState.userName = sessionStorage.getItem(STORAGE_KEYS.userName) || '';
      applyRoleUiState();
      $('apaAuthOverlay').style.display = 'none';
      refreshApaUserNameFromServer();
      syncApaData(false);
    } else {
      clearSensitiveApaData();
      $('apaAuthOverlay').style.display = 'flex';
    }
  }
});

function closeAllApaDropdowns() {
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));
}

function isApaEditingActive() {
  const modalOpen = Array.from(document.querySelectorAll('.modal-overlay')).some(m => m.style.display === 'flex');
  if (modalOpen) return true;
  const active = document.activeElement;
  return Boolean(active && (active.classList.contains('apa-inline-details') || active.classList.contains('apa-inline-gc-findings') || active.id === 'apaSummaryEditor'));
}

function bindDelegatedEvents() {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return;
    if (!apaState.token || isSyncingApaData || isApaEditingActive()) return;
    if (Date.now() - lastApaSyncAtMs < AUTO_SYNC_COOLDOWN_MS) return;
    syncApaData(false);
  });

  document.addEventListener('click', (e) => {
    if (!e.target.closest('.multiselect-container') && !e.target.closest('.multiselect-dropdown')) closeAllApaDropdowns();
  });

  document.addEventListener('scroll', (e) => {
    if (e.target && typeof e.target.closest === 'function' && e.target.closest('.multiselect-dropdown')) return;
    if (document.querySelector('.multiselect-dropdown.show')) closeAllApaDropdowns();
  }, true);

  window.addEventListener('resize', () => {
    closeAllApaDropdowns();
    alignStatusCardsBar('apaMinStatusCardsBar');
    alignStatusCardsBar('apaGcStatusCardsBar');
  });

  window.addEventListener('message', (e) => {
    if (e.origin !== window.location.origin) return;
    if (e.data?.type === 'INVOICE_FRAME_READY') {
      sendDataToInvoiceFrame();
    } else if (e.data?.type === 'CLOSE_INVOICE_MODAL') {
      closeApaInvoiceModal();
    }
  });

  document.addEventListener('change', (e) => {
    const chk = e.target.closest('.multiselect-dropdown input[type="checkbox"]');
    if (!chk || !chk.dataset.ddType) return;
    if (chk.dataset.ddRole === 'select-all') selectAllApaDropdown(chk.dataset.ddType);
    else if (chk.dataset.ddRole === 'option') toggleApaDropdownOption(chk.dataset.ddType, chk);
  });

  $('apaCalendarBody')?.addEventListener('click', (e) => {
    const monthRow = e.target.closest('tr.cal-month-clickable');
    if (monthRow?.dataset.month) {
      apaState.selectedMonth = monthRow.dataset.month;
      populateMonthSelector();
      if ($('apaSummaryEditor')) $('apaSummaryEditor').value = '';
      renderMonthlyStatusView();
      return;
    }
    const td = e.target.closest('td.cal-day-clickable');
    if (td?.dataset.date) jumpToLogByDate(td.dataset.date);
  });

  $('apaCategoryBreakdownList')?.addEventListener('click', (e) => {
    const item = e.target.closest('.cat-item');
    if (item?.dataset.category) jumpToLogByCategory(item.dataset.category);
  });

  $('apaLogTableBody')?.addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-action]');
    if (!btn?.dataset.id) return;
    if (btn.dataset.action === 'edit-log') openApaLogModal(btn.dataset.id);
    else if (btn.dataset.action === 'delete-log') deleteApaLog(btn.dataset.id);
  });

  const minTbody = $('apaMinutesTableBody');
  if (minTbody) {
    minTbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      const idx = btn ? parseInt(btn.dataset.idx, 10) : NaN;
      const rec = !isNaN(idx) ? apaState.minutes[idx] : null;
      if (!rec) return;
      if (btn.dataset.action === 'edit-minute') openApaMinuteModal(rec.id, rec);
      else if (btn.dataset.action === 'delete-minute') deleteApaMinute(rec.id);
    });
    ['focusin', 'input'].forEach(ev => minTbody.addEventListener(ev, (e) => {
      if (e.target.classList.contains('apa-inline-details')) autoResizeInlineTextarea(e.target);
    }));
    minTbody.addEventListener('focusout', (e) => {
      if (e.target.classList.contains('apa-inline-details')) saveInlineMinuteDetails(e.target);
    });
    minTbody.addEventListener('keydown', (e) => {
      if (e.target.classList.contains('apa-inline-details')) handleInlineDetailsKeydown(e, e.target);
    });
  }

  const gcTbody = $('apaGreenCheckTableBody');
  if (gcTbody) {
    gcTbody.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        const idx = parseInt(btn.dataset.idx, 10);
        const rec = !isNaN(idx) ? apaState.greencheck[idx] : null;
        if (!rec) return;
        if (btn.dataset.action === 'edit-gc') openApaGreenCheckModal(rec.id, rec);
        else if (btn.dataset.action === 'delete-gc') deleteApaGreenCheck(rec.id);
        return;
      }
      if (apaState.role === 'admin') {
        const displayEl = e.target.closest('.apa-gc-findings-display');
        if (displayEl) return activateGreenCheckInlineEditor(displayEl);
        const inlineCell = e.target.closest('.apa-gc-inline-cell');
        if (inlineCell) activateGreenCheckInlineControl(inlineCell);
      }
    });
    gcTbody.addEventListener('input', (e) => {
      if (e.target.classList.contains('apa-inline-gc-findings')) autoResizeInlineTextarea(e.target);
    });
    gcTbody.addEventListener('change', (e) => {
      if (e.target.classList.contains('apa-gc-inline-control')) saveInlineGreenCheckControl(e.target);
    });
    gcTbody.addEventListener('focusout', (e) => {
      if (e.target.classList.contains('apa-inline-gc-findings')) saveInlineGreenCheckFindings(e.target);
      else if (e.target.classList.contains('apa-gc-inline-control')) saveInlineGreenCheckControl(e.target);
    });
    gcTbody.addEventListener('keydown', (e) => {
      if (e.target.classList.contains('apa-inline-gc-findings')) {
        if (e.key === 'Escape') { e.preventDefault(); cancelGreenCheckInlineEdit(e.target); return; }
        handleInlineDetailsKeydown(e, e.target);
        return;
      }
      if (e.target.classList.contains('apa-gc-inline-control')) {
        if (e.key === 'Escape') { e.preventDefault(); cancelGreenCheckInlineControl(e.target); }
        else if (e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
      }
    });
  }
}

let pendingApa2faContext = null;

async function checkApaDevice2faStatus(accessToken) {
  if (!accessToken) return false;
  try {
    const resp = await fetch(APA_2FA_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Authorization': `Bearer ${accessToken}`,
        'Content-Type': 'application/json',
        'x-device-id': APA_DEVICE_ID
      },
      body: JSON.stringify({ action: 'check' })
    });
    if (!resp.ok) return false;
    const data = await resp.json();
    return Boolean(data?.valid);
  } catch {
    return false;
  }
}

async function sendApaEmailOtp(email) {
  const resp = await fetch(`${APA_SUPABASE_URL}/auth/v1/otp`, {
    method: 'POST',
    headers: {
      'apikey': APA_SUPABASE_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({ email, create_user: false })
  });
  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    throw new Error(errBody?.error_description || errBody?.msg || 'Failed to send verification code.');
  }
}

function showApaAuthStepOtp(email) {
  if ($('apaOtpTargetEmail')) $('apaOtpTargetEmail').textContent = email;
  if ($('apaOtpInput')) $('apaOtpInput').value = '';
  if ($('apaLoginError')) {
    $('apaLoginError').style.display = 'none';
    $('apaLoginError').textContent = '';
  }
  if ($('apaAuthStepCredentials')) $('apaAuthStepCredentials').style.display = 'none';
  if ($('apaAuthStepOtp')) $('apaAuthStepOtp').style.display = 'block';
  setTimeout(() => $('apaOtpInput')?.focus(), 50);
}

function resetApaAuthToCredentials() {
  pendingApa2faContext = null;
  if ($('apaOtpInput')) $('apaOtpInput').value = '';
  if ($('apaLoginPw')) $('apaLoginPw').value = '';
  if ($('apaLoginError')) {
    $('apaLoginError').style.display = 'none';
    $('apaLoginError').textContent = '';
  }
  if ($('apaAuthStepOtp')) $('apaAuthStepOtp').style.display = 'none';
  if ($('apaAuthStepCredentials')) $('apaAuthStepCredentials').style.display = 'block';
  setTimeout(() => $('apaLoginId')?.focus(), 50);
}

function extractApaUserName(userObj, fallbackEmail = '') {
  const uMeta = userObj?.user_metadata || {};
  const aMeta = userObj?.app_metadata || {};
  return String(
    uMeta.full_name ||
    uMeta.name ||
    uMeta.display_name ||
    aMeta.full_name ||
    aMeta.name ||
    fallbackEmail ||
    ''
  ).trim();
}

async function refreshApaUserNameFromServer() {
  if (!apaState.token) return;
  try {
    const resp = await fetch(`${APA_SUPABASE_URL}/auth/v1/user`, {
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Authorization': `Bearer ${apaState.token}`
      }
    });
    if (!resp.ok) return;
    const userObj = await resp.json();
    const freshName = extractApaUserName(userObj, apaState.userId);
    if (freshName && freshName !== apaState.userName) {
      apaState.userName = freshName;
      sessionStorage.setItem(STORAGE_KEYS.userName, freshName);
      applyRoleUiState();
    }
  } catch {}
}

async function completeApaLogin(accessToken, refreshToken, apaRole, email, userName = '') {
  const resolvedName = String(userName || email || '').trim();
  apaState.token = accessToken;
  apaState.refreshToken = refreshToken || '';
  apaState.role = apaRole;
  apaState.userId = email;
  apaState.userName = resolvedName;

  sessionStorage.setItem(STORAGE_KEYS.accessToken, apaState.token);
  sessionStorage.setItem(STORAGE_KEYS.refreshToken, apaState.refreshToken);
  sessionStorage.setItem(STORAGE_KEYS.role, apaState.role);
  sessionStorage.setItem(STORAGE_KEYS.user, apaState.userId);
  sessionStorage.setItem(STORAGE_KEYS.userName, apaState.userName);

  if ($('apaLoginPw')) $('apaLoginPw').value = '';
  if ($('apaOtpInput')) $('apaOtpInput').value = '';
  if ($('apaAuthStepOtp')) $('apaAuthStepOtp').style.display = 'none';
  if ($('apaAuthStepCredentials')) $('apaAuthStepCredentials').style.display = 'block';

  applyRoleUiState();
  $('apaAuthOverlay').style.display = 'none';
  await syncApaData(true);
}

async function executeApaLogin() {
  const email = ($('apaLoginId')?.value || '').trim().toLowerCase();
  const pwInput = $('apaLoginPw');
  const password = pwInput?.value || '';
  const btn = $('btnApaLoginSubmit');

  if (!email || !password) return showLoginError('Please enter both Email and Password.');
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return showLoginError('Please enter a valid email address.');
  }

  $('apaLoginError').style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Authenticating...';

  try {
    const resp = await fetch(`${APA_SUPABASE_URL}/auth/v1/token?grant_type=password`, {
      method: 'POST',
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ email, password })
    });
    const res = await resp.json();

    if (resp.ok && res?.access_token && res?.user) {
      const apaRole = String(res.user.app_metadata?.ws_role || '').toLowerCase();
      if (apaRole !== 'admin') {
        showLoginError('Access denied. This account is not authorized for a2MDS x APA Portal.');
        return;
      }

      const userName = extractApaUserName(res.user, email);

      btn.textContent = 'Checking Device...';
      const isDeviceValid = await checkApaDevice2faStatus(res.access_token);
      if (isDeviceValid) {
        await completeApaLogin(res.access_token, res.refresh_token, apaRole, email, userName);
        return;
      }

      btn.textContent = 'Sending Verification Code...';
      await sendApaEmailOtp(email);
      pendingApa2faContext = {
        token: res.access_token,
        refreshToken: res.refresh_token || '',
        role: apaRole,
        email,
        userName
      };
      showApaAuthStepOtp(email);
    } else {
      showLoginError(res?.error_description || res?.msg || 'Invalid credentials.');
    }
  } catch (err) {
    showLoginError(err?.message || 'Connection error. Please check network status.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Sign In & Sync';
  }
}

async function executeApaOtpVerify() {
  const otpInput = $('apaOtpInput');
  const btn = $('btnApaVerifyOtp');
  const code = (otpInput?.value || '').trim();

  if (!pendingApa2faContext?.token) {
    resetApaAuthToCredentials();
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    showLoginError('Please enter the 6-digit numeric verification code.');
    otpInput?.focus();
    return;
  }

  $('apaLoginError').style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Verifying...';

  try {
    const resp = await fetch(APA_2FA_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Authorization': `Bearer ${pendingApa2faContext.token}`,
        'Content-Type': 'application/json',
        'x-device-id': APA_DEVICE_ID
      },
      body: JSON.stringify({ action: 'verify', otp_token: code })
    });
    const data = await resp.json();

    if (!resp.ok || !data?.valid) {
      showLoginError(data?.error || 'Invalid or expired verification code.');
      if (otpInput) { otpInput.value = ''; otpInput.focus(); }
      return;
    }

    const { token, refreshToken, role, email, userName } = pendingApa2faContext;
    pendingApa2faContext = null;
    await completeApaLogin(token, refreshToken, role, email, userName);
  } catch {
    showLoginError('Verification connection error. Please retry.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Verify & Sign In';
  }
}

async function resendApaAuthOtp() {
  const btn = $('btnApaResendOtp');
  const errEl = $('apaLoginError');
  if (!pendingApa2faContext?.email) {
    resetApaAuthToCredentials();
    return;
  }

  btn.disabled = true;
  btn.textContent = 'Sending...';
  if (errEl) errEl.style.display = 'none';

  try {
    await sendApaEmailOtp(pendingApa2faContext.email);
    if (errEl) {
      errEl.style.color = 'var(--primary-green)';
      errEl.textContent = 'A new verification code has been sent to your email.';
      errEl.style.display = 'block';
      setTimeout(() => { errEl.style.color = ''; }, 4000);
    }
  } catch (err) {
    showLoginError(err?.message || 'Failed to resend code.');
  } finally {
    btn.disabled = false;
    btn.textContent = 'Resend Code';
  }
}

function showLoginError(msg) {
  const errEl = $('apaLoginError');
  if (errEl) { errEl.style.color = ''; errEl.textContent = msg; errEl.style.display = 'block'; }
}

function clearSensitiveApaData() {
  pendingApa2faContext = null;
  if ($('apaAuthStepOtp')) $('apaAuthStepOtp').style.display = 'none';
  if ($('apaAuthStepCredentials')) $('apaAuthStepCredentials').style.display = 'block';
  Object.values(STORAGE_KEYS).forEach(k => sessionStorage.removeItem(k));
  Object.assign(apaState, {
    token: '', refreshToken: '', role: 'viewer', userId: '', userName: '',
    logs: [], minutes: [], greencheck: [],
    lastUpdated: '', selectedMonth: '', invoiceConfigCache: null
  });
  [
    apaState.logSelectedCategories, apaState.minSelectedStatuses,
    apaState.gcSelectedMainMenus, apaState.gcSelectedRegulations, apaState.gcSelectedStatuses
  ].forEach(s => s.clear());
  ['log', 'minutes', 'greencheck'].forEach(k => { apaState.pagination[k] = { page: 1, pageSize: 50 }; });
  pendingApaDeleteCallback = null;

  closeAllApaDropdowns();
  closeApaLogModal();
  closeApaMinuteModal();
  closeApaGreenCheckModal();
  closeApaDeleteModal();

  [
    'apaCalendarBody', 'apaCategoryBreakdownList', 'apaLogTableBody',
    'apaMinutesTableBody', 'apaGreenCheckTableBody', 'apaMinStatusCardsBar', 'apaGcStatusCardsBar',
    'apaLogPaginationBar', 'apaMinutesPaginationBar', 'apaGreenCheckPaginationBar'
  ].forEach(id => { if ($(id)) $(id).innerHTML = ''; });

  if ($('apaSummaryEditor')) $('apaSummaryEditor').value = '';

  Object.entries({
    kpiTotalHours: '0.0 hrs', kpiRemainingHours: '50.0 hrs', kpiEntryCount: '0 items',
    kpiActiveDaysSub: '0 active working days', kpiAvgDailySub: 'Avg 0.0 hrs / active day',
    apaCatTotalLabel: '0.0 hrs', apaCalMonthBadge: '-',
    apaLogCountBadge: '0 records', apaMinutesCountBadge: '0 items', apaGreenCheckCountBadge: '0 items'
  }).forEach(([id, val]) => { if ($(id)) $(id).textContent = val; });

  if ($('btnViewSheetData')) $('btnViewSheetData').style.display = 'none';
  applyRoleUiState();
}

async function executeApaLogout() {
  const token = apaState.token;
  clearSensitiveApaData();
  $('apaAuthOverlay').style.display = 'flex';
  $('apaLoginId')?.focus();
  if (token) {
    fetch(`${APA_SUPABASE_URL}/auth/v1/logout`, {
      method: 'POST',
      headers: { 'apikey': APA_SUPABASE_KEY, 'Authorization': `Bearer ${token}` }
    }).catch(() => {});
  }
}

function applyRoleUiState() {
  const isAdmin = apaState.role === 'admin';
  document.body.classList.toggle('role-admin', isAdmin);
  document.body.classList.toggle('role-viewer', !isAdmin);

  const badge = $('apaUserBadge');
  if (!badge) return;
  const displayName = apaState.userName || apaState.userId;
  if (displayName) {
    badge.style.display = 'inline-flex';
    badge.innerHTML = `${escapeHtml(displayName)} <span class="apa-role-pill ${isAdmin ? 'admin' : 'viewer'}">${isAdmin ? 'Admin' : 'Viewer'}</span>`;
  } else {
    badge.style.display = 'none';
  }
}

// =========================================================================
// 2. SUPABASE REST HELPER (AUTO TOKEN REFRESH) & DATA SYNCHRONIZATION
// =========================================================================
async function refreshSupabaseSession() {
  if (!apaState.refreshToken) return false;
  try {
    const resp = await fetch(`${APA_SUPABASE_URL}/auth/v1/token?grant_type=refresh_token`, {
      method: 'POST',
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Content-Type': 'application/json'
      },
      body: JSON.stringify({ refresh_token: apaState.refreshToken })
    });
    if (!resp.ok) return false;
    const res = await resp.json();
    if (res?.access_token) {
      apaState.token = res.access_token;
      apaState.refreshToken = res.refresh_token || apaState.refreshToken;
      sessionStorage.setItem(STORAGE_KEYS.accessToken, apaState.token);
      sessionStorage.setItem(STORAGE_KEYS.refreshToken, apaState.refreshToken);
      return true;
    }
  } catch {}
  return false;
}

async function sbRestFetch(path, options = {}, retried = false) {
  if (!apaState.token) {
    throw new Error('No active session.');
  }

  const headers = {
    'apikey': APA_SUPABASE_KEY,
    'Authorization': `Bearer ${apaState.token}`,
    'Content-Type': 'application/json',
    'x-device-id': APA_DEVICE_ID,
    ...(options.headers || {})
  };

  const resp = await fetch(`${APA_SUPABASE_URL}/rest/v1/${path}`, {
    ...options,
    headers
  });

  if (resp.status === 401 && !retried) {
    const refreshed = await refreshSupabaseSession();
    if (refreshed) return sbRestFetch(path, options, true);
    const errBody = await resp.json().catch(() => ({}));
    console.error('Supabase 401 detail:', path, errBody);
    handleUnauthorizedSession();
    throw new Error(`Session rejected (401): ${errBody.message || errBody.hint || 'Unauthorized'}`);
  }

  if (!resp.ok) {
    const errBody = await resp.json().catch(() => ({}));
    console.error('Supabase REST error:', resp.status, path, errBody);
    throw new Error(errBody.message || `Database error (${resp.status})`);
  }

  if (resp.status === 204) return null;
  const text = await resp.text();
  return text ? JSON.parse(text) : null;
}

function handleUnauthorizedSession() {
  clearSensitiveApaData();
  $('apaAuthOverlay').style.display = 'flex';
  showLoginError('Session expired. Please sign in again.');
}

function formatNowKstHm() {
  const now = new Date();
  const kst = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000));
  return `${kst.getFullYear()}-${String(kst.getMonth() + 1).padStart(2, '0')}-${String(kst.getDate()).padStart(2, '0')} ${String(kst.getHours()).padStart(2, '0')}:${String(kst.getMinutes()).padStart(2, '0')}`;
}

async function syncApaData(showAlertOnErr = false) {
  if (isSyncingApaData) return;
  isSyncingApaData = true;

  try {
    const [logsRows, minRows, gcRows] = await Promise.all([
      sbRestFetch('apa_logs?select=id,date,hours,category,detail&order=date.desc,id.desc'),
      sbRestFetch('apa_minutes?select=id,item,link,details,date,status,sort_order&order=sort_order.asc,created_at.desc'),
      sbRestFetch('apa_greencheck?select=id,main_menu,sub_menu,section,regulation,findings,delivered,status,feedback_date,sort_order&order=sort_order.asc,created_at.desc')
    ]);

    lastApaSyncAtMs = Date.now();
    apaState.logs = (logsRows || []).map(r => ({
      id: r.id,
      date: r.date || '',
      hours: Number(r.hours) || 0,
      category: r.category || '',
      detail: r.detail || ''
    }));

    apaState.minutes = (minRows || []).map(r => ({
      id: r.id,
      item: r.item || '',
      link: r.link || '',
      details: r.details || '',
      date: r.status === 'Done' ? (r.date || '') : '',
      status: r.status || ''
    }));

    apaState.greencheck = (gcRows || []).map(r => ({
      id: r.id,
      mainMenu: r.main_menu || '',
      subMenu: r.sub_menu || '',
      section: r.section || '',
      regulation: r.regulation || '',
      findings: r.findings || '',
      delivered: r.delivered || '',
      status: r.status || '',
      feedbackDate: r.feedback_date || ''
    }));

    apaState.lastUpdated = formatNowKstHm();
    if ($('btnViewSheetData')) $('btnViewSheetData').style.display = 'none';

    populateMonthSelector();
    populateCategorySelectOptions();
    populateGreenCheckDatalists();
    renderMonthlyStatusView();
    renderApaLogTable();
    renderApaMinutesTable();
    renderApaGreenCheckTable();
  } catch (err) {
    if (showAlertOnErr) alert(err.message || 'Network error during sync.');
  } finally {
    isSyncingApaData = false;
  }
}

function openApaSourceSheet() {}

function switchApaSubTab(tabKey, btnElem) {
  closeAllApaDropdowns();
  document.querySelectorAll('.gnb-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('.tab-view-panel').forEach(p => p.classList.remove('active'));

  (btnElem || $(TAB_IDS[tabKey]?.btn))?.classList.add('active');
  $(TAB_IDS[tabKey]?.pane)?.classList.add('active');

  if (tabKey === 'minutes') {
    requestAnimationFrame(() => {
      resizeAllInlineMinuteTextareas();
      alignStatusCardsBar('apaMinStatusCardsBar');
    });
  } else if (tabKey === 'greencheck') {
    requestAnimationFrame(() => alignStatusCardsBar('apaGcStatusCardsBar'));
  }
}

// =========================================================================
// 3. MONTHLY STATUS ENGINE (KPI, ANNUAL-WEEK CALENDAR, CATEGORY, AI SUMMARY)
// =========================================================================
function getLoggedMonthsSorted() {
  const monthSet = new Set();
  apaState.logs.forEach(l => {
    if (l.date && /^\d{4}-\d{2}/.test(l.date)) monthSet.add(l.date.slice(0, 7));
  });
  if (monthSet.size === 0) monthSet.add(getTodayKst().slice(0, 7));
  return Array.from(monthSet).sort((a, b) => b.localeCompare(a));
}

function populateMonthSelector() {
  const yearSelect = $('apaYearSelect');
  const monthSelect = $('apaMonthSelect');
  if (!monthSelect) return;

  const sortedMonths = getLoggedMonthsSorted();
  const sortedYears = Array.from(new Set(sortedMonths.map(ym => ym.slice(0, 4)))).sort((a, b) => b.localeCompare(a));
  const isCurrentAnnual = apaState.selectedMonth?.endsWith('-ALL');
  const currentYearPart = apaState.selectedMonth ? apaState.selectedMonth.slice(0, 4) : '';

  if (
    !apaState.selectedMonth ||
    (isCurrentAnnual && !sortedYears.includes(currentYearPart)) ||
    (!isCurrentAnnual && !sortedMonths.includes(apaState.selectedMonth))
  ) {
    apaState.selectedMonth = sortedMonths[0];
  }

  const selectedYear = apaState.selectedMonth.slice(0, 4);
  if (yearSelect) {
    yearSelect.innerHTML = sortedYears.map(y => `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}</option>`).join('');
  }

  const allVal = `${selectedYear}-ALL`;
  const monthsInYear = sortedMonths.filter(ym => ym.startsWith(`${selectedYear}-`));
  monthSelect.innerHTML = [
    `<option value="${allVal}" ${apaState.selectedMonth === allVal ? 'selected' : ''}>All (${selectedYear} Annual)</option>`,
    ...monthsInYear.map(ym => {
      const m = ym.split('-')[1];
      return `<option value="${ym}" ${ym === apaState.selectedMonth ? 'selected' : ''}>${MONTH_NAMES_FULL[parseInt(m, 10) - 1]} (${m})</option>`;
    })
  ].join('');
}

function onApaYearChange(year) {
  if (!year) return;
  apaState.selectedMonth = `${year}-ALL`;
  populateMonthSelector();
  if ($('apaSummaryEditor')) $('apaSummaryEditor').value = '';
  renderMonthlyStatusView();
}

function onApaMonthChange(ym) {
  apaState.selectedMonth = ym;
  if ($('apaSummaryEditor')) $('apaSummaryEditor').value = '';
  renderMonthlyStatusView();
}

function renderMonthlyStatusView() {
  const ym = apaState.selectedMonth || getTodayKst().slice(0, 7);
  const isAnnual = ym.endsWith('-ALL');
  const yearStr = ym.slice(0, 4);

  [
    ['btnCopyAnnex', 'Select a specific month to copy Invoice Annex I', 'Copy monthly summary for Invoice'],
    ['btnGenerateInvoice', 'Select a specific month to generate Invoice PDF', 'Open Invoice preview and PDF generator'],
    ['btnAiSummarize', 'Select a specific month to run AI Summarize', 'Generate monthly AI summary']
  ].forEach(([id, disTitle, actTitle]) => {
    const b = $(id);
    if (!b) return;
    b.disabled = isAnnual;
    b.style.opacity = isAnnual ? '0.45' : '';
    b.style.cursor = isAnnual ? 'not-allowed' : '';
    b.title = isAnnual ? disTitle : actTitle;
  });

  const prefix = isAnnual ? `${yearStr}-` : ym;
  const targetLogs = apaState.logs.filter(l => l.date?.startsWith(prefix));
  const dailyMap = {}, catMap = {}, activeMonthsSet = new Set();
  let totalHours = 0;

  targetLogs.forEach(l => {
    const h = Number(l.hours) || 0;
    totalHours += h;
    dailyMap[l.date] = (dailyMap[l.date] || 0) + h;
    if (l.date?.length >= 7) activeMonthsSet.add(l.date.slice(0, 7));
    const cat = l.category || 'Others';
    catMap[cat] = (catMap[cat] || 0) + h;
  });

  totalHours = Math.round(totalHours * 100) / 100;
  const activeDaysCount = Object.keys(dailyMap).filter(d => dailyMap[d] > 0).length;
  const bar = $('kpiProgressBar');
  const remEl = $('kpiRemainingHours');

  $('kpiTotalHours').textContent = `${totalHours.toFixed(1)} hrs`;

  if (isAnnual) {
    const mCount = activeMonthsSet.size;
    const annualTarget = mCount * CONTRACT_TARGET_HOURS;
    const pct = annualTarget > 0 ? Math.round((totalHours / annualTarget) * 100) : 0;
    if ($('kpiTotalTitle')) $('kpiTotalTitle').textContent = `Logged Hours (${yearStr} Annual)`;
    if (bar) { bar.style.width = `${Math.min(pct, 100)}%`; bar.classList.toggle('over', annualTarget > 0 && totalHours > annualTarget); }
    if ($('kpiRemainingTitle')) $('kpiRemainingTitle').textContent = 'Monthly Average';
    if (remEl) { remEl.textContent = `${(mCount > 0 ? totalHours / mCount : 0).toFixed(1)} hrs`; remEl.className = 'kpi-card-value kpi-val-main'; }
    $('kpiActiveDaysSub').textContent = `${mCount} active months · ${activeDaysCount} days`;
  } else {
    const remaining = Math.round((CONTRACT_TARGET_HOURS - totalHours) * 100) / 100;
    const pct = Math.round((totalHours / CONTRACT_TARGET_HOURS) * 100);
    if ($('kpiTotalTitle')) $('kpiTotalTitle').textContent = 'Logged Hours (Target: 50.0h)';
    if (bar) { bar.style.width = `${Math.min(pct, 100)}%`; bar.classList.toggle('over', totalHours > CONTRACT_TARGET_HOURS); }
    if ($('kpiRemainingTitle')) $('kpiRemainingTitle').textContent = 'Remaining Allocation';
    if (remEl) {
      remEl.textContent = remaining >= 0 ? `${remaining.toFixed(1)} hrs` : `+${Math.abs(remaining).toFixed(1)} hrs`;
      remEl.className = `kpi-card-value ${remaining >= 0 ? 'kpi-val-main' : 'kpi-val-amber'}`;
    }
    $('kpiActiveDaysSub').textContent = `${activeDaysCount} active working days`;
  }

  $('kpiEntryCount').textContent = `${targetLogs.length} items`;
  $('kpiAvgDailySub').textContent = `Avg ${(activeDaysCount > 0 ? totalHours / activeDaysCount : 0).toFixed(1)} hrs / active day`;

  const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
  if (isAnnual) renderAnnualSummaryGrid(yearStr, targetLogs, totalHours);
  else renderMonthlyCalendarGrid(parseInt(yearStr, 10), parseInt(ym.slice(5, 7), 10) - 1, dailyMap, totalHours);
  renderCategoryBreakdown(sortedCats, totalHours);
}

function getAnnualWeekNumberSun(weekSundayDate, targetYear) {
  const jan1 = new Date(Date.UTC(targetYear, 0, 1));
  const firstSundayUtc = Date.UTC(targetYear, 0, 1 - jan1.getUTCDay());
  const currentSundayUtc = Date.UTC(weekSundayDate.getFullYear(), weekSundayDate.getMonth(), weekSundayDate.getDate());
  return Math.floor(Math.round((currentSundayUtc - firstSundayUtc) / 86400000) / 7) + 1;
}

function buildWeeklyCalendarMatrix(year, monthIdx, dailyMap) {
  const first = new Date(year, monthIdx, 1);
  const last = new Date(year, monthIdx + 1, 0);
  const cursor = new Date(year, monthIdx, 1 - first.getDay());
  const endDate = new Date(year, monthIdx, last.getDate() + (6 - last.getDay()));
  const weeks = [];

  while (cursor <= endDate) {
    const annualWeekNum = getAnnualWeekNumberSun(new Date(cursor), year);
    const days = [];
    let weekSubtotal = 0;

    for (let d = 0; d < 7; d++) {
      const y = cursor.getFullYear(), m = cursor.getMonth(), dayNum = cursor.getDate();
      const iso = `${y}-${String(m + 1).padStart(2, '0')}-${String(dayNum).padStart(2, '0')}`;
      const isCurrentMonth = m === monthIdx;
      const hrs = isCurrentMonth ? Math.round((dailyMap[iso] || 0) * 100) / 100 : 0;
      if (isCurrentMonth) weekSubtotal += hrs;
      days.push({ iso, label: `${dayNum}-${MONTH_NAMES_SHORT[m]}`, isCurrentMonth, hours: hrs });
      cursor.setDate(cursor.getDate() + 1);
    }
    weeks.push({ weekLabel: `Week ${annualWeekNum}`, days, subtotal: Math.round(weekSubtotal * 100) / 100 });
  }
  return weeks;
}

function renderMonthlyCalendarGrid(year, monthIdx, dailyMap, totalHours) {
  const tbody = $('apaCalendarBody');
  if (!tbody) return;
  if ($('apaCalTitleText')) $('apaCalTitleText').textContent = '📅 Weekly Hours Breakdown';
  if ($('apaCalMonthBadge')) $('apaCalMonthBadge').textContent = `${MONTH_NAMES_FULL[monthIdx]} ${year}`;
  if ($('apaCalColgroup')) $('apaCalColgroup').innerHTML = `${'<col style="width: 11%;">'.repeat(8)}<col style="width: 12%;">`;
  if ($('apaCalHead')) $('apaCalHead').innerHTML = '<tr><th>Week</th><th>Sun</th><th>Mon</th><th>Tue</th><th>Wed</th><th>Thu</th><th>Fri</th><th>Sat</th><th>Subtotal</th></tr>';

  const weeks = buildWeeklyCalendarMatrix(year, monthIdx, dailyMap);
  const rows = weeks.map(w => {
    const dayCells = w.days.map(d => {
      if (!d.isCurrentMonth) return `<td style="background:#f8fafc; color:#cbd5e1;"><div class="text-xs">${d.label}</div><div class="text-sm">-</div></td>`;
      const hasHrs = d.hours > 0;
      const style = hasHrs ? 'color:var(--primary-green); font-weight:700; margin-top:2px;' : 'color:var(--text-muted); margin-top:2px;';
      const attrs = hasHrs ? `class="cal-day-clickable" data-date="${escapeHtmlAttr(d.iso)}" title="Click to view logs on ${escapeHtmlAttr(d.iso)}"` : '';
      return `<td ${attrs}><div class="text-xs text-muted">${d.label}</div><div class="text-sm" style="${style}">${hasHrs ? d.hours.toFixed(1) : '-'}</div></td>`;
    }).join('');
    return `<tr><td class="text-main">${w.weekLabel}</td>${dayCells}<td class="text-main">${w.subtotal.toFixed(1)}</td></tr>`;
  }).join('');

  tbody.innerHTML = `${rows}<tr class="cal-total-row"><td colspan="8" style="text-align:right !important; padding-right:16px !important;">Total Logged Hours (${MONTH_NAMES_SHORT[monthIdx]} ${year})</td><td style="color:var(--primary-green);">${totalHours.toFixed(1)} hrs</td></tr>`;
}

function renderAnnualSummaryGrid(yearStr, yearLogs, totalHours) {
  const tbody = $('apaCalendarBody');
  if (!tbody) return;
  if ($('apaCalTitleText')) $('apaCalTitleText').textContent = '📅 Monthly Hours Summary';
  if ($('apaCalMonthBadge')) $('apaCalMonthBadge').textContent = `${yearStr} Annual`;
  if ($('apaCalColgroup')) $('apaCalColgroup').innerHTML = '<col style="width: 26%;"><col style="width: 18%;"><col style="width: 18%;"><col style="width: 19%;"><col style="width: 19%;">';
  if ($('apaCalHead')) $('apaCalHead').innerHTML = '<tr><th>Month</th><th>Active Days</th><th>Entries</th><th>Logged Hours</th><th>Target (50.0h)</th></tr>';

  const monthMap = {};
  yearLogs.forEach(l => {
    const mKey = l.date.slice(0, 7);
    if (!monthMap[mKey]) monthMap[mKey] = { hours: 0, entries: 0, days: new Set() };
    const h = Number(l.hours) || 0;
    monthMap[mKey].hours += h;
    monthMap[mKey].entries += 1;
    if (h > 0) monthMap[mKey].days.add(l.date);
  });

  const sortedKeys = Object.keys(monthMap).sort((a, b) => b.localeCompare(a));
  if (!sortedKeys.length) {
    tbody.innerHTML = `<tr><td colspan="5" class="empty-state-row text-sm">No logs recorded for ${escapeHtml(yearStr)}.</td></tr>`;
    return;
  }

  let totalActiveDays = 0;
  const rows = sortedKeys.map(mKey => {
    const info = monthMap[mKey];
    const label = `${yearStr} ${MONTH_NAMES_FULL[parseInt(mKey.slice(5, 7), 10) - 1]}`;
    const hrs = Math.round(info.hours * 100) / 100;
    totalActiveDays += info.days.size;
    return `<tr class="cal-month-clickable" data-month="${escapeHtmlAttr(mKey)}" title="Click to view ${escapeHtmlAttr(label)} weekly breakdown"><td class="text-main">${escapeHtml(label)}</td><td class="text-sm">${info.days.size} days</td><td class="text-sm">${info.entries} items</td><td class="text-sm" style="color:var(--primary-green);">${hrs.toFixed(1)} hrs</td><td class="text-sm">${Math.round((hrs / CONTRACT_TARGET_HOURS) * 100)}%</td></tr>`;
  }).join('');

  const avgMo = totalHours / sortedKeys.length;
  tbody.innerHTML = `${rows}<tr class="cal-total-row"><td>Total (${escapeHtml(yearStr)})</td><td>${totalActiveDays} days</td><td>${yearLogs.length} items</td><td style="color:var(--primary-green);">${totalHours.toFixed(1)} hrs</td><td>Avg ${avgMo.toFixed(1)} hrs/mo</td></tr>`;
}

function renderCategoryBreakdown(sortedCats, totalHours) {
  const listEl = $('apaCategoryBreakdownList');
  if (!listEl) return;
  if ($('apaCatTotalLabel')) $('apaCatTotalLabel').textContent = `${totalHours.toFixed(1)} hrs`;

  if (!sortedCats.length || totalHours <= 0) {
    listEl.innerHTML = '<div class="text-sm text-muted">No logs recorded for this month.</div>';
    return;
  }

  const colors = ['#16a34a', '#0284c7', '#d97706', '#7c3aed', '#475569'];
  listEl.innerHTML = sortedCats.map(([cat, hrs], idx) => {
    const pct = Math.round((hrs / totalHours) * 100);
    const safeCat = escapeHtmlAttr(cat);
    return `<div class="cat-item" data-category="${safeCat}" title="Click to view ${safeCat} logs in ${escapeHtmlAttr(apaState.selectedMonth)}"><div class="cat-item-top"><span class="cat-item-name">${escapeHtml(cat)}</span><span class="cat-item-val">${hrs.toFixed(1)} hrs (${pct}%)</span></div><div class="cat-bar-bg"><div class="cat-bar-fill" style="width:${pct}%; background:${colors[idx % colors.length]};"></div></div></div>`;
  }).join('');
}

function jumpToLogByDate(isoDate) {
  if (!isoDate) return;
  resetApaLogFilters();
  if ($('filterLogDate')) $('filterLogDate').value = isoDate;
  renderApaLogTable();
  switchApaSubTab('log');
}

function jumpToLogByCategory(categoryName) {
  if (!categoryName) return;
  resetApaLogFilters();
  if ($('filterLogDate') && apaState.selectedMonth) {
    $('filterLogDate').value = apaState.selectedMonth.endsWith('-ALL') ? apaState.selectedMonth.slice(0, 4) : apaState.selectedMonth;
  }
  apaState.logSelectedCategories.add(categoryName);
  updateApaDropdownButtonText('logCat');
  renderApaLogTable();
  switchApaSubTab('log');
}

async function runApaAiSummarize(retried = false) {
  const ym = apaState.selectedMonth;
  if (!ym || ym.endsWith('-ALL')) return;
  const btn = $('btnAiSummarize');
  const orig = btn.innerHTML;
  btn.disabled = true;
  btn.innerHTML = '⏳ Summarizing...';

  try {
    const resp = await fetch(APA_AI_FUNCTION_URL, {
      method: 'POST',
      headers: {
        'apikey': APA_SUPABASE_KEY,
        'Authorization': `Bearer ${apaState.token}`,
        'Content-Type': 'application/json',
        'x-device-id': APA_DEVICE_ID
      },
      body: JSON.stringify({ monthKey: ym })
    });

    if (resp.status === 401 && !retried) {
      const ok = await refreshSupabaseSession();
      if (ok) return runApaAiSummarize(true);
      handleUnauthorizedSession();
      return;
    }

    const res = await resp.json();
    if (res?.status === 'success' && res.summary) {
      if ($('apaSummaryEditor')) $('apaSummaryEditor').value = res.summary;
    } else {
      alert(res?.message || 'AI summarization failed.');
    }
  } catch (err) {
    alert(err.message || 'Error calling Edge Function.');
  } finally {
    btn.disabled = false;
    btn.innerHTML = orig;
  }
}

// =========================================================================
// 4. WORD INVOICE ANNEX I CLIPBOARD COPY
// =========================================================================
async function copyAnnexForInvoice() {
  const ym = apaState.selectedMonth || getTodayKst().slice(0, 7);
  if (ym.endsWith('-ALL')) return;
  const [yearStr, monthStr] = ym.split('-');
  const year = parseInt(yearStr, 10), monthIdx = parseInt(monthStr, 10) - 1;

  const dailyMap = {}, catMap = {};
  let totalHours = 0;
  apaState.logs.filter(l => l.date?.startsWith(ym)).forEach(l => {
    const h = Number(l.hours) || 0;
    totalHours += h;
    dailyMap[l.date] = (dailyMap[l.date] || 0) + h;
    const cat = (l.category || 'Others').trim();
    catMap[cat] = (catMap[cat] || 0) + h;
  });
  totalHours = Math.round(totalHours * 100) / 100;

  const weeks = buildWeeklyCalendarMatrix(year, monthIdx, dailyMap);
  const summaryText = ($('apaSummaryEditor')?.value || '').trim();
  const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);
  const portalUrl = 'https://a2mds.com/tools/apa-worklog-portal/';

  const fPlain = 'font-family:Pretendard,Calibri,Arial,sans-serif; font-size:10pt; font-weight:normal; mso-bidi-font-weight:normal;';
  const fBold = 'font-family:Pretendard,Calibri,Arial,sans-serif; font-size:10pt; font-weight:bold;';
  const thStyle = `border:1px solid #94a3b8; background-color:#f1f5f9; padding:7px 4px; ${fBold} text-align:center; vertical-align:middle; color:#0f172a; white-space:nowrap;`;
  const tdStyle = `border:1px solid #94a3b8; padding:6px 4px; ${fPlain} text-align:center; vertical-align:middle; color:#1e293b;`;
  const pC = (bold) => `margin:0; padding:0; text-align:center; ${bold ? `${fBold} color:#0f172a;` : `${fPlain} color:#1e293b;`}`;

  const headerCols = [
    ['Week', '14%', true], ['Sun', '10.5%'], ['Mon', '10.5%'], ['Tue', '10.5%'],
    ['Wed', '10.5%'], ['Thu', '10.5%'], ['Fri', '10.5%'], ['Sat', '10.5%'], ['Total', '12.5%']
  ].map(([lbl, w, nw]) => `<th align="center" valign="middle" ${nw ? 'nowrap ' : ''}style="${thStyle} width:${w};"><p align="center" style="${pC(true)}">${lbl}</p></th>`).join('');

  let htmlRows = `<tr>${headerCols}</tr>`;
  weeks.forEach(w => {
    const cells = w.days.map((d, i) => {
      if (i === 0 || i === 6) {
        const wHrs = d.isCurrentMonth && d.hours > 0 ? `<br><span style="${fPlain} color:#1e293b;">${d.hours.toFixed(1)}</span>` : '';
        return `<td align="center" valign="middle" style="${tdStyle}"><p align="center" style="${pC(false)}"><span style="color:#64748b; ${fPlain}">${d.label}</span>${wHrs}</p></td>`;
      }
      const val = d.isCurrentMonth && d.hours > 0 ? `<span style="${fPlain}">${d.hours.toFixed(1)}</span>` : '&nbsp;';
      return `<td align="center" valign="middle" style="${tdStyle}"><p align="center" style="${pC(false)}">${val}</p></td>`;
    }).join('');
    const sub = w.subtotal > 0 ? `<span style="${fPlain}">${w.subtotal.toFixed(1)}</span>` : '&nbsp;';
    htmlRows += `<tr><td align="center" valign="middle" nowrap style="${tdStyle} background-color:#f8fafc; white-space:nowrap;"><p align="center" style="${pC(false)}"><span style="${fPlain}">${w.weekLabel}</span></p></td>${cells}<td align="center" valign="middle" style="${tdStyle} background-color:#f8fafc;"><p align="center" style="${pC(false)}">${sub}</p></td></tr>`;
  });
  htmlRows += `<tr><td colspan="8" align="center" valign="middle" style="${tdStyle} background-color:#f1f5f9; font-weight:bold;"><p align="center" style="${pC(true)}">Total</p></td><td align="center" valign="middle" style="${tdStyle} background-color:#f1f5f9; font-weight:bold;"><p align="center" style="${pC(true)}">${totalHours.toFixed(1)}</p></td></tr>`;

  const calendarTableHtml = `<table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%; table-layout:fixed;">${htmlRows}</table>`;
  const secHdr = `border-left:3px solid #16a34a; padding-left:8px; ${fBold} color:#0f172a; margin:0 0 8px 0; text-align:left;`;
  const gDot = '<span style="color:#16a34a; font-weight:bold;">&#9642;</span>';
  const spacer = `<p style="${fPlain} line-height:1.5; margin:0;">&nbsp;</p>`.repeat(2);
  const bodyP = `margin:0; text-align:left; ${fPlain} line-height:1.5; color:#1e293b;`;
  const bodyTd = `padding:1px 0; vertical-align:top; text-align:left; border:none; ${fPlain} line-height:1.5; color:#1e293b;`;

  const summaryLines = summaryText ? summaryText.split(/\r?\n/).map(l => l.trim()).filter(Boolean) : [];
  const keyBodyHtml = summaryLines.length
    ? `<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%;">${summaryLines.map(line => {
        const m = line.match(/^[-*•]\s*(.+)$/);
        return m
          ? `<tr><td align="left" valign="top" style="width:14px; ${bodyTd}"><p align="left" style="${bodyP}">&#8226;</p></td><td align="left" valign="top" style="${bodyTd}"><p align="left" style="${bodyP}">${escapeHtml(m[1])}</p></td></tr>`
          : `<tr><td colspan="2" align="left" valign="top" style="${bodyTd}"><p align="left" style="${bodyP}">${escapeHtml(line)}</p></td></tr>`;
      }).join('')}</table>`
    : `<p align="left" style="margin:0; text-align:left; color:#94a3b8; ${fPlain} line-height:1.5;">No summary entered.</p>`;

  const keyActivitiesHtml = `${spacer}<p align="left" style="${secHdr}">${gDot} Key Activities</p><table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%;"><tr><td align="left" style="border:1px solid #e2e8f0; background-color:#f8fafc; padding:10px 12px; ${fPlain} line-height:1.5; color:#1e293b; text-align:left;">${keyBodyHtml}</td></tr></table>`;

  const barColors = ['#16a34a', '#0284c7', '#d97706', '#7c3aed', '#475569'];
  let categorySectionHtml = '';
  if (sortedCats.length && totalHours > 0) {
    const barCellStyle = 'height:10px; font-size:1pt; line-height:1pt; padding:0; border:none;';
    const catRows = sortedCats.map(([cat, hrs], i) => {
      const rawPct = Math.round((hrs / totalHours) * 100);
      const barPct = Math.max(2, rawPct), remPct = Math.max(0, 100 - barPct);
      const color = barColors[i % barColors.length];
      const barCells = remPct > 0
        ? `<td style="width:${barPct}%; background-color:${color}; ${barCellStyle}">&nbsp;</td><td style="width:${remPct}%; background-color:#e2e8f0; ${barCellStyle}">&nbsp;</td>`
        : `<td style="width:100%; background-color:${color}; ${barCellStyle}">&nbsp;</td>`;
      return `<tr><td align="left" valign="middle" style="padding:5px 8px 5px 0; ${fPlain} text-align:left; vertical-align:middle; color:#1e293b; width:28%; border:none;"><p align="left" style="margin:0; text-align:left; ${fPlain} color:#1e293b;">${escapeHtml(cat)}</p></td><td valign="middle" style="padding:5px 8px; vertical-align:middle; width:48%; border:none;"><table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%; table-layout:fixed;"><tr>${barCells}</tr></table></td><td align="right" valign="middle" nowrap style="padding:5px 0 5px 8px; ${fPlain} text-align:right; vertical-align:middle; color:#334155; width:24%; white-space:nowrap; border:none;"><p align="right" style="margin:0; text-align:right; ${fPlain} color:#334155;">${hrs.toFixed(1)} hrs (${rawPct}%)</p></td></tr>`;
    }).join('');
    categorySectionHtml = `${spacer}<p align="left" style="${secHdr}">${gDot} Category Breakdown</p><table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%;">${catRows}</table>`;
  }

  const footerHtml = `${spacer}<table border="0" cellspacing="0" cellpadding="0" style="border-collapse:collapse; width:100%;"><tr><td align="right" style="border-top:1px solid #e2e8f0; padding-top:10px; ${fPlain} font-style:italic; text-align:right; color:#64748b;"><p align="right" style="margin:0; text-align:right; ${fPlain} font-style:italic; color:#64748b;"><i>For more detailed records, please visit the <a href="${portalUrl}" style="color:#16a34a; text-decoration:underline; font-style:italic; ${fPlain}">a2MDS x APA Portal</a>.</i></p></td></tr></table>`;

  const htmlPayload = `<!DOCTYPE html><html><head><meta charset="utf-8"><style>body, table, td, th, p, div, span { ${fPlain} }</style></head><body style="${fPlain} color:#1e293b;">${calendarTableHtml}${keyActivitiesHtml}${categorySectionHtml}${footerHtml}</body></html>`;
  const plainPayload = [
    `Activity Log Summary - ${MONTH_NAMES_FULL[monthIdx]} ${year} (Total: ${totalHours.toFixed(1)} hrs)`, '',
    'Key Activities:', summaryLines.map(l => l.replace(/^[-*•]\s*/, '• ')).join('\n'), '',
    'Category Breakdown:', ...sortedCats.map(([c, h]) => `- ${c}: ${h.toFixed(1)} hrs (${totalHours > 0 ? Math.round((h / totalHours) * 100) : 0}%)`), '',
    `For more detailed records, please visit the a2MDS x APA Portal (${portalUrl}).`
  ].join('\n');

  await copyRichClipboard(htmlPayload, plainPayload, 'btnCopyAnnex', '✓ Copied for Word!');
}

// =========================================================================
// 4-B. INVOICE GENERATION MODAL & DATA PAYLOAD
// =========================================================================
let pendingInvoicePayload = null;

function formatEnglishDateTodayKst() {
  const todayIso = getTodayKst();
  const [y, m, d] = todayIso.split('-').map(v => parseInt(v, 10));
  return `${MONTH_NAMES_SHORT[m - 1]} ${d}, ${y}`;
}

function buildMonthlyInvoicePayload(configData) {
  const ym = apaState.selectedMonth || getTodayKst().slice(0, 7);
  const [yearStr, monthStr] = ym.split('-');
  const year = parseInt(yearStr, 10);
  const monthIdx = parseInt(monthStr, 10) - 1;

  const dailyMap = {}, catMap = {};
  let totalHours = 0;
  apaState.logs.filter(l => l.date?.startsWith(ym)).forEach(l => {
    const h = Number(l.hours) || 0;
    totalHours += h;
    dailyMap[l.date] = (dailyMap[l.date] || 0) + h;
    const cat = (l.category || 'Others').trim();
    catMap[cat] = (catMap[cat] || 0) + h;
  });
  totalHours = Math.round(totalHours * 100) / 100;

  const weeks = buildWeeklyCalendarMatrix(year, monthIdx, dailyMap);
  const summaryText = ($('apaSummaryEditor')?.value || '').trim();
  const summaryLines = summaryText ? summaryText.split(/\r?\n/).map(l => l.trim()).filter(Boolean) : [];
  const sortedCats = Object.entries(catMap).sort((a, b) => b[1] - a[1]);

  return {
    config: configData.config || {},
    signatureDataUrl: configData.signatureDataUrl || '',
    defaultInvoiceNo: `${yearStr.slice(2)}${monthStr}-01`,
    defaultInvoiceDate: formatEnglishDateTodayKst(),
    monthFull: MONTH_NAMES_FULL[monthIdx],
    year: yearStr,
    totalHours,
    weeks,
    summaryLines,
    sortedCats,
    portalUrl: 'https://a2mds.com/tools/apa-worklog-portal/'
  };
}

async function openApaInvoiceModal() {
  if (apaState.role !== 'admin') return;
  const ym = apaState.selectedMonth || getTodayKst().slice(0, 7);
  if (ym.endsWith('-ALL')) return;

  const btn = $('btnGenerateInvoice');
  const origHtml = btn?.innerHTML || '';
  if (btn) {
    btn.disabled = true;
    btn.innerHTML = '⏳ Loading...';
  }

  try {
    if (!apaState.invoiceConfigCache) {
      const rows = await sbRestFetch('apa_settings?select=value&key=eq.invoice_config');
      const val = rows?.[0]?.value;
      if (!val || !val.config) {
        alert('Invoice configuration not found in Supabase (apa_settings).');
        return;
      }
      apaState.invoiceConfigCache = {
        config: val.config,
        signatureDataUrl: val.signatureDataUrl || ''
      };
    }

    pendingInvoicePayload = buildMonthlyInvoicePayload(apaState.invoiceConfigCache);
    const modal = $('apaInvoiceModal');
    const frame = $('apaInvoiceFrame');
    if (modal && frame) {
      modal.style.display = 'flex';
      frame.src = `invoice.html?v=${Date.now()}`;
    }
  } catch (err) {
    alert(err.message || 'Error preparing invoice.');
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.innerHTML = origHtml;
    }
  }
}

function sendDataToInvoiceFrame() {
  const frame = $('apaInvoiceFrame');
  if (!frame?.contentWindow || !pendingInvoicePayload) return;
  frame.contentWindow.postMessage(
    { type: 'INIT_INVOICE', payload: pendingInvoicePayload },
    window.location.origin
  );
}

function closeApaInvoiceModal() {
  const modal = $('apaInvoiceModal');
  const frame = $('apaInvoiceFrame');
  if (modal) modal.style.display = 'none';
  if (frame) frame.src = 'about:blank';
  pendingInvoicePayload = null;
}

// =========================================================================
// 5. ACTIVITY LOG TABLE, FILTER & ADMIN CRUD
// =========================================================================
function buildOrderedOptions(baseList, records, fieldKey, selectedValue = '') {
  const ordered = [];
  const seen = new Set();
  const pushUnique = (val) => {
    const clean = String(val || '').trim();
    if (clean && !seen.has(clean)) {
      seen.add(clean);
      ordered.push(clean);
    }
  };
  (baseList || []).forEach(pushUnique);
  (records || []).forEach(r => pushUnique(r[fieldKey]));
  pushUnique(selectedValue);
  return ordered;
}

function populateCategorySelectOptions(selectedValue = '') {
  const sel = $('apaLogCategorySelect');
  if (!sel) return;
  const options = buildOrderedOptions(DROPDOWN_OPTIONS.logCategories, apaState.logs, 'category', selectedValue);
  sel.innerHTML = '<option value="">-- Select Category --</option>' +
    options.map(c => `<option value="${escapeHtmlAttr(c)}" ${c === selectedValue ? 'selected' : ''}>${escapeHtml(c)}</option>`).join('');
}

function renderApaLogTable() {
  const tbody = $('apaLogTableBody');
  if (!tbody) return;

  const fDate = ($('filterLogDate')?.value || '').trim().toLowerCase();
  const fHours = ($('filterLogHours')?.value || '').trim().toLowerCase();
  const fDetail = ($('filterLogDetail')?.value || '').trim().toLowerCase();

  const filtered = [...apaState.logs]
    .sort((a, b) => (b.date || '').localeCompare(a.date || '') || (b.id || '').localeCompare(a.id || ''))
    .filter(r =>
      (!fDate || (r.date || '').toLowerCase().includes(fDate)) &&
      (!fHours || String(r.hours ?? '').toLowerCase().includes(fHours)) &&
      (!fDetail || (r.detail || '').toLowerCase().includes(fDetail)) &&
      matchesMultiSelectFilter(apaState.logSelectedCategories, r.category)
    );

  const totalHrs = filtered.reduce((acc, r) => acc + (Number(r.hours) || 0), 0);
  if ($('apaLogCountBadge')) $('apaLogCountBadge').textContent = `${filtered.length} records (${totalHrs.toFixed(1)} hrs)`;

  const pageSlice = getApaPaginatedSlice('log', filtered);
  renderApaPaginationBar('log', filtered.length, pageSlice);

  const isAdmin = apaState.role === 'admin';
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${isAdmin ? 5 : 4}" class="empty-state-row text-sm">No matching activity logs found.</td></tr>`;
    return;
  }

  tbody.innerHTML = pageSlice.items.map(r => {
    const idAttr = escapeHtmlAttr(r.id);
    const actionCell = isAdmin
      ? `<td class="text-center admin-only" style="white-space:nowrap !important;"><button type="button" class="btn-row-action btn-edit" title="Edit" data-action="edit-log" data-id="${idAttr}">✏️</button><button type="button" class="btn-row-action btn-del" title="Delete" data-action="delete-log" data-id="${idAttr}">🗑️</button></td>`
      : '';
    return `<tr><td class="text-center text-sm">${escapeHtml(r.date)}</td><td class="text-center text-sm">${Number(r.hours || 0).toFixed(1)}</td><td class="text-left text-sm">${escapeHtml(r.category)}</td><td class="text-left text-sm">${escapeHtml(r.detail)}</td>${actionCell}</tr>`;
  }).join('');
}

function onApaLogFilterChange() { debounceTabFilter('log', renderApaLogTable); }

function resetApaLogFilters() {
  clearTimeout(filterTimers.log);
  ['filterLogDate', 'filterLogHours', 'filterLogDetail'].forEach(id => { if ($(id)) $(id).value = ''; });
  apaState.logSelectedCategories.clear();
  apaState.pagination.log.page = 1;
  if ($('apaLogCatMsText')) $('apaLogCatMsText').textContent = 'All';
  renderApaLogTable();
}

function openApaLogModal(editId = '') {
  if (apaState.role !== 'admin') return;
  $('apaLogModalErr').style.display = 'none';
  $('apaLogEditId').value = editId;

  const rec = editId ? apaState.logs.find(l => l.id === editId) : null;
  if (editId && !rec) return;

  $('apaLogModalTitle').textContent = rec ? '✏️ Edit Activity Log' : '+ Add Activity Log';
  $('apaLogDateInput').value = rec ? (rec.date || '') : getTodayKst();
  $('apaLogHoursInput').value = rec ? (rec.hours || '') : '';
  populateCategorySelectOptions(rec ? (rec.category || '') : '');
  $('apaLogCategorySelect').value = rec ? (rec.category || '') : '';
  $('apaLogDetailInput').value = rec ? (rec.detail || '') : '';
  $('apaLogModal').style.display = 'flex';
}

function closeApaLogModal() { if ($('apaLogModal')) $('apaLogModal').style.display = 'none'; }

async function submitApaLogForm() {
  if (apaState.role !== 'admin') return;
  const editId = $('apaLogEditId').value.trim();
  const date = $('apaLogDateInput').value.trim();
  const hours = parseFloat($('apaLogHoursInput').value);
  const category = ($('apaLogCategorySelect')?.value || '').trim();
  const detail = $('apaLogDetailInput').value.trim();
  const errEl = $('apaLogModalErr'), btn = $('btnSaveApaLog');

  if (!date || isNaN(hours) || hours <= 0 || !category || !detail) {
    errEl.textContent = 'Please fill in Date, valid Hours (> 0), Category, and Activity in detail.';
    errEl.style.display = 'block';
    return;
  }

  const cleanHours = Math.round(hours * 100) / 100;
  errEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    if (editId) {
      const updated = await sbRestFetch(`apa_logs?id=eq.${encodeURIComponent(editId)}`, {
        method: 'PATCH',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify({ date, hours: cleanHours, category, detail })
      });
      const rec = updated?.[0] || { id: editId, date, hours: cleanHours, category, detail };
      const idx = apaState.logs.findIndex(l => l.id === editId);
      if (idx >= 0) apaState.logs[idx] = { ...rec, hours: Number(rec.hours) || cleanHours };
    } else {
      // id를 비워 INSERT하면 DB 트리거가 yy_mm_nn 자동 채번 후 반환
      const inserted = await sbRestFetch('apa_logs', {
        method: 'POST',
        headers: { 'Prefer': 'return=representation' },
        body: JSON.stringify({ id: '', date, hours: cleanHours, category, detail })
      });
      const rec = inserted?.[0];
      if (rec) apaState.logs.unshift({ ...rec, hours: Number(rec.hours) || cleanHours });
    }

    populateMonthSelector();
    populateCategorySelectOptions();
    renderMonthlyStatusView();
    renderApaLogTable();
    closeApaLogModal();
  } catch (err) {
    errEl.textContent = err.message || 'Error while saving.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

function deleteApaLog(id) {
  if (apaState.role !== 'admin' || !id) return;
  const t = apaState.logs.find(l => l.id === id);
  openApaDeleteModal({
    title: '🗑️ Delete Activity Log',
    message: 'Are you sure you want to delete this activity log entry?',
    targetText: t ? `${t.date} · ${t.category}${t.detail ? ' — ' + t.detail : ''}` : id,
    onConfirm: async () => {
      await sbRestFetch(`apa_logs?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      apaState.logs = apaState.logs.filter(l => l.id !== id);
      populateMonthSelector();
      populateCategorySelectOptions();
      renderMonthlyStatusView();
      renderApaLogTable();
    }
  });
}

// =========================================================================
// 6. MEETING MINUTES (ACTION ITEMS) TABLE & ADMIN CRUD
// =========================================================================
function renderApaMinutesStatusCards() {
  const bar = $('apaMinStatusCardsBar');
  if (!bar) return;

  const counts = {};
  apaState.minutes.forEach(m => {
    const st = (m.status || '').trim() || '(blank)';
    counts[st] = (counts[st] || 0) + 1;
  });

  const order = DROPDOWN_OPTIONS.minuteStatuses || [];
  const keys = Object.keys(counts).sort((a, b) => {
    const iA = order.indexOf(a), iB = order.indexOf(b);
    if (iA !== -1 && iB !== -1) return iA - iB;
    if (iA !== -1) return -1;
    if (iB !== -1) return 1;
    return a.localeCompare(b);
  });

  bar.innerHTML = keys.map(st => `<button type="button" class="apa-status-chip ${apaState.minSelectedStatuses.has(st) ? 'active' : ''}" onclick="toggleApaMinStatusCard('${escapeHtmlAttr(st)}')"><span>${escapeHtml(st)}</span><span class="apa-status-chip-count">(${counts[st]})</span></button>`).join('');
  requestAnimationFrame(() => alignStatusCardsBar('apaMinStatusCardsBar'));
}

function alignStatusCardsBar(barId) {
  const bar = $(barId);
  const actionsEl = bar?.closest('.viewer-box')?.querySelector('.viewer-actions');
  if (!bar || !actionsEl || !bar.children.length) return;
  bar.style.paddingRight = '0px';
  const barRect = bar.getBoundingClientRect();
  const actionsRect = actionsEl.getBoundingClientRect();
  if (!barRect.width || !actionsRect.width) return;
  const diff = Math.round(barRect.right - actionsRect.right);
  if (diff > 0) bar.style.paddingRight = `${diff}px`;
}

function toggleApaMinStatusCard(statusVal) {
  if (apaState.minSelectedStatuses.has(statusVal)) apaState.minSelectedStatuses.delete(statusVal);
  else apaState.minSelectedStatuses.add(statusVal);
  apaState.pagination.minutes.page = 1;
  updateApaDropdownButtonText('minStatus');
  renderApaMinutesTable();
}

function renderApaMinutesTable() {
  const tbody = $('apaMinutesTableBody');
  if (!tbody) return;
  renderApaMinutesStatusCards();

  const fItem = ($('filterMinItem')?.value || '').trim().toLowerCase();
  const fDate = ($('filterMinDate')?.value || '').trim().toLowerCase();
  const fDetails = ($('filterMinDetails')?.value || '').trim().toLowerCase();
  const indexMap = new Map(apaState.minutes.map((m, i) => [m, i]));

  const pinnedRank = { 'notes': 1, 'items to share/check': 2 };
  const statusRank = {};
  DROPDOWN_OPTIONS.minuteStatuses.forEach((st, idx) => {
    statusRank[st.trim().toLowerCase()] = idx + 1;
  });

  const filtered = apaState.minutes.filter(m =>
    (!fItem || (m.item || '').toLowerCase().includes(fItem)) &&
    (!fDate || (m.date || '').toLowerCase().includes(fDate)) &&
    (!fDetails || (m.details || '').toLowerCase().includes(fDetails)) &&
    matchesMultiSelectFilter(apaState.minSelectedStatuses, m.status)
  ).sort((a, b) => {
    const pA = pinnedRank[(a.item || '').trim().toLowerCase()] || 99;
    const pB = pinnedRank[(b.item || '').trim().toLowerCase()] || 99;
    if (pA !== pB) return pA - pB;
    const stA = (a.status || '').trim().toLowerCase(), stB = (b.status || '').trim().toLowerCase();
    const rDiff = (statusRank[stA] || 99) - (statusRank[stB] || 99);
    if (rDiff !== 0) return rDiff;
    if (stA === 'done') {
      const cmp = (b.date || '').localeCompare(a.date || '');
      if (cmp !== 0) return cmp;
    }
    return (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0);
  });

  if ($('apaMinutesCountBadge')) $('apaMinutesCountBadge').textContent = `${filtered.length} of ${apaState.minutes.length} items`;

  const pageSlice = getApaPaginatedSlice('minutes', filtered);
  renderApaPaginationBar('minutes', filtered.length, pageSlice);

  const isAdmin = apaState.role === 'admin';
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${isAdmin ? 6 : 5}" class="empty-state-row text-sm">No matching meeting minutes found.</td></tr>`;
    return;
  }

  tbody.innerHTML = pageSlice.items.map(m => {
    const rawIdx = indexMap.get(m);
    const st = (m.status || '').trim();
    const stClass = st.toLowerCase() === 'in progress' ? 'status-in-progress' : 'status-plain';
    const rawLink = (m.link || '').trim();
    const linkCell = /^https?:\/\//i.test(rawLink)
      ? `<td class="text-center text-sm"><a href="${escapeHtmlAttr(rawLink)}" target="_blank" rel="noopener noreferrer" title="${escapeHtmlAttr(rawLink)}" style="text-decoration:none; font-size:1rem;">🔗</a></td>`
      : '<td class="text-center text-sm text-muted">-</td>';
    const detailsCell = isAdmin
      ? `<td class="text-left text-sm col-min-details-edit"><textarea class="apa-inline-details" rows="1" spellcheck="false" data-idx="${rawIdx}" data-id="${escapeHtmlAttr(m.id)}" title="Click to edit directly (Auto-saves on blur or Ctrl+Enter)">${escapeHtml(m.details)}</textarea><span class="apa-inline-save-badge" id="minSaveBadge_${rawIdx}"></span></td>`
      : `<td class="text-left text-sm">${escapeHtml(m.details)}</td>`;
    const actionCell = isAdmin
      ? `<td class="text-center admin-only" style="white-space:nowrap !important;"><button type="button" class="btn-row-action btn-edit" title="Edit Item / Status" data-action="edit-minute" data-idx="${rawIdx}">✏️</button><button type="button" class="btn-row-action btn-del" title="Delete" data-action="delete-minute" data-idx="${rawIdx}">🗑️</button></td>`
      : '';
    return `<tr><td class="text-left text-sm col-min-item">${escapeHtml(m.item)}</td>${linkCell}${detailsCell}<td class="text-center text-sm">${escapeHtml(st === 'Done' ? (m.date || '') : '')}</td><td class="text-center text-sm"><span class="${stClass}">${escapeHtml(st)}</span></td>${actionCell}</tr>`;
  }).join('');

  if (isAdmin) requestAnimationFrame(resizeAllInlineMinuteTextareas);
}

function autoResizeInlineTextarea(el) {
  if (!el) return;
  el.style.height = '0px';
  el.style.height = `${el.scrollHeight}px`;
}

function resizeAllInlineMinuteTextareas() {
  const els = Array.from(document.querySelectorAll('#apaMinutesTableBody .apa-inline-details'));
  if (!els.length) return;
  els.forEach(el => { el.style.height = '0px'; });
  const heights = els.map(el => el.scrollHeight);
  els.forEach((el, i) => { el.style.height = `${heights[i]}px`; });
}

function handleInlineDetailsKeydown(ev, el) {
  if ((ev.ctrlKey || ev.metaKey) && ev.key === 'Enter') { ev.preventDefault(); el.blur(); }
}

async function saveInlineMinuteDetails(el) {
  if (apaState.role !== 'admin' || !el) return;
  const idx = parseInt(el.getAttribute('data-idx'), 10);
  const rec = !isNaN(idx) ? apaState.minutes[idx] : apaState.minutes.find(m => m.id === el.getAttribute('data-id'));
  if (!rec) return;

  const newDetails = el.value.trim();
  if (newDetails === (rec.details || '').trim()) return;

  const badge = $(`minSaveBadge_${idx}`);
  if (badge) badge.textContent = 'Saving...';
  el.disabled = true;

  try {
    await sbRestFetch(`apa_minutes?id=eq.${encodeURIComponent(rec.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ details: newDetails })
    });
    rec.details = newDetails;
    el.value = newDetails;
    autoResizeInlineTextarea(el);
    if (badge) badge.textContent = '✓ Saved';
  } catch (err) {
    el.value = rec.details || '';
    autoResizeInlineTextarea(el);
    if (badge) badge.textContent = '';
    alert(err.message || 'Error while saving details.');
  } finally {
    el.disabled = false;
  }
}

function onApaMinutesFilterChange() { debounceTabFilter('minutes', renderApaMinutesTable); }

function resetApaMinutesFilters() {
  clearTimeout(filterTimers.minutes);
  ['filterMinItem', 'filterMinDate', 'filterMinDetails'].forEach(id => { if ($(id)) $(id).value = ''; });
  apaState.minSelectedStatuses.clear();
  apaState.pagination.minutes.page = 1;
  if ($('apaMinStatusMsText')) $('apaMinStatusMsText').textContent = 'All';
  renderApaMinutesTable();
}

function onApaMinuteStatusChange(statusVal) {
  const dateInput = $('apaMinuteDateInput');
  if (!dateInput) return;
  if (statusVal === 'Done') {
    dateInput.disabled = false;
    if (!dateInput.value) dateInput.value = getTodayKst();
  } else {
    dateInput.value = '';
    dateInput.disabled = true;
  }
}

function populateMinuteStatusOptions(selectedValue = '') {
  const sel = $('apaMinuteStatusInput');
  if (!sel) return '';
  const options = buildOrderedOptions(DROPDOWN_OPTIONS.minuteStatuses, apaState.minutes, 'status', selectedValue);
  const target = selectedValue || options[0] || '';
  sel.innerHTML = options
    .map(st => `<option value="${escapeHtmlAttr(st)}" ${st === target ? 'selected' : ''}>${escapeHtml(st)}</option>`)
    .join('');
  return target;
}

function openApaMinuteModal(editId = '', recObj = null) {
  if (apaState.role !== 'admin') return;
  $('apaMinuteModalErr').style.display = 'none';
  const rec = recObj || (editId ? apaState.minutes.find(m => String(m.id).trim() === String(editId).trim()) : null);
  $('apaMinuteEditId').value = rec ? rec.id : '';

  const st = populateMinuteStatusOptions(rec ? (rec.status || '') : '');
  $('apaMinuteModalTitle').textContent = rec ? '✏️ Edit Meeting Item' : '+ Add Meeting Item';
  $('apaMinuteItemInput').value = rec ? (rec.item || '') : '';
  $('apaMinuteDateInput').value = rec && st === 'Done' ? (rec.date || '') : '';
  $('apaMinuteLinkInput').value = rec ? (rec.link || '') : '';
  onApaMinuteStatusChange(st);
  $('apaMinuteModal').style.display = 'flex';
}

function closeApaMinuteModal() { if ($('apaMinuteModal')) $('apaMinuteModal').style.display = 'none'; }

async function submitApaMinuteForm() {
  if (apaState.role !== 'admin') return;
  const editId = $('apaMinuteEditId').value.trim();
  const item = $('apaMinuteItemInput').value.trim();
  const status = $('apaMinuteStatusInput').value.trim();
  const date = status === 'Done' ? ($('apaMinuteDateInput').value.trim() || getTodayKst()) : '';
  const link = ($('apaMinuteLinkInput')?.value || '').trim();
  const existing = editId ? apaState.minutes.find(m => String(m.id).trim() === editId) : null;
  const errEl = $('apaMinuteModalErr'), btn = $('btnSaveApaMinute');

  if (!item) { errEl.textContent = 'Item / Agenda title is required.'; errEl.style.display = 'block'; return; }

  errEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    if (editId) {
      await sbRestFetch(`apa_minutes?id=eq.${encodeURIComponent(editId)}`, {
        method: 'PATCH',
        body: JSON.stringify({ item, status, date, link })
      });
      const idx = apaState.minutes.findIndex(m => String(m.id).trim() === editId);
      if (idx >= 0) {
        apaState.minutes[idx] = { ...apaState.minutes[idx], item, status, date, link };
      }
    } else {
      const newId = `MIN-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const record = { id: newId, item, status, date, link, details: existing ? (existing.details || '') : '' };
      await sbRestFetch('apa_minutes', {
        method: 'POST',
        body: JSON.stringify(record)
      });
      apaState.minutes.unshift(record);
    }

    renderApaMinutesTable();
    closeApaMinuteModal();
  } catch (err) {
    errEl.textContent = err.message || 'Error while saving.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

function openApaDeleteModal({ title, message, targetText, onConfirm }) {
  const modal = $('apaDeleteConfirmModal');
  if (!modal) return;
  $('apaDeleteModalTitle').textContent = title || '🗑️ Confirm Deletion';
  $('apaDeleteModalMsg').textContent = message || 'Are you sure you want to delete this item?';
  $('apaDeleteTargetBox').textContent = targetText || '';
  $('btnConfirmApaDelete').disabled = false;
  $('btnConfirmApaDelete').textContent = 'Delete';
  $('btnCancelApaDelete').disabled = false;
  pendingApaDeleteCallback = onConfirm;
  modal.style.display = 'flex';
}

function closeApaDeleteModal() {
  if ($('apaDeleteConfirmModal')) $('apaDeleteConfirmModal').style.display = 'none';
  pendingApaDeleteCallback = null;
}

async function executeApaConfirmedDelete() {
  if (typeof pendingApaDeleteCallback !== 'function') return;
  const cBtn = $('btnConfirmApaDelete'), xBtn = $('btnCancelApaDelete');
  cBtn.disabled = true;
  cBtn.textContent = 'Deleting...';
  xBtn.disabled = true;

  try {
    await pendingApaDeleteCallback();
    closeApaDeleteModal();
  } catch (err) {
    alert(err.message || 'Error during deletion.');
    cBtn.disabled = false;
    cBtn.textContent = 'Delete';
    xBtn.disabled = false;
  }
}

function deleteApaMinute(id) {
  if (apaState.role !== 'admin' || !id) return;
  const t = apaState.minutes.find(m => m.id === id);
  openApaDeleteModal({
    title: '🗑️ Delete Meeting Item',
    message: 'Are you sure you want to delete this meeting item?',
    targetText: t ? t.item : id,
    onConfirm: async () => {
      await sbRestFetch(`apa_minutes?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      apaState.minutes = apaState.minutes.filter(m => m.id !== id);
      renderApaMinutesTable();
    }
  });
}

// =========================================================================
// 6-B. GREENCHECK TABLE, STATUS CARDS, EMAIL COPY & ADMIN CRUD
// =========================================================================
function matchesMultiSelectFilter(selectedSet, rawValue) {
  if (selectedSet.size === 0) return true;
  const val = (rawValue || '').trim();
  return val ? selectedSet.has(val) : selectedSet.has('(blank)');
}

function renderApaGreenCheckStatusCards() {
  const bar = $('apaGcStatusCardsBar');
  if (!bar) return;

  const counts = {};
  apaState.greencheck.forEach(g => {
    const st = (g.status || '').trim() || '(blank)';
    counts[st] = (counts[st] || 0) + 1;
  });

  const order = DROPDOWN_OPTIONS.gcStatuses || [];
  const keys = Object.keys(counts).sort((a, b) => {
    const iA = order.indexOf(a), iB = order.indexOf(b);
    if (iA !== -1 && iB !== -1) return iA - iB;
    if (iA !== -1) return -1;
    if (iB !== -1) return 1;
    return a.localeCompare(b);
  });

  bar.innerHTML = keys.map(st => `<button type="button" class="apa-status-chip ${apaState.gcSelectedStatuses.has(st) ? 'active' : ''}" onclick="toggleApaGcStatusCard('${escapeHtmlAttr(st)}')"><span>${escapeHtml(st)}</span><span class="apa-status-chip-count">(${counts[st]})</span></button>`).join('');
  requestAnimationFrame(() => alignStatusCardsBar('apaGcStatusCardsBar'));
}

function toggleApaGcStatusCard(statusVal) {
  if (apaState.gcSelectedStatuses.has(statusVal)) apaState.gcSelectedStatuses.delete(statusVal);
  else apaState.gcSelectedStatuses.add(statusVal);
  apaState.pagination.greencheck.page = 1;
  updateApaDropdownButtonText('gcStatus');
  renderApaGreenCheckTable();
}

function getFilteredSortedGreenCheck(indexMap = null) {
  const fSubMenu = ($('filterGcSubMenu')?.value || '').trim().toLowerCase();
  const fSection = ($('filterGcSection')?.value || '').trim().toLowerCase();
  const fFindings = ($('filterGcFindings')?.value || '').trim().toLowerCase();
  const fDelivered = ($('filterGcDelivered')?.value || '').trim().toLowerCase();
  const fFeedbackDate = ($('filterGcFeedbackDate')?.value || '').trim().toLowerCase();

  return apaState.greencheck.filter(g =>
    matchesMultiSelectFilter(apaState.gcSelectedMainMenus, g.mainMenu) &&
    (!fSubMenu || (g.subMenu || '').toLowerCase().includes(fSubMenu)) &&
    (!fSection || (g.section || '').toLowerCase().includes(fSection)) &&
    matchesMultiSelectFilter(apaState.gcSelectedRegulations, g.regulation) &&
    matchesMultiSelectFilter(apaState.gcSelectedStatuses, g.status) &&
    (!fFindings || (g.findings || '').toLowerCase().includes(fFindings)) &&
    (!fDelivered || (g.delivered || '').toLowerCase().includes(fDelivered)) &&
    (!fFeedbackDate || (g.feedbackDate || '').toLowerCase().includes(fFeedbackDate))
  ).sort((a, b) => {
    const aEmpty = !(a.delivered || '').trim();
    const bEmpty = !(b.delivered || '').trim();
    if (aEmpty !== bEmpty) return aEmpty ? -1 : 1;
    if (aEmpty && bEmpty) {
      return indexMap ? (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0) : 0;
    }
    return (b.delivered || '').localeCompare(a.delivered || '') ||
      (b.feedbackDate || '').localeCompare(a.feedbackDate || '') ||
      (indexMap ? (indexMap.get(a) ?? 0) - (indexMap.get(b) ?? 0) : 0);
  });
}

async function copyGreenCheckForEmail() {
  if (apaState.role !== 'admin') return;
  const indexMap = new Map(apaState.greencheck.map((g, i) => [g, i]));
  const items = getFilteredSortedGreenCheck(indexMap);
  if (!items.length) return alert('No matching GreenCheck records to copy.');

  const baseFont = 'font-family:Pretendard,Calibri,Arial,sans-serif;';
  const thBase = `border:1px solid #94a3b8; background-color:#f1f5f9; padding:7px 8px; ${baseFont} font-size:10pt; font-weight:bold; text-align:center; vertical-align:middle; color:#0f172a;`;
  const tdBase = `border:1px solid #cbd5e1; padding:6px 8px; ${baseFont} font-size:10pt; font-weight:normal; vertical-align:top; color:#1e293b;`;
  const tdMenu = `${tdBase} word-break:break-word;`;
  const tdFindings = `${tdBase} word-break:break-word; line-height:1.48;`;
  const tdCompact = `${tdBase} text-align:center; white-space:nowrap;`;
  const headers = ['Main menu', 'Sub-menu', 'Section', 'Regulation', 'Findings & Feedback', 'Delivered', 'Status', 'Feedback'];

  const headerHtml = `<tr>${headers.map((h, i) => {
    const extra = i < 4 ? 'width:110px; word-break:break-word;' : (i === 4 ? 'width:380px;' : 'white-space:nowrap;');
    return `<th style="${thBase} ${extra}">${escapeHtml(h)}</th>`;
  }).join('')}</tr>`;
  const rowsHtml = items.map(g => {
    const st = (g.status || '').trim();
    const stColor = st.toLowerCase() === 'in progress' ? '#16a34a' : '#1e293b';
    const findingsHtml = escapeHtml((g.findings || '').trim())
      .replace(/\[APA Feedback\]/gi, '<span style="color:#0284c7;">[APA Feedback]</span>')
      .replace(/\r?\n/g, '<br>');
    return `<tr><td style="${tdMenu}">${escapeHtml(g.mainMenu)}</td><td style="${tdMenu}">${escapeHtml(g.subMenu)}</td><td style="${tdMenu}">${escapeHtml(g.section)}</td><td style="${tdMenu}">${escapeHtml(g.regulation)}</td><td style="${tdFindings}">${findingsHtml}</td><td style="${tdCompact}">${escapeHtml(g.delivered)}</td><td style="${tdCompact} color:${stColor};">${escapeHtml(st)}</td><td style="${tdCompact}">${escapeHtml(g.feedbackDate)}</td></tr>`;
  }).join('');

  const htmlPayload = `<!DOCTYPE html><html><head><meta charset="utf-8"></head><body style="${baseFont} font-size:10pt; color:#1e293b;"><table border="1" cellspacing="0" cellpadding="0" style="border-collapse:collapse;">${headerHtml}${rowsHtml}</table></body></html>`;
  const plainPayload = [
    headers.join('\t'),
    ...items.map(g => [g.mainMenu, g.subMenu, g.section, g.regulation, (g.findings || '').trim().replace(/\r?\n/g, ' / '), g.delivered, g.status, g.feedbackDate].map(v => v || '').join('\t'))
  ].join('\n');

  await copyRichClipboard(htmlPayload, plainPayload, 'btnCopyGreenCheck', '✓ Copied!');
}

function renderApaGreenCheckTable() {
  const tbody = $('apaGreenCheckTableBody');
  if (!tbody) return;
  renderApaGreenCheckStatusCards();

  const indexMap = new Map(apaState.greencheck.map((g, i) => [g, i]));
  const filtered = getFilteredSortedGreenCheck(indexMap);
  if ($('apaGreenCheckCountBadge')) $('apaGreenCheckCountBadge').textContent = `${filtered.length} of ${apaState.greencheck.length} items`;

  const pageSlice = getApaPaginatedSlice('greencheck', filtered);
  renderApaPaginationBar('greencheck', filtered.length, pageSlice);

  const isAdmin = apaState.role === 'admin';
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${isAdmin ? 9 : 8}" class="empty-state-row text-sm">No matching GreenCheck records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = pageSlice.items.map(g => {
    const rawIdx = indexMap.get(g);
    const st = (g.status || '').trim();
    const stClass = st.toLowerCase() === 'in progress' ? 'status-in-progress' : 'status-plain';
    const formatted = formatGreenCheckFindingsHtml(g.findings);
    const findingsCell = isAdmin
      ? `<td class="text-left text-sm col-gc-findings-edit"><div class="apa-gc-findings-display" data-idx="${rawIdx}" data-id="${escapeHtmlAttr(g.id)}" title="Click to edit">${formatted}</div><span class="apa-inline-save-badge" id="gcSaveBadge_${rawIdx}"></span></td>`
      : `<td class="text-left text-sm"><div class="apa-gc-findings-display">${formatted}</div></td>`;
    const idAttr = escapeHtmlAttr(g.id);
    const deliveredCell = isAdmin
      ? `<td class="text-center text-sm col-gc-compact"><span class="apa-gc-inline-cell" data-idx="${rawIdx}" data-id="${idAttr}" data-field="delivered" title="Click to edit">${escapeHtml(g.delivered)}</span></td>`
      : `<td class="text-center text-sm col-gc-compact">${escapeHtml(g.delivered)}</td>`;
    const statusCell = isAdmin
      ? `<td class="text-center text-sm col-gc-compact"><span class="apa-gc-inline-cell ${stClass}" data-idx="${rawIdx}" data-id="${idAttr}" data-field="status" title="Click to edit">${escapeHtml(st)}</span></td>`
      : `<td class="text-center text-sm col-gc-compact"><span class="${stClass}">${escapeHtml(st)}</span></td>`;
    const feedbackCell = isAdmin
      ? `<td class="text-center text-sm col-gc-compact"><span class="apa-gc-inline-cell" data-idx="${rawIdx}" data-id="${idAttr}" data-field="feedbackDate" title="Click to edit">${escapeHtml(g.feedbackDate)}</span></td>`
      : `<td class="text-center text-sm col-gc-compact">${escapeHtml(g.feedbackDate)}</td>`;
    const actionCell = isAdmin
      ? `<td class="text-center admin-only" style="white-space:nowrap !important;"><button type="button" class="btn-row-action btn-edit" title="Edit Metadata" data-action="edit-gc" data-idx="${rawIdx}">✏️</button><button type="button" class="btn-row-action btn-del" title="Delete" data-action="delete-gc" data-idx="${rawIdx}">🗑️</button></td>`
      : '';
    return `<tr><td class="text-left text-sm col-gc-compact">${escapeHtml(g.mainMenu)}</td><td class="text-left text-sm col-gc-compact">${escapeHtml(g.subMenu)}</td><td class="text-left text-sm col-gc-compact">${escapeHtml(g.section)}</td><td class="text-left text-sm col-gc-compact">${escapeHtml(g.regulation)}</td>${findingsCell}${deliveredCell}${statusCell}${feedbackCell}${actionCell}</tr>`;
  }).join('');
}

const GC_INLINE_DB_COL = {
  delivered: 'delivered',
  status: 'status',
  feedbackDate: 'feedback_date'
};

function activateGreenCheckInlineControl(cellEl) {
  if (!cellEl || apaState.role !== 'admin') return;
  const idx = parseInt(cellEl.getAttribute('data-idx'), 10);
  const field = cellEl.getAttribute('data-field');
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === cellEl.getAttribute('data-id'));
  if (!rec || !GC_INLINE_DB_COL[field]) return;

  let ctrl;
  if (field === 'status') {
    ctrl = document.createElement('select');
    ctrl.className = 'apa-gc-inline-control';
    const options = buildOrderedOptions(DROPDOWN_OPTIONS.gcStatuses, apaState.greencheck, 'status', rec.status || '');
    const target = (rec.status || '').trim() || options[0] || '';
    ctrl.innerHTML = options
      .map(st => `<option value="${escapeHtmlAttr(st)}" ${st === target ? 'selected' : ''}>${escapeHtml(st)}</option>`)
      .join('');
  } else {
    ctrl = document.createElement('input');
    ctrl.type = 'date';
    ctrl.className = 'apa-gc-inline-control';
    ctrl.value = (rec[field] || '').trim();
  }

  ctrl.dataset.idx = String(idx);
  ctrl.dataset.id = rec.id;
  ctrl.dataset.field = field;
  cellEl.replaceWith(ctrl);
  ctrl.focus();
  if (ctrl.tagName === 'INPUT' && typeof ctrl.showPicker === 'function') {
    try { ctrl.showPicker(); } catch {}
  }
}

function restoreGreenCheckInlineControl(ctrl, rec, idx, field) {
  if (!ctrl?.parentNode) return;
  const span = document.createElement('span');
  const val = (rec[field] || '').trim();
  const stClass = field === 'status' ? (val.toLowerCase() === 'in progress' ? ' status-in-progress' : ' status-plain') : '';
  span.className = `apa-gc-inline-cell${stClass}`;
  span.dataset.idx = String(idx);
  span.dataset.id = rec.id;
  span.dataset.field = field;
  span.title = 'Click to edit';
  span.textContent = val;
  ctrl.replaceWith(span);
}

function cancelGreenCheckInlineControl(ctrl) {
  if (!ctrl || ctrl.dataset.done === '1') return;
  ctrl.dataset.done = '1';
  const idx = parseInt(ctrl.getAttribute('data-idx'), 10);
  const field = ctrl.getAttribute('data-field');
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === ctrl.getAttribute('data-id'));
  if (rec && field) restoreGreenCheckInlineControl(ctrl, rec, idx, field);
}

async function saveInlineGreenCheckControl(ctrl) {
  if (apaState.role !== 'admin' || !ctrl || ctrl.dataset.done === '1') return;
  ctrl.dataset.done = '1';

  const idx = parseInt(ctrl.getAttribute('data-idx'), 10);
  const field = ctrl.getAttribute('data-field');
  const dbCol = GC_INLINE_DB_COL[field];
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === ctrl.getAttribute('data-id'));
  if (!rec || !dbCol) return;

  const newVal = ctrl.value.trim();
  const oldVal = (rec[field] || '').trim();
  if (newVal === oldVal) {
    restoreGreenCheckInlineControl(ctrl, rec, idx, field);
    return;
  }

  ctrl.disabled = true;
  const payload = { [dbCol]: newVal };
  const autoDeliveredDate = (field === 'status' && newVal === 'Delivered') ? getTodayKst() : null;
  if (autoDeliveredDate) payload.delivered = autoDeliveredDate;

  try {
    await sbRestFetch(`apa_greencheck?id=eq.${encodeURIComponent(rec.id)}`, {
      method: 'PATCH',
      body: JSON.stringify(payload)
    });
    rec[field] = newVal;
    if (autoDeliveredDate) rec.delivered = autoDeliveredDate;
    renderApaGreenCheckTable();
  } catch (err) {
    restoreGreenCheckInlineControl(ctrl, rec, idx, field);
    alert(err.message || 'Error while saving.');
  }
}

function formatGreenCheckFindingsHtml(rawText) {
  return escapeHtml((rawText || '').trim()).replace(/\[APA Feedback\]/gi, '<span class="apa-feedback-tag">[APA Feedback]</span>');
}

function activateGreenCheckInlineEditor(displayEl) {
  if (!displayEl || apaState.role !== 'admin') return;
  const idx = parseInt(displayEl.getAttribute('data-idx'), 10);
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === displayEl.getAttribute('data-id'));
  if (!rec) return;

  if ($(`gcSaveBadge_${idx}`)) $(`gcSaveBadge_${idx}`).textContent = '';
  const ta = document.createElement('textarea');
  ta.className = 'apa-inline-details apa-inline-gc-findings';
  ta.rows = 1;
  ta.spellcheck = false;
  ta.dataset.idx = String(idx);
  ta.dataset.id = rec.id;
  ta.title = 'Auto-saves on blur or Ctrl+Enter (Esc to cancel)';
  ta.value = (rec.findings || '').trim();

  displayEl.replaceWith(ta);
  autoResizeInlineTextarea(ta);
  ta.focus();
  ta.setSelectionRange(ta.value.length, ta.value.length);
}

function restoreGreenCheckDisplayView(ta, rec, idx, badgeText = '') {
  if (!ta?.parentNode) return;
  const div = document.createElement('div');
  div.className = 'apa-gc-findings-display';
  div.dataset.idx = String(idx);
  div.dataset.id = rec.id;
  div.title = 'Click to edit';
  div.innerHTML = formatGreenCheckFindingsHtml(rec.findings);
  ta.replaceWith(div);
  if ($(`gcSaveBadge_${idx}`)) $(`gcSaveBadge_${idx}`).textContent = badgeText;
}

function cancelGreenCheckInlineEdit(ta) {
  const idx = parseInt(ta.getAttribute('data-idx'), 10);
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === ta.getAttribute('data-id'));
  if (rec) restoreGreenCheckDisplayView(ta, rec, idx, '');
}

async function saveInlineGreenCheckFindings(el) {
  if (apaState.role !== 'admin' || !el || el.dataset.saving === '1') return;
  const idx = parseInt(el.getAttribute('data-idx'), 10);
  const rec = !isNaN(idx) ? apaState.greencheck[idx] : apaState.greencheck.find(g => g.id === el.getAttribute('data-id'));
  if (!rec) return;

  const newFindings = el.value.trim();
  if (newFindings === (rec.findings || '').trim()) return restoreGreenCheckDisplayView(el, rec, idx, '');

  el.dataset.saving = '1';
  if ($(`gcSaveBadge_${idx}`)) $(`gcSaveBadge_${idx}`).textContent = 'Saving...';
  el.disabled = true;

  try {
    await sbRestFetch(`apa_greencheck?id=eq.${encodeURIComponent(rec.id)}`, {
      method: 'PATCH',
      body: JSON.stringify({ findings: newFindings })
    });
    rec.findings = newFindings;
    restoreGreenCheckDisplayView(el, rec, idx, '✓ Saved');
  } catch (err) {
    restoreGreenCheckDisplayView(el, rec, idx, '');
    alert(err.message || 'Error while saving Findings & Feedback.');
  }
}

function onApaGreenCheckFilterChange() { debounceTabFilter('greencheck', renderApaGreenCheckTable); }

function resetApaGreenCheckFilters() {
  clearTimeout(filterTimers.greencheck);
  ['filterGcSubMenu', 'filterGcSection', 'filterGcFindings', 'filterGcDelivered', 'filterGcFeedbackDate'].forEach(id => { if ($(id)) $(id).value = ''; });
  [apaState.gcSelectedMainMenus, apaState.gcSelectedRegulations, apaState.gcSelectedStatuses].forEach(s => s.clear());
  apaState.pagination.greencheck.page = 1;
  ['apaGcMainMenuMsText', 'apaGcRegulationMsText', 'apaGcStatusMsText'].forEach(id => { if ($(id)) $(id).textContent = 'All'; });
  renderApaGreenCheckTable();
}

function populateGreenCheckDatalists() {
  [
    ['apaGcMainMenuList', 'mainMenu'], ['apaGcSubMenuList', 'subMenu'],
    ['apaGcSectionList', 'section'], ['apaGcRegulationList', 'regulation']
  ].forEach(([listId, key]) => {
    const dl = $(listId);
    if (!dl) return;
    const vals = Array.from(new Set(apaState.greencheck.map(g => (g[key] || '').trim()).filter(Boolean))).sort((a, b) => a.localeCompare(b));
    dl.innerHTML = vals.map(v => `<option value="${escapeHtmlAttr(v)}"></option>`).join('');
  });
}

function openApaGreenCheckModal(editId = '', recObj = null) {
  if (apaState.role !== 'admin') return;
  $('apaGcModalErr').style.display = 'none';
  populateGreenCheckDatalists();

  const rec = recObj || (editId ? apaState.greencheck.find(g => String(g.id).trim() === String(editId).trim()) : null);
  $('apaGcEditId').value = rec ? rec.id : '';
  $('apaGcModalTitle').textContent = rec ? '✏️ Edit GreenCheck Item' : '+ Add GreenCheck Item';
  $('apaGcMainMenuInput').value = rec ? (rec.mainMenu || '') : '';
  $('apaGcSubMenuInput').value = rec ? (rec.subMenu || '') : '';
  $('apaGcSectionInput').value = rec ? (rec.section || '') : '';
  $('apaGcRegulationInput').value = rec ? (rec.regulation || '') : '';
  $('apaGreenCheckModal').style.display = 'flex';
}

function closeApaGreenCheckModal() { if ($('apaGreenCheckModal')) $('apaGreenCheckModal').style.display = 'none'; }

async function submitApaGreenCheckForm() {
  if (apaState.role !== 'admin') return;
  const editId = $('apaGcEditId').value.trim();
  const mainMenu = $('apaGcMainMenuInput').value.trim();
  const subMenu = $('apaGcSubMenuInput').value.trim();
  const section = $('apaGcSectionInput').value.trim();
  const regulation = $('apaGcRegulationInput').value.trim();
  const errEl = $('apaGcModalErr'), btn = $('btnSaveApaGc');

  if (!mainMenu) { errEl.textContent = 'Main menu is required.'; errEl.style.display = 'block'; return; }

  errEl.style.display = 'none';
  btn.disabled = true;
  btn.textContent = 'Saving...';

  try {
    if (editId) {
      await sbRestFetch(`apa_greencheck?id=eq.${encodeURIComponent(editId)}`, {
        method: 'PATCH',
        body: JSON.stringify({
          main_menu: mainMenu,
          sub_menu: subMenu,
          section,
          regulation
        })
      });

      const idx = apaState.greencheck.findIndex(g => String(g.id).trim() === editId);
      if (idx >= 0) {
        apaState.greencheck[idx] = {
          ...apaState.greencheck[idx],
          mainMenu, subMenu, section, regulation
        };
      }
    } else {
      const newId = `GC-${Date.now()}-${Math.floor(1000 + Math.random() * 9000)}`;
      const delivered = '';
      const status = 'In progress';

      await sbRestFetch('apa_greencheck', {
        method: 'POST',
        body: JSON.stringify({
          id: newId,
          main_menu: mainMenu,
          sub_menu: subMenu,
          section,
          regulation,
          findings: '',
          delivered,
          status,
          feedback_date: ''
        })
      });

      apaState.greencheck.unshift({
        id: newId, mainMenu, subMenu, section, regulation,
        findings: '', delivered, status, feedbackDate: ''
      });
    }

    populateGreenCheckDatalists();
    renderApaGreenCheckTable();
    closeApaGreenCheckModal();
  } catch (err) {
    errEl.textContent = err.message || 'Error while saving.';
    errEl.style.display = 'block';
  } finally {
    btn.disabled = false;
    btn.textContent = 'Save';
  }
}

function deleteApaGreenCheck(id) {
  if (apaState.role !== 'admin' || !id) return;
  const t = apaState.greencheck.find(g => g.id === id);
  openApaDeleteModal({
    title: '🗑️ Delete GreenCheck Item',
    message: 'Are you sure you want to delete this GreenCheck record?',
    targetText: t ? `${t.mainMenu}${t.subMenu ? ' > ' + t.subMenu : ''}${t.section ? ' (' + t.section + ')' : ''}${t.regulation ? ' [' + t.regulation + ']' : ''}` : id,
    onConfirm: async () => {
      await sbRestFetch(`apa_greencheck?id=eq.${encodeURIComponent(id)}`, { method: 'DELETE' });
      apaState.greencheck = apaState.greencheck.filter(g => g.id !== id);
      populateGreenCheckDatalists();
      renderApaGreenCheckTable();
    }
  });
}

// =========================================================================
// 7. DYNAMIC MULTI-SELECT DROPDOWNS & UNIFIED PAGINATION
// =========================================================================
const DROPDOWN_DEFS = {
  logCat:       ['apaLogCat',       'logSelectedCategories', 'logs',       'category',   'log',        renderApaLogTable],
  minStatus:    ['apaMinStatus',    'minSelectedStatuses',   'minutes',    'status',     'minutes',    renderApaMinutesTable],
  gcMainMenu:   ['apaGcMainMenu',   'gcSelectedMainMenus',   'greencheck', 'mainMenu',   'greencheck', renderApaGreenCheckTable],
  gcRegulation: ['apaGcRegulation', 'gcSelectedRegulations', 'greencheck', 'regulation', 'greencheck', renderApaGreenCheckTable],
  gcStatus:     ['apaGcStatus',     'gcSelectedStatuses',    'greencheck', 'status',     'greencheck', renderApaGreenCheckTable]
};

function getApaDropdownConfig(type) {
  const def = DROPDOWN_DEFS[type];
  if (!def) return null;
  const [prefix, setKey, listKey, fieldKey, tabKey, renderFn] = def;
  return {
    ddId: `${prefix}MsDropdown`, btnId: `${prefix}MsBtn`, txtId: `${prefix}MsText`,
    selectedSet: apaState[setKey], sourceList: apaState[listKey], fieldKey, tabKey, renderFn
  };
}

function toggleApaDropdown(type) {
  const cfg = getApaDropdownConfig(type);
  const dd = cfg && $(cfg.ddId), btn = cfg && $(cfg.btnId);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  closeAllApaDropdowns();
  if (isShowing) return;

  populateApaDropdown(type);
  if (dd.parentElement !== document.body) document.body.appendChild(dd);
  const r = btn.getBoundingClientRect();
  dd.style.top = `${r.bottom + 4}px`;
  dd.style.bottom = 'auto';
  dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 240))}px`;
  dd.classList.add('show');
}

function populateApaDropdown(type) {
  const cfg = getApaDropdownConfig(type);
  if (!cfg) return;
  const { selectedSet, sourceList, fieldKey } = cfg;
  const uniqueSet = new Set();
  let hasBlank = false;

  sourceList.forEach(item => {
    const val = (item[fieldKey] || '').trim();
    if (!val) hasBlank = true;
    else uniqueSet.add(val);
  });

  const sorted = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b));
  if (hasBlank) sorted.unshift('(blank)');

  $(cfg.ddId).innerHTML = `<label class="multiselect-item"><input type="checkbox" data-dd-type="${type}" data-dd-role="select-all" ${selectedSet.size === 0 ? 'checked' : ''}><span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    sorted.map(val => `<label class="multiselect-item"><input type="checkbox" data-dd-type="${type}" data-dd-role="option" value="${escapeHtmlAttr(val)}" ${selectedSet.has(val) ? 'checked' : ''}><span>${val === '(blank)' ? '<span style="color:#888888;">(blank)</span>' : escapeHtml(val)}</span></label>`).join('');
}

function selectAllApaDropdown(type) {
  const cfg = getApaDropdownConfig(type);
  if (!cfg) return;
  cfg.selectedSet.clear();
  apaState.pagination[cfg.tabKey].page = 1;
  updateApaDropdownButtonText(type);
  populateApaDropdown(type);
  cfg.renderFn();
}

function toggleApaDropdownOption(type, chk) {
  const cfg = getApaDropdownConfig(type);
  if (!cfg) return;
  if (chk.checked) cfg.selectedSet.add(chk.value);
  else cfg.selectedSet.delete(chk.value);
  apaState.pagination[cfg.tabKey].page = 1;
  updateApaDropdownButtonText(type);
  populateApaDropdown(type);
  cfg.renderFn();
}

function updateApaDropdownButtonText(type) {
  const cfg = getApaDropdownConfig(type);
  const txtEl = cfg && $(cfg.txtId);
  if (txtEl) txtEl.textContent = cfg.selectedSet.size === 0 ? 'All' : `${cfg.selectedSet.size} selected`;
}

function getApaPaginatedSlice(tabKey, list) {
  const state = apaState.pagination[tabKey];
  const total = list.length;
  const isAll = state.pageSize === 'all';
  const size = isAll ? Math.max(1, total) : (Number(state.pageSize) || 50);
  const totalPages = total === 0 || isAll ? 1 : Math.ceil(total / size);

  state.page = Math.max(1, Math.min(state.page, totalPages));
  if (total === 0) return { items: [], startIdx: 0, endIdx: 0, page: 1, totalPages: 1 };
  if (isAll) return { items: list, startIdx: 1, endIdx: total, page: 1, totalPages: 1 };

  const startZero = (state.page - 1) * size;
  const endZero = Math.min(startZero + size, total);
  return { items: list.slice(startZero, endZero), startIdx: startZero + 1, endIdx: endZero, page: state.page, totalPages };
}

function renderApaPaginationBar(tabKey, totalCount, sliceInfo) {
  const barId = { log: 'apaLogPaginationBar', minutes: 'apaMinutesPaginationBar', greencheck: 'apaGreenCheckPaginationBar' }[tabKey];
  const bar = $(barId);
  if (!bar) return;

  const curSize = String(apaState.pagination[tabKey].pageSize);
  const { startIdx, endIdx, page, totalPages } = sliceInfo;
  const infoText = totalCount === 0 ? 'Showing 0 items' : `Showing <strong>${startIdx}–${endIdx}</strong> of <strong>${totalCount}</strong>`;

  const btns = [];
  if (totalPages > 1) {
    const pages = Array.from(new Set([1, totalPages, page - 1, page, page + 1].filter(p => p >= 1 && p <= totalPages))).sort((a, b) => a - b);
    btns.push(`<button type="button" class="apa-page-btn" onclick="goApaPage('${tabKey}', ${page - 1})" ${page <= 1 ? 'disabled' : ''} title="Previous">&lsaquo;</button>`);
    let prev = 0;
    pages.forEach(p => {
      if (prev && p - prev > 1) btns.push('<span class="apa-page-ellipsis">&hellip;</span>');
      btns.push(`<button type="button" class="apa-page-btn ${p === page ? 'active' : ''}" onclick="goApaPage('${tabKey}', ${p})">${p}</button>`);
      prev = p;
    });
    btns.push(`<button type="button" class="apa-page-btn" onclick="goApaPage('${tabKey}', ${page + 1})" ${page >= totalPages ? 'disabled' : ''} title="Next">&rsaquo;</button>`);
  }

  bar.innerHTML = `<div class="apa-pagination-left"><span>${infoText}</span><label style="display:inline-flex; align-items:center; gap:5px; margin-left:8px;"><span>Rows:</span><select class="apa-page-size-select" onchange="onApaPageSizeChange('${tabKey}', this.value)"><option value="50" ${curSize === '50' ? 'selected' : ''}>50</option><option value="100" ${curSize === '100' ? 'selected' : ''}>100</option><option value="all" ${curSize === 'all' ? 'selected' : ''}>All</option></select></label></div><div class="apa-pagination-right">${btns.join('')}</div>`;
}

function goApaPage(tabKey, targetPage) {
  if (!apaState.pagination[tabKey]) return;
  apaState.pagination[tabKey].page = targetPage;
  triggerApaTabTableRender(tabKey);
}

function onApaPageSizeChange(tabKey, newSize) {
  if (!apaState.pagination[tabKey]) return;
  apaState.pagination[tabKey].pageSize = newSize === 'all' ? 'all' : (parseInt(newSize, 10) || 50);
  apaState.pagination[tabKey].page = 1;
  triggerApaTabTableRender(tabKey);
}

function triggerApaTabTableRender(tabKey) {
  const wrapper = document.querySelector(`#${TAB_IDS[tabKey]?.pane} .table-wrapper`);
  if (wrapper) wrapper.scrollTop = 0;
  if (tabKey === 'log') renderApaLogTable();
  else if (tabKey === 'minutes') renderApaMinutesTable();
  else if (tabKey === 'greencheck') renderApaGreenCheckTable();
}

// =========================================================================
// 8. UTILITIES
// =========================================================================
function debounceTabFilter(tabKey, renderFn) {
  clearTimeout(filterTimers[tabKey]);
  filterTimers[tabKey] = setTimeout(() => {
    apaState.pagination[tabKey].page = 1;
    renderFn();
  }, 180);
}

async function copyRichClipboard(htmlPayload, plainPayload, btnId, successText) {
  const btn = $(btnId);
  const origHtml = btn?.innerHTML || '';
  try {
    if (navigator.clipboard && window.ClipboardItem) {
      await navigator.clipboard.write([new ClipboardItem({
        'text/html': new Blob([htmlPayload], { type: 'text/html' }),
        'text/plain': new Blob([plainPayload], { type: 'text/plain' })
      })]);
    } else {
      await navigator.clipboard.writeText(plainPayload);
    }
    if (btn) {
      btn.innerHTML = successText;
      setTimeout(() => { btn.innerHTML = origHtml; }, 1800);
    }
  } catch {
    alert('Clipboard copy failed. Please check browser permissions.');
  }
}

function getTodayKst() {
  const now = new Date();
  const kst = new Date(now.getTime() + (now.getTimezoneOffset() * 60000) + (9 * 3600000));
  return `${kst.getFullYear()}-${String(kst.getMonth() + 1).padStart(2, '0')}-${String(kst.getDate()).padStart(2, '0')}`;
}

function escapeHtml(str) {
  if (str === null || str === undefined) return '';
  return String(str).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function escapeHtmlAttr(str) {
  return escapeHtml(str);
}