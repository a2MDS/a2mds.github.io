/* =========================================================================
   a2MDS WORKSPACE - CHEMHUB MODULE (100% Supabase Architecture)
   ========================================================================= */
const SUBST_SUPABASE_URL = window.SUPABASE_URL || 'https://vdsgczytxokselfcqwmu.supabase.co';
const SUBST_SUPABASE_KEY = window.SUPABASE_ANON_KEY || 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';
const SUBST_DB_NAME = 'a2MDS_SubstanceLog_DB';

// Master Dataset States
let substRawHeaders = [], substDisplayHeaders = [], substanceDataset = [];
let substTableFilters = [], substMultiSelectFilters = {};
let substCurrentPage = 1, substPageSize = 100, substFilteredIndices = [];
let substCurrentLastUpdated = '', substFilterDebounceTimer = null;

// On-demand Cache (Proprietary Remarks & Notes)
const substDetailCache = new Map();

// Master Index Maps
let substMasterCasMap = new Map();
let substMasterNameMap = new Map();
let substIndicesConfig = {
  casIdx: 0,
  nameImdsIdx: 1,
  nameShortIdx: 2,
  gadslIdx: 3,
  gadslDetailIdx: 4,
  imdsGroupsIdx: 5,
  emergingIdx: 6,
  tagsIdx: 7
};

// Substance Checker States
let substCheckerRawRows = [], substCheckerFilteredRows = [];
let substCheckerFilters = {}, substCheckerMultiFilters = {};
let activeSubstCheckerKpiFilterSet = new Set();
let substCheckerFilterDebounceTimer = null;

// Industry Updates States (Supabase: ws_industry_updates)
let substIndustryUpdatesRawData = [];
let substRegNewsRows = [];
let substRegNewsFilteredRows = [];
let substRegNewsFilters = {};
let substRegNewsMultiFilters = {
  status: new Set(),
  jurisdiction: new Set(),
  domain: new Set(),
  category: new Set(),
  subcategory: new Set()
};
let substRegNewsCurrentPage = 1;
let substRegNewsPageSize = 50;

// Compliance Milestones States (Supabase: ws_compliance_milestones)
let substMilestonesRawData = [];
let substMilestonesInitialScrolled = false;

// Monitoring Channels States (Supabase: ws_monitoring_channels - Admin Only)
let chemhubChannelsRows = [];
let chemhubChannelsFilters = {};
let chemhubChannelsMultiFilters = { region: new Set(), status: new Set() };

// Helpers & Cleaners
const formatSubstBlank = v => (v === undefined || v === null ? '' : String(v).trim());
const formatSubstDateStr = val => {
  const s = formatSubstBlank(val);
  if (!s || s === 'null' || s === '-') return '';
  const m = s.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  const d = new Date(s);
  return !isNaN(d.getTime()) && s.length >= 8 ? d.toISOString().slice(0, 10) : s;
};
const cleanSubstStr = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normalizeSubstMatchKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

window.renderClickableContent = window.renderClickableContent || (v => (!v || v === '-' ? '' : String(v).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:underline;">$1</a>')));
var renderClickableContent = window.renderClickableContent;

if (typeof window.escapeHtml !== 'function') {
  window.escapeHtml = s => (s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
}
if (typeof window.escapeHtmlAttr !== 'function') {
  window.escapeHtmlAttr = s => window.escapeHtml(s).replace(/"/g, '&quot;');
}

function getChemhubSupabase() {
  if (window.supabaseClient) return window.supabaseClient;
  if (window.supabase && typeof window.supabase.createClient === 'function') {
    window.supabaseClient = window.supabase.createClient(SUBST_SUPABASE_URL, SUBST_SUPABASE_KEY);
    return window.supabaseClient;
  }
  return null;
}

// Admin UI Visibility Controller
function updateChemhubAdminUI(userObj = null) {
  const isAdmin = typeof isWorkspaceAdmin === 'function' ? isWorkspaceAdmin(userObj) : false;

  const chTabBtn = document.getElementById('btnSubstTabChannels');
  if (chTabBtn) {
    chTabBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  }

  const btnIuAdd = document.getElementById('btnRegNewsAdminAdd');
  if (btnIuAdd) {
    btnIuAdd.style.display = isAdmin ? 'inline-flex' : 'none';
  }

  const btnMsAddDomain = document.getElementById('btnMilestonesAddDomain');
  if (btnMsAddDomain) {
    btnMsAddDomain.style.display = isAdmin ? 'inline-flex' : 'none';
  }

  const btnMsDelDomain = document.getElementById('btnMilestonesDeleteDomain');
  if (btnMsDelDomain) {
    btnMsDelDomain.style.display = isAdmin ? 'inline-flex' : 'none';
  }

  if (!isAdmin && document.getElementById('substSubPaneChannels')?.classList.contains('active')) {
    switchSubstSubTab('master');
  }
}
window.updateChemhubAdminUI = updateChemhubAdminUI;

// 1. Intelligence Section Accordion Toggle
function toggleSubstSummarySection() {
  const body = document.getElementById('substSummaryBody');
  const icon = document.getElementById('substSummaryToggleIcon');
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'flex' : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
}
window.toggleSubstSummarySection = toggleSubstSummarySection;

// 2. Sub-tab Switcher
function switchSubstSubTab(tab, btnElem) {
  if (tab === 'channels' && typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) {
    return;
  }

  document.querySelectorAll('#viewChemhub .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewChemhub .smelter-sub-pane').forEach(p => p.classList.remove('active'));

  if (btnElem) {
    btnElem.classList.add('active');
  } else {
    const defaultBtn = document.getElementById(`btnSubstTab${tab.charAt(0).toUpperCase() + tab.slice(1)}`);
    defaultBtn?.classList.add('active');
  }

  const paneId = `substSubPane${tab.charAt(0).toUpperCase() + tab.slice(1)}`;
  document.getElementById(paneId)?.classList.add('active');

  if (tab === 'checker') {
    document.getElementById('substCheckerInput')?.focus();
  } else if (tab === 'regNews') {
    loadAndRenderIndustryUpdates();
  } else if (tab === 'milestones') {
    loadAndRenderMilestones();
  } else if (tab === 'channels') {
    loadAndRenderChemhubChannels();
  }
}
window.switchSubstSubTab = switchSubstSubTab;

function renderGadslBadge(val) {
  if (!val || val === '-') return '';
  const clean = String(val).trim().toUpperCase();
  const safeVal = window.escapeHtml(val);
  if (clean.includes('P')) return `<span class="badge-status-p">${safeVal}</span>`;
  if (clean.includes('D')) return `<span class="badge-status-d">${safeVal}</span>`;
  return `<span>${safeVal}</span>`;
}

async function copySubstCasToClipboard(cas, el, ev) {
  if (typeof window.copyTextToClipboard === 'function') {
    return window.copyTextToClipboard(cas, el, ev);
  }
  if (ev) ev.stopPropagation();
  if (!cas || cas === '-' || cas === 'Various' || cas === 'Unknown / Not in Master DB') return;

  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(cas);
    } else {
      const temp = document.createElement('input');
      temp.value = cas;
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
    console.warn('Copy error:', err);
  }
}

function openEchaChemSearch(cas, ev) {
  if (ev) ev.stopPropagation();
  const cleanCas = String(cas || '').trim();
  if (!/^\d{2,7}-\d{2}-\d$/.test(cleanCas)) return;
  const url = `https://chem.echa.europa.eu/substance-search?searchText=${encodeURIComponent(cleanCas)}&pageIndex=1&pageSize=100`;
  window.open(url, '_blank', 'noopener,noreferrer');
}
window.openEchaChemSearch = openEchaChemSearch;

// =========================================================================
// INDEXEDDB OPERATIONS (Substance Master Light Cache)
// =========================================================================
const openSubstDB = () => new Promise((res, rej) => {
  try {
    const req = indexedDB.open(SUBST_DB_NAME, 9);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('substances')) db.deleteObjectStore('substances');
      db.createObjectStore('substances', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  } catch (e) { rej(e); }
});

async function saveSubstToDB(headers, rows, lastUpdated) {
  try {
    const db = await openSubstDB();
    const tx = db.transaction('substances', 'readwrite');
    tx.objectStore('substances').clear();
    tx.objectStore('substances').put({ id: 'all_data', headers, rows, lastUpdated });
  } catch (e) {
    console.error('IndexedDB Save Failed:', e);
  }
}

async function loadSubstFromDB() {
  try {
    const db = await openSubstDB();
    return new Promise(res => {
      const req = db.transaction('substances', 'readonly').objectStore('substances').get('all_data');
      req.onsuccess = () => res(req.result?.rows?.length ? req.result : null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearSubstIndexedDB() {
  try {
    const db = await openSubstDB();
    if (db) db.transaction('substances', 'readwrite').objectStore('substances').clear();
  } catch (e) {}
}
window.clearSubstIndexedDB = clearSubstIndexedDB;

// =========================================================================
// INDEX MAP BUILDER (O(1) Checker Cache)
// =========================================================================
function buildSubstanceIndexMaps() {
  substMasterCasMap.clear();
  substMasterNameMap.clear();

  substIndicesConfig.imdsGroupsIdx = 5;
  substIndicesConfig.emergingIdx = 6;
  substIndicesConfig.tagsIdx = 7;

  substanceDataset.forEach(r => {
    const casRaw = String(r[0] || '').trim().toUpperCase();
    const nameImdsRaw = formatSubstBlank(r[1]) || formatSubstBlank(r[2]);
    const normName = normalizeSubstMatchKey(nameImdsRaw);

    if (casRaw && casRaw !== '-' && casRaw !== 'SYSTEM' && !substMasterCasMap.has(casRaw)) {
      substMasterCasMap.set(casRaw, r);
    }
    if (normName && !substMasterNameMap.has(normName)) {
      substMasterNameMap.set(normName, r);
    }
  });
}

// =========================================================================
// INITIALIZATION & SYNC (100% Supabase)
// =========================================================================
async function initSubstanceModule() {
  try {
    updateChemhubAdminUI();
    const cached = await loadSubstFromDB();
    if (cached?.rows?.length) {
      substRawHeaders = cached.headers || [];
      substanceDataset = cached.rows || [];
      window.substanceDataset = substanceDataset;
      substCurrentLastUpdated = cached.lastUpdated || '';
      buildSubstanceIndexMaps();
      setupSubstHeadersAndBuildTable();
      filterSubstTableRows();
    }
  } catch (e) {
    console.error('initSubstanceModule error:', e);
  }
}

function formatSupabaseIsoToKst(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (isNaN(d.getTime())) return '';
  const kst = new Date(d.getTime() + 9 * 3600 * 1000);
  return kst.toISOString().replace('T', ' ').slice(0, 19);
}

async function fetchSupabaseSubstanceLatestTimestamp() {
  const url = `${SUBST_SUPABASE_URL}/rest/v1/ws_substance_master_light?select=updated_at&order=updated_at.desc&limit=1`;
  const resp = await fetch(url, {
    headers: {
      'apikey': SUBST_SUPABASE_KEY,
      'Authorization': `Bearer ${SUBST_SUPABASE_KEY}`
    }
  });
  if (!resp.ok) return '';
  const rows = await resp.json();
  return Array.isArray(rows) && rows[0]?.updated_at
    ? formatSupabaseIsoToKst(rows[0].updated_at)
    : '';
}

async function fetchSupabaseSubstanceLightAll() {
  const pageSize = 5000;
  const pageCount = 5;
  const baseUrl = `${SUBST_SUPABASE_URL}/rest/v1/ws_substance_master_light?select=row_no,cas,name_imds,name_alt,gadsl_svhc,has_gadsl_detail,substance_group,emerging,tags,updated_at&order=row_no.asc`;

  const requests = Array.from({ length: pageCount }, (_, i) => {
    const start = i * pageSize;
    const end = start + pageSize - 1;
    return fetch(baseUrl, {
      headers: {
        'apikey': SUBST_SUPABASE_KEY,
        'Authorization': `Bearer ${SUBST_SUPABASE_KEY}`,
        'Range': `${start}-${end}`
      }
    }).then(r => {
      if (!r.ok && r.status !== 416) throw new Error(`Supabase fetch error: ${r.status}`);
      return r.status === 416 ? [] : r.json();
    });
  });

  const chunks = await Promise.all(requests);
  const flatRows = chunks.flat();

  let latestIso = '';
  const mappedData = flatRows.map(item => {
    if (item.updated_at && item.updated_at > latestIso) latestIso = item.updated_at;
    return [
      item.cas || '',
      item.name_imds || '',
      item.name_alt || '',
      item.gadsl_svhc || '',
      item.has_gadsl_detail ? 'Y' : '',
      item.substance_group || '',
      item.emerging || '',
      item.tags || ''
    ];
  });

  return {
    headers: ['CAS', 'Name', 'Name (Alt)', 'GADSL/SVHC', 'Additional Info', 'Substance Group', 'Emerging', 'Tags'],
    data: mappedData,
    lastUpdated: formatSupabaseIsoToKst(latestIso)
  };
}

async function fetchSubstanceData(_authOverride = '', forceReload = false) {
  const countBadge = document.getElementById('substViewerBadgeCount');
  updateChemhubAdminUI();

  try {
    const remoteLatestTs = await fetchSupabaseSubstanceLatestTimestamp().catch(() => '');
    const isMasterUpToDate = Boolean(
      substanceDataset.length > 0 &&
      remoteLatestTs &&
      substCurrentLastUpdated === remoteLatestTs
    );

    if (isMasterUpToDate && !forceReload) {
      window.substanceDataset = substanceDataset;
      renderSubstCurrentPage();
    } else {
      if (countBadge && !substanceDataset.length) {
        countBadge.textContent = 'Syncing...';
      }
      const sbRes = await fetchSupabaseSubstanceLightAll();
      if (sbRes?.data?.length) {
        substRawHeaders = sbRes.headers;
        substanceDataset = sbRes.data;
        window.substanceDataset = substanceDataset;
        substCurrentLastUpdated = sbRes.lastUpdated || remoteLatestTs || substCurrentLastUpdated;

        await saveSubstToDB(substRawHeaders, substanceDataset, substCurrentLastUpdated);
        buildSubstanceIndexMaps();
        setupSubstHeadersAndBuildTable();
        filterSubstTableRows();
        updateSubstTopTags();
      }
    }

    // 백그라운드로 Industry Updates 및 Milestones 최신화
    await Promise.allSettled([
      fetchIndustryUpdatesFromSupabase(),
      fetchMilestonesFromSupabase(),
      (typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) ? fetchChannelsFromSupabase() : Promise.resolve()
    ]);

    return { status: 'success', lastUpdated: substCurrentLastUpdated };
  } catch (err) {
    console.error('fetchSubstanceData Error:', err);
    if (countBadge && !substanceDataset.length) countBadge.textContent = 'Sync Failed';
  }
}
window.fetchSubstanceData = fetchSubstanceData;
window.syncSubstanceData = fetchSubstanceData;

// =========================================================================
// MASTER TABLE RENDERING & FILTERING
// =========================================================================
const SUBST_COL_CLASSES = [
  'col-cas', 'col-name', 'col-name-short', 'col-gadsl',
  'col-gadsl-detail', 'col-imds-groups'
];

function setupSubstHeadersAndBuildTable() {
  if (!substRawHeaders?.length) return;
  substDisplayHeaders = substRawHeaders.slice(0, 6);
  substTableFilters = Array(substDisplayHeaders.length).fill('');
  substMultiSelectFilters = {};

  const headRow = document.getElementById('substTableHeadRow');
  const filterRow = document.getElementById('substTableFilterRow');
  if (!headRow || !filterRow) return;

  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  const SUBST_HEADER_OVERRIDES = {
    4: 'Additional Info'
  };

  substDisplayHeaders.forEach((colName, idx) => {
    const colClass = SUBST_COL_CLASSES[idx] || '';
    const displayTitleHtml = SUBST_HEADER_OVERRIDES[idx] || window.escapeHtml(colName);
    const plainTitle = displayTitleHtml.replace(/<br\s*\/?>/gi, ' ');

    headRow.innerHTML += `
      <th class="data-table-th ${colClass}" title="${window.escapeHtmlAttr(plainTitle)}">
        ${displayTitleHtml}
      </th>`;

    const isDropdown = (idx === 3);

    if (isDropdown) {
      substMultiSelectFilters[idx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${colClass}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="substMsBtn_${idx}" onclick="toggleSubstDropdown(${idx})">
              <span class="multiselect-btn-text" id="substMsText_${idx}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="substMsDropdown_${idx}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `
        <th class="filter-cell ${colClass}">
          <input type="text" class="filter-input" placeholder="Filter..." oninput="onSubstFilterChange(${idx}, this.value)">
        </th>`;
    }
  });
}

function updateSubstTopTags() {
  const emergingContainer = document.getElementById('emergingTagsContainer');
  const emergingBadge = document.getElementById('emergingCountBadge');
  const funcContainer = document.getElementById('functionalTagsContainer');
  const funcBadge = document.getElementById('functionalCountBadge');
  const groupContainer = document.getElementById('imdsGroupsTagsContainer');
  const groupBadge = document.getElementById('imdsGroupsCountBadge');

  const { emergingIdx, tagsIdx, imdsGroupsIdx } = substIndicesConfig;
  const emergingCounts = {};
  const funcCounts = {};
  const imdsGroupCounts = {};

  const baseFiltered = substanceDataset.filter(row => {
    for (let i = 0; i < substTableFilters.length; i++) {
      const kw = substTableFilters[i];
      if (kw && !formatSubstBlank(row[i]).toLowerCase().includes(kw)) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === emergingIdx || i === tagsIdx || i === imdsGroupsIdx || !selectedSet.size) continue;
      const cellVal = formatSubstBlank(row[i]);
      if (cellVal === '') {
        if (!selectedSet.has('(blank)')) return false;
      } else {
        const splitRegex = (i === imdsGroupsIdx) ? /[,;|\r\n]+/ : /[,;\r\n]+/;
        const tokens = cellVal.split(splitRegex).map(t => t.trim()).filter(Boolean);
        if (!Array.from(selectedSet).some(sel => tokens.includes(sel) || cellVal === sel)) return false;
      }
    }
    return true;
  });

  const emergingSel = substMultiSelectFilters[emergingIdx] || new Set();
  const tagsSel = substMultiSelectFilters[tagsIdx] || new Set();
  const groupsSel = substMultiSelectFilters[imdsGroupsIdx] || new Set();

  const checkMatch = (val, selSet, isGroup = false) => {
    if (!selSet || !selSet.size) return true;
    const cVal = formatSubstBlank(val);
    if (!cVal) return selSet.has('(blank)');
    const splitRegex = isGroup ? /[,;|\r\n]+/ : /[,;\r\n]+/;
    const tokens = cVal.split(splitRegex).map(t => t.trim()).filter(Boolean);
    return Array.from(selSet).some(sel => tokens.includes(sel) || cVal === sel);
  };

  baseFiltered.forEach(row => {
    if (checkMatch(row[tagsIdx], tagsSel) && checkMatch(row[imdsGroupsIdx], groupsSel, true)) {
      const val = formatSubstBlank(row[emergingIdx]);
      if (val && val !== '-') {
        val.split(/[,;\r\n]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
          emergingCounts[t] = (emergingCounts[t] || 0) + 1;
        });
      }
    }
    if (checkMatch(row[emergingIdx], emergingSel) && checkMatch(row[imdsGroupsIdx], groupsSel, true)) {
      const val = formatSubstBlank(row[tagsIdx]);
      if (val && val !== '-') {
        val.split(/[,;\r\n]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
          funcCounts[t] = (funcCounts[t] || 0) + 1;
        });
      }
    }
    if (checkMatch(row[emergingIdx], emergingSel) && checkMatch(row[tagsIdx], tagsSel)) {
      const val = formatSubstBlank(row[imdsGroupsIdx]);
      if (val && val !== '-') {
        val.split(/[,;|\r\n]+/).map(t => t.trim()).filter(Boolean).forEach(t => {
          imdsGroupCounts[t] = (imdsGroupCounts[t] || 0) + 1;
        });
      }
    }
  });

  const renderChips = (container, badge, counts, colIdx, typeCls) => {
    if (!container) return;
    const keys = Object.keys(counts || {}).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    if (badge) badge.textContent = `${keys.length} tags`;
    const sel = substMultiSelectFilters[colIdx] || new Set();

    container.innerHTML = keys.length ? keys.map(k => {
      const safeKey = window.escapeHtml(k);
      const safeAttr = window.escapeHtmlAttr(k);
      const isActive = sel.has(k);
      return `
        <span class="insight-chip ${typeCls} ${isActive ? 'active' : ''}" data-col="${colIdx}" data-tag="${safeAttr}" onclick="onSubstTagChipClick(this)">
          ${safeKey} <span class="insight-chip-badge">${counts[k]}</span>
        </span>`;
    }).join('') : `<span class="text-sm text-muted">No ${typeCls} records</span>`;
  };

  renderChips(emergingContainer, emergingBadge, emergingCounts, emergingIdx, 'emerging');
  renderChips(funcContainer, funcBadge, funcCounts, tagsIdx, 'tag');
  renderChips(groupContainer, groupBadge, imdsGroupCounts, imdsGroupsIdx, 'tag');
}

function onSubstTagChipClick(el) {
  if (!el) return;
  const colIdx = parseInt(el.getAttribute('data-col'), 10);
  const tagVal = el.getAttribute('data-tag');
  if (isNaN(colIdx) || tagVal === null) return;

  if (!substMultiSelectFilters[colIdx]) substMultiSelectFilters[colIdx] = new Set();
  substMultiSelectFilters[colIdx].has(tagVal)
    ? substMultiSelectFilters[colIdx].delete(tagVal)
    : substMultiSelectFilters[colIdx].add(tagVal);

  substCurrentPage = 1;
  filterSubstTableRows();
}
window.onSubstTagChipClick = onSubstTagChipClick;

function getSubstAvailableRows(targetIdx = -1) {
  return substanceDataset.filter(row => {
    for (let i = 0; i < substTableFilters.length; i++) {
      const kw = substTableFilters[i];
      if (kw && !formatSubstBlank(row[i]).toLowerCase().includes(kw)) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === targetIdx || !selectedSet.size) continue;
      const rawVal = row[i];
      const cellVal = formatSubstBlank(rawVal);

      if (cellVal === '') {
        if (!selectedSet.has('(blank)')) return false;
      } else {
        const splitRegex = (i === substIndicesConfig.imdsGroupsIdx) ? /[,;|\r\n]+/ : /[,;\r\n]+/;
        const cellTokens = cellVal.split(splitRegex).map(t => t.trim()).filter(Boolean);
        if (!Array.from(selectedSet).some(sel => cellTokens.includes(sel) || cellVal === sel)) return false;
      }
    }
    return true;
  });
}

function populateSingleSubstDropdown(targetIdx) {
  const dd = document.getElementById(`substMsDropdown_${targetIdx}`);
  if (!dd) return;

  const availableRows = getSubstAvailableRows(targetIdx);
  const uniqueSet = new Set();
  let hasEmptyCell = false;

  availableRows.forEach(row => {
    const rawVal = row[targetIdx];
    const val = formatSubstBlank(rawVal);
    if (!val) {
      hasEmptyCell = true;
    } else {
      val.split(/[,;\r\n]+/).map(t => t.trim()).filter(Boolean).forEach(tok => uniqueSet.add(tok));
    }
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmptyCell) {
    unique.unshift('(blank)');
  }

  const currentSet = substMultiSelectFilters[targetIdx] || new Set();

  for (const v of currentSet) {
    if (v === '(blank)' && !hasEmptyCell) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const msText = document.getElementById(`substMsText_${targetIdx}`);
  if (msText) msText.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="substChkAll_${targetIdx}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSubstDropdown(${targetIdx}, this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(val => {
      let displayLabel = window.escapeHtml(val);
      if (val === '(blank)') displayLabel = '<span style="color:#999;">(blank)</span>';
      else if (targetIdx === substIndicesConfig.gadslIdx) displayLabel = renderGadslBadge(val) || window.escapeHtml(val);

      const safeAttrVal = window.escapeHtmlAttr(val);
      return `<label class="multiselect-item"><input type="checkbox" value="${safeAttrVal}" ${currentSet.has(val) ? 'checked' : ''} data-col="${targetIdx}" data-val="${safeAttrVal}" onchange="toggleSubstDropdownItemElement(this)"> <span>${displayLabel}</span></label>`;
    }).join('');
}

function toggleSubstDropdown(idx) {
  const dd = document.getElementById(`substMsDropdown_${idx}`);
  const btn = document.getElementById(`substMsBtn_${idx}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSingleSubstDropdown(idx);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.min(r.left, window.innerWidth - 230)}px`;
    dd.classList.add('show');
  }
}
window.toggleSubstDropdown = toggleSubstDropdown;

function selectAllSubstDropdown(idx, chk) {
  if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
  substMultiSelectFilters[idx].clear();
  document.querySelectorAll(`#substMsDropdown_${idx} input[type="checkbox"]`).forEach(c => { if (c !== chk) c.checked = false; });
  const msText = document.getElementById(`substMsText_${idx}`);
  if (msText) msText.textContent = 'All';
  substCurrentPage = 1;
  filterSubstTableRows();
}
window.selectAllSubstDropdown = selectAllSubstDropdown;

function toggleSubstDropdownItemElement(chk) {
  if (!chk) return;
  const idx = parseInt(chk.getAttribute('data-col'), 10);
  const val = chk.getAttribute('data-val');
  toggleSubstDropdownItem(idx, val, chk.checked);
}
window.toggleSubstDropdownItemElement = toggleSubstDropdownItemElement;

function toggleSubstDropdownItem(idx, val, checked) {
  if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
  checked ? substMultiSelectFilters[idx].add(val) : substMultiSelectFilters[idx].delete(val);
  const cnt = substMultiSelectFilters[idx].size;
  const chkAll = document.getElementById(`substChkAll_${idx}`);
  if (chkAll) chkAll.checked = !cnt;
  const msText = document.getElementById(`substMsText_${idx}`);
  if (msText) msText.textContent = !cnt ? 'All' : `${cnt} selected`;
  substCurrentPage = 1;
  filterSubstTableRows();
}
window.toggleSubstDropdownItem = toggleSubstDropdownItem;

function onSubstFilterChange(idx, val) {
  substTableFilters[idx] = val.toLowerCase().trim();
  substCurrentPage = 1;
  clearTimeout(substFilterDebounceTimer);
  substFilterDebounceTimer = setTimeout(filterSubstTableRows, 120);
}
window.onSubstFilterChange = onSubstFilterChange;

function filterSubstTableRows() {
  substFilteredIndices = [];

  substanceDataset.forEach((row, rIdx) => {
    for (let i = 0; i < substTableFilters.length; i++) {
      const kw = substTableFilters[i];
      if (kw && !formatSubstBlank(row[i]).toLowerCase().includes(kw)) return;
    }

    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      if (selectedSet.size > 0) {
        const colIdx = parseInt(idxStr, 10);
        const rawVal = row[colIdx];
        const cellVal = formatSubstBlank(rawVal);

        if (cellVal === '') {
          if (!selectedSet.has('(blank)')) return;
        } else {
          const splitRegex = (colIdx === substIndicesConfig.imdsGroupsIdx) ? /[,;|\r\n]+/ : /[,;\r\n]+/;
          const cellTokens = cellVal.split(splitRegex).map(t => t.trim()).filter(Boolean);
          if (!Array.from(selectedSet).some(sel => cellTokens.includes(sel) || cellVal === sel)) return false;
        }
      }
    }

    substFilteredIndices.push(rIdx);
  });

  updateSubstTopTags();
  renderSubstCurrentPage();
}
window.filterSubstTableRows = filterSubstTableRows;

function renderSubstCurrentPage() {
  const tbody = document.getElementById('substTableDataBody');
  if (!tbody) return;

  const totalMatches = substFilteredIndices.length;
  const totalPages = Math.ceil(totalMatches / substPageSize) || 1;
  substCurrentPage = Math.max(1, Math.min(substCurrentPage, totalPages));

  const start = (substCurrentPage - 1) * substPageSize, end = Math.min(start + substPageSize, totalMatches);
  let html = '';

  const { casIdx, gadslIdx } = substIndicesConfig;

  for (let i = start; i < end; i++) {
    const realIdx = substFilteredIndices[i], row = substanceDataset[realIdx];
    html += '<tr>' + substDisplayHeaders.map((colName, cIdx) => {
      const val = formatSubstBlank(row[cIdx]);
      const safeVal = window.escapeHtml(val);
      const safeAttrVal = window.escapeHtmlAttr(val);
      const colClass = SUBST_COL_CLASSES[cIdx] || '';

      if (cIdx === casIdx || cIdx === 0) {
        const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(val);
        return `
          <td class="data-cell ${colClass}">
            <div class="flex-between gap-1" style="width:100%; min-width:0;">
              ${val ? `<span class="clickable-cid" data-cas="${safeAttrVal}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy">${safeVal}</span>` : ''}
              ${isValidCas ? `<button type="button" class="btn-view-drawer" onclick="openEchaChemSearch('${safeAttrVal}', event)" data-tooltip="Search in ECHACHEM">🔗</button>` : ''}
            </div>
          </td>`;
      }

      if (cIdx === 1 || cIdx === 2) {
        return `<td class="data-cell ${colClass}" title="${safeAttrVal}">${safeVal}</td>`;
      }

      if (cIdx === 3 || cIdx === gadslIdx) {
        return `<td class="data-cell ${colClass}">${renderGadslBadge(val)}</td>`;
      }

      if (cIdx === 4) {
        return `
          <td class="data-cell text-center ${colClass}">
            <button type="button" class="btn-action-soft text-xs" onclick="openSubstDetailsDrawer(${realIdx})" data-tooltip="Click to view details">📑 View</button>
          </td>`;
      }

      if (cIdx === 5) {
        return `<td class="data-cell text-left ${colClass}" title="${safeAttrVal}" style="padding-left:8px;">${safeVal}</td>`;
      }

      return `<td class="data-cell text-center ${colClass}" title="${safeAttrVal}">${safeVal}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || '<tr><td colspan="6" class="empty-state-row text-sm">No matching records found.</td></tr>';
  document.getElementById('substViewerBadgeCount')?.replaceChildren(document.createTextNode(`Showing ${totalMatches.toLocaleString()} of ${substanceDataset.length.toLocaleString()} substances`));
  document.getElementById('pageInfoDisplay')?.replaceChildren(document.createTextNode(`Page ${substCurrentPage.toLocaleString()} of ${totalPages.toLocaleString()}`));
  const prev = document.getElementById('btnPrevPage'), next = document.getElementById('btnNextPage');
  if (prev) prev.disabled = substCurrentPage <= 1;
  if (next) next.disabled = substCurrentPage >= totalPages;
}

function onSubstCasCellClick(el, ev) {
  if (!el) return;
  const cas = el.getAttribute('data-cas');
  copySubstCasToClipboard(cas, el, ev);
}
window.onSubstCasCellClick = onSubstCasCellClick;

const goToSubstPage = p => { substCurrentPage = p; renderSubstCurrentPage(); };
const changeSubstPageSize = s => { substPageSize = parseInt(s, 10); substCurrentPage = 1; renderSubstCurrentPage(); };
window.goToSubstPage = goToSubstPage;
window.changeSubstPageSize = changeSubstPageSize;

function resetSubstanceFilters() {
  document.querySelectorAll('#substTableFilterRow .filter-input').forEach(input => input.value = '');
  substTableFilters = Array(substDisplayHeaders.length).fill('');

  Object.keys(substMultiSelectFilters).forEach(idx => {
    substMultiSelectFilters[idx].clear();
    const dd = document.getElementById(`substMsDropdown_${idx}`);
    if (dd) {
      dd.querySelectorAll('input[type="checkbox"]').forEach(chk => chk.checked = false);
      const chkAll = document.getElementById(`substChkAll_${idx}`);
      if (chkAll) chkAll.checked = true;
    }
    const msText = document.getElementById(`substMsText_${idx}`);
    if (msText) msText.textContent = 'All';
  });

  substCurrentPage = 1;
  filterSubstTableRows();
}
window.resetSubstanceFilters = resetSubstanceFilters;
window.resetSubstFilters = resetSubstanceFilters;

// =========================================================================
// 5. ON-DEMAND SUBSTANCE DETAILS DRAWER
// =========================================================================
async function fetchSupabaseSubstanceDetailRpc(casVal, nameVal) {
  const resp = await fetch(`${SUBST_SUPABASE_URL}/rest/v1/rpc/get_substance_detail`, {
    method: 'POST',
    headers: {
      'apikey': SUBST_SUPABASE_KEY,
      'Authorization': `Bearer ${SUBST_SUPABASE_KEY}`,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      p_cas: casVal || '',
      p_name: nameVal || ''
    })
  });
  if (!resp.ok) throw new Error(`RPC error: ${resp.status}`);
  return await resp.json();
}

async function openSubstDetailsDrawer(realIdx) {
  const row = substanceDataset[realIdx];
  if (!row) return;

  const casVal = String(row[0] || '').trim();
  const nameImdsVal = String(row[1] || '').trim();
  const nameShortVal = String(row[2] || '').trim();
  const gadslVal = String(row[3] || '').trim();
  const cacheKey = `${casVal}___${nameImdsVal}`;

  const titleEl = document.getElementById('drawerSubstanceTitle');
  if (titleEl) {
    const safeCas = window.escapeHtml(casVal);
    const safeCasAttr = window.escapeHtmlAttr(casVal);
    const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(casVal);
    titleEl.innerHTML = `
      <div class="flex-start gap-2 flex-wrap" style="align-items:center;">
        <span style="display:inline-flex; align-items:center; gap:6px;">🧪 CAS: ${casVal && casVal !== '-' ? `<span class="clickable-cid btn-action-soft text-xs" data-cas="${safeCasAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy" style="display:inline-flex; align-items:center; justify-content:center; height:24px; padding:0 8px; font-size:0.75rem; font-weight:700; font-family:inherit !important; line-height:1; cursor:pointer; box-sizing:border-box;">${safeCas}</span>` : '-'}</span>
        ${isValidCas ? `<button type="button" onclick="openEchaChemSearch('${safeCasAttr}', event)" data-tooltip="Search in ECHACHEM" class="btn-action-soft text-xs" style="display:inline-flex; align-items:center; justify-content:center; height:24px; padding:0 8px; font-size:0.75rem; font-weight:600; line-height:1; box-sizing:border-box;">🔗 ECHACHEM</button>` : ''}
      </div>`;
  }

  const infoCard = document.getElementById('drawerInfoCard');
  const extContainer = document.getElementById('drawerExtendedContainer');

  if (infoCard) {
    infoCard.innerHTML = `
      <div class="drawer-info-row empty-state-row text-sm" style="grid-column:1/-1;">
        <span>Loading metadata...</span>
      </div>`;
  }
  if (extContainer) {
    extContainer.innerHTML = `
      <div class="empty-state-row text-sm bg-slate" style="border-radius:8px;">
        <span>Loading regulatory details on-demand...</span>
      </div>`;
  }

  document.getElementById('drawerOverlay')?.style.setProperty('display', 'flex');

  let detail = substDetailCache.get(cacheKey);
  let rateLimitMsg = '';

  if (!detail) {
    try {
      const res = await fetchSupabaseSubstanceDetailRpc(casVal, nameImdsVal);
      if (res?.status === 'rate_limited') {
        rateLimitMsg = res.message || 'Detail view rate limit exceeded. Please try again later.';
      } else if (res?.status === 'success' && res.detail) {
        detail = res.detail;
        substDetailCache.set(cacheKey, detail);
      }
    } catch (e) {
      console.error(e);
    }
  }

  if (!detail) {
    if (extContainer) {
      if (rateLimitMsg) {
        extContainer.innerHTML = `<div style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; border-radius:8px; padding:16px; text-align:center; font-size:0.84rem; line-height:1.5;">⚠️ ${window.escapeHtml(rateLimitMsg)}</div>`;
      } else {
        extContainer.innerHTML = '<div class="text-danger p-4 text-center">Failed to load detail information.</div>';
      }
    }
    return;
  }

  const cleanDrawerVal = v => (!v || v === '-' || v === 'null') ? '' : String(v).trim();
  const cleanNameImds = cleanDrawerVal(detail.nameImds || nameImdsVal);
  const cleanNameShort = cleanDrawerVal(detail.nameShort || nameShortVal);
  const cleanGadsl = cleanDrawerVal(gadslVal);
  const imdsGroupsVal = cleanDrawerVal(detail.imdsGroups);
  const kreachPopsVal = cleanDrawerVal(detail.kreachPops);
  const tagsVal = cleanDrawerVal(detail.tags);
  let reachSvhcVal = cleanDrawerVal(detail.reachSvhc || detail.svhc || detail['REACH SVHC']);
  if (!reachSvhcVal && Array.isArray(substRawHeaders)) {
    const svhcIdx = substRawHeaders.findIndex(h => cleanSubstStr(h) === 'reachsvhc' || cleanSubstStr(h) === 'svhc');
    if (svhcIdx >= 0 && row[svhcIdx]) {
      reachSvhcVal = cleanDrawerVal(row[svhcIdx]);
    }
  }

  const metaGridFields = [
    { label: 'GADSL', valHtml: cleanGadsl ? `<span style="font-weight:700 !important;" class="${cleanGadsl.toUpperCase().includes('P') ? 'badge-status-p' : (cleanGadsl.toUpperCase().includes('D') ? 'badge-status-d' : '')}">${window.escapeHtml(cleanGadsl)}</span>` : '' },
    { label: 'Name (Alt)', valHtml: window.escapeHtml(cleanNameShort) },
    { label: 'REACH SVHC', valHtml: window.escapeHtml(reachSvhcVal) },
    { label: 'REACH XIV', valHtml: window.escapeHtml(cleanDrawerVal(detail.reachXivE)) },
    { label: 'REACH XIV Sunset', valHtml: window.escapeHtml(formatSubstDateStr(detail.reachXivS)) },
    { label: 'REACH XVII', valHtml: window.escapeHtml(cleanDrawerVal(detail.reachXvii)) },
    { label: 'SC POPs', valHtml: window.escapeHtml(cleanDrawerVal(detail.scPops)) },
    { label: 'Emerging', valHtml: window.escapeHtml(cleanDrawerVal(detail.emerging)) }
  ];

  if (infoCard) {
    const gridRowsHtml = metaGridFields.map(f => `
      <div class="drawer-info-row">
        <span class="drawer-info-label">${window.escapeHtml(f.label)}</span>
        <span class="drawer-info-val" title="${window.escapeHtmlAttr(f.valHtml.replace(/<[^>]+>/g, ''))}">${f.valHtml}</span>
      </div>`).join('');

    const bottomFullRowsHtml = `
      <div class="drawer-info-row" style="grid-column: 1 / -1; align-items: flex-start; line-height: 1.45; border-top: 1px dashed var(--border-gray); padding-top: 8px; margin-top: 6px;">
        <span class="drawer-info-label" style="margin-top: 1px;">Name</span>
        <span class="drawer-info-val font-semibold" style="white-space: normal; word-break: break-word;" title="${window.escapeHtmlAttr(cleanNameImds)}">${window.escapeHtml(cleanNameImds)}</span>
      </div>
      <div class="drawer-info-row" style="grid-column: 1 / -1; align-items: flex-start; line-height: 1.45; margin-top: 4px;">
        <span class="drawer-info-label" style="margin-top: 1px;">Substance Group</span>
        <span class="drawer-info-val" style="white-space: normal; word-break: break-word;" title="${window.escapeHtmlAttr(imdsGroupsVal)}">${window.escapeHtml(imdsGroupsVal)}</span>
      </div>
      <div class="drawer-info-row" style="grid-column: 1 / -1; align-items: flex-start; line-height: 1.45; margin-top: 4px;">
        <span class="drawer-info-label" style="margin-top: 1px;">KREACH & POPs</span>
        <span class="drawer-info-val" style="white-space: normal; word-break: break-word;" title="${window.escapeHtmlAttr(kreachPopsVal)}">${window.escapeHtml(kreachPopsVal)}</span>
      </div>
      <div class="drawer-info-row" style="grid-column: 1 / -1; align-items: flex-start; line-height: 1.45; margin-top: 4px;">
        <span class="drawer-info-label" style="margin-top: 1px;">Tags</span>
        <span class="drawer-info-val" style="white-space: normal; word-break: break-word;" title="${window.escapeHtmlAttr(tagsVal)}">${window.escapeHtml(tagsVal)}</span>
      </div>`;

    infoCard.innerHTML = gridRowsHtml + bottomFullRowsHtml;
  }

  const detailRows = [
    { label: 'GADSL Details', val: detail.gadsl2026 },
    { label: 'Applications / Remarks', val: detail.remarks },
    { label: 'Additional Notes', val: detail.notes }
  ];

  const detailRowsHtml = detailRows.map(cfg => {
    const rawVal = formatSubstBlank(cfg.val);
    const isEmpty = (!rawVal || rawVal === '-' || rawVal === 'null');
    const contentHtml = isEmpty ? '' : renderClickableContent(rawVal);
    return `<tr>
      <td class="drawer-matrix-label">📝 ${window.escapeHtml(cfg.label)}</td>
      <td class="drawer-matrix-val font-normal text-main" style="white-space:pre-wrap; word-break:break-word;">${contentHtml}</td>
    </tr>`;
  }).join('');

  if (extContainer) {
    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${detailRowsHtml}</tbody></table></div>`;
  }
}
window.openSubstDetailsDrawer = openSubstDetailsDrawer;

const closeDrawer = () => document.getElementById('drawerOverlay')?.style.setProperty('display', 'none');
window.closeDrawer = closeDrawer;

// =========================================================================
// 6. SUBSTANCE CHECKER ENGINE (Instant Local Screening)
// =========================================================================
function parseSubstInputItems(text) {
  if (!text) return [];
  const lines = text.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const seenKeys = new Set();
  const parsedItems = [];

  lines.forEach(line => {
    let rawCas = '', rawName = '';
    if (line.includes('\t')) {
      const parts = line.split('\t').map(p => p.trim());
      rawCas = parts[0] || '';
      rawName = parts.slice(1).join(' ').trim();
    } else if (line.includes('  ')) {
      const parts = line.split(/\s{2,}/).map(p => p.trim());
      rawCas = parts[0] || '';
      rawName = parts.slice(1).join(' ').trim();
    } else {
      rawCas = line.trim();
      rawName = '';
    }

    const uniqueKey = (rawCas.toUpperCase() + '___' + rawName.toUpperCase());
    if (!seenKeys.has(uniqueKey)) {
      seenKeys.add(uniqueKey);
      parsedItems.push({ rawCas, rawName });
    }
  });

  return parsedItems;
}

function clearSubstCheckerInput() {
  const inp = document.getElementById('substCheckerInput');
  if (inp) inp.value = '';
  document.getElementById('substCheckerCountLabel')?.replaceChildren(document.createTextNode('0 items detected'));
  document.getElementById('substCheckerResultCard')?.style.setProperty('display', 'none');
  document.getElementById('substCheckerBadge')?.style.setProperty('display', 'none');
  substCheckerRawRows = [];
  substCheckerFilteredRows = [];
  substCheckerFilters = {};
  substCheckerMultiFilters = {};
  activeSubstCheckerKpiFilterSet.clear();
}
window.clearSubstCheckerInput = clearSubstCheckerInput;

function runSubstChecker() {
  const items = parseSubstInputItems(document.getElementById('substCheckerInput')?.value.trim());
  document.getElementById('substCheckerCountLabel')?.replaceChildren(document.createTextNode(`${items.length} unique items detected`));

  if (!items.length) return alert('Please enter or paste at least one substance/CAS item.');
  if (!substanceDataset.length) return alert('Master substance data is not loaded yet. Please wait for sync.');

  if (!substMasterCasMap.size) {
    buildSubstanceIndexMaps();
  }

  const { casIdx, nameShortIdx, gadslIdx, imdsGroupsIdx, emergingIdx, nameImdsIdx } = substIndicesConfig;

  substCheckerRawRows = [];

  items.forEach(itemObj => {
    const { rawCas, rawName } = itemObj;
    const casUpper = rawCas.toUpperCase();
    const normName = normalizeSubstMatchKey(rawName);
    const normCas = normalizeSubstMatchKey(rawCas);

    let matchedRow = null;

    if (casUpper && casUpper !== '-' && casUpper !== 'SYSTEM' && substMasterCasMap.has(casUpper)) {
      matchedRow = substMasterCasMap.get(casUpper);
    } else if (normName && substMasterNameMap.has(normName)) {
      matchedRow = substMasterNameMap.get(normName);
    } else if (normCas && substMasterNameMap.has(normCas)) {
      matchedRow = substMasterNameMap.get(normCas);
    }

    if (matchedRow) {
      const gDetailVal = formatSubstBlank(matchedRow[4] || matchedRow[substIndicesConfig.gadslDetailIdx]);
      substCheckerRawRows.push({
        cas: matchedRow[casIdx] || rawCas,
        name: formatSubstBlank(matchedRow[nameImdsIdx]) || formatSubstBlank(matchedRow[nameShortIdx]) || rawName || '',
        gadsl: formatSubstBlank(matchedRow[gadslIdx]),
        gadslDetail: gDetailVal,
        imdsGroups: formatSubstBlank(matchedRow[imdsGroupsIdx]),
        emerging: formatSubstBlank(matchedRow[emergingIdx]),
        unmatched: ''
      });
    } else {
      substCheckerRawRows.push({
        cas: rawCas || '',
        name: rawName || 'Unknown / Not in Master DB',
        gadsl: '',
        gadslDetail: '',
        imdsGroups: '',
        emerging: '',
        unmatched: 'O'
      });
    }
  });

  activeSubstCheckerKpiFilterSet.clear();
  renderSubstCheckerKpiBar();

  const badge = document.getElementById('substCheckerBadge');
  if (badge) {
    badge.textContent = substCheckerRawRows.length;
    badge.style.display = 'inline-flex';
  }
  document.getElementById('substCheckerResultCard')?.style.setProperty('display', 'block');

  substCheckerFilters = {};
  substCheckerMultiFilters = { gadsl: new Set(), imdsGroups: new Set(), emerging: new Set() };
  resetSubstCheckerFilterInputs();
  filterSubstCheckerRows();
}
window.runSubstChecker = runSubstChecker;

function renderSubstCheckerKpiBar() {
  const kpiBar = document.getElementById('substCheckerKpiBar');
  if (!kpiBar) return;

  const total = substCheckerRawRows.length;
  let gadslPCount = 0, unmatchedCount = 0;

  substCheckerRawRows.forEach(r => {
    const g = String(r.gadsl || '').trim().toUpperCase();
    if (g === 'P' || g === 'P/SVHC' || (g.startsWith('P') && !g.includes('D'))) gadslPCount++;
    if (r.unmatched === 'O') unmatchedCount++;
  });

  const isAll = !activeSubstCheckerKpiFilterSet.size;

  const actionChips = [
    { key: 'ALL', label: '📥 CAS entered:', count: total, active: isAll },
    { key: 'GADSL_P', label: '🚨 GADSL P:', count: gadslPCount, active: activeSubstCheckerKpiFilterSet.has('GADSL_P'), color: '#dc2626' },
    { key: 'UNMATCHED', label: '⚠️ Unmatched:', count: unmatchedCount, active: activeSubstCheckerKpiFilterSet.has('UNMATCHED'), color: '#ea580c' }
  ];

  kpiBar.innerHTML = actionChips.map(c => `
    <div class="smelter-analysis-kpi-chip insight-chip tag ${c.active ? 'active' : ''}" style="cursor:pointer;" onclick="toggleSubstCheckerKpiFilter('${c.key}')">
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:600;">${c.label}</span>
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:700;">${c.count}</span>
    </div>`).join('');
}
window.renderSubstCheckerKpiBar = renderSubstCheckerKpiBar;

function toggleSubstCheckerKpiFilter(type) {
  if (type === 'ALL') {
    activeSubstCheckerKpiFilterSet.clear();
  } else {
    activeSubstCheckerKpiFilterSet.has(type) ? activeSubstCheckerKpiFilterSet.delete(type) : activeSubstCheckerKpiFilterSet.add(type);
  }
  renderSubstCheckerKpiBar();
  filterSubstCheckerRows();
}
window.toggleSubstCheckerKpiFilter = toggleSubstCheckerKpiFilter;

function resetSubstCheckerFilterInputs() {
  ['checkerFilterCas', 'checkerFilterName', 'checkerFilterRemarks'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.value = '';
  });
  ['gadsl', 'imdsGroups', 'emerging'].forEach(k => {
    const txt = document.getElementById(`checkerMsText_${k}`);
    if (txt) txt.textContent = 'All';
    if (substCheckerMultiFilters[k]) substCheckerMultiFilters[k].clear();
  });
}

function resetSubstCheckerFilter() {
  resetSubstCheckerFilterInputs();
  substCheckerFilters = {};
  activeSubstCheckerKpiFilterSet.clear();
  renderSubstCheckerKpiBar();
  filterSubstCheckerRows();
}
window.resetSubstCheckerFilter = resetSubstCheckerFilter;

function onSubstCheckerFilterChange(propKey, val) {
  substCheckerFilters[propKey] = val.trim();
  clearTimeout(substCheckerFilterDebounceTimer);
  substCheckerFilterDebounceTimer = setTimeout(filterSubstCheckerRows, 120);
}
window.onSubstCheckerFilterChange = onSubstCheckerFilterChange;

function toggleSubstCheckerDropdown(key) {
  const dd = document.getElementById(`checkerMsDropdown_${key}`);
  const btn = document.getElementById(`checkerMsBtn_${key}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSingleSubstCheckerDropdown(key);
    const r = btn.getBoundingClientRect();
    let topPos = r.bottom + 2;
    if (topPos + 250 > window.innerHeight && r.top > 250) topPos = r.top - 252;
    let leftPos = r.left;
    if (leftPos + 240 > window.innerWidth) leftPos = Math.max(10, window.innerWidth - 250);
    dd.style.top = `${topPos}px`;
    dd.style.left = `${leftPos}px`;
    dd.classList.add('show');
  }
}
window.toggleSubstCheckerDropdown = toggleSubstCheckerDropdown;

function populateSingleSubstCheckerDropdown(key) {
  const dd = document.getElementById(`checkerMsDropdown_${key}`);
  if (!dd) return;

  const currentSet = substCheckerMultiFilters[key] || new Set();
  const uniqueSet = new Set();
  let hasEmpty = false;

  substCheckerRawRows.forEach(r => {
    const rawVal = r[key];
    const val = formatSubstBlank(rawVal);
    if (!val || val === '-') hasEmpty = true;
    else uniqueSet.add(val);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmpty) unique.unshift('(blank)');

  const validSet = new Set(unique);
  for (const val of currentSet) {
    if (!validSet.has(val)) currentSet.delete(val);
  }

  const txt = document.getElementById(`checkerMsText_${key}`);
  if (txt) txt.textContent = currentSet.size ? `${currentSet.size} selected` : 'All';

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="checkerChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSubstCheckerDropdown('${key}', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(v => {
      let displayLabel = window.escapeHtml(v);
      if (v === '(blank)') displayLabel = '<span style="color:#999;">(blank)</span>';
      else if (key === 'gadsl') displayLabel = renderGadslBadge(v) || window.escapeHtml(v);
      const safeAttrVal = window.escapeHtmlAttr(v);
      return `<label class="multiselect-item"><input type="checkbox" value="${safeAttrVal}" ${currentSet.has(v) ? 'checked' : ''} data-key="${key}" data-val="${safeAttrVal}" onchange="toggleSubstCheckerDropdownItemElement(this)"> <span>${displayLabel}</span></label>`;
    }).join('');
}

function selectAllSubstCheckerDropdown(key, chk) {
  if (!substCheckerMultiFilters[key]) substCheckerMultiFilters[key] = new Set();
  substCheckerMultiFilters[key].clear();
  document.querySelectorAll(`#checkerMsDropdown_${key} input[type="checkbox"]`).forEach(c => { if (c !== chk) c.checked = false; });
  const txt = document.getElementById(`checkerMsText_${key}`);
  if (txt) txt.textContent = 'All';
  filterSubstCheckerRows();
}
window.selectAllSubstCheckerDropdown = selectAllSubstCheckerDropdown;

function toggleSubstCheckerDropdownItemElement(chk) {
  if (!chk) return;
  const key = chk.getAttribute('data-key');
  const val = chk.getAttribute('data-val');
  toggleSubstCheckerDropdownItem(key, val, chk.checked);
}
window.toggleSubstCheckerDropdownItemElement = toggleSubstCheckerDropdownItemElement;

function toggleSubstCheckerDropdownItem(key, val, chk) {
  if (!substCheckerMultiFilters[key]) substCheckerMultiFilters[key] = new Set();
  chk ? substCheckerMultiFilters[key].add(val) : substCheckerMultiFilters[key].delete(val);
  const all = document.getElementById(`checkerChkAll_${key}`);
  if (all) all.checked = !substCheckerMultiFilters[key].size;
  const txt = document.getElementById(`checkerMsText_${key}`);
  if (txt) txt.textContent = substCheckerMultiFilters[key].size ? `${substCheckerMultiFilters[key].size} selected` : 'All';
  filterSubstCheckerRows();
}
window.toggleSubstCheckerDropdownItem = toggleSubstCheckerDropdownItem;

function filterSubstCheckerRows() {
  substCheckerFilteredRows = substCheckerRawRows.filter(r => {
    if (activeSubstCheckerKpiFilterSet.size) {
      let ok = false;
      const g = String(r.gadsl || '').trim().toUpperCase();
      if (activeSubstCheckerKpiFilterSet.has('GADSL_P') && (g === 'P' || g === 'P/SVHC' || (g.startsWith('P') && !g.includes('D')))) ok = true;
      if (activeSubstCheckerKpiFilterSet.has('UNMATCHED') && r.unmatched === 'O') ok = true;
      if (!ok) return false;
    }

    for (const [propKey, kw] of Object.entries(substCheckerFilters)) {
      if (!kw) continue;
      const val = String(r[propKey] || '').trim();
      if (!val.toLowerCase().includes(kw.toLowerCase())) return false;
    }

    for (const [key, set] of Object.entries(substCheckerMultiFilters)) {
      if (!set || !set.size) continue;
      const cellVal = formatSubstBlank(r[key]);
      const isBlank = (!cellVal || cellVal === '-');
      if (isBlank) {
        if (!set.has('(blank)')) return false;
      } else {
        if (!set.has(cellVal)) return false;
      }
    }
    return true;
  });

  renderSubstCheckerTable();
}
window.filterSubstCheckerRows = filterSubstCheckerRows;

function renderSubstCheckerTable() {
  const tbody = document.getElementById('substCheckerTableBody');
  if (!tbody) return;
  document.getElementById('substCheckerResultBadge')?.replaceChildren(document.createTextNode(`Showing ${substCheckerFilteredRows.length} of ${substCheckerRawRows.length} records`));

  if (!substCheckerFilteredRows.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state-row text-sm">No matching substance records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = substCheckerFilteredRows.map((r, i) => {
    const cacheKey = `${r.cas}___${r.name}`;
    const cachedDetail = r.unmatched !== 'O' ? substDetailCache.get(cacheKey) : null;
    const hasGadslDetail = Boolean(r.gadslDetail && r.gadslDetail !== '-');
    const hasRemarks = Boolean(cachedDetail?.remarks && cachedDetail.remarks !== '-');
    const hasNotes = Boolean(cachedDetail?.notes && cachedDetail.notes !== '-');

    const shouldShowBtn = r.unmatched !== 'O' && (
      cachedDetail ? (hasGadslDetail || hasRemarks || hasNotes) : hasGadslDetail
    );

    const remarksCellHtml = shouldShowBtn
      ? `<button type="button" class="btn-action-soft text-xs" onclick="openSubstRemarksModal(${i})" data-tooltip="Click to view details">📝 View</button>`
      : '';

    const cleanDisplay = v => (!v || v === '-' ? '' : v);
    const safeCas = window.escapeHtml(r.cas || '');
    const safeCasAttr = window.escapeHtmlAttr(r.cas || '');
    const safeName = window.escapeHtml(r.name || '');
    const safeNameAttr = window.escapeHtmlAttr(r.name || '');
    const safeImdsGroups = window.escapeHtml(cleanDisplay(r.imdsGroups));
    const safeImdsGroupsAttr = window.escapeHtmlAttr(cleanDisplay(r.imdsGroups));
    const safeEmerging = window.escapeHtml(cleanDisplay(r.emerging));
    const safeEmergingAttr = window.escapeHtmlAttr(cleanDisplay(r.emerging));

    const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(r.cas || '');
    return `
      <tr>
        <td class="data-cell text-center text-muted text-sm font-normal">${i + 1}</td>
        <td class="data-cell text-left font-mono">
          <div class="flex-between gap-1" style="width:100%; min-width:0;">
            <span class="clickable-cid text-sm" data-cas="${safeCasAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy">${safeCas}</span>
            ${isValidCas ? `<button type="button" class="btn-view-drawer" onclick="openEchaChemSearch('${safeCasAttr}', event)" data-tooltip="Search in ECHACHEM">🔗</button>` : ''}
          </div>
        </td>
        <td class="data-cell text-sm cell-ellipsis" title="${safeNameAttr}">${safeName}</td>
        <td class="data-cell text-center">${renderGadslBadge(r.gadsl)}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" title="${safeImdsGroupsAttr}">${safeImdsGroups}</td>
        <td class="data-cell text-center text-sm cell-ellipsis" title="${safeEmergingAttr}">${safeEmerging}</td>
        <td class="data-cell text-center">${remarksCellHtml}</td>
      </tr>`;
  }).join('');
}
window.renderSubstCheckerTable = renderSubstCheckerTable;

async function openSubstRemarksModal(filteredIdx) {
  const row = substCheckerFilteredRows[filteredIdx];
  if (!row) return;

  const modal = document.getElementById('substRemarksModal');
  if (modal) {
    const dialog = modal.querySelector('.modal-content, .modal-dialog, .modal-card, [class*="modal"]') || modal.firstElementChild;
    if (dialog && dialog !== modal) {
      dialog.style.maxWidth = '860px';
      dialog.style.width = '92%';
    }
  }

  const titleEl = document.getElementById('substRemarksModalTitle');
  if (titleEl) {
    titleEl.textContent = `📝 Additional Info (CAS: ${row.cas})`;
  }

  const bodyContainer = modal?.querySelector('div[style*="overflow-y: auto"]') || modal?.querySelector('.modal-card > div');
  if (bodyContainer) {
    bodyContainer.innerHTML = `
      <div class="empty-state-row text-sm bg-slate" style="border-radius:8px; border:1px solid #e2e8f0;">
        <span>Loading Additional Info on-demand...</span>
      </div>`;
  }

  modal?.style.setProperty('display', 'flex');

  const cacheKey = `${row.cas}___${row.name}`;
  let detail = substDetailCache.get(cacheKey);
  let rateLimitMsg = '';
  if (!detail && row.cas) {
    try {
      const res = await fetchSupabaseSubstanceDetailRpc(row.cas, row.name);
      if (res?.status === 'rate_limited') {
        rateLimitMsg = res.message || 'Detail view rate limit exceeded. Please try again later.';
      } else if (res?.status === 'success' && res.detail) {
        detail = res.detail;
        substDetailCache.set(cacheKey, detail);
        renderSubstCheckerTable();
      }
    } catch (e) {
      console.error(e);
    }
  }

  if (!detail && rateLimitMsg) {
    if (bodyContainer) {
      bodyContainer.innerHTML = `<div style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; border-radius:8px; padding:16px; text-align:center; font-size:0.84rem; line-height:1.5;">⚠️ ${window.escapeHtml(rateLimitMsg)}</div>`;
    }
    return;
  }

  const gadslDetailVal = detail?.gadsl2026 || row.gadslDetail || '';
  const remVal = detail?.remarks || '';
  const notVal = detail?.notes || '';

  const cards = [
    { title: 'GADSL Details', icon: '📦', val: gadslDetailVal },
    { title: 'Applications / Remarks', icon: '📝', val: remVal },
    { title: 'Additional Notes', icon: '📝', val: notVal }
  ];

  if (bodyContainer) {
    bodyContainer.innerHTML = cards.map(c => {
      const hasContent = Boolean(c.val && c.val !== '-');
      const displayVal = hasContent ? c.val : '';
      return `
        <div class="bg-slate p-2 mb-3" style="border:1px solid var(--border-gray); border-radius:6px;">
          <div class="flex-start gap-1 mb-1 font-bold text-main">
            <span>${c.icon}</span> <span>${window.escapeHtml(c.title)}</span>
          </div>
          <div class="text-body text-base" style="white-space:pre-wrap; word-break:break-word; line-height:1.5;">${renderClickableContent(displayVal)}</div>
        </div>`;
    }).join('');
  }
}
window.openSubstRemarksModal = openSubstRemarksModal;

function closeSubstRemarksModal() {
  document.getElementById('substRemarksModal')?.style.setProperty('display', 'none');
}
window.closeSubstRemarksModal = closeSubstRemarksModal;

async function copySubstCheckerTable() {
  if (!substCheckerFilteredRows.length) return alert('No substance analysis records available to copy.');
  const btn = document.getElementById('btnCopySubstChecker'), orgHtml = btn?.innerHTML || '';
  const headers = ['No.', 'CAS', 'Name', 'GADSL/SVHC', 'Substance Group', 'Emerging'];
  const rowsData = substCheckerFilteredRows.map((r, i) => [i + 1, r.cas, r.name, r.gadsl, r.imdsGroups, r.emerging]);

  let tsv = headers.join('\t') + '\n';
  rowsData.forEach(r => { tsv += r.join('\t') + '\n'; });

  try {
    await navigator.clipboard.writeText(tsv);
    if (btn) { btn.innerHTML = '✓ Copied!'; btn.style.color = '#16a34a'; setTimeout(() => { btn.innerHTML = orgHtml; btn.style.color = ''; }, 1500); }
  } catch (e) { alert('Failed to copy table.'); }
}
window.copySubstCheckerTable = copySubstCheckerTable;

// =========================================================================
// 7. INDUSTRY UPDATES ENGINE (Supabase: ws_industry_updates + Admin CRUD)
// =========================================================================
async function fetchIndustryUpdatesFromSupabase() {
  const sb = getChemhubSupabase();
  if (!sb) return [];

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  const selectCols = 'id, monitored_at, region, source_endpoint, source_url, published_date, title, link_url, jurisdiction, status, domain, category, regulation, summary, more_details_url, remarks';

  let mergedRows = [];

  if (!isAdmin) {
    const { data, error } = await sb
      .from('ws_industry_updates')
      .select(selectCols)
      .in('status', ['In Progress', 'in-progress', 'In-Progress', 'Completed', 'completed'])
      .order('monitored_at', { ascending: false })
      .order('id', { ascending: false });

    if (error) {
      console.error('fetchIndustryUpdatesFromSupabase error:', error);
      return [];
    }
    mergedRows = Array.isArray(data) ? data : [];
  } else {
    const buildAdminRangeQuery = (from, to) => sb
      .from('ws_industry_updates')
      .select(selectCols)
      .order('monitored_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    const [res1, res2] = await Promise.all([
      buildAdminRangeQuery(0, 999),
      buildAdminRangeQuery(1000, 1999)
    ]);

    if (res1.error) {
      console.error('fetchIndustryUpdatesFromSupabase (0-999) error:', res1.error);
      return [];
    }
    if (res2.error) {
      console.warn('fetchIndustryUpdatesFromSupabase (1000-1999) warning:', res2.error);
    }

    const combined = [
      ...(Array.isArray(res1.data) ? res1.data : []),
      ...(Array.isArray(res2.data) ? res2.data : [])
    ];
    const dedupMap = new Map();
    combined.forEach(row => {
      if (row && row.id != null && !dedupMap.has(row.id)) {
        dedupMap.set(row.id, row);
      }
    });
    mergedRows = Array.from(dedupMap.values());
  }

  substIndustryUpdatesRawData = mergedRows;
  if (document.getElementById('substSubPaneRegNews')?.classList.contains('active')) {
    renderSubstRegNewsTable();
  }
  return substIndustryUpdatesRawData;
}

async function loadAndRenderIndustryUpdates(forceRefresh = false) {
  if (forceRefresh || !substIndustryUpdatesRawData.length) {
    await fetchIndustryUpdatesFromSupabase();
  }
  renderSubstRegNewsTable();
}

function reloadIndustryUpdates() {
  loadAndRenderIndustryUpdates(true);
}
window.reloadIndustryUpdates = reloadIndustryUpdates;

function getSubstRegNewsSummaryText(row) {
  const rawSummary = String(row.summary || '').trim();
  if (rawSummary && rawSummary !== '-') {
    return { text: rawSummary, isPlaceholder: false };
  }
  const stClean = String(row.status || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (stClean === 'in-progress') {
    return { text: 'Under Review - To Be Updated Soon', isPlaceholder: true };
  }
  if (stClean === 'completed') {
    return { text: 'No Notable Updates', isPlaceholder: true };
  }
  return { text: '', isPlaceholder: true };
}

function renderSubstRegNewsTable() {
  const headRow = document.getElementById('substRegNewsHeadRow');
  const filterRow = document.getElementById('substRegNewsFilterRow');
  const tbody = document.getElementById('substRegNewsTableBody');
  const badge = document.getElementById('substRegNewsBadgeCount');
  if (!headRow || !filterRow || !tbody) return;

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  updateChemhubAdminUI();

  substRegNewsRows = (substIndustryUpdatesRawData || []).filter(row => {
    if (isAdmin) return true;
    const stClean = String(row.status || '').trim().toLowerCase().replace(/\s+/g, '-');
    return stClean === 'completed' || stClean === 'in-progress';
  });

  const columns = [
    { label: 'No.', width: '3.5%', filterType: 'none' },
    { label: 'Monitored', width: '6.5%', filterType: 'text', prop: 'monitored_at' },
    { label: 'Source / Endpoint', width: '11%', filterType: 'text', prop: 'source_endpoint' },
    { label: 'Title', width: isAdmin ? '14%' : '16%', filterType: 'text', prop: 'title' },
    ...(isAdmin ? [{ label: 'Status', width: '7.5%', filterType: 'dropdown', key: 'status', prop: 'status' }] : []),
    { label: 'Jurisdiction', width: '6.5%', filterType: 'dropdown', key: 'jurisdiction', prop: 'jurisdiction' },
    { label: 'Domain', width: '6.5%', filterType: 'dropdown', key: 'domain', prop: 'domain' },
    { label: 'Category', width: '6.5%', filterType: 'dropdown', key: 'category', prop: 'category' },
    { label: 'Regulation', width: '7.5%', filterType: 'dropdown', key: 'subcategory', prop: 'regulation' },
    { label: 'Summary', width: 'auto', filterType: 'text', prop: 'summary' },
    ...(isAdmin ? [{ label: 'Action', width: '4.5%', filterType: 'none' }] : [])
  ];

  const colCount = columns.length;

  headRow.innerHTML = columns.map(c =>
    `<th class="data-table-th text-sm" style="width:${c.width}; max-width:${c.width};" title="${window.escapeHtmlAttr(c.label)}">${window.escapeHtml(c.label)}</th>`
  ).join('');

  filterRow.innerHTML = columns.map(c => {
    if (c.filterType === 'none') {
      return `<th class="filter-th" style="width:${c.width}; padding:4px 2px; text-align:center;"></th>`;
    }
    if (c.filterType === 'dropdown') {
      const currentSet = substRegNewsMultiFilters[c.key] || new Set();
      const btnText = !currentSet.size ? 'All' : `${currentSet.size} selected`;
      return `
        <th class="filter-th" style="width:${c.width}; padding:4px 2px; box-sizing:border-box;">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="substNewsMsBtn_${c.key}" onclick="toggleSubstRegNewsDropdown('${c.key}')" style="padding:3px 4px; font-size:0.75rem;">
              <span class="multiselect-btn-text" id="substNewsMsText_${c.key}">${btnText}</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="substNewsMsDropdown_${c.key}"></div>
          </div>
        </th>`;
    }
    const curVal = substRegNewsFilters[c.prop] || '';
    return `
      <th class="filter-th" style="width:${c.width}; padding:4px 3px; box-sizing:border-box;">
        <input type="text" class="filter-input" placeholder="Filter..." value="${window.escapeHtmlAttr(curVal)}" oninput="onSubstRegNewsFilterChange('${c.prop}', this.value)" style="width:100%; padding:3px 5px; font-size:0.75rem; box-sizing:border-box;">
      </th>`;
  }).join('');

  if (!substRegNewsRows.length) {
    tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state-row text-sm">No Regulatory Updates Found.</td></tr>`;
    if (badge) badge.textContent = '0 items';
    return;
  }

  filterSubstRegNewsRows();
}
window.renderSubstRegNewsTable = renderSubstRegNewsTable;

function getSubstRegNewsAvailableRows(excludeKey = '') {
  return substRegNewsRows.filter(row => {
    if (excludeKey !== 'status' && substRegNewsMultiFilters.status?.size > 0) {
      const st = String(row.status || '').trim();
      if (!substRegNewsMultiFilters.status.has(st || '(blank)')) return false;
    }
    if (excludeKey !== 'jurisdiction' && substRegNewsMultiFilters.jurisdiction?.size > 0) {
      const jur = String(row.jurisdiction || '').trim();
      if (!substRegNewsMultiFilters.jurisdiction.has(jur || '(blank)')) return false;
    }
    if (excludeKey !== 'domain' && substRegNewsMultiFilters.domain?.size > 0) {
      const dom = String(row.domain || '').trim();
      if (!substRegNewsMultiFilters.domain.has(dom || '(blank)')) return false;
    }
    if (excludeKey !== 'category' && substRegNewsMultiFilters.category?.size > 0) {
      const cat = String(row.category || '').trim();
      if (!substRegNewsMultiFilters.category.has(cat || '(blank)')) return false;
    }
    if (excludeKey !== 'subcategory' && substRegNewsMultiFilters.subcategory?.size > 0) {
      const sub = String(row.regulation || '').trim();
      if (!substRegNewsMultiFilters.subcategory.has(sub || '(blank)')) return false;
    }
    for (const [prop, kw] of Object.entries(substRegNewsFilters)) {
      if (!kw) continue;
      const cellVal = (prop === 'summary' ? getSubstRegNewsSummaryText(row).text : String(row[prop] || '')).toLowerCase();
      if (!cellVal.includes(kw)) return false;
    }
    return true;
  });
}

function populateSingleSubstRegNewsDropdown(key) {
  const dd = document.getElementById(`substNewsMsDropdown_${key}`);
  if (!dd) return;

  const propMap = {
    status: 'status',
    jurisdiction: 'jurisdiction',
    domain: 'domain',
    category: 'category',
    subcategory: 'regulation'
  };
  const prop = propMap[key];
  const availableRows = getSubstRegNewsAvailableRows(key);
  const currentSet = substRegNewsMultiFilters[key] || new Set();
  const uniqueSet = new Set();
  let hasEmptyCell = false;

  availableRows.forEach(row => {
    const rawVal = String(row[prop] || '').trim();
    if (!rawVal) hasEmptyCell = true;
    else uniqueSet.add(rawVal);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmptyCell) unique.unshift('(blank)');

  const validSet = new Set(unique);
  for (const v of currentSet) {
    if (!validSet.has(v)) currentSet.delete(v);
  }

  const msText = document.getElementById(`substNewsMsText_${key}`);
  if (msText) msText.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="substNewsChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSubstRegNewsDropdown('${key}', this)">
      <span>(Select All)</span>
    </label>
    <hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(val => {
      let displayLabel = window.escapeHtml(val);
      if (val === '(blank)') displayLabel = '<span style="color:#999;">(blank)</span>';
      const safeAttrVal = window.escapeHtmlAttr(val);
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${safeAttrVal}" ${currentSet.has(val) ? 'checked' : ''} data-key="${key}" data-val="${safeAttrVal}" onchange="toggleSubstRegNewsDropdownItemElement(this)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleSubstRegNewsDropdown(key) {
  const dd = document.getElementById(`substNewsMsDropdown_${key}`);
  const btn = document.getElementById(`substNewsMsBtn_${key}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSingleSubstRegNewsDropdown(key);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 240))}px`;
    dd.classList.add('show');
  }
}
window.toggleSubstRegNewsDropdown = toggleSubstRegNewsDropdown;

function selectAllSubstRegNewsDropdown(key, chk) {
  if (!substRegNewsMultiFilters[key]) substRegNewsMultiFilters[key] = new Set();
  substRegNewsMultiFilters[key].clear();
  document.querySelectorAll(`#substNewsMsDropdown_${key} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const msText = document.getElementById(`substNewsMsText_${key}`);
  if (msText) msText.textContent = 'All';
  filterSubstRegNewsRows();
}
window.selectAllSubstRegNewsDropdown = selectAllSubstRegNewsDropdown;

function toggleSubstRegNewsDropdownItemElement(chk) {
  if (!chk) return;
  const key = chk.getAttribute('data-key');
  const val = chk.getAttribute('data-val');
  toggleSubstRegNewsDropdownItem(key, val, chk.checked);
}
window.toggleSubstRegNewsDropdownItemElement = toggleSubstRegNewsDropdownItemElement;

function toggleSubstRegNewsDropdownItem(key, val, checked) {
  if (!substRegNewsMultiFilters[key]) substRegNewsMultiFilters[key] = new Set();
  checked ? substRegNewsMultiFilters[key].add(val) : substRegNewsMultiFilters[key].delete(val);
  const cnt = substRegNewsMultiFilters[key].size;
  const chkAll = document.getElementById(`substNewsChkAll_${key}`);
  if (chkAll) chkAll.checked = !cnt;
  const msText = document.getElementById(`substNewsMsText_${key}`);
  if (msText) msText.textContent = !cnt ? 'All' : `${cnt} selected`;
  filterSubstRegNewsRows();
}
window.toggleSubstRegNewsDropdownItem = toggleSubstRegNewsDropdownItem;

function onSubstRegNewsFilterChange(prop, val) {
  substRegNewsFilters[prop] = val.toLowerCase().trim();
  substRegNewsCurrentPage = 1;
  filterSubstRegNewsRows();
}
window.onSubstRegNewsFilterChange = onSubstRegNewsFilterChange;

function resetSubstRegNewsFilters() {
  substRegNewsFilters = {};
  substRegNewsMultiFilters = {
    status: new Set(),
    jurisdiction: new Set(),
    domain: new Set(),
    category: new Set(),
    subcategory: new Set()
  };
  document.querySelectorAll('#substRegNewsFilterRow .filter-input').forEach(i => i.value = '');
  ['status', 'jurisdiction', 'domain', 'category', 'subcategory'].forEach(key => {
    const textEl = document.getElementById(`substNewsMsText_${key}`);
    if (textEl) textEl.textContent = 'All';
    const chkAll = document.getElementById(`substNewsChkAll_${key}`);
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll(`#substNewsMsDropdown_${key} input[type="checkbox"]`).forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
  });
  substRegNewsCurrentPage = 1;
  filterSubstRegNewsRows();
}
window.resetSubstRegNewsFilters = resetSubstRegNewsFilters;

function filterSubstRegNewsRows() {
  substRegNewsFilteredRows = getSubstRegNewsAvailableRows('');
  renderSubstRegNewsCurrentPage();
}
window.filterSubstRegNewsRows = filterSubstRegNewsRows;

function renderSubstRegNewsCurrentPage() {
  const tbody = document.getElementById('substRegNewsTableBody');
  const badge = document.getElementById('substRegNewsBadgeCount');
  if (!tbody) return;

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  const colCount = isAdmin ? 11 : 9;

  const totalMatches = substRegNewsFilteredRows.length;
  const totalPages = Math.ceil(totalMatches / substRegNewsPageSize) || 1;
  substRegNewsCurrentPage = Math.max(1, Math.min(substRegNewsCurrentPage, totalPages));

  if (badge) badge.textContent = `${totalMatches.toLocaleString()} of ${substRegNewsRows.length.toLocaleString()} items`;

  const pageInfo = document.getElementById('substNewsPageInfoDisplay');
  if (pageInfo) pageInfo.textContent = `Page ${substRegNewsCurrentPage.toLocaleString()} of ${totalPages.toLocaleString()}`;

  const prev = document.getElementById('btnSubstNewsPrevPage');
  const next = document.getElementById('btnSubstNewsNextPage');
  if (prev) prev.disabled = substRegNewsCurrentPage <= 1;
  if (next) next.disabled = substRegNewsCurrentPage >= totalPages;

  if (!totalMatches) {
    tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state-row text-sm">No matching regulatory news found.</td></tr>`;
    return;
  }

  const start = (substRegNewsCurrentPage - 1) * substRegNewsPageSize;
  const end = Math.min(start + substRegNewsPageSize, totalMatches);
  const wrapStyle = 'display:block; white-space:normal; word-break:break-word; line-height:1.4;';

  let html = '';
  for (let i = start; i < end; i++) {
    const row = substRegNewsFilteredRows[i];
    const no = i + 1;
    const rawExecTime = String(row.monitored_at || '').trim();
    const execTime = rawExecTime.split(' ')[0] || '-';
    const sourceEndpoint = String(row.source_endpoint || '').trim();
    const sourceUrl = String(row.source_url || '').trim();
    const title = String(row.title || '').trim();
    const link = String(row.link_url || '').trim();
    const statusVal = String(row.status || '').trim();
    const jurisdiction = String(row.jurisdiction || '').trim();
    const domain = String(row.domain || '').trim();
    const category = String(row.category || '').trim();
    const subcategory = String(row.regulation || '').trim();
    const { text: summaryText, isPlaceholder: isSummaryPlaceholder } = getSubstRegNewsSummaryText(row);
    const moreDetails = String(row.more_details_url || '').trim();
    const remarksText = String(row.remarks || '').trim();

    const isSourceLink = /^https?:\/\//i.test(sourceUrl);
    const sourceHtml = isSourceLink
      ? `<a href="${window.escapeHtmlAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:none; ${wrapStyle}" title="${window.escapeHtmlAttr(sourceEndpoint)}">${window.escapeHtml(sourceEndpoint || '-')}</a>`
      : `<span style="${wrapStyle}" title="${window.escapeHtmlAttr(sourceEndpoint)}">${window.escapeHtml(sourceEndpoint || '-')}</span>`;

    const isLinkUrl = /^https?:\/\//i.test(link);
    const titleHtml = isLinkUrl
      ? `<a href="${window.escapeHtmlAttr(link)}" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:none; ${wrapStyle}" title="${window.escapeHtmlAttr(title)}">${window.escapeHtml(title || '-')}</a>`
      : `<span style="color:#1f2937; ${wrapStyle}" title="${window.escapeHtmlAttr(title)}">${window.escapeHtml(title || '-')}</span>`;

    const isMoreDetailsLink = /^https?:\/\//i.test(moreDetails);
    let summaryHtml = '<span style="color:#94a3b8;">-</span>';
    if (summaryText) {
      if (isSummaryPlaceholder) {
        summaryHtml = `<div style="color:#94a3b8; font-size:0.75rem; line-height:1.4; font-weight:normal; white-space:pre-line; word-break:break-word;" title="${window.escapeHtmlAttr(summaryText)}">${window.escapeHtml(summaryText)}</div>`;
      } else {
        summaryHtml = isMoreDetailsLink
          ? `<a href="${window.escapeHtmlAttr(moreDetails)}" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:none; font-size:0.75rem; line-height:1.4; display:block; white-space:pre-line; word-break:break-word;" title="${window.escapeHtmlAttr(summaryText)}">${window.escapeHtml(summaryText)}</a>`
          : `<div style="color:#475569; font-size:0.75rem; line-height:1.4; font-weight:normal; white-space:pre-line; word-break:break-word;" title="${window.escapeHtmlAttr(summaryText)}">${window.escapeHtml(summaryText)}</div>`;
      }
    }

    const adminStatusCell = isAdmin
      ? `<td class="data-cell text-center text-xs text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(statusVal)}">${window.escapeHtml(statusVal)}</td>`
      : '';

    const editTooltip = remarksText ? `Edit (Remarks: ${remarksText})` : 'Edit item';
    const adminActionCell = isAdmin
      ? `<td class="data-cell text-center" style="white-space:nowrap;">
          <button type="button" class="btn-row-action btn-edit" onclick="openIndustryUpdateModal(${row.id})" data-tooltip="${window.escapeHtmlAttr(editTooltip)}">✏️</button>
         </td>`
      : '';

    html += `
      <tr style="min-height:36px; border-bottom:1px solid #f1f5f9;">
        <td class="data-cell text-center text-muted text-sm font-normal" style="white-space:nowrap;">${no}</td>
        <td class="data-cell text-center font-mono text-xs text-muted font-normal" style="white-space:nowrap;" title="${window.escapeHtmlAttr(rawExecTime)}">${window.escapeHtml(execTime)}</td>
        <td class="data-cell text-sm" style="vertical-align:middle; white-space:normal; word-break:break-word;">${sourceHtml}</td>
        <td class="data-cell text-sm" style="vertical-align:middle; white-space:normal; word-break:break-word;">${titleHtml}</td>
        ${adminStatusCell}
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(jurisdiction)}">${window.escapeHtml(jurisdiction)}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(domain)}">${window.escapeHtml(domain)}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(category)}">${window.escapeHtml(category)}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(subcategory)}">${window.escapeHtml(subcategory)}</td>
        <td class="data-cell text-xs" style="vertical-align:middle;">${summaryHtml}</td>
        ${adminActionCell}
      </tr>`;
  }

  tbody.innerHTML = html;
}
window.renderSubstRegNewsCurrentPage = renderSubstRegNewsCurrentPage;

function goToSubstRegNewsPage(p) {
  substRegNewsCurrentPage = p;
  renderSubstRegNewsCurrentPage();
}
window.goToSubstRegNewsPage = goToSubstRegNewsPage;

function changeSubstRegNewsPageSize(s) {
  substRegNewsPageSize = parseInt(s, 10);
  substRegNewsCurrentPage = 1;
  renderSubstRegNewsCurrentPage();
}
window.changeSubstRegNewsPageSize = changeSubstRegNewsPageSize;

// Industry Updates Admin CRUD Modal Handlers
function setIndustryUpdateFieldReadOnly(el, isReadOnly) {
  if (!el) return;
  el.readOnly = isReadOnly;
  el.style.backgroundColor = isReadOnly ? '#f1f5f9' : '#ffffff';
  el.style.color = isReadOnly ? '#64748b' : 'var(--text-main)';
  el.style.cursor = isReadOnly ? 'not-allowed' : '';
}

function openIndustryUpdateModal(id = null) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;

  const modal = document.getElementById('industryUpdateModal');
  if (!modal) return;

  const titleEl = document.getElementById('iuModalTitle');
  const delBtn = document.getElementById('btnIuModalDelete');
  const idInput = document.getElementById('iuModalId');
  const statusSel = document.getElementById('iuModalStatus');
  const sourceIn = document.getElementById('iuModalSource');
  const sourceUrlIn = document.getElementById('iuModalSourceUrl');
  const itemTitleIn = document.getElementById('iuModalItemTitle');
  const linkUrlIn = document.getElementById('iuModalLinkUrl');
  const jurIn = document.getElementById('iuModalJurisdiction');
  const domIn = document.getElementById('iuModalDomain');
  const catIn = document.getElementById('iuModalCategory');
  const regIn = document.getElementById('iuModalRegulation');
  const sumIn = document.getElementById('iuModalSummary');
  const moreUrlIn = document.getElementById('iuModalMoreDetailsUrl');
  const remIn = document.getElementById('iuModalRemarks');

  const record = id ? substIndustryUpdatesRawData.find(r => Number(r.id) === Number(id)) : null;
  const isEditMode = Boolean(record);

  [sourceIn, sourceUrlIn, itemTitleIn, linkUrlIn].forEach(el => setIndustryUpdateFieldReadOnly(el, isEditMode));

  if (record) {
    if (titleEl) titleEl.textContent = '📰 Edit Industry Update';
    if (delBtn) delBtn.style.display = 'inline-flex';
    idInput.value = record.id;
    statusSel.value = record.status || 'New';
    sourceIn.value = record.source_endpoint || '';
    if (sourceUrlIn) sourceUrlIn.value = record.source_url || '';
    itemTitleIn.value = record.title || '';
    linkUrlIn.value = record.link_url || '';
    jurIn.value = record.jurisdiction || '';
    domIn.value = record.domain || '';
    catIn.value = record.category || '';
    regIn.value = record.regulation || '';
    sumIn.value = record.summary || '';
    moreUrlIn.value = record.more_details_url || '';
    remIn.value = record.remarks || '';
  } else {
    if (titleEl) titleEl.textContent = '📰 Add Industry Update';
    if (delBtn) delBtn.style.display = 'none';
    idInput.value = '';
    statusSel.value = 'In Progress';
    sourceIn.value = 'Manual Entry';
    if (sourceUrlIn) sourceUrlIn.value = '';
    itemTitleIn.value = '';
    linkUrlIn.value = '';
    jurIn.value = '';
    domIn.value = '';
    catIn.value = '';
    regIn.value = '';
    sumIn.value = '';
    moreUrlIn.value = '';
    remIn.value = '';
  }

  modal.style.display = 'flex';
}
window.openIndustryUpdateModal = openIndustryUpdateModal;

function closeIndustryUpdateModal() {
  document.getElementById('industryUpdateModal')?.style.setProperty('display', 'none');
}
window.closeIndustryUpdateModal = closeIndustryUpdateModal;

async function saveIndustryUpdateRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');

  const idVal = document.getElementById('iuModalId')?.value.trim();
  const statusVal = document.getElementById('iuModalStatus')?.value.trim() || 'In Progress';
  const sourceVal = document.getElementById('iuModalSource')?.value.trim() || '';
  const sourceUrlVal = document.getElementById('iuModalSourceUrl')?.value.trim() || '';
  const titleVal = document.getElementById('iuModalItemTitle')?.value.trim() || '';
  const linkUrlVal = document.getElementById('iuModalLinkUrl')?.value.trim() || '';
  const jurVal = document.getElementById('iuModalJurisdiction')?.value.trim() || '';
  const domVal = document.getElementById('iuModalDomain')?.value.trim() || '';
  const catVal = document.getElementById('iuModalCategory')?.value.trim() || '';
  const regVal = document.getElementById('iuModalRegulation')?.value.trim() || '';
  const sumVal = document.getElementById('iuModalSummary')?.value.trim() || '';
  const moreUrlVal = document.getElementById('iuModalMoreDetailsUrl')?.value.trim() || '';
  const remVal = document.getElementById('iuModalRemarks')?.value.trim() || '';

  if (!idVal && !titleVal) {
    return alert('Title is required.');
  }

  const saveBtn = document.getElementById('btnIuModalSave');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
  }

  try {
    const payload = {
      status: statusVal,
      jurisdiction: jurVal,
      domain: domVal,
      category: catVal,
      regulation: regVal,
      summary: sumVal,
      more_details_url: moreUrlVal,
      remarks: remVal,
      updated_at: new Date().toISOString()
    };

    if (idVal) {
      const { error } = await sb.from('ws_industry_updates').update(payload).eq('id', Number(idVal));
      if (error) throw error;
    } else {
      const nowKst = typeof getKstTimestamp === 'function'
        ? getKstTimestamp().replace(/\s*KST$/i, '')
        : new Date().toISOString().slice(0, 19).replace('T', ' ');
      payload.unique_key = `MANUAL_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      payload.monitored_at = nowKst;
      payload.region = jurVal || 'Global';
      payload.source_endpoint = sourceVal;
      payload.source_url = sourceUrlVal;
      payload.published_date = nowKst.split(' ')[0];
      payload.title = titleVal;
      payload.link_url = linkUrlVal;

      const { error } = await sb.from('ws_industry_updates').insert(payload);
      if (error) throw error;
    }
    closeIndustryUpdateModal();
    await loadAndRenderIndustryUpdates(true);
  } catch (err) {
    console.error('saveIndustryUpdateRecord error:', err);
    alert(`Failed to save record: ${err.message || err}`);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = '💾 Save';
    }
  }
}
window.saveIndustryUpdateRecord = saveIndustryUpdateRecord;

async function deleteIndustryUpdateRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const idVal = document.getElementById('iuModalId')?.value.trim();
  if (!idVal) return;
  if (!confirm('Are you sure you want to delete this record?')) return;

  const sb = getChemhubSupabase();
  if (!sb) return;

  try {
    const { error } = await sb.from('ws_industry_updates').delete().eq('id', Number(idVal));
    if (error) throw error;
    closeIndustryUpdateModal();
    await loadAndRenderIndustryUpdates(true);
  } catch (err) {
    console.error('deleteIndustryUpdateRecord error:', err);
    alert(`Failed to delete record: ${err.message || err}`);
  }
}
window.deleteIndustryUpdateRecord = deleteIndustryUpdateRecord;

// =========================================================================
// 8. COMPLIANCE MILESTONES ENGINE (Supabase: ws_compliance_milestones + Pivot)
// =========================================================================
const MILESTONE_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatYmToLabel(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(ym || '');
  const yr = m[1];
  const moIdx = parseInt(m[2], 10) - 1;
  if (moIdx < 0 || moIdx > 11) return String(ym || '');
  return `${MILESTONE_MONTH_NAMES[moIdx]}, ${yr}`;
}

async function fetchMilestonesFromSupabase() {
  const sb = getChemhubSupabase();
  if (!sb) return [];

  const { data, error } = await sb
    .from('ws_compliance_milestones')
    .select('id, domain, target_ym, title, link_url, domain_order')
    .order('target_ym', { ascending: true })
    .order('domain_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    console.error('fetchMilestonesFromSupabase error:', error);
    return [];
  }

  substMilestonesRawData = Array.isArray(data) ? data : [];
  if (document.getElementById('substSubPaneMilestones')?.classList.contains('active')) {
    renderSubstMilestonesTable();
  }
  return substMilestonesRawData;
}

async function loadAndRenderMilestones(forceRefresh = false) {
  if (forceRefresh || !substMilestonesRawData.length) {
    await fetchMilestonesFromSupabase();
  }
  renderSubstMilestonesTable();
  if (!substMilestonesInitialScrolled) {
    requestAnimationFrame(() => requestAnimationFrame(() => scrollSubstMilestonesToCurrentYear()));
  }
}

function renderSubstMilestonesTable() {
  const wrapper = document.getElementById('substTimelineWrapper');
  const countBadge = document.getElementById('substMilestonesBadgeCount');
  if (!wrapper) return;

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  updateChemhubAdminUI();

  if (countBadge) {
    countBadge.textContent = `${substMilestonesRawData.length} items`;
  }

  if (!substMilestonesRawData?.length) {
    wrapper.innerHTML = '<div class="empty-state-row text-sm">No Regulatory Milestones available.</div>';
    return;
  }

  // 1. 고유 월(YYYY-MM) 오름차순 컬럼 추출
  const ymSet = new Set();
  substMilestonesRawData.forEach(item => {
    const ym = String(item.target_ym || '').trim();
    if (/^\d{4}-\d{2}$/.test(ym)) ymSet.add(ym);
  });
  const sortedYms = Array.from(ymSet).sort((a, b) => a.localeCompare(b));

  // 2. Domain 정렬 및 그룹화
  const domainMetaMap = new Map();
  const cellEventsMap = new Map(); // `${domain}|||${ym}` -> [eventObj, ...]

  substMilestonesRawData.forEach(item => {
    const dom = String(item.domain || '').trim();
    const ym = String(item.target_ym || '').trim();
    if (!dom || !ym) return;

    const orderVal = Number(item.domain_order) || 9999;
    if (!domainMetaMap.has(dom) || orderVal < domainMetaMap.get(dom).order) {
      domainMetaMap.set(dom, { domain: dom, order: orderVal });
    }

    const cellKey = `${dom}|||${ym}`;
    if (!cellEventsMap.has(cellKey)) cellEventsMap.set(cellKey, []);
    cellEventsMap.get(cellKey).push(item);
  });

  const sortedDomains = Array.from(domainMetaMap.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.domain.localeCompare(b.domain);
  });

  // 3. 현재 연·월 기준 하이라이트 컬럼 결정
  const nowDate = new Date();
  const currentYmStr = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}`;
  let targetYm = '';
  for (const ym of sortedYms) {
    if (ym <= currentYmStr) targetYm = ym;
  }
  if (!targetYm && sortedYms.length) {
    targetYm = sortedYms[0];
  }

  let html = `
    <table class="timeline-table" style="width:100%; min-width:${Math.max(900, 180 + sortedYms.length * 165)}px; border-collapse:separate; border-spacing:0;">
      <thead>
        <tr>
          <th class="data-table-th reg-name-th" style="min-width:170px; padding:8px 12px;">Domain</th>
          ${sortedYms.map(ym => {
            const isTarget = ym === targetYm;
            const highlightStyle = isTarget
              ? 'background-color: var(--primary-green-subtle); border-bottom: 2px solid var(--primary-green); color: var(--primary-green-hover);'
              : '';
            return `<th class="data-table-th text-center" ${isTarget ? 'data-target-year="true"' : ''} style="min-width:155px; padding:8px 10px; white-space:nowrap; ${highlightStyle}">${window.escapeHtml(formatYmToLabel(ym))}</th>`;
          }).join('')}
        </tr>
      </thead>
      <tbody>`;

  sortedDomains.forEach(dObj => {
    const dom = dObj.domain;
    const safeDomAttr = window.escapeHtmlAttr(dom);
    const domainAddBtn = isAdmin
      ? `<button type="button" class="btn-action-soft" data-domain="${safeDomAttr}" onclick="openMilestoneModal(null, 'add_to_domain', this.getAttribute('data-domain'))" data-tooltip="Add milestone to ${safeDomAttr}" style="padding:2px 6px; font-size:0.70rem; line-height:1.2; flex-shrink:0;">+ Add</button>`
      : '';

    html += `<tr><td class="data-cell reg-name-td text-main" style="padding:8px 10px;">
        <div style="display:flex; flex-direction:column; align-items:flex-start; gap:4px;">
          <span>${window.escapeHtml(dom)}</span>
          ${domainAddBtn}
        </div>
      </td>` +
      sortedYms.map(ym => {
        const events = cellEventsMap.get(`${dom}|||${ym}`) || [];
        if (!events.length) {
          return '<td class="data-cell text-center" style="padding:6px 8px;"></td>';
        }

        const eventsHtml = events.map(ev => {
          const titleHtml = window.escapeHtml(ev.title || '').replace(/\n/g, '<br>');
          const url = String(ev.link_url || '').trim();
          const hasLink = /^https?:\/\//i.test(url);
          const content = hasLink
            ? `<a href="${window.escapeHtmlAttr(url)}" target="_blank" rel="noopener noreferrer" class="link-anchor" style="color:#0284c7;">${titleHtml}</a>`
            : `<span>${titleHtml}</span>`;

          const editBtn = isAdmin
            ? ` <button type="button" class="btn-row-action btn-edit" onclick="openMilestoneModal(${ev.id}, 'edit')" data-tooltip="Edit milestone" style="font-size:0.72rem; vertical-align:middle;">✏️</button>`
            : '';

          return `<div class="milestone-badge" style="display:block; margin:${events.length > 1 ? '4px 0' : '0'};">${content}${editBtn}</div>`;
        }).join('');

        return `<td class="data-cell text-center" style="padding:6px 8px;">${eventsHtml}</td>`;
      }).join('') + '</tr>';
  });

  html += '</tbody></table>';

  const prevScrollLeft = wrapper.scrollLeft;
  wrapper.innerHTML = html;

  if (!substMilestonesInitialScrolled && wrapper.offsetParent !== null) {
    requestAnimationFrame(() => requestAnimationFrame(() => scrollSubstMilestonesToCurrentYear()));
  } else {
    wrapper.scrollLeft = prevScrollLeft;
  }
}
window.renderSubstMilestonesTable = renderSubstMilestonesTable;

function scrollSubstMilestonesToCurrentYear() {
  const wrapper = document.getElementById('substTimelineWrapper');
  if (!wrapper || wrapper.offsetParent === null) return;
  if (wrapper.scrollWidth <= wrapper.clientWidth) return;

  const targetTh = wrapper.querySelector('th[data-target-year="true"]');
  const stickyTh = wrapper.querySelector('th.reg-name-th');
  if (!targetTh) return;

  const targetRect = targetTh.getBoundingClientRect();
  const anchorRight = stickyTh
    ? stickyTh.getBoundingClientRect().right
    : wrapper.getBoundingClientRect().left;

  const delta = targetRect.left - anchorRight;
  if (Math.abs(delta) > 1) {
    wrapper.scrollLeft = Math.max(0, wrapper.scrollLeft + delta);
  }

  substMilestonesInitialScrolled = true;
}
window.scrollSubstMilestonesToCurrentYear = scrollSubstMilestonesToCurrentYear;

// Compliance Milestones Admin CRUD Modal Handlers
function getDomainOrderMap() {
  const map = new Map();
  let maxOrder = 0;
  substMilestonesRawData.forEach(item => {
    const d = String(item.domain || '').trim();
    const ord = Number(item.domain_order) || 1;
    if (ord > maxOrder) maxOrder = ord;
    if (d && (!map.has(d) || ord < map.get(d))) {
      map.set(d, ord);
    }
  });
  return { map, maxOrder };
}

function openMilestoneModal(id = null, mode = 'add_to_domain', presetDomain = '') {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;

  const modal = document.getElementById('milestoneModal');
  if (!modal) return;

  const titleEl = document.getElementById('msModalTitle');
  const delBtn = document.getElementById('btnMsModalDelete');
  const idIn = document.getElementById('msModalId');
  const modeIn = document.getElementById('msModalMode');
  const domIn = document.getElementById('msModalDomain');
  const ymIn = document.getElementById('msModalTargetYm');
  const evTitleIn = document.getElementById('msModalEventTitle');
  const linkIn = document.getElementById('msModalLinkUrl');

  const record = id ? substMilestonesRawData.find(r => Number(r.id) === Number(id)) : null;
  const now = new Date();
  const defaultYm = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;

  if (record) {
    if (titleEl) titleEl.textContent = '🏷️ Edit Milestone';
    if (delBtn) delBtn.style.display = 'inline-flex';
    idIn.value = record.id;
    modeIn.value = 'edit';
    domIn.value = record.domain || '';
    setIndustryUpdateFieldReadOnly(domIn, true);
    ymIn.value = record.target_ym || defaultYm;
    evTitleIn.value = record.title || '';
    linkIn.value = record.link_url || '';
  } else if (mode === 'new_domain') {
    if (titleEl) titleEl.textContent = '🏷️ Add New Domain';
    if (delBtn) delBtn.style.display = 'none';
    idIn.value = '';
    modeIn.value = 'new_domain';
    domIn.value = '';
    setIndustryUpdateFieldReadOnly(domIn, false);
    ymIn.value = defaultYm;
    evTitleIn.value = '';
    linkIn.value = '';
  } else {
    if (titleEl) titleEl.textContent = `🏷️ Add Milestone (${presetDomain})`;
    if (delBtn) delBtn.style.display = 'none';
    idIn.value = '';
    modeIn.value = 'add_to_domain';
    domIn.value = presetDomain || '';
    setIndustryUpdateFieldReadOnly(domIn, true);
    ymIn.value = defaultYm;
    evTitleIn.value = '';
    linkIn.value = '';
  }

  modal.style.display = 'flex';
}
window.openMilestoneModal = openMilestoneModal;

function closeMilestoneModal() {
  document.getElementById('milestoneModal')?.style.setProperty('display', 'none');
}
window.closeMilestoneModal = closeMilestoneModal;

async function saveMilestoneRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');

  const idVal = document.getElementById('msModalId')?.value.trim();
  const modeVal = document.getElementById('msModalMode')?.value.trim() || 'add_to_domain';
  const domVal = document.getElementById('msModalDomain')?.value.trim() || '';
  const ymVal = document.getElementById('msModalTargetYm')?.value.trim() || '';
  const titleVal = document.getElementById('msModalEventTitle')?.value.trim() || '';
  const linkVal = document.getElementById('msModalLinkUrl')?.value.trim() || '';

  if (!domVal || !ymVal || !titleVal) {
    return alert('Domain, Target Month, and Milestone Title are required.');
  }

  const { map: domainOrderMap, maxOrder } = getDomainOrderMap();
  if (modeVal === 'new_domain' && Array.from(domainOrderMap.keys()).some(k => k.toLowerCase() === domVal.toLowerCase())) {
    return alert(`Domain "${domVal}" already exists. Use "+ Add" inside that domain row.`);
  }

  const resolvedOrder = domainOrderMap.has(domVal) ? domainOrderMap.get(domVal) : (maxOrder + 1);

  const saveBtn = document.getElementById('btnMsModalSave');
  if (saveBtn) {
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';
  }

  try {
    const payload = {
      domain: domVal,
      target_ym: ymVal,
      domain_order: resolvedOrder,
      title: titleVal,
      link_url: linkVal,
      updated_at: new Date().toISOString()
    };

    if (idVal) {
      const { error } = await sb.from('ws_compliance_milestones').update(payload).eq('id', Number(idVal));
      if (error) throw error;
    } else {
      const { error } = await sb.from('ws_compliance_milestones').insert(payload);
      if (error) throw error;
    }

    closeMilestoneModal();
    await loadAndRenderMilestones(true);
  } catch (err) {
    console.error('saveMilestoneRecord error:', err);
    alert(`Failed to save milestone: ${err.message || err}`);
  } finally {
    if (saveBtn) {
      saveBtn.disabled = false;
      saveBtn.textContent = '💾 Save';
    }
  }
}
window.saveMilestoneRecord = saveMilestoneRecord;

async function deleteMilestoneRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const idVal = document.getElementById('msModalId')?.value.trim();
  if (!idVal) return;
  if (!confirm('Are you sure you want to delete this milestone?')) return;

  const sb = getChemhubSupabase();
  if (!sb) return;

  try {
    const { error } = await sb.from('ws_compliance_milestones').delete().eq('id', Number(idVal));
    if (error) throw error;
    closeMilestoneModal();
    await loadAndRenderMilestones(true);
  } catch (err) {
    console.error('deleteMilestoneRecord error:', err);
    alert(`Failed to delete milestone: ${err.message || err}`);
  }
}
window.deleteMilestoneRecord = deleteMilestoneRecord;

// Delete Entire Domain Handlers
function openDeleteDomainModal() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const modal = document.getElementById('deleteDomainModal');
  const sel = document.getElementById('delDomainSelect');
  if (!modal || !sel) return;

  const { map: domainOrderMap } = getDomainOrderMap();
  const domains = Array.from(domainOrderMap.entries())
    .sort((a, b) => a[1] - b[1])
    .map(entry => entry[0]);

  if (!domains.length) {
    return alert('No domains available to delete.');
  }

  sel.innerHTML = domains
    .map(d => `<option value="${window.escapeHtmlAttr(d)}">${window.escapeHtml(d)}</option>`)
    .join('');

  modal.style.display = 'flex';
}
window.openDeleteDomainModal = openDeleteDomainModal;

function closeDeleteDomainModal() {
  document.getElementById('deleteDomainModal')?.style.setProperty('display', 'none');
}
window.closeDeleteDomainModal = closeDeleteDomainModal;

async function executeDeleteDomain() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const targetDomain = document.getElementById('delDomainSelect')?.value.trim();
  if (!targetDomain) return;

  if (!confirm(`Delete domain "${targetDomain}" and all of its milestones?`)) return;

  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');

  const btn = document.getElementById('btnConfirmDeleteDomain');
  if (btn) {
    btn.disabled = true;
    btn.textContent = 'Deleting...';
  }

  try {
    const { error } = await sb.from('ws_compliance_milestones').delete().eq('domain', targetDomain);
    if (error) throw error;
    closeDeleteDomainModal();
    await loadAndRenderMilestones(true);
  } catch (err) {
    console.error('executeDeleteDomain error:', err);
    alert(`Failed to delete domain: ${err.message || err}`);
  } finally {
    if (btn) {
      btn.disabled = false;
      btn.textContent = '🗑️ Delete Domain';
    }
  }
}
window.executeDeleteDomain = executeDeleteDomain;

// =========================================================================
// 9. MONITORING CHANNELS ENGINE (Supabase: ws_monitoring_channels - Admin Only)
// =========================================================================
async function fetchChannelsFromSupabase() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return [];
  const sb = getChemhubSupabase();
  if (!sb) return [];

  const { data, error } = await sb
    .from('ws_monitoring_channels')
    .select('id, region, source_endpoint, source_url, last_verified_at, status, sort_order')
    .order('region', { ascending: true })
    .order('sort_order', { ascending: true })
    .order('id', { ascending: true });

  if (error) {
    console.error('fetchChannelsFromSupabase error:', error);
    return [];
  }

  chemhubChannelsRows = Array.isArray(data) ? data : [];
  if (document.getElementById('substSubPaneChannels')?.classList.contains('active')) {
    renderChemhubChannelsTable();
  }
  return chemhubChannelsRows;
}

async function loadAndRenderChemhubChannels(forceRefresh = false) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  if (forceRefresh || !chemhubChannelsRows.length) {
    await fetchChannelsFromSupabase();
  }
  renderChemhubChannelsTable();
}

function renderChemhubChannelsTable() {
  const headRow = document.getElementById('chemhubChannelsHeadRow');
  const filterRow = document.getElementById('chemhubChannelsFilterRow');
  const tbody = document.getElementById('chemhubChannelsTableBody');
  const badge = document.getElementById('chemhubChannelsBadge');
  const verifiedBadge = document.getElementById('chemhubChannelsLastVerifiedBadge');
  if (!headRow || !filterRow || !tbody) return;

  let latestVerified = '';
  chemhubChannelsRows.forEach(r => {
    const ts = String(r.last_verified_at || '').trim();
    if (ts && ts > latestVerified) latestVerified = ts;
  });
  if (verifiedBadge) {
    verifiedBadge.textContent = latestVerified
      ? `Last Verified: ${latestVerified} KST(UTC+9)`
      : 'Last Verified: -';
  }

  const columns = [
    { label: 'No.', width: '4%', filterType: 'none' },
    { label: 'Region', width: '8%', filterType: 'dropdown', key: 'region' },
    { label: 'Source / Endpoint', width: 'auto', filterType: 'text', key: 'source' },
    { label: 'Last Verified (KST)', width: '17%', filterType: 'text', key: 'verified' },
    { label: 'Status', width: '10%', filterType: 'dropdown', key: 'status' }
  ];

  headRow.innerHTML = columns.map(c =>
    `<th class="data-table-th text-center text-sm" style="width:${c.width}; max-width:${c.width}; padding:8px 8px;">${window.escapeHtml(c.label)}</th>`
  ).join('');

  filterRow.innerHTML = columns.map(c => {
    if (c.filterType === 'none') {
      return `<th class="filter-th" style="width:${c.width}; padding:4px 2px;"></th>`;
    }
    if (c.filterType === 'dropdown') {
      const currentSet = chemhubChannelsMultiFilters[c.key] || new Set();
      const btnText = !currentSet.size ? 'All' : `${currentSet.size} selected`;
      return `
        <th class="filter-th" style="width:${c.width}; padding:4px 2px; box-sizing:border-box;">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="chChannelsMsBtn_${c.key}" onclick="toggleChemhubChannelsDropdown('${c.key}')" style="padding:3px 4px; font-size:0.75rem;">
              <span class="multiselect-btn-text" id="chChannelsMsText_${c.key}">${btnText}</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="chChannelsMsDropdown_${c.key}"></div>
          </div>
        </th>`;
    }
    const curVal = chemhubChannelsFilters[c.key] || '';
    const placeholder = c.key === 'source' ? 'Search Source...' : 'Search Date...';
    return `
      <th class="filter-th" style="width:${c.width}; padding:4px 3px; box-sizing:border-box;">
        <input type="text" id="filterChChannels_${c.key}" class="filter-input" placeholder="${placeholder}" value="${window.escapeHtmlAttr(curVal)}" oninput="onChemhubChannelsFilterChange('${c.key}', this.value)" style="width:100%; padding:3px 5px; font-size:0.75rem;">
      </th>`;
  }).join('');

  if (!chemhubChannelsRows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No Channels Data Synchronized Yet.</td></tr>';
    if (badge) badge.textContent = '0 channels';
    return;
  }

  filterChemhubChannelsRows();
}
window.renderChemhubChannelsTable = renderChemhubChannelsTable;

function getChemhubChannelsAvailableRows(excludeKey = '') {
  return chemhubChannelsRows.filter(r => {
    const region = String(r.region || '').trim();
    const sourceEndpoint = String(r.source_endpoint || '').trim();
    const verified = String(r.last_verified_at || '').trim();
    const status = String(r.status || '').trim();

    if (excludeKey !== 'region' && chemhubChannelsMultiFilters.region?.size > 0) {
      if (!chemhubChannelsMultiFilters.region.has(region || '(blank)')) return false;
    }
    if (excludeKey !== 'status' && chemhubChannelsMultiFilters.status?.size > 0) {
      if (!chemhubChannelsMultiFilters.status.has(status || '(blank)')) return false;
    }
    if (chemhubChannelsFilters.source && !sourceEndpoint.toLowerCase().includes(chemhubChannelsFilters.source.toLowerCase())) return false;
    if (chemhubChannelsFilters.verified && !verified.toLowerCase().includes(chemhubChannelsFilters.verified.toLowerCase())) return false;

    return true;
  });
}

function populateSingleChemhubChannelsDropdown(key) {
  const dd = document.getElementById(`chChannelsMsDropdown_${key}`);
  if (!dd) return;

  const prop = (key === 'region') ? 'region' : 'status';
  const availableRows = getChemhubChannelsAvailableRows(key);
  const currentSet = chemhubChannelsMultiFilters[key] || new Set();
  const uniqueSet = new Set();
  let hasEmptyCell = false;

  availableRows.forEach(r => {
    const rawVal = String(r[prop] || '').trim();
    if (!rawVal) hasEmptyCell = true;
    else uniqueSet.add(rawVal);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'ko-KR', { numeric: true }));
  if (hasEmptyCell) unique.unshift('(blank)');

  const validSet = new Set(unique);
  for (const v of currentSet) {
    if (!validSet.has(v)) currentSet.delete(v);
  }

  const msText = document.getElementById(`chChannelsMsText_${key}`);
  if (msText) msText.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="chChannelsChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllChemhubChannelsDropdown('${key}', this)">
      <span>(Select All)</span>
    </label>
    <hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(val => {
      let displayLabel = window.escapeHtml(val);
      if (val === '(blank)') displayLabel = '<span style="color:#999;">(blank)</span>';
      const safeAttrVal = window.escapeHtmlAttr(val);
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${safeAttrVal}" ${currentSet.has(val) ? 'checked' : ''} data-key="${key}" data-val="${safeAttrVal}" onchange="toggleChemhubChannelsDropdownItemElement(this)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleChemhubChannelsDropdown(key) {
  const dd = document.getElementById(`chChannelsMsDropdown_${key}`);
  const btn = document.getElementById(`chChannelsMsBtn_${key}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSingleChemhubChannelsDropdown(key);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 240))}px`;
    dd.classList.add('show');
  }
}
window.toggleChemhubChannelsDropdown = toggleChemhubChannelsDropdown;

function selectAllChemhubChannelsDropdown(key, chk) {
  if (!chemhubChannelsMultiFilters[key]) chemhubChannelsMultiFilters[key] = new Set();
  chemhubChannelsMultiFilters[key].clear();
  document.querySelectorAll(`#chChannelsMsDropdown_${key} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const msText = document.getElementById(`chChannelsMsText_${key}`);
  if (msText) msText.textContent = 'All';
  filterChemhubChannelsRows();
}
window.selectAllChemhubChannelsDropdown = selectAllChemhubChannelsDropdown;

function toggleChemhubChannelsDropdownItemElement(chk) {
  if (!chk) return;
  const key = chk.getAttribute('data-key');
  const val = chk.getAttribute('data-val');
  if (!chemhubChannelsMultiFilters[key]) chemhubChannelsMultiFilters[key] = new Set();
  chk.checked ? chemhubChannelsMultiFilters[key].add(val) : chemhubChannelsMultiFilters[key].delete(val);
  const cnt = chemhubChannelsMultiFilters[key].size;
  const chkAll = document.getElementById(`chChannelsChkAll_${key}`);
  if (chkAll) chkAll.checked = !cnt;
  const msText = document.getElementById(`chChannelsMsText_${key}`);
  if (msText) msText.textContent = !cnt ? 'All' : `${cnt} selected`;
  filterChemhubChannelsRows();
}
window.toggleChemhubChannelsDropdownItemElement = toggleChemhubChannelsDropdownItemElement;

function filterChemhubChannelsRows() {
  const tbody = document.getElementById('chemhubChannelsTableBody');
  const badge = document.getElementById('chemhubChannelsBadge');
  if (!tbody) return;

  const filtered = getChemhubChannelsAvailableRows('');
  if (badge) badge.textContent = `${filtered.length} of ${chemhubChannelsRows.length} channels`;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No matching channels found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r, idx) => {
    const no = idx + 1;
    const region = String(r.region || '-').trim();
    const sourceEndpoint = String(r.source_endpoint || '-').trim();
    const sourceUrl = String(r.source_url || '').trim();
    const lastVerified = String(r.last_verified_at || '-').trim();
    const status = String(r.status || '-').trim();

    const isLink = /^https?:\/\//i.test(sourceUrl);
    const sourceHtml = isLink
      ? `<a href="${window.escapeHtmlAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:none;">${window.escapeHtml(sourceEndpoint)}</a>`
      : window.escapeHtml(sourceEndpoint);

    const isActive = status.toLowerCase() === 'active';
    const statusBadge = isActive
      ? `<span class="text-xs font-normal text-muted" style="display:inline-block; padding:2px 8px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px;">Active</span>`
      : `<span class="text-xs font-normal text-danger" style="display:inline-block; padding:2px 8px; background:#fef2f2; border:1px solid #fecaca; border-radius:4px;">${window.escapeHtml(status || '-')}</span>`;

    return `
      <tr style="height:36px;">
        <td class="data-cell text-center text-muted text-sm font-normal" style="white-space:nowrap;">${no}</td>
        <td class="data-cell text-center text-sm text-body font-normal" style="padding:4px 6px; white-space:nowrap;">${window.escapeHtml(region)}</td>
        <td class="data-cell text-sm font-normal cell-ellipsis" style="padding:4px 10px;" title="${window.escapeHtmlAttr(sourceEndpoint)}">${sourceHtml}</td>
        <td class="data-cell text-center font-mono text-sm text-muted font-normal" style="padding:4px 6px; white-space:nowrap;">${window.escapeHtml(lastVerified)}</td>
        <td class="data-cell text-center" style="padding:4px 6px; white-space:nowrap;">${statusBadge}</td>
      </tr>`;
  }).join('');
}
window.filterChemhubChannelsRows = filterChemhubChannelsRows;

function onChemhubChannelsFilterChange(colKey, val) {
  chemhubChannelsFilters[colKey] = val.trim();
  filterChemhubChannelsRows();
}
window.onChemhubChannelsFilterChange = onChemhubChannelsFilterChange;

function resetChemhubChannelsFilters() {
  chemhubChannelsFilters = {};
  chemhubChannelsMultiFilters = { region: new Set(), status: new Set() };
  const srcIn = document.getElementById('filterChChannels_source');
  const verIn = document.getElementById('filterChChannels_verified');
  if (srcIn) srcIn.value = '';
  if (verIn) verIn.value = '';

  ['region', 'status'].forEach(key => {
    const textEl = document.getElementById(`chChannelsMsText_${key}`);
    if (textEl) textEl.textContent = 'All';
    const chkAll = document.getElementById(`chChannelsChkAll_${key}`);
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll(`#chChannelsMsDropdown_${key} input[type="checkbox"]`).forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
  });

  filterChemhubChannelsRows();
}
window.resetChemhubChannelsFilters = resetChemhubChannelsFilters;

// DOMContentLoaded Event
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('substCheckerInput')?.addEventListener('input', e => {
    const items = parseSubstInputItems(e.target.value);
    document.getElementById('substCheckerCountLabel')?.replaceChildren(document.createTextNode(`${items.length} unique items detected`));
  });
});

window.reloadSubstanceData = () => {
  fetchSubstanceData('', true);
};
