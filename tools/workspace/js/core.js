/* =========================================================================
   GLOBAL CONFIGURATION & USER AUTHENTICATION (Central Auth & Single Session)
   ========================================================================= */
const URL_CENTRAL_AUTH = 'https://script.google.com/macros/s/AKfycbyYrUpZ7XyjsNiLzctU-f2jzEKaDPcfbaR4GBScNmHKQdZU7C_p1dD5c88B-ATdpep_/exec';
const AUTH_TOKEN_KEY = 'a2mds_unified_auth_key';
const USER_PROFILE_KEY = 'a2mds_user_profile';
const SESSION_ID_KEY = 'a2mds_session_id';
const DATA_SOURCES_KEY = 'a2mds_data_sources';
const PALETTE = ['#16a34a', '#0284c7', '#ea580c', '#dc2626', '#7c3aed', '#059669', '#d97706', '#2563eb', '#db2777', '#4b5563', '#0d9488', '#e11d48'];

let sessionValidationTimer = null;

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
// AUTHENTICATION STORE & SESSION MONITOR
// =========================================================================
const AuthStore = {
  get: k => { try { return sessionStorage.getItem(k) || ''; } catch(e) { return ''; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch(e) {} },
  getJSON: k => { try { const r = sessionStorage.getItem(k); return r ? JSON.parse(r) : null; } catch(e) { return null; } },
  clear: () => {
    [AUTH_TOKEN_KEY, USER_PROFILE_KEY, SESSION_ID_KEY, DATA_SOURCES_KEY, 'a2mds_auth_key', 'a2mds_auth_token'].forEach(k => {
      try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch(e) {}
    });
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('a2mds_minerals_cache_')) localStorage.removeItem(k);
      });
    } catch(e) {}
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

  // 1. Admin(대표님 단독)은 전체 7개 탭 모두 접근 가능
  if (isWorkspaceAdmin(user)) return true;

  // 2. 일반 User는 Admin 전용 3개 페이지 원천 차단 (Allowed Tabs에 'all'이 있어도 무시)
  if (ADMIN_ONLY_TABS.includes(key)) return false;

  // 3. 일반 User 허용 구역(ChemHub, Application, Smelter, Minerals)은 지정된 탭 또는 'all'만 허용
  const allowed = getNormalizedAllowedTabs(user);
  return allowed.includes('all') || allowed.includes(key);
}

function startSessionValidationMonitor(userId, sessionId) {
  if (sessionValidationTimer) clearInterval(sessionValidationTimer);
  if (!userId || !sessionId) return;

  sessionValidationTimer = setInterval(async () => {
    try {
      const resp = await fetch(URL_CENTRAL_AUTH, {
        method: 'POST',
        headers: { 'Content-Type': 'text/plain;charset=utf-8' },
        body: JSON.stringify({ action: 'validate_session', userId, sessionId })
      });
      const res = await resp.json();

      if (res?.status === 'subscription_expired') {
        clearInterval(sessionValidationTimer);
        alert(res?.message || 'Your subscription period has expired. Please renew your access.');
        executeLogout();
      } else if (res?.status === 'account_locked' || res?.status === 'account_disabled') {
        clearInterval(sessionValidationTimer);
        alert(res?.message || 'Your account is no longer active. Please contact administrator.');
        executeLogout();
      } else if (res?.status === 'session_expired' || res?.status === 'invalid_session' || res?.status === 'user_not_found') {
        clearInterval(sessionValidationTimer);
        alert(res?.message || 'Another login was detected on this account. Your session has been terminated.');
        executeLogout();
      } else if (res?.status === 'valid' && Array.isArray(res.dataSources)) {
        setStoredDataSources(res.dataSources);
        const activeTab = document.querySelector('.gnb-tab-btn.active')?.getAttribute('data-tab') || '';
        renderGnbDbDropdown(activeTab);
      }
    } catch(e) {
      console.warn("Session ping warning:", e);
    }
  }, 60000);
}

async function executeLogout() {
  if (sessionValidationTimer) clearInterval(sessionValidationTimer);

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
    } catch(e) {
      console.warn("Logout session clear warning:", e);
    }
  }

  clearStoredAuthKey();

  const dbs = ['clearCompIndexedDB', 'clearSubstIndexedDB', 'clearAppIndexedDB', 'clearSmelterIndexedDB', 'clearGadslIndexedDB'];
  await Promise.allSettled(dbs.filter(fn => typeof window[fn] === 'function').map(fn => window[fn]()));
  window.location.reload();
}

async function executeAuth(forceLogin = false) {
  const idInput = document.getElementById('authUserIdInput');
  const pwInput = document.getElementById('authPasswordInput');
  const userId = idInput ? idInput.value.trim() : '';
  const password = pwInput ? pwInput.value.trim() : '';
  const errBox = document.getElementById('authErrorMsg');

  if (!userId || !password) {
    if (errBox) { errBox.textContent = 'Please enter both User ID and Password.'; errBox.style.display = 'block'; }
    return;
  }

  const btn = document.getElementById('authBtnSubmit');
  btn.textContent = forceLogin ? 'Terminating other session...' : 'Authenticating...';
  btn.disabled = true;
  if (errBox) { errBox.style.display = 'none'; errBox.innerHTML = ''; }
  document.getElementById('authBtnForceLogin')?.remove();

  try {
    const resp = await fetch(URL_CENTRAL_AUTH, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'authenticate', userId, password, forceLogin })
    });
    const res = await resp.json();

    if (res?.status === 'success' && res.user) {
      const apiToken = res.token || '';
      if (!apiToken) {
        if (errBox) { errBox.textContent = 'Token issuance failed from Central Auth.'; errBox.style.display = 'block'; }
        return;
      }
      setStoredAuthKey(apiToken);
      setStoredUserProfile(res.user);
      if (res.sessionId) setStoredSessionId(res.sessionId);
      setStoredDataSources(Array.isArray(res.dataSources) ? res.dataSources : []);

      const lockOverlay = document.getElementById('authLockOverlay');
      if (lockOverlay) lockOverlay.style.display = 'none';
      applyUserTabPermissions(res.user);
      synchronizeAuthorizedData(apiToken, res.user, true);

      if (res.sessionId) startSessionValidationMonitor(res.user.userId, res.sessionId);
    } else if (res?.status === 'already_logged_in') {
      if (errBox) {
        errBox.innerHTML = '⚠️ <strong>User Already Logged In</strong><br>This account is currently active on another device.';
        errBox.style.display = 'block';
      }
      const card = document.querySelector('.auth-card');
      if (card && !document.getElementById('authBtnForceLogin')) {
        const forceBtn = document.createElement('button');
        forceBtn.type = 'button';
        forceBtn.id = 'authBtnForceLogin';
        forceBtn.className = 'auth-btn';
        forceBtn.style.backgroundColor = 'var(--danger-red)';
        forceBtn.style.marginTop = '8px';
        forceBtn.textContent = 'Force Login & Disconnect Other Session';
        forceBtn.onclick = () => executeAuth(true);
        card.appendChild(forceBtn);
      }
    } else {
      if (errBox) { errBox.textContent = res?.message || 'Incorrect ID or Password.'; errBox.style.display = 'block'; }
      if (pwInput) pwInput.value = '';
    }
  } catch(e) {
    if (errBox) { errBox.textContent = 'Authentication server connection error. Please retry.'; errBox.style.display = 'block'; }
  } finally {
    btn.textContent = 'Unlock & Synchronize';
    btn.disabled = false;
  }
}

// =========================================================================
// USER PASSWORD CHANGE HANDLERS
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
  const sessionId = getStoredSessionId();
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

  if (!user?.userId) {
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
    const resp = await fetch(URL_CENTRAL_AUTH, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        action: 'change_password',
        userId: user.userId,
        currentPassword,
        newPassword,
        sessionId
      })
    });
    const res = await resp.json();

    if (res?.status === 'success') {
      alert(res.message || 'Password successfully updated. Please log in again.');
      closePasswordModal();
      executeLogout();
    } else {
      showError(res?.message || 'Failed to update password. Please check your current password.');
      if (curPwInput) curPwInput.value = '';
    }
  } catch(e) {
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

function synchronizeAuthorizedData(apiToken, userOrTabs, forceAll = false) {
  const token = apiToken || getStoredAuthKey();
  if (!token) return;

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
      try {
        if (forceAll || !m.checkLoaded || !m.checkLoaded()) {
          m.noToken ? window[m.fn]() : window[m.fn](token);
        }
      } catch(e) {
        console.warn(`Sync error on ${m.key}:`, e);
      }
    }
  });
}

function switchView(tabKey) {
  const normalizedKey = (tabKey || '').toLowerCase().trim();
  if (!canAccessTab(normalizedKey)) return;

  // 1. 모든 메인 탭 버튼 및 뷰 패널 전환 선행
  document.querySelectorAll('.gnb-tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-view-panel').forEach(p => p.classList.remove('active'));

  const capKey = normalizedKey.charAt(0).toUpperCase() + normalizedKey.slice(1);
  const targetBtn = document.getElementById(`btnTab${capKey}`);
  const targetView = document.getElementById(`view${capKey}`);

  if (targetBtn) targetBtn.classList.add('active');
  if (targetView) targetView.classList.add('active');
  renderGnbDbDropdown(normalizedKey);

  const token = getStoredAuthKey();

  // 2. 각 모듈 데이터 렌더링 호출 및 서브탭 기본 활성화 보장
  try {
    if (normalizedKey === 'assets') {
      if (typeof initAssetsModule === 'function') {
        initAssetsModule();
      }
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

      if (!window.compDataset?.length && typeof fetchComplianceData === 'function') {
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

      if (!window.substanceDataset?.length && typeof syncSubstanceData === 'function') {
        syncSubstanceData(token);
      }
    } else if (normalizedKey === 'imds') {
      if (!window.applicationDataset?.length && typeof fetchApplicationData === 'function') {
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

      // Smelter 탭 진입 시 CAHRA / SoCs 설정 재로드 및 상단 뱃지 UI 상시 동기화 보장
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
      if (typeof initCockpitModule === 'function') {
        initCockpitModule();
      }
    }
  } catch(e) {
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

  const savedToken = getStoredAuthKey();
  const savedProfile = getStoredUserProfile();
  const savedSessionId = getStoredSessionId();

  const lockEl = document.getElementById('authLockOverlay');
  if (savedToken && savedProfile && savedSessionId) {
    if (lockEl) lockEl.style.display = 'none';
    applyUserTabPermissions(savedProfile);
    startSessionValidationMonitor(savedProfile.userId, savedSessionId);

    // 모듈 초기화 로드 (일반 유저 초기 로드에서 관리자 탭 제외)
    const modules = ['initSubstanceModule', 'initApplicationModule', 'initSmelterModule'];
    if (canAccessTab('chemhub', savedProfile)) {
      modules.push('initGadslModule');
    }
    if (savedProfile?.role && String(savedProfile.role).toLowerCase() === 'admin') {
      modules.push('initAssetsModule');
      modules.push('initCockpitModule');
      modules.push('initComplianceModule');
    }
    await Promise.allSettled(modules.filter(fn => typeof window[fn] === 'function').map(fn => window[fn]()));

    // 새로고침 시 서버의 lastUpdated 타임스탬프와 대조하여 변경된 데이터만 동기화
    synchronizeAuthorizedData(savedToken, savedProfile, true);
  } else {
    if (lockEl) lockEl.style.display = 'flex';
    setTimeout(() => document.getElementById('authUserIdInput')?.focus(), 50);
  }

  // 다른 창 작업 후 워크스페이스 탭으로 복귀 시(최소 5분 경과) 백그라운드 데이터 최신화
  let lastVisibilitySyncAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const token = getStoredAuthKey();
      const profile = getStoredUserProfile();
      if (token && profile && (Date.now() - lastVisibilitySyncAt > 300000)) {
        lastVisibilitySyncAt = Date.now();
        synchronizeAuthorizedData(token, profile, true);
      }
    }
  });
});

// Window 함수 바인딩// Window 함수 바인딩
window.isWorkspaceAdmin = isWorkspaceAdmin;
window.canAccessTab = canAccessTab;
window.openPasswordModal = openPasswordModal;
window.closePasswordModal = closePasswordModal;
window.executePasswordChange = executePasswordChange;
window.applyUserTabPermissions = applyUserTabPermissions;
window.synchronizeAuthorizedData = synchronizeAuthorizedData;
window.switchView = switchView;
window.toggleGnbDbDropdown = toggleGnbDbDropdown;