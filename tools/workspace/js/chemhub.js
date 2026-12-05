/* =========================================================================
   a2MDS WORKSPACE - SUBSTANCE LOG MODULE (Supabase Hybrid + On-Demand RPC)
   ========================================================================= */
const URL_SUBSTANCE = 'https://script.google.com/macros/s/AKfycbxiXjBrQd0PzxiTKjbo-xT9816xq31K444psq6jwDxy7Kcd_W8We3rwjRwICb1hLn2O/exec';
const SUBST_SUPABASE_URL = window.SUPABASE_URL || 'https://vdsgczytxokselfcqwmu.supabase.co';
const SUBST_SUPABASE_KEY = window.SUPABASE_ANON_KEY || window.SUPABASE_PUBLISHABLE_KEY || 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';
const SUBST_DB_NAME = 'a2MDS_SubstanceLog_DB';

// Master Dataset States
let substRawHeaders = [], substDisplayHeaders = [], substanceDataset = [];
let substTableFilters = [], substMultiSelectFilters = {};
let substCurrentPage = 1, substPageSize = 100, substFilteredIndices = [];
let substCurrentLastUpdated = '', substFilterDebounceTimer = null;

// On-demand Cache (Proprietary Remarks & Notes)
const substDetailCache = new Map();     // `${cas}___${name}` -> detail object

// [COL_MAP:SUBSTANCE_LOG] GAS 경량 페이로드 0-based 고정 인덱스 (B~G: 0~5, N: 6, O: 7)
let substMasterCasMap = new Map();
let substMasterNameMap = new Map();
let substIndicesConfig = {
  casIdx: 0,         // B (0): CAS
  nameImdsIdx: 1,    // C (1): Name
  nameShortIdx: 2,   // D (2): Name (Alt)
  gadslIdx: 3,       // E (3): GADSL/SVHC
  gadslDetailIdx: 4, // F (4): GADSL Details (웹 테이블 5열 헤더: Additional Info)
  imdsGroupsIdx: 5,  // G (5): Substance Group
  emergingIdx: 6,    // N (6): Emerging
  tagsIdx: 7         // O (7): Tags
};

// Substance Checker States
let substCheckerRawRows = [], substCheckerFilteredRows = [];
let substCheckerFilters = {}, substCheckerMultiFilters = {};
let activeSubstCheckerKpiFilterSet = new Set();
let substCheckerFilterDebounceTimer = null;

// Regulatory Milestones & Industry Updates States
let substMilestonesRawData = [];
let substMilestonesInitialScrolled = false;
let substIndustryUpdatesRawData = [];

// Helpers & Cleaners (Duplicate Safe)
const formatSubstBlank = v => (v === undefined || v === null ? '' : String(v).trim());
const formatSubstDateStr = val => {
  const s = formatSubstBlank(val);
  if (!s || s === 'null' || s === '-') return '';
  const m = s.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  const d = new Date(s);
  return !isNaN(d.getTime()) && s.length >= 8 ? d.toISOString().slice(0, 10) : s;
};
const getSubstAuthKey = () => (typeof getStoredAuthKey === 'function' ? getStoredAuthKey() : (localStorage.getItem('a2mds_auth_token') || ''));
const cleanSubstStr = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const normalizeSubstMatchKey = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// 전역 중복 선언 방지
window.renderClickableContent = window.renderClickableContent || (v => (!v || v === '-' ? '' : String(v).replace(/(https?:\/\/[^\s]+)/g, '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:underline;">$1</a>')));
var renderClickableContent = window.renderClickableContent;

if (typeof window.escapeHtml !== 'function') {
  window.escapeHtml = s => (s == null ? '' : String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;'));
}
if (typeof window.escapeHtmlAttr !== 'function') {
  window.escapeHtmlAttr = s => window.escapeHtml(s).replace(/"/g, '&quot;');
}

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
    renderSubstRegNewsTable();
  } else if (tab === 'milestones') {
    renderSubstMilestonesTable();
    if (!substMilestonesInitialScrolled) {
      requestAnimationFrame(() => requestAnimationFrame(() => scrollSubstMilestonesToCurrentYear()));
    }
  } else if (tab === 'gadsl') {
    if (!gadslRevisionSummary.length && !gadslRevisionDetails.length) {
      initGadslModule();
    } else {
      renderGadslAllViews();
    }
  }
}
window.switchSubstSubTab = switchSubstSubTab;

function toggleSubstMilestonesSection() {
  const body = document.getElementById('substMilestonesBody');
  const icon = document.getElementById('substMilestonesToggleIcon');
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'flex' : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
  if (isHidden && !substMilestonesInitialScrolled) {
    requestAnimationFrame(() => requestAnimationFrame(() => scrollSubstMilestonesToCurrentYear()));
  }
}
window.toggleSubstMilestonesSection = toggleSubstMilestonesSection;

function renderGadslBadge(val) {
  if (!val || val === '-') return '';
  const clean = String(val).trim().toUpperCase();
  const safeVal = window.escapeHtml(val);
  if (clean.includes('P')) return `<span class="badge-status-p">${safeVal}</span>`;
  if (clean.includes('D')) return `<span class="badge-status-d">${safeVal}</span>`;
  return `<span>${safeVal}</span>`;
}

function renderGadslHeaderBox(val) {
  if (!val || val === '-') return '';
  const clean = String(val).trim().toUpperCase();
  const safeVal = window.escapeHtml(val);
  const style = clean.includes('P')
    ? 'background:#fee2e2; color:#dc2626; border:1px solid #fca5a5;'
    : (clean.includes('D') ? 'background:#e0f2fe; color:#0284c7; border:1px solid #bae6fd;' : 'background:#f1f5f9; color:#475569; border:1px solid #cbd5e1;');
  return `<span style="${style} padding:3px 8px; border-radius:6px; font-size:0.8rem; font-weight:700; margin-left:8px; display:inline-block;">${safeVal}</span>`;
}

const renderNameShortHeaderBox = val => (!val || val === '-' ? '' : `<span style="background:#f8fafc; color:#334155; border:1px solid #cbd5e1; padding:3px 8px; border-radius:6px; font-size:0.82rem; font-weight:600; margin-left:8px; display:inline-block;">${window.escapeHtml(val)}</span>`);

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
    console.warn("Copy error:", err);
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
// INDEXEDDB OPERATIONS
// =========================================================================
const openSubstDB = () => new Promise((res, rej) => {
  try {
    const req = indexedDB.open(SUBST_DB_NAME, 8);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('substances')) db.deleteObjectStore('substances');
      db.createObjectStore('substances', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  } catch(e) { rej(e); }
});

async function saveSubstToDB(headers, rows, lastUpdated, milestones = [], industryUpdates = []) {
  try {
    const db = await openSubstDB();
    const tx = db.transaction('substances', 'readwrite');
    tx.objectStore('substances').clear();
    tx.objectStore('substances').put({ id: 'all_data', headers, rows, lastUpdated, milestones, industryUpdates });
  } catch(e) {
    console.error("IndexedDB Save Failed:", e);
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
  } catch(e) { return null; }
}

// =========================================================================
// INDEX MAP BUILDER (O(1) Checker Cache)
// =========================================================================
function buildSubstanceIndexMaps() {
  substMasterCasMap.clear();
  substMasterNameMap.clear();

  // [COL_MAP:SUBSTANCE_LOG] GAS 경량 페이로드 위치 고정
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
// INITIALIZATION & SYNC
// =========================================================================
async function initSubstanceModule() {
  try {
    const cached = await loadSubstFromDB();
    if (cached?.rows?.length) {
      substRawHeaders = cached.headers || [];
      substanceDataset = cached.rows || [];
      substCurrentLastUpdated = cached.lastUpdated || '';
      substMilestonesRawData = cached.milestones || [];
      substIndustryUpdatesRawData = cached.industryUpdates || [];
      buildSubstanceIndexMaps();
      setupSubstHeadersAndBuildTable();
      renderSubstMilestonesTable();
      if (substCurrentLastUpdated) {
        const badge = document.getElementById('substLastModifiedBadge');
        if (badge) badge.textContent = `Last Modified: ${substCurrentLastUpdated} KST(UTC+9)`;
      }
      filterSubstTableRows();
    }
  } catch(e) { console.error("initSubstanceModule error:", e); }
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
  const pageCount = 5; // 최대 25,000건 병렬 조회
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

async function fetchSubstanceData(authOverride = '', forceReload = false) {
  const key = authOverride || getSubstAuthKey();
  const countBadge = document.getElementById('substViewerBadgeCount');

  try {
    // 1. 1행 타임스탬프만 먼저 확인하여 IndexedDB 캐시가 최신이면 19,738건 재다운로드 생략
    const remoteLatestTs = await fetchSupabaseSubstanceLatestTimestamp().catch(() => '');
    const isMasterUpToDate = Boolean(
      substanceDataset.length > 0 &&
      remoteLatestTs &&
      substCurrentLastUpdated === remoteLatestTs
    );
    const hasCachedAuxData = Boolean(substMilestonesRawData.length > 0 && substIndustryUpdatesRawData.length > 0);

    if (isMasterUpToDate && !forceReload && hasCachedAuxData) {
      window.substanceDataset = substanceDataset;
      renderSubstCurrentPage();
      return { status: 'not_modified', lastUpdated: substCurrentLastUpdated };
    }

    if (!isMasterUpToDate && countBadge) {
      countBadge.textContent = 'Syncing...';
    }

    const shouldFetchGas = Boolean(key) && (forceReload || !hasCachedAuxData);
    const [sbRes, gasRes] = await Promise.all([
      isMasterUpToDate ? Promise.resolve(null) : fetchSupabaseSubstanceLightAll(),
      shouldFetchGas
        ? fetch(URL_SUBSTANCE, {
            method: 'POST',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify({ auth: key, action: 'fetch_data', clientLastUpdated: 'skip_substance' })
          }).then(r => r.json()).catch(() => null)
        : Promise.resolve(null)
    ]);

    let hasChanges = false;

    if (sbRes?.data?.length) {
      substRawHeaders = sbRes.headers;
      substanceDataset = sbRes.data;
      window.substanceDataset = substanceDataset;
      substCurrentLastUpdated = sbRes.lastUpdated || remoteLatestTs || substCurrentLastUpdated;
      hasChanges = true;
    }

    if (Array.isArray(gasRes?.milestones)) {
      substMilestonesRawData = gasRes.milestones;
      hasChanges = true;
    }
    if (Array.isArray(gasRes?.industryUpdates)) {
      substIndustryUpdatesRawData = gasRes.industryUpdates;
      hasChanges = true;
    }

    if (hasChanges && substanceDataset.length) {
      await saveSubstToDB(substRawHeaders, substanceDataset, substCurrentLastUpdated, substMilestonesRawData, substIndustryUpdatesRawData);
      buildSubstanceIndexMaps();
      setupSubstHeadersAndBuildTable();
      renderSubstMilestonesTable();
      if (document.getElementById('substSubPaneRegNews')?.classList.contains('active')) {
        renderSubstRegNewsTable();
      }

      if (substCurrentLastUpdated) {
        const badge = document.getElementById('substLastModifiedBadge');
        if (badge) badge.textContent = `Last Modified: ${substCurrentLastUpdated} KST(UTC+9)`;
      }
      filterSubstTableRows();
      updateSubstTopTags();
    } else if (substanceDataset.length) {
      renderSubstCurrentPage();
    }

    return sbRes || { status: 'not_modified', lastUpdated: substCurrentLastUpdated };
  } catch (err) {
    console.error("fetchSubstanceData Error:", err);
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

  // [COL_MAP:SUBSTANCE_LOG] 시트 1행 헤더명 그대로 표시 (단, 5열 View 버튼 컬럼만 고정)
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
      if (val === '(blank)') displayLabel = '<span class="text-muted font-medium">(blank)</span>';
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
        <span style="display:inline-flex; align-items:center; gap:6px;">🧪 CAS: ${casVal && casVal !== '-' ? `<span class="clickable-cid btn-action-soft text-xs" data-cas="${safeCasAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy" style="display:inline-flex; align-items:center; justify-content:center; height:24px; padding:0 8px; font-size:0.75rem; font-weight:700; font-family:inherit !important; line-height:1; cursor:pointer; box-sizing:border-box;">${safeCas}</span>` : '<strong>-</strong>'}</span>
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

  // Check In-Memory Cache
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
  // REACH SVHC 값 바인딩 (detail 객체 및 원본 시트 헤더 매핑 동시 지원)
  let reachSvhcVal = cleanDrawerVal(detail.reachSvhc || detail.svhc || detail['REACH SVHC']);
  if (!reachSvhcVal && Array.isArray(substRawHeaders)) {
    const svhcIdx = substRawHeaders.findIndex(h => cleanSubstStr(h) === 'reachsvhc' || cleanSubstStr(h) === 'svhc');
    if (svhcIdx >= 0 && row[svhcIdx]) {
      reachSvhcVal = cleanDrawerVal(row[svhcIdx]);
    }
  }

  // 중간 3열 구조:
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

    // 하단 1열 구조: Name | Substance Group | KREACH & POPs | Tags 순서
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

  // 하단 표 (상단으로 이동한 IMDS Groups, KREACH & POPs 제외)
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
      <strong style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:700;">${c.count}</strong>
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
      if (v === '(blank)') displayLabel = '<span class="text-muted font-medium">(blank)</span>';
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
    // 3가지 항목(GADSL Details, Remarks, Notes) 중 실제 데이터 존재 여부 검사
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

  // Check In-Memory Cache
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
  } catch(e) { alert('Failed to copy table.'); }
}
window.copySubstCheckerTable = copySubstCheckerTable;

// =========================================================================
// 7. REG. NEWS ENGINE (Compliance Automated Feed 연동: In Progress & Completed)
// =========================================================================
let substRegNewsRows = [];
let substRegNewsFilteredRows = [];
let substRegNewsFilters = {};
let substRegNewsMultiFilters = { jurisdiction: new Set(), domain: new Set(), category: new Set(), subcategory: new Set() };
let substRegNewsCurrentPage = 1;
let substRegNewsPageSize = 50;

function getSubstRegNewsSummaryText(row) {
  const rawSummary = String(row[12] || '').trim();
  if (rawSummary && rawSummary !== '-') {
    return { text: rawSummary, isPlaceholder: false };
  }
  const stClean = String(row[8] || '').trim().toLowerCase().replace(/\s+/g, '-');
  if (stClean === 'in-progress') {
    return { text: 'Under Review - To Be Updated Soon', isPlaceholder: true };
  }
  if (stClean === 'completed') {
    return { text: 'No Notable Updates', isPlaceholder: true };
  }
  return { text: '', isPlaceholder: true };
}

async function getComplianceFeedRowsForSubst() {
  if (Array.isArray(substIndustryUpdatesRawData) && substIndustryUpdatesRawData.length > 0) {
    return substIndustryUpdatesRawData;
  }
  try {
    const cached = await loadSubstFromDB();
    if (cached?.industryUpdates?.length > 0) {
      substIndustryUpdatesRawData = cached.industryUpdates;
      return substIndustryUpdatesRawData;
    }
  } catch (e) {}
  return [];
}

async function renderSubstRegNewsTable() {
  const headRow = document.getElementById('substRegNewsHeadRow');
  const filterRow = document.getElementById('substRegNewsFilterRow');
  const tbody = document.getElementById('substRegNewsTableBody');
  const badge = document.getElementById('substRegNewsBadgeCount');
  if (!headRow || !filterRow || !tbody) return;

  let rawRows = await getComplianceFeedRowsForSubst();
  if (!rawRows.length) {
    await fetchSubstanceData();
    rawRows = substIndustryUpdatesRawData || [];
  }

  substRegNewsRows = rawRows.filter(row => {
    const stRaw = String(row[8] || '').trim();
    if (!stRaw || stRaw === '-') return false;
    const stClean = stRaw.toLowerCase().replace(/\s+/g, '-');
    return stClean === 'completed' || stClean === 'in-progress';
  });

  const columns = [
    { label: 'No.', width: '3%', filterType: 'none' },
    { label: 'Monitored', width: '6.5%', filterType: 'text', dataIdx: 0 },
    { label: 'Source / Endpoint', width: '11%', filterType: 'text', dataIdx: 2 },
    { label: 'Title', width: '15%', filterType: 'text', dataIdx: 5 },
    { label: 'Jurisdiction', width: '7%', filterType: 'dropdown', key: 'jurisdiction' },
    { label: 'Domain', width: '7%', filterType: 'dropdown', key: 'domain' },
    { label: 'Category', width: '7%', filterType: 'dropdown', key: 'category' },
    { label: 'Regulation', width: '8%', filterType: 'dropdown', key: 'subcategory' },
    { label: 'Summary (* Click the link if available to view more details)', width: 'auto', filterType: 'text', dataIdx: 12 }
  ];

  if (!substRegNewsRows.length) {
    headRow.innerHTML = columns.map(c => `<th class="data-table-th" style="width:${c.width};">${window.escapeHtml(c.label)}</th>`).join('');
    filterRow.innerHTML = columns.map(c => `<th class="filter-th" style="width:${c.width};"></th>`).join('');
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state-row text-sm">No In-Scope Regulatory News Found.</td></tr>';
    if (badge) badge.textContent = '0 items';
    return;
  }

  headRow.innerHTML = columns.map(c => 
    `<th class="data-table-th text-sm" style="width:${c.width}; max-width:${c.width};">${window.escapeHtml(c.label)}</th>`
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
    const curVal = substRegNewsFilters[c.dataIdx] || '';
    return `
      <th class="filter-th" style="width:${c.width}; padding:4px 3px; box-sizing:border-box;">
        <input type="text" class="filter-input" placeholder="Filter..." value="${window.escapeHtmlAttr(curVal)}" oninput="onSubstRegNewsFilterChange(${c.dataIdx}, this.value)" style="width:100%; padding:3px 5px; font-size:0.75rem; box-sizing:border-box;">
      </th>`;
  }).join('');

  filterSubstRegNewsRows();
}
window.renderSubstRegNewsTable = renderSubstRegNewsTable;

function getSubstRegNewsAvailableRows(excludeKey = '') {
  return substRegNewsRows.filter(row => {
    if (excludeKey !== 'jurisdiction' && substRegNewsMultiFilters.jurisdiction?.size > 0) {
      const jur = String(row[7] || '').trim();
      if (!substRegNewsMultiFilters.jurisdiction.has(jur || '(blank)')) return false;
    }
    if (excludeKey !== 'domain' && substRegNewsMultiFilters.domain?.size > 0) {
      const dom = String(row[9] || '').trim();
      if (!substRegNewsMultiFilters.domain.has(dom || '(blank)')) return false;
    }
    if (excludeKey !== 'category' && substRegNewsMultiFilters.category?.size > 0) {
      const cat = String(row[10] || '').trim();
      if (!substRegNewsMultiFilters.category.has(cat || '(blank)')) return false;
    }
    if (excludeKey !== 'subcategory' && substRegNewsMultiFilters.subcategory?.size > 0) {
      const sub = String(row[11] || '').trim();
      if (!substRegNewsMultiFilters.subcategory.has(sub || '(blank)')) return false;
    }
    for (const [colIdxStr, kw] of Object.entries(substRegNewsFilters)) {
      if (!kw) continue;
      const c = parseInt(colIdxStr, 10);
      const cellVal = (c === 12 ? getSubstRegNewsSummaryText(row).text : String(row[c] || '')).toLowerCase();
      if (!cellVal.includes(kw)) return false;
    }
    return true;
  });
}

function populateSingleSubstRegNewsDropdown(key) {
  const dd = document.getElementById(`substNewsMsDropdown_${key}`);
  if (!dd) return;

  const colIdxMap = { jurisdiction: 7, domain: 9, category: 10, subcategory: 11 };
  const colIdx = colIdxMap[key];
  const availableRows = getSubstRegNewsAvailableRows(key);
  const currentSet = substRegNewsMultiFilters[key] || new Set();
  const uniqueSet = new Set();
  let hasEmptyCell = false;

  availableRows.forEach(row => {
    const rawVal = String(row[colIdx] || '').trim();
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
      if (val === '(blank)') displayLabel = '<span class="text-muted font-medium">(blank)</span>';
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

function onSubstRegNewsFilterChange(colIdx, val) {
  substRegNewsFilters[colIdx] = val.toLowerCase().trim();
  substRegNewsCurrentPage = 1;
  filterSubstRegNewsRows();
}
window.onSubstRegNewsFilterChange = onSubstRegNewsFilterChange;

function resetSubstRegNewsFilters() {
  substRegNewsFilters = {};
  substRegNewsMultiFilters = { jurisdiction: new Set(), domain: new Set(), category: new Set(), subcategory: new Set() };
  document.querySelectorAll('#substRegNewsFilterRow .filter-input').forEach(i => i.value = '');
  ['jurisdiction', 'domain', 'category', 'subcategory'].forEach(key => {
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
  substRegNewsFilteredRows = substRegNewsRows.filter(row => {
    if (substRegNewsMultiFilters.jurisdiction?.size > 0) {
      const jur = String(row[7] || '').trim();
      if (!substRegNewsMultiFilters.jurisdiction.has(jur || '(blank)')) return false;
    }
    if (substRegNewsMultiFilters.domain?.size > 0) {
      const dom = String(row[9] || '').trim();
      if (!substRegNewsMultiFilters.domain.has(dom || '(blank)')) return false;
    }
    if (substRegNewsMultiFilters.category?.size > 0) {
      const cat = String(row[10] || '').trim();
      if (!substRegNewsMultiFilters.category.has(cat || '(blank)')) return false;
    }
    if (substRegNewsMultiFilters.subcategory?.size > 0) {
      const sub = String(row[11] || '').trim();
      if (!substRegNewsMultiFilters.subcategory.has(sub || '(blank)')) return false;
    }
    for (const [colIdxStr, kw] of Object.entries(substRegNewsFilters)) {
      if (!kw) continue;
      const c = parseInt(colIdxStr, 10);
      const cellVal = (c === 12 ? getSubstRegNewsSummaryText(row).text : String(row[c] || '')).toLowerCase();
      if (!cellVal.includes(kw)) return false;
    }
    return true;
  });

  renderSubstRegNewsCurrentPage();
}
window.filterSubstRegNewsRows = filterSubstRegNewsRows;

function renderSubstRegNewsCurrentPage() {
  const tbody = document.getElementById('substRegNewsTableBody');
  const badge = document.getElementById('substRegNewsBadgeCount');
  if (!tbody) return;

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
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state-row text-sm">No matching regulatory news found.</td></tr>';
    return;
  }

  const start = (substRegNewsCurrentPage - 1) * substRegNewsPageSize;
  const end = Math.min(start + substRegNewsPageSize, totalMatches);
  const wrapStyle = 'display:block; white-space:normal; word-break:break-word; line-height:1.4;';

  let html = '';
  for (let i = start; i < end; i++) {
    const row = substRegNewsFilteredRows[i];
    const no = i + 1;
    const rawExecTime = String(row[0] || '').trim();
    const execTime = rawExecTime.split(' ')[0] || '-';
    const sourceEndpoint = String(row[2] || '').trim();
    const sourceUrl = row[3] || (typeof getChannelSourceUrl === 'function' ? getChannelSourceUrl(sourceEndpoint) : '#');
    const title = String(row[5] || '').trim();
    const link = String(row[6] || '').trim();
    const jurisdiction = String(row[7] || '').trim();
    const domain = String(row[9] || '').trim();
    const category = String(row[10] || '').trim();
    const subcategory = String(row[11] || '').trim();
    const { text: summaryText, isPlaceholder: isSummaryPlaceholder } = getSubstRegNewsSummaryText(row);
    const moreDetails = String(row[13] || '').trim();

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

    html += `
      <tr style="min-height:36px; border-bottom:1px solid #f1f5f9;">
        <td class="data-cell text-center text-muted text-sm font-normal" style="white-space:nowrap;">${no}</td>
        <td class="data-cell text-center font-mono text-xs text-muted font-normal" style="white-space:nowrap;" title="${window.escapeHtmlAttr(rawExecTime)}">${window.escapeHtml(execTime)}</td>
        <td class="data-cell text-sm" style="vertical-align:middle; white-space:normal; word-break:break-word;">${sourceHtml}</td>
        <td class="data-cell text-sm" style="vertical-align:middle; white-space:normal; word-break:break-word;">${titleHtml}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(jurisdiction)}">${window.escapeHtml(jurisdiction || '')}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(domain)}">${window.escapeHtml(domain || '')}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(category)}">${window.escapeHtml(category || '')}</td>
        <td class="data-cell text-center text-sm text-body font-normal cell-ellipsis" style="max-width:0;" title="${window.escapeHtmlAttr(subcategory)}">${window.escapeHtml(subcategory || '')}</td>
        <td class="data-cell text-xs" style="vertical-align:middle;">${summaryHtml}</td>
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

// DOMContentLoaded Event
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('substCheckerInput')?.addEventListener('input', e => {
    const items = parseSubstInputItems(e.target.value);
    document.getElementById('substCheckerCountLabel')?.replaceChildren(document.createTextNode(`${items.length} unique items detected`));
  });
});

window.reloadSubstanceData = () => {
  const token = getSubstAuthKey();
  if (token) fetchSubstanceData(token, true);
};

// =========================================================================
// 8. REGULATORY MILESTONES ENGINE (From Google Sheet 'Milestones' Tab)
// =========================================================================
function getMilestoneCellPlainText(cell) {
  if (!cell) return '';
  if (typeof cell === 'object' && Array.isArray(cell.runs)) {
    return cell.runs.map(r => r.t || '').join('');
  }
  return String(cell);
}

function renderSubstMilestonesTable() {
  const wrapper = document.getElementById('substTimelineWrapper');
  if (!wrapper) return;
  if (!substMilestonesRawData?.length) {
    wrapper.innerHTML = '<div class="empty-state-row text-sm">No Regulatory Milestones available. Please sync data.</div>';
    return;
  }

  // 1. 헤더 행 탐색 (연도/반기/분기 날짜 패턴 탐색)
  let headerRowIdx = 0;
  for (let r = 0; r < Math.min(substMilestonesRawData.length, 6); r++) {
    const row = substMilestonesRawData[r] || [];
    const dateCount = row.filter(cell => /\d{4}/.test(getMilestoneCellPlainText(cell))).length;
    if (dateCount >= 1) {
      headerRowIdx = r;
      break;
    }
  }

  const headerRow = substMilestonesRawData[headerRowIdx] || [];
  const dataRows = substMilestonesRawData.slice(headerRowIdx + 1);
  const validColIndices = [];
  let firstDateColIdx = 999;

  headerRow.forEach((h, c) => {
    const raw = getMilestoneCellPlainText(h).trim();
    if (!raw) return;
    if (/\d{4}|[12]H|Q[1-4]/i.test(raw)) {
      validColIndices.push({ index: c, label: raw });
      if (c < firstDateColIdx) firstDateColIdx = c;
    }
  });

  const regNameColIdx = (firstDateColIdx > 0 && firstDateColIdx !== 999) ? (firstDateColIdx - 1) : 0;

  // 연·월(MMM, YYYY) 기준 타겟 컬럼 탐색 (현재 연·월 또는 직전 최신 월, 없을 시 가장 가까운 미래 월 폴백)
  const MONTH_MAP = {
    jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6,
    jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12
  };
  const parseMilestoneYm = label => {
    const m = String(label || '').match(/\b(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[\s,.-]*(\d{4})\b/i);
    if (m) {
      const mo = MONTH_MAP[m[1].toLowerCase().slice(0, 3)];
      const yr = parseInt(m[2], 10);
      if (mo && yr) return yr * 12 + mo;
    }
    const yOnly = String(label || '').match(/\b(20\d{2})\b/);
    return yOnly ? parseInt(yOnly[1], 10) * 12 + 1 : null;
  };

  const nowDate = new Date();
  const currentYm = nowDate.getFullYear() * 12 + (nowDate.getMonth() + 1);
  let bestPastOrCurrent = null; // { index, ym }
  let earliestFuture = null;    // { index, ym }

  validColIndices.forEach(col => {
    const ym = parseMilestoneYm(col.label);
    if (ym === null) return;
    if (ym <= currentYm) {
      if (!bestPastOrCurrent || ym >= bestPastOrCurrent.ym) {
        bestPastOrCurrent = { index: col.index, ym };
      }
    } else {
      if (!earliestFuture || ym < earliestFuture.ym) {
        earliestFuture = { index: col.index, ym };
      }
    }
  });

  const targetColIndex = bestPastOrCurrent
    ? bestPastOrCurrent.index
    : (earliestFuture ? earliestFuture.index : (validColIndices[0]?.index ?? -1));

  // 시트 원문 하이퍼링크(runs) + 텍스트 URL 자동 링크 렌더링 헬퍼
  const formatMilestoneCellHtml = (cell) => {
    const linkColorStyle = 'color: #0284c7;';
    const renderPlainWithRegex = str => {
      const escaped = window.escapeHtml(str);
      return escaped
        .replace(/(https?:\/\/[^\s<]+)/g, `<a href="$1" target="_blank" rel="noopener noreferrer" class="link-anchor" style="${linkColorStyle} text-decoration:underline;">$1</a>`)
        .replace(/\n/g, '<br>');
    };

    if (cell && typeof cell === 'object' && Array.isArray(cell.runs)) {
      return cell.runs.map(run => {
        const segText = String(run.t || '');
        const segUrl = String(run.u || '').trim();
        if (segUrl && /^https?:\/\//i.test(segUrl)) {
          const safeUrl = window.escapeHtmlAttr(segUrl);
          const safeText = window.escapeHtml(segText).replace(/\n/g, '<br>');
          return `<a href="${safeUrl}" target="_blank" rel="noopener noreferrer" class="link-anchor" style="${linkColorStyle} text-decoration:underline;">${safeText}</a>`;
        }
        return renderPlainWithRegex(segText);
      }).join('');
    }

    return renderPlainWithRegex(String(cell || ''));
  };

  let html = `
    <table class="timeline-table" style="width:100%; min-width:1350px; border-collapse:separate; border-spacing:0;">
      <thead>
        <tr>
          <th class="data-table-th reg-name-th font-bold" style="min-width:160px; padding:8px 12px; font-weight:700;">${String(headerRow[regNameColIdx] || 'Domain').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')}</th>
          ${validColIndices.map(col => {
            const isTargetCol = col.index === targetColIndex;
            const highlightStyle = isTargetCol
              ? 'background-color: var(--primary-green-subtle); border-bottom: 2px solid var(--primary-green); color: var(--primary-green-hover);'
              : '';
            return `<th class="data-table-th text-center" ${isTargetCol ? 'data-target-year="true"' : ''} style="min-width:150px; padding:8px 10px; white-space:nowrap; font-weight:700 !important; ${highlightStyle}">${window.escapeHtml(col.label)}</th>`;
          }).join('')}
        </tr>
      </thead>
      <tbody>`;

  let hasRows = false;
  dataRows.forEach(row => {
    let regCell = row[regNameColIdx];
    let regName = getMilestoneCellPlainText(regCell).trim();
    if (!regName) {
      for (let c = 0; c < firstDateColIdx; c++) {
        const v = getMilestoneCellPlainText(row[c]).trim();
        if (v) {
          regCell = row[c];
          regName = v;
          break;
        }
      }
    }
    if (!regName) return;
    hasRows = true;

    html += `<tr><td class="data-cell reg-name-td font-semibold text-main" style="padding:8px 12px;">${formatMilestoneCellHtml(regCell, false)}</td>` +
      validColIndices.map(col => {
        const cell = row[col.index];
        const plainVal = getMilestoneCellPlainText(cell).trim();
        // 공란은 '-' 없이 빈 셀로 렌더링
        if (!plainVal || plainVal === '-') {
          return '<td class="data-cell text-center" style="padding:6px 8px;"></td>';
        }
        return `<td class="data-cell text-center" style="padding:6px 8px;"><span class="milestone-badge">${formatMilestoneCellHtml(cell)}</span></td>`;
      }).join('') + '</tr>';
  });

  if (!hasRows) html += `<tr><td colspan="${validColIndices.length + 1}" class="empty-state-row">No Regulation entries found.</td></tr>`;
  html += '</tbody></table>';

  // 백그라운드 재렌더링 시 기존 가로 스크롤 위치 보존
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

  // 가로 스크롤 영역이 아직 렌더링되지 않았으면 잠금 보류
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

// =========================================================================
// 9. GADSL REVISIONS ENGINE (Unified ChemHub Endpoint Sync)
// =========================================================================
const GADSL_DB_NAME = 'a2MDS_GadslLog_DB';

let gadslCasCount = 0;
let gadslRawEntriesCount = 0;
let gadslRevisionSummary = [];
let gadslRevisionDetails = [];
let gadslDocVersionStr = '';
let gadslLatestRevDate = '';
let gadslAnalyzedDateStr = '';

let gadslFilteredRev = [];
let gadslActiveClusterIndex = null;
let gadslRevTableFilters = Array(9).fill('');
let gadslRevCurrentPage = 1;
let gadslRevPageSize = 100;
let gadslRevFilterDebounceTimer = null;

window.gadslRevisionDetails = gadslRevisionDetails;

function openGadslDB() {
  return new Promise(res => {
    try {
      const req = indexedDB.open(GADSL_DB_NAME, 11);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (db.objectStoreNames.contains('gadsl_data')) db.deleteObjectStore('gadsl_data');
        db.createObjectStore('gadsl_data', { keyPath: 'id' });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(null);
    } catch (e) { res(null); }
  });
}

async function saveGadslToDB(payload) {
  try {
    const db = await openGadslDB();
    if (!db) return;
    const tx = db.transaction('gadsl_data', 'readwrite');
    tx.objectStore('gadsl_data').clear();
    tx.objectStore('gadsl_data').put({ id: 'latest_state', ...payload });
  } catch (e) {}
}

async function loadGadslFromDB() {
  try {
    const db = await openGadslDB();
    if (!db) return null;
    return new Promise(res => {
      const req = db.transaction('gadsl_data', 'readonly').objectStore('gadsl_data').get('latest_state');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearGadslIndexedDB() {
  try {
    const db = await openGadslDB();
    if (db) db.transaction('gadsl_data', 'readwrite').objectStore('gadsl_data').clear();
  } catch (e) {}
}
window.clearGadslIndexedDB = clearGadslIndexedDB;

function normalizeGadslDateStr(v) {
  if (!v) return '';
  const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  if (v instanceof Date) {
    const safeDate = new Date(v.getTime() + 12 * 3600 * 1000);
    return `${safeDate.getUTCDate()}-${months[safeDate.getUTCMonth()]}-${safeDate.getUTCFullYear()}`;
  }
  const s = String(v).trim();
  if (!s || s === '-' || s === 'null') return '';

  const numVal = (typeof v === 'number') ? v : (/^\d{4,5}(\.\d+)?$/.test(s) ? parseFloat(s) : null);
  if (numVal !== null && numVal > 10000 && numVal < 90000) {
    const excelEpoch = new Date(Date.UTC(1899, 11, 30));
    const jsDate = new Date(excelEpoch.getTime() + Math.round(numVal * 86400 * 1000));
    return `${jsDate.getUTCDate()}-${months[jsDate.getUTCMonth()]}-${jsDate.getUTCFullYear()}`;
  }

  const mStd = s.match(/^(\d{1,2})[-\/\s]([A-Za-z]{3})[-\/\s](\d{4})$/);
  if (mStd) return `${parseInt(mStd[1], 10)}-${mStd[2].charAt(0).toUpperCase() + mStd[2].slice(1).toLowerCase()}-${mStd[3]}`;

  const mIso = s.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (mIso) return `${parseInt(mIso[3], 10)}-${months[parseInt(mIso[2], 10) - 1]}-${parseInt(mIso[1], 10)}`;

  return s;
}

async function initGadslModule() {
  if (typeof canAccessTab === 'function' && !canAccessTab('chemhub')) return;
  const cached = await loadGadslFromDB();
  if (cached && (cached.revisionSummary?.length || cached.revisionDetails?.length)) {
    gadslCasCount = Number(cached.casCount) || 0;
    gadslRawEntriesCount = Number(cached.rawEntriesCount) || gadslCasCount;
    gadslRevisionSummary = cached.revisionSummary || [];
    gadslRevisionDetails = (cached.revisionDetails || []).map(r => ({
      ...r,
      cas: String(r.cas || '').trim(),
      firstAdded: normalizeGadslDateStr(r.firstAdded),
      lastRevised: normalizeGadslDateStr(r.lastRevised)
    }));
    window.gadslRevisionDetails = gadslRevisionDetails;
    gadslDocVersionStr = cached.docVersionStr || '';
    gadslLatestRevDate = cached.latestRevDate || '';
    gadslAnalyzedDateStr = cached.analyzedDateStr || '';
    renderGadslAllViews();
  } else {
    const key = getSubstAuthKey();
    if (key) fetchGadslData(key);
  }
}
window.initGadslModule = initGadslModule;

async function fetchGadslData(authOverride = '', forceReload = false) {
  if (typeof canAccessTab === 'function' && !canAccessTab('chemhub')) return;
  const key = authOverride || getSubstAuthKey();
  if (!key) return;

  try {
    const resp = await fetch(URL_SUBSTANCE, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        auth: key,
        action: 'fetch_gadsl_data',
        clientLastUpdated: forceReload ? '' : gadslAnalyzedDateStr
      })
    });
    const res = await resp.json();

    if (res?.status === 'not_modified') {
      renderGadslAllViews();
      return res;
    }

    if (res?.status === 'success' && res.data) {
      const d = res.data;
      gadslCasCount = Number(d.casCount) || 0;
      gadslRawEntriesCount = Number(d.rawEntriesCount) || gadslCasCount;
      gadslRevisionSummary = d.revisionSummary || [];
      gadslRevisionDetails = (d.revisionDetails || []).map(r => ({
        ...r,
        cas: String(r.cas || '').trim(),
        firstAdded: normalizeGadslDateStr(r.firstAdded),
        lastRevised: normalizeGadslDateStr(r.lastRevised)
      }));
      window.gadslRevisionDetails = gadslRevisionDetails;
      gadslDocVersionStr = d.docVersionStr || 'Version Not Identified';
      gadslLatestRevDate = normalizeGadslDateStr(d.latestRevDate) || '';
      gadslAnalyzedDateStr = String(res.lastUpdated || d.analyzedDateStr || '').replace(/\s*KST$/i, '').trim();

      await saveGadslToDB({
        casCount: gadslCasCount,
        rawEntriesCount: gadslRawEntriesCount,
        revisionSummary: gadslRevisionSummary,
        revisionDetails: gadslRevisionDetails,
        docVersionStr: gadslDocVersionStr,
        latestRevDate: gadslLatestRevDate,
        analyzedDateStr: gadslAnalyzedDateStr
      });
      renderGadslAllViews();
    }
    return res;
  } catch (e) {
    console.warn('fetchGadslData error:', e);
  }
}
window.fetchGadslData = fetchGadslData;

function switchGadslTab(tabId, btnElem) {
  document.querySelectorAll('#substSubPaneGadsl .gadsl-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#substSubPaneGadsl .gadsl-tab-pane').forEach(p => p.classList.remove('active'));
  if (btnElem) btnElem.classList.add('active');
  document.getElementById(tabId)?.classList.add('active');
}
window.switchGadslTab = switchGadslTab;

function filterRevByClusterIndex(clusterIdx) {
  const cluster = gadslRevisionSummary[clusterIdx];
  if (!cluster) return;

  gadslActiveClusterIndex = clusterIdx;
  switchGadslTab('gadslDetailTab', document.getElementById('btnGadslTabRev'));

  document.querySelectorAll('#revTableFilterRow .filter-input').forEach(inp => inp.value = '');
  gadslRevTableFilters = Array(9).fill('');

  const badgeWrap = document.getElementById('gadslActiveClusterFilter');
  const nameEl = document.getElementById('gadslActiveClusterName');
  const countEl = document.getElementById('gadslActiveClusterCount');
  const clearBtn = document.getElementById('btnGadslClearCluster');
  if (badgeWrap && nameEl && countEl) {
    nameEl.textContent = cluster.title || '';
    countEl.textContent = `${cluster.count} substances`;
    if (clearBtn) clearBtn.textContent = `✕ Show All (${gadslRevisionDetails.length.toLocaleString()})`;
    badgeWrap.style.display = 'flex';
  }

  const rawCasList = cluster.casList || cluster.cas_list || cluster.cases || [];
  if (Array.isArray(rawCasList) && rawCasList.length > 0) {
    const targetCleanCas = new Set(rawCasList.map(c => String(c).replace(/[^0-9]/g, '')));
    gadslFilteredRev = gadslRevisionDetails.filter(r => {
      const cleanR = String(r.cas || '').replace(/[^0-9]/g, '');
      return cleanR && targetCleanCas.has(cleanR);
    });
  } else {
    const textPool = `${cluster.title || ''} ${cluster.source || ''}`.toLowerCase();
    const keywords = textPool.match(/[a-z0-9\uAC00-\uD7A3]{3,}/g) || [];
    const stopWords = new Set(['and', 'for', 'the', 'regulation', 'regulations', 'product', 'substances', 'act']);
    const validKeywords = keywords.filter(w => !stopWords.has(w));

    gadslFilteredRev = gadslRevisionDetails.filter(r => {
      const rowText = `${r.source || ''} ${r.substance || ''}`.toLowerCase();
      return validKeywords.some(kw => rowText.includes(kw));
    });
  }

  gadslRevCurrentPage = 1;
  renderGadslRevisionPage();
}
window.filterRevByClusterIndex = filterRevByClusterIndex;

function clearGadslClusterFilter() {
  gadslActiveClusterIndex = null;
  const badgeWrap = document.getElementById('gadslActiveClusterFilter');
  if (badgeWrap) badgeWrap.style.display = 'none';

  gadslFilteredRev = [...gadslRevisionDetails];
  gadslRevCurrentPage = 1;
  renderGadslRevisionPage();
}
window.clearGadslClusterFilter = clearGadslClusterFilter;

function renderGadslAllViews(renderSummary = true) {
  const revBadge = document.getElementById('revBadge');
  if (revBadge) revBadge.textContent = gadslRevisionDetails.length.toLocaleString();

  const metaVerEl = document.getElementById('gadslMetaVersion');
  if (metaVerEl) metaVerEl.textContent = gadslDocVersionStr || 'Version Not Identified';

  const metaDateEl = document.getElementById('gadslMetaDate');
  if (metaDateEl) {
    const cleanTime = String(gadslAnalyzedDateStr || '').replace(/\s*KST$/i, '').trim();
    metaDateEl.textContent = cleanTime ? `${cleanTime} KST` : '-';
  }

  const clearBtn = document.getElementById('btnGadslClearCluster');
  if (clearBtn) clearBtn.textContent = `✕ Show All (${gadslRevisionDetails.length.toLocaleString()})`;

  if (renderSummary) renderGadslSummaryTab();

  gadslFilteredRev = [...gadslRevisionDetails];
  gadslRevCurrentPage = 1;
  renderGadslRevisionPage();
}

function renderGadslSummaryTab() {
  const regTbody = document.getElementById('regSummaryTableBody');
  if (!regTbody) return;

  if (!gadslRevisionSummary.length) {
    regTbody.innerHTML = '<tr><td colspan="4" class="empty-state-row text-sm">No regulatory analysis summary available.</td></tr>';
    return;
  }

  regTbody.innerHTML = gadslRevisionSummary.map((r, idx) => {
    const bulletsList = (r.bullets && r.bullets.length) ? r.bullets : [r.desc || 'Regulatory requirements updated.'];
    const bulletsHtml = `<ul class="gadsl-table-bullets">${bulletsList.map(b => `<li>${window.escapeHtml(b)}</li>`).join('')}</ul>`;

    return `
      <tr>
        <td class="data-cell text-left" style="vertical-align:top; padding:12px 8px;">
          <div class="text-main" style="font-size:0.86rem; line-height:1.4;">${window.escapeHtml(r.title)}</div>
          <div class="text-muted text-xs" style="margin-top:3px;">Source: ${window.escapeHtml(r.source)}</div>
        </td>
        <td class="data-cell text-center" style="vertical-align:top; padding:12px 8px;">
          <button type="button" onclick="filterRevByClusterIndex(${idx})" data-tooltip="Drill-down ${r.count} substances" style="background:#f0fdf4; border:1px solid #86efac; border-radius:6px; color:#16a34a; font-weight:700; font-size:0.92rem; padding:4px 10px; cursor:pointer; transition:all 0.15s ease;" onmouseover="this.style.background='#dcfce7'" onmouseout="this.style.background='#f0fdf4'">
            ${r.count} ➔
          </button>
        </td>
        <td class="data-cell text-left" style="vertical-align:top; padding:12px 8px;">
          ${bulletsHtml}
        </td>
        <td class="data-cell text-left" style="vertical-align:top; padding:12px 8px; font-size:0.81rem; line-height:1.5;">
          <div class="mb-2">
            <div class="text-main" style="margin-bottom:2px;">Part Impact:</div>
            <div class="text-body">${window.escapeHtml(r.impact)}</div>
          </div>
          <div>
            <div class="text-main" style="margin-bottom:2px;">Action Points:</div>
            <div class="text-body">${window.escapeHtml(r.notes)}</div>
          </div>
        </td>
      </tr>`;
  }).join('');
}

function renderGadslRevisionPage() {
  const tbody = document.getElementById('revTableBody');
  if (!tbody) return;

  const totalMatches = gadslFilteredRev.length;
  const totalPages = Math.ceil(totalMatches / gadslRevPageSize) || 1;
  gadslRevCurrentPage = Math.max(1, Math.min(gadslRevCurrentPage, totalPages));

  const start = (gadslRevCurrentPage - 1) * gadslRevPageSize;
  const end = Math.min(start + gadslRevPageSize, totalMatches);

  let html = '';
  for (let i = start; i < end; i++) {
    const r = gadslFilteredRev[i];
    const safeCas = window.escapeHtml(r.cas || '');
    const safeCasAttr = window.escapeHtmlAttr(r.cas || '');
    html += `
      <tr>
        <td class="data-cell text-center text-sm" style="padding:6px;">${window.escapeHtml(r.ref)}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" style="padding:6px;" title="${window.escapeHtmlAttr(r.substance)}">${window.escapeHtml(r.substance)}</td>
        <td class="data-cell text-center font-mono" style="padding:6px;">
          ${r.cas && r.cas !== '-' ? `<span class="clickable-cid" data-cas="${safeCasAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy">${safeCas}</span>` : '-'}
        </td>
        <td class="data-cell text-center text-sm" style="padding:6px;"><span class="text-body text-xs">${window.escapeHtml(r.classification)}</span></td>
        <td class="data-cell text-center text-sm" style="padding:6px;">${window.escapeHtml(r.reason)}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" style="padding:6px; line-height:1.4;" title="${window.escapeHtmlAttr(r.source)}">${window.escapeHtml(r.source)}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" style="padding:6px;" title="${window.escapeHtmlAttr(r.threshold)}">${window.escapeHtml(r.threshold)}</td>
        <td class="data-cell text-center text-sm" style="padding:6px;">${window.escapeHtml(r.firstAdded)}</td>
        <td class="data-cell text-center text-sm" style="padding:6px;">${window.escapeHtml(r.lastRevised)}</td>
      </tr>`;
  }

  tbody.innerHTML = html || '<tr><td colspan="9" class="empty-state-row text-sm">No revision history matching filters.</td></tr>';

  const pageInfo = document.getElementById('gadslRevPageInfo');
  if (pageInfo) pageInfo.textContent = `Page ${gadslRevCurrentPage.toLocaleString()} of ${totalPages.toLocaleString()} (${totalMatches.toLocaleString()} items)`;

  const btnPrev = document.getElementById('btnGadslRevPrev');
  if (btnPrev) btnPrev.disabled = (gadslRevCurrentPage <= 1);

  const btnNext = document.getElementById('btnGadslRevNext');
  if (btnNext) btnNext.disabled = (gadslRevCurrentPage >= totalPages);
}

const goToGadslRevPage = page => { gadslRevCurrentPage = page; renderGadslRevisionPage(); };
const changeGadslRevPageSize = size => { gadslRevPageSize = parseInt(size, 10); gadslRevCurrentPage = 1; renderGadslRevisionPage(); };
window.goToGadslRevPage = goToGadslRevPage;
window.changeGadslRevPageSize = changeGadslRevPageSize;

function onGadslRevFilterChange(colIdx, val) {
  gadslRevTableFilters[colIdx] = val.toLowerCase().trim();
  clearTimeout(gadslRevFilterDebounceTimer);
  gadslRevFilterDebounceTimer = setTimeout(() => {
    if (gadslActiveClusterIndex !== null) {
      gadslActiveClusterIndex = null;
      const badgeWrap = document.getElementById('gadslActiveClusterFilter');
      if (badgeWrap) badgeWrap.style.display = 'none';
    }

    gadslFilteredRev = gadslRevisionDetails.filter(r => {
      const rowValues = [r.ref, r.substance, r.cas, r.classification, r.reason, r.source, r.threshold, r.firstAdded, r.lastRevised];
      return gadslRevTableFilters.every((kw, idx) => {
        if (!kw) return true;
        const cellText = String(rowValues[idx] || '').toLowerCase();
        return (idx === 2) ? (cellText.includes(kw) || cellText.replace(/-/g, '').includes(kw)) : cellText.includes(kw);
      });
    });

    gadslRevCurrentPage = 1;
    renderGadslRevisionPage();
  }, 120);
}
window.onGadslRevFilterChange = onGadslRevFilterChange;

function resetGadslAllFilters() {
  document.querySelectorAll('#revTableFilterRow .filter-input').forEach(inp => inp.value = '');
  gadslRevTableFilters = Array(9).fill('');
  clearGadslClusterFilter();
}
window.resetGadslAllFilters = resetGadslAllFilters;