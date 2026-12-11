/* =========================================================================
   a2MDS WORKSPACE - IMDS APPLICATION MODULE
   - Columns A~J (0~9): Lightweight Index in-memory loaded
   - Columns K~Q (10+): Proprietary Regulatory Conditions On-Demand per Click
   - Admin CRUD Drawer + 17-Column Bulk Excel Download & Full Refresh Upload
   ========================================================================= */
const appIdb = createIdbStore('a2MDS_ApplicationLog_DB', 5, 'applications');

const APP_LIGHT_HEADERS = [
  'App ID', 'Substance Group', 'Application', 'Status', 'Reg. Reference',
  'Limit', 'After', 'Before', 'K-ELV_Before', 'Risk Level'
];
const APP_EXTENDED_HEADERS = [
  'ELV Annex II (Conditions)',
  'K-ELV_Enforcement Decree Art. 9(2)',
  'K-ELV_Ref',
  'Typical Uses & Products',
  'Additional Notes',
  'ELV OJ date',
  'Amended by'
];
const APP_FULL_EXCEL_HEADERS = [...APP_LIGHT_HEADERS, ...APP_EXTENDED_HEADERS];
const APP_RELEASE_EXCEL_HEADERS = [
  'Release ID', 'Date', 'Description', 'ELV(R) Amendment', 'Link', 'Amendment Summary'
];

let appRawHeaders = [], appDisplayHeaders = [], applicationDataset = [], appRowIds = [];
let appTableFilters = [], appMultiSelectFilters = {}, appSelectedInsightCodes = new Set();
let appShiftGroupsMap = {}, appKelvDiffList = [];
let appCurrentPage = 1, appPageSize = 100, appFilteredIndices = [];
let appCurrentLastUpdated = '', appFilterDebounceTimer = null;

const appDetailCache = new Map();
let currentAppDrawerCtx = null;
let parsedAppUploadRows = null;
let parsedAppReleaseUploadRows = null;
let appReleaseLogRows = null;

// =========================================================================
// 1. HELPERS & FORMATTERS
// =========================================================================
const cleanAppStr = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const getAppHeaderIdx = kw => appRawHeaders.findIndex(h => cleanAppStr(h).includes(kw));
const toggleAppSummarySection = () => toggleSection('appSummaryBody', 'appSummaryToggleIcon', 'flex');

function formatAppDateStr(val) {
  const s = cleanVal(val);
  if (!s || s === 'null') return '';

  const isoMatch = s.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})(?:[T\s].*)?$/);
  if (isoMatch) {
    return `${isoMatch[1]}-${String(isoMatch[2]).padStart(2, '0')}-${String(isoMatch[3]).padStart(2, '0')}`;
  }

  const shortYearMatch = s.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{2})(?:[T\s].*)?$/);
  if (shortYearMatch) {
    const p1 = parseInt(shortYearMatch[1], 10), p2 = parseInt(shortYearMatch[2], 10);
    const month = p1 > 12 ? p2 : p1, day = p1 > 12 ? p1 : p2;
    const yy = parseInt(shortYearMatch[3], 10);
    const fullYear = yy >= 70 ? 1900 + yy : 2000 + yy;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${fullYear}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  const euMatch = s.match(/^(\d{1,2})[-\/\.](\d{1,2})[-\/\.](\d{4})(?:[T\s].*)?$/);
  if (euMatch) {
    const p1 = parseInt(euMatch[1], 10), p2 = parseInt(euMatch[2], 10);
    const day = p2 > 12 ? p2 : p1, month = p2 > 12 ? p1 : p2;
    if (month >= 1 && month <= 12 && day >= 1 && day <= 31) {
      return `${euMatch[3]}-${String(month).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
    }
  }

  if (/^\d{5}$/.test(s)) {
    const dSerial = new Date(Math.round((parseInt(s, 10) - 25569) * 86400 * 1000));
    if (!isNaN(dSerial.getTime())) return dSerial.toISOString().slice(0, 10);
  }

  const d = new Date(s);
  return !isNaN(d.getTime()) && s.length >= 8 ? d.toISOString().slice(0, 10) : s;
}

function formatAppLimitStr(val) {
  const s = cleanVal(val);
  if (!s) return '';
  if (s.includes('%')) return s;
  const num = parseFloat(s);
  return !isNaN(num) ? `${num > 0 && num < 1 ? Number((num * 100).toFixed(4)) : num}%` : s;
}

const APP_STATUS_MAP = {
  active: { cls: 'status-badge-active', chipCls: 'status-chip-active', style: 'color:var(--primary-green); font-weight:400;' }
};
const getStatusStyleInfo = v => APP_STATUS_MAP[trimVal(v).toLowerCase()] || { cls: 'status-badge-normal', chipCls: 'tag', style: 'color:var(--text-body); font-weight:400;' };

const APP_RISK_MAP = {
  high: { cls: 'risk-badge-high', chipCls: 'risk-chip-high', style: 'color:var(--danger-red); font-weight:400;' },
  medium: { cls: 'risk-badge-medium', chipCls: 'risk-chip-medium', style: 'color:#d97706; font-weight:400;' },
  med: { cls: 'risk-badge-medium', chipCls: 'risk-chip-medium', style: 'color:#d97706; font-weight:400;' },
  low: { cls: 'risk-badge-low', chipCls: 'risk-chip-low', style: 'color:var(--primary-green); font-weight:400;' }
};
const getRiskStyleInfo = v => APP_RISK_MAP[trimVal(v).toLowerCase()] || { cls: 'risk-badge-muted', chipCls: 'risk-chip-muted', style: 'color:var(--text-muted); font-weight:400;' };

const copyAppIdToClipboard = (id, el, ev) => copyTextToClipboard(id, el, ev);

async function clearAppIndexedDB() {
  await appIdb.clear();
  for (const fn of ['clearAppGuideIndexedDB', 'clearClsIndexedDB', 'clearEwIndexedDB']) {
    if (typeof window[fn] === 'function') {
      try { await window[fn](); } catch (e) {}
    }
  }
}

// =========================================================================
// 2. INITIALIZATION & SUPABASE SYNC
// =========================================================================
function updateAppAdminUI() {
  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  ['btnAppAdminAdd', 'btnAppAdminUpload', 'btnAppAdminDownload'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? 'inline-flex' : 'none';
  });
}

async function initApplicationModule() {
  updateAppAdminUI();
  const cached = await appIdb.load();
  if (cached?.rows?.length && Array.isArray(cached.rowIds) && cached.rowIds.length === cached.rows.length) {
    appRawHeaders = cached.headers?.length ? cached.headers : APP_LIGHT_HEADERS;
    applicationDataset = cached.rows;
    window.applicationDataset = applicationDataset;
    appRowIds = cached.rowIds;
    appCurrentLastUpdated = cached.lastUpdated || '';
    setupAppHeadersAndBuildTable();
    filterAppTableRows();
    await fetchApplicationData('', false);
  } else {
    await fetchApplicationData('', true);
  }
}

async function fetchApplicationData(_authOverride = '', forceReload = false) {
  updateAppAdminUI();
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const { data: metaRow, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_value')
      .eq('meta_key', 'application')
      .maybeSingle();
    if (metaErr) throw metaErr;

    const serverLastUpdated = trimVal(metaRow?.meta_value?.lastUpdated);
    if (!forceReload && appCurrentLastUpdated && serverLastUpdated && appCurrentLastUpdated === serverLastUpdated && applicationDataset.length > 0 && appRowIds.length === applicationDataset.length) {
      return;
    }

    const { data: rowsData, error: rowsErr } = await sb
      .from('ws_imds_applications_light')
      .select('id, app_id, substance_group, application, status, reg_reference, limit_val, after_date, before_date, k_elv_before, risk_level')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (rowsErr) throw rowsErr;

    const mappedRows = [], mappedIds = [];
    (rowsData || []).forEach(r => {
      mappedIds.push(r.id);
      mappedRows.push([
        trimVal(r.app_id), trimVal(r.substance_group), trimVal(r.application), trimVal(r.status),
        trimVal(r.reg_reference), trimVal(r.limit_val), trimVal(r.after_date), trimVal(r.before_date),
        trimVal(r.k_elv_before), trimVal(r.risk_level)
      ]);
    });

    appRawHeaders = [...APP_LIGHT_HEADERS];
    applicationDataset = mappedRows;
    window.applicationDataset = applicationDataset;
    appRowIds = mappedIds;
    appCurrentLastUpdated = serverLastUpdated;

    await appIdb.save({ headers: appRawHeaders, rows: applicationDataset, rowIds: appRowIds, lastUpdated: appCurrentLastUpdated });
    setupAppHeadersAndBuildTable();
    filterAppTableRows();
  } catch (e) {
    console.error('fetchApplicationData Error:', e);
  }
}

// =========================================================================
// 3. TABLE SHELL, INSIGHTS & CASCADING MULTISELECT FILTERS
// =========================================================================
function getAppColumnClass(colName, idx) {
  const c = cleanAppStr(colName);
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
  appDisplayHeaders = appRawHeaders.slice(0, 10);
  appTableFilters = Array(appDisplayHeaders.length).fill('');
  appMultiSelectFilters = {};
  appSelectedInsightCodes.clear();

  const table = document.getElementById('appDataTable');
  const headRow = document.getElementById('appTableHeadRow');
  const filterRow = document.getElementById('appTableFilterRow');
  if (!table || !headRow || !filterRow) return;

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  appDisplayHeaders.forEach((colName, idx) => {
    const cls = getAppColumnClass(colName, idx);
    const isMulti = /status|substan|limit|risk/.test(cleanAppStr(colName));
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}">${escapeHtml(colName)}</th>`;

    if (isMulti) {
      appMultiSelectFilters[idx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="appMsBtn_${idx}" onclick="toggleAppDropdown(${idx})">
              <span class="multiselect-btn-text" id="appMsText_${idx}">All</span>
              <span class="text-xs text-muted">▼</span>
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

function getAppAvailableRows(excludeIdx = -1) {
  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));
  return applicationDataset.filter(row => {
    if (appSelectedInsightCodes.size > 0 && !appSelectedInsightCodes.has(trimVal(row[appIdIdx]))) return false;
    for (let i = 0; i < appTableFilters.length; i++) {
      if (appTableFilters[i] && !trimVal(row[i]).toLowerCase().includes(appTableFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(appMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === excludeIdx || !selectedSet.size) continue;
      const cellVal = trimVal(row[i]);
      if (!cellVal ? !selectedSet.has('(blank)') : !selectedSet.has(cellVal)) return false;
    }
    return true;
  });
}

function syncAppDropdownUI(idx) {
  const set = appMultiSelectFilters[idx] || new Set();
  WsDropdown.syncLabel(`appMsText_${idx}`, set, `appChkAll_${idx}`);
  document.querySelectorAll(`.insight-chip[data-col="${idx}"]`).forEach(c => {
    c.classList.toggle('active', set.has(c.getAttribute('data-tag')));
  });
}

function toggleAppDropdown(idx) {
  WsDropdown.toggle(`appMsDropdown_${idx}`, `appMsBtn_${idx}`, dd => {
    if (!appMultiSelectFilters[idx]) appMultiSelectFilters[idx] = new Set();
    const currentSet = appMultiSelectFilters[idx];
    const uniqueSet = new Set();
    let hasBlank = false;

    getAppAvailableRows(idx).forEach(row => {
      const val = trimVal(row[idx]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort();
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    syncAppDropdownUI(idx);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `appChkAll_${idx}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        syncAppDropdownUI(idx);
        appCurrentPage = 1;
        filterAppTableRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        syncAppDropdownUI(idx);
        appCurrentPage = 1;
        filterAppTableRows();
      }
    });
  });
}

function populateAppDropdownFiltersAndWatchlist() {
  const uniqueCounts = {};
  Object.keys(appMultiSelectFilters).forEach(k => {
    const idx = parseInt(k, 10);
    uniqueCounts[idx] = {};
    getAppAvailableRows(idx).forEach(row => {
      const val = trimVal(row[idx]);
      if (val) uniqueCounts[idx][val] = (uniqueCounts[idx][val] || 0) + 1;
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
  const badge = document.getElementById(badgeId);
  if (badge) badge.textContent = `${keys.length.toLocaleString()} types`;

  container.innerHTML = keys.length
    ? keys.map(k => {
        const chipCls = typeCategory === 'status' ? getStatusStyleInfo(k).chipCls : (typeCategory === 'risk' ? getRiskStyleInfo(k).chipCls : 'tag');
        return `<span class="insight-chip ${chipCls} ${appMultiSelectFilters[colIdx]?.has(k) ? 'active' : ''}" data-col="${colIdx}" data-tag="${escapeHtmlAttr(k)}" onclick="applyAppSingleTagFilter(${colIdx}, this.getAttribute('data-tag'))">${escapeHtml(k)} <span class="insight-chip-badge">${counts[k]}</span></span>`;
      }).join('')
    : '<span class="text-sm text-muted">No records</span>';
}

function classifyShiftCategory(text, appId = '') {
  const raw = trimVal(text), idStr = trimVal(appId).toLowerCase();
  if (!raw || /^https?:\/\//i.test(raw)) return null;
  const lines = raw.split(/[\r\n]+/).map(s => s.trim()).filter(s => s && !/^https?:\/\//i.test(s));
  if (lines.every(s => /^(\d+(\([a-z0-9]+\))*[\s,\/-]*)+$/i.test(s)) && idStr !== 'new') return null;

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
  const fContainer = document.getElementById('appFutureTagsContainer');
  const sContainer = document.getElementById('appShiftTagsContainer');
  const kContainer = document.getElementById('appKelvDiffTagsContainer');
  if (!fContainer || !sContainer) return;

  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));
  const beforeIdx = appRawHeaders.findIndex(h => cleanAppStr(h).includes('before') && !cleanAppStr(h).includes('kelv'));
  const kelvBeforeIdx = appRawHeaders.findIndex(h => cleanAppStr(h).includes('kelv') && cleanAppStr(h).includes('before'));
  const refColIdx = appRawHeaders.findIndex(h => cleanAppStr(h).includes('reference') || cleanAppStr(h).includes('ref'));

  const todayStr = getKstDateOnly();
  const futureCodes = [], kelvDiffCodes = [], recordedShiftIds = new Set();
  appShiftGroupsMap = {};

  applicationDataset.forEach(row => {
    const appId = trimVal(row[appIdIdx]);
    if (!appId) return;

    if (beforeIdx !== -1) {
      const bDate = formatAppDateStr(row[beforeIdx]);
      if (bDate && bDate > todayStr && !futureCodes.some(f => f.id === appId)) futureCodes.push({ id: appId, date: bDate });
    }

    const refVal = trimVal(row[refColIdx !== -1 ? refColIdx : 4]);
    const catKey = classifyShiftCategory(refVal, appId);
    if (catKey) {
      if (!appShiftGroupsMap[catKey]) appShiftGroupsMap[catKey] = [];
      if (!appShiftGroupsMap[catKey].includes(appId)) appShiftGroupsMap[catKey].push(appId);
      recordedShiftIds.add(appId);
    }

    if (beforeIdx !== -1 && kelvBeforeIdx !== -1) {
      const normBefore = formatAppDateStr(row[beforeIdx]) || cleanVal(row[beforeIdx]);
      const normKelv = formatAppDateStr(row[kelvBeforeIdx]) || cleanVal(row[kelvBeforeIdx]);
      if ((normBefore || normKelv) && normBefore !== normKelv && !kelvDiffCodes.some(k => k.id === appId)) {
        kelvDiffCodes.push({ id: appId, ref: cleanVal(refVal) || `ID ${appId}`, euDate: normBefore || '-', kelvDate: normKelv || '-' });
      }
    }
  });

  document.getElementById('appFutureCountBadge').textContent = `${futureCodes.length.toLocaleString()} codes`;
  fContainer.innerHTML = futureCodes.length
    ? futureCodes.map(f => `<span class="insight-chip tag ${appSelectedInsightCodes.has(f.id) ? 'active' : ''}" data-appid="${escapeHtmlAttr(f.id)}" title="Expires Before: ${f.date}" onclick="toggleAppSingleInsightCode(this.getAttribute('data-appid'))">ID ${escapeHtml(f.id)} <span class="insight-chip-badge" style="background:#e0f2fe; color:#0369a1;">${f.date}</span></span>`).join('')
    : '<span class="text-sm text-muted">No future expiring codes recorded.</span>';

  document.getElementById('appShiftCountBadge').textContent = `${recordedShiftIds.size.toLocaleString()} codes`;
  const fixedKeys = ['New', 'Deleted', 'Date Changed', 'REACH', 'IMDS', 'No Longer Exist'];
  const orderedKeys = [...fixedKeys, ...Object.keys(appShiftGroupsMap).filter(k => !fixedKeys.includes(k)).sort()].filter(k => appShiftGroupsMap[k]?.length);

  sContainer.innerHTML = orderedKeys.length
    ? orderedKeys.map(grp => {
        const list = appShiftGroupsMap[grp];
        const isAll = list.length && list.every(id => appSelectedInsightCodes.has(id));
        return `<span class="insight-chip tag ${isAll ? 'active' : ''}" data-shift-group="${escapeHtmlAttr(grp)}" title="Filter IDs: ${escapeHtmlAttr(list.join(', '))}" onclick="toggleAppKeywordGroupFilter(this.getAttribute('data-shift-group'))">${escapeHtml(grp)} <span class="insight-chip-badge">${list.length}</span></span>`;
      }).join('')
    : '<span class="text-sm text-muted">No regulatory changes recorded.</span>';

  appKelvDiffList = kelvDiffCodes;
  if (kContainer) {
    document.getElementById('appKelvDiffCountBadge').textContent = `${kelvDiffCodes.length.toLocaleString()} codes`;
    kContainer.innerHTML = kelvDiffCodes.length
      ? kelvDiffCodes.map(k => `<span class="insight-chip tag ${appSelectedInsightCodes.has(k.id) ? 'active' : ''}" data-appid="${escapeHtmlAttr(k.id)}" title="EU: ${k.euDate} vs K-ELV: ${k.kelvDate}" onclick="toggleAppSingleInsightCode(this.getAttribute('data-appid'))">${escapeHtml(k.ref)} <span class="insight-chip-badge" style="background:#fee2e2; color:#dc2626;">${escapeHtml(k.kelvDate)}</span></span>`).join('')
      : '<span class="text-sm text-muted">No differences identified.</span>';
  }
}

function toggleAppKeywordGroupFilter(grp) {
  const ids = appShiftGroupsMap[grp] || [];
  const isAll = ids.length && ids.every(id => appSelectedInsightCodes.has(id));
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
  const isAll = allIds.every(id => appSelectedInsightCodes.has(id));
  allIds.forEach(id => isAll ? appSelectedInsightCodes.delete(id) : appSelectedInsightCodes.add(id));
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

function applyAppSingleTagFilter(colIdx, val) {
  if (!appMultiSelectFilters[colIdx]) return;
  appMultiSelectFilters[colIdx].has(val) ? appMultiSelectFilters[colIdx].delete(val) : appMultiSelectFilters[colIdx].add(val);
  syncAppDropdownUI(colIdx);
  appCurrentPage = 1;
  filterAppTableRows();
}

function onAppFilterChange(idx, val) {
  appTableFilters[idx] = val.toLowerCase().trim();
  appCurrentPage = 1;
  clearTimeout(appFilterDebounceTimer);
  appFilterDebounceTimer = setTimeout(filterAppTableRows, 120);
}

function filterAppTableRows() {
  appFilteredIndices = [];
  const appIdIdx = Math.max(0, getAppHeaderIdx('appid'));

  applicationDataset.forEach((row, rIdx) => {
    if (appSelectedInsightCodes.size > 0 && !appSelectedInsightCodes.has(trimVal(row[appIdIdx]))) return;
    for (let i = 0; i < appTableFilters.length; i++) {
      if (appTableFilters[i] && !trimVal(row[i]).toLowerCase().includes(appTableFilters[i])) return;
    }
    for (const [idxStr, selectedSet] of Object.entries(appMultiSelectFilters)) {
      if (!selectedSet.size) continue;
      const cellVal = trimVal(row[parseInt(idxStr, 10)]);
      if (!cellVal ? !selectedSet.has('(blank)') : !selectedSet.has(cellVal)) return;
    }
    appFilteredIndices.push(rIdx);
  });

  populateAppDropdownFiltersAndWatchlist();
  renderAppCurrentPage();
}

function renderAppCurrentPage() {
  const tbody = document.getElementById('appTableDataBody');
  if (!tbody) return;

  const total = appFilteredIndices.length;
  const totalPages = Math.ceil(total / appPageSize) || 1;
  appCurrentPage = Math.max(1, Math.min(appCurrentPage, totalPages));
  const start = (appCurrentPage - 1) * appPageSize;
  const end = Math.min(start + appPageSize, total);

  let html = '';
  for (let i = start; i < end; i++) {
    const realIdx = appFilteredIndices[i], row = applicationDataset[realIdx];
    html += '<tr>' + appDisplayHeaders.map((colName, cIdx) => {
      let val = trimVal(row[cIdx]);
      const cls = getAppColumnClass(colName, cIdx);
      const c = cleanAppStr(colName);

      if (c.includes('after') || c.includes('before')) val = formatAppDateStr(val);
      else if (c.includes('limit')) val = formatAppLimitStr(val);

      const safeVal = escapeHtml(val), safeAttr = escapeHtmlAttr(val);

      if (cIdx === 0 || c.includes('appid') || c === 'id') {
        return `<td class="data-cell text-center ${cls}"><span class="clickable-cid" onclick="copyAppIdToClipboard('${safeAttr}', this, event)" data-tooltip="Click to copy">${safeVal}</span></td>`;
      }
      if (c.includes('name') || c === 'application') {
        return `<td class="data-cell ${cls}"><div class="flex-between gap-1" style="width:100%; min-width:0;"><span class="cell-ellipsis" style="flex:1;" title="${safeAttr}">${safeVal}</span><button type="button" class="btn-view-drawer" onclick="openAppDetailsDrawer(${realIdx})" data-tooltip="Click to View Details">📑</button></div></td>`;
      }
      if (c.includes('status')) {
        return val ? `<td class="data-cell text-center ${cls}" style="${getStatusStyleInfo(val).style}" title="${safeAttr}">${safeVal}</td>` : `<td class="data-cell text-center ${cls}"></td>`;
      }
      if (c.includes('risk')) {
        return val ? `<td class="data-cell text-center ${cls}" style="${getRiskStyleInfo(val).style}" title="${safeAttr}">${safeVal}</td>` : `<td class="data-cell text-center ${cls}"></td>`;
      }

      const isSubstGroup = cls === 'col-app-group' || c.includes('substan');
      return `<td class="data-cell ${isSubstGroup ? 'text-left' : 'text-center'} ${cls}" ${isSubstGroup ? 'style="padding-left:8px;"' : ''} title="${safeAttr}">${safeVal}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || '<tr><td colspan="10" class="empty-state-row text-sm">No matching records found.</td></tr>';
  const badge = document.getElementById('appViewerBadgeCount');
  if (badge) badge.textContent = `Showing ${total.toLocaleString()} of ${applicationDataset.length.toLocaleString()} applications`;
  syncPaginationUI({ infoId: 'appPageInfoDisplay', prevId: 'btnAppPrevPage', nextId: 'btnAppNextPage', page: appCurrentPage, totalPages });
}

const goToAppPage = p => { appCurrentPage = p; renderAppCurrentPage(); };
const changeAppPageSize = s => { appPageSize = parseInt(s, 10) || 100; appCurrentPage = 1; renderAppCurrentPage(); };

function resetAppFilters() {
  document.querySelectorAll('#appTableFilterRow .filter-input').forEach(i => { i.value = ''; });
  appTableFilters = Array(appDisplayHeaders.length).fill('');
  appSelectedInsightCodes.clear();
  syncAllInsightUIStates();
  Object.keys(appMultiSelectFilters).forEach(idx => {
    appMultiSelectFilters[idx].clear();
    syncAppDropdownUI(idx);
  });
  appCurrentPage = 1;
  filterAppTableRows();
}

// =========================================================================
// 4. ON-DEMAND APPLICATION DETAILS DRAWER & ADMIN CRUD
// =========================================================================
function syncAppDrawerFooterButtons(mode, hasDetailLoaded = true) {
  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  const show = (id, vis) => { const el = document.getElementById(id); if (el) el.style.display = vis ? 'inline-flex' : 'none'; };

  if (!isAdmin) {
    ['btnAppDrawerDelete', 'btnAppDrawerEdit', 'btnAppDrawerCancelEdit', 'btnAppDrawerSave'].forEach(id => show(id, false));
    show('btnAppDrawerClose', true);
    return;
  }

  show('btnAppDrawerDelete', mode === 'view' || mode === 'edit');
  show('btnAppDrawerEdit', mode === 'view');
  show('btnAppDrawerCancelEdit', mode === 'edit');
  show('btnAppDrawerSave', mode === 'edit' || mode === 'create');
  show('btnAppDrawerClose', mode === 'view' || mode === 'create');

  const btnEdit = document.getElementById('btnAppDrawerEdit');
  if (btnEdit) btnEdit.disabled = !hasDetailLoaded;
  const btnSave = document.getElementById('btnAppDrawerSave');
  if (btnSave) { btnSave.disabled = false; btnSave.textContent = '💾 Save'; }
}

function renderAppDrawerEditForm(baseVals, detailMap) {
  const titleEl = document.getElementById('appDrawerTitle');
  if (titleEl) {
    titleEl.innerHTML = currentAppDrawerCtx?.mode === 'create'
      ? '➕ Add New Application Code'
      : `✏️ Edit App ID: <strong>${escapeHtml(baseVals.appId)}</strong>`;
  }

  const infoCard = document.getElementById('appDrawerInfoCard');
  if (infoCard) {
    const basicInputs = [
      { id: 'editApp_appId', label: 'App ID *', val: baseVals.appId, ph: 'e.g. 1(a)' },
      { id: 'editApp_substanceGroup', label: 'Substance Group', val: baseVals.substanceGroup, ph: 'e.g. Lead' },
      { id: 'editApp_status', label: 'Status', val: baseVals.status, ph: 'e.g. Active / Expired' },
      { id: 'editApp_limit', label: 'Limit', val: baseVals.limitVal, ph: 'e.g. 0.1% / 0.35%' },
      { id: 'editApp_regRef', label: 'Reg. Reference', val: baseVals.regRef, ph: 'e.g. 2(c)(i)' },
      { id: 'editApp_risk', label: 'Risk Level', val: baseVals.riskLevel, ph: 'High / Medium / Low' },
      { id: 'editApp_after', label: 'After', val: baseVals.afterDate, ph: 'YYYY-MM-DD' },
      { id: 'editApp_before', label: 'Before', val: baseVals.beforeDate, ph: 'YYYY-MM-DD' },
      { id: 'editApp_kelvBefore', label: 'K-ELV_Before', val: baseVals.kelvBeforeDate, ph: 'YYYY-MM-DD' }
    ];

    infoCard.innerHTML = `
      <div class="drawer-info-row mb-1" style="grid-column:1/-1; flex-direction:column; align-items:stretch; gap:4px; border-bottom:1px dashed var(--border-gray); padding-bottom:10px;">
        <span class="drawer-info-label">Application *</span>
        <textarea id="editApp_application" class="tbl-textarea-details" style="min-height:54px;" placeholder="Enter full application description...">${escapeHtml(baseVals.appName)}</textarea>
      </div>` +
      basicInputs.map(f => `
        <div class="drawer-info-row" style="flex-direction:column; align-items:stretch; gap:3px;">
          <span class="drawer-info-label">${escapeHtml(f.label)}</span>
          <input type="text" id="${f.id}" class="tbl-input-text" value="${escapeHtmlAttr(f.val)}" placeholder="${escapeHtmlAttr(f.ph)}">
        </div>`).join('');
  }

  const extContainer = document.getElementById('appDrawerExtendedContainer');
  if (extContainer) {
    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${APP_EXTENDED_HEADERS.map((h, idx) => {
      const rawVal = trimVal(detailMap?.[h]);
      const field = /date|oj|amended/i.test(h)
        ? `<input type="text" id="editApp_ext_${idx}" class="tbl-input-text" value="${escapeHtmlAttr(rawVal)}">`
        : `<textarea id="editApp_ext_${idx}" class="tbl-textarea-details" style="min-height:56px;">${escapeHtml(rawVal)}</textarea>`;
      return `<tr><td class="drawer-matrix-label">📝 ${escapeHtml(h)}</td><td class="drawer-matrix-val">${field}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
}

async function openAppDetailsDrawer(realIdx) {
  const row = applicationDataset[realIdx];
  if (!row) return;
  const dbId = appRowIds[realIdx] ?? null;

  const findVal = (kws, isDate = false, isLimit = false) => {
    const idx = (Array.isArray(kws) ? kws : [kws]).map(getAppHeaderIdx).find(i => i !== -1) ?? -1;
    if (idx === -1) return '';
    const v = trimVal(row[idx]);
    return isDate ? formatAppDateStr(v) : (isLimit ? formatAppLimitStr(v) : v);
  };

  const appIdIdx = getAppHeaderIdx('appid');
  const appId = trimVal(appIdIdx !== -1 ? row[appIdIdx] : row[0]);
  const appName = findVal(['application', 'name']);
  const statusVal = findVal('status');
  const substanceGroup = findVal(['substan', 'group']);
  const afterDate = findVal('after', true);
  const beforeIdx = appRawHeaders.findIndex(h => cleanAppStr(h).includes('before') && !cleanAppStr(h).includes('kelv'));
  const kelvBeforeIdx = appRawHeaders.findIndex(h => cleanAppStr(h).includes('kelv') && cleanAppStr(h).includes('before'));
  const beforeDate = beforeIdx !== -1 ? formatAppDateStr(row[beforeIdx]) : '';
  const kelvBeforeDate = kelvBeforeIdx !== -1 ? formatAppDateStr(row[kelvBeforeIdx]) : '';
  const limitVal = findVal(['limit', 'mcv', 'threshold'], false, true);
  const riskLevel = findVal(['risk', 'risklevel']);
  const regRef = findVal(['reference', 'ref', 'elvr', 'regref']);

  currentAppDrawerCtx = {
    mode: 'view', realIdx, dbId,
    baseVals: { appId, substanceGroup, appName, status: statusVal, regRef, limitVal, afterDate, beforeDate, kelvBeforeDate, riskLevel },
    detailMap: null
  };
  syncAppDrawerFooterButtons('view', false);

  const sInfo = getStatusStyleInfo(statusVal), rInfo = getRiskStyleInfo(riskLevel);
  const titleEl = document.getElementById('appDrawerTitle');
  if (titleEl) {
    titleEl.innerHTML = `📑 App ID: <strong>${escapeHtml(appId)}</strong>`
      + (statusVal ? `<span class="${sInfo.cls}" style="margin-left:8px; font-size:0.8rem; padding:2px 8px; ${sInfo.style}">Status: ${escapeHtml(statusVal)}</span>` : '')
      + (riskLevel ? `<span class="${rInfo.cls}" style="margin-left:6px; font-size:0.8rem; padding:2px 8px; ${rInfo.style}">Risk: ${escapeHtml(riskLevel)}</span>` : '');
  }

  const metaFields = [
    { label: 'Substance Group', val: substanceGroup }, { label: 'Limit', val: limitVal },
    { label: 'Reg. Reference', val: regRef }, { label: 'After', val: afterDate },
    { label: 'Before', val: beforeDate }, { label: 'K-ELV_Before', val: kelvBeforeDate }
  ];

  const infoCard = document.getElementById('appDrawerInfoCard');
  if (infoCard) {
    infoCard.innerHTML = `
      <div class="drawer-info-row mb-1" style="grid-column:1/-1; align-items:flex-start; line-height:1.45; border-bottom:1px dashed var(--border-gray); padding-bottom:8px;">
        <span class="drawer-info-label" style="margin-top:1px;">Application</span>
        <span class="drawer-info-val font-semibold" style="white-space:normal; word-break:break-word; overflow:visible;" title="${escapeHtmlAttr(appName)}">${escapeHtml(appName)}</span>
      </div>` +
      metaFields.map(f => `<div class="drawer-info-row"><span class="drawer-info-label">${escapeHtml(f.label)}</span><span class="drawer-info-val" title="${escapeHtmlAttr(f.val)}">${escapeHtml(f.val)}</span></div>`).join('');
  }

  const extContainer = document.getElementById('appDrawerExtendedContainer');
  if (extContainer) {
    extContainer.innerHTML = '<div class="empty-state-row text-sm bg-slate" style="border-radius:8px;"><span>Loading regulatory details on-demand...</span></div>';
  }
  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'flex');

  let detailMap = appDetailCache.get(appId);
  let rateLimitMsg = '';
  if (!detailMap) {
    try {
      const sb = window.supabaseClient;
      if (!sb) throw new Error('Supabase client is not initialized.');
      const { data: res, error } = await sb.rpc('get_imds_application_detail', { p_app_id: appId });
      if (error) throw error;
      if (res?.status === 'rate_limited') rateLimitMsg = res.message || 'Detail view rate limit exceeded. Please try again later.';
      else if (res?.status === 'success' && res.extendedDetails) { detailMap = res.extendedDetails; appDetailCache.set(appId, detailMap); }
    } catch (e) { console.error('Failed to fetch application detail:', e); }
  }

  if (!detailMap) {
    if (extContainer) {
      extContainer.innerHTML = rateLimitMsg
        ? `<div style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; border-radius:8px; padding:16px; text-align:center; font-size:0.84rem;">⚠️ ${escapeHtml(rateLimitMsg)}</div>`
        : '<div class="text-danger p-2 text-center">Failed to load extended regulatory details.</div>';
    }
    return;
  }

  if (currentAppDrawerCtx) currentAppDrawerCtx.detailMap = detailMap;
  syncAppDrawerFooterButtons('view', true);

  if (extContainer) {
    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${APP_EXTENDED_HEADERS.map(h => {
      let val = trimVal(detailMap[h]);
      if (/date|oj|after|before/i.test(h)) val = formatAppDateStr(val);
      return `<tr><td class="drawer-matrix-label">📝 ${escapeHtml(h)}</td><td class="drawer-matrix-val">${renderClickableContent(val)}</td></tr>`;
    }).join('')}</tbody></table></div>`;
  }
}

function openNewAppDrawer() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  const emptyBase = { appId: '', substanceGroup: '', appName: '', status: 'Active', regRef: '', limitVal: '', afterDate: '', beforeDate: '', kelvBeforeDate: '', riskLevel: '' };
  const emptyDetail = Object.fromEntries(APP_EXTENDED_HEADERS.map(h => [h, '']));
  currentAppDrawerCtx = { mode: 'create', realIdx: null, dbId: null, baseVals: emptyBase, detailMap: emptyDetail };
  syncAppDrawerFooterButtons('create', true);
  renderAppDrawerEditForm(emptyBase, emptyDetail);
  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'flex');
}

function enterAppDrawerEditMode() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.mode !== 'view' || !(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  currentAppDrawerCtx.mode = 'edit';
  syncAppDrawerFooterButtons('edit', true);
  renderAppDrawerEditForm(currentAppDrawerCtx.baseVals, currentAppDrawerCtx.detailMap || {});
}

function cancelAppDrawerEditMode() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.realIdx === null) closeAppDrawer();
  else openAppDetailsDrawer(currentAppDrawerCtx.realIdx);
}

async function saveAppDrawerForm() {
  if (!currentAppDrawerCtx || !(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  const getV = id => trimVal(document.getElementById(id)?.value);
  const appId = getV('editApp_appId'), application = getV('editApp_application');
  if (!appId && !application) return alert('App ID 또는 Application 명칭을 입력해 주세요.');

  const btnSave = document.getElementById('btnAppDrawerSave');
  if (btnSave) { btnSave.disabled = true; btnSave.textContent = 'Saving...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');
    const { data: res, error } = await sb.rpc('upsert_imds_application', {
      p_id: currentAppDrawerCtx.mode === 'edit' ? currentAppDrawerCtx.dbId : null,
      p_app_id: appId,
      p_substance_group: getV('editApp_substanceGroup'),
      p_application: application,
      p_status: getV('editApp_status'),
      p_reg_reference: getV('editApp_regRef'),
      p_limit_val: getV('editApp_limit'),
      p_after_date: formatAppDateStr(getV('editApp_after')),
      p_before_date: formatAppDateStr(getV('editApp_before')),
      p_k_elv_before: formatAppDateStr(getV('editApp_kelvBefore')),
      p_risk_level: getV('editApp_risk'),
      p_elv_annex_conditions: getV('editApp_ext_0'),
      p_kelv_decree_art9: getV('editApp_ext_1'),
      p_kelv_ref: getV('editApp_ext_2'),
      p_typical_uses: getV('editApp_ext_3'),
      p_additional_notes: getV('editApp_ext_4'),
      p_elv_oj_date: formatAppDateStr(getV('editApp_ext_5')),
      p_amended_by: getV('editApp_ext_6')
    });
    if (error) throw error;
    if (res?.status !== 'success') throw new Error(res?.message || 'Save failed.');

    appDetailCache.clear();
    await fetchApplicationData('', true);
    const newIdx = appRowIds.indexOf(res.id);
    if (newIdx !== -1) await openAppDetailsDrawer(newIdx);
    else closeAppDrawer();
  } catch (err) {
    console.error('saveAppDrawerForm Error:', err);
    alert(`저장 실패: ${err.message}`);
    if (btnSave) { btnSave.disabled = false; btnSave.textContent = '💾 Save'; }
  }
}

async function deleteCurrentAppRecord() {
  if (!currentAppDrawerCtx || currentAppDrawerCtx.dbId === null || !(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  if (!confirm(`App ID [${currentAppDrawerCtx.baseVals?.appId || ''}] 항목을 삭제하시겠습니까?\n이 작업은 되돌릴 수 없습니다.`)) return;

  const btnDel = document.getElementById('btnAppDrawerDelete');
  if (btnDel) { btnDel.disabled = true; btnDel.textContent = 'Deleting...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');
    const { data: res, error } = await sb.rpc('delete_imds_application', { p_id: currentAppDrawerCtx.dbId });
    if (error) throw error;
    if (res?.status !== 'success') throw new Error(res?.message || 'Delete failed.');

    appDetailCache.clear();
    closeAppDrawer();
    await fetchApplicationData('', true);
  } catch (err) {
    console.error('deleteCurrentAppRecord Error:', err);
    alert(`삭제 실패: ${err.message}`);
  } finally {
    if (btnDel) { btnDel.disabled = false; btnDel.textContent = '🗑️ Delete'; }
  }
}

function closeAppDrawer() {
  currentAppDrawerCtx = null;
  document.getElementById('appDrawerOverlay')?.style.setProperty('display', 'none');
}

// =========================================================================
// 5. RELEASE LOG MODAL (Release Sheet)
// =========================================================================
async function openAppReleaseLogModal() {
  const modal = document.getElementById('appReleaseLogModal');
  const badge = document.getElementById('appReleaseLogBadge');
  const body = document.getElementById('appReleaseLogModalBody');
  const input = document.getElementById('appReleaseLogSearchInput');

  if (input) input.value = '';
  if (badge) badge.textContent = 'Loading...';
  if (body) body.innerHTML = '<div class="empty-state-row text-sm">Loading release log...</div>';
  modal?.style.setProperty('display', 'flex');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const { data, error } = await sb
      .from('ws_imds_app_releases')
      .select('release_id, release_date, description, elv_amendment, link_url, amendment_summary')
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;

    appReleaseLogRows = (data || []).map(r => ({
      releaseId: trimVal(r.release_id),
      releaseDate: formatAppDateStr(r.release_date),
      description: trimVal(r.description),
      elvAmendment: trimVal(r.elv_amendment),
      linkUrl: trimVal(r.link_url),
      amendmentSummary: trimVal(r.amendment_summary)
    }));

    if (badge) badge.textContent = `${appReleaseLogRows.length} releases`;
    renderAppReleaseLogModalBody('');
  } catch (err) {
    console.error('openAppReleaseLogModal Error:', err);
    if (badge) badge.textContent = 'Error';
    if (body) body.innerHTML = `<div class="empty-state-row text-sm text-danger">Failed to load release log: ${escapeHtml(err.message)}</div>`;
  }
}

const closeAppReleaseLogModal = () => document.getElementById('appReleaseLogModal')?.style.setProperty('display', 'none');

function renderAppReleaseLogModalBody(keyword = '') {
  const body = document.getElementById('appReleaseLogModalBody');
  if (!body) return;

  const rows = Array.isArray(appReleaseLogRows) ? appReleaseLogRows : [];
  if (!rows.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No release log available.</div>';
    return;
  }

  const kw = trimVal(keyword).toLowerCase();
  const filtered = kw
    ? rows.filter(r => [r.releaseId, r.releaseDate, r.description, r.elvAmendment, r.amendmentSummary].some(v => v.toLowerCase().includes(kw)))
    : rows;

  if (!filtered.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No matching log entries found.</div>';
    return;
  }

  body.innerHTML = filtered.map(r => {
    const headerTitle = [r.releaseDate, r.releaseId ? `(${r.releaseId})` : ''].filter(Boolean).join(' ');
    const isValidUrl = /^https?:\/\//i.test(r.linkUrl);
    const elvHtml = r.elvAmendment
      ? (isValidUrl
          ? `<a href="${escapeHtmlAttr(r.linkUrl)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:underline;">${escapeHtml(r.elvAmendment)}</a>`
          : escapeHtml(r.elvAmendment))
      : '';

    const lines = [];
    if (r.description) lines.push(`<div class="ew-log-line">• Description: ${escapeHtml(r.description)}</div>`);
    if (elvHtml) lines.push(`<div class="ew-log-line">• ELV(R) Amendment: ${elvHtml}</div>`);
    if (r.amendmentSummary) lines.push(`<div class="ew-log-line">• Amendment Summary: ${escapeHtml(r.amendmentSummary)}</div>`);

    return `<div class="ew-log-block">${headerTitle ? `<div class="ew-log-date">${escapeHtml(headerTitle)}</div>` : ''}${lines.join('')}</div>`;
  }).join('');
}

// =========================================================================
// 6. ADMIN BULK EXCEL DOWNLOAD & FULL REFRESH UPLOAD (Release + Applications)
// =========================================================================
async function downloadApplicationExcel() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return alert('Admin permission required.');
  if (typeof window.ExcelJS === 'undefined') return alert('Excel export library is not loaded.');

  const btn = document.getElementById('btnAppAdminDownload');
  const orgText = btn?.textContent || '📥 Download';
  if (btn) { btn.disabled = true; btn.textContent = '⏳ Exporting...'; }

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const [relRes, appRes] = await Promise.all([
      sb.from('ws_imds_app_releases')
        .select('release_id, release_date, description, elv_amendment, link_url, amendment_summary')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_applications')
        .select('app_id, substance_group, application, status, reg_reference, limit_val, after_date, before_date, k_elv_before, risk_level, elv_annex_conditions, kelv_decree_art9, kelv_ref, typical_uses, additional_notes, elv_oj_date, amended_by')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
    ]);
    if (relRes.error) throw relRes.error;
    if (appRes.error) throw appRes.error;

    const cleanCell = v => trimVal(v).replace(/_x000d_\r?\n?/gi, '\n');

    const relRows = (relRes.data || []).map(r => [
      cleanCell(r.release_id), formatAppDateStr(r.release_date), cleanCell(r.description),
      cleanCell(r.elv_amendment), cleanCell(r.link_url), cleanCell(r.amendment_summary)
    ]);
    const appRows = (appRes.data || []).map(r => [
      cleanCell(r.app_id), cleanCell(r.substance_group), cleanCell(r.application), cleanCell(r.status),
      cleanCell(r.reg_reference), cleanCell(r.limit_val), formatAppDateStr(r.after_date), formatAppDateStr(r.before_date),
      formatAppDateStr(r.k_elv_before), cleanCell(r.risk_level), cleanCell(r.elv_annex_conditions),
      cleanCell(r.kelv_decree_art9), cleanCell(r.kelv_ref), cleanCell(r.typical_uses), cleanCell(r.additional_notes),
      formatAppDateStr(r.elv_oj_date), cleanCell(r.amended_by)
    ]);

    if (!relRows.length || !appRows.length) {
      return alert(`Export aborted: Both sheets require data (Release: ${relRows.length}, Applications: ${appRows.length}).`);
    }

    const wb = new window.ExcelJS.Workbook();
    const thinBorder = {
      top: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      bottom: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      left: { style: 'thin', color: { argb: 'FFD1D5DB' } },
      right: { style: 'thin', color: { argb: 'FFD1D5DB' } }
    };

    const buildStyledSheet = (sheetName, headers, rows, colWidths, centerCols, lastColLetter) => {
      const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });
      ws.autoFilter = `A1:${lastColLetter}${rows.length + 1}`;
      colWidths.forEach((w, i) => { ws.getColumn(i + 1).width = w; });

      const headerRow = ws.addRow(headers);
      headerRow.height = 24;
      headerRow.eachCell(cell => {
        cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
        cell.alignment = { horizontal: 'center', vertical: 'center', wrapText: true };
        cell.border = thinBorder;
      });

      rows.forEach(r => {
        const dataRow = ws.addRow(r);
        dataRow.eachCell({ includeEmpty: true }, (cell, colNumber) => {
          cell.font = { name: 'Pretendard', size: 10, bold: false, color: { argb: 'FF1E293B' } };
          cell.alignment = {
            horizontal: centerCols.has(colNumber) ? 'center' : 'left',
            vertical: 'top',
            wrapText: true
          };
          cell.border = thinBorder;
        });
      });
    };

    buildStyledSheet(
      'Release',
      APP_RELEASE_EXCEL_HEADERS,
      relRows,
      [14, 14, 46, 20, 42, 60],
      new Set([1, 2, 4]),
      'F'
    );

    buildStyledSheet(
      'Applications',
      APP_FULL_EXCEL_HEADERS,
      appRows,
      [10, 24, 44, 14, 22, 10, 13, 13, 13, 12, 48, 44, 18, 38, 44, 13, 38],
      new Set([1, 4, 6, 7, 8, 9, 10, 16]),
      'Q'
    );

    const buf = await wb.xlsx.writeBuffer();
    const blob = new Blob([buf], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
    const fileName = `IMDS_Applications_${getKstDateOnly()}.xlsx`;
    if (typeof window.saveAs === 'function') {
      window.saveAs(blob, fileName);
    } else {
      const a = document.createElement('a');
      a.href = URL.createObjectURL(blob);
      a.download = fileName;
      a.click();
      URL.revokeObjectURL(a.href);
    }
  } catch (err) {
    console.error('downloadApplicationExcel Error:', err);
    alert(`Download failed: ${err.message}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = orgText; }
  }
}

function openAppUploadModal() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return alert('Admin permission required.');
  parsedAppUploadRows = null;
  parsedAppReleaseUploadRows = null;
  const inp = document.getElementById('appExcelFileInput'); if (inp) inp.value = '';
  document.getElementById('appDropZone')?.classList.remove('is-dragover', 'has-file');
  document.getElementById('appDropZoneTitle').innerHTML = 'Drag &amp; drop <code>IMDS_Applications_*.xlsx</code> here';
  document.getElementById('appDropZoneSub').textContent = 'or click to browse file (requires both "Release" and "Applications" sheets)';
  ['appUploadSummaryBox', 'appUploadStatusBox'].forEach(id => {
    const el = document.getElementById(id); if (el) { el.innerHTML = ''; el.style.display = 'none'; }
  });
  const subBtn = document.getElementById('btnAppUploadSubmit');
  if (subBtn) { subBtn.style.display = 'none'; subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  document.getElementById('appUploadModal')?.style.setProperty('display', 'flex');
}

function closeAppUploadModal() {
  parsedAppUploadRows = null;
  parsedAppReleaseUploadRows = null;
  document.getElementById('appUploadModal')?.style.setProperty('display', 'none');
}

const handleAppDragOver = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('appDropZone')?.classList.add('is-dragover'); };
const handleAppDragLeave = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('appDropZone')?.classList.remove('is-dragover'); };
const handleAppDrop = e => {
  e.preventDefault(); e.stopPropagation();
  document.getElementById('appDropZone')?.classList.remove('is-dragover');
  if (e.dataTransfer?.files?.[0]) parseAppUploadFile(e.dataTransfer.files[0]);
};
const handleAppExcelFileInput = e => { if (e.target?.files?.[0]) parseAppUploadFile(e.target.files[0]); };

function parseAppUploadFile(file) {
  const sumBox = document.getElementById('appUploadSummaryBox');
  const statBox = document.getElementById('appUploadStatusBox');
  const subBtn = document.getElementById('btnAppUploadSubmit');
  parsedAppUploadRows = null;
  parsedAppReleaseUploadRows = null;
  if (subBtn) subBtn.style.display = 'none';
  if (statBox) statBox.style.display = 'none';

  const showErr = msg => {
    if (sumBox) { sumBox.style.display = 'block'; sumBox.innerHTML = `<span class="text-danger font-semibold">⚠️ ${escapeHtml(msg)}</span>`; }
  };

  if (typeof XLSX === 'undefined') return showErr('Excel parser library is not loaded.');
  if (!/\.xlsx$/i.test(file.name)) return showErr('Please upload a valid .xlsx file.');

  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const relSheetName = wb.SheetNames.find(n => n.trim().toLowerCase() === 'release');
      const appSheetName = wb.SheetNames.find(n => n.trim().toLowerCase() === 'applications');

      if (!relSheetName || !appSheetName) {
        return showErr('Both "Release" and "Applications" sheets are required in the uploaded file.');
      }

      // 1. Parse Release Sheet
      const relAoa = XLSX.utils.sheet_to_json(wb.Sheets[relSheetName], { header: 1, defval: '', raw: false });
      if (!relAoa.length) return showErr('The "Release" sheet is empty.');

      let relHeaderIdx = -1;
      for (let i = 0; i < Math.min(relAoa.length, 10); i++) {
        const norm = relAoa[i].map(cleanAppStr);
        if (norm.includes('releaseid') && norm.includes('date')) { relHeaderIdx = i; break; }
      }
      if (relHeaderIdx === -1) return showErr('Header row with "Release ID" and "Date" columns was not found in "Release" sheet.');

      const relRawHeaders = relAoa[relHeaderIdx];
      const findRelCol = kwList => {
        for (const kw of kwList) { const idx = relRawHeaders.findIndex(h => cleanAppStr(h) === kw); if (idx !== -1) return idx; }
        for (const kw of kwList) { const idx = relRawHeaders.findIndex(h => cleanAppStr(h).includes(kw)); if (idx !== -1) return idx; }
        return -1;
      };

      const relColMap = {
        release_id: findRelCol(['releaseid']),
        release_date: findRelCol(['date']),
        description: findRelCol(['description']),
        elv_amendment: findRelCol(['elvramendment', 'elvamendment', 'amendment']),
        link_url: findRelCol(['link']),
        amendment_summary: findRelCol(['amendmentsummary', 'summary'])
      };

      const relRecords = [];
      for (let r = relHeaderIdx + 1; r < relAoa.length; r++) {
        const row = relAoa[r];
        if (!row?.length) continue;
        const getCell = idx => (idx >= 0 ? trimVal(row[idx]) : '');
        const relId = getCell(relColMap.release_id);
        const relDate = formatAppDateStr(getCell(relColMap.release_date));
        const desc = getCell(relColMap.description);
        if (!relId && !relDate && !desc) continue;

        relRecords.push({
          sort_order: relRecords.length + 1,
          release_id: relId,
          release_date: relDate,
          description: desc,
          elv_amendment: getCell(relColMap.elv_amendment),
          link_url: getCell(relColMap.link_url),
          amendment_summary: getCell(relColMap.amendment_summary)
        });
      }
      if (!relRecords.length) return showErr('No valid Release rows found in the "Release" sheet.');

      // 2. Parse Applications Sheet
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[appSheetName], { header: 1, defval: '', raw: false });
      if (!aoa.length) return showErr('The "Applications" sheet is empty.');

      let headerRowIdx = -1;
      for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        const norm = aoa[i].map(cleanAppStr);
        if (norm.includes('appid') && norm.includes('application')) { headerRowIdx = i; break; }
      }
      if (headerRowIdx === -1) return showErr('Header row with "App ID" and "Application" columns was not found in "Applications" sheet.');

      const rawHeaderRow = aoa[headerRowIdx];
      const findCol = kwList => {
        for (const kw of kwList) { const idx = rawHeaderRow.findIndex(h => cleanAppStr(h) === kw); if (idx !== -1) return idx; }
        for (const kw of kwList) { const idx = rawHeaderRow.findIndex(h => cleanAppStr(h).includes(kw)); if (idx !== -1) return idx; }
        return -1;
      };

      const colMap = {
        app_id: findCol(['appid']),
        substance_group: findCol(['substancegroup']),
        application: findCol(['application']),
        status: findCol(['status']),
        reg_reference: findCol(['regreference', 'reference']),
        limit_val: findCol(['limit']),
        after_date: findCol(['after']),
        before_date: rawHeaderRow.findIndex(h => cleanAppStr(h).includes('before') && !cleanAppStr(h).includes('kelv')),
        k_elv_before: rawHeaderRow.findIndex(h => cleanAppStr(h).includes('kelv') && cleanAppStr(h).includes('before')),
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
        if (!row?.length) continue;
        const getCell = idx => (idx >= 0 ? trimVal(row[idx]) : '');
        const appId = getCell(colMap.app_id), appName = getCell(colMap.application);
        if (!appId && !appName) continue;

        records.push({
          sort_order: records.length + 1,
          app_id: appId,
          substance_group: getCell(colMap.substance_group),
          application: appName,
          status: getCell(colMap.status),
          reg_reference: getCell(colMap.reg_reference),
          limit_val: getCell(colMap.limit_val),
          after_date: formatAppDateStr(getCell(colMap.after_date)),
          before_date: formatAppDateStr(getCell(colMap.before_date)),
          k_elv_before: formatAppDateStr(getCell(colMap.k_elv_before)),
          risk_level: getCell(colMap.risk_level),
          elv_annex_conditions: getCell(colMap.elv_annex_conditions),
          kelv_decree_art9: getCell(colMap.kelv_decree_art9),
          kelv_ref: getCell(colMap.kelv_ref),
          typical_uses: getCell(colMap.typical_uses),
          additional_notes: getCell(colMap.additional_notes),
          elv_oj_date: formatAppDateStr(getCell(colMap.elv_oj_date)),
          amended_by: getCell(colMap.amended_by)
        });
      }
      if (!records.length) return showErr('No valid Application rows found in the "Applications" sheet.');

      parsedAppReleaseUploadRows = relRecords;
      parsedAppUploadRows = records;
      document.getElementById('appDropZone')?.classList.add('has-file');
      document.getElementById('appDropZoneTitle').innerHTML = `📄 <strong>${escapeHtml(file.name)}</strong>`;
      document.getElementById('appDropZoneSub').textContent = `Sheets: "${relSheetName}" (${relRecords.length}) & "${appSheetName}" (${records.length}) — Ready to refresh`;

      const activeCnt = records.filter(r => r.status.toLowerCase() === 'active').length;
      if (sumBox) {
        sumBox.style.display = 'block';
        sumBox.innerHTML = `<div class="font-semibold mb-1">Preview Summary</div>• <strong>Release Sheet:</strong> Replace all → <strong>${relRecords.length.toLocaleString()}</strong> new release logs<br>• <strong>Applications Sheet:</strong> Replace ${applicationDataset.length.toLocaleString()} existing → <strong>${records.length.toLocaleString()}</strong> new records<br>• <strong>Status Breakdown:</strong> Active (${activeCnt.toLocaleString()}) / Others (${(records.length - activeCnt).toLocaleString()})`;
      }
      if (subBtn) subBtn.style.display = 'inline-flex';
    } catch (err) {
      console.error('parseAppUploadFile Error:', err);
      showErr(err?.message || 'Failed to parse Excel file.');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitAppParsedUpload() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) || !parsedAppUploadRows?.length || !parsedAppReleaseUploadRows?.length) return;
  const sb = window.supabaseClient;
  if (!sb) return alert('Supabase client is not initialized.');

  const subBtn = document.getElementById('btnAppUploadSubmit');
  const statBox = document.getElementById('appUploadStatusBox');
  if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Refreshing...'; }
  if (statBox) { statBox.className = 'ew-upload-status is-info'; statBox.textContent = 'Synchronizing Release Log & IMDS Applications with database...'; statBox.style.display = 'block'; }

  try {
    const { error: relDelErr } = await sb.from('ws_imds_app_releases').delete().gt('id', 0);
    if (relDelErr) throw relDelErr;

    for (let i = 0; i < parsedAppReleaseUploadRows.length; i += 200) {
      const { error: relInsErr } = await sb.from('ws_imds_app_releases').insert(parsedAppReleaseUploadRows.slice(i, i + 200));
      if (relInsErr) throw relInsErr;
    }

    const { error: delErr } = await sb.from('ws_imds_applications').delete().gt('id', 0);
    if (delErr) throw delErr;

    for (let i = 0; i < parsedAppUploadRows.length; i += 200) {
      const { error: insErr } = await sb.from('ws_imds_applications').insert(parsedAppUploadRows.slice(i, i + 200));
      if (insErr) throw insErr;
    }

    const { error: metaErr } = await sb
      .from('ws_imds_meta')
      .upsert({ meta_key: 'application', meta_value: { lastUpdated: formatKstDateTime(new Date()) } }, { onConflict: 'meta_key' });
    if (metaErr) console.warn('ws_imds_meta update warning:', metaErr);

    appReleaseLogRows = null;
    appDetailCache.clear();
    await fetchApplicationData('', true);
    closeAppUploadModal();
  } catch (err) {
    console.error('submitAppParsedUpload Error:', err);
    if (statBox) { statBox.className = 'ew-upload-status is-error'; statBox.textContent = `❌ ${err?.message || 'Upload failed.'}`; statBox.style.display = 'block'; }
    if (subBtn) { subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  }
}

// =========================================================================
// 6. IMDS SUB-TAB CONTROLLER & GLOBAL EXPORTS
// =========================================================================
function switchImdsSubTab(tab, btnElem) {
  document.querySelectorAll('#viewImds .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewImds .smelter-sub-pane').forEach(p => p.classList.remove('active'));

  const tabMap = {
    application: { btn: 'btnImdsTabApp', pane: 'imdsSubPaneApplication' },
    guide: { btn: 'btnImdsTabGuide', pane: 'imdsSubPaneGuide', init: 'initImdsAppGuideModule' },
    classification: { btn: 'btnImdsTabCls', pane: 'imdsSubPaneClassification', init: 'initImdsClassificationModule' },
    ew: { btn: 'btnImdsTabEw', pane: 'imdsSubPaneEw', init: 'initImdsEwModule' }
  };
  const target = tabMap[tab] || tabMap.application;
  (btnElem || document.getElementById(target.btn))?.classList.add('active');
  document.getElementById(target.pane)?.classList.add('active');
  if (target.init && typeof window[target.init] === 'function') window[target.init]();
}

Object.assign(window, {
  switchImdsSubTab,
  initApplicationModule,
  fetchApplicationData,
  clearAppIndexedDB,
  toggleAppSummarySection,
  copyAppIdToClipboard,
  toggleAppDropdown,
  applyAppSingleTagFilter,
  onAppFilterChange,
  filterAppTableRows,
  goToAppPage,
  changeAppPageSize,
  resetAppFilters,
  toggleAppSingleInsightCode,
  toggleAppKeywordGroupFilter,
  toggleKelvDiffAll,
  openAppDetailsDrawer,
  openNewAppDrawer,
  enterAppDrawerEditMode,
  cancelAppDrawerEditMode,
  saveAppDrawerForm,
  deleteCurrentAppRecord,
  closeAppDrawer,
  openAppReleaseLogModal,
  closeAppReleaseLogModal,
  renderAppReleaseLogModalBody,
  downloadApplicationExcel,
  openAppUploadModal,
  closeAppUploadModal,
  handleAppDragOver,
  handleAppDragLeave,
  handleAppDrop,
  handleAppExcelFileInput,
  submitAppParsedUpload
});