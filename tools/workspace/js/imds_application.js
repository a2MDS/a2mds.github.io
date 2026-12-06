/* =========================================================================
   APPLICATION LOG MODULE (Dynamic Cascading Filters & Pure Master Engine)
   - Columns A~J (0~9): Lightweight Index in-memory loaded
   - Columns K~Q (10+): Proprietary Regulatory Conditions On-Demand per Click
   - Typography: Plain text only (No bolding in data cells, font-weight: 400)
   - Blank Handling: Table cells strictly display empty strings ("")
   - Styles: Active (#16a34a), High (#dc2626), Medium (#d97706), Low (#16a34a)
   - Drawer Table: 270px Label, Vertical Middle, Left-aligned, Dynamic Heights
   ========================================================================= */
const APP_DB_NAME = 'a2MDS_ApplicationLog_DB';
const APP_LIGHT_HEADERS = [
  'App ID', 'Substance Group', 'Application', 'Status', 'Reg. Reference',
  'Limit', 'After', 'Before', 'K-ELV_Before', 'Risk Level'
];

let appRawHeaders = [], appDisplayHeaders = [], applicationDataset = [], appRowIds = [];
let appTableFilters = [], appMultiSelectFilters = {}, appSelectedInsightCodes = new Set();
let appShiftGroupsMap = {}, appKelvDiffList = [];
let appCurrentPage = 1, appPageSize = 100, appFilteredIndices = [];
let appCurrentLastUpdated = '', appFilterDebounceTimer = null;

// On-demand Detail Session Cache & Drawer Edit State
const appDetailCache = new Map();
let currentAppDrawerCtx = null; // { mode: 'view' | 'edit' | 'create', realIdx: number | null, dbId: number | null, detailMap: object }

// Helpers & Cleaners (공란은 항상 빈 문자열 반환)
const formatAppBlank = v => (v === undefined || v === null ? '' : String(v).trim());
const cleanStr = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const getAppHeaderIdx = kw => appRawHeaders.findIndex(h => cleanStr(h).includes(kw));

if (typeof window.escapeHtml !== 'function') {
  window.escapeHtml = s => (s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
}
if (typeof window.escapeHtmlAttr !== 'function') {
  window.escapeHtmlAttr = s => window.escapeHtml(s).replace(/"/g, '&quot;');
}

// 1. Accordion Toggle
function toggleAppSummarySection() {
  const body = document.getElementById('appSummaryBody');
  const icon = document.getElementById('appSummaryToggleIcon');
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'flex' : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
}
window.toggleAppSummarySection = toggleAppSummarySection;

function formatAppDateStr(val) {
  const s = formatAppBlank(val);
  if (!s || s === 'null' || s === '-') return '';

  // 1. YYYY-MM-DD / YYYY/MM/DD / YYYY.MM.DD
  const isoMatch = s.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${String(isoMatch[2]).padStart(2, '0')}-${String(isoMatch[3]).padStart(2, '0')}`;
  }

  // 2. DD/MM/YYYY / DD-MM-YYYY / DD.MM.YYYY (EU Official Journal standard)
  const euMatch = s.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})(?:[T\s].*)?$/);
  if (euMatch) {
    const p1 = parseInt(euMatch[1], 10);
    const p2 = parseInt(euMatch[2], 10);
    const yyyy = euMatch[3];
    // p2가 12를 초과하면 MM/DD/YYYY로 보정, 그 외에는 EU 표기(DD/MM/YYYY) 우선 적용
    const day = p2 > 12 ? p2 : p1;
    const month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${yyyy}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  // 3. Excel Serial Date Number (e.g. 43075)
  if (/^\d{5}$/.test(s)) {
    const serial = parseInt(s, 10);
    const utcMs = Math.round((serial - 25569) * 86400 * 1000);
    const dSerial = new Date(utcMs);
    if (!isNaN(dSerial.getTime())) return dSerial.toISOString().slice(0, 10);
  }

  const d = new Date(s);
  return !isNaN(d.getTime()) && s.length >= 8 ? d.toISOString().slice(0, 10) : s;
}

function formatAppLimitStr(val) {
  const s = formatAppBlank(val);
  if (!s || s === '-') return '';
  if (s.includes('%')) return s;
  const num = parseFloat(s);
  return !isNaN(num) ? `${num > 0 && num < 1 ? Number((num * 100).toFixed(4)) : num}%` : s;
}

// Typography: 볼드 제거, 색상 토큰만 보존 (font-weight: 400)
const STATUS_MAP = { 
  active: { cls: 'status-badge-active', chipCls: 'status-chip-active', style: 'color:var(--primary-green); font-weight:400;' } 
};
const getStatusStyleInfo = v => STATUS_MAP[String(v || '').toLowerCase().trim()] || { cls: 'status-badge-normal', chipCls: 'tag', style: 'color:var(--text-body); font-weight:400;' };

const RISK_MAP = {
  high: { cls: 'risk-badge-high', chipCls: 'risk-chip-high', style: 'color:var(--danger-red); font-weight:400;' },
  medium: { cls: 'risk-badge-medium', chipCls: 'risk-chip-medium', style: 'color:var(--text-warning); font-weight:400;' },
  med: { cls: 'risk-badge-medium', chipCls: 'risk-chip-medium', style: 'color:var(--text-warning); font-weight:400;' },
  low: { cls: 'risk-badge-low', chipCls: 'risk-chip-low', style: 'color:var(--primary-green); font-weight:400;' }
};
const getRiskStyleInfo = v => RISK_MAP[String(v || '').toLowerCase().trim()] || { cls: 'risk-badge-muted', chipCls: 'risk-chip-muted', style: 'color:var(--text-muted); font-weight:400;' };

// 전역 중복 선언 방지: 이미 선언되어 있으면 재사용
window.renderClickableContent = window.renderClickableContent || (v => (!v || v === '-' ? '' : String(v).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:underline;">$1</a>')));
var renderClickableContent = window.renderClickableContent;

// One-click Copy Handler
async function copyAppIdToClipboard(id, el, ev) {
  if (typeof window.copyTextToClipboard === 'function') {
    return window.copyTextToClipboard(id, el, ev);
  }
  if (ev) ev.stopPropagation();
  if (!id || id === '-') return;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(id);
    } else {
      const temp = document.createElement('input');
      temp.value = id;
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
    }
    if (el) {
      el.classList.add('copy-success');
      setTimeout(() => el.classList.remove('copy-success'), 900);
    }
  } catch (err) {
    console.warn("Copy error:", err);
  }
}

// 2. IndexedDB Operations (Version 5: includes rowIds)
const openAppDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(APP_DB_NAME, 5);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('applications')) db.deleteObjectStore('applications');
      db.createObjectStore('applications', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => res(null);
  } catch(e) { res(null); }
});

async function saveAppToDB(headers, rows, rowIds, lastUpdated) {
  try {
    const db = await openAppDB();
    if (!db) return;
    const tx = db.transaction('applications', 'readwrite');
    tx.objectStore('applications').clear();
    tx.objectStore('applications').put({ id: 'all_data', headers, rows, rowIds, lastUpdated });
  } catch(e) {}
}

async function loadAppFromDB() {
  try {
    const db = await openAppDB();
    if (!db) return null;
    return new Promise(res => {
      const req = db.transaction('applications', 'readonly').objectStore('applications').get('all_data');
      req.onsuccess = () => res(req.result?.rows?.length ? req.result : null);
      req.onerror = () => res(null);
    });
  } catch(e) { return null; }
}

async function clearAppIndexedDB() {
  try { 
    const db = await openAppDB(); 
    if (db) db.transaction('applications', 'readwrite').objectStore('applications').clear(); 
  } catch(e) {}
  if (typeof window.clearAppGuideIndexedDB === 'function') {
    try { await window.clearAppGuideIndexedDB(); } catch(e) {}
  }
  if (typeof window.clearClsIndexedDB === 'function') {
    try { await window.clearClsIndexedDB(); } catch(e) {}
  }
  if (typeof window.clearEwIndexedDB === 'function') {
    try { await window.clearEwIndexedDB(); } catch(e) {}
  }
}

// 3. Initialization & Sync
function updateAppAdminUI() {
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  ['btnAppAdminAdd', 'btnAppAdminUpload', 'btnAppAdminDownload'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? 'inline-flex' : 'none';
  });
}

async function initApplicationModule() {
  updateAppAdminUI();
  const cached = await loadAppFromDB();
  if (cached?.rows?.length && Array.isArray(cached.rowIds) && cached.rowIds.length === cached.rows.length) {
    appRawHeaders = cached.headers?.length ? cached.headers : APP_LIGHT_HEADERS;
    applicationDataset = cached.rows || [];
    appRowIds = cached.rowIds || [];
    appCurrentLastUpdated = cached.lastUpdated || '';
    setupAppHeadersAndBuildTable();
    if (appCurrentLastUpdated) {
      const badge = document.getElementById('appLastModifiedBadge');
      if (badge) badge.textContent = `Last Modified: ${appCurrentLastUpdated} KST(UTC+9)`;
    }
    filterAppTableRows();
    await fetchApplicationData('', false);
  } else {
    await fetchApplicationData('', true);
  }
}

async function fetchApplicationData(authOverride = '', forceReload = false) {
  updateAppAdminUI();
  const sb = window.supabaseClient;
  if (!sb) return;
  const btnSync = document.getElementById('btnSyncCloudApp');
  if (btnSync) { btnSync.textContent = '⏳ Syncing...'; btnSync.disabled = true; }

  try {
    const { data: metaRow, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_value')
      .eq('meta_key', 'application')
      .maybeSingle();
    if (metaErr) throw metaErr;

    const serverLastUpdated = formatAppBlank(metaRow?.meta_value?.lastUpdated);
    if (!forceReload && appCurrentLastUpdated && serverLastUpdated && appCurrentLastUpdated === serverLastUpdated && applicationDataset.length > 0 && appRowIds.length === applicationDataset.length) {
      return;
    }

    const { data: rowsData, error: rowsErr } = await sb
      .from('ws_imds_applications_light')
      .select('id, app_id, substance_group, application, status, reg_reference, limit_val, after_date, before_date, k_elv_before, risk_level')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (rowsErr) throw rowsErr;

    const mappedRows = [];
    const mappedIds = [];
    (rowsData || []).forEach(r => {
      mappedIds.push(r.id);
      mappedRows.push([
        formatAppBlank(r.app_id),
        formatAppBlank(r.substance_group),
        formatAppBlank(r.application),
        formatAppBlank(r.status),
        formatAppBlank(r.reg_reference),
        formatAppBlank(r.limit_val),
        formatAppBlank(r.after_date),
        formatAppBlank(r.before_date),
        formatAppBlank(r.k_elv_before),
        formatAppBlank(r.risk_level)
      ]);
    });

    appRawHeaders = [...APP_LIGHT_HEADERS];
    applicationDataset = mappedRows;
    appRowIds = mappedIds;
    appCurrentLastUpdated = serverLastUpdated;
    await saveAppToDB(appRawHeaders, applicationDataset, appRowIds, appCurrentLastUpdated);
    setupAppHeadersAndBuildTable();
    if (appCurrentLastUpdated) {
      const badge = document.getElementById('appLastModifiedBadge');
      if (badge) badge.textContent = `Last Modified: ${appCurrentLastUpdated} KST(UTC+9)`;
    }
    filterAppTableRows();
  } catch (e) {
    console.error("fetchApplicationData Error:", e);
  } finally {
    if (btnSync) { btnSync.textContent = '🔄 Reload'; btnSync.disabled = false; }
  }
}

// Column Classes Mapping (Columns A~J: 10 Columns)
function getAppColumnClass(colName, idx) {
  const c = cleanStr(colName);
  if (idx === 0 || c.includes('appid') || c === 'id') return 'col-app-id';
  if (c.includes('name') || c === 'application') return 'col-app-name';
  if (c.includes('status')) return 'col-app-status';
  if (c.includes('substan') || c.includes('group')) return 'col-app-group';
  if (c.includes('kelv') && c.includes('before')) return 'col-app-kelv-before';
  if (c.includes('after')) return 'col-app-after';
  if (c.includes('before')) return 'col-app-before';
  if (c.includes('limit')) return 'col-app-limit';
  if (c.includes('risk')) return 'col-app-risk';
  if (c.includes('reference') || c.includes('ref')) return 'col-app-ref';
  return 'col-app-elvr';
}

function setupAppHeadersAndBuildTable() {
  if (!appRawHeaders?.length) return;
  // Columns A~J (0~9)
  appDisplayHeaders = appRawHeaders.slice(0, 10);
  appTableFilters = Array(appDisplayHeaders.length).fill('');
  appMultiSelectFilters = {};
  appSelectedInsightCodes.clear();

  const [table, headRow, filterRow] = ['appDataTable', 'appTableHeadRow', 'appTableFilterRow'].map(id => document.getElementById(id));
  if (!table || !headRow || !filterRow) return;

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = ''; 
  filterRow.innerHTML = '';

  appDisplayHeaders.forEach((colName, idx) => {
    const cls = getAppColumnClass(colName, idx);
    const isMulti = /status|substan|limit|risk/.test(cleanStr(colName));
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}">${colName}</th>`;

    if (isMulti) {
      appMultiSelectFilters[idx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="appMsBtn_${idx}" onclick="toggleAppDropdown(${idx})">
              <span class="multiselect-btn-text" id="appMsText_${idx}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="appMsDropdown_${idx}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `<th class="filter-cell ${cls}"><input type="text" class="filter-input" placeholder="Filter..." oninput="onAppFilterChange(${idx}, this.value)"></th>`;
    }
  });

  table.insertBefore(colgroup, table.firstChild);
  renderAppDynamicInsights();
}

function getAppAvailableRows(targetIdx = -1) {
  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));
  return applicationDataset.filter(row => {
    if (appSelectedInsightCodes.size > 0 && !appSelectedInsightCodes.has(formatAppBlank(row[appIdIdx]))) return false;
    for (let i = 0; i < appTableFilters.length; i++) {
      if (appTableFilters[i] && !formatAppBlank(row[i]).toLowerCase().includes(appTableFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(appMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === targetIdx || !selectedSet.size) continue;
      const cellVal = formatAppBlank(row[i]);
      if (!cellVal) {
        if (!selectedSet.has('(blank)')) return false;
      } else {
        if (!selectedSet.has(cellVal)) return false;
      }
    }
    return true;
  });
}

function populateSingleAppDropdown(targetIdx) {
  const dd = document.getElementById(`appMsDropdown_${targetIdx}`);
  if (!dd) return;

  const availableRows = getAppAvailableRows(targetIdx);
  const uniqueSet = new Set();
  let hasEmptyCell = false;

  availableRows.forEach(row => {
    const val = formatAppBlank(row[targetIdx]);
    if (!val) {
      hasEmptyCell = true;
    } else {
      uniqueSet.add(val);
    }
  });

  const unique = Array.from(uniqueSet).sort();
  if (hasEmptyCell) {
    unique.unshift('(blank)');
  }

  const currentSet = appMultiSelectFilters[targetIdx] || new Set();

  for (const v of currentSet) {
    if (v === '(blank)' && !hasEmptyCell) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`appMsText_${targetIdx}`);
  if (txt) txt.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="appChkAll_${targetIdx}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllAppDropdown(${targetIdx}, this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(val => {
      const displayLabel = val === '(blank)' ? '<span class="text-muted font-medium">(blank)</span>' : val;
      const safeVal = val.replace(/'/g, "\\'");
      return `<label class="multiselect-item"><input type="checkbox" value="${safeVal}" ${currentSet.has(val) ? 'checked' : ''} onchange="toggleAppDropdownItem(${targetIdx}, '${safeVal}', this.checked)"> <span>${displayLabel}</span></label>`;
    }).join('');
}

function populateAppDropdownFiltersAndWatchlist() {
  const multiIndices = Object.keys(appMultiSelectFilters).map(k => parseInt(k, 10));
  const uniqueCounts = Object.fromEntries(multiIndices.map(i => [i, {}]));

  multiIndices.forEach(targetIdx => {
    const availableRows = getAppAvailableRows(targetIdx);
    availableRows.forEach(row => {
      const val = formatAppBlank(row[targetIdx]);
      if (val) uniqueCounts[targetIdx][val] = (uniqueCounts[targetIdx][val] || 0) + 1;
    });
  });

  const findIdx = str => appDisplayHeaders.findIndex(h => h.toLowerCase().includes(str));
  renderAppChips(findIdx('status'), 'appStatusTagsContainer', 'appStatusCountBadge', 'status', uniqueCounts);
  renderAppChips(findIdx('limit'), 'appLimitTagsContainer', 'appLimitCountBadge', 'limit', uniqueCounts);
  renderAppChips(findIdx('risk'), 'appRiskTagsContainer', 'appRiskCountBadge', 'risk', uniqueCounts);
}

function renderAppChips(colIdx, containerId, badgeId, typeCategory, uniqueCounts) {
  const container = document.getElementById(containerId);
  if (!container || colIdx === -1) return;
  const counts = uniqueCounts[colIdx] || {};
  const keys = Object.keys(counts).sort((a, b) => counts[b] - counts[a]);
  document.getElementById(badgeId)?.replaceChildren(document.createTextNode(`${keys.length.toLocaleString()} types`));

  if (!keys.length) { 
    container.innerHTML = '<span class="text-sm text-muted">No records</span>'; 
    return; 
  }
  container.innerHTML = keys.map(k => {
    const chipCls = typeCategory === 'status' ? getStatusStyleInfo(k).chipCls : (typeCategory === 'risk' ? getRiskStyleInfo(k).chipCls : 'tag');
    return `<span class="insight-chip ${chipCls} ${appMultiSelectFilters[colIdx]?.has(k) ? 'active' : ''}" data-col="${colIdx}" data-tag="${k}" onclick="applyAppSingleTagFilter(${colIdx}, '${k.replace(/'/g, "\\'")}')">
      ${k} <span class="insight-chip-badge">${counts[k]}</span></span>`;
  }).join('');
}

function classifyShiftCategory(text, appId = '') {
  const raw = String(text || '').trim(), idStr = String(appId || '').trim().toLowerCase();
  if (!raw || /^https?:\/\//i.test(raw)) return null;
  const lines = raw.split(/[\r\n]+/).map(s => s.trim()).filter(s => s && !/^https?:\/\//i.test(s));
  const isExempt = lines.every(s => /^(\d+(\([a-z0-9]+\))*[\s,\/-]*)+$/i.test(s));
  if (isExempt && idStr !== 'new') return null;

  const phrase = lines.map(s => s.replace(/^(\d+(\([a-z0-9]+\))*[\s\:\.\-–—]+)/i, '').trim()).filter(Boolean).join(' ');
  if (!phrase && idStr !== 'new') return null;

  const pLower = phrase.toLowerCase();
  if (pLower.includes('reach')) return 'REACH';
  if (idStr === 'new' || /\bnew\b|newly|added|신규/.test(pLower)) return 'New';
  if (/deleted|삭제/.test(pLower)) return 'Deleted';
  if (/date|changed|amend|extended/.test(pLower)) return 'Date Changed';
  if (pLower.includes('no longer')) return 'No Longer Exist';
  if (pLower.includes('imds')) return 'IMDS';
  return phrase.length <= 40 ? phrase.charAt(0).toUpperCase() + phrase.slice(1) : null;
}

function renderAppDynamicInsights() {
  const [fContainer, sContainer, kContainer] = ['appFutureTagsContainer', 'appShiftTagsContainer', 'appKelvDiffTagsContainer'].map(id => document.getElementById(id));
  if (!fContainer || !sContainer) return;

  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));
  const beforeIdx = appRawHeaders.findIndex(h => cleanStr(h).includes('before') && !cleanStr(h).includes('kelv'));
  const kelvBeforeIdx = appRawHeaders.findIndex(h => cleanStr(h).includes('kelv') && cleanStr(h).includes('before'));
  const refColIdx = appRawHeaders.findIndex(h => cleanStr(h).includes('reference') || cleanStr(h).includes('ref'));

  const todayStr = new Date().toISOString().slice(0, 10);
  const futureCodes = [];
  const kelvDiffCodes = [];
  appShiftGroupsMap = {};
  let totalShiftCount = 0;
  const recordedShiftIds = new Set();

  applicationDataset.forEach(row => {
    const appId = formatAppBlank(row[appIdIdx]);
    if (!appId) return;

    // 1. Future Expiry Codes
    if (beforeIdx !== -1) {
      const bDate = formatAppDateStr(row[beforeIdx]);
      if (bDate && bDate > todayStr && !futureCodes.some(f => f.id === appId)) {
        futureCodes.push({ id: appId, date: bDate });
      }
    }

    // 2. Codes of Concern (Reg. Reference, Index 4)
    const effectiveRefIdx = refColIdx !== -1 ? refColIdx : 4;
    const refVal = formatAppBlank(row[effectiveRefIdx]);
    const catKey = classifyShiftCategory(refVal, appId);
    if (catKey) {
      if (!appShiftGroupsMap[catKey]) appShiftGroupsMap[catKey] = [];
      if (!appShiftGroupsMap[catKey].includes(appId)) appShiftGroupsMap[catKey].push(appId);
      if (!recordedShiftIds.has(appId)) { recordedShiftIds.add(appId); totalShiftCount++; }
    }

    // 3. K-ELV Differences
    if (beforeIdx !== -1 && kelvBeforeIdx !== -1) {
      const rawBefore = formatAppBlank(row[beforeIdx]);
      const rawKelvBefore = formatAppBlank(row[kelvBeforeIdx]);
      const normBefore = formatAppDateStr(rawBefore) || rawBefore;
      const normKelvBefore = formatAppDateStr(rawKelvBefore) || rawKelvBefore;

      const isBothEmpty = (!normBefore || normBefore === '-') && (!normKelvBefore || normKelvBefore === '-');
      if (!isBothEmpty && normBefore !== normKelvBefore) {
        const displayRef = refVal && refVal !== '-' ? refVal : `ID ${appId}`;
        if (!kelvDiffCodes.some(k => k.id === appId)) {
          kelvDiffCodes.push({
            id: appId,
            ref: displayRef,
            euDate: normBefore || '-',
            kelvDate: normKelvBefore || '-'
          });
        }
      }
    }
  });

  document.getElementById('appFutureCountBadge')?.replaceChildren(document.createTextNode(`${futureCodes.length.toLocaleString()} codes`));
  fContainer.innerHTML = futureCodes.length ? futureCodes.map(f => `
    <span class="insight-chip tag ${appSelectedInsightCodes.has(f.id) ? 'active' : ''}" data-appid="${f.id}" title="Expires Before: ${f.date}" onclick="toggleAppSingleInsightCode('${f.id}')">
      ID ${f.id} <span class="insight-chip-badge" style="background:#e0f2fe; color:#0369a1;">${f.date}</span></span>`).join('') : '<span class="text-sm text-muted">No future expiring codes recorded.</span>';

  document.getElementById('appShiftCountBadge')?.replaceChildren(document.createTextNode(`${totalShiftCount.toLocaleString()} codes`));
  const fixedKeys = ['New', 'Deleted', 'Date Changed', 'REACH', 'IMDS', 'No Longer Exist'];
  const orderedKeys = [...fixedKeys, ...Object.keys(appShiftGroupsMap).filter(k => !fixedKeys.includes(k)).sort()].filter(k => appShiftGroupsMap[k]?.length);

  sContainer.innerHTML = orderedKeys.length ? orderedKeys.map(grp => {
    const list = appShiftGroupsMap[grp];
    const isAll = list.length && list.every(id => appSelectedInsightCodes.has(id));
    return `<span class="insight-chip tag ${isAll ? 'active' : ''}" data-shift-group="${grp}" title="Filter IDs: ${list.join(', ')}" onclick="toggleAppKeywordGroupFilter('${grp.replace(/'/g, "\\'")}')">
      ${grp} <span class="insight-chip-badge">${list.length}</span></span>`;
  }).join('') : '<span class="text-sm text-muted">No regulatory changes recorded.</span>';

  appKelvDiffList = kelvDiffCodes;
  if (kContainer) {
    document.getElementById('appKelvDiffCountBadge')?.replaceChildren(document.createTextNode(`${kelvDiffCodes.length.toLocaleString()} codes`));
    kContainer.innerHTML = kelvDiffCodes.length ? kelvDiffCodes.map(k => `
      <span class="insight-chip tag ${appSelectedInsightCodes.has(k.id) ? 'active' : ''}" data-appid="${k.id}" title="EU: ${k.euDate} vs K-ELV: ${k.kelvDate}" onclick="toggleAppSingleInsightCode('${k.id}')">
        ${k.ref} <span class="insight-chip-badge" style="background:#fee2e2; color:#dc2626;">${k.kelvDate}</span></span>`).join('') : '<span class="text-sm text-muted">No differences identified.</span>';
  }
}

function toggleAppKeywordGroupFilter(grp) {
  const ids = appShiftGroupsMap[grp] || [], isAll = ids.length && ids.every(id => appSelectedInsightCodes.has(id));
  ids.forEach(id => isAll ? appSelectedInsightCodes.delete(id) : appSelectedInsightCodes.add(id));
  syncAllInsightUIStates(); 
  appCurrentPage = 1; 
  filterAppTableRows();
}

function toggleAppSingleInsightCode(id) {
  appSelectedInsightCodes.has(id) ? appSelectedInsightCodes.delete(id) : appSelectedInsightCodes.add(id);
  syncAllInsightUIStates(); 
  appCurrentPage = 1; 
  filterAppTableRows();
}

function toggleKelvDiffAll() {
  if (!appKelvDiffList.length) return;
  const allIds = appKelvDiffList.map(k => k.id);
  const isAllSelected = allIds.every(id => appSelectedInsightCodes.has(id));

  allIds.forEach(id => {
    if (isAllSelected) {
      appSelectedInsightCodes.delete(id);
    } else {
      appSelectedInsightCodes.add(id);
    }
  });

  syncAllInsightUIStates();
  appCurrentPage = 1;
  filterAppTableRows();
}

function syncAllInsightUIStates() {
  document.querySelectorAll('.insight-chip[data-appid]').forEach(c => c.classList.toggle('active', appSelectedInsightCodes.has(c.getAttribute('data-appid'))));
  document.querySelectorAll('.insight-chip[data-shift-group]').forEach(c => {
    const ids = appShiftGroupsMap[c.getAttribute('data-shift-group')] || [];
    c.classList.toggle('active', ids.length > 0 && ids.every(id => appSelectedInsightCodes.has(id)));
  });

  const btnAll = document.getElementById('btnKelvDiffAll');
  if (btnAll) {
    const allIds = appKelvDiffList.map(k => k.id);
    const isAll = allIds.length > 0 && allIds.every(id => appSelectedInsightCodes.has(id));
    btnAll.classList.toggle('active', isAll);
    btnAll.style.background = isAll ? '#1e293b' : '';
    btnAll.style.color = isAll ? '#ffffff' : '';
    btnAll.style.borderColor = isAll ? '#0f172a' : '';
  }
}

// 4. Dropdown Multiselect & Table Filtering
function toggleAppDropdown(idx) {
  const [dd, btn] = [`appMsDropdown_${idx}`, `appMsBtn_${idx}`].map(id => document.getElementById(id));
  if (!dd || !btn) return;

  if (!dd.classList.contains('show')) {
    populateSingleAppDropdown(idx);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.min(r.left, window.innerWidth - 230)}px`;
    dd.classList.add('show');
  } else {
    dd.classList.remove('show');
  }
}
window.toggleAppDropdown = toggleAppDropdown;

function syncAppDropdownUI(idx) {
  const cnt = appMultiSelectFilters[idx].size;
  const chkAll = document.getElementById(`appChkAll_${idx}`);
  if (chkAll) chkAll.checked = !cnt;
  const txt = document.getElementById(`appMsText_${idx}`);
  if (txt) txt.textContent = !cnt ? 'All' : `${cnt} selected`;
  document.querySelectorAll(`.insight-chip[data-col="${idx}"]`).forEach(c => {
    c.classList.toggle('active', Boolean(appMultiSelectFilters[idx]?.has(c.getAttribute('data-tag'))));
  });
}

function selectAllAppDropdown(idx, chk) {
  appMultiSelectFilters[idx].clear();
  document.querySelectorAll(`#appMsDropdown_${idx} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  syncAppDropdownUI(idx);
  appCurrentPage = 1;
  filterAppTableRows();
}
window.selectAllAppDropdown = selectAllAppDropdown;

function toggleAppDropdownItem(idx, val, checked) {
  checked ? appMultiSelectFilters[idx].add(val) : appMultiSelectFilters[idx].delete(val);
  syncAppDropdownUI(idx);
  appCurrentPage = 1;
  filterAppTableRows();
}
window.toggleAppDropdownItem = toggleAppDropdownItem;

function applyAppSingleTagFilter(colIdx, val) {
  if (!appMultiSelectFilters[colIdx]) return;
  appMultiSelectFilters[colIdx].has(val)
    ? appMultiSelectFilters[colIdx].delete(val)
    : appMultiSelectFilters[colIdx].add(val);

  const dd = document.getElementById(`appMsDropdown_${colIdx}`);
  if (dd && dd.classList.contains('show')) {
    populateSingleAppDropdown(colIdx);
  }
  syncAppDropdownUI(colIdx);
  appCurrentPage = 1;
  filterAppTableRows();
}
window.applyAppSingleTagFilter = applyAppSingleTagFilter;

function onAppFilterChange(idx, val) {
  appTableFilters[idx] = val.toLowerCase().trim();
  appCurrentPage = 1;
  clearTimeout(appFilterDebounceTimer);
  appFilterDebounceTimer = setTimeout(filterAppTableRows, 120);
}
window.onAppFilterChange = onAppFilterChange;

function filterAppTableRows() {
  appFilteredIndices = [];
  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));

  applicationDataset.forEach((row, rIdx) => {
    if (appSelectedInsightCodes.size > 0 && !appSelectedInsightCodes.has(formatAppBlank(row[appIdIdx]))) return;

    for (let i = 0; i < appTableFilters.length; i++) {
      if (appTableFilters[i] && !formatAppBlank(row[i]).toLowerCase().includes(appTableFilters[i])) return;
    }

    for (const [idxStr, selectedSet] of Object.entries(appMultiSelectFilters)) {
      if (selectedSet.size > 0) {
        const cellVal = formatAppBlank(row[parseInt(idxStr, 10)]);
        if (!cellVal) {
          if (!selectedSet.has('(blank)')) return;
        } else {
          if (!selectedSet.has(cellVal)) return;
        }
      }
    }
    appFilteredIndices.push(rIdx);
  });

  populateAppDropdownFiltersAndWatchlist();
  renderAppCurrentPage();
}
window.filterAppTableRows = filterAppTableRows;

function renderAppCurrentPage() {
  const tbody = document.getElementById('appTableDataBody');
  if (!tbody) return;

  const total = appFilteredIndices.length;
  const pages = Math.ceil(total / appPageSize) || 1;
  appCurrentPage = Math.max(1, Math.min(appCurrentPage, pages));

  const start = (appCurrentPage - 1) * appPageSize;
  const end = Math.min(start + appPageSize, total);
  let html = '';

  for (let i = start; i < end; i++) {
    const realIdx = appFilteredIndices[i];
    const row = applicationDataset[realIdx];

    html += '<tr>' + appDisplayHeaders.map((colName, cIdx) => {
      let val = formatAppBlank(row[cIdx]);
      const cls = getAppColumnClass(colName, cIdx);
      const c = cleanStr(colName);

      if (c.includes('after') || c.includes('before')) val = formatAppDateStr(val);
      else if (c.includes('limit')) val = formatAppLimitStr(val);

      // App ID (A열)
      if (cIdx === 0 || c.includes('appid') || c === 'id') {
        const safeVal = window.escapeHtml(val);
        const safeAttr = window.escapeHtmlAttr(val);
        return `
          <td class="data-cell text-center font-normal ${cls}">
            <span class="clickable-cid font-normal" onclick="copyAppIdToClipboard('${safeAttr}', this, event)" data-tooltip="Click to copy">${safeVal}</span>
          </td>`;
      }

      // Application (C열: 말줄임 + 툴팁 + 온디맨드 📑 서랍 버튼)
      if (c.includes('name') || c === 'application') {
        const safeVal = window.escapeHtml(val);
        const safeAttr = window.escapeHtmlAttr(val);
        return `
          <td class="data-cell font-normal ${cls}">
            <div class="flex-between gap-1" style="width:100%; min-width:0;">
              <span class="cell-ellipsis font-normal" style="flex:1;" title="${safeAttr}">${safeVal}</span>
              <button type="button" class="btn-view-drawer" onclick="openAppDetailsDrawer(${realIdx})" data-tooltip="Click to View Details">📑</button>
            </div>
          </td>`;
      }

      // Status (D열: Active만 초록색)
      if (c.includes('status')) {
        if (!val) return `<td class="data-cell text-center font-normal ${cls}"></td>`;
        const s = getStatusStyleInfo(val);
        return `<td class="data-cell text-center font-normal ${cls}" style="${s.style}" title="${window.escapeHtmlAttr(val)}">${window.escapeHtml(val)}</td>`;
      }

      // Risk Level (J열)
      if (c.includes('risk')) {
        if (!val) return `<td class="data-cell text-center font-normal ${cls}"></td>`;
        const r = getRiskStyleInfo(val);
        return `<td class="data-cell text-center font-normal ${cls}" style="${r.style}" title="${window.escapeHtmlAttr(val)}">${window.escapeHtml(val)}</td>`;
      }

      // 일반 데이터 셀 (공란은 완전한 빈칸 "" 처리)
      const isSubstGroup = cls === 'col-app-group' || c.includes('substan');
      const alignCls = isSubstGroup ? 'text-left' : 'text-center';
      const safeVal = window.escapeHtml(val);
      const safeAttr = window.escapeHtmlAttr(val);
      return `<td class="data-cell font-normal ${alignCls} ${cls}" ${isSubstGroup ? 'style="padding-left:8px;"' : ''} title="${safeAttr}">${safeVal}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || '<tr><td colspan="10" class="empty-state-row text-sm">No matching records found.</td></tr>';
  document.getElementById('appViewerBadgeCount')?.replaceChildren(document.createTextNode(`Showing ${total.toLocaleString()} of ${applicationDataset.length.toLocaleString()} applications`));
  document.getElementById('appPageInfoDisplay')?.replaceChildren(document.createTextNode(`Page ${appCurrentPage} of ${pages}`));
  
  const prev = document.getElementById('btnAppPrevPage');
  const next = document.getElementById('btnAppNextPage');
  if (prev) prev.disabled = appCurrentPage <= 1;
  if (next) next.disabled = appCurrentPage >= pages;
}

const goToAppPage = p => { appCurrentPage = p; renderAppCurrentPage(); };
const changeAppPageSize = s => { appPageSize = parseInt(s, 10); appCurrentPage = 1; renderAppCurrentPage(); };
window.goToAppPage = goToAppPage;
window.changeAppPageSize = changeAppPageSize;

function resetAppFilters() {
  document.querySelectorAll('#appTableFilterRow .filter-input').forEach(i => i.value = '');
  appTableFilters = Array(appDisplayHeaders.length).fill('');
  appSelectedInsightCodes.clear();
  syncAllInsightUIStates();

  Object.keys(appMultiSelectFilters).forEach(idx => {
    appMultiSelectFilters[idx].clear();
    const txt = document.getElementById(`appMsText_${idx}`);
    if (txt) txt.textContent = 'All';
    const chkAll = document.getElementById(`appChkAll_${idx}`);
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll(`#appMsDropdown_${idx} input[type="checkbox"]`).forEach(c => { c.checked = false; });
  });

  appCurrentPage = 1;
  filterAppTableRows();
}
window.resetAppFilters = resetAppFilters;

// =========================================================================
// 5. ON-DEMAND APPLICATION DETAILS DRAWER & ADMIN EDITOR (A~Q열 17개 항목)
// =========================================================================
const APP_EXTENDED_HEADERS = [
  'ELV Annex II (Conditions)',
  'K-ELV_Enforcement Decree Art. 9(2)',
  'K-ELV_Ref',
  'Typical Uses & Products',
  'Additional Notes',
  'ELV OJ date',
  'Amended by'
];

function syncAppDrawerFooterButtons(mode, hasDetailLoaded = true) {
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  const btnDel = document.getElementById('btnAppDrawerDelete');
  const btnEdit = document.getElementById('btnAppDrawerEdit');
  const btnCancel = document.getElementById('btnAppDrawerCancelEdit');
  const btnSave = document.getElementById('btnAppDrawerSave');
  const btnClose = document.getElementById('btnAppDrawerClose');

  if (!isAdmin) {
    if (btnDel) btnDel.style.display = 'none';
    if (btnEdit) btnEdit.style.display = 'none';
    if (btnCancel) btnCancel.style.display = 'none';
    if (btnSave) btnSave.style.display = 'none';
    if (btnClose) btnClose.style.display = 'inline-flex';
    return;
  }

  if (mode === 'view') {
    if (btnDel) btnDel.style.display = 'inline-flex';
    if (btnEdit) {
      btnEdit.style.display = 'inline-flex';
      btnEdit.disabled = !hasDetailLoaded;
    }
    if (btnCancel) btnCancel.style.display = 'none';
    if (btnSave) btnSave.style.display = 'none';
    if (btnClose) btnClose.style.display = 'inline-flex';
  } else if (mode === 'edit') {
    if (btnDel) btnDel.style.display = 'inline-flex';
    if (btnEdit) btnEdit.style.display = 'none';
    if (btnCancel) btnCancel.style.display = 'inline-flex';
    if (btnSave) {
      btnSave.style.display = 'inline-flex';
      btnSave.disabled = false;
      btnSave.textContent = '💾 Save';
    }
    if (btnClose) btnClose.style.display = 'none';
  } else if (mode === 'create') {
    if (btnDel) btnDel.style.display = 'none';
    if (btnEdit) btnEdit.style.display = 'none';
    if (btnCancel) btnCancel.style.display = 'none';
    if (btnSave) {
      btnSave.style.display = 'inline-flex';
      btnSave.disabled = false;
      btnSave.textContent = '💾 Save';
    }
    if (btnClose) btnClose.style.display = 'inline-flex';
  }
}

function renderAppDrawerEditForm(baseVals, detailMap) {
  const titleEl = document.getElementById('appDrawerTitle');
  const isCreate = currentAppDrawerCtx?.mode === 'create';
  if (titleEl) {
    titleEl.innerHTML = isCreate
      ? '➕ Add New Application Code'
      : `✏️ Edit App ID: <strong>${window.escapeHtml(baseVals.appId)}</strong>`;
  }

  const infoCard = document.getElementById('appDrawerInfoCard');
  if (infoCard) {
    const basicInputs = [
      { id: 'editApp_appId', label: 'App ID *', val: baseVals.appId, placeholder: 'e.g. 1(a)' },
      { id: 'editApp_substanceGroup', label: 'Substance Group', val: baseVals.substanceGroup, placeholder: 'e.g. Lead' },
      { id: 'editApp_status', label: 'Status', val: baseVals.status, placeholder: 'e.g. Active / Expired' },
      { id: 'editApp_limit', label: 'Limit', val: baseVals.limitVal, placeholder: 'e.g. 0.1% / 0.35%' },
      { id: 'editApp_regRef', label: 'Reg. Reference', val: baseVals.regRef, placeholder: 'e.g. 2(c)(i)' },
      { id: 'editApp_risk', label: 'Risk Level', val: baseVals.riskLevel, placeholder: 'High / Medium / Low' },
      { id: 'editApp_after', label: 'After', val: baseVals.afterDate, placeholder: 'YYYY-MM-DD' },
      { id: 'editApp_before', label: 'Before', val: baseVals.beforeDate, placeholder: 'YYYY-MM-DD' },
      { id: 'editApp_kelvBefore', label: 'K-ELV_Before', val: baseVals.kelvBeforeDate, placeholder: 'YYYY-MM-DD' }
    ];

    const appNameRowHtml = `
      <div class="drawer-info-row mb-1" style="grid-column: 1 / -1; flex-direction: column; align-items: stretch; gap: 4px; border-bottom: 1px dashed var(--border-gray); padding-bottom: 10px;">
        <span class="drawer-info-label">Application *</span>
        <textarea id="editApp_application" class="tbl-textarea-details" style="min-height: 54px;" placeholder="Enter full application description...">${window.escapeHtml(baseVals.appName)}</textarea>
      </div>`;

    const gridInputsHtml = basicInputs.map(f => `
      <div class="drawer-info-row" style="flex-direction: column; align-items: stretch; gap: 3px;">
        <span class="drawer-info-label">${window.escapeHtml(f.label)}</span>
        <input type="text" id="${f.id}" class="tbl-input-text" value="${window.escapeHtmlAttr(f.val)}" placeholder="${window.escapeHtmlAttr(f.placeholder)}">
      </div>`).join('');

    infoCard.innerHTML = appNameRowHtml + gridInputsHtml;
  }

  const extContainer = document.getElementById('appDrawerExtendedContainer');
  if (extContainer) {
    extContainer.style.display = 'block';
    extContainer.style.height = 'auto';
    extContainer.style.flex = 'none';
    extContainer.style.marginBottom = 'auto';

    const extRowsHtml = APP_EXTENDED_HEADERS.map((headerTitle, idx) => {
      const rawVal = formatAppBlank(detailMap?.[headerTitle]);
      const isShort = /date|oj|amended/i.test(headerTitle);
      const fieldHtml = isShort
        ? `<input type="text" id="editApp_ext_${idx}" class="tbl-input-text" value="${window.escapeHtmlAttr(rawVal)}">`
        : `<textarea id="editApp_ext_${idx}" class="tbl-textarea-details" style="min-height: 56px;">${window.escapeHtml(rawVal)}</textarea>`;

      return `<tr>
        <td class="drawer-matrix-label">📝 ${window.escapeHtml(headerTitle)}</td>
        <td class="drawer-matrix-val">${fieldHtml}</td>
      </tr>`;
    }).join('');

    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${extRowsHtml}</tbody></table></div>`;
  }
}

async function openAppDetailsDrawer(realIdx) {
  const row = applicationDataset[realIdx];
  if (!row) return;
  const dbId = appRowIds[realIdx] ?? null;

  const findVal = (keywords, isDate = false, isLimit = false) => {
    const kwList = Array.isArray(keywords) ? keywords : [keywords];
    let idx = -1;
    for (const kw of kwList) {
      idx = getAppHeaderIdx(kw);
      if (idx !== -1) break;
    }
    if (idx === -1) return '';
    const v = formatAppBlank(row[idx]);
    return isDate ? (formatAppDateStr(v) || '') : (isLimit ? (formatAppLimitStr(v) || '') : (v || ''));
  };

  const appIdIdx = getAppHeaderIdx('appid');
  const appId = formatAppBlank(appIdIdx !== -1 ? row[appIdIdx] : row[0]) || '';
  const appName = findVal(['application', 'name']);
  const statusVal = findVal('status');
  const substanceGroup = findVal(['substan', 'group']);
  const afterDate = findVal('after', true);

  const beforeIdx = appRawHeaders.findIndex(h => cleanStr(h).includes('before') && !cleanStr(h).includes('kelv'));
  const kelvBeforeIdx = appRawHeaders.findIndex(h => cleanStr(h).includes('kelv') && cleanStr(h).includes('before'));
  const beforeDate = beforeIdx !== -1 ? (formatAppDateStr(formatAppBlank(row[beforeIdx])) || '') : '';
  const kelvBeforeDate = kelvBeforeIdx !== -1 ? (formatAppDateStr(formatAppBlank(row[kelvBeforeIdx])) || '') : '';

  const limitVal = findVal(['limit', 'mcv', 'threshold'], false, true);
  const riskLevel = findVal(['risk', 'risklevel']);
  const regRef = findVal(['reference', 'ref', 'elvr', 'regref']);

  currentAppDrawerCtx = {
    mode: 'view',
    realIdx,
    dbId,
    baseVals: {
      appId, substanceGroup, appName, status: statusVal,
      regRef, limitVal, afterDate, beforeDate, kelvBeforeDate, riskLevel
    },
    detailMap: null
  };
  syncAppDrawerFooterButtons('view', false);

  const sInfo = getStatusStyleInfo(statusVal);
  const rInfo = getRiskStyleInfo(riskLevel);

  const titleEl = document.getElementById('appDrawerTitle');
  if (titleEl) {
    titleEl.innerHTML = `📑 App ID: <strong>${window.escapeHtml(appId)}</strong>
      ${statusVal ? `<span class="badge-tag-dp ${sInfo.cls}" style="margin-left:8px; font-size:0.8rem; padding:2px 8px; ${sInfo.style}">Status: ${window.escapeHtml(statusVal)}</span>` : ''}
      ${riskLevel ? `<span class="badge-tag-dp ${rInfo.cls}" style="margin-left:6px; font-size:0.8rem; padding:2px 8px; ${rInfo.style}">Risk: ${window.escapeHtml(riskLevel)}</span>` : ''}`;
  }

  const metaFields = [
    { label: 'Substance Group', val: substanceGroup },
    { label: 'Limit', val: limitVal },
    { label: 'Reg. Reference', val: regRef },
    { label: 'After', val: afterDate },
    { label: 'Before', val: beforeDate },
    { label: 'K-ELV_Before', val: kelvBeforeDate }
  ];

  const appRowHtml = `
    <div class="drawer-info-row mb-1" style="grid-column: 1 / -1; align-items: flex-start; line-height: 1.45; border-bottom: 1px dashed var(--border-gray); padding-bottom: 8px;">
      <span class="drawer-info-label" style="margin-top: 1px;">Application</span>
      <span class="drawer-info-val font-semibold" style="white-space: normal; word-break: break-word; overflow: visible;" title="${window.escapeHtmlAttr(appName)}">${window.escapeHtml(appName)}</span>
    </div>`;

  const metaRowsHtml = metaFields.map(f => `
    <div class="drawer-info-row">
      <span class="drawer-info-label">${window.escapeHtml(f.label)}</span>
      <span class="drawer-info-val" title="${window.escapeHtmlAttr(f.val)}">${window.escapeHtml(f.val)}</span>
    </div>`).join('');

  const infoCard = document.getElementById('appDrawerInfoCard');
  if (infoCard) {
    infoCard.replaceChildren(document.createRange().createContextualFragment(appRowHtml + metaRowsHtml));
  }

  const extContainer = document.getElementById('appDrawerExtendedContainer');
  if (extContainer) {
    extContainer.style.display = 'block';
    extContainer.style.height = 'auto';
    extContainer.style.flex = 'none';
    extContainer.style.marginBottom = 'auto';
    extContainer.innerHTML = `
      <div class="empty-state-row text-sm bg-slate" style="border-radius:8px;">
        <span>Loading regulatory details on-demand...</span>
      </div>`;
  }

  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'flex');

  let detailMap = appDetailCache.get(appId);
  let rateLimitMsg = '';

  if (!detailMap) {
    try {
      const sb = window.supabaseClient;
      if (!sb) throw new Error('Supabase client is not initialized.');
      const { data: res, error } = await sb.rpc('get_imds_application_detail', {
        p_app_id: appId
      });
      if (error) throw error;

      if (res?.status === 'rate_limited') {
        rateLimitMsg = res.message || 'Detail view rate limit exceeded. Please try again later.';
      } else if (res?.status === 'success' && res.extendedDetails) {
        detailMap = res.extendedDetails;
        appDetailCache.set(appId, detailMap);
      }
    } catch (e) {
      console.error("Failed to fetch application detail:", e);
    }
  }

  if (!detailMap) {
    if (extContainer) {
      if (rateLimitMsg) {
        extContainer.innerHTML = `<div style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; border-radius:8px; padding:16px; text-align:center; font-size:0.84rem; line-height:1.5;">⚠️ ${window.escapeHtml(rateLimitMsg)}</div>`;
      } else {
        extContainer.innerHTML = '<div class="text-danger p-4 text-center">Failed to load extended regulatory details.</div>';
      }
    }
    return;
  }

  if (currentAppDrawerCtx) {
    currentAppDrawerCtx.detailMap = detailMap;
  }
  syncAppDrawerFooterButtons('view', true);

  const detailRowsHtml = APP_EXTENDED_HEADERS.map(headerTitle => {
    let rawVal = detailMap[headerTitle] !== undefined ? detailMap[headerTitle] : '';
    let formattedVal = formatAppBlank(rawVal);
    if (/date|oj|after|before/i.test(headerTitle)) formattedVal = formatAppDateStr(formattedVal);

    const isEmpty = (!formattedVal || formattedVal === '-' || formattedVal === 'null');
    const contentHtml = isEmpty ? '' : renderClickableContent(formattedVal);

    return `<tr>
      <td class="drawer-matrix-label">📝 ${window.escapeHtml(headerTitle)}</td>
      <td class="drawer-matrix-val font-normal text-main" style="white-space:pre-wrap; word-break:break-word;">${contentHtml}</td>
    </tr>`;
  }).join('');

  if (extContainer) {
    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${detailRowsHtml}</tbody></table></div>`;
  }
}
window.openAppDetailsDrawer = openAppDetailsDrawer;

function openNewAppDrawer() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  const emptyBase = {
    appId: '', substanceGroup: '', appName: '', status: 'Active',
    regRef: '', limitVal: '', afterDate: '', beforeDate: '', kelvBeforeDate: '', riskLevel: ''
  };
  const emptyDetail = {};
  APP_EXTENDED_HEADERS.forEach(h => { emptyDetail[h] = ''; });

  currentAppDrawerCtx = {
    mode: 'create',
    realIdx: null,
    dbId: null,
    baseVals: emptyBase,
    detailMap: emptyDetail
  };
  syncAppDrawerFooterButtons('create', true);
  renderAppDrawerEditForm(emptyBase, emptyDetail);
  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'flex');
}
window.openNewAppDrawer = openNewAppDrawer;

function enterAppDrawerEditMode() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.mode !== 'view') return;
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  currentAppDrawerCtx.mode = 'edit';
  syncAppDrawerFooterButtons('edit', true);
  renderAppDrawerEditForm(currentAppDrawerCtx.baseVals, currentAppDrawerCtx.detailMap || {});
}
window.enterAppDrawerEditMode = enterAppDrawerEditMode;

function cancelAppDrawerEditMode() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.realIdx === null) {
    closeAppDrawer();
    return;
  }
  openAppDetailsDrawer(currentAppDrawerCtx.realIdx);
}
window.cancelAppDrawerEditMode = cancelAppDrawerEditMode;

async function saveAppDrawerForm() {
  if (!currentAppDrawerCtx) return;
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;

  const getVal = id => formatAppBlank(document.getElementById(id)?.value);
  const appId = getVal('editApp_appId');
  const application = getVal('editApp_application');

  if (!appId && !application) {
    alert('App ID 또는 Application 명칭을 입력해 주세요.');
    return;
  }

  const btnSave = document.getElementById('btnAppDrawerSave');
  if (btnSave) { btnSave.disabled = true; btnSave.textContent = 'Saving...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const payload = {
      p_id: currentAppDrawerCtx.mode === 'edit' ? currentAppDrawerCtx.dbId : null,
      p_app_id: appId,
      p_substance_group: getVal('editApp_substanceGroup'),
      p_application: application,
      p_status: getVal('editApp_status'),
      p_reg_reference: getVal('editApp_regRef'),
      p_limit_val: getVal('editApp_limit'),
      p_after_date: formatAppDateStr(getVal('editApp_after')),
      p_before_date: formatAppDateStr(getVal('editApp_before')),
      p_k_elv_before: formatAppDateStr(getVal('editApp_kelvBefore')),
      p_risk_level: getVal('editApp_risk'),
      p_elv_annex_conditions: getVal('editApp_ext_0'),
      p_kelv_decree_art9: getVal('editApp_ext_1'),
      p_kelv_ref: getVal('editApp_ext_2'),
      p_typical_uses: getVal('editApp_ext_3'),
      p_additional_notes: getVal('editApp_ext_4'),
      p_elv_oj_date: formatAppDateStr(getVal('editApp_ext_5')),
      p_amended_by: getVal('editApp_ext_6')
    };

    const { data: res, error } = await sb.rpc('upsert_imds_application', payload);
    if (error) throw error;

    if (res?.status === 'success') {
      appDetailCache.clear();
      await fetchApplicationData('', true);

      const savedId = res.id;
      const newIdx = appRowIds.indexOf(savedId);
      if (newIdx !== -1) {
        await openAppDetailsDrawer(newIdx);
      } else {
        closeAppDrawer();
      }
    } else {
      throw new Error(res?.message || 'Save failed.');
    }
  } catch (err) {
    console.error('saveAppDrawerForm Error:', err);
    alert(`저장 실패: ${err.message}`);
    if (btnSave) { btnSave.disabled = false; btnSave.textContent = '💾 Save'; }
  }
}
window.saveAppDrawerForm = saveAppDrawerForm;

async function deleteCurrentAppRecord() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.dbId === null) return;
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;

  const targetAppId = currentAppDrawerCtx.baseVals?.appId || '';
  if (!confirm(`App ID [${targetAppId}] 항목을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) {
    return;
  }

  const btnDel = document.getElementById('btnAppDrawerDelete');
  if (btnDel) { btnDel.disabled = true; btnDel.textContent = 'Deleting...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const { data: res, error } = await sb.rpc('delete_imds_application', {
      p_id: currentAppDrawerCtx.dbId
    });
    if (error) throw error;

    if (res?.status === 'success') {
      appDetailCache.clear();
      closeAppDrawer();
      await fetchApplicationData('', true);
    } else {
      throw new Error(res?.message || 'Delete failed.');
    }
  } catch (err) {
    console.error('deleteCurrentAppRecord Error:', err);
    alert(`삭제 실패: ${err.message}`);
  } finally {
    if (btnDel) { btnDel.disabled = false; btnDel.textContent = '🗑️ Delete'; }
  }
}
window.deleteCurrentAppRecord = deleteCurrentAppRecord;

const closeAppDrawer = () => {
  currentAppDrawerCtx = null;
  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'none');
};
window.closeAppDrawer = closeAppDrawer;

// =========================================================================
// 5-1. ADMIN BULK EXCEL DOWNLOAD & FULL REFRESH UPLOAD (17 COLUMNS)
// =========================================================================
const APP_FULL_EXCEL_HEADERS = [
  ...APP_LIGHT_HEADERS,
  ...APP_EXTENDED_HEADERS
];

function getKstNowStringForAppMeta() {
  const kst = new Date(Date.now() + 9 * 60 * 60 * 1000);
  return kst.toISOString().replace('T', ' ').substring(0, 19);
}

async function downloadApplicationExcel() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) {
    return alert('Admin permission required.');
  }
  if (typeof XLSX === 'undefined') {
    return alert('Excel export library is not loaded.');
  }

  const btn = document.getElementById('btnAppAdminDownload');
  const orgText = btn?.textContent || '📥 Download';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Exporting...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const { data, error } = await sb
      .from('ws_imds_applications')
      .select('app_id, substance_group, application, status, reg_reference, limit_val, after_date, before_date, k_elv_before, risk_level, elv_annex_conditions, kelv_decree_art9, kelv_ref, typical_uses, additional_notes, elv_oj_date, amended_by')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;

    const rows = (data || []).map(r => [
      formatAppBlank(r.app_id),
      formatAppBlank(r.substance_group),
      formatAppBlank(r.application),
      formatAppBlank(r.status),
      formatAppBlank(r.reg_reference),
      formatAppBlank(r.limit_val),
      formatAppDateStr(r.after_date),
      formatAppDateStr(r.before_date),
      formatAppDateStr(r.k_elv_before),
      formatAppBlank(r.risk_level),
      formatAppBlank(r.elv_annex_conditions),
      formatAppBlank(r.kelv_decree_art9),
      formatAppBlank(r.kelv_ref),
      formatAppBlank(r.typical_uses),
      formatAppBlank(r.additional_notes),
      formatAppDateStr(r.elv_oj_date),
      formatAppBlank(r.amended_by)
    ]);

    if (!rows.length) {
      return alert('No IMDS Application records found to export.');
    }

    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([APP_FULL_EXCEL_HEADERS, ...rows]);
    XLSX.utils.book_append_sheet(wb, ws, 'Applications');

    const now = new Date();
    const y = now.getFullYear();
    const m = String(now.getMonth() + 1).padStart(2, '0');
    const d = String(now.getDate()).padStart(2, '0');
    XLSX.writeFile(wb, `IMDS_Applications_${y}${m}${d}.xlsx`);
  } catch (err) {
    console.error('downloadApplicationExcel Error:', err);
    alert(`Download failed: ${err.message}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = orgText; }
  }
}

let parsedAppUploadRows = null;

function openAppUploadModal() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) {
    return alert('Admin permission required.');
  }
  parsedAppUploadRows = null;
  const inp = document.getElementById('appExcelFileInput');
  if (inp) inp.value = '';
  const titleEl = document.getElementById('appDropZoneTitle');
  if (titleEl) titleEl.innerHTML = 'Drag &amp; drop <code>IMDS_Applications_*.xlsx</code> here';
  const subEl = document.getElementById('appDropZoneSub');
  if (subEl) subEl.textContent = 'or click to browse file (uses the exact 17-column format exported by Download)';
  const sumBox = document.getElementById('appUploadSummaryBox');
  if (sumBox) { sumBox.innerHTML = ''; sumBox.style.display = 'none'; }
  const statBox = document.getElementById('appUploadStatusBox');
  if (statBox) { statBox.innerHTML = ''; statBox.style.display = 'none'; }
  const subBtn = document.getElementById('btnAppUploadSubmit');
  if (subBtn) { subBtn.style.display = 'none'; subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  document.getElementById('appUploadModal')?.style.setProperty('display', 'flex');
}

function closeAppUploadModal() {
  parsedAppUploadRows = null;
  document.getElementById('appUploadModal')?.style.setProperty('display', 'none');
}

function handleAppDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('appDropZone')?.classList.add('drag-over');
}

function handleAppDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('appDropZone')?.classList.remove('drag-over');
}

function handleAppDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('appDropZone')?.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) parseAppUploadFile(file);
}

function handleAppExcelFileInput(e) {
  const file = e.target?.files?.[0];
  if (file) parseAppUploadFile(file);
}

function parseAppUploadFile(file) {
  const sumBox = document.getElementById('appUploadSummaryBox');
  const statBox = document.getElementById('appUploadStatusBox');
  const subBtn = document.getElementById('btnAppUploadSubmit');
  parsedAppUploadRows = null;
  if (subBtn) subBtn.style.display = 'none';
  if (statBox) statBox.style.display = 'none';

  const showParseErr = msg => {
    if (sumBox) {
      sumBox.style.display = 'block';
      sumBox.innerHTML = `<span style="color:#dc2626; font-weight:600;">⚠️ ${window.escapeHtml(msg)}</span>`;
    }
  };

  if (typeof XLSX === 'undefined') return showParseErr('Excel parser library is not loaded.');
  if (!/\.xlsx$/i.test(file.name)) return showParseErr('Please upload a valid .xlsx file.');

  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const sheetName = wb.SheetNames.includes('Applications') ? 'Applications' : wb.SheetNames[0];
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '', raw: false });
      if (!aoa.length) return showParseErr('The uploaded sheet is empty.');

      let headerRowIdx = -1;
      for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        const norm = aoa[i].map(c => cleanStr(c));
        if (norm.includes('appid') && norm.includes('application')) {
          headerRowIdx = i;
          break;
        }
      }
      if (headerRowIdx === -1) {
        return showParseErr('Header row with "App ID" and "Application" columns was not found.');
      }

      const rawHeaderRow = aoa[headerRowIdx];
      const findCol = kwList => {
        for (const kw of kwList) {
          const idx = rawHeaderRow.findIndex(h => cleanStr(h) === kw);
          if (idx !== -1) return idx;
        }
        for (const kw of kwList) {
          const idx = rawHeaderRow.findIndex(h => cleanStr(h).includes(kw));
          if (idx !== -1) return idx;
        }
        return -1;
      };

      const colIdxMap = {
        app_id: findCol(['appid']),
        substance_group: findCol(['substancegroup']),
        application: findCol(['application']),
        status: findCol(['status']),
        reg_reference: findCol(['regreference', 'reference']),
        limit_val: findCol(['limit']),
        after_date: findCol(['after']),
        before_date: rawHeaderRow.findIndex(h => cleanStr(h).includes('before') && !cleanStr(h).includes('kelv')),
        k_elv_before: rawHeaderRow.findIndex(h => cleanStr(h).includes('kelv') && cleanStr(h).includes('before')),
        risk_level: findCol(['risklevel', 'risk']),
        elv_annex_conditions: findCol(['elvannexiiconditions', 'elvannex']),
        kelv_decree_art9: findCol(['kelvenforcementdecreeart92', 'decreeart9']),
        kelv_ref: findCol(['kelvref']),
        typical_uses: findCol(['typicalusesproducts', 'typicaluses']),
        additional_notes: findCol(['additionalnotes']),
        elv_oj_date: findCol(['elvojdate', 'ojdate']),
        amended_by: findCol(['amendedby'])
      };

      const records = [];
      for (let r = headerRowIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row || !row.length) continue;
        const getCell = idx => (idx >= 0 && row[idx] !== undefined && row[idx] !== null) ? String(row[idx]).trim() : '';

        const appId = getCell(colIdxMap.app_id);
        const appName = getCell(colIdxMap.application);
        if (!appId && !appName) continue;

        records.push({
          sort_order: records.length + 1,
          app_id: appId,
          substance_group: getCell(colIdxMap.substance_group),
          application: appName,
          status: getCell(colIdxMap.status),
          reg_reference: getCell(colIdxMap.reg_reference),
          limit_val: getCell(colIdxMap.limit_val),
          after_date: formatAppDateStr(getCell(colIdxMap.after_date)),
          before_date: formatAppDateStr(getCell(colIdxMap.before_date)),
          k_elv_before: formatAppDateStr(getCell(colIdxMap.k_elv_before)),
          risk_level: getCell(colIdxMap.risk_level),
          elv_annex_conditions: getCell(colIdxMap.elv_annex_conditions),
          kelv_decree_art9: getCell(colIdxMap.kelv_decree_art9),
          kelv_ref: getCell(colIdxMap.kelv_ref),
          typical_uses: getCell(colIdxMap.typical_uses),
          additional_notes: getCell(colIdxMap.additional_notes),
          elv_oj_date: formatAppDateStr(getCell(colIdxMap.elv_oj_date)),
          amended_by: getCell(colIdxMap.amended_by)
        });
      }

      if (!records.length) {
        return showParseErr('No valid Application rows found in the uploaded file.');
      }

      parsedAppUploadRows = records;

      const titleEl = document.getElementById('appDropZoneTitle');
      if (titleEl) titleEl.innerHTML = `📄 <strong>${window.escapeHtml(file.name)}</strong>`;
      const subEl = document.getElementById('appDropZoneSub');
      if (subEl) subEl.textContent = `Sheet: "${sheetName}" — Ready to refresh`;

      const activeCnt = records.filter(r => r.status.toLowerCase() === 'active').length;
      if (sumBox) {
        sumBox.style.display = 'block';
        sumBox.innerHTML = `
          <div style="font-weight:600; margin-bottom:4px;">Preview Summary</div>
          • <strong>Target Table:</strong> Replace ${applicationDataset.length.toLocaleString()} existing → <strong>${records.length.toLocaleString()}</strong> new records<br>
          • <strong>Status Breakdown:</strong> Active (${activeCnt.toLocaleString()}) / Others (${(records.length - activeCnt).toLocaleString()})
        `;
      }
      if (subBtn) subBtn.style.display = 'inline-flex';
    } catch (err) {
      console.error('parseAppUploadFile Error:', err);
      showParseErr(err?.message || 'Failed to parse Excel file.');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitAppParsedUpload() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin()) || !parsedAppUploadRows?.length) return;
  const sb = window.supabaseClient;
  if (!sb) return alert('Supabase client is not initialized.');

  const subBtn = document.getElementById('btnAppUploadSubmit');
  const statBox = document.getElementById('appUploadStatusBox');
  if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Refreshing...'; }
  if (statBox) {
    statBox.style.display = 'block';
    statBox.innerHTML = 'Synchronizing IMDS Applications with database...';
  }

  try {
    const { error: delErr } = await sb
      .from('ws_imds_applications')
      .delete()
      .gt('id', 0);
    if (delErr) throw delErr;

    const BATCH_SIZE = 200;
    for (let i = 0; i < parsedAppUploadRows.length; i += BATCH_SIZE) {
      const chunk = parsedAppUploadRows.slice(i, i + BATCH_SIZE);
      const { error: insErr } = await sb
        .from('ws_imds_applications')
        .insert(chunk);
      if (insErr) throw insErr;
    }

    const nowKst = getKstNowStringForAppMeta();
    const { error: metaErr } = await sb
      .from('ws_imds_meta')
      .upsert({
        meta_key: 'application',
        meta_value: { lastUpdated: nowKst }
      }, { onConflict: 'meta_key' });
    if (metaErr) console.warn('ws_imds_meta update warning:', metaErr);

    appDetailCache.clear();
    await fetchApplicationData('', true);
    closeAppUploadModal();
  } catch (err) {
    console.error('submitAppParsedUpload Error:', err);
    if (statBox) {
      statBox.style.display = 'block';
      statBox.innerHTML = `<span style="color:#dc2626; font-weight:600;">❌ ${window.escapeHtml(err?.message || 'Upload failed.')}</span>`;
    }
    if (subBtn) { subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  }
}

window.downloadApplicationExcel = downloadApplicationExcel;
window.openAppUploadModal = openAppUploadModal;
window.closeAppUploadModal = closeAppUploadModal;
window.handleAppDragOver = handleAppDragOver;
window.handleAppDragLeave = handleAppDragLeave;
window.handleAppDrop = handleAppDrop;
window.handleAppExcelFileInput = handleAppExcelFileInput;
window.submitAppParsedUpload = submitAppParsedUpload;

// =========================================================================
// 6. IMDS SUB-TAB CONTROLLER & GLOBAL WINDOW EXPORTS
// =========================================================================
function switchImdsSubTab(tab, btnElem) {
  document.querySelectorAll('#viewImds .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewImds .smelter-sub-pane').forEach(p => p.classList.remove('active'));

  const tabMap = {
    application:    { btn: 'btnImdsTabApp', pane: 'imdsSubPaneApplication' },
    guide:          { btn: 'btnImdsTabGuide', pane: 'imdsSubPaneGuide' },
    classification: { btn: 'btnImdsTabCls', pane: 'imdsSubPaneClassification' },
    ew:             { btn: 'btnImdsTabEw', pane: 'imdsSubPaneEw' }
  };
  const target = tabMap[tab] || tabMap.application;

  if (btnElem) {
    btnElem.classList.add('active');
  } else {
    document.getElementById(target.btn)?.classList.add('active');
  }

  document.getElementById(target.pane)?.classList.add('active');

  if (tab === 'guide' && typeof window.initImdsAppGuideModule === 'function') {
    window.initImdsAppGuideModule();
  } else if (tab === 'classification' && typeof window.initImdsClassificationModule === 'function') {
    window.initImdsClassificationModule();
  } else if (tab === 'ew' && typeof window.initImdsEwModule === 'function') {
    window.initImdsEwModule();
  }
}

window.switchImdsSubTab = switchImdsSubTab;
window.initApplicationModule = initApplicationModule;
window.fetchApplicationData = fetchApplicationData;
window.clearAppIndexedDB = clearAppIndexedDB;
window.copyAppIdToClipboard = copyAppIdToClipboard;
window.toggleAppSingleInsightCode = toggleAppSingleInsightCode;
window.toggleAppKeywordGroupFilter = toggleAppKeywordGroupFilter;
window.toggleKelvDiffAll = toggleKelvDiffAll;