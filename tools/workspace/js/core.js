/* =========================================================================
   GLOBAL CONFIGURATION & USER AUTHENTICATION (Supabase Auth + Legacy GAS Bridge)
   ========================================================================= */
window.SUPABASE_URL = 'https://vdsgczytxokselfcqwmu.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';

const URL_CENTRAL_AUTH = 'https://script.google.com/macros/s/AKfycbyYrUpZ7XyjsNiLzctU-f2jzEKaDPcfbaR4GBScNmHKQdZU7C_p1dD5c88B-ATdpep_/exec';
const AUTH_TOKEN_KEY = 'a2mds_unified_auth_key';
const USER_PROFILE_KEY = 'a2mds_user_profile';
const SESSION_ID_KEY = 'a2mds_session_id';
const DATA_SOURCES_KEY = 'a2mds_data_sources';
const PALETTE = ['#16a34a', '#0284c7', '#ea580c', '#dc2626', '#7c3aed', '#059669', '#d97706', '#2563eb', '#db2777', '#4b5563', '#0d9488', '#e11d48'];

const supabaseClient = (window.supabase && typeof window.supabase.createClient === 'function')
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY)
  : null;
window.supabaseClient = supabaseClient;

// =========================================================================
// GLOBAL CORE UTILITIES (전역 공통 유틸리티 일원화)
// =========================================================================
function formatKstTimestampDetailed(rawTs) {
  let dateObj = !rawTs ? new Date() : (rawTs instanceof Date ? rawTs : new Date(String(rawTs).trim()));
  if (isNaN(dateObj.getTime())) dateObj = new Date();
  if (typeof rawTs === 'string' && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+KST$/i.test(rawTs.trim())) return rawTs.trim();

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(dateObj);
  const p = t => parts.find(x => x.type === t)?.value || '00';
  return `${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}:${p('second')} KST`;
}

function getKstTimestamp() {
  return formatKstTimestampDetailed(new Date());
}

function getKstDateOnly() {
  const now = new Date();
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(now);
  const p = t => parts.find(x => x.type === t)?.value || '00';
  return `${p('year')}-${p('month')}-${p('day')}`;
}

async function copyTextToClipboard(text, el, ev) {
  if (ev) ev.stopPropagation();
  const clean = String(text || '').trim();
  if (!clean || clean === '-' || clean === 'Unknown / Not in Master DB' || clean === 'Unknown') return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean);
    } else {
      const temp = document.createElement('input');
      temp.value = clean;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
    }
    if (el) {
      el.classList.add('copy-success');
      setTimeout(() => el.classList.remove('copy-success'), 900);
    }
  } catch (e) {
    console.warn('Copy error:', e);
  }
}

async function copyFormattedTableToClipboard(headers, rowsData, btn = null, origHtml = '') {
  if (!rowsData || !rowsData.length) return false;
  let tableHtml = `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse; font-family:'Pretendard','Inter',sans-serif,Arial; font-size:12px; color:#334155; border:1px solid #cbd5e1; width:100%;">
    <thead style="background-color:#f8fafc;">
      <tr>${headers.map(h => `<th style="border:1px solid #cbd5e1; padding:7px 8px; font-weight:600; color:#0f172a; text-align:center;">${h}</th>`).join('')}</tr>
    </thead>
    <tbody>`;

  rowsData.forEach((r, i) => {
    const bg = (i % 2 === 1) ? '#fafafa' : '#ffffff';
    tableHtml += `<tr style="background-color:${bg};">`;
    r.forEach((cellVal, colIdx) => {
      const header = String(headers[colIdx] || '');
      let align = 'center';
      let styleStr = 'border:1px solid #cbd5e1;';
      if (/facility|country|vendor|name|remarks|notes|source|driver/i.test(header)) align = 'left';
      if (header === 'CID' || header === 'CAS') styleStr += " font-family:'Consolas',monospace; color:#0284c7; font-weight:600;";
      else if (header.includes('Status')) {
        let statusColor = (cellVal === 'Conformant') ? '#16a34a' : '#334155';
        styleStr += ` color:${statusColor}; font-weight:500;`;
      } else if (header === 'SoCs') {
        styleStr += (cellVal && String(cellVal).startsWith('Y')) ? ' color:#dc2626; font-weight:600;' : ' color:#94a3b8;';
      }
      tableHtml += `<td style="${styleStr} text-align:${align};">${cellVal}</td>`;
    });
    tableHtml += `</tr>`;
  });
  tableHtml += '</tbody></table>';

  let plainText = headers.join('\t') + '\n';
  rowsData.forEach(r => { plainText += r.join('\t') + '\n'; });

  try {
    if (navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([tableHtml], { type: 'text/html' }),
          'text/plain': new Blob([plainText], { type: 'text/plain' })
        })
      ]);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(plainText);
    }
    if (btn) {
      btn.innerHTML = '✓ Copied!';
      btn.style.color = '#16a34a';
      setTimeout(() => {
        btn.innerHTML = origHtml || '📋 Copy';
        btn.style.color = '';
      }, 1500);
    }
    return true;
  } catch (err) {
    console.warn('Table copy error:', err);
    return false;
  }
}

window.formatKstTimestampDetailed = formatKstTimestampDetailed;
window.getKstTimestamp = getKstTimestamp;
window.getKstDateOnly = getKstDateOnly;
window.copyTextToClipboard = copyTextToClipboard;
window.copyFormattedTableToClipboard = copyFormattedTableToClipboard;

// =========================================================================
// AUTHENTICATION STORE & SUPABASE PROFILE RESOLVER
// =========================================================================
const AuthStore = {
  get: k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} },
  getJSON: k => { try { const r = sessionStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } },
  clear: () => {
    [AUTH_TOKEN_KEY, USER_PROFILE_KEY, SESSION_ID_KEY, DATA_SOURCES_KEY, 'a2mds_auth_key', 'a2mds_auth_token'].forEach(k => {
      try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) {}
    });
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('a2mds_minerals_cache_')) localStorage.removeItem(k);
      });
    } catch (e) {}
  }
};

const getStoredAuthKey = () => AuthStore.get(AUTH_TOKEN_KEY);
const setStoredAuthKey = k => AuthStore.set(AUTH_TOKEN_KEY, k);
const getStoredSessionId = () => AuthStore.get(SESSION_ID_KEY);
const setStoredSessionId = sid => AuthStore.set(SESSION_ID_KEY, sid);
const getStoredUserProfile = () => AuthStore.getJSON(USER_PROFILE_KEY);
const setStoredUserProfile = p => AuthStore.set(USER_PROFILE_KEY, JSON.stringify(p));
const getStoredDataSources = () => AuthStore.getJSON(DATA_SOURCES_KEY) || [];
const setStoredDataSources = list => AuthStore.set(DATA_SOURCES_KEY, JSON.stringify(Array.isArray(list) ? list : []));
const clearStoredAuthKey = () => AuthStore.clear();

function buildWorkspaceProfileFromSupabaseUser(sbUser) {
  if (!sbUser) {
    return { valid: false, message: 'Invalid user session.' };
  }

  const appMeta = sbUser.app_metadata || {};
  const userMeta = sbUser.user_metadata || {};
  const wsRole = String(appMeta.ws_role || '').toLowerCase().trim();

  if (wsRole !== 'admin' && wsRole !== 'user') {
    return {
      valid: false,
      message: 'Access denied: No Workspace permissions assigned to this account.'
    };
  }

  const wsStatus = String(appMeta.ws_status || 'Active').trim();
  if (wsStatus.toLowerCase() === 'locked') {
    return {
      valid: false,
      message: 'Account locked due to multiple failed login attempts. Please contact administrator.'
    };
  }
  if (wsStatus.toLowerCase() !== 'active') {
    return {
      valid: false,
      message: 'Your account is inactive. Please contact administrator.'
    };
  }

  const expiresAt = String(appMeta.ws_expires_at || '').trim();
  if (expiresAt) {
    const todayKst = getKstDateOnly();
    if (expiresAt < todayKst) {
      return {
        valid: false,
        message: `Your subscription period expired on ${expiresAt}. Please renew your access.`
      };
    }
  }

  const firstName = String(userMeta.first_name || '').trim();
  const lastName = String(userMeta.last_name || '').trim();
  const fullName = [firstName, lastName].filter(Boolean).join(' ') || (sbUser.email || '').split('@')[0] || 'User';

  return {
    valid: true,
    profile: {
      userId: sbUser.email || '',
      supabaseUid: sbUser.id,
      email: sbUser.email || '',
      name: fullName,
      company: String(appMeta.company_name || 'a2MDS Consulting').trim(),
      companyId: String(appMeta.company_id || '').trim(),
      role: wsRole === 'admin' ? 'Admin' : 'User',
      allowedTabs: Array.isArray(appMeta.allowed_tabs) ? appMeta.allowed_tabs : []
    }
  };
}

function getNormalizedAllowedTabs(user) {
  if (!user) return [];
  const raw = user.allowedTabs || user.allowed_tabs || user['Allowed Tabs'] || '';
  if (!raw) return [];
  return (Array.isArray(raw) ? raw : String(raw).split(','))
    .map(t => String(t).trim().toLowerCase()).filter(Boolean);
}

const ADMIN_ONLY_TABS = ['assets', 'cockpit', 'radar'];

function isWorkspaceAdmin(userObj = null) {
  const user = userObj || getStoredUserProfile();
  return Boolean(user?.role && String(user.role).toLowerCase().trim() === 'admin');
}

function canAccessTab(tabKey, userObj = null) {
  const key = String(tabKey || '').toLowerCase().trim();
  if (!key) return false;

  const user = userObj || getStoredUserProfile();
  if (!user) return false;

  if (isWorkspaceAdmin(user)) return true;
  if (ADMIN_ONLY_TABS.includes(key)) return false;

  const allowed = getNormalizedAllowedTabs(user);
  return allowed.includes('all') || allowed.includes(key);
}

// =========================================================================
// LEGACY GAS BRIDGE (미이관 탭용 백그라운드 토큰 동기화 & 오버레이 보호)
// =========================================================================
window.__wsAuthenticated = false;
let authOverlayGuardObserver = null;

function enableAuthOverlayGuard() {
  window.__wsAuthenticated = true;
  const lockEl = document.getElementById('authLockOverlay');
  if (!lockEl) return;
  lockEl.style.display = 'none';

  if (authOverlayGuardObserver) authOverlayGuardObserver.disconnect();
  authOverlayGuardObserver = new MutationObserver(() => {
    if (window.__wsAuthenticated && lockEl.style.display !== 'none') {
      lockEl.style.display = 'none';
    }
  });
  authOverlayGuardObserver.observe(lockEl, { attributes: true, attributeFilter: ['style'] });
}

async function bridgeLegacyGasAuth(email, password, retryCount = 1) {
  if (!email || !password) return false;
  for (let attempt = 0; attempt <= retryCount; attempt++) {
    try {
      const resp = await fetch(URL_CENTRAL_AUTH, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'authenticate', userId: email, password, forceLogin: true })
      });
      const res = await resp.json();
      if (res?.status === 'success' && res.token) {
        setStoredAuthKey(res.token);
        if (res.sessionId) setStoredSessionId(res.sessionId);
        setStoredDataSources(Array.isArray(res.dataSources) ? res.dataSources : []);
        const activeTab = document.querySelector('.gnb-tab-btn.active')?.getAttribute('data-tab') || '';
        renderGnbDbDropdown(activeTab);
        return true;
      }
    } catch (e) {
      console.warn(`Legacy GAS bridge attempt ${attempt + 1} warning:`, e);
    }
    if (attempt < retryCount) {
      await new Promise(r => setTimeout(r, 800));
    }
  }
  return false;
}

async function recordSupabaseLastLogin(userId) {
  if (!supabaseClient || !userId) return;
  try {
    await supabaseClient
      .from('ws_profiles')
      .update({ last_login_at: new Date().toISOString(), failed_attempts: 0 })
      .eq('user_id', userId);
  } catch (e) {
    console.warn('Last login update warning:', e);
  }
}

async function executeLogout() {
  window.__wsAuthenticated = false;
  if (authOverlayGuardObserver) {
    authOverlayGuardObserver.disconnect();
    authOverlayGuardObserver = null;
  }

  const user = getStoredUserProfile();
  const sessionId = getStoredSessionId();

  if (user?.userId && sessionId) {
    try {
      await fetch(URL_CENTRAL_AUTH, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'logout', userId: user.userId, sessionId }),
        keepalive: true
      });
    } catch (e) {
      console.warn('Legacy logout warning:', e);
    }
  }

  if (supabaseClient) {
    try {
      await supabaseClient.auth.signOut();
    } catch (e) {
      console.warn('Supabase signOut warning:', e);
    }
  }

  clearStoredAuthKey();

  const dbs = ['clearCompIndexedDB', 'clearSubstIndexedDB', 'clearAppIndexedDB', 'clearSmelterIndexedDB', 'clearGadslIndexedDB'];
  await Promise.allSettled(dbs.filter(fn => typeof window[fn] === 'function').map(fn => window[fn]()));
  window.location.reload();
}

async function executeAuth() {
  const idInput = document.getElementById('authUserIdInput');
  const pwInput = document.getElementById('authPasswordInput');
  const email = idInput ? idInput.value.trim().toLowerCase() : '';
  const password = pwInput ? pwInput.value.trim() : '';
  const errBox = document.getElementById('authErrorMsg');

  if (!email || !password) {
    if (errBox) { errBox.textContent = 'Please enter both Email and Password.'; errBox.style.display = 'block'; }
    return;
  }

  if (!supabaseClient) {
    if (errBox) { errBox.textContent = 'Authentication client failed to initialize. Please refresh.'; errBox.style.display = 'block'; }
    return;
  }

  const btn = document.getElementById('authBtnSubmit');
  btn.textContent = 'Authenticating...';
  btn.disabled = true;
  if (errBox) { errBox.style.display = 'none'; errBox.innerHTML = ''; }

  try {
    const { data, error } = await supabaseClient.auth.signInWithPassword({ email, password });

    if (error || !data?.user) {
      let errMsg = error?.message || 'Incorrect Email or Password.';
      try {
        const { data: failRes } = await supabaseClient.rpc('handle_ws_login_failure', { p_email: email });
        if (failRes?.tracked) {
          if (failRes.status === 'Locked') {
            errMsg = 'Account locked due to 5 failed login attempts. Please contact administrator.';
          } else if (typeof failRes.remaining === 'number' && failRes.remaining > 0) {
            errMsg = `Incorrect Email or Password. (${failRes.remaining} attempt(s) remaining before lock)`;
          }
        }
      } catch (rpcErr) {
        console.warn('Login failure tracker warning:', rpcErr);
      }

      if (errBox) { errBox.textContent = errMsg; errBox.style.display = 'block'; }
      if (pwInput) pwInput.value = '';
      return;
    }

    const check = buildWorkspaceProfileFromSupabaseUser(data.user);
    if (!check.valid) {
      await supabaseClient.auth.signOut();
      if (errBox) { errBox.textContent = check.message; errBox.style.display = 'block'; }
      if (pwInput) pwInput.value = '';
      return;
    }

    const profile = check.profile;
    setStoredUserProfile(profile);
    enableAuthOverlayGuard();
    recordSupabaseLastLogin(data.user.id);

    // 1. 미이관 탭용 GAS 토큰 선 확보 후 화면 권한 및 첫 탭 렌더링
    await bridgeLegacyGasAuth(email, password, 1);
    applyUserTabPermissions(profile);
    await initializeAuthorizedModules(profile);
    synchronizeAuthorizedData(getStoredAuthKey(), profile, true);
  } catch (e) {
    console.error('Auth error:', e);
    if (errBox) { errBox.textContent = 'Authentication connection error. Please retry.'; errBox.style.display = 'block'; }
  } finally {
    btn.textContent = 'Unlock & Synchronize';
    btn.disabled = false;
  }
}

// =========================================================================
// USER PASSWORD CHANGE HANDLERS (Supabase Auth)
// =========================================================================
function openPasswordModal() {
  const modal = document.getElementById('passwordModal');
  const errBox = document.getElementById('passwordModalErrorMsg');
  const curPw = document.getElementById('inputCurrentPassword');
  const newPw = document.getElementById('inputNewPassword');
  const confPw = document.getElementById('inputConfirmPassword');

  if (curPw) curPw.value = '';
  if (newPw) newPw.value = '';
  if (confPw) confPw.value = '';
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }

  if (modal) {
    modal.style.display = 'flex';
    setTimeout(() => curPw?.focus(), 50);
  }
}

function closePasswordModal() {
  const modal = document.getElementById('passwordModal');
  if (modal) modal.style.display = 'none';
}

async function executePasswordChange() {
  const user = getStoredUserProfile();
  const curPwInput = document.getElementById('inputCurrentPassword');
  const newPwInput = document.getElementById('inputNewPassword');
  const confPwInput = document.getElementById('inputConfirmPassword');
  const errBox = document.getElementById('passwordModalErrorMsg');
  const submitBtn = document.getElementById('btnSubmitPasswordChange');

  const currentPassword = curPwInput ? curPwInput.value.trim() : '';
  const newPassword = newPwInput ? newPwInput.value.trim() : '';
  const confirmPassword = confPwInput ? confPwInput.value.trim() : '';

  const showError = msg => {
    if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; }
  };

  if (!user?.email || !supabaseClient) {
    showError('Session invalid. Please refresh the page.');
    return;
  }

  if (!currentPassword || !newPassword || !confirmPassword) {
    showError('Please fill in all password fields.');
    return;
  }

  if (newPassword.length < 6) {
    showError('New password must be at least 6 characters long.');
    return;
  }

  if (newPassword !== confirmPassword) {
    showError('New password and confirmation do not match.');
    return;
  }

  if (currentPassword === newPassword) {
    showError('New password must be different from current password.');
    return;
  }

  if (submitBtn) {
    submitBtn.textContent = 'Updating...';
    submitBtn.disabled = true;
  }
  if (errBox) errBox.style.display = 'none';

  try {
    // 1. 현재 비밀번호 재검증
    const { error: verifyErr } = await supabaseClient.auth.signInWithPassword({
      email: user.email,
      password: currentPassword
    });

    if (verifyErr) {
      showError('Current password is incorrect.');
      if (curPwInput) curPwInput.value = '';
      return;
    }

    // 2. Supabase Auth 비밀번호 변경
    const { error: updErr } = await supabaseClient.auth.updateUser({
      password: newPassword
    });

    if (updErr) {
      showError(updErr.message || 'Failed to update password.');
      return;
    }

    // 3. 미이관 GAS 시트 비밀번호 동기화 (Best-effort)
    const sessionId = getStoredSessionId();
    if (sessionId) {
      fetch(URL_CENTRAL_AUTH, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({
          action: 'change_password',
          userId: user.email,
          currentPassword,
          newPassword,
          sessionId
        })
      }).catch(() => {});
    }

    alert('Password successfully updated. Please log in again.');
    closePasswordModal();
    executeLogout();
  } catch (e) {
    showError('Connection error while updating password. Please try again.');
  } finally {
    if (submitBtn) {
      submitBtn.textContent = 'Update Password';
      submitBtn.disabled = false;
    }
  }
}

// =========================================================================
// PERMISSION & VIEW CONTROLLER
// =========================================================================
function applyUserTabPermissions(user) {
  let firstVisibleTab = '';

  document.querySelectorAll('.gnb-tab-btn').forEach(btn => {
    const tabKey = (btn.getAttribute('data-tab') || '').toLowerCase();
    const canView = canAccessTab(tabKey, user);

    btn.style.display = canView ? 'inline-flex' : 'none';
    if (canView && !firstVisibleTab) firstVisibleTab = tabKey;
  });

  const userBadge = document.getElementById('gnbUserInfoBadge');
  if (userBadge) {
    const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    const displayName = esc(user?.name || user?.userId || 'User');
    const companyName = esc(user?.company || 'a2MDS');
    const isAdmin = isWorkspaceAdmin(user);
    const rolePill = user?.role
      ? `<span class="gnb-role-pill ${isAdmin ? 'admin' : 'user'}">${isAdmin ? 'Admin' : 'User'}</span>`
      : '';
    userBadge.innerHTML = `${displayName} (${companyName})${rolePill}`;
    userBadge.style.display = 'inline-flex';
  }

  if (typeof updateCompAdminUI === 'function') updateCompAdminUI();
  renderGnbDbDropdown(firstVisibleTab);
  if (firstVisibleTab) switchView(firstVisibleTab);
}

function renderGnbDbDropdown(activeTabKey = '') {
  const wrap = document.getElementById('gnbDbMenuWrap');
  const menu = document.getElementById('gnbDbDropdownMenu');
  if (!wrap || !menu) return;

  if (!isWorkspaceAdmin()) {
    wrap.style.display = 'none';
    menu.innerHTML = '';
    return;
  }

  const sources = getStoredDataSources();
  if (!sources.length) {
    wrap.style.display = 'none';
    return;
  }

  wrap.style.display = 'inline-block';
  const curTab = String(activeTabKey || '').toLowerCase().trim();
  const esc = s => String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

  const folderItems = sources.filter(s => s.type === 'folder');
  const currentItems = sources.filter(s => s.type !== 'folder' && s.tab === curTab);
  const otherItems = sources.filter(s => s.type !== 'folder' && s.tab !== curTab);

  let html = '';

  folderItems.forEach(item => {
    html += `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="gnb-db-item is-folder"><span>📁 ${esc(item.label)}</span><span>↗</span></a>`;
  });

  if (currentItems.length) {
    html += `<div class="gnb-db-divider"></div><div class="gnb-db-section-label">★ Current Tab</div>`;
    currentItems.forEach(item => {
      const icon = item.type === 'file' ? '📄' : '📊';
      html += `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="gnb-db-item is-current"><span>${icon} ${esc(item.label)}</span><span>↗</span></a>`;
    });
  }

  if (otherItems.length) {
    html += `<div class="gnb-db-divider"></div>`;
    otherItems.forEach(item => {
      const icon = item.type === 'file' ? '📄' : '📊';
      html += `<a href="${esc(item.url)}" target="_blank" rel="noopener noreferrer" class="gnb-db-item"><span>${icon} ${esc(item.label)}</span><span>↗</span></a>`;
    });
  }

  menu.innerHTML = html;
}

function toggleGnbDbDropdown(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('gnbDbDropdownMenu');
  if (!menu) return;
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));
  menu.classList.toggle('show');
}

async function initializeAuthorizedModules(profile) {
  const modules = ['initSubstanceModule', 'initApplicationModule', 'initSmelterModule'];
  if (canAccessTab('chemhub', profile)) {
    modules.push('initGadslModule');
  }
  if (isWorkspaceAdmin(profile)) {
    modules.push('initAssetsModule', 'initCockpitModule', 'initComplianceModule');
  }
  await Promise.allSettled(modules.filter(fn => typeof window[fn] === 'function').map(fn => window[fn]()));
}

function synchronizeAuthorizedData(apiToken, userOrTabs, forceAll = false) {
  const token = apiToken || getStoredAuthKey();
  const user = typeof userOrTabs === 'object' && !Array.isArray(userOrTabs) ? userOrTabs : { allowedTabs: userOrTabs };

  const syncMap = [
    { key: 'assets', fn: 'initAssetsModule', noToken: true, checkLoaded: () => Boolean(window.assetsDataset?.length) },
    { key: 'radar', fn: 'fetchComplianceData', checkLoaded: () => Boolean(window.compDataset?.length) },
    { key: 'chemhub', fn: 'syncSubstanceData', checkLoaded: () => Boolean(window.substanceDataset?.length) },
    { key: 'chemhub', fn: 'fetchGadslData', checkLoaded: () => Boolean(window.gadslRevisionDetails?.length) },
    { key: 'imds', fn: 'fetchApplicationData', checkLoaded: () => Boolean(window.applicationDataset?.length) },
    { key: 'smelter', fn: 'fetchSmelterData', checkLoaded: () => Boolean(window.consolidatedDataStore?.length) },
  ];

  syncMap.forEach(m => {
    if (canAccessTab(m.key, user) && typeof window[m.fn] === 'function') {
      if (!m.noToken && !token) return;
      try {
        if (forceAll || !m.checkLoaded || !m.checkLoaded()) {
          m.noToken ? window[m.fn]() : window[m.fn](token);
        }
      } catch (e) {
        console.warn(`Sync error on ${m.key}:`, e);
      }
    }
  });
}

function switchView(tabKey) {
  const normalizedKey = (tabKey || '').toLowerCase().trim();
  if (!canAccessTab(normalizedKey)) return;

  document.querySelectorAll('.gnb-tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-view-panel').forEach(p => p.classList.remove('active'));

  const capKey = normalizedKey.charAt(0).toUpperCase() + normalizedKey.slice(1);
  const targetBtn = document.getElementById(`btnTab${capKey}`);
  const targetView = document.getElementById(`view${capKey}`);

  if (targetBtn) targetBtn.classList.add('active');
  if (targetView) targetView.classList.add('active');
  renderGnbDbDropdown(normalizedKey);

  const token = getStoredAuthKey();

  try {
    if (normalizedKey === 'assets') {
      if (typeof initAssetsModule === 'function') initAssetsModule();
    } else if (normalizedKey === 'radar') {
      if (typeof updateCompAdminUI === 'function') updateCompAdminUI();

      const activeCompPane = document.querySelector('#viewRadar .smelter-sub-pane.active');
      if (!activeCompPane) {
        const firstCompTabBtn = document.getElementById('btnCompTabFeed');
        if (typeof switchCompSubTab === 'function') {
          switchCompSubTab('feed', firstCompTabBtn);
        } else if (firstCompTabBtn) {
          firstCompTabBtn.click();
        }
      }

      if (!window.compDataset?.length && typeof fetchComplianceData === 'function' && token) {
        fetchComplianceData(token);
      } else if (typeof filterCompRows === 'function') {
        filterCompRows();
      }
    } else if (normalizedKey === 'chemhub') {
      const activeSubstPane = document.querySelector('#viewChemhub .smelter-sub-pane.active');
      if (!activeSubstPane) {
        const firstSubstTabBtn = document.getElementById('btnSubstTabMaster');
        if (typeof switchSubstSubTab === 'function') {
          switchSubstSubTab('master', firstSubstTabBtn);
        } else if (firstSubstTabBtn) {
          firstSubstTabBtn.click();
        }
      }

      if (!window.substanceDataset?.length && typeof syncSubstanceData === 'function' && token) {
        syncSubstanceData(token);
      }
    } else if (normalizedKey === 'imds') {
      if (!window.applicationDataset?.length && typeof fetchApplicationData === 'function' && token) {
        fetchApplicationData(token);
      }
    } else if (normalizedKey === 'smelter') {
      const activeSmelterPane = document.querySelector('#viewSmelter .smelter-sub-pane.active');
      if (!activeSmelterPane) {
        const firstSmelterTabBtn = document.getElementById('btnSmelterTabMaster');
        if (typeof switchSmelterSubTab === 'function') {
          switchSmelterSubTab('master', firstSmelterTabBtn);
        } else if (firstSmelterTabBtn) {
          firstSmelterTabBtn.click();
        }
      }

      if (typeof loadSavedCahraConfig === 'function') loadSavedCahraConfig();
      if (typeof loadSavedUserSocsConfig === 'function') loadSavedUserSocsConfig();
      if (typeof updateCahraModalUI === 'function') updateCahraModalUI();
      if (typeof updateMergedSocsSet === 'function') updateMergedSocsSet();

      if (!window.consolidatedDataStore?.length && typeof fetchSmelterData === 'function') {
        fetchSmelterData(token, true);
      } else {
        if (typeof updateSmelterDashboardCounts === 'function') updateSmelterDashboardCounts();
        if (typeof renderSmelterCurrentPage === 'function') renderSmelterCurrentPage();
      }
    } else if (normalizedKey === 'minerals') {
      if (!window.mineralsInitialized && typeof window.initMineralsModule === 'function') {
        window.mineralsInitialized = true;
        window.initMineralsModule();
      }
    } else if (normalizedKey === 'cockpit') {
      if (typeof initCockpitModule === 'function') initCockpitModule();
    }
  } catch (e) {
    console.error(`Error switching to tab ${tabKey}:`, e);
  }
}

// =========================================================================
// GLOBAL INITIALIZATION & EVENT LISTENERS
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  const tip = document.getElementById('globalLogTooltip');

  document.addEventListener('mouseover', e => {
    const t = e.target.closest('[data-tooltip]');
    if (t && tip) {
      tip.textContent = t.getAttribute('data-tooltip');
      tip.style.display = 'block';
      tip.style.opacity = '1';

      const r = t.getBoundingClientRect();
      const tr = tip.getBoundingClientRect();

      let top = r.top - tr.height - 8;
      let isBottom = false;

      if (top < 10) {
        top = r.bottom + 8;
        isBottom = true;
      }

      let left = r.left + (r.width / 2) - (tr.width / 2);
      if (left < 10) left = 10;
      if (left + tr.width > window.innerWidth - 10) left = window.innerWidth - tr.width - 10;

      tip.classList.toggle('pos-bottom', isBottom);
      tip.classList.toggle('pos-top', !isBottom);

      tip.style.top = `${top}px`;
      tip.style.left = `${left}px`;
    }
  });

  document.addEventListener('mouseout', e => {
    if (e.target.closest('[data-tooltip]') && tip) {
      tip.style.opacity = '0';
      tip.style.display = 'none';
      tip.classList.remove('pos-bottom', 'pos-top');
    }
  });

  document.addEventListener('click', e => {
    if (!e.target.closest('.multiselect-container')) {
      document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));
    }
    if (!e.target.closest('#gnbDbMenuWrap')) {
      document.getElementById('gnbDbDropdownMenu')?.classList.remove('show');
    }
  });

  const lockEl = document.getElementById('authLockOverlay');

  if (supabaseClient) {
    const { data } = await supabaseClient.auth.getSession();
    const session = data?.session;

    if (session?.user) {
      const check = buildWorkspaceProfileFromSupabaseUser(session.user);
      if (check.valid) {
        const profile = check.profile;
        setStoredUserProfile(profile);
        enableAuthOverlayGuard();
        applyUserTabPermissions(profile);
        await initializeAuthorizedModules(profile);
        synchronizeAuthorizedData(getStoredAuthKey(), profile, false);
        return;
      } else {
        await supabaseClient.auth.signOut();
        clearStoredAuthKey();
      }
    }
  }

  if (lockEl) lockEl.style.display = 'flex';
  setTimeout(() => document.getElementById('authUserIdInput')?.focus(), 50);

  let lastVisibilitySyncAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const token = getStoredAuthKey();
      const profile = getStoredUserProfile();
      if (profile && (Date.now() - lastVisibilitySyncAt > 300000)) {
        lastVisibilitySyncAt = Date.now();
        synchronizeAuthorizedData(token, profile, false);
      }
    }
  });
});

// Window 함수 바인딩
window.isWorkspaceAdmin = isWorkspaceAdmin;
window.canAccessTab = canAccessTab;
window.openPasswordModal = openPasswordModal;
window.closePasswordModal = closePasswordModal;
window.executePasswordChange = executePasswordChange;
window.applyUserTabPermissions = applyUserTabPermissions;
window.synchronizeAuthorizedData = synchronizeAuthorizedData;
window.switchView = switchView;
window.toggleGnbDbDropdown = toggleGnbDbDropdown;