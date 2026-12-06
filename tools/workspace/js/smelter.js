/* =========================================================================
   SMELTER & FACILITY LOG MODULE (High-Performance & Data Integrity Engine)
   ========================================================================= */
const SMELTER_DB_NAME = 'a2MDS_SmelterLog_DB';

function getSmelterSupabase() {
  return window.supabaseClient || null;
}

let smelterIsAdminCache = false;

function isSmelterAdmin() {
  if (typeof window.isAdminUser === 'function' && window.isAdminUser()) return true;
  const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
  const role = String(profile?.ws_role || profile?.role || '').trim().toLowerCase();
  if (profile?.isAdmin === true || role === 'admin') return true;
  return smelterIsAdminCache;
}

async function getSmelterCompanyContext() {
  const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
  let companyId = String(profile?.companyId || profile?.company_id || '').trim();
  let companyName = String(profile?.company || profile?.companyName || '').trim();
  let userId = String(profile?.userId || profile?.email || '').trim();

  const sb = getSmelterSupabase();
  if (sb && (!companyId || !userId || !smelterIsAdminCache)) {
    try {
      const { data } = await sb.auth.getUser();
      const user = data?.user;
      if (user) {
        companyId = companyId || String(user.app_metadata?.company_id || '').trim();
        companyName = companyName || String(user.app_metadata?.company || user.app_metadata?.company_name || '').trim();
        userId = userId || String(user.email || '').trim();
        const metaRole = String(user.app_metadata?.ws_role || user.app_metadata?.role || '').trim().toLowerCase();
        if (metaRole === 'admin') smelterIsAdminCache = true;
      }
    } catch (e) {}
  }
  return { companyId, companyName, userId: userId || 'User' };
}

function formatKstTimestamp(isoStr) {
  if (!isoStr) return '';
  const d = new Date(isoStr);
  if (Number.isNaN(d.getTime())) return String(isoStr);
  const kst = new Date(d.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().replace('T', ' ').substring(0, 19);
}

function escapeSmelterHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function cleanDisplayText(val) {
  const s = String(val ?? '').trim();
  return (!s || s === '-') ? '' : s;
}

// -------------------------------------------------------------------------
// Storage Key & State Managers
// -------------------------------------------------------------------------
const getUserStorageKey = type => {
  const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
  const comp = String(profile?.companyId || profile?.company_id || profile?.company || profile?.companyName || profile?.userId || '').trim().toLowerCase().replace(/\s+/g, '_');
  return comp ? `a2mds_smelter_${type}_custom_v6_${comp}` : `a2mds_smelter_${type}_custom_v6_guest`;
};
const getUserSocsStorageKey = () => getUserStorageKey('socs');
const getUserCahraStorageKey = () => getUserStorageKey('cahra');

let consolidatedDataStore = [];
let consolidatedHeaderStore = [
  'No.', 'Source', 'Metal', 'CID', 'Operation', 'Level', 'CAHRA Basis',
  'Standard Facility Name', 'Country', 'Smelter Reference', 'City',
  'State Province', 'DD Status', 'Audit / Cycle / Reaudit'
];
let headerIdxMap = {};
let smelterCurrentLastUpdated = '';
let smelterFilterDebounceTimer = null;
let smelterCurrentPage = 1, smelterPageSize = 100;
let smelterFilteredIndices = [], displayColumnMap = [];
let smelterTableFilters = {}, smelterMultiSelectFilters = {};
let smelterIsFetching = false;

// CID Checker State
let smelterAnalysisRawRows = [], smelterAnalysisFilteredRows = [];
let smelterAnalysisFilters = {}, smelterAnalysisMultiFilters = {};
let activeAnalysisKpiFilterSet = new Set();

// Master & User Data Stores (PK 포함 원본 레코드)
let cahraCommonRecords = [], cahraUserRecords = [];
let socsCommonRecords = [], socsUserRecords = [];

// Analysis Engine Sets & Maps (Smelter Master / CID Checker / Minerals 호환)
let masterEuCahraSet = new Set(), masterUsDoddFrankSet = new Set();
let activeEuCahraSet = new Set(), activeUsDoddFrankSet = new Set();
let socMasterHeaders = ['CID', 'Metal', 'Name', 'Country', 'Remarks'], socMasterRows = [];
let activeSocsSet = new Set();
const cahraClassificationCache = new Map();
let activeUserDefinedCahraMap = new Map();
let activeUserDefinedSocsMap = new Map();

// Settings Sub-Tab State
let currentSettingsInnerTab = 'cahra';
let cahraSettingsFilters = { country: '', remarks: '' };
let cahraSettingsMultiFilters = { scope: new Set(), type: new Set() };
let socsSettingsFilters = { cid: '', facilityName: '', country: '', remarks: '' };
let socsSettingsMultiFilters = { scope: new Set(), ddStatus: new Set(), metal: new Set() };

window.consolidatedDataStore = consolidatedDataStore;

// =========================================================================
// 0. LOCAL STORAGE & MASTER LOOKUP HELPERS
// =========================================================================
const UserConfig = {
  load(type) {
    try {
      const raw = localStorage.getItem(getUserStorageKey(type));
      if (!raw) return [];
      const arr = JSON.parse(raw);
      if (!Array.isArray(arr)) return [];
      return arr.map(i => {
        if (type === 'cahra') {
          const c = String(i?.country || '').trim().toUpperCase();
          if (!c) return null;
          return {
            id: i.id ?? null,
            scope: 'company',
            type: 'User-defined',
            country: c,
            remarks: cleanDisplayText(i.remarks),
            updated: i.updated || '',
            userId: String(i.userId || '').trim()
          };
        }
        const cid = String(i?.cid || '').trim().toUpperCase();
        if (!cid) return null;
        return {
          id: i.id ?? null,
          scope: 'company',
          cid,
          metal: cleanDisplayText(i.metal),
          facilityName: cleanDisplayText(i.facilityName),
          country: cleanDisplayText(i.country),
          remarks: cleanDisplayText(i.remarks),
          updated: i.updated || '',
          userId: String(i.userId || '').trim()
        };
      }).filter(Boolean);
    } catch (e) { return []; }
  },
  save(records, type) {
    try {
      localStorage.setItem(getUserStorageKey(type), JSON.stringify(records));
    } catch (e) {}
  }
};

function findMasterFacilityByCid(cid) {
  if (!cid || !consolidatedDataStore.length) return null;
  const target = String(cid).trim().toUpperCase();
  const idIdx = getColIndex('cid');
  if (idIdx < 0) return null;
  const row = consolidatedDataStore.find(r => String(r[idIdx] || '').trim().toUpperCase() === target);
  if (!row) return null;
  return {
    ddStatus: cleanDisplayText(row._rmap || normalizeRmapStatus(row[getColIndex('rmap')])),
    metal: cleanDisplayText(row[getColIndex('metal')]),
    facilityName: cleanDisplayText(row[getColIndex('name')]),
    country: cleanDisplayText(row[getColIndex('country')])
  };
}

function normalizeCahraTypeLabel(rawType, scope) {
  if (scope === 'company') return 'User-defined';
  const up = String(rawType || '').trim().toUpperCase();
  if (up.includes('US') || up.includes('DODD')) return 'US Dodd-Frank';
  if (up.includes('EU') || up.includes('CAHRA')) return 'EU CAHRA';
  return String(rawType || '').trim() || 'EU CAHRA';
}

function scopeDisplayLabel(scope) {
  return scope === 'common' ? 'Common' : 'User-Defined';
}

async function updateSmelterSettingsCacheInDB() {
  try {
    const db = await openSmelterDB();
    if (!db) return;
    const tx = db.transaction(['socs', 'cahra'], 'readwrite');
    const stSoc = tx.objectStore('socs');
    stSoc.clear();
    stSoc.put({ id: 'soc_data', headers: socMasterHeaders, rows: socMasterRows, records: socsCommonRecords });
    const stCahra = tx.objectStore('cahra');
    stCahra.clear();
    stCahra.put({ id: 'cahra_common_data', rows: cahraCommonRecords });
  } catch (e) {}
}

// =========================================================================
// 1. CAHRA CLASSIFICATION & DATA ENGINE
// =========================================================================
function clearCahraCache() {
  cahraClassificationCache.clear();
  if (consolidatedDataStore.length) {
    const cIdx = getColIndex('country');
    consolidatedDataStore.forEach(r => { r._cahra = determineCahraClassification(r[cIdx]); });
  }
}

function rebuildCahraAnalysisSets() {
  masterEuCahraSet.clear();
  masterUsDoddFrankSet.clear();
  cahraCommonRecords.forEach(rec => {
    const c = String(rec.country || '').trim().toUpperCase();
    if (!c) return;
    const t = String(rec.type || '').toUpperCase();
    if (t.includes('US') || t.includes('DODD')) masterUsDoddFrankSet.add(c);
    else if (t.includes('EU') || t.includes('CAHRA')) masterEuCahraSet.add(c);
  });
  activeEuCahraSet = new Set(masterEuCahraSet);
  activeUsDoddFrankSet = new Set(masterUsDoddFrankSet);

  activeUserDefinedCahraMap.clear();
  cahraUserRecords.forEach(rec => {
    const c = String(rec.country || '').trim().toUpperCase();
    if (c) activeUserDefinedCahraMap.set(c, { id: rec.id, userId: rec.userId, remarks: rec.remarks || '-', updated: rec.updated || '' });
  });
  clearCahraCache();
}

const loadSavedCahraConfig = () => {
  cahraUserRecords = UserConfig.load('cahra');
  rebuildCahraAnalysisSets();
};

const saveUserCahraLocally = () => UserConfig.save(cahraUserRecords, 'cahra');

function processCahraCommonData(rows = []) {
  cahraCommonRecords = (Array.isArray(rows) ? rows : []).map(item => ({
    id: item.id ?? null,
    scope: 'common',
    type: normalizeCahraTypeLabel(item.type, 'common'),
    country: String(item.country || item.country_name || '').trim().toUpperCase(),
    remarks: cleanDisplayText(item.remarks),
    updated: item.updated || (item.updated_at ? formatKstTimestamp(item.updated_at) : ''),
    userId: String(item.userId || item.user_id || '').trim()
  })).filter(r => r.country);
  rebuildCahraAnalysisSets();
  updateCahraModalUI();
}

function processUserCahraData(items = []) {
  const defUid = (typeof getStoredUserProfile === 'function' ? getStoredUserProfile()?.userId : null) || 'User';
  cahraUserRecords = (Array.isArray(items) ? items : []).map(i => ({
    id: i.id ?? null,
    scope: 'company',
    type: 'User-defined',
    country: String(i.country || i.country_name || '').trim().toUpperCase(),
    remarks: cleanDisplayText(i.remarks),
    updated: i.updated || (i.updated_at ? formatKstTimestamp(i.updated_at) : ''),
    userId: String(i.userId || i.user_id || defUid).trim()
  })).filter(r => r.country);
  saveUserCahraLocally();
  rebuildCahraAnalysisSets();
  updateCahraModalUI();
}

function determineCahraClassification(countryName) {
  if (!countryName) return '-';
  const clean = String(countryName).trim().toUpperCase();
  if (!clean || clean === '-') return '-';
  if (cahraClassificationCache.has(clean)) return cahraClassificationCache.get(clean);

  let res = '-';
  if (activeUserDefinedCahraMap.has(clean)) {
    res = 'User-defined';
  } else {
    const isEu = activeEuCahraSet.has(clean), isUs = activeUsDoddFrankSet.has(clean);
    res = (isEu && isUs) ? 'EU & US' : (isEu ? 'EU CAHRA' : (isUs ? 'US Dodd-Frank' : '-'));
  }
  cahraClassificationCache.set(clean, res);
  return res;
}

const getCahraBadge = st => {
  if (!st || st === '-' || st === '(blank)') return '';
  return `<span class="text-body">${st}</span>`;
};

const getStatusBadge = st => {
  const s = String(st || '').trim();
  if (!s || s === '-') return '';
  if (s === 'Conformant') return `<span class="text-conformant-green">Conformant</span>`;
  return `<span class="text-body font-normal">${s}</span>`;
};

function updateCahraModalUI() {
  const isAdmin = isSmelterAdmin();
  const totalCount = isAdmin ? (cahraCommonRecords.length + cahraUserRecords.length) : cahraUserRecords.length;
  const badge = document.getElementById('settingsCahraCountBadge');
  if (badge) badge.textContent = totalCount;
  const uploadBtn = document.getElementById('btnCahraAdminUpload');
  if (uploadBtn) uploadBtn.style.display = (isAdmin && currentSettingsInnerTab === 'cahra') ? 'inline-flex' : 'none';
  renderCahraUnifiedTable();
}

async function syncAfterCahraMutation() {
  saveUserCahraLocally();
  rebuildCahraAnalysisSets();
  updateCahraModalUI();
  await updateSmelterSettingsCacheInDB();
  if (consolidatedDataStore.length) filterSmelterTableRows();
  if (smelterAnalysisRawRows.length) {
    smelterAnalysisRawRows.forEach(r => { r.cahra = determineCahraClassification(r.country); });
    filterSmelterAnalysisRows();
  }
}

// =========================================================================
// 2. SoCs (Smelters of Concern) DATA ENGINE
// =========================================================================
function rebuildSocsDerivedStores() {
  socMasterRows = socsCommonRecords.map(r => [
    r.cid, r.metal || '-', r.facilityName || '-', r.country || '-', r.remarks || '-'
  ]);

  activeUserDefinedSocsMap.clear();
  socsUserRecords.forEach(r => {
    const cid = String(r.cid || '').trim().toUpperCase();
    if (cid) activeUserDefinedSocsMap.set(cid, { id: r.id, userId: r.userId, remarks: r.remarks || '-', updated: r.updated || '' });
  });
}

const loadSavedUserSocsConfig = () => {
  socsUserRecords = UserConfig.load('socs');
  rebuildSocsDerivedStores();
};

const saveUserSocsLocally = () => UserConfig.save(socsUserRecords, 'socs');

function updateMergedSocsSet() {
  rebuildSocsDerivedStores();
  const masterIds = socsCommonRecords.map(r => r.cid).filter(Boolean);
  const userIds = Array.from(activeUserDefinedSocsMap.keys());
  activeSocsSet = new Set([...masterIds, ...userIds]);

  const badge = document.getElementById('settingsSocsCountBadge');
  if (badge) badge.textContent = isSmelterAdmin() ? (socsCommonRecords.length + socsUserRecords.length) : socsUserRecords.length;

  renderSocsUnifiedTable();

  if (consolidatedDataStore.length) {
    const idCol = getColIndex('cid');
    const mSet = new Set(masterIds);
    consolidatedDataStore.forEach(r => {
      const cid = String(r[idCol] || '').trim().toUpperCase();
      r._socs = mSet.has(cid) ? 'Y (Common)' : (activeUserDefinedSocsMap.has(cid) ? 'Y (User)' : '-');
    });
    renderSmelterCurrentPage();
  }

  if (smelterAnalysisRawRows.length) {
    const mSet = new Set(masterIds);
    const mRemarks = new Map(socsCommonRecords.map(r => [r.cid, r.remarks || '-']));
    smelterAnalysisRawRows.forEach(r => {
      if (mSet.has(r.smelterId)) {
        r.userSoc = 'Y (Common)'; r.remarks = mRemarks.get(r.smelterId) || '-';
      } else if (activeUserDefinedSocsMap.has(r.smelterId)) {
        r.userSoc = 'Y (User)'; r.remarks = activeUserDefinedSocsMap.get(r.smelterId)?.remarks || '-';
      } else {
        r.userSoc = '-'; r.remarks = '-';
      }
    });
    renderSmelterAnalysisKpiBar();
    filterSmelterAnalysisRows();
  }
}

function processSoCsData(headers = [], rows = [], records = null) {
  socMasterHeaders = (Array.isArray(headers) && headers.length) ? headers : ['CID', 'Metal', 'Name', 'Country', 'Remarks'];
  if (Array.isArray(records) && records.length) {
    socsCommonRecords = records.map(r => ({
      id: r.id ?? null,
      scope: 'common',
      cid: String(r.cid || '').trim().toUpperCase(),
      metal: cleanDisplayText(r.metal),
      facilityName: cleanDisplayText(r.facilityName || r.facility_name),
      country: cleanDisplayText(r.country),
      remarks: cleanDisplayText(r.remarks),
      updated: r.updated || (r.updated_at ? formatKstTimestamp(r.updated_at) : ''),
      userId: String(r.userId || r.user_id || '').trim()
    })).filter(r => r.cid);
  } else if (Array.isArray(rows)) {
    socsCommonRecords = rows.map(r => ({
      id: null,
      scope: 'common',
      cid: String(r[0] || '').trim().toUpperCase(),
      metal: cleanDisplayText(r[1]),
      facilityName: cleanDisplayText(r[2]),
      country: cleanDisplayText(r[3]),
      remarks: cleanDisplayText(r[4]),
      updated: '',
      userId: ''
    })).filter(r => r.cid);
  } else {
    socsCommonRecords = [];
  }
  updateMergedSocsSet();
}

function processUserSoCsData(items = []) {
  const defUid = (typeof getStoredUserProfile === 'function' ? getStoredUserProfile()?.userId : null) || 'User';
  socsUserRecords = (Array.isArray(items) ? items : []).map(i => ({
    id: i.id ?? null,
    scope: 'company',
    cid: String(i.cid || '').trim().toUpperCase(),
    metal: cleanDisplayText(i.metal),
    facilityName: cleanDisplayText(i.facilityName || i.facility_name),
    country: cleanDisplayText(i.country),
    remarks: cleanDisplayText(i.remarks),
    updated: i.updated || (i.updated_at ? formatKstTimestamp(i.updated_at) : ''),
    userId: String(i.userId || i.user_id || defUid).trim()
  })).filter(r => r.cid);
  saveUserSocsLocally();
  updateMergedSocsSet();
}

async function syncAfterSocsMutation() {
  saveUserSocsLocally();
  updateMergedSocsSet();
  await updateSmelterSettingsCacheInDB();
}

// =========================================================================
// 2-A. UNIFIED SETTINGS SUB-TAB (CAHRAs & SoCs) UI & FILTERS
// =========================================================================
const openManualModal = () => document.getElementById('manualModal')?.style.setProperty('display', 'flex');
const closeManualModal = () => document.getElementById('manualModal')?.style.setProperty('display', 'none');

function switchSettingsInnerTab(tab, btnElem) {
  currentSettingsInnerTab = tab === 'socs' ? 'socs' : 'cahra';
  document.querySelectorAll('#smelterSubPaneSettings .gadsl-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#smelterSubPaneSettings .gadsl-tab-pane').forEach(p => p.classList.remove('active'));

  const isCahra = currentSettingsInnerTab === 'cahra';
  (btnElem || document.getElementById(isCahra ? 'btnSettingsTabCahra' : 'btnSettingsTabSocs'))?.classList.add('active');
  document.getElementById(isCahra ? 'settingsInnerPaneCahra' : 'settingsInnerPaneSocs')?.classList.add('active');

  const uploadBtn = document.getElementById('btnCahraAdminUpload');
  if (uploadBtn) uploadBtn.style.display = (isCahra && isSmelterAdmin()) ? 'inline-flex' : 'none';

  renderCurrentSettingsTable();
}

function renderCurrentSettingsTable() {
  if (currentSettingsInnerTab === 'socs') renderSocsUnifiedTable();
  else renderCahraUnifiedTable();
}

function openCurrentSettingsAddModal() {
  if (currentSettingsInnerTab === 'socs') openSocsEditModal(null);
  else openCahraEditModal(null);
}

function resetCurrentSettingsFilters() {
  if (currentSettingsInnerTab === 'socs') {
    socsSettingsFilters = { cid: '', facilityName: '', country: '', remarks: '' };
    socsSettingsMultiFilters = { scope: new Set(), ddStatus: new Set(), metal: new Set() };
    ['socsCfgFilterCid', 'socsCfgFilterName', 'socsCfgFilterCountry', 'socsCfgFilterRemarks'].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = '';
    });
    ['scope', 'ddStatus', 'metal'].forEach(k => {
      const txt = document.getElementById(`socsCfgMsText_${k}`); if (txt) txt.textContent = 'All';
    });
    renderSocsUnifiedTable();
  } else {
    cahraSettingsFilters = { country: '', remarks: '' };
    cahraSettingsMultiFilters = { scope: new Set(), type: new Set() };
    ['cahraCfgFilterCountry', 'cahraCfgFilterRemarks'].forEach(id => {
      const el = document.getElementById(id); if (el) el.value = '';
    });
    ['scope', 'type'].forEach(k => {
      const txt = document.getElementById(`cahraCfgMsText_${k}`); if (txt) txt.textContent = 'All';
    });
    renderCahraUnifiedTable();
  }
}

function downloadCurrentSettingsExcel() {
  if (typeof XLSX === 'undefined') return alert('Excel export library is not loaded.');
  const now = new Date(), y = now.getFullYear(), m = String(now.getMonth() + 1).padStart(2, '0'), d = String(now.getDate()).padStart(2, '0');
  const wb = XLSX.utils.book_new();

  if (currentSettingsInnerTab === 'socs') {
    const rows = getUnifiedSocsRows();
    if (!rows.length) return alert('No records to export.');
    const headers = ['No.', 'Scope', 'CID', 'DD Status', 'Metal', 'Standard Facility Name', 'Country', 'Remarks', 'Updated (KST)'];
    const data = rows.map((r, i) => [i + 1, scopeDisplayLabel(r.scope), r.cid, r.ddStatus, r.metal, r.facilityName, r.country, r.remarks, r.updated]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...data]), 'SoCs');
    XLSX.writeFile(wb, `SoCs_List_${y}${m}${d}.xlsx`);
  } else {
    const rows = getUnifiedCahraRows();
    if (!rows.length) return alert('No records to export.');
    const headers = ['No.', 'Scope', 'Type', 'Country', 'Remarks', 'Updated (KST)'];
    const data = rows.map((r, i) => [i + 1, scopeDisplayLabel(r.scope), r.type, r.country, r.remarks, r.updated]);
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...data]), 'CAHRAs');
    XLSX.writeFile(wb, `CAHRA_List_${y}${m}${d}.xlsx`);
  }
}

function getUnifiedCahraRows() {
  const source = isSmelterAdmin() ? [...cahraCommonRecords, ...cahraUserRecords] : [...cahraUserRecords];
  return source.sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'common' ? -1 : 1;
    if (a.type !== b.type) return a.type.localeCompare(b.type);
    return a.country.localeCompare(b.country);
  });
}

function getUnifiedSocsRows() {
  const source = isSmelterAdmin() ? [...socsCommonRecords, ...socsUserRecords] : [...socsUserRecords];
  return source.map(r => {
    const info = findMasterFacilityByCid(r.cid);
    return {
      ...r,
      ddStatus: info?.ddStatus || '',
      metal: r.metal || info?.metal || '',
      facilityName: r.facilityName || info?.facilityName || '',
      country: r.country || info?.country || ''
    };
  }).sort((a, b) => {
    if (a.scope !== b.scope) return a.scope === 'common' ? -1 : 1;
    return a.cid.localeCompare(b.cid);
  });
}

function onCahraSettingsFilterChange(key, val) {
  cahraSettingsFilters[key] = String(val || '').trim().toLowerCase();
  renderCahraUnifiedTable();
}

function onSocsSettingsFilterChange(key, val) {
  socsSettingsFilters[key] = String(val || '').trim().toLowerCase();
  renderSocsUnifiedTable();
}

function toggleSettingsDropdown(target, key) {
  const prefix = target === 'socs' ? 'socsCfg' : 'cahraCfg';
  const dd = document.getElementById(`${prefix}MsDropdown_${key}`);
  const btn = document.getElementById(`${prefix}MsBtn_${key}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSettingsDropdown(target, key);
    const r = btn.getBoundingClientRect();
    const top = (r.bottom + 2 + 250 > window.innerHeight && r.top > 250) ? r.top - 252 : r.bottom + 2;
    const left = (r.left + 220 > window.innerWidth) ? Math.max(10, window.innerWidth - 230) : r.left;
    dd.style.top = `${top}px`;
    dd.style.left = `${left}px`;
    dd.classList.add('show');
  }
}

function populateSettingsDropdown(target, key) {
  const isSocs = target === 'socs';
  const prefix = isSocs ? 'socsCfg' : 'cahraCfg';
  const dd = document.getElementById(`${prefix}MsDropdown_${key}`);
  if (!dd) return;

  const allRows = isSocs ? getUnifiedSocsRows() : getUnifiedCahraRows();
  const multiMap = isSocs ? socsSettingsMultiFilters : cahraSettingsMultiFilters;
  const currentSet = multiMap[key] || new Set();

  const uniqueSet = new Set();
  let hasEmpty = false;
  allRows.forEach(r => {
    const val = key === 'scope' ? scopeDisplayLabel(r.scope) : cleanDisplayText(r[key]);
    if (!val) hasEmpty = true;
    else uniqueSet.add(val);
  });

  const unique = Array.from(uniqueSet).sort();
  if (hasEmpty) unique.unshift('(blank)');

  for (const v of Array.from(currentSet)) {
    if (v === '(blank)' && !hasEmpty) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`${prefix}MsText_${key}`);
  if (txt) txt.textContent = currentSet.size ? `${currentSet.size} selected` : 'All';

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="${prefix}ChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSettingsDropdown('${target}', '${key}', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(v => {
      const lbl = v === '(blank)' ? '<span style="color:#888;">(blank)</span>' : escapeSmelterHtml(v);
      const safeVal = v.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
      return `<label class="multiselect-item"><input type="checkbox" value="${escapeSmelterHtml(v)}" ${currentSet.has(v) ? 'checked' : ''} onchange="toggleSettingsDropdownItem('${target}', '${key}', '${safeVal}', this.checked)"> <span>${lbl}</span></label>`;
    }).join('');
}

function selectAllSettingsDropdown(target, key, chk) {
  const isSocs = target === 'socs';
  const prefix = isSocs ? 'socsCfg' : 'cahraCfg';
  const multiMap = isSocs ? socsSettingsMultiFilters : cahraSettingsMultiFilters;
  if (!multiMap[key]) multiMap[key] = new Set();
  multiMap[key].clear();
  document.querySelectorAll(`#${prefix}MsDropdown_${key} input[type="checkbox"]`).forEach(c => { if (c !== chk) c.checked = false; });
  const txt = document.getElementById(`${prefix}MsText_${key}`); if (txt) txt.textContent = 'All';
  renderCurrentSettingsTable();
}

function toggleSettingsDropdownItem(target, key, val, checked) {
  const isSocs = target === 'socs';
  const prefix = isSocs ? 'socsCfg' : 'cahraCfg';
  const multiMap = isSocs ? socsSettingsMultiFilters : cahraSettingsMultiFilters;
  if (!multiMap[key]) multiMap[key] = new Set();
  checked ? multiMap[key].add(val) : multiMap[key].delete(val);
  const all = document.getElementById(`${prefix}ChkAll_${key}`); if (all) all.checked = !multiMap[key].size;
  const txt = document.getElementById(`${prefix}MsText_${key}`); if (txt) txt.textContent = multiMap[key].size ? `${multiMap[key].size} selected` : 'All';
  renderCurrentSettingsTable();
}

function renderCahraUnifiedTable() {
  const tbody = document.getElementById('cahraUnifiedTableBody');
  if (!tbody) return;

  const isAdmin = isSmelterAdmin();
  const allRows = getUnifiedCahraRows();
  const filtered = allRows.filter(r => {
    const scopeLbl = scopeDisplayLabel(r.scope);
    if (cahraSettingsMultiFilters.scope.size && !cahraSettingsMultiFilters.scope.has(scopeLbl)) return false;
    if (cahraSettingsMultiFilters.type.size) {
      const t = r.type || '';
      if (!t && !cahraSettingsMultiFilters.type.has('(blank)')) return false;
      if (t && !cahraSettingsMultiFilters.type.has(t)) return false;
    }
    if (cahraSettingsFilters.country && !r.country.toLowerCase().includes(cahraSettingsFilters.country)) return false;
    if (cahraSettingsFilters.remarks && !r.remarks.toLowerCase().includes(cahraSettingsFilters.remarks)) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="7" class="empty-state-row text-sm">No CAHRA records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => {
    const canEdit = isAdmin || r.scope === 'company';
    const idArg = r.id !== null && r.id !== undefined ? `'${String(r.id).replace(/'/g, "\\'")}'` : 'null';
    const actionHtml = (canEdit && r.id !== null && r.id !== undefined)
      ? `<button type="button" class="btn-row-action btn-edit" onclick="openCahraEditModal(${idArg})" title="Edit">✏️</button>
         <button type="button" class="btn-row-action btn-del" onclick="deleteCahraRecord(${idArg})" title="Delete">🗑️</button>`
      : '';
    const escCountry = escapeSmelterHtml(r.country);
    const escRemarks = escapeSmelterHtml(r.remarks);
    const escUpdated = escapeSmelterHtml(r.updated);
    return `
      <tr>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${i + 1}</td>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${scopeDisplayLabel(r.scope)}</td>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${escapeSmelterHtml(r.type)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 6px;" title="${escCountry}">
          <span class="clickable-cid" onclick="copyTextToClipboard('${r.country.replace(/'/g, "\\'")}', this, event)" data-tooltip="Click to copy">${escCountry}</span>
        </td>
        <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 6px;" title="${escRemarks}">${escRemarks}</td>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${escUpdated}</td>
        <td class="data-cell text-center" style="padding:6px 4px; white-space:nowrap;">${actionHtml}</td>
      </tr>`;
  }).join('');
}

function renderSocsUnifiedTable() {
  const tbody = document.getElementById('socsUnifiedTableBody');
  if (!tbody) return;

  const isAdmin = isSmelterAdmin();
  const allRows = getUnifiedSocsRows();
  const filtered = allRows.filter(r => {
    const scopeLbl = scopeDisplayLabel(r.scope);
    if (socsSettingsMultiFilters.scope.size && !socsSettingsMultiFilters.scope.has(scopeLbl)) return false;
    if (socsSettingsMultiFilters.ddStatus.size) {
      const dd = r.ddStatus || '';
      if (!dd && !socsSettingsMultiFilters.ddStatus.has('(blank)')) return false;
      if (dd && !socsSettingsMultiFilters.ddStatus.has(dd)) return false;
    }
    if (socsSettingsMultiFilters.metal.size) {
      const m = r.metal || '';
      if (!m && !socsSettingsMultiFilters.metal.has('(blank)')) return false;
      if (m && !socsSettingsMultiFilters.metal.has(m)) return false;
    }
    if (socsSettingsFilters.cid && !r.cid.toLowerCase().includes(socsSettingsFilters.cid)) return false;
    if (socsSettingsFilters.facilityName && !r.facilityName.toLowerCase().includes(socsSettingsFilters.facilityName)) return false;
    if (socsSettingsFilters.country && !r.country.toLowerCase().includes(socsSettingsFilters.country)) return false;
    if (socsSettingsFilters.remarks && !r.remarks.toLowerCase().includes(socsSettingsFilters.remarks)) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="10" class="empty-state-row text-sm">No Smelters of Concern records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => {
    const canEdit = isAdmin || r.scope === 'company';
    const idArg = r.id !== null && r.id !== undefined ? `'${String(r.id).replace(/'/g, "\\'")}'` : 'null';
    const actionHtml = (canEdit && r.id !== null && r.id !== undefined)
      ? `<button type="button" class="btn-row-action btn-edit" onclick="openSocsEditModal(${idArg})" title="Edit">✏️</button>
         <button type="button" class="btn-row-action btn-del" onclick="deleteSocsRecord(${idArg})" title="Delete">🗑️</button>`
      : '';
    const escCid = escapeSmelterHtml(r.cid);
    const escDdStatus = escapeSmelterHtml(r.ddStatus);
    const escMetal = escapeSmelterHtml(r.metal);
    const escName = escapeSmelterHtml(r.facilityName);
    const escCountry = escapeSmelterHtml(r.country);
    const escRemarks = escapeSmelterHtml(r.remarks);
    const escUpdated = escapeSmelterHtml(r.updated);
    return `
      <tr>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${i + 1}</td>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${scopeDisplayLabel(r.scope)}</td>
        <td class="data-cell text-center font-mono text-sm" style="padding:6px 4px;">
          <span class="clickable-cid" onclick="copyTextToClipboard('${r.cid.replace(/'/g, "\\'")}', this, event)" data-tooltip="Click to copy">${escCid}</span>
        </td>
        <td class="data-cell text-center cell-ellipsis text-sm" style="padding:6px 4px;" title="${escDdStatus}">${escDdStatus}</td>
        <td class="data-cell text-center cell-ellipsis text-sm" style="padding:6px 4px;" title="${escMetal}">${escMetal}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 6px;" title="${escName}">${escName}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 6px;" title="${escCountry}">${escCountry}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 6px;" title="${escRemarks}">${escRemarks}</td>
        <td class="data-cell text-center text-sm" style="padding:6px 4px;">${escUpdated}</td>
        <td class="data-cell text-center" style="padding:6px 4px; white-space:nowrap;">${actionHtml}</td>
      </tr>`;
  }).join('');
}

// =========================================================================
// 2-B. CAHRA ADD / EDIT / DELETE MODAL HANDLERS
// =========================================================================
function onCahraModalScopeChange() {
  const scope = document.getElementById('cahraModalScope')?.value || 'company';
  const typeWrap = document.getElementById('cahraModalTypeWrap');
  if (typeWrap) typeWrap.style.display = scope === 'common' ? 'block' : 'none';
}

function openCahraEditModal(recordId = null) {
  const isAdmin = isSmelterAdmin();
  const isEdit = recordId !== null && recordId !== undefined && recordId !== '';
  const all = [...cahraCommonRecords, ...cahraUserRecords];
  const rec = isEdit ? all.find(r => String(r.id) === String(recordId)) : null;

  if (isEdit && !rec) return;
  if (isEdit && rec.scope === 'common' && !isAdmin) return alert('Admin permission required.');

  document.getElementById('cahraModalId').value = isEdit ? String(rec.id) : '';
  document.getElementById('cahraModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('cahraEditModalTitle').textContent = isEdit ? '✏️ Edit CAHRA Country' : '🌍 Add CAHRA Country';
  const badge = document.getElementById('cahraEditModalBadge');
  if (badge) badge.style.display = isAdmin ? 'inline-flex' : 'none';

  const adminRow = document.getElementById('cahraModalAdminRow');
  const scopeSel = document.getElementById('cahraModalScope');
  const typeSel = document.getElementById('cahraModalType');
  const countryInp = document.getElementById('cahraModalCountry');
  const remInp = document.getElementById('cahraModalRemarks');
  const tip = document.getElementById('cahraModalPasteTip');
  const errEl = document.getElementById('cahraModalErrorMsg');

  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }

  if (isAdmin) {
    if (adminRow) adminRow.style.display = 'grid';
    if (scopeSel) {
      scopeSel.value = isEdit ? rec.scope : 'common';
      scopeSel.disabled = isEdit;
    }
    if (typeSel) {
      typeSel.value = (isEdit && rec.scope === 'common') ? rec.type : 'EU CAHRA';
    }
    onCahraModalScopeChange();
  } else {
    if (adminRow) adminRow.style.display = 'none';
    if (scopeSel) { scopeSel.value = 'company'; scopeSel.disabled = true; }
  }

  if (countryInp) {
    countryInp.value = isEdit ? rec.country : '';
    countryInp.rows = isEdit ? 1 : 3;
  }
  if (remInp) remInp.value = isEdit ? rec.remarks : '';
  if (tip) tip.style.display = isEdit ? 'none' : 'block';

  document.getElementById('cahraEditModal')?.style.setProperty('display', 'flex');
  countryInp?.focus();
}

function closeCahraEditModal() {
  document.getElementById('cahraEditModal')?.style.setProperty('display', 'none');
}

async function saveCahraRecord() {
  const sb = getSmelterSupabase();
  if (!sb) return alert('Supabase client is not initialized.');

  const mode = document.getElementById('cahraModalMode')?.value || 'add';
  const recordId = document.getElementById('cahraModalId')?.value || '';
  const isAdmin = isSmelterAdmin();
  const scope = isAdmin ? (document.getElementById('cahraModalScope')?.value || 'company') : 'company';
  const type = scope === 'common' ? (document.getElementById('cahraModalType')?.value || 'EU CAHRA') : 'User-defined';
  const rawCountry = document.getElementById('cahraModalCountry')?.value || '';
  const rawRemarks = document.getElementById('cahraModalRemarks')?.value.trim() || '';
  const errEl = document.getElementById('cahraModalErrorMsg');
  const saveBtn = document.getElementById('btnCahraModalSave');

  const showErr = msg => {
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
  };

  if (!rawCountry.trim()) return showErr('Please enter at least one country name.');

  const { companyId, companyName, userId } = await getSmelterCompanyContext();
  if (scope === 'company' && !companyId) return showErr('Missing company_id for User-Defined record.');

  const nowIso = new Date().toISOString();
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    if (mode === 'edit' && recordId) {
      const country = rawCountry.split(/[\r\n\t]+/)[0].trim().toUpperCase();
      if (!country) return showErr('Invalid country name.');

      const updatePayload = {
        country_name: country,
        remarks: rawRemarks || null,
        user_id: userId,
        updated_at: nowIso
      };
      if (scope === 'common') updatePayload.type = type;
      else updatePayload.company_name = companyName || null;

      const { data, error } = await sb
        .from('ws_smelter_cahra')
        .update(updatePayload)
        .eq('id', recordId)
        .select('id, scope, type, company_id, user_id, country_name, remarks, updated_at')
        .single();
      if (error) throw error;

      const list = scope === 'common' ? cahraCommonRecords : cahraUserRecords;
      const idx = list.findIndex(r => String(r.id) === String(recordId));
      const updatedRec = {
        id: data.id,
        scope: data.scope,
        type: normalizeCahraTypeLabel(data.type, data.scope),
        country: String(data.country_name || '').trim().toUpperCase(),
        remarks: cleanDisplayText(data.remarks),
        updated: formatKstTimestamp(data.updated_at),
        userId: String(data.user_id || userId).trim()
      };
      if (idx >= 0) list[idx] = updatedRec;
      else list.push(updatedRec);
    } else {
      const parsed = [];
      const seen = new Set();
      rawCountry.split(/[\r\n]+/).forEach(line => {
        if (!line.trim()) return;
        const parts = line.split('\t');
        const c = String(parts[0] || '').trim().toUpperCase();
        if (!c || seen.has(c)) return;
        seen.add(c);
        const rem = parts[1] !== undefined && parts[1].trim() ? parts[1].trim() : rawRemarks;
        parsed.push({ country: c, remarks: rem || null });
      });
      if (!parsed.length) return showErr('No valid country names found.');

      const targetList = scope === 'common' ? cahraCommonRecords : cahraUserRecords;
      const toInsert = [];
      const toUpdate = [];

      parsed.forEach(item => {
        const existing = targetList.find(r =>
          r.country === item.country && (scope === 'company' || r.type === type)
        );
        if (existing && existing.id !== null && existing.id !== undefined) {
          toUpdate.push({ id: existing.id, remarks: item.remarks });
        } else {
          toInsert.push({
            scope,
            type,
            company_id: scope === 'company' ? companyId : null,
            company_name: scope === 'company' ? (companyName || null) : null,
            user_id: userId,
            country_name: item.country,
            remarks: item.remarks,
            updated_at: nowIso
          });
        }
      });

      if (toInsert.length) {
        const { data, error } = await sb
          .from('ws_smelter_cahra')
          .insert(toInsert)
          .select('id, scope, type, company_id, user_id, country_name, remarks, updated_at');
        if (error) throw error;
        (data || []).forEach(d => {
          targetList.push({
            id: d.id,
            scope: d.scope,
            type: normalizeCahraTypeLabel(d.type, d.scope),
            country: String(d.country_name || '').trim().toUpperCase(),
            remarks: cleanDisplayText(d.remarks),
            updated: formatKstTimestamp(d.updated_at),
            userId: String(d.user_id || userId).trim()
          });
        });
      }

      for (const upd of toUpdate) {
        const { data, error } = await sb
          .from('ws_smelter_cahra')
          .update({ remarks: upd.remarks, user_id: userId, updated_at: nowIso })
          .eq('id', upd.id)
          .select('id, scope, type, company_id, user_id, country_name, remarks, updated_at')
          .single();
        if (error) throw error;
        const idx = targetList.findIndex(r => String(r.id) === String(upd.id));
        if (idx >= 0) {
          targetList[idx].remarks = cleanDisplayText(data.remarks);
          targetList[idx].updated = formatKstTimestamp(data.updated_at);
          targetList[idx].userId = String(data.user_id || userId).trim();
        }
      }
    }

    await syncAfterCahraMutation();
    closeCahraEditModal();
  } catch (e) {
    console.error('saveCahraRecord error:', e);
    showErr(e?.message || 'Failed to save record.');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Save'; }
  }
}

async function deleteCahraRecord(recordId) {
  const sb = getSmelterSupabase();
  if (!sb || recordId === null || recordId === undefined) return;

  const all = [...cahraCommonRecords, ...cahraUserRecords];
  const rec = all.find(r => String(r.id) === String(recordId));
  if (!rec) return;
  if (rec.scope === 'common' && !isSmelterAdmin()) return alert('Admin permission required.');

  if (!confirm(`Delete [${scopeDisplayLabel(rec.scope)} / ${rec.type}] ${rec.country}?`)) return;

  try {
    const { error } = await sb.from('ws_smelter_cahra').delete().eq('id', recordId);
    if (error) throw error;

    if (rec.scope === 'common') cahraCommonRecords = cahraCommonRecords.filter(r => String(r.id) !== String(recordId));
    else cahraUserRecords = cahraUserRecords.filter(r => String(r.id) !== String(recordId));

    await syncAfterCahraMutation();
  } catch (e) {
    console.error('deleteCahraRecord error:', e);
    alert(e?.message || 'Failed to delete record.');
  }
}

let parsedCahraUploadPayload = null;

function openCahraUploadModal() {
  if (!isSmelterAdmin()) return alert('Admin permission required.');
  parsedCahraUploadPayload = null;
  const inp = document.getElementById('cahraExcelFileInput');
  if (inp) inp.value = '';
  const titleEl = document.getElementById('cahraDropZoneTitle');
  if (titleEl) titleEl.innerHTML = 'Drag &amp; drop <code>CAHRA_List_*.xlsx</code> here';
  const subEl = document.getElementById('cahraDropZoneSub');
  if (subEl) subEl.textContent = 'or click to browse file (uses the exact format exported by Download)';
  const sumBox = document.getElementById('cahraUploadSummaryBox');
  if (sumBox) { sumBox.innerHTML = ''; sumBox.style.display = 'none'; }
  const statBox = document.getElementById('cahraUploadStatusBox');
  if (statBox) { statBox.innerHTML = ''; statBox.style.display = 'none'; }
  const subBtn = document.getElementById('btnCahraUploadSubmit');
  if (subBtn) { subBtn.style.display = 'none'; subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  document.getElementById('cahraUploadModal')?.style.setProperty('display', 'flex');
}

function closeCahraUploadModal() {
  parsedCahraUploadPayload = null;
  document.getElementById('cahraUploadModal')?.style.setProperty('display', 'none');
}

function handleCahraDragOver(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('cahraDropZone')?.classList.add('drag-over');
}

function handleCahraDragLeave(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('cahraDropZone')?.classList.remove('drag-over');
}

function handleCahraDrop(e) {
  e.preventDefault();
  e.stopPropagation();
  document.getElementById('cahraDropZone')?.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (file) parseCahraUploadFile(file);
}

function handleCahraExcelFileInput(e) {
  const file = e.target?.files?.[0];
  if (file) parseCahraUploadFile(file);
}

function parseCahraUploadFile(file) {
  const sumBox = document.getElementById('cahraUploadSummaryBox');
  const statBox = document.getElementById('cahraUploadStatusBox');
  const subBtn = document.getElementById('btnCahraUploadSubmit');
  parsedCahraUploadPayload = null;
  if (subBtn) subBtn.style.display = 'none';
  if (statBox) statBox.style.display = 'none';

  const showParseErr = msg => {
    if (sumBox) {
      sumBox.style.display = 'block';
      sumBox.innerHTML = `<span style="color:#dc2626; font-weight:600;">⚠️ ${escapeSmelterHtml(msg)}</span>`;
    }
  };

  if (typeof XLSX === 'undefined') return showParseErr('Excel parser library is not loaded.');
  if (!/\.xlsx$/i.test(file.name)) return showParseErr('Please upload a valid .xlsx file.');

  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const sheetName = wb.SheetNames.includes('CAHRAs') ? 'CAHRAs' : wb.SheetNames[0];
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
      if (!aoa.length) return showParseErr('The uploaded sheet is empty.');

      let headerRowIdx = -1;
      let colMap = { scope: -1, type: -1, country: -1, remarks: -1 };
      for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        const norm = aoa[i].map(c => String(c || '').trim().toLowerCase());
        const cIdx = norm.findIndex(h => h === 'country' || h === 'country name' || h === 'country_name');
        if (cIdx !== -1) {
          headerRowIdx = i;
          colMap.country = cIdx;
          colMap.scope = norm.findIndex(h => h === 'scope');
          colMap.type = norm.findIndex(h => h === 'type');
          colMap.remarks = norm.findIndex(h => h === 'remarks');
          break;
        }
      }
      if (headerRowIdx === -1) return showParseErr('Header row with "Country" column was not found.');

      const commonItems = [];
      const companyItems = [];
      const seenKeys = new Set();
      let duplicateCount = 0;

      for (let r = headerRowIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row || !row.length) continue;
        const country = String(row[colMap.country] || '').trim().toUpperCase();
        if (!country) continue;

        const rawScope = colMap.scope >= 0 ? String(row[colMap.scope] || '').trim().toLowerCase() : 'common';
        const scope = (rawScope.includes('user') || rawScope === 'company') ? 'company' : 'common';
        const rawType = colMap.type >= 0 ? String(row[colMap.type] || '').trim() : '';
        const type = normalizeCahraTypeLabel(rawType, scope);
        const remarks = colMap.remarks >= 0 ? cleanDisplayText(row[colMap.remarks]) : '';

        const dedupKey = `${scope}|${type}|${country}`;
        if (seenKeys.has(dedupKey)) {
          duplicateCount++;
          continue;
        }
        seenKeys.add(dedupKey);

        const rec = { scope, type, country, remarks: remarks || null };
        if (scope === 'common') commonItems.push(rec);
        else companyItems.push(rec);
      }

      if (!commonItems.length && !companyItems.length) {
        return showParseErr('No valid CAHRA rows found in the uploaded file.');
      }

      parsedCahraUploadPayload = { commonItems, companyItems };

      const titleEl = document.getElementById('cahraDropZoneTitle');
      if (titleEl) titleEl.innerHTML = `📄 <strong>${escapeSmelterHtml(file.name)}</strong>`;
      const subEl = document.getElementById('cahraDropZoneSub');
      if (subEl) subEl.textContent = `Sheet: "${sheetName}" — Ready to refresh`;

      const euCnt = commonItems.filter(i => i.type === 'EU CAHRA').length;
      const usCnt = commonItems.filter(i => i.type === 'US Dodd-Frank').length;
      const lines = [];
      if (commonItems.length) {
        lines.push(`• <strong>Common (Master):</strong> Replace ${cahraCommonRecords.length} existing → <strong>${commonItems.length}</strong> new (EU CAHRA: ${euCnt}, US Dodd-Frank: ${usCnt})`);
      }
      if (companyItems.length) {
        lines.push(`• <strong>User-Defined:</strong> Replace ${cahraUserRecords.length} existing → <strong>${companyItems.length}</strong> new`);
      }
      if (duplicateCount > 0) {
        lines.push(`• <span style="color:#64748b;">Skipped ${duplicateCount} duplicate row(s) in file</span>`);
      }

      if (sumBox) {
        sumBox.style.display = 'block';
        sumBox.innerHTML = `<div style="font-weight:600; margin-bottom:4px;">Preview Summary</div>${lines.join('<br>')}`;
      }
      if (subBtn) subBtn.style.display = 'inline-flex';
    } catch (err) {
      console.error('parseCahraUploadFile error:', err);
      showParseErr(err?.message || 'Failed to parse Excel file.');
    }
  };
  reader.readAsArrayBuffer(file);
}

async function submitCahraParsedUpload() {
  if (!isSmelterAdmin() || !parsedCahraUploadPayload) return;
  const sb = getSmelterSupabase();
  if (!sb) return alert('Supabase client is not initialized.');

  const { commonItems, companyItems } = parsedCahraUploadPayload;
  const { companyId, companyName, userId } = await getSmelterCompanyContext();
  if (companyItems.length && !companyId) {
    return alert('Missing company_id for User-Defined records.');
  }

  const subBtn = document.getElementById('btnCahraUploadSubmit');
  const statBox = document.getElementById('cahraUploadStatusBox');
  if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Refreshing...'; }
  if (statBox) {
    statBox.style.display = 'block';
    statBox.innerHTML = 'Synchronizing records with database...';
  }

  const nowIso = new Date().toISOString();

  try {
    if (commonItems.length) {
      const { error: delErr } = await sb.from('ws_smelter_cahra').delete().eq('scope', 'common');
      if (delErr) throw delErr;

      const insertRows = commonItems.map(i => ({
        scope: 'common',
        type: i.type,
        company_id: null,
        company_name: null,
        user_id: userId,
        country_name: i.country,
        remarks: i.remarks,
        updated_at: nowIso
      }));
      const { data, error: insErr } = await sb
        .from('ws_smelter_cahra')
        .insert(insertRows)
        .select('id, scope, type, company_id, user_id, country_name, remarks, updated_at');
      if (insErr) throw insErr;

      cahraCommonRecords = (data || []).map(d => ({
        id: d.id,
        scope: 'common',
        type: normalizeCahraTypeLabel(d.type, 'common'),
        country: String(d.country_name || '').trim().toUpperCase(),
        remarks: cleanDisplayText(d.remarks),
        updated: formatKstTimestamp(d.updated_at),
        userId: String(d.user_id || userId).trim()
      }));
    }

    if (companyItems.length) {
      const { error: delErr } = await sb
        .from('ws_smelter_cahra')
        .delete()
        .eq('scope', 'company')
        .eq('company_id', companyId);
      if (delErr) throw delErr;

      const insertRows = companyItems.map(i => ({
        scope: 'company',
        type: 'User-defined',
        company_id: companyId,
        company_name: companyName || null,
        user_id: userId,
        country_name: i.country,
        remarks: i.remarks,
        updated_at: nowIso
      }));
      const { data, error: insErr } = await sb
        .from('ws_smelter_cahra')
        .insert(insertRows)
        .select('id, scope, type, company_id, user_id, country_name, remarks, updated_at');
      if (insErr) throw insErr;

      cahraUserRecords = (data || []).map(d => ({
        id: d.id,
        scope: 'company',
        type: 'User-defined',
        country: String(d.country_name || '').trim().toUpperCase(),
        remarks: cleanDisplayText(d.remarks),
        updated: formatKstTimestamp(d.updated_at),
        userId: String(d.user_id || userId).trim()
      }));
    }

    await syncAfterCahraMutation();
    closeCahraUploadModal();
  } catch (e) {
    console.error('submitCahraParsedUpload error:', e);
    if (statBox) {
      statBox.style.display = 'block';
      statBox.innerHTML = `<span style="color:#dc2626; font-weight:600;">❌ ${escapeSmelterHtml(e?.message || 'Upload failed.')}</span>`;
    }
    if (subBtn) { subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  }
}

// =========================================================================
// 2-C. SoCs ADD / EDIT / DELETE MODAL HANDLERS
// =========================================================================
function openSocsEditModal(recordId = null) {
  const isAdmin = isSmelterAdmin();
  const isEdit = recordId !== null && recordId !== undefined && recordId !== '';
  const all = [...socsCommonRecords, ...socsUserRecords];
  const rec = isEdit ? all.find(r => String(r.id) === String(recordId)) : null;

  if (isEdit && !rec) return;
  if (isEdit && rec.scope === 'common' && !isAdmin) return alert('Admin permission required.');

  document.getElementById('socsModalId').value = isEdit ? String(rec.id) : '';
  document.getElementById('socsModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('socsEditModalTitle').textContent = isEdit ? '✏️ Edit Smelter of Concern (SoC)' : '📋 Add Smelter of Concern (SoC)';
  const badge = document.getElementById('socsEditModalBadge');
  if (badge) badge.style.display = isAdmin ? 'inline-flex' : 'none';

  const scopeWrap = document.getElementById('socsModalScopeWrap');
  const scopeSel = document.getElementById('socsModalScope');
  const cidInp = document.getElementById('socsModalCid');
  const remInp = document.getElementById('socsModalRemarks');
  const tip = document.getElementById('socsModalPasteTip');
  const errEl = document.getElementById('socsModalErrorMsg');

  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }

  if (isAdmin) {
    if (scopeWrap) scopeWrap.style.display = 'block';
    if (scopeSel) {
      scopeSel.value = isEdit ? rec.scope : 'common';
      scopeSel.disabled = isEdit;
    }
  } else {
    if (scopeWrap) scopeWrap.style.display = 'none';
    if (scopeSel) { scopeSel.value = 'company'; scopeSel.disabled = true; }
  }

  if (cidInp) {
    cidInp.value = isEdit ? rec.cid : '';
    cidInp.rows = isEdit ? 1 : 3;
  }
  if (remInp) remInp.value = isEdit ? rec.remarks : '';
  if (tip) tip.style.display = isEdit ? 'none' : 'block';

  document.getElementById('socsEditModal')?.style.setProperty('display', 'flex');
  cidInp?.focus();
}

function closeSocsEditModal() {
  document.getElementById('socsEditModal')?.style.setProperty('display', 'none');
}

async function saveSocsRecord() {
  const sb = getSmelterSupabase();
  if (!sb) return alert('Supabase client is not initialized.');

  const mode = document.getElementById('socsModalMode')?.value || 'add';
  const recordId = document.getElementById('socsModalId')?.value || '';
  const isAdmin = isSmelterAdmin();
  const scope = isAdmin ? (document.getElementById('socsModalScope')?.value || 'company') : 'company';
  const rawCid = document.getElementById('socsModalCid')?.value || '';
  const rawRemarks = document.getElementById('socsModalRemarks')?.value.trim() || '';
  const errEl = document.getElementById('socsModalErrorMsg');
  const saveBtn = document.getElementById('btnSocsModalSave');

  const showErr = msg => {
    if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; }
  };

  if (!rawCid.trim()) return showErr('Please enter at least one CID.');

  const { companyId, companyName, userId } = await getSmelterCompanyContext();
  if (scope === 'company' && !companyId) return showErr('Missing company_id for User-Defined record.');

  const nowIso = new Date().toISOString();
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    if (mode === 'edit' && recordId) {
      const cid = rawCid.split(/[\r\n\t]+/)[0].trim().toUpperCase();
      if (!cid) return showErr('Invalid CID.');

      const masterInfo = findMasterFacilityByCid(cid);
      const updatePayload = {
        cid,
        metal: masterInfo?.metal || null,
        facility_name: masterInfo?.facilityName || null,
        country: masterInfo?.country || null,
        remarks: rawRemarks || null,
        user_id: userId,
        updated_at: nowIso
      };
      if (scope === 'company') updatePayload.company_name = companyName || null;

      const { data, error } = await sb
        .from('ws_smelter_socs')
        .update(updatePayload)
        .eq('id', recordId)
        .select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at')
        .single();
      if (error) throw error;

      const list = scope === 'common' ? socsCommonRecords : socsUserRecords;
      const idx = list.findIndex(r => String(r.id) === String(recordId));
      const updatedRec = {
        id: data.id,
        scope: data.scope,
        cid: String(data.cid || '').trim().toUpperCase(),
        metal: cleanDisplayText(data.metal),
        facilityName: cleanDisplayText(data.facility_name),
        country: cleanDisplayText(data.country),
        remarks: cleanDisplayText(data.remarks),
        updated: formatKstTimestamp(data.updated_at),
        userId: String(data.user_id || userId).trim()
      };
      if (idx >= 0) list[idx] = updatedRec;
      else list.push(updatedRec);
    } else {
      const parsed = [];
      const seen = new Set();
      rawCid.split(/[\r\n]+/).forEach(line => {
        if (!line.trim()) return;
        const parts = line.split('\t');
        const cid = String(parts[0] || '').trim().toUpperCase();
        if (!cid || seen.has(cid)) return;
        seen.add(cid);
        const rem = parts[1] !== undefined && parts[1].trim() ? parts[1].trim() : rawRemarks;
        parsed.push({ cid, remarks: rem || null });
      });
      if (!parsed.length) return showErr('No valid CIDs found.');

      const commonCidSet = new Set(socsCommonRecords.map(r => r.cid));
      const targetList = scope === 'common' ? socsCommonRecords : socsUserRecords;
      const toInsert = [];
      const toUpdate = [];
      let skipped = 0;

      parsed.forEach(item => {
        if (scope === 'company' && commonCidSet.has(item.cid)) {
          skipped++;
          return;
        }
        const existing = targetList.find(r => r.cid === item.cid);
        const masterInfo = findMasterFacilityByCid(item.cid);
        if (existing && existing.id !== null && existing.id !== undefined) {
          toUpdate.push({
            id: existing.id,
            metal: masterInfo?.metal || existing.metal || null,
            facility_name: masterInfo?.facilityName || existing.facilityName || null,
            country: masterInfo?.country || existing.country || null,
            remarks: item.remarks
          });
        } else {
          toInsert.push({
            scope,
            company_id: scope === 'company' ? companyId : null,
            company_name: scope === 'company' ? (companyName || null) : null,
            user_id: userId,
            cid: item.cid,
            metal: masterInfo?.metal || null,
            facility_name: masterInfo?.facilityName || null,
            country: masterInfo?.country || null,
            remarks: item.remarks,
            updated_at: nowIso
          });
        }
      });

      if (!toInsert.length && !toUpdate.length && skipped > 0) {
        return showErr(`Skipped ${skipped} CID(s): already registered in Common (Master) list.`);
      }

      if (toInsert.length) {
        const { data, error } = await sb
          .from('ws_smelter_socs')
          .insert(toInsert)
          .select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at');
        if (error) throw error;
        (data || []).forEach(d => {
          targetList.push({
            id: d.id,
            scope: d.scope,
            cid: String(d.cid || '').trim().toUpperCase(),
            metal: cleanDisplayText(d.metal),
            facilityName: cleanDisplayText(d.facility_name),
            country: cleanDisplayText(d.country),
            remarks: cleanDisplayText(d.remarks),
            updated: formatKstTimestamp(d.updated_at),
            userId: String(d.user_id || userId).trim()
          });
        });
      }

      for (const upd of toUpdate) {
        const { data, error } = await sb
          .from('ws_smelter_socs')
          .update({
            metal: upd.metal,
            facility_name: upd.facility_name,
            country: upd.country,
            remarks: upd.remarks,
            user_id: userId,
            updated_at: nowIso
          })
          .eq('id', upd.id)
          .select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at')
          .single();
        if (error) throw error;
        const idx = targetList.findIndex(r => String(r.id) === String(upd.id));
        if (idx >= 0) {
          targetList[idx].metal = cleanDisplayText(data.metal);
          targetList[idx].facilityName = cleanDisplayText(data.facility_name);
          targetList[idx].country = cleanDisplayText(data.country);
          targetList[idx].remarks = cleanDisplayText(data.remarks);
          targetList[idx].updated = formatKstTimestamp(data.updated_at);
          targetList[idx].userId = String(data.user_id || userId).trim();
        }
      }
    }

    await syncAfterSocsMutation();
    closeSocsEditModal();
  } catch (e) {
    console.error('saveSocsRecord error:', e);
    showErr(e?.message || 'Failed to save record.');
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Save'; }
  }
}

async function deleteSocsRecord(recordId) {
  const sb = getSmelterSupabase();
  if (!sb || recordId === null || recordId === undefined) return;

  const all = [...socsCommonRecords, ...socsUserRecords];
  const rec = all.find(r => String(r.id) === String(recordId));
  if (!rec) return;
  if (rec.scope === 'common' && !isSmelterAdmin()) return alert('Admin permission required.');

  if (!confirm(`Delete [${scopeDisplayLabel(rec.scope)}] ${rec.cid}?`)) return;

  try {
    const { error } = await sb.from('ws_smelter_socs').delete().eq('id', recordId);
    if (error) throw error;

    if (rec.scope === 'common') socsCommonRecords = socsCommonRecords.filter(r => String(r.id) !== String(recordId));
    else socsUserRecords = socsUserRecords.filter(r => String(r.id) !== String(recordId));

    await syncAfterSocsMutation();
  } catch (e) {
    console.error('deleteSocsRecord error:', e);
    alert(e?.message || 'Failed to delete record.');
  }
}

// =========================================================================
// 3. USEFUL LINKS, NORMALIZERS & UI HELPERS
// =========================================================================
const SMELTER_USEFUL_LINKS = [
  { no: 1, title: 'CMRT', subTitle: 'Conflict Minerals Reporting Template', desc: 'Industry-standard reporting template for supply chain due diligence on Tantalum, Tin, Tungsten, and Gold (3TG).', url: 'https://www.responsiblemineralsinitiative.org/conflict-minerals-reporting-template/' },
  { no: 2, title: 'EMRT', subTitle: 'Extended Minerals Reporting Template', desc: 'Industry-standard reporting template for supply chain due diligence on Cobalt, Mica, Copper, Lithium, Nickel and Natural Graphite.', url: 'https://www.responsiblemineralsinitiative.org/extended-minerals-reporting-template/' },
  { no: 3, title: 'AMRT', subTitle: 'Additional Minerals Reporting Template', desc: 'Reporting template for minerals not covered by CMRT or EMRT.', url: 'https://www.responsiblemineralsinitiative.org/additional-minerals-reporting-template/' },
  { no: 4, title: 'Smelter Reference Lists', subTitle: 'Master Facilities & Revision History', desc: 'Complete lists of Standard Smelters across CMRT, EMRT and AMRT, including delisted entities.', url: 'https://www.responsiblemineralsinitiative.org/facilities-lists/smelter-reference-lists/' },
  { no: 5, title: 'Eligible Facilities List', subTitle: 'Active & Participating Entities', desc: 'Facilities eligible for RMAP assessment, actively participating, or under evaluation across covered minerals.', url: 'https://www.responsiblemineralsinitiative.org/facilities-lists/eligible-facilities-list/' },
  { no: 6, title: 'Public Facilities List', subTitle: 'Mine, Upstream, Pinch Point & Downstream', desc: 'Consolidated multi-tier facility list provided by RMI, including full supply chain tiers and RMAP assessment audit progress.', url: 'https://www.responsiblemineralsinitiative.org/facilities-lists/public-facilities-list/' },
  { no: 7, title: 'EU CAHRA List', subTitle: 'Regulation (EU) 2017/821', desc: 'Indicative, non-exhaustive list of Conflict-Affected and High-Risk Areas (CAHRAs) maintained under the EU Conflict Minerals Regulation.', url: 'https://www.cahraslist.net/cahras' },
  { no: 8, title: 'US Dodd-Frank Act Section 1502', subTitle: 'SEC Conflict Minerals Final Rule', desc: 'U.S. Securities and Exchange Commission (SEC) Final Rule on Conflict Minerals covering Covered Countries (DRC and adjoining countries).', url: 'https://www.sec.gov/files/rules/final/2012/34-67716.pdf' }
];

function renderSmelterUsefulLinks() {
  const tbody = document.getElementById('smelterUsefulLinksBody');
  if (!tbody) return;
  tbody.innerHTML = SMELTER_USEFUL_LINKS.map(item => `
    <tr>
      <td class="data-cell text-center font-semibold text-muted" style="padding:12px 4px; font-size:0.85rem;">${item.no}</td>
      <td class="data-cell" style="padding:12px 10px;">
        <strong class="text-main" style="font-size:0.9rem;">${item.title}</strong><br>
        <span class="text-muted text-xs">${item.subTitle}</span>
      </td>
      <td class="data-cell text-body text-sm" style="padding:12px 10px; line-height:1.6; white-space:normal !important; word-break:keep-all;">${item.desc}</td>
      <td class="data-cell text-center" style="padding:12px 4px;">
        <a href="${item.url}" target="_blank" rel="noopener noreferrer" class="link-anchor-btn">View Resource ↗</a>
      </td>
    </tr>`).join('');
}

function toggleSmelterSummarySection() {
  toggleSmelterAuditSection();
  toggleSmelterLevelMetalSection();
}

function toggleSmelterAuditSection() {
  const body = document.getElementById('smelterAuditSummaryBody');
  const icon = document.getElementById('smelterAuditToggleIcon');
  if (!body) return;
  const isCol = body.style.display === 'none';
  body.style.display = isCol ? 'block' : 'none';
  if (icon) icon.textContent = isCol ? '▲' : '▼';
}

function toggleSmelterLevelMetalSection() {
  const body = document.getElementById('smelterLevelMetalSummaryBody');
  const icon = document.getElementById('smelterLevelMetalToggleIcon');
  if (!body) return;
  const isCol = body.style.display === 'none';
  body.style.display = isCol ? 'flex' : 'none';
  if (icon) icon.textContent = isCol ? '▲' : '▼';
}

function switchSmelterSubTab(tab, btnElem) {
  document.querySelectorAll('#viewSmelter .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewSmelter .smelter-sub-pane').forEach(p => p.classList.remove('active'));

  const cap = tab.charAt(0).toUpperCase() + tab.slice(1);
  (btnElem || document.getElementById(`btnSmelterTab${cap}`))?.classList.add('active');
  document.getElementById(`smelterSubPane${cap}`)?.classList.add('active');

  if (tab === 'analysis') document.getElementById('smelterAnalysisInput')?.focus();
  else if (tab === 'settings') renderCurrentSettingsTable();
  else if (tab === 'links') renderSmelterUsefulLinks();
}

function normalizeCellValue(colIdx, val) {
  const s = String(val || '').trim();
  if (!s || s === '-') return '';
  const lower = s.toLowerCase();
  if (lower === 'in operation') return 'In Operation';
  if (lower === 'pinch point') return 'Pinch Point';
  if (lower === 'downstream') return 'Downstream';
  if (lower === 'upstream') return 'Upstream';
  if (lower === 'mine') return 'Mine';
  return s;
}

const normalizeRmapStatus = s => {
  const str = String(s || '').trim();
  if (!str || str === '-' || /^standard$|^identified$/i.test(str)) return 'Identified';
  if (/conform/i.test(str)) return 'Conformant';
  if (/active|participat/i.test(str)) return 'Active';
  if (/remove/i.test(str)) return 'Removed';
  return str;
};

// =========================================================================
// 4. STORAGE & INDEXEDDB OPERATIONS
// =========================================================================
function openSmelterDB() {
  return new Promise(res => {
    try {
      const req = indexedDB.open(SMELTER_DB_NAME, 3);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        ['smelters', 'socs', 'cahra'].forEach(s => {
          if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, s === 'smelters' ? { keyPath: 'id', autoIncrement: true } : { keyPath: 'id' });
        });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(null);
    } catch(e) { res(null); }
  });
}

async function saveSmelterToDB(headers, rows, lastUpdated, socHeaders = [], socRows = [], cahraCommon = []) {
  try {
    const db = await openSmelterDB();
    if (!db) return;
    const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readwrite');
    const st = tx.objectStore('smelters');
    st.clear();
    st.put({ id: 'metadata', headers, lastUpdated });
    rows.forEach((r, i) => {
      const { _norm, _cahra, _rmap, ...cleanRow } = r;
      st.put({ id: i + 1, rowData: cleanRow });
    });
    const stSoc = tx.objectStore('socs');
    stSoc.clear();
    stSoc.put({ id: 'soc_data', headers: socHeaders, rows: socRows, records: socsCommonRecords });
    const stCahra = tx.objectStore('cahra');
    stCahra.clear();
    stCahra.put({ id: 'cahra_common_data', rows: cahraCommon });
  } catch(e) {}
}

async function loadSmelterFromDB() {
  try {
    const db = await openSmelterDB();
    if (!db) return null;
    return new Promise(res => {
      const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readonly');
      const reqSmelters = tx.objectStore('smelters').getAll();
      const reqSoc = tx.objectStore('socs').get('soc_data');
      const reqCahra = tx.objectStore('cahra').get('cahra_common_data');
      let smelterRes = null, socRes = null, cahraRes = null;

      reqSmelters.onsuccess = () => { smelterRes = reqSmelters.result || []; };
      reqSoc.onsuccess = () => { socRes = reqSoc.result || null; };
      reqCahra.onsuccess = () => { cahraRes = reqCahra.result || null; };

      tx.oncomplete = () => {
        if (!smelterRes || !smelterRes.length) return res(null);
        const meta = smelterRes.find(i => i.id === 'metadata');
        res({ 
          headers: meta?.headers || [], 
          lastUpdated: meta?.lastUpdated || '', 
          rows: smelterRes.filter(i => i.id !== 'metadata').map(i => i.rowData),
          socHeaders: socRes?.headers || [], socRows: socRes?.rows || [], socRecords: socRes?.records || null,
          cahraCommonRows: cahraRes?.rows || []
        });
      };
      tx.onerror = () => res(null);
    });
  } catch(e) { return null; }
}

async function clearSmelterIndexedDB() {
  try {
    const db = await openSmelterDB();
    if (db) {
      const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readwrite');
      tx.objectStore('smelters').clear();
      tx.objectStore('socs').clear();
      tx.objectStore('cahra').clear();
    }
  } catch(e) {}
}

function findHeaderColIdx(kws) {
  for (const kw of kws) {
    const cleanKw = kw.toLowerCase().replace(/[^a-z0-9]/g, '');
    for (let i = 0; i < consolidatedHeaderStore.length; i++) {
      if (String(consolidatedHeaderStore[i] || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(cleanKw)) return i;
    }
  }
  return -1;
}

function buildHeaderIndexMap() {
  headerIdxMap = {
    source: findHeaderColIdx(['source']),
    metal: findHeaderColIdx(['metal']) !== -1 ? findHeaderColIdx(['metal']) : 2,
    cid: findHeaderColIdx(['cid', 'facilityid', 'smelterid']) !== -1 ? findHeaderColIdx(['cid', 'facilityid', 'smelterid']) : 3,
    op: findHeaderColIdx(['facilityoperationalstatus', 'operationstatus', 'operationalstatus', 'operation']) !== -1 ? findHeaderColIdx(['facilityoperationalstatus', 'operationstatus', 'operationalstatus', 'operation']) : 4,
    level: findHeaderColIdx(['supplychainlevel', 'level']) !== -1 ? findHeaderColIdx(['supplychainlevel', 'level']) : 5,
    name: findHeaderColIdx(['standardfacilityname', 'standardsmeltername', 'facilityname', 'smeltername']) !== -1 ? findHeaderColIdx(['standardfacilityname', 'standardsmeltername', 'facilityname', 'smeltername']) : 7,
    country: findHeaderColIdx(['countrylocation', 'country']) !== -1 ? findHeaderColIdx(['countrylocation', 'country']) : 8,
    ref: findHeaderColIdx(['smelterreference', 'reference']) !== -1 ? findHeaderColIdx(['smelterreference', 'reference']) : 9,
    city: findHeaderColIdx(['city']) !== -1 ? findHeaderColIdx(['city']) : 10,
    state: findHeaderColIdx(['stateprovince', 'state']) !== -1 ? findHeaderColIdx(['stateprovince', 'state']) : 11,
    rmap: findHeaderColIdx(['ddstatus', 'dd', 'auditstatus', 'rmapstatus', 'assessmentprogramstatus', 'programstatus', 'conformance', 'rmap']) !== -1 ? findHeaderColIdx(['ddstatus', 'dd', 'auditstatus', 'rmapstatus', 'assessmentprogramstatus', 'programstatus', 'conformance', 'rmap']) : 12,
    audit: findHeaderColIdx(['lastaudit', 'audit', 'cycle']) !== -1 ? findHeaderColIdx(['lastaudit', 'audit', 'cycle']) : 13
  };
}
const getColIndex = key => headerIdxMap[key] ?? -1;

function memoizeAndDeduplicateSmelterRows(rawRows) {
  if (!Array.isArray(rawRows) || !rawRows.length) return [];
  buildHeaderIndexMap();
  const idCol = getColIndex('cid'), cIdx = getColIndex('country'), rmapIdx = getColIndex('rmap');
  const seen = new Set(), result = [];
  let no = 1;
  const masterIdsSet = new Set(socMasterRows.map(r => String(r[0] || '').trim().toUpperCase()).filter(Boolean));

  rawRows.forEach(r => {
    const cid = String(r[idCol] || '').trim().toUpperCase();
    if (!cid || cid === '-' || !seen.has(cid)) {
      if (cid && cid !== '-') seen.add(cid);
      const row = Array.isArray(r) ? [...r] : Object.values(r);
      row[0] = no++;
      row._cahra = determineCahraClassification(row[cIdx]);
      row._rmap = normalizeRmapStatus(row[rmapIdx]);
      row._socs = masterIdsSet.has(cid) ? 'Y (Common)' : (activeUserDefinedSocsMap.has(cid) ? 'Y (User)' : '-');
      row._norm = {};
      result.push(row);
    }
  });
  return result;
}

// =========================================================================
// 5. DATA INITIALIZATION & SYNC
// =========================================================================
async function initSmelterModule() {
  loadSavedCahraConfig();
  loadSavedUserSocsConfig();
  buildHeaderIndexMap();

  const cached = await loadSmelterFromDB();
  if (cached?.rows?.length) {
    consolidatedHeaderStore = (cached.headers && cached.headers.length >= 12) ? cached.headers : consolidatedHeaderStore;
    buildHeaderIndexMap();

    if (cached.cahraCommonRows?.length) processCahraCommonData(cached.cahraCommonRows);
    consolidatedDataStore = memoizeAndDeduplicateSmelterRows(cached.rows);
    window.consolidatedDataStore = consolidatedDataStore;
    smelterCurrentLastUpdated = cached.lastUpdated || '';

    if (cached.socRecords?.length || cached.socRows?.length) processSoCsData(cached.socHeaders, cached.socRows, cached.socRecords);
    else updateMergedSocsSet();

    updateCahraModalUI();
    renderSmelterViewerTable();
    filterSmelterTableRows();

    fetchSmelterData('', false);
  } else {
    updateCahraModalUI();
    updateMergedSocsSet();
    await fetchSmelterData('', true);
  }
  renderSmelterUsefulLinks();
}

async function fetchSmelterRowsFromSupabase() {
  const sb = getSmelterSupabase();
  if (!sb) throw new Error('Supabase client is not initialized.');

  const { data: rowsObj, error } = await sb
    .from('ws_smelter_log')
    .select('*')
    .range(0, 4999);

  if (error) throw error;
  if (!Array.isArray(rowsObj) || !rowsObj.length) return { headers: [], rows: [] };

  const headers = Object.keys(rowsObj[0]);
  const rows = rowsObj.map(obj => headers.map(h => (obj[h] !== null && obj[h] !== undefined) ? obj[h] : ''));
  return { headers, rows };
}

async function fetchSmelterData(authKey = '', forceReload = false) {
  if (smelterIsFetching) return;
  const sb = getSmelterSupabase();
  if (!sb) return;

  smelterIsFetching = true;
  loadSavedCahraConfig();
  loadSavedUserSocsConfig();

  const { companyId, userId: currentUserId } = await getSmelterCompanyContext();

  try {
    // 4개 테이블 병렬 조회 (PK id 포함, Supabase Auth 세션 + RLS 적용)
    const [supaData, cahraRes, socsRes, histRes] = await Promise.all([
      fetchSmelterRowsFromSupabase(),
      sb.from('ws_smelter_cahra').select('id, scope, type, company_id, user_id, country_name, remarks, updated_at'),
      sb.from('ws_smelter_socs').select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at'),
      sb.from('ws_smelter_summary_history').select('logged_at').order('logged_at', { ascending: false }).limit(1)
    ]);

    if (cahraRes.error) console.warn('ws_smelter_cahra fetch warning:', cahraRes.error);
    if (socsRes.error) console.warn('ws_smelter_socs fetch warning:', socsRes.error);

    const cahraRows = Array.isArray(cahraRes.data) ? cahraRes.data : [];
    const cahraCommonRows = cahraRows
      .filter(r => r.scope === 'common')
      .map(r => ({
        id: r.id,
        scope: 'common',
        type: r.type,
        country: r.country_name,
        remarks: r.remarks,
        updated: formatKstTimestamp(r.updated_at),
        userId: r.user_id || ''
      }));

    const userCahraItems = companyId
      ? cahraRows
          .filter(r => r.scope === 'company' && r.company_id === companyId)
          .map(r => ({
            id: r.id,
            scope: 'company',
            type: 'User-defined',
            userId: r.user_id || currentUserId,
            country: r.country_name,
            updated: formatKstTimestamp(r.updated_at),
            remarks: r.remarks
          }))
      : [];

    processCahraCommonData(cahraCommonRows);
    processUserCahraData(userCahraItems);

    const socsRows = Array.isArray(socsRes.data) ? socsRes.data : [];
    const socCommonHeaders = ['CID', 'Metal', 'Name', 'Country', 'Remarks'];
    const socCommonRecords = socsRows
      .filter(r => r.scope === 'common')
      .map(r => ({
        id: r.id,
        scope: 'common',
        cid: r.cid,
        metal: r.metal,
        facilityName: r.facility_name,
        country: r.country,
        remarks: r.remarks,
        updated: formatKstTimestamp(r.updated_at),
        userId: r.user_id || ''
      }));
    const socCommonRows = socCommonRecords.map(r => [r.cid || '-', r.metal || '-', r.facilityName || '-', r.country || '-', r.remarks || '-']);

    const userSocItems = companyId
      ? socsRows
          .filter(r => r.scope === 'company' && r.company_id === companyId)
          .map(r => ({
            id: r.id,
            scope: 'company',
            userId: r.user_id || currentUserId,
            cid: r.cid,
            metal: r.metal,
            facilityName: r.facility_name,
            country: r.country,
            updated: formatKstTimestamp(r.updated_at),
            remarks: r.remarks
          }))
      : [];

    processSoCsData(socCommonHeaders, socCommonRows, socCommonRecords);
    processUserSoCsData(userSocItems);

    const latestLoggedAt = histRes?.data?.[0]?.logged_at;
    smelterCurrentLastUpdated = latestLoggedAt
      ? formatKstTimestamp(latestLoggedAt)
      : formatKstTimestamp(new Date().toISOString());

    if (supaData.rows.length) {
      consolidatedHeaderStore = supaData.headers;
      buildHeaderIndexMap();
      consolidatedDataStore = memoizeAndDeduplicateSmelterRows(supaData.rows);
      window.consolidatedDataStore = consolidatedDataStore;

      await saveSmelterToDB(
        consolidatedHeaderStore,
        supaData.rows,
        smelterCurrentLastUpdated,
        socMasterHeaders,
        socMasterRows,
        cahraCommonRows
      );
      renderSmelterViewerTable();
      filterSmelterTableRows();
    }
    return { status: 'success', lastUpdated: smelterCurrentLastUpdated };
  } catch (e) {
    console.error('fetchSmelterData error:', e);
  } finally {
    smelterIsFetching = false;
  }
}

// =========================================================================
// 6. DASHBOARD & MASTER TABLE (지연 렌더링 최적화)
// =========================================================================
function renderDashboardSegment(colIdx, colorMap, barWrapId, chipsWrapId, totalLabelId, valueExtractor = null) {
  const rows = getSmelterAvailableRows(colIdx);
  const countMap = {};
  rows.forEach(r => {
    const rawVal = valueExtractor ? valueExtractor(r) : getRowCellValue(r, colIdx);
    const v = (!rawVal || rawVal === '-') ? 'Unassigned' : rawVal;
    countMap[v] = (countMap[v] || 0) + 1;
  });

  const total = rows.length || 1;
  const filterSet = smelterMultiSelectFilters[String(colIdx)] || new Set();
  const sorted = Object.entries(countMap).sort((a, b) => b[1] - a[1]);

  let barHtml = '', chipsHtml = '';
  sorted.forEach(([tag, count], idx) => {
    const color = colorMap[tag] || ((typeof PALETTE !== 'undefined' && PALETTE[idx % PALETTE.length]) || '#64748b');
    const pct = ((count / total) * 100).toFixed(1);
    barHtml += `<div class="p-segment" style="width:${(count / total) * 100}%; background:${color};" title="${tag}: ${count.toLocaleString()} (${pct}%)"></div>`;
    const isActive = filterSet.has(tag) || (tag === 'Unassigned' && filterSet.has('(blank)'));
    chipsHtml += `
      <span class="insight-chip tag ${isActive ? 'active' : ''}" data-col="${colIdx}" data-tag="${tag}" onclick="toggleSmelterDashboardFilter(${colIdx}, this.getAttribute('data-tag'))">
        <span class="legend-dot" style="background:${color}; margin-right:4px;"></span><strong>${tag}</strong>
        <span class="insight-chip-badge">${count.toLocaleString()} (${pct}%)</span>
      </span>`;
  });

  const barEl = document.getElementById(barWrapId); if (barEl && barHtml) barEl.innerHTML = barHtml;
  const chipsEl = document.getElementById(chipsWrapId); if (chipsEl) chipsEl.innerHTML = chipsHtml;
  const totEl = document.getElementById(totalLabelId); if (totEl) totEl.textContent = `${rows.length.toLocaleString()} facilities`;
}

function renderSmelterAuditMultiRows() {
  const container = document.getElementById('smelterAuditContainer');
  if (!container) return;

  buildHeaderIndexMap();
  const rmapIdx = getColIndex('rmap');
  const srcIdx = getColIndex('source');
  const filterSet = smelterMultiSelectFilters[String(rmapIdx)] || new Set();

  const colorMap = {
    'Conformant': '#16a34a',
    'Active': '#0284c7',
    'Identified': '#64748b',
    'Removed': '#dc2626',
    'Facility Standard Assessed': '#7c3aed',
    'In Communication': '#d97706',
    'Unassigned': '#94a3b8'
  };

  const sources = [
    { key: 'ALL', title: 'All Facilities' },
    { key: 'CMRT', title: 'CMRT' },
    { key: 'EMRT', title: 'EMRT' },
    { key: 'AMRT', title: 'AMRT' }
  ];

  const availableRows = getSmelterAvailableRows(rmapIdx);

  let html = '';
  sources.forEach(src => {
    let scopeRows = availableRows;
    if (src.key !== 'ALL') {
      scopeRows = availableRows.filter(r => {
        const sVal = String(r[srcIdx] || '').trim().toUpperCase();
        return sVal.includes(src.key);
      });
    }

    const countMap = {};
    scopeRows.forEach(r => {
      const raw = r._rmap || normalizeRmapStatus(r[rmapIdx]);
      const v = (!raw || raw === '-') ? 'Unassigned' : raw;
      countMap[v] = (countMap[v] || 0) + 1;
    });

    const total = scopeRows.length || 1;
    const fixedAuditOrder = { 'Conformant': 1, 'Active': 2, 'Identified': 3, 'Removed': 4 };
    const sorted = Object.entries(countMap).sort(([tagA], [tagB]) => {
      const orderA = fixedAuditOrder[tagA] ?? 999;
      const orderB = fixedAuditOrder[tagB] ?? 999;
      if (orderA !== orderB) return orderA - orderB;
      return tagA.localeCompare(tagB);
    });

    let barHtml = '';
    let chipsHtml = '';

    sorted.forEach(([tag, count], idx) => {
      const color = colorMap[tag] || '#64748b';
      const pct = ((count / total) * 100).toFixed(1);
      barHtml += `<div class="p-segment" style="width:${(count / total) * 100}%; background:${color};" title="${tag}: ${count.toLocaleString()} (${pct}%)"></div>`;
      const isActive = filterSet.has(tag) || (tag === 'Unassigned' && filterSet.has('(blank)'));
      chipsHtml += `
        <span class="insight-chip tag ${isActive ? 'active' : ''}" data-col="${rmapIdx}" data-tag="${tag}" onclick="toggleSmelterDashboardFilter(${rmapIdx}, this.getAttribute('data-tag'))">
          <span class="legend-dot" style="background:${color}; margin-right:4px;"></span><strong>${tag}</strong>
          <span class="insight-chip-badge">${count.toLocaleString()} (${pct}%)</span>
        </span>`;
    });

    html += `
      <div class="smelter-audit-row">
        <div class="smelter-audit-source-col">
          <div class="smelter-audit-source-title">${src.title}</div>
          <div class="smelter-audit-source-count">${scopeRows.length.toLocaleString()} facilities</div>
        </div>
        <div class="smelter-audit-graph-col">
          <div class="progress-bar-wrap">${barHtml || '<div class="p-segment" style="width:100%; background:#e2e8f0;"></div>'}</div>
          <div class="smelter-audit-chips-wrap">${chipsHtml || '<span class="text-sm text-muted">No facilities in scope</span>'}</div>
        </div>
      </div>`;
  });

  container.innerHTML = html;
}

function updateSmelterDashboardCounts() {
  buildHeaderIndexMap();
  const updateDateEl = document.getElementById('smelterSummaryUpdateDate');
  if (updateDateEl) updateDateEl.textContent = smelterCurrentLastUpdated ? `Latest Harvest: ${smelterCurrentLastUpdated} KST(UTC+9)` : 'Latest Harvest: Live Synced';

  // 1. Audit Breakdown (All / CMRT / EMRT / AMRT)
  renderSmelterAuditMultiRows();

  // 2. Level Breakdown
  renderDashboardSegment(getColIndex('level'), {
    'Pinch Point': '#0284c7', 'Downstream': '#16a34a', 'Mine': '#d97706', 'Upstream': '#7c3aed', 'Unassigned': '#94a3b8'
  }, 'levelProgressBarWrap', 'levelLegendGrid', 'levelTotalLabel');

  // 3. Metal Type Distribution
  renderDashboardSegment(getColIndex('metal'), {}, 'metalProgressBarWrap', 'metalLegendGrid', 'metalTotalLabel');
}

function toggleSmelterDashboardFilter(col, val) {
  const key = String(col);
  if (!smelterMultiSelectFilters[key]) smelterMultiSelectFilters[key] = new Set();
  smelterMultiSelectFilters[key].has(val) ? smelterMultiSelectFilters[key].delete(val) : smelterMultiSelectFilters[key].add(val);

  const dd = document.getElementById(`smelterMsDropdown_${key}`);
  if (dd && dd.classList.contains('show')) {
    populateSingleSmelterDropdown(key);
  }
  const txt = document.getElementById(`smelterMsText_${key}`);
  if (txt) txt.textContent = smelterMultiSelectFilters[key].size ? `${smelterMultiSelectFilters[key].size} selected` : 'All';

  const chkAll = document.getElementById(`smelterChkAll_${key}`);
  if (chkAll) chkAll.checked = !smelterMultiSelectFilters[key].size;

  smelterCurrentPage = 1; 
  filterSmelterTableRows();
}

function buildDisplayColumnMap() {
  buildHeaderIndexMap();
  displayColumnMap = [
    { origIdx: 0, header: 'No.', widthPct: '3.5%', isMulti: false },
    { origIdx: getColIndex('source'), header: 'Source', widthPct: '5.0%', isMulti: true },
    { origIdx: getColIndex('metal'), header: 'Metal', widthPct: '5.0%', isMulti: true },
    { origIdx: getColIndex('cid'), header: 'CID', widthPct: '7.5%', isMulti: false, isCid: true },
    { origIdx: getColIndex('op'), header: 'Operation', widthPct: '7.5%', isMulti: true },
    { origIdx: getColIndex('level'), header: 'Level', widthPct: '7.0%', isMulti: true },
    { origIdx: getColIndex('rmap'), header: 'DD Status', widthPct: '8.0%', isMulti: true },
    { origIdx: getColIndex('country'), header: 'Country', widthPct: '8.0%', isMulti: false },
    { origIdx: 'CAHRA', countryColIdx: getColIndex('country'), header: 'CAHRA Basis', widthPct: '9.0%', isMulti: true, isCustom: true },
    { origIdx: 'SOCS', header: 'SoCs', widthPct: '7.5%', isMulti: true, isCustom: true },
    { origIdx: getColIndex('name'), header: 'Standard Facility Name', widthPct: 'auto', isMulti: false, isEllipsis: true },
    { origIdx: getColIndex('audit'), header: 'Auditted/Cycle/Reaudit', widthPct: '14%', isMulti: false, isAuditCycle: true }
  ];
}

function renderSmelterViewerTable() {
  const [hRow, fRow, tbl] = ['smelterTableHeadRow', 'smelterTableFilterRow', 'smelterDataTable'].map(id => document.getElementById(id));
  if (!hRow || !fRow || !tbl) return;
  buildDisplayColumnMap();

  tbl.style.tableLayout = 'fixed'; 
  tbl.style.width = '100%';
  tbl.querySelector('colgroup')?.remove();

  const colgroup = document.createElement('colgroup');
  hRow.innerHTML = ''; fRow.innerHTML = '';
  smelterTableFilters = {}; smelterMultiSelectFilters = {};

  displayColumnMap.forEach(col => {
    colgroup.innerHTML += `<col style="width:${col.widthPct};">`;
    hRow.innerHTML += `<th class="data-table-th text-center cell-ellipsis" style="padding:8px 4px;" title="${col.header}">${col.header}</th>`;
    const colKey = String(col.origIdx);
    if (col.isMulti) {
      smelterMultiSelectFilters[colKey] = new Set();
      fRow.innerHTML += `
        <th class="filter-th" style="padding:4px 2px;">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="smelterMsBtn_${colKey}" onclick="toggleDropdownGeneric('smelter', '${colKey}')">
              <span class="multiselect-btn-text" id="smelterMsText_${colKey}">All</span>
              <span style="font-size:0.55rem; color:#64748b; margin-left:2px;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="smelterMsDropdown_${colKey}"></div>
          </div>
        </th>`;
    } else if (col.origIdx !== 0) {
      fRow.innerHTML += `<th class="filter-th" style="padding:4px 2px;"><input type="text" class="filter-input" placeholder="Filter..." oninput="onSmelterFilterChange('${colKey}', this.value)" style="padding:3px 4px; font-size:0.72rem;"></th>`;
    } else {
      fRow.innerHTML += '<th class="filter-th" style="padding:4px 2px;"></th>';
    }
  });

  tbl.insertBefore(colgroup, tbl.firstChild);
}

function getRowCellValue(row, colKey) {
  if (colKey === 'CAHRA') return row._cahra;
  if (colKey === 'SOCS') return row._socs || '-';
  const kInt = parseInt(colKey, 10);
  if (kInt === getColIndex('rmap')) return row._rmap;
  if (!row._norm[kInt]) row._norm[kInt] = normalizeCellValue(kInt, row[kInt]);
  return row._norm[kInt];
}

function matchesCahraCriteria(rowVal, filterSet) {
  if (!filterSet || !filterSet.size) return true;
  for (const s of filterSet) {
    if ((s === '(blank)' || s === 'Unassigned') && (!rowVal || rowVal === '-')) return true;
    if (s === 'US Dodd-Frank' && (rowVal === 'US Dodd-Frank' || rowVal === 'EU & US')) return true;
    if (s === 'EU CAHRA' && (rowVal === 'EU CAHRA' || rowVal === 'EU & US')) return true;
    if (rowVal === s) return true;
  }
  return false;
}

function getSmelterAvailableRows(excludeKey) {
  const excludeStr = excludeKey !== undefined && excludeKey !== null ? String(excludeKey) : null;
  const filterKeys = Object.entries(smelterTableFilters).filter(([_, kw]) => Boolean(kw));
  const multiKeys = Object.entries(smelterMultiSelectFilters).filter(([k, set]) => k !== excludeStr && set.size > 0);

  return consolidatedDataStore.filter(row => {
    for (const [k, kw] of filterKeys) {
      if (!getRowCellValue(row, k).toLowerCase().includes(kw)) return false;
    }
    for (const [k, set] of multiKeys) {
      const target = getRowCellValue(row, k);
      if (k === 'CAHRA') { 
        if (!matchesCahraCriteria(target, set)) return false; 
      } else if (k === 'SOCS') {
        const isSocBlank = (!target || target === '-');
        if (isSocBlank) {
          if (!set.has('(blank)') && !set.has('Unassigned')) return false;
        } else if (!set.has(target)) {
          return false;
        }
      } else if (!target || target === '-') {
        if (!set.has('(blank)') && !set.has('Unassigned')) return false;
      } else if (!set.has(target)) {
        return false;
      }
    }
    return true;
  });
}

// -------------------------------------------------------------------------
// Multiselect Dropdown Engine (Lazy Click Rendering)
// -------------------------------------------------------------------------
function toggleDropdownGeneric(prefix, key) {
  const strKey = String(key);
  const dd = document.getElementById(`${prefix}MsDropdown_${strKey}`);
  const btn = document.getElementById(`${prefix}MsBtn_${strKey}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    prefix === 'smelter' ? populateSingleSmelterDropdown(strKey) : populateSingleAnalysisDropdown(strKey);
    const r = btn.getBoundingClientRect();
    let top = (r.bottom + 2 + 250 > window.innerHeight && r.top > 250) ? r.top - 252 : r.bottom + 2;
    let left = (r.left + 240 > window.innerWidth) ? Math.max(10, window.innerWidth - 250) : r.left;
    dd.style.top = `${top}px`;
    dd.style.left = `${left}px`;
    dd.classList.add('show');
  }
}

function populateSingleSmelterDropdown(key) {
  const strKey = String(key);
  const dd = document.getElementById(`smelterMsDropdown_${strKey}`);
  if (!dd) return;

  const availableRows = getSmelterAvailableRows(strKey);
  const currentSet = smelterMultiSelectFilters[strKey] || new Set();

  if (strKey === 'CAHRA' || strKey === 'SOCS') {
    const isCahra = strKey === 'CAHRA';
    const presets = isCahra ? ['(blank)', 'User-defined', 'EU & US', 'EU CAHRA', 'US Dodd-Frank'] : ['(blank)', 'Y (Common)', 'Y (User)'];
    const activeSet = new Set(availableRows.map(r => {
      const raw = isCahra ? r._cahra : (r._socs || '-');
      return (!raw || raw === '-') ? '(blank)' : raw;
    }));

    const itemsHtml = presets.filter(p => activeSet.has(p) || (isCahra && (p === 'EU CAHRA' || p === 'US Dodd-Frank') && activeSet.has('EU & US'))).map(p => {
      let labelHtml = '';
      if (p === '(blank)') {
        labelHtml = '<span class="text-muted font-medium">(blank)</span>';
      } else if (isCahra) {
        labelHtml = getCahraBadge(p);
      } else if (p.startsWith('Y')) {
        labelHtml = `<span class="text-danger">${p}</span>`;
      } else {
        labelHtml = p;
      }

      const isChecked = currentSet.has(p) || (p === '(blank)' && currentSet.has('Unassigned'));
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${p}" ${isChecked ? 'checked' : ''} onchange="toggleSmelterDropdownItem('${strKey}', '${p}', this.checked)">
          <span>${labelHtml}</span>
        </label>`;
    }).join('');

    dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="smelterChkAll_${strKey}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSmelterDropdown('${strKey}', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">${itemsHtml}`;
    return;
  }

  const uniqueSet = new Set();
  let hasEmpty = false;

  availableRows.forEach(r => {
    const val = getRowCellValue(r, strKey);
    if (!val || val === '-') {
      hasEmpty = true;
    } else {
      uniqueSet.add(val);
    }
  });

  const unique = Array.from(uniqueSet).sort();
  if (hasEmpty) {
    unique.unshift('(blank)');
  }

  for (const v of currentSet) {
    if ((v === '(blank)' || v === 'Unassigned') && !hasEmpty) currentSet.delete(v);
    else if (v !== '(blank)' && v !== 'Unassigned' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`smelterMsText_${strKey}`);
  if (txt) txt.textContent = currentSet.size ? `${currentSet.size} selected` : 'All';

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="smelterChkAll_${strKey}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllSmelterDropdown('${strKey}', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(v => {
      let lbl = v;
      if (v === '(blank)') {
        lbl = '<span class="text-muted font-medium">(blank)</span>';
      } else if (strKey === String(getColIndex('rmap'))) {
        lbl = getStatusBadge(v);
      }
      const isChecked = currentSet.has(v) || (v === '(blank)' && currentSet.has('Unassigned'));
      return `<label class="multiselect-item"><input type="checkbox" value="${v}" ${isChecked ? 'checked' : ''} onchange="toggleSmelterDropdownItem('${strKey}', '${v.replace(/'/g, "\\'")}', this.checked)"> <span>${lbl}</span></label>`;
    }).join('');
}

function selectAllSmelterDropdown(key, chk) {
  const strKey = String(key);
  if (!smelterMultiSelectFilters[strKey]) smelterMultiSelectFilters[strKey] = new Set();
  smelterMultiSelectFilters[strKey].clear();
  document.querySelectorAll(`#smelterMsDropdown_${strKey} input[type="checkbox"]`).forEach(c => { if (c !== chk) c.checked = false; });
  const txt = document.getElementById(`smelterMsText_${strKey}`); if (txt) txt.textContent = 'All';
  document.querySelectorAll(`.insight-chip[data-col="${strKey}"]`).forEach(c => c.classList.remove('active'));
  smelterCurrentPage = 1; filterSmelterTableRows();
}

function toggleSmelterDropdownItem(key, val, chk) {
  const strKey = String(key);
  if (!smelterMultiSelectFilters[strKey]) smelterMultiSelectFilters[strKey] = new Set();
  if (val === '(blank)') {
    if (chk) { smelterMultiSelectFilters[strKey].add('(blank)'); smelterMultiSelectFilters[strKey].add('Unassigned'); }
    else { smelterMultiSelectFilters[strKey].delete('(blank)'); smelterMultiSelectFilters[strKey].delete('Unassigned'); }
  } else if (val === 'Unassigned') {
    if (chk) { smelterMultiSelectFilters[strKey].add('Unassigned'); smelterMultiSelectFilters[strKey].add('(blank)'); }
    else { smelterMultiSelectFilters[strKey].delete('Unassigned'); smelterMultiSelectFilters[strKey].delete('(blank)'); }
  } else {
    chk ? smelterMultiSelectFilters[strKey].add(val) : smelterMultiSelectFilters[strKey].delete(val);
  }

  const all = document.getElementById(`smelterChkAll_${strKey}`); if (all) all.checked = !smelterMultiSelectFilters[strKey].size;
  const txt = document.getElementById(`smelterMsText_${strKey}`); if (txt) txt.textContent = smelterMultiSelectFilters[strKey].size ? `${smelterMultiSelectFilters[key].size} selected` : 'All';
  document.querySelectorAll(`.insight-chip[data-col="${strKey}"]`).forEach(c => {
    const chipTag = c.getAttribute('data-tag');
    const isAct = smelterMultiSelectFilters[strKey].has(chipTag) || (chipTag === 'Unassigned' && smelterMultiSelectFilters[strKey].has('(blank)'));
    c.classList.toggle('active', isAct);
  });
  smelterCurrentPage = 1; filterSmelterTableRows();
}

const toggleSmelterDropdown = idx => toggleDropdownGeneric('smelter', idx);

function onSmelterFilterChange(idx, val) {
  smelterTableFilters[String(idx)] = val.toLowerCase().trim();
  smelterCurrentPage = 1;
  clearTimeout(smelterFilterDebounceTimer);
  smelterFilterDebounceTimer = setTimeout(filterSmelterTableRows, 120);
}

function filterSmelterTableRows() {
  smelterFilteredIndices = [];
  const filterKeys = Object.entries(smelterTableFilters).filter(([_, kw]) => Boolean(kw));
  const multiKeys = Object.entries(smelterMultiSelectFilters).filter(([_, set]) => set.size > 0);

  consolidatedDataStore.forEach((row, rIdx) => {
    for (const [k, kw] of filterKeys) {
      if (!getRowCellValue(row, k).toLowerCase().includes(kw)) return;
    }
    for (const [k, set] of multiKeys) {
      const target = getRowCellValue(row, k);
      if (k === 'CAHRA') { 
        if (!matchesCahraCriteria(target, set)) return; 
      } else if (k === 'SOCS') {
        const isSocBlank = (!target || target === '-');
        if (isSocBlank) {
          if (!set.has('(blank)') && !set.has('Unassigned')) return;
        } else if (!set.has(target)) {
          return;
        }
      } else if (!target || target === '-') {
        if (!set.has('(blank)') && !set.has('Unassigned')) return;
      } else if (!set.has(target)) {
        return;
      }
    }
    smelterFilteredIndices.push(rIdx);
  });

  renderSmelterCurrentPage();
  try { updateSmelterDashboardCounts(); } catch(e) {}
}

function renderSmelterCurrentPage() {
  const tbody = document.getElementById('smelterTableDataBody');
  if (!tbody) return;
  const total = smelterFilteredIndices.length, totalPages = Math.ceil(total / smelterPageSize) || 1;
  smelterCurrentPage = Math.max(1, Math.min(smelterCurrentPage, totalPages));

  const start = (smelterCurrentPage - 1) * smelterPageSize, end = Math.min(start + smelterPageSize, total);
  const rmapIdx = getColIndex('rmap');

  let html = '';
  for (let i = start; i < end; i++) {
    const rawStoreIdx = smelterFilteredIndices[i];
    const r = consolidatedDataStore[rawStoreIdx];
    html += '<tr>' + displayColumnMap.map(col => {
      const idx = col.origIdx;
      if (col.isCustom && idx === 'CAHRA') return `<td class="data-cell text-center" style="padding:6px 4px; white-space:nowrap; overflow:visible;">${getCahraBadge(r._cahra)}</td>`;
      if (col.isCustom && idx === 'SOCS') {
        const rawSoc = r._socs || '';
        const socVal = (!rawSoc || rawSoc === '-') ? '' : rawSoc;
        return `<td class="data-cell text-center text-sm ${socVal.startsWith('Y') ? 'text-danger' : ''}" style="padding:6px 2px;">${socVal}</td>`;
      }
      if (idx === 0) return `<td class="data-cell text-center text-muted font-normal text-sm" style="padding:6px 2px;">${i + 1}</td>`;
      if (idx === rmapIdx) return `<td class="data-cell text-center" style="padding:6px 2px; white-space:nowrap;">${getStatusBadge(r._rmap)}</td>`;
      
      const rawVal = getRowCellValue(r, idx);
      const val = (!rawVal || rawVal === '-') ? '' : rawVal;
      if (col.isCid) {
        return `<td class="data-cell text-center font-mono col-cid" style="padding:6px 4px;"><span class="clickable-cid" onclick="copyTextToClipboard('${val}', this, event)" data-tooltip="Click to copy">${val}</span></td>`;
      }
      if (col.isAuditCycle) {
        let displayVal = val;
        if (displayVal) {
          // 끝자리가 '/ ' 또는 '/'로 끝나는 경우 'No' 부여
          if (/\/\s*$/.test(displayVal)) {
            displayVal = displayVal.replace(/\/\s*$/, '/ No');
          }
        }
        return `<td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 4px; white-space:nowrap;" title="${displayVal}">${displayVal}</td>`;
      }
      return `<td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 4px;" title="${val}">${val}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || `<tr><td colspan="${displayColumnMap.length}" class="empty-state-row text-sm">No matching facility records found.</td></tr>`;
  document.getElementById('smelterViewerBadgeCount')?.replaceChildren(document.createTextNode(`Showing ${total.toLocaleString()} of ${consolidatedDataStore.length.toLocaleString()} unique facilities`));
  document.getElementById('smelterPageInfoDisplay')?.replaceChildren(document.createTextNode(`Page ${smelterCurrentPage} of ${totalPages}`));
  const prev = document.getElementById('btnSmelterPrevPage'), next = document.getElementById('btnSmelterNextPage');
  if (prev) prev.disabled = smelterCurrentPage <= 1;
  if (next) next.disabled = smelterCurrentPage >= totalPages;
}

const goToSmelterPage = p => { smelterCurrentPage = p; renderSmelterCurrentPage(); };
const changeSmelterPageSize = s => { smelterPageSize = parseInt(s, 10); smelterCurrentPage = 1; renderSmelterCurrentPage(); };

function resetSmelterFilters() {
  document.querySelectorAll('#smelterTableFilterRow .filter-input').forEach(inp => inp.value = '');
  smelterTableFilters = {};
  Object.keys(smelterMultiSelectFilters).forEach(idx => { 
    smelterMultiSelectFilters[idx].clear();
    const txt = document.getElementById(`smelterMsText_${idx}`); if (txt) txt.textContent = 'All';
  });
  document.querySelectorAll('.insight-chip').forEach(c => c.classList.remove('active'));
  smelterCurrentPage = 1; filterSmelterTableRows();
}

// =========================================================================
// 7. CID CHECKER
// =========================================================================
function clearSmelterAnalysisInput() {
  const inp = document.getElementById('smelterAnalysisInput'); if (inp) inp.value = '';
  document.getElementById('analysisInputCountLabel')?.replaceChildren(document.createTextNode('0 IDs detected'));
  document.getElementById('smelterAnalysisResultCard')?.style.setProperty('display', 'none');
  document.getElementById('analysisSubTabBadge')?.style.setProperty('display', 'none');
  smelterAnalysisRawRows = []; smelterAnalysisFilteredRows = []; 
  smelterAnalysisFilters = {}; smelterAnalysisMultiFilters = {}; 
  activeAnalysisKpiFilterSet.clear();
}

function parseSmelterInputIds(text) {
  if (!text) return [];
  const set = new Set(), result = [];
  text.split(/[\r\n\t,; ]+/).map(s => s.trim().toUpperCase()).filter(Boolean).forEach(id => {
    if (!set.has(id)) { set.add(id); result.push(id); }
  });
  return result;
}

function runSmelterAnalysis() {
  const ids = parseSmelterInputIds(document.getElementById('smelterAnalysisInput')?.value.trim());
  document.getElementById('analysisInputCountLabel')?.replaceChildren(document.createTextNode(`${ids.length} unique IDs detected`));
  if (!ids.length) return alert('Please enter or paste at least one CID (Facility ID).');
  if (!consolidatedDataStore.length) return alert('Master facility data is not loaded yet. Please wait for sync.');

  buildHeaderIndexMap();
  const idIdx = getColIndex('cid'), metalIdx = getColIndex('metal'), opIdx = getColIndex('op'), levelIdx = getColIndex('level'), nameIdx = getColIndex('name'), cIdx = getColIndex('country');
  const masterMap = new Map();
  consolidatedDataStore.forEach(r => {
    const sid = String(r[idIdx] || '').trim().toUpperCase();
    if (sid && !masterMap.has(sid)) masterMap.set(sid, r);
  });

  const masterIdsSet = new Set(socMasterRows.map(r => String(r[0] || '').trim().toUpperCase()).filter(Boolean));
  const masterRemarksMap = new Map(socMasterRows.map(r => [String(r[0] || '').trim().toUpperCase(), String(r[4] || '').trim()]));

  smelterAnalysisRawRows = ids.map(id => {
    let socLabel = masterIdsSet.has(id) ? 'Y (Common)' : (activeUserDefinedSocsMap.has(id) ? 'Y (User)' : '-');
    let remarksText = masterIdsSet.has(id) ? (masterRemarksMap.get(id) || '-') : (activeUserDefinedSocsMap.get(id)?.remarks || '-');

    if (masterMap.has(id)) {
      const r = masterMap.get(id);
      return {
        metal: r[metalIdx] || '-', smelterId: r[idIdx] || id, opStatus: getRowCellValue(r, opIdx),
        level: getRowCellValue(r, levelIdx), rmapStatus: r._rmap, country: r[cIdx] || '-',
        cahra: r._cahra, userSoc: socLabel, smelterName: r[nameIdx] || '-', remarks: remarksText
      };
    }
    return {
      metal: '-', smelterId: id, opStatus: '-', level: '-', rmapStatus: 'Unmatched', country: '-',
      cahra: '-', userSoc: socLabel, smelterName: 'Unknown / Not in Master DB', remarks: remarksText
    };
  });

  activeAnalysisKpiFilterSet.clear();
  renderSmelterAnalysisKpiBar();

  const badge = document.getElementById('analysisSubTabBadge');
  if (badge) { badge.textContent = smelterAnalysisRawRows.length; badge.style.display = 'inline-flex'; }
  document.getElementById('smelterAnalysisResultCard')?.style.setProperty('display', 'block');

  smelterAnalysisFilters = {};
  smelterAnalysisMultiFilters = { opStatus: new Set(), level: new Set(), rmapStatus: new Set(), cahra: new Set(), userSoc: new Set() };
  resetSmelterAnalysisFilterInputs();
  filterSmelterAnalysisRows();
}

function renderSmelterAnalysisKpiBar() {
  const kpiBar = document.getElementById('smelterAnalysisKpiBar');
  if (!kpiBar) return;

  const total = smelterAnalysisRawRows.length;
  let conf = 0, act = 0, ident = 0, unmatch = 0, others = 0, socs = 0;
  smelterAnalysisRawRows.forEach(r => {
    if (r.rmapStatus === 'Conformant') conf++;
    else if (r.rmapStatus === 'Active') act++;
    else if (r.rmapStatus === 'Identified') ident++;
    else if (r.rmapStatus === 'Unmatched') unmatch++;
    else others++;
    if (r.userSoc && r.userSoc.startsWith('Y')) socs++;
  });

  const actionChips = [
    { key: 'ALL', label: '📥 Input IDs:', count: total, active: !activeAnalysisKpiFilterSet.size },
    { key: 'EXCEPT_CONF', label: '⚠️ Except Conformant:', count: total - conf, active: activeAnalysisKpiFilterSet.has('EXCEPT_CONF'), color: '#d97706' },
    { key: 'EXCEPT_CONF_ACT', label: '🚨 Except Conformant & Active:', count: total - conf - act, active: activeAnalysisKpiFilterSet.has('EXCEPT_CONF_ACT'), color: '#7c3aed' },
    { key: 'SOCS', label: '📋 Smelters of Concern:', count: socs, active: activeAnalysisKpiFilterSet.has('SOCS'), color: '#dc2626' }
  ];

  kpiBar.style.display = 'flex'; kpiBar.style.alignItems = 'center'; kpiBar.style.justifyContent = 'flex-start'; kpiBar.style.gap = '8px'; kpiBar.style.flexWrap = 'wrap';
  kpiBar.innerHTML = actionChips.map(c => `
    <div class="smelter-analysis-kpi-chip insight-chip tag ${c.active ? 'active' : ''}" style="cursor:pointer;" onclick="toggleAnalysisKpiFilter('${c.key}')">
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:600;">${c.label}</span>
      <strong style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:700;">${c.count}</strong>
    </div>`).join('') + `
    <div style="display:flex; align-items:center; gap:10px; font-size:0.77rem; color:var(--text-muted); padding:4px 8px; background:#fff; border:1px solid var(--border-darker); border-radius:6px; margin-left:auto; white-space:nowrap;">
      <span><strong>Conformant:</strong> <span class="text-primary font-bold">${conf}</span></span><span class="text-muted">·</span>
      <span><strong>Active:</strong> <span class="text-info font-bold">${act}</span></span><span class="text-muted">·</span>
      <span><strong>Identified:</strong> <span class="text-muted font-bold">${ident}</span></span><span class="text-muted">·</span>
      <span><strong>Unmatched:</strong> <span class="text-danger font-bold">${unmatch}</span></span><span class="text-muted">·</span>
      <span><strong>Others:</strong> <span style="color:#7c3aed; font-weight:700;">${others}</span></span>
    </div>`;
}

function toggleAnalysisKpiFilter(type) {
  type === 'ALL' ? activeAnalysisKpiFilterSet.clear() : (activeAnalysisKpiFilterSet.has(type) ? activeAnalysisKpiFilterSet.delete(type) : activeAnalysisKpiFilterSet.add(type));
  renderSmelterAnalysisKpiBar();
  filterSmelterAnalysisRows();
}

function resetSmelterAnalysisFilterInputs() {
  document.querySelectorAll('#smelterAnalysisFilterRow .filter-input').forEach(inp => inp.value = '');
  ['opStatus', 'level', 'rmapStatus', 'cahra', 'userSoc'].forEach(k => {
    const txt = document.getElementById(`analysisMsText_${k}`); if (txt) txt.textContent = 'All';
    if (smelterAnalysisMultiFilters[k]) smelterAnalysisMultiFilters[k].clear();
  });
}

function resetSmelterAnalysisFilter() {
  resetSmelterAnalysisFilterInputs();
  smelterAnalysisFilters = {};
  activeAnalysisKpiFilterSet.clear();
  renderSmelterAnalysisKpiBar();
  filterSmelterAnalysisRows();
}

const onAnalysisFilterChange = (propKey, val) => { smelterAnalysisFilters[propKey] = val.trim(); filterSmelterAnalysisRows(); };
const toggleAnalysisDropdown = key => toggleDropdownGeneric('analysis', key);

function populateSingleAnalysisDropdown(key) {
  const dd = document.getElementById(`analysisMsDropdown_${key}`);
  if (!dd) return;
  const currentSet = smelterAnalysisMultiFilters[key] || new Set();

  if (key === 'cahra') {
    const cahraSet = new Set(smelterAnalysisRawRows.map(r => (!r.cahra || r.cahra === '-') ? '(blank)' : r.cahra));
    const allPresets = ['(blank)', 'User-defined', 'EU & US', 'EU CAHRA', 'US Dodd-Frank'];
    const itemsHtml = allPresets.filter(p => cahraSet.has(p) || ((p === 'EU CAHRA' || p === 'US Dodd-Frank') && cahraSet.has('EU & US'))).map(p => {
      const labelHtml = p === '(blank)' ? '<span class="text-muted font-medium">(blank)</span>' : getCahraBadge(p);
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${p}" ${currentSet.has(p) ? 'checked' : ''} onchange="toggleAnalysisDropdownItem('cahra', '${p}', this.checked)">
          <span>${labelHtml}</span>
        </label>`;
    }).join('');
    dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="analysisChkAll_cahra" ${!currentSet.size ? 'checked' : ''} onchange="selectAllAnalysisDropdown('cahra', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">${itemsHtml}`;
    return;
  }

  const uniqueSet = new Set();
  let hasEmpty = false;

  smelterAnalysisRawRows.forEach(r => {
    const val = r[key];
    if (!val || val === '-') {
      hasEmpty = true;
    } else {
      uniqueSet.add(val);
    }
  });

  const unique = Array.from(uniqueSet).sort();
  if (hasEmpty) {
    unique.unshift('(blank)');
  }

  const validSet = new Set(unique);
  for (const val of currentSet) {
    if (val === '(blank)' && !hasEmpty) currentSet.delete(val);
    else if (val !== '(blank)' && !uniqueSet.has(val)) currentSet.delete(val);
  }

  const txt = document.getElementById(`analysisMsText_${key}`); if (txt) txt.textContent = currentSet.size ? `${currentSet.size} selected` : 'All';

  dd.innerHTML = `<label class="multiselect-item"><input type="checkbox" id="analysisChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllAnalysisDropdown('${key}', this)"> <span>(Select All)</span></label><hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(v => {
      let lbl = v;
      if (v === '(blank)') {
        lbl = '<span class="text-muted font-medium">(blank)</span>';
      } else if (key === 'rmapStatus') {
        lbl = getStatusBadge(v);
      } else if (key === 'userSoc' && v.startsWith('Y')) {
        lbl = `<span class="text-danger">${v}</span>`;
      }
      return `<label class="multiselect-item"><input type="checkbox" value="${v}" ${currentSet.has(v) ? 'checked' : ''} onchange="toggleAnalysisDropdownItem('${key}', '${v.replace(/'/g, "\\'")}', this.checked)"> <span>${lbl}</span></label>`;
    }).join('');
}

function selectAllAnalysisDropdown(key, chk) {
  if (!smelterAnalysisMultiFilters[key]) smelterAnalysisMultiFilters[key] = new Set();
  smelterAnalysisMultiFilters[key].clear();
  document.querySelectorAll(`#analysisMsDropdown_${key} input[type="checkbox"]`).forEach(c => { if (c !== chk) c.checked = false; });
  const txt = document.getElementById(`analysisMsText_${key}`); if (txt) txt.textContent = 'All';
  filterSmelterAnalysisRows();
}

function toggleAnalysisDropdownItem(key, val, chk) {
  if (!smelterAnalysisMultiFilters[key]) smelterAnalysisMultiFilters[key] = new Set();
  chk ? smelterAnalysisMultiFilters[key].add(val) : smelterAnalysisMultiFilters[key].delete(val);
  const all = document.getElementById(`analysisChkAll_${key}`); if (all) all.checked = !smelterAnalysisMultiFilters[key].size;
  const txt = document.getElementById(`analysisMsText_${key}`); if (txt) txt.textContent = smelterAnalysisMultiFilters[key].size ? `${smelterAnalysisMultiFilters[key].size} selected` : 'All';
  filterSmelterAnalysisRows();
}

function filterSmelterAnalysisRows() {
  smelterAnalysisFilteredRows = smelterAnalysisRawRows.filter(r => {
    if (activeAnalysisKpiFilterSet.size) {
      let ok = false;
      if (activeAnalysisKpiFilterSet.has('EXCEPT_CONF') && r.rmapStatus !== 'Conformant') ok = true;
      if (activeAnalysisKpiFilterSet.has('EXCEPT_CONF_ACT') && r.rmapStatus !== 'Conformant' && r.rmapStatus !== 'Active') ok = true;
      if (activeAnalysisKpiFilterSet.has('SOCS') && r.userSoc && r.userSoc.startsWith('Y')) ok = true;
      if (!ok) return false;
    }
    for (const [propKey, kw] of Object.entries(smelterAnalysisFilters)) {
      if (kw && !String(r[propKey] || '').toLowerCase().includes(kw.toLowerCase())) return false;
    }
    for (const [key, set] of Object.entries(smelterAnalysisMultiFilters)) {
      if (set?.size) {
        if (key === 'cahra') { 
          if (!matchesCahraCriteria(r[key], set)) return false; 
        } else if (!r[key] || r[key] === '-') {
          if (!set.has('(blank)') && !set.has('Unassigned')) return false;
        } else if (!set.has(r[key])) {
          return false;
        }
      }
    }
    return true;
  });
  renderSmelterAnalysisTable();
}

function renderSmelterAnalysisTable() {
  const tbody = document.getElementById('smelterAnalysisTableBody');
  if (!tbody) return;
  document.getElementById('analysisResultBadge')?.replaceChildren(document.createTextNode(`Showing ${smelterAnalysisFilteredRows.length} of ${smelterAnalysisRawRows.length} records`));

  if (!smelterAnalysisFilteredRows.length) {
    tbody.innerHTML = `<tr><td colspan="11" class="empty-state-row text-sm">No matching analysis records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = smelterAnalysisFilteredRows.map((r, i) => {
    const cleanVal = v => (!v || v === '-' ? '' : v);
    const metal = cleanVal(r.metal);
    const opStatus = cleanVal(r.opStatus);
    const level = cleanVal(r.level);
    const country = cleanVal(r.country);
    const userSoc = (r.userSoc && r.userSoc.startsWith('Y')) ? r.userSoc : '';
    const remarks = cleanVal(r.remarks);

    return `
    <tr>
      <td class="data-cell text-center text-muted font-normal text-sm" style="padding:6px 2px;">${i + 1}</td>
      <td class="data-cell text-center text-sm" style="padding:6px 2px;">${metal}</td>
      <td class="data-cell text-center font-mono" style="padding:6px 2px;"><span class="clickable-cid" onclick="copyTextToClipboard('${r.smelterId}', this, event)" data-tooltip="Click to copy">${r.smelterId}</span></td>
      <td class="data-cell text-center text-sm" style="padding:6px 2px;">${opStatus}</td>
      <td class="data-cell text-center text-sm" style="padding:6px 2px;">${level}</td>
      <td class="data-cell text-center" style="padding:6px 2px;">${getStatusBadge(r.rmapStatus)}</td>
      <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 4px;" title="${country}">${country}</td>
      <td class="data-cell text-center" style="padding:6px 4px; white-space:nowrap; overflow:visible;">${getCahraBadge(r.cahra)}</td>
      <td class="data-cell text-center ${userSoc.startsWith('Y') ? 'text-danger' : ''}" style="padding:6px 2px; font-size:0.80rem;">${userSoc}</td>
      <td class="data-cell text-left cell-ellipsis text-sm" style="padding:6px 4px;" title="${r.smelterName}">${r.smelterName}</td>
      <td class="data-cell text-left cell-remarks text-sm" style="padding:6px 6px;" title="${remarks}">${remarks}</td>
    </tr>`;
  }).join('');
}

// =========================================================================
// 8. CLIPBOARD TABLE EXPORT
// =========================================================================
async function copySmelterAnalysisTable() {
  if (!smelterAnalysisFilteredRows.length) return alert('No analysis records available to copy.');
  const btn = document.getElementById('btnCopySmelterAnalysis');
  const orgHtml = btn?.innerHTML || '';
  const headers = ['No.', 'Metal', 'CID', 'Operation', 'Level', 'DD Status', 'Country', 'CAHRA Basis', 'Smelter of Concern', 'Standard Facility Name', 'Remarks'];

  const rowsData = smelterAnalysisFilteredRows.map((r, i) => [
    i + 1, r.metal, r.smelterId, r.opStatus, r.level, r.rmapStatus, r.country, r.cahra, r.userSoc, r.smelterName, r.remarks || '-'
  ]);

  if (typeof window.copyFormattedTableToClipboard === 'function') {
    await window.copyFormattedTableToClipboard(headers, rowsData, btn, orgHtml);
  } else {
    let tableHtml = `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse; font-family:'Inter',sans-serif,Arial; font-size:12px; color:#334155; border:1px solid #cbd5e1; width:100%;"><thead style="background-color:#f1f5f9;"><tr>` +
      headers.map(h => `<th style="border:1px solid #cbd5e1; padding:8px 10px; font-weight:normal; color:#0f172a; text-align:center;">${h}</th>`).join('') + `</tr></thead><tbody>`;

    let plainText = headers.join('\t') + '\n';
    smelterAnalysisFilteredRows.forEach((r, i) => {
      const rowBg = i % 2 ? '#fafafa' : '#ffffff';
      let cColor = 'color:#334155;';
      let sColor = r.rmapStatus === 'Conformant' ? 'color:#16a34a;' : 'color:#334155;';

      tableHtml += `<tr style="background-color:${rowBg};"><td style="border:1px solid #cbd5e1; text-align:center;">${i + 1}</td><td style="border:1px solid #cbd5e1; text-align:center;">${r.metal}</td><td style="border:1px solid #cbd5e1; text-align:center; font-family:monospace;">${r.smelterId}</td><td style="border:1px solid #cbd5e1; text-align:center;">${r.opStatus}</td><td style="border:1px solid #cbd5e1; text-align:center;">${r.level}</td><td style="border:1px solid #cbd5e1; text-align:center; ${sColor}">${r.rmapStatus}</td><td style="border:1px solid #cbd5e1; text-align:center;">${r.country}</td><td style="border:1px solid #cbd5e1; text-align:center; ${cColor}">${r.cahra}</td><td style="border:1px solid #cbd5e1; text-align:center; color:${r.userSoc.startsWith('Y') ? '#dc2626' : 'inherit'};">${r.userSoc}</td><td style="border:1px solid #cbd5e1;">${r.smelterName}</td><td style="border:1px solid #cbd5e1;">${r.remarks}</td></tr>`;
      plainText += [i + 1, r.metal, r.smelterId, r.opStatus, r.level, r.rmapStatus, r.country, r.cahra, r.userSoc, r.smelterName, r.remarks].join('\t') + '\n';
    });
    tableHtml += '</tbody></table>';

    try {
      if (navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ 'text/html': new Blob([tableHtml], { type: 'text/html' }), 'text/plain': new Blob([plainText], { type: 'text/plain' }) })]);
      } else if (navigator.clipboard) await navigator.clipboard.writeText(plainText);
      if (btn) { btn.innerHTML = '✓ Copied!'; btn.style.color = '#16a34a'; setTimeout(() => { btn.innerHTML = orgHtml; btn.style.color = ''; }, 1500); }
    } catch(e) { alert('Failed to copy table to clipboard.'); }
  }
}

// =========================================================================
// 9. RMI PUBLIC LIST EXTERNAL SEARCH HELPER
// =========================================================================
const RMI_PUBLIC_LIST_URL = 'https://www.responsiblemineralsinitiative.org/facilities-lists/public-list/';

async function openRmiPublicList(cid, btnEl, ev) {
  if (ev) ev.stopPropagation();
  const cleanCid = String(cid || '').trim();
  if (cleanCid && cleanCid !== '-') {
    try {
      await navigator.clipboard.writeText(cleanCid);
      if (btnEl) {
        btnEl.classList.add('copy-success');
        setTimeout(() => btnEl.classList.remove('copy-success'), 900);
      }
    } catch (e) {}
  }
  window.open(RMI_PUBLIC_LIST_URL, '_blank', 'noopener,noreferrer');
}

// =========================================================================
// 10. 전역 함수 바인딩 (HTML 및 core.js 완전 호환)
// =========================================================================
window.consolidatedDataStore = consolidatedDataStore;
window.initSmelterModule = initSmelterModule;
window.fetchSmelterData = fetchSmelterData;
window.clearSmelterIndexedDB = clearSmelterIndexedDB;
window.toggleSmelterDropdown = toggleSmelterDropdown;
window.selectAllSmelterDropdown = selectAllSmelterDropdown;
window.toggleSmelterDropdownItem = toggleSmelterDropdownItem;
window.onSmelterFilterChange = onSmelterFilterChange;
window.toggleSmelterDashboardFilter = toggleSmelterDashboardFilter;
window.resetSmelterFilters = resetSmelterFilters;
window.switchSmelterSubTab = switchSmelterSubTab;
window.toggleSmelterSummarySection = toggleSmelterSummarySection;
window.toggleSmelterAuditSection = toggleSmelterAuditSection;
window.toggleSmelterLevelMetalSection = toggleSmelterLevelMetalSection;
window.updateSmelterDashboardCounts = updateSmelterDashboardCounts;
window.openRmiPublicList = openRmiPublicList;

// 외부(core.js) 세션 연동용 전역 바인딩
window.loadSavedCahraConfig = loadSavedCahraConfig;
window.loadSavedUserSocsConfig = loadSavedUserSocsConfig;
window.updateCahraModalUI = updateCahraModalUI;
window.updateMergedSocsSet = updateMergedSocsSet;

// Unified Settings Sub-Tab & CRUD Modal Handlers
window.switchSettingsInnerTab = switchSettingsInnerTab;
window.openCurrentSettingsAddModal = openCurrentSettingsAddModal;
window.downloadCurrentSettingsExcel = downloadCurrentSettingsExcel;
window.resetCurrentSettingsFilters = resetCurrentSettingsFilters;
window.onCahraSettingsFilterChange = onCahraSettingsFilterChange;
window.onSocsSettingsFilterChange = onSocsSettingsFilterChange;
window.toggleSettingsDropdown = toggleSettingsDropdown;
window.selectAllSettingsDropdown = selectAllSettingsDropdown;
window.toggleSettingsDropdownItem = toggleSettingsDropdownItem;

window.openCahraEditModal = openCahraEditModal;
window.closeCahraEditModal = closeCahraEditModal;
window.onCahraModalScopeChange = onCahraModalScopeChange;
window.saveCahraRecord = saveCahraRecord;
window.deleteCahraRecord = deleteCahraRecord;

window.openCahraUploadModal = openCahraUploadModal;
window.closeCahraUploadModal = closeCahraUploadModal;
window.handleCahraDragOver = handleCahraDragOver;
window.handleCahraDragLeave = handleCahraDragLeave;
window.handleCahraDrop = handleCahraDrop;
window.handleCahraExcelFileInput = handleCahraExcelFileInput;
window.submitCahraParsedUpload = submitCahraParsedUpload;

window.openSocsEditModal = openSocsEditModal;
window.closeSocsEditModal = closeSocsEditModal;
window.saveSocsRecord = saveSocsRecord;
window.deleteSocsRecord = deleteSocsRecord;

// Manual, Analysis & Pagination
window.openManualModal = openManualModal;
window.closeManualModal = closeManualModal;
window.clearSmelterAnalysisInput = clearSmelterAnalysisInput;
window.runSmelterAnalysis = runSmelterAnalysis;
window.toggleAnalysisKpiFilter = toggleAnalysisKpiFilter;
window.resetSmelterAnalysisFilter = resetSmelterAnalysisFilter;
window.onAnalysisFilterChange = onAnalysisFilterChange;
window.toggleAnalysisDropdown = toggleAnalysisDropdown;
window.selectAllAnalysisDropdown = selectAllAnalysisDropdown;
window.toggleAnalysisDropdownItem = toggleAnalysisDropdownItem;
window.copySmelterAnalysisTable = copySmelterAnalysisTable;
window.goToSmelterPage = goToSmelterPage;
window.changeSmelterPageSize = changeSmelterPageSize;
if (!window.copyTextToClipboard) {
  window.copyTextToClipboard = async function(text, el, ev) {
    if (ev) ev.stopPropagation();
    if (!text || text === '-' || text === 'Unknown / Not in Master DB') return;
    try {
      await navigator.clipboard.writeText(text);
      if (el) {
        el.classList.add('copy-success');
        setTimeout(() => el.classList.remove('copy-success'), 900);
      }
    } catch(e) {}
  };
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('smelterAnalysisInput')?.addEventListener('input', e => {
    const ids = parseSmelterInputIds(e.target.value);
    document.getElementById('analysisInputCountLabel')?.replaceChildren(document.createTextNode(`${ids.length} unique IDs detected`));
  });
});