/* =========================================================================
   SMELTER & FACILITY LOG MODULE (Supabase + IndexedDB + Unified Settings)
   ========================================================================= */
const SMELTER_DB_NAME = 'a2MDS_SmelterLog_DB';

const getSmelterSupabase = () => window.supabaseClient || null;
let smelterIsAdminCache = false;

function isSmelterAdmin() {
  if (typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) return true;
  return smelterIsAdminCache;
}

function hasMineralsAccess() {
  if (isSmelterAdmin()) return true;
  return typeof canAccessTab === 'function' ? canAccessTab('minerals') : false;
}

async function getSmelterCompanyContext() {
  const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
  let companyId = trimVal(profile?.companyId || profile?.company_id);
  let companyName = trimVal(profile?.company || profile?.companyName);
  let userId = trimVal(profile?.userId || profile?.email);

  const sb = getSmelterSupabase();
  if (sb && (!companyId || !userId || !smelterIsAdminCache)) {
    try {
      const { data } = await sb.auth.getUser();
      const user = data?.user;
      if (user) {
        companyId = companyId || trimVal(user.app_metadata?.company_id);
        companyName = companyName || trimVal(user.app_metadata?.company || user.app_metadata?.company_name);
        userId = userId || trimVal(user.email);
        if (trimVal(user.app_metadata?.ws_role || user.app_metadata?.role).toLowerCase() === 'admin') {
          smelterIsAdminCache = true;
        }
      }
    } catch (e) {}
  }
  return { companyId, companyName, userId: userId || 'User' };
}

const getUserStorageKey = type => {
  const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
  const comp = trimVal(profile?.companyId || profile?.company_id || profile?.company || profile?.companyName || profile?.userId)
    .toLowerCase().replace(/\s+/g, '_');
  return comp ? `a2mds_smelter_${type}_custom_v6_${comp}` : `a2mds_smelter_${type}_custom_v6_guest`;
};

// =========================================================================
// MODULE STATES
// =========================================================================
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

// Master & User Data Stores
let cahraCommonRecords = [], cahraUserRecords = [];
let socsCommonRecords = [], socsUserRecords = [];
let masterEuCahraSet = new Set(), masterUsDoddFrankSet = new Set();
let activeEuCahraSet = new Set(), activeUsDoddFrankSet = new Set();
let socMasterHeaders = ['CID', 'Metal', 'Name', 'Country', 'Remarks'], socMasterRows = [];
const cahraClassificationCache = new Map();
let activeUserDefinedCahraMap = new Map();
let activeUserDefinedSocsMap = new Map();

// Settings Sub-Tab State
let currentSettingsInnerTab = 'cahra';
let cahraSettingsFilters = { iso: '', canonical: '', country: '', remarks: '' };
let cahraSettingsMultiFilters = { scope: new Set(), type: new Set() };

const CAHRA_RELEASE_LOG_META = {
  title: 'CAHRA Master List — December 2026 Update Summary',
  badge: 'Dec 2026',
  subtitle: 'EU CAHRA (Dec 2026 Official List) & US Dodd-Frank Sec. 1502 | Updated: 2026-12-23 (KST)',
  latestUpdateDate: '2026-12-23',
  logHeading: '2. Update & QA Enhancement Log (Sep 2026 → Dec 2026)',
  entries: [
    { category: 'EU CAHRA Update', status: 'Added', targetType: 'EU CAHRA', item: 'INDONESIA (ID)', details: 'Added per Dec 2026 EU CAHRA list (ISO 3166-1 Short Name). Note: verify sub-national scope on cahraslist.net for Tin/Nickel smelters.' },
    { category: 'EU CAHRA Update', status: 'Added', targetType: 'EU CAHRA', item: 'KENYA (KE)', details: 'Added per Dec 2026 EU CAHRA list (ISO 3166-1 Short Name).' },
    { category: 'EU CAHRA Update', status: 'Removed', targetType: 'EU CAHRA', item: 'TOGO (TG)', details: 'Removed per Dec 2026 EU CAHRA list (previously No. 34).' },
    { category: 'Critical Bug Fix', status: 'Fixed', targetType: 'US Dodd-Frank', item: 'DEMOCRATIC REPUBLIC OF THE CONGO (CD)', details: 'Missing standard DRC alias in US Dodd-Frank; added to prevent CMRT/EMRT matching failures.' },
    { category: 'Alias Consistency', status: 'Added', targetType: 'EU CAHRA', item: 'BOLIVARIAN REPUBLIC OF VENEZUELA (VE)', details: 'Aligned full official name alias pattern with Iran and Tanzania.' },
    { category: 'Alias Consistency', status: 'Added', targetType: 'EU CAHRA', item: 'BURMA (MM)', details: 'Added legacy/US document alias for Myanmar.' },
    { category: 'Alias Consistency', status: 'Added', targetType: 'US Dodd-Frank', item: 'REPUBLIC OF CONGO (CG)', details: 'Added article-less alias for Republic of the Congo.' },
    { category: 'ISO Format', status: 'Added', targetType: 'EU / US', item: 'Parenthesis ISO Forms (CD, IR, VE, TZ)', details: "Added 'CONGO (THE DEMOCRATIC REPUBLIC OF THE)', 'IRAN (ISLAMIC REPUBLIC OF)', 'VENEZUELA (BOLIVARIAN REPUBLIC OF)', 'TANZANIA (UNITED REPUBLIC OF)'." },
    { category: 'Data Hygiene', status: 'Cleaned', targetType: 'User-Defined', item: 'CHINA (Test), PERU (Blank)', details: "Removed test/draft User-Defined rows (previously No. 57-58) and standardized Data Validation to 'User-Defined'." },
    { category: 'Schema Enhancement', status: 'Added', targetType: 'All', item: 'ISO Alpha-2 & Canonical Country', details: "Added ISO Alpha-2 and Canonical Country columns in 'CAHRAs' sheet; retained 6-column compatibility in 'CAHRAs_Import'." }
  ]
};
let socsSettingsFilters = { cid: '', facilityName: '', country: '', remarks: '' };
let socsSettingsMultiFilters = { scope: new Set(), ddStatus: new Set(), metal: new Set() };
let parsedCahraUploadPayload = null;

// Intelligence - Smelter History State
const SMELTER_HISTORY_METRICS = [
  { key: 'cmrt', category: 'Source', label: 'CMRT' },
  { key: 'emrt', category: 'Source', label: 'EMRT' },
  { key: 'amrt', category: 'Source', label: 'AMRT' },
  { key: 'revision', category: 'Source', label: 'Revision' },
  { key: 'eligible', category: 'Source', label: 'Eligible' },
  { key: 'public', category: 'Source', label: 'Public' },
  { key: 'total', category: 'Summary', label: 'Total' },
  { key: 'unique_id', category: 'Summary', label: 'Unique ID' },
  { key: 'conformant', category: 'DD Status', label: 'Conformant' },
  { key: 'active', category: 'DD Status', label: 'Active' },
  { key: 'identified', category: 'DD Status', label: 'Identified' },
  { key: 'removed', category: 'DD Status', label: 'Removed' },
  { key: 'others', category: 'DD Status', label: 'Others' }
];
let smelterHistoryRows = [];
let smelterHistoryMultiFilters = { date: new Set(), category: new Set(), metric: new Set() };

window.consolidatedDataStore = consolidatedDataStore;

// =========================================================================
// 1. LOCAL STORAGE & MASTER LOOKUP HELPERS
// =========================================================================
const UserConfig = {
  load(type) {
    try {
      const arr = JSON.parse(localStorage.getItem(getUserStorageKey(type)) || '[]');
      if (!Array.isArray(arr)) return [];
      return arr.map(i => {
        if (type === 'cahra') {
          const c = trimVal(i?.country).toUpperCase();
          return c ? { id: i.id ?? null, scope: 'company', type: 'User-defined', country: c, remarks: cleanVal(i.remarks), updated: i.updated || '', userId: trimVal(i.userId) } : null;
        }
        const cid = trimVal(i?.cid).toUpperCase();
        return cid ? { id: i.id ?? null, scope: 'company', cid, metal: cleanVal(i.metal), facilityName: cleanVal(i.facilityName), country: cleanVal(i.country), remarks: cleanVal(i.remarks), updated: i.updated || '', userId: trimVal(i.userId) } : null;
      }).filter(Boolean);
    } catch (e) { return []; }
  },
  save(records, type) {
    try { localStorage.setItem(getUserStorageKey(type), JSON.stringify(records)); } catch (e) {}
  }
};

let smelterMasterCidMap = new Map();

function rebuildSmelterMasterCidMap() {
  smelterMasterCidMap.clear();
  const idIdx = getColIndex('cid');
  if (idIdx < 0) return;
  for (let i = 0; i < consolidatedDataStore.length; i++) {
    const row = consolidatedDataStore[i];
    const key = trimVal(row[idIdx]).toUpperCase();
    if (key && !smelterMasterCidMap.has(key)) smelterMasterCidMap.set(key, row);
  }
}

function findMasterFacilityByCid(cid) {
  if (!cid || !consolidatedDataStore.length) return null;
  if (!smelterMasterCidMap.size) rebuildSmelterMasterCidMap();
  const row = smelterMasterCidMap.get(trimVal(cid).toUpperCase());
  if (!row) return null;
  return {
    ddStatus: cleanVal(row._rmap || normalizeRmapStatus(row[getColIndex('rmap')])),
    metal: cleanVal(row[getColIndex('metal')]),
    facilityName: cleanVal(row[getColIndex('name')]),
    country: cleanVal(row[getColIndex('country')])
  };
}

function normalizeCahraTypeLabel(rawType, scope) {
  if (scope === 'company') return 'User-defined';
  const up = trimVal(rawType).toUpperCase();
  if (up.includes('US') || up.includes('DODD')) return 'US Dodd-Frank';
  if (up.includes('EU') || up.includes('CAHRA')) return 'EU CAHRA';
  return trimVal(rawType) || 'EU CAHRA';
}

const scopeDisplayLabel = scope => (scope === 'common' ? 'Common' : 'User-Defined');
const getCahraBadge = st => (!st || st === '-' || st === '(blank)') ? '' : `<span class="text-body">${escapeHtml(st)}</span>`;
const getStatusBadge = st => {
  const s = cleanVal(st);
  if (!s) return '';
  return s === 'Conformant' ? '<span class="text-conformant-green">Conformant</span>' : `<span class="text-body">${escapeHtml(s)}</span>`;
};

async function updateSmelterSettingsCacheInDB() {
  try {
    const db = await openSmelterDB();
    if (!db) return;
    const tx = db.transaction(['socs', 'cahra'], 'readwrite');
    tx.objectStore('socs').clear();
    tx.objectStore('socs').put({ id: 'soc_data', headers: socMasterHeaders, rows: socMasterRows, records: socsCommonRecords });
    tx.objectStore('cahra').clear();
    tx.objectStore('cahra').put({ id: 'cahra_common_data', rows: cahraCommonRecords });
  } catch (e) {}
}

// =========================================================================
// 2. CAHRA & SoCs DATA ENGINES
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
    const c = trimVal(rec.country).toUpperCase();
    if (!c) return;
    const t = trimVal(rec.type).toUpperCase();
    if (t.includes('US') || t.includes('DODD')) masterUsDoddFrankSet.add(c);
    else if (t.includes('EU') || t.includes('CAHRA')) masterEuCahraSet.add(c);
  });
  activeEuCahraSet = new Set(masterEuCahraSet);
  activeUsDoddFrankSet = new Set(masterUsDoddFrankSet);

  activeUserDefinedCahraMap.clear();
  cahraUserRecords.forEach(rec => {
    const c = trimVal(rec.country).toUpperCase();
    if (c) activeUserDefinedCahraMap.set(c, { id: rec.id, userId: rec.userId, remarks: rec.remarks || '-', updated: rec.updated || '' });
  });
  clearCahraCache();
}

const loadSavedCahraConfig = () => { cahraUserRecords = UserConfig.load('cahra'); rebuildCahraAnalysisSets(); };
const saveUserCahraLocally = () => UserConfig.save(cahraUserRecords, 'cahra');

function processCahraCommonData(rows = []) {
  cahraCommonRecords = (Array.isArray(rows) ? rows : []).map(item => ({
    id: item.id ?? null,
    scope: 'common',
    type: normalizeCahraTypeLabel(item.type, 'common'),
    isoAlpha2: trimVal(item.isoAlpha2 || item.iso_alpha2).toUpperCase(),
    canonicalCountry: trimVal(item.canonicalCountry || item.canonical_country).toUpperCase(),
    country: trimVal(item.country || item.country_name).toUpperCase(),
    remarks: cleanVal(item.remarks),
    updated: item.updated || (item.updated_at ? formatKstDateTime(item.updated_at) : ''),
    userId: trimVal(item.userId || item.user_id)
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
    isoAlpha2: trimVal(i.isoAlpha2 || i.iso_alpha2).toUpperCase(),
    canonicalCountry: trimVal(i.canonicalCountry || i.canonical_country).toUpperCase(),
    country: trimVal(i.country || i.country_name).toUpperCase(),
    remarks: cleanVal(i.remarks),
    updated: i.updated || (i.updated_at ? formatKstDateTime(i.updated_at) : ''),
    userId: trimVal(i.userId || i.user_id || defUid)
  })).filter(r => r.country);
  saveUserCahraLocally();
  rebuildCahraAnalysisSets();
  updateCahraModalUI();
}

function determineCahraClassification(countryName) {
  const clean = cleanVal(countryName).toUpperCase();
  if (!clean) return '-';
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

function updateCahraModalUI() {
  const isAdmin = isSmelterAdmin();
  const badge = document.getElementById('settingsCahraCountBadge');
  if (badge) badge.textContent = isAdmin ? (cahraCommonRecords.length + cahraUserRecords.length) : cahraUserRecords.length;
  const relBtn = document.getElementById('btnCahraReleaseLog');
  if (relBtn) relBtn.style.display = currentSettingsInnerTab === 'cahra' ? 'inline-flex' : 'none';
  const uploadBtn = document.getElementById('btnCahraAdminUpload');
  if (uploadBtn) uploadBtn.style.display = (isAdmin && currentSettingsInnerTab === 'cahra') ? 'inline-flex' : 'none';
  renderCahraUnifiedTable();
}

async function syncAfterCahraMutation() {
  saveUserCahraLocally();
  rebuildCahraAnalysisSets();
  updateCahraModalUI();
  await updateSmelterSettingsCacheInDB();
  if (window.MineralsSuite?.invalidateSmelterCache) window.MineralsSuite.invalidateSmelterCache();
}

function rebuildSocsDerivedStores() {
  socMasterRows = socsCommonRecords.map(r => [r.cid, r.metal || '-', r.facilityName || '-', r.country || '-', r.remarks || '-']);
  activeUserDefinedSocsMap.clear();
  socsUserRecords.forEach(r => {
    const cid = trimVal(r.cid).toUpperCase();
    if (cid) activeUserDefinedSocsMap.set(cid, { id: r.id, userId: r.userId, remarks: r.remarks || '-', updated: r.updated || '' });
  });
}

const loadSavedUserSocsConfig = () => { socsUserRecords = UserConfig.load('socs'); rebuildSocsDerivedStores(); };
const saveUserSocsLocally = () => UserConfig.save(socsUserRecords, 'socs');

function updateMergedSocsSet() {
  rebuildSocsDerivedStores();
  const masterIds = socsCommonRecords.map(r => r.cid).filter(Boolean);

  const badge = document.getElementById('settingsSocsCountBadge');
  if (badge) badge.textContent = isSmelterAdmin() ? (socsCommonRecords.length + socsUserRecords.length) : socsUserRecords.length;
  renderSocsUnifiedTable();

  const mSet = new Set(masterIds);
  if (consolidatedDataStore.length) {
    const idCol = getColIndex('cid');
    consolidatedDataStore.forEach(r => {
      const cid = trimVal(r[idCol]).toUpperCase();
      r._socs = mSet.has(cid) ? 'Common' : (activeUserDefinedSocsMap.has(cid) ? 'User-defined' : '-');
    });
  }
}

function processSoCsData(headers = [], rows = [], records = null) {
  socMasterHeaders = (Array.isArray(headers) && headers.length) ? headers : ['CID', 'Metal', 'Name', 'Country', 'Remarks'];
  if (Array.isArray(records) && records.length) {
    socsCommonRecords = records.map(r => ({
      id: r.id ?? null, scope: 'common', cid: trimVal(r.cid).toUpperCase(),
      metal: cleanVal(r.metal), facilityName: cleanVal(r.facilityName || r.facility_name),
      country: cleanVal(r.country), remarks: cleanVal(r.remarks),
      updated: r.updated || (r.updated_at ? formatKstDateTime(r.updated_at) : ''), userId: trimVal(r.userId || r.user_id)
    })).filter(r => r.cid);
  } else if (Array.isArray(rows)) {
    socsCommonRecords = rows.map(r => ({
      id: null, scope: 'common', cid: trimVal(r[0]).toUpperCase(),
      metal: cleanVal(r[1]), facilityName: cleanVal(r[2]), country: cleanVal(r[3]), remarks: cleanVal(r[4]),
      updated: '', userId: ''
    })).filter(r => r.cid);
  } else {
    socsCommonRecords = [];
  }
  updateMergedSocsSet();
}

function processUserSoCsData(items = []) {
  const defUid = (typeof getStoredUserProfile === 'function' ? getStoredUserProfile()?.userId : null) || 'User';
  socsUserRecords = (Array.isArray(items) ? items : []).map(i => ({
    id: i.id ?? null, scope: 'company', cid: trimVal(i.cid).toUpperCase(),
    metal: cleanVal(i.metal), facilityName: cleanVal(i.facilityName || i.facility_name),
    country: cleanVal(i.country), remarks: cleanVal(i.remarks),
    updated: i.updated || (i.updated_at ? formatKstDateTime(i.updated_at) : ''), userId: trimVal(i.userId || i.user_id || defUid)
  })).filter(r => r.cid);
  saveUserSocsLocally();
  updateMergedSocsSet();
}

async function syncAfterSocsMutation() {
  saveUserSocsLocally();
  updateMergedSocsSet();
  await updateSmelterSettingsCacheInDB();
  if (window.MineralsSuite?.invalidateSmelterCache) window.MineralsSuite.invalidateSmelterCache();
}

// =========================================================================
// 3. UNIFIED SETTINGS SUB-TAB (CAHRAs & SoCs)
// =========================================================================
function switchSettingsInnerTab(tab, btnElem) {
  currentSettingsInnerTab = tab === 'socs' ? 'socs' : 'cahra';
  document.querySelectorAll('#mineralsSubPaneSettings .gadsl-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#mineralsSubPaneSettings .gadsl-tab-pane').forEach(p => p.classList.remove('active'));

  const isCahra = currentSettingsInnerTab === 'cahra';
  (btnElem || document.getElementById(isCahra ? 'btnSettingsTabCahra' : 'btnSettingsTabSocs'))?.classList.add('active');
  document.getElementById(isCahra ? 'settingsInnerPaneCahra' : 'settingsInnerPaneSocs')?.classList.add('active');

  const relBtn = document.getElementById('btnCahraReleaseLog');
  if (relBtn) relBtn.style.display = isCahra ? 'inline-flex' : 'none';
  const uploadBtn = document.getElementById('btnCahraAdminUpload');
  if (uploadBtn) uploadBtn.style.display = (isCahra && isSmelterAdmin()) ? 'inline-flex' : 'none';
  renderCurrentSettingsTable();
}

const renderCurrentSettingsTable = () => (currentSettingsInnerTab === 'socs' ? renderSocsUnifiedTable() : renderCahraUnifiedTable());
const openCurrentSettingsAddModal = () => (currentSettingsInnerTab === 'socs' ? openSocsEditModal(null) : openCahraEditModal(null));

function resetCurrentSettingsFilters() {
  if (currentSettingsInnerTab === 'socs') {
    socsSettingsFilters = { cid: '', facilityName: '', country: '', remarks: '' };
    ['socsCfgFilterCid', 'socsCfgFilterName', 'socsCfgFilterCountry', 'socsCfgFilterRemarks'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    ['scope', 'ddStatus', 'metal'].forEach(k => { socsSettingsMultiFilters[k].clear(); WsDropdown.syncLabel(`socsCfgMsText_${k}`, socsSettingsMultiFilters[k], `socsCfgChkAll_${k}`); });
    renderSocsUnifiedTable();
  } else {
    cahraSettingsFilters = { iso: '', canonical: '', country: '', remarks: '' };
    ['cahraCfgFilterIso', 'cahraCfgFilterCanonical', 'cahraCfgFilterCountry', 'cahraCfgFilterRemarks'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
    ['scope', 'type'].forEach(k => { cahraSettingsMultiFilters[k].clear(); WsDropdown.syncLabel(`cahraCfgMsText_${k}`, cahraSettingsMultiFilters[k], `cahraCfgChkAll_${k}`); });
    renderCahraUnifiedTable();
  }
}

function downloadCurrentSettingsExcel() {
  if (typeof XLSX === 'undefined') return alert('Excel export library is not loaded.');
  const stamp = getKstDateOnly().replace(/-/g, '');
  const wb = XLSX.utils.book_new();

  if (currentSettingsInnerTab === 'socs') {
    const rows = getUnifiedSocsRows();
    if (!rows.length) return alert('No records to export.');
    const headers = ['No.', 'Scope', 'CID', 'DD Status', 'Metal', 'Standard Facility Name', 'Country', 'Remarks', 'Updated (KST)'];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...rows.map((r, i) => [i + 1, scopeDisplayLabel(r.scope), r.cid, r.ddStatus, r.metal, r.facilityName, r.country, r.remarks, r.updated])]), 'SoCs');
    XLSX.writeFile(wb, `SoCs_List_${stamp}.xlsx`);
  } else {
    const rows = getUnifiedCahraRows();
    if (!rows.length) return alert('No records to export.');
    const headers = ['No.', 'Scope', 'Type', 'ISO-2', 'Canonical Country', 'Country', 'Remarks', 'Updated (KST)'];
    XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet([headers, ...rows.map((r, i) => [i + 1, scopeDisplayLabel(r.scope), r.type, r.isoAlpha2 || '', r.canonicalCountry || '', r.country, r.remarks, r.updated])]), 'CAHRAs');
    XLSX.writeFile(wb, `CAHRA_List_${stamp}.xlsx`);
  }
}

function getUnifiedCahraRows() {
  const source = isSmelterAdmin() ? [...cahraCommonRecords, ...cahraUserRecords] : [...cahraUserRecords];
  return source.sort((a, b) => (a.scope !== b.scope ? (a.scope === 'common' ? -1 : 1) : (a.type.localeCompare(b.type) || a.country.localeCompare(b.country))));
}

function getUnifiedSocsRows() {
  const source = isSmelterAdmin() ? [...socsCommonRecords, ...socsUserRecords] : [...socsUserRecords];
  return source.map(r => {
    const info = findMasterFacilityByCid(r.cid);
    return { ...r, ddStatus: info?.ddStatus || '', metal: r.metal || info?.metal || '', facilityName: r.facilityName || info?.facilityName || '', country: r.country || info?.country || '' };
  }).sort((a, b) => (a.scope !== b.scope ? (a.scope === 'common' ? -1 : 1) : a.cid.localeCompare(b.cid)));
}

let cahraSettingsFilterTimer = null;
let socsSettingsFilterTimer = null;
const onCahraSettingsFilterChange = (key, val) => {
  cahraSettingsFilters[key] = trimVal(val).toLowerCase();
  clearTimeout(cahraSettingsFilterTimer);
  cahraSettingsFilterTimer = setTimeout(renderCahraUnifiedTable, 120);
};
const onSocsSettingsFilterChange = (key, val) => {
  socsSettingsFilters[key] = trimVal(val).toLowerCase();
  clearTimeout(socsSettingsFilterTimer);
  socsSettingsFilterTimer = setTimeout(renderSocsUnifiedTable, 120);
};

function toggleSettingsDropdown(target, key) {
  const isSocs = target === 'socs';
  const prefix = isSocs ? 'socsCfg' : 'cahraCfg';
  WsDropdown.toggle(`${prefix}MsDropdown_${key}`, `${prefix}MsBtn_${key}`, dd => {
    const allRows = isSocs ? getUnifiedSocsRows() : getUnifiedCahraRows();
    const multiMap = isSocs ? socsSettingsMultiFilters : cahraSettingsMultiFilters;
    if (!multiMap[key]) multiMap[key] = new Set();
    const currentSet = multiMap[key];

    const uniqueSet = new Set();
    let hasBlank = false;
    allRows.forEach(r => {
      const val = key === 'scope' ? scopeDisplayLabel(r.scope) : cleanVal(r[key]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort();
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`${prefix}MsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `${prefix}ChkAll_${key}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`${prefix}MsText_${key}`, currentSet, `${prefix}ChkAll_${key}`);
        renderCurrentSettingsTable();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`${prefix}MsText_${key}`, currentSet, `${prefix}ChkAll_${key}`);
        renderCurrentSettingsTable();
      }
    });
  });
}

function renderCahraUnifiedTable() {
  const tbody = document.getElementById('cahraUnifiedTableBody');
  if (!tbody) return;

  const isAdmin = isSmelterAdmin();
  const filtered = getUnifiedCahraRows().filter(r => {
    if (cahraSettingsMultiFilters.scope.size && !cahraSettingsMultiFilters.scope.has(scopeDisplayLabel(r.scope))) return false;
    if (cahraSettingsMultiFilters.type.size && !cahraSettingsMultiFilters.type.has(r.type || '(blank)')) return false;
    if (cahraSettingsFilters.iso && !(r.isoAlpha2 || '').toLowerCase().includes(cahraSettingsFilters.iso)) return false;
    if (cahraSettingsFilters.canonical && !(r.canonicalCountry || '').toLowerCase().includes(cahraSettingsFilters.canonical)) return false;
    if (cahraSettingsFilters.country && !r.country.toLowerCase().includes(cahraSettingsFilters.country)) return false;
    if (cahraSettingsFilters.remarks && !r.remarks.toLowerCase().includes(cahraSettingsFilters.remarks)) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state-row text-sm">No CAHRA records found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => {
    const canEdit = (isAdmin || r.scope === 'company') && r.id != null;
    const safeIdAttr = escapeHtmlAttr(r.id);
    const isoVal = r.isoAlpha2 || '';
    const canonicalVal = r.canonicalCountry || '';
    const actionHtml = canEdit
      ? `<div class="flex-center gap-1"><button type="button" class="btn-row-action ms-act-btn ms-act-edit" data-id="${safeIdAttr}" onclick="openCahraEditModal(this.getAttribute('data-id'))" data-tooltip="Edit">${WS_ACTION_ICONS.edit}</button><button type="button" class="btn-row-action ms-act-btn ms-act-delete" data-id="${safeIdAttr}" onclick="deleteCahraRecord(this.getAttribute('data-id'))" data-tooltip="Delete">${WS_ACTION_ICONS.trash}</button></div>`
      : '';
    return `
      <tr>
        <td class="data-cell text-center text-sm">${i + 1}</td>
        <td class="data-cell text-center text-sm">${scopeDisplayLabel(r.scope)}</td>
        <td class="data-cell text-center text-sm">${escapeHtml(r.type)}</td>
        <td class="data-cell text-center font-mono text-sm cell-ellipsis" title="${escapeHtmlAttr(isoVal)}">${escapeHtml(isoVal)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(canonicalVal)}">${escapeHtml(canonicalVal)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.country)}">${escapeHtml(r.country)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.remarks)}">${escapeHtml(r.remarks)}</td>
        <td class="data-cell text-center text-sm" title="${escapeHtmlAttr(r.updated)}">${escapeHtml((r.updated || '').slice(0, 10))}</td>
        <td class="data-cell text-center">${actionHtml}</td>
      </tr>`;
  }).join('');
}

function openCahraReleaseLogModal() {
  const meta = CAHRA_RELEASE_LOG_META;
  const titleEl = document.getElementById('cahraReleaseLogTitle');
  const badgeEl = document.getElementById('cahraReleaseLogVersionBadge');
  const subEl = document.getElementById('cahraReleaseLogSub');
  const bodyEl = document.getElementById('cahraReleaseLogBody');
  if (!bodyEl) return;

  if (titleEl) titleEl.textContent = `📋 ${meta.title}`;
  if (badgeEl) badgeEl.textContent = meta.badge;
  if (subEl) subEl.textContent = meta.subtitle;

  const euRows = cahraCommonRecords.filter(r => r.type === 'EU CAHRA');
  const usRows = cahraCommonRecords.filter(r => r.type === 'US Dodd-Frank');
  const calcStats = list => {
    const isoSet = new Set(list.map(r => r.isoAlpha2).filter(Boolean));
    const aliasCnt = list.filter(r => (r.remarks || '').toLowerCase().includes('alias')).length;
    const newlyAdded = list.filter(r => (r.updated || '').startsWith(meta.latestUpdateDate)).length;
    return { isoSet, uniqueIso: isoSet.size, aliasCnt, total: list.length, newlyAdded };
  };
  const euStat = calcStats(euRows);
  const usStat = calcStats(usRows);
  const overlapIso = [...euStat.isoSet].filter(code => usStat.isoSet.has(code));
  const overlapNames = overlapIso.map(code => {
    const found = euRows.find(r => r.isoAlpha2 === code && r.canonicalCountry) || usRows.find(r => r.isoAlpha2 === code && r.canonicalCountry);
    return found ? found.canonicalCountry : code;
  }).sort();

  const statusBadgeHtml = status => {
    const s = trimVal(status);
    const cls = s.toLowerCase() === 'added' ? 'is-added'
      : s.toLowerCase() === 'removed' ? 'is-removed'
      : s.toLowerCase() === 'fixed' ? 'is-fixed'
      : 'is-cleaned';
    return `<span class="cahra-rel-status-badge ${cls}">${escapeHtml(s)}</span>`;
  };

  const logRowsHtml = meta.entries.map(e => `
    <tr>
      <td class="cell-ellipsis" title="${escapeHtmlAttr(e.category)}">${escapeHtml(e.category)}</td>
      <td class="text-center">${statusBadgeHtml(e.status)}</td>
      <td class="text-center cell-ellipsis" title="${escapeHtmlAttr(e.targetType)}">${escapeHtml(e.targetType)}</td>
      <td class="cell-ellipsis" title="${escapeHtmlAttr(e.item)}">${escapeHtml(e.item)}</td>
      <td class="cell-ellipsis" title="${escapeHtmlAttr(e.details)}">${escapeHtml(e.details)}</td>
    </tr>
  `).join('');

  bodyEl.innerHTML = `
    <div class="cahra-rel-section-title">1. Master Data Overview (Live Summary from Common Master)</div>
    <table class="cahra-rel-table">
      <colgroup>
        <col style="width:24%;">
        <col style="width:19%;">
        <col style="width:19%;">
        <col style="width:19%;">
        <col style="width:19%;">
      </colgroup>
      <thead>
        <tr>
          <th>Regulatory Type</th>
          <th>Unique ISO Countries</th>
          <th>Alias Mapping Rows</th>
          <th>Total Entries</th>
          <th>Newly Added (${escapeHtml(meta.latestUpdateDate)})</th>
        </tr>
      </thead>
      <tbody>
        <tr>
          <td>EU CAHRA</td>
          <td class="text-center">${euStat.uniqueIso.toLocaleString()}</td>
          <td class="text-center">${euStat.aliasCnt.toLocaleString()}</td>
          <td class="text-center">${euStat.total.toLocaleString()}</td>
          <td class="text-center">${euStat.newlyAdded.toLocaleString()}</td>
        </tr>
        <tr>
          <td>US Dodd-Frank</td>
          <td class="text-center">${usStat.uniqueIso.toLocaleString()}</td>
          <td class="text-center">${usStat.aliasCnt.toLocaleString()}</td>
          <td class="text-center">${usStat.total.toLocaleString()}</td>
          <td class="text-center">${usStat.newlyAdded.toLocaleString()}</td>
        </tr>
        <tr class="cahra-rel-total-row">
          <td>Total (Master)</td>
          <td class="text-center">${(euStat.uniqueIso + usStat.uniqueIso).toLocaleString()}</td>
          <td class="text-center">${(euStat.aliasCnt + usStat.aliasCnt).toLocaleString()}</td>
          <td class="text-center">${(euStat.total + usStat.total).toLocaleString()}</td>
          <td class="text-center">${(euStat.newlyAdded + usStat.newlyAdded).toLocaleString()}</td>
        </tr>
      </tbody>
    </table>
    <div class="cahra-rel-note">* Note: ${overlapIso.length} countries (${escapeHtml(overlapNames.join(', '))}) appear in both EU CAHRA and US Dodd-Frank lists.</div>

    <div class="cahra-rel-section-title">${escapeHtml(meta.logHeading)}</div>
    <table class="cahra-rel-table">
      <colgroup>
        <col style="width:15%;">
        <col style="width:10%;">
        <col style="width:13%;">
        <col style="width:24%;">
        <col style="width:38%;">
      </colgroup>
      <thead>
        <tr>
          <th>Category</th>
          <th>Status</th>
          <th>Target Type</th>
          <th>Item / Country</th>
          <th>Details &amp; Rationale</th>
        </tr>
      </thead>
      <tbody>${logRowsHtml}</tbody>
    </table>
  `;

  document.getElementById('cahraReleaseLogModal')?.style.setProperty('display', 'flex');
}

const closeCahraReleaseLogModal = () => document.getElementById('cahraReleaseLogModal')?.style.setProperty('display', 'none');

function renderSocsUnifiedTable() {
  const tbody = document.getElementById('socsUnifiedTableBody');
  if (!tbody) return;

  const isAdmin = isSmelterAdmin();
  const filtered = getUnifiedSocsRows().filter(r => {
    if (socsSettingsMultiFilters.scope.size && !socsSettingsMultiFilters.scope.has(scopeDisplayLabel(r.scope))) return false;
    if (socsSettingsMultiFilters.ddStatus.size && !socsSettingsMultiFilters.ddStatus.has(r.ddStatus || '(blank)')) return false;
    if (socsSettingsMultiFilters.metal.size && !socsSettingsMultiFilters.metal.has(r.metal || '(blank)')) return false;
    if (socsSettingsFilters.cid && !r.cid.toLowerCase().includes(socsSettingsFilters.cid)) return false;
    if (socsSettingsFilters.facilityName && !r.facilityName.toLowerCase().includes(socsSettingsFilters.facilityName)) return false;
    if (socsSettingsFilters.country && !r.country.toLowerCase().includes(socsSettingsFilters.country)) return false;
    if (socsSettingsFilters.remarks && !r.remarks.toLowerCase().includes(socsSettingsFilters.remarks)) return false;
    return true;
  });

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No Smelters of Concern records found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => {
    const canEdit = (isAdmin || r.scope === 'company') && r.id != null;
    const safeIdAttr = escapeHtmlAttr(r.id);
    const actionHtml = canEdit
      ? `<div class="flex-center gap-1"><button type="button" class="btn-row-action ms-act-btn ms-act-edit" data-id="${safeIdAttr}" onclick="openSocsEditModal(this.getAttribute('data-id'))" data-tooltip="Edit">${WS_ACTION_ICONS.edit}</button><button type="button" class="btn-row-action ms-act-btn ms-act-delete" data-id="${safeIdAttr}" onclick="deleteSocsRecord(this.getAttribute('data-id'))" data-tooltip="Delete">${WS_ACTION_ICONS.trash}</button></div>`
      : '';
    return `
      <tr>
        <td class="data-cell text-center text-sm">${i + 1}</td>
        <td class="data-cell text-center text-sm">${scopeDisplayLabel(r.scope)}</td>
        <td class="data-cell text-center font-mono text-sm"><span class="clickable-cid" data-copy="${escapeHtmlAttr(r.cid)}" onclick="copyTextToClipboard(this.getAttribute('data-copy'), this, event)" data-tooltip="Click to copy">${escapeHtml(r.cid)}</span></td>
        <td class="data-cell text-center cell-ellipsis text-sm" title="${escapeHtmlAttr(r.ddStatus)}">${escapeHtml(r.ddStatus)}</td>
        <td class="data-cell text-center cell-ellipsis text-sm" title="${escapeHtmlAttr(r.metal)}">${escapeHtml(r.metal)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.facilityName)}">${escapeHtml(r.facilityName)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.country)}">${escapeHtml(r.country)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.remarks)}">${escapeHtml(r.remarks)}</td>
        <td class="data-cell text-center text-sm" title="${escapeHtmlAttr(r.updated)}">${escapeHtml((r.updated || '').slice(0, 10))}</td>
        <td class="data-cell text-center">${actionHtml}</td>
      </tr>`;
  }).join('');
}

// =========================================================================
// 4. CAHRA & SoCs CRUD / UPLOAD MODALS
// =========================================================================
function onCahraModalScopeChange() {
  const scope = document.getElementById('cahraModalScope')?.value || 'company';
  const typeWrap = document.getElementById('cahraModalTypeWrap');
  if (typeWrap) typeWrap.style.display = scope === 'common' ? 'flex' : 'none';
}

function openCahraEditModal(recordId = null) {
  const isAdmin = isSmelterAdmin();
  const isEdit = recordId != null && recordId !== '';
  const rec = isEdit ? [...cahraCommonRecords, ...cahraUserRecords].find(r => String(r.id) === String(recordId)) : null;
  if (isEdit && !rec) return;
  if (isEdit && rec.scope === 'common' && !isAdmin) return alert('Admin permission required.');

  document.getElementById('cahraModalId').value = isEdit ? String(rec.id) : '';
  document.getElementById('cahraModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('cahraEditModalTitle').textContent = isEdit ? '✏️ Edit CAHRA Country' : '🌍 Add CAHRA Country';
  document.getElementById('cahraEditModalBadge').style.display = isAdmin ? 'inline-flex' : 'none';

  const errEl = document.getElementById('cahraModalErrorMsg');
  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }

  const adminRow = document.getElementById('cahraModalAdminRow');
  const scopeSel = document.getElementById('cahraModalScope');
  const typeSel = document.getElementById('cahraModalType');
  if (isAdmin) {
    if (adminRow) adminRow.style.display = 'grid';
    if (scopeSel) { scopeSel.value = isEdit ? rec.scope : 'common'; scopeSel.disabled = isEdit; }
    if (typeSel) typeSel.value = (isEdit && rec.scope === 'common') ? rec.type : 'EU CAHRA';
    onCahraModalScopeChange();
  } else {
    if (adminRow) adminRow.style.display = 'none';
    if (scopeSel) { scopeSel.value = 'company'; scopeSel.disabled = true; }
  }

  const isoInp = document.getElementById('cahraModalIso');
  const canonInp = document.getElementById('cahraModalCanonical');
  if (isoInp) isoInp.value = isEdit ? (rec.isoAlpha2 || '') : '';
  if (canonInp) canonInp.value = isEdit ? (rec.canonicalCountry || '') : '';

  const countryInp = document.getElementById('cahraModalCountry');
  if (countryInp) { countryInp.value = isEdit ? rec.country : ''; countryInp.rows = isEdit ? 1 : 3; }
  document.getElementById('cahraModalRemarks').value = isEdit ? rec.remarks : '';
  document.getElementById('cahraModalPasteTip').style.display = isEdit ? 'none' : 'block';
  document.getElementById('cahraEditModal')?.style.setProperty('display', 'flex');
  countryInp?.focus();
}

const closeCahraEditModal = () => document.getElementById('cahraEditModal')?.style.setProperty('display', 'none');

async function saveCahraRecord() {
  const sb = getSmelterSupabase();
  if (!sb) return alert('Supabase client is not initialized.');

  const mode = document.getElementById('cahraModalMode')?.value || 'add';
  const recordId = document.getElementById('cahraModalId')?.value || '';
  const isAdmin = isSmelterAdmin();
  const scope = isAdmin ? (document.getElementById('cahraModalScope')?.value || 'company') : 'company';
  const type = scope === 'common' ? (document.getElementById('cahraModalType')?.value || 'EU CAHRA') : 'User-defined';
  const rawIso = trimVal(document.getElementById('cahraModalIso')?.value).toUpperCase();
  const rawCanonical = trimVal(document.getElementById('cahraModalCanonical')?.value).toUpperCase();
  const rawCountry = document.getElementById('cahraModalCountry')?.value || '';
  const rawRemarks = trimVal(document.getElementById('cahraModalRemarks')?.value);
  const errEl = document.getElementById('cahraModalErrorMsg');
  const saveBtn = document.getElementById('btnCahraModalSave');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } };

  if (!rawCountry.trim()) return showErr('Please enter at least one country name.');
  const { companyId, companyName, userId } = await getSmelterCompanyContext();
  if (scope === 'company' && !companyId) return showErr('Missing company_id for User-Defined record.');

  const nowIso = new Date().toISOString();
  const selectCols = 'id, scope, type, company_id, user_id, iso_alpha2, canonical_country, country_name, remarks, updated_at';
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    const mapRow = d => ({
      id: d.id, scope: d.scope, type: normalizeCahraTypeLabel(d.type, d.scope),
      isoAlpha2: trimVal(d.iso_alpha2).toUpperCase(),
      canonicalCountry: trimVal(d.canonical_country).toUpperCase(),
      country: trimVal(d.country_name).toUpperCase(), remarks: cleanVal(d.remarks),
      updated: formatKstDateTime(d.updated_at), userId: trimVal(d.user_id || userId)
    });

    if (mode === 'edit' && recordId) {
      const country = rawCountry.split(/[\r\n\t]+/)[0].trim().toUpperCase();
      if (!country) return showErr('Invalid country name.');
      const payload = {
        iso_alpha2: rawIso || null,
        canonical_country: rawCanonical || null,
        country_name: country,
        remarks: rawRemarks || null,
        user_id: userId,
        updated_at: nowIso
      };
      if (scope === 'common') payload.type = type;
      else payload.company_name = companyName || null;

      const { data, error } = await sb.from('ws_minerals_cahra').update(payload).eq('id', recordId)
        .select(selectCols).single();
      if (error) throw error;

      const list = scope === 'common' ? cahraCommonRecords : cahraUserRecords;
      const idx = list.findIndex(r => String(r.id) === String(recordId));
      if (idx >= 0) list[idx] = mapRow(data);
      else list.push(mapRow(data));
    } else {
      const parsed = [], seen = new Set();
      rawCountry.split(/[\r\n]+/).forEach(line => {
        if (!line.trim()) return;
        const parts = line.split('\t');
        const c = trimVal(parts[0]).toUpperCase();
        if (!c || seen.has(c)) return;
        seen.add(c);
        parsed.push({
          isoAlpha2: rawIso || null,
          canonicalCountry: rawCanonical || null,
          country: c,
          remarks: (parts[1] && parts[1].trim()) ? parts[1].trim() : (rawRemarks || null)
        });
      });
      if (!parsed.length) return showErr('No valid country names found.');

      const targetList = scope === 'common' ? cahraCommonRecords : cahraUserRecords;
      const toInsert = [], toUpdate = [];
      parsed.forEach(item => {
        const existing = targetList.find(r => r.country === item.country && (scope === 'company' || r.type === type));
        if (existing?.id != null) {
          toUpdate.push({
            id: existing.id,
            iso_alpha2: item.isoAlpha2 ?? (existing.isoAlpha2 || null),
            canonical_country: item.canonicalCountry ?? (existing.canonicalCountry || null),
            remarks: item.remarks
          });
        } else {
          toInsert.push({
            scope, type,
            company_id: scope === 'company' ? companyId : null,
            company_name: scope === 'company' ? (companyName || null) : null,
            user_id: userId,
            iso_alpha2: item.isoAlpha2,
            canonical_country: item.canonicalCountry,
            country_name: item.country,
            remarks: item.remarks,
            updated_at: nowIso
          });
        }
      });

      if (toInsert.length) {
        const { data, error } = await sb.from('ws_minerals_cahra').insert(toInsert).select(selectCols);
        if (error) throw error;
        (data || []).forEach(d => targetList.push(mapRow(d)));
      }
      for (const upd of toUpdate) {
        const { data, error } = await sb.from('ws_minerals_cahra')
          .update({ iso_alpha2: upd.iso_alpha2, canonical_country: upd.canonical_country, remarks: upd.remarks, user_id: userId, updated_at: nowIso })
          .eq('id', upd.id).select(selectCols).single();
        if (error) throw error;
        const idx = targetList.findIndex(r => String(r.id) === String(upd.id));
        if (idx >= 0) targetList[idx] = mapRow(data);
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
  if (!sb || recordId == null) return;
  const rec = [...cahraCommonRecords, ...cahraUserRecords].find(r => String(r.id) === String(recordId));
  if (!rec) return;
  if (rec.scope === 'common' && !isSmelterAdmin()) return alert('Admin permission required.');
  if (!confirm(`Delete [${scopeDisplayLabel(rec.scope)} / ${rec.type}] ${rec.country}?`)) return;

  try {
    const { error } = await sb.from('ws_minerals_cahra').delete().eq('id', recordId);
    if (error) throw error;
    if (rec.scope === 'common') cahraCommonRecords = cahraCommonRecords.filter(r => String(r.id) !== String(recordId));
    else cahraUserRecords = cahraUserRecords.filter(r => String(r.id) !== String(recordId));
    await syncAfterCahraMutation();
  } catch (e) {
    console.error('deleteCahraRecord error:', e);
    alert(e?.message || 'Failed to delete record.');
  }
}

function openCahraUploadModal() {
  if (!isSmelterAdmin()) return alert('Admin permission required.');
  parsedCahraUploadPayload = null;
  const inp = document.getElementById('cahraExcelFileInput'); if (inp) inp.value = '';
  document.getElementById('cahraDropZone')?.classList.remove('is-dragover', 'has-file');
  document.getElementById('cahraDropZoneTitle').innerHTML = 'Drag &amp; drop <code>CAHRA_List_*.xlsx</code> here';
  document.getElementById('cahraDropZoneSub').textContent = 'or click to browse file (uses the exact format exported by Download)';
  ['cahraUploadSummaryBox', 'cahraUploadStatusBox'].forEach(id => { const el = document.getElementById(id); if (el) { el.innerHTML = ''; el.style.display = 'none'; } });
  const subBtn = document.getElementById('btnCahraUploadSubmit');
  if (subBtn) { subBtn.style.display = 'none'; subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  document.getElementById('cahraUploadModal')?.style.setProperty('display', 'flex');
}

function closeCahraUploadModal() {
  parsedCahraUploadPayload = null;
  document.getElementById('cahraUploadModal')?.style.setProperty('display', 'none');
}

const handleCahraDragOver = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('cahraDropZone')?.classList.add('is-dragover'); };
const handleCahraDragLeave = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('cahraDropZone')?.classList.remove('is-dragover'); };
const handleCahraDrop = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('cahraDropZone')?.classList.remove('is-dragover'); if (e.dataTransfer?.files?.[0]) parseCahraUploadFile(e.dataTransfer.files[0]); };
const handleCahraExcelFileInput = e => { if (e.target?.files?.[0]) parseCahraUploadFile(e.target.files[0]); };

function parseCahraUploadFile(file) {
  const sumBox = document.getElementById('cahraUploadSummaryBox');
  const statBox = document.getElementById('cahraUploadStatusBox');
  const subBtn = document.getElementById('btnCahraUploadSubmit');
  parsedCahraUploadPayload = null;
  if (subBtn) subBtn.style.display = 'none';
  if (statBox) statBox.style.display = 'none';

  const showErr = msg => { if (sumBox) { sumBox.style.display = 'block'; sumBox.innerHTML = `<span class="text-danger font-semibold">⚠️ ${escapeHtml(msg)}</span>`; } };
  if (typeof XLSX === 'undefined') return showErr('Excel parser library is not loaded.');
  if (!/\.xlsx$/i.test(file.name)) return showErr('Please upload a valid .xlsx file.');

  const reader = new FileReader();
  reader.onload = ev => {
    try {
      const wb = XLSX.read(new Uint8Array(ev.target.result), { type: 'array' });
      const sheetName = wb.SheetNames.includes('CAHRAs') ? 'CAHRAs' : wb.SheetNames[0];
      const aoa = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, defval: '' });
      if (!aoa.length) return showErr('The uploaded sheet is empty.');

      let headerRowIdx = -1, colMap = { scope: -1, type: -1, iso: -1, canonical: -1, country: -1, remarks: -1 };
      for (let i = 0; i < Math.min(aoa.length, 10); i++) {
        const norm = aoa[i].map(c => trimVal(c).toLowerCase());
        const cIdx = norm.findIndex(h => h === 'country' || h === 'country name' || h === 'country_name');
        if (cIdx !== -1) {
          headerRowIdx = i;
          colMap = {
            country: cIdx,
            scope: norm.indexOf('scope'),
            type: norm.indexOf('type'),
            iso: norm.findIndex(h => h === 'iso-2' || h === 'iso alpha-2' || h === 'iso_alpha2' || h === 'iso'),
            canonical: norm.findIndex(h => h === 'canonical country' || h === 'canonical_country'),
            remarks: norm.indexOf('remarks')
          };
          break;
        }
      }
      if (headerRowIdx === -1) return showErr('Header row with "Country" column was not found.');

      const commonItems = [], companyItems = [], seenKeys = new Set();
      let duplicateCount = 0;
      for (let r = headerRowIdx + 1; r < aoa.length; r++) {
        const row = aoa[r];
        if (!row?.length) continue;
        const country = trimVal(row[colMap.country]).toUpperCase();
        if (!country) continue;

        const rawScope = colMap.scope >= 0 ? trimVal(row[colMap.scope]).toLowerCase() : 'common';
        const scope = (rawScope.includes('user') || rawScope === 'company') ? 'company' : 'common';
        const type = normalizeCahraTypeLabel(colMap.type >= 0 ? row[colMap.type] : '', scope);
        const isoAlpha2 = colMap.iso >= 0 ? trimVal(row[colMap.iso]).toUpperCase() : '';
        const canonicalCountry = colMap.canonical >= 0 ? trimVal(row[colMap.canonical]).toUpperCase() : '';
        const remarks = colMap.remarks >= 0 ? cleanVal(row[colMap.remarks]) : '';
        const dedupKey = `${scope}|${type}|${country}`;
        if (seenKeys.has(dedupKey)) { duplicateCount++; continue; }
        seenKeys.add(dedupKey);

        (scope === 'common' ? commonItems : companyItems).push({
          scope, type,
          isoAlpha2: isoAlpha2 || null,
          canonicalCountry: canonicalCountry || null,
          country,
          remarks: remarks || null
        });
      }
      if (!commonItems.length && !companyItems.length) return showErr('No valid CAHRA rows found in the uploaded file.');

      parsedCahraUploadPayload = { commonItems, companyItems };
      document.getElementById('cahraDropZone')?.classList.add('has-file');
      document.getElementById('cahraDropZoneTitle').innerHTML = `📄 <strong>${escapeHtml(file.name)}</strong>`;
      document.getElementById('cahraDropZoneSub').textContent = `Sheet: "${sheetName}" — Ready to refresh`;

      const euCnt = commonItems.filter(i => i.type === 'EU CAHRA').length;
      const usCnt = commonItems.filter(i => i.type === 'US Dodd-Frank').length;
      const lines = [];
      if (commonItems.length) lines.push(`• <strong>Common (Master):</strong> Replace ${cahraCommonRecords.length} existing → <strong>${commonItems.length}</strong> new (EU CAHRA: ${euCnt}, US Dodd-Frank: ${usCnt})`);
      if (companyItems.length) lines.push(`• <strong>User-Defined:</strong> Replace ${cahraUserRecords.length} existing → <strong>${companyItems.length}</strong> new`);
      if (duplicateCount > 0) lines.push(`• <span class="text-muted">Skipped ${duplicateCount} duplicate row(s) in file</span>`);

      if (sumBox) { sumBox.style.display = 'block'; sumBox.innerHTML = `<div class="font-semibold mb-1">Preview Summary</div>${lines.join('<br>')}`; }
      if (subBtn) subBtn.style.display = 'inline-flex';
    } catch (err) {
      console.error('parseCahraUploadFile error:', err);
      showErr(err?.message || 'Failed to parse Excel file.');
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
  if (companyItems.length && !companyId) return alert('Missing company_id for User-Defined records.');

  const subBtn = document.getElementById('btnCahraUploadSubmit');
  const statBox = document.getElementById('cahraUploadStatusBox');
  if (subBtn) { subBtn.disabled = true; subBtn.textContent = 'Refreshing...'; }
  if (statBox) { statBox.className = 'ew-upload-status is-info'; statBox.textContent = 'Synchronizing records with database...'; statBox.style.display = 'block'; }

  const nowIso = new Date().toISOString();
  const selectCols = 'id, scope, type, company_id, user_id, iso_alpha2, canonical_country, country_name, remarks, updated_at';
  const mapRow = (d, scope) => ({
    id: d.id, scope, type: scope === 'common' ? normalizeCahraTypeLabel(d.type, 'common') : 'User-defined',
    isoAlpha2: trimVal(d.iso_alpha2).toUpperCase(),
    canonicalCountry: trimVal(d.canonical_country).toUpperCase(),
    country: trimVal(d.country_name).toUpperCase(), remarks: cleanVal(d.remarks),
    updated: formatKstDateTime(d.updated_at), userId: trimVal(d.user_id || userId)
  });

  try {
    if (commonItems.length) {
      const { error: delErr } = await sb.from('ws_minerals_cahra').delete().eq('scope', 'common');
      if (delErr) throw delErr;
      const { data, error: insErr } = await sb.from('ws_minerals_cahra')
        .insert(commonItems.map(i => ({ scope: 'common', type: i.type, company_id: null, company_name: null, user_id: userId, iso_alpha2: i.isoAlpha2, canonical_country: i.canonicalCountry, country_name: i.country, remarks: i.remarks, updated_at: nowIso })))
        .select(selectCols);
      if (insErr) throw insErr;
      cahraCommonRecords = (data || []).map(d => mapRow(d, 'common'));
    }

    if (companyItems.length) {
      const { error: delErr } = await sb.from('ws_minerals_cahra').delete().eq('scope', 'company').eq('company_id', companyId);
      if (delErr) throw delErr;
      const { data, error: insErr } = await sb.from('ws_minerals_cahra')
        .insert(companyItems.map(i => ({ scope: 'company', type: 'User-defined', company_id: companyId, company_name: companyName || null, user_id: userId, iso_alpha2: i.isoAlpha2, canonical_country: i.canonicalCountry, country_name: i.country, remarks: i.remarks, updated_at: nowIso })))
        .select(selectCols);
      if (insErr) throw insErr;
      cahraUserRecords = (data || []).map(d => mapRow(d, 'company'));
    }

    await syncAfterCahraMutation();
    closeCahraUploadModal();
  } catch (e) {
    console.error('submitCahraParsedUpload error:', e);
    if (statBox) { statBox.className = 'ew-upload-status is-error'; statBox.textContent = `❌ ${e?.message || 'Upload failed.'}`; statBox.style.display = 'block'; }
    if (subBtn) { subBtn.disabled = false; subBtn.textContent = 'Confirm & Refresh DB'; }
  }
}

function openSocsEditModal(recordId = null) {
  const isAdmin = isSmelterAdmin();
  const isEdit = recordId != null && recordId !== '';
  const rec = isEdit ? [...socsCommonRecords, ...socsUserRecords].find(r => String(r.id) === String(recordId)) : null;
  if (isEdit && !rec) return;
  if (isEdit && rec.scope === 'common' && !isAdmin) return alert('Admin permission required.');

  document.getElementById('socsModalId').value = isEdit ? String(rec.id) : '';
  document.getElementById('socsModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('socsEditModalTitle').textContent = isEdit ? '✏️ Edit Smelter of Concern (SoC)' : '📋 Add Smelter of Concern (SoC)';
  document.getElementById('socsEditModalBadge').style.display = isAdmin ? 'inline-flex' : 'none';

  const errEl = document.getElementById('socsModalErrorMsg');
  if (errEl) { errEl.textContent = ''; errEl.style.display = 'none'; }

  const scopeWrap = document.getElementById('socsModalScopeWrap');
  const scopeSel = document.getElementById('socsModalScope');
  if (scopeWrap) scopeWrap.style.display = isAdmin ? 'flex' : 'none';
  if (scopeSel) { scopeSel.value = isAdmin ? (isEdit ? rec.scope : 'common') : 'company'; scopeSel.disabled = !isAdmin || isEdit; }

  const cidInp = document.getElementById('socsModalCid');
  if (cidInp) { cidInp.value = isEdit ? rec.cid : ''; cidInp.rows = isEdit ? 1 : 3; }
  document.getElementById('socsModalRemarks').value = isEdit ? rec.remarks : '';
  document.getElementById('socsModalPasteTip').style.display = isEdit ? 'none' : 'block';
  document.getElementById('socsEditModal')?.style.setProperty('display', 'flex');
  cidInp?.focus();
}

const closeSocsEditModal = () => document.getElementById('socsEditModal')?.style.setProperty('display', 'none');

async function saveSocsRecord() {
  const sb = getSmelterSupabase();
  if (!sb) return alert('Supabase client is not initialized.');

  const mode = document.getElementById('socsModalMode')?.value || 'add';
  const recordId = document.getElementById('socsModalId')?.value || '';
  const isAdmin = isSmelterAdmin();
  const scope = isAdmin ? (document.getElementById('socsModalScope')?.value || 'company') : 'company';
  const rawCid = document.getElementById('socsModalCid')?.value || '';
  const rawRemarks = trimVal(document.getElementById('socsModalRemarks')?.value);
  const errEl = document.getElementById('socsModalErrorMsg');
  const saveBtn = document.getElementById('btnSocsModalSave');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } };

  if (!rawCid.trim()) return showErr('Please enter at least one CID.');
  const { companyId, companyName, userId } = await getSmelterCompanyContext();
  if (scope === 'company' && !companyId) return showErr('Missing company_id for User-Defined record.');

  const nowIso = new Date().toISOString();
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    const mapRow = d => ({
      id: d.id, scope: d.scope, cid: trimVal(d.cid).toUpperCase(),
      metal: cleanVal(d.metal), facilityName: cleanVal(d.facility_name), country: cleanVal(d.country),
      remarks: cleanVal(d.remarks), updated: formatKstDateTime(d.updated_at), userId: trimVal(d.user_id || userId)
    });

    if (mode === 'edit' && recordId) {
      const cid = rawCid.split(/[\r\n\t]+/)[0].trim().toUpperCase();
      if (!cid) return showErr('Invalid CID.');
      const mInfo = findMasterFacilityByCid(cid);
      const payload = { cid, metal: mInfo?.metal || null, facility_name: mInfo?.facilityName || null, country: mInfo?.country || null, remarks: rawRemarks || null, user_id: userId, updated_at: nowIso };
      if (scope === 'company') payload.company_name = companyName || null;

      const { data, error } = await sb.from('ws_minerals_socs').update(payload).eq('id', recordId)
        .select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at').single();
      if (error) throw error;

      const list = scope === 'common' ? socsCommonRecords : socsUserRecords;
      const idx = list.findIndex(r => String(r.id) === String(recordId));
      if (idx >= 0) list[idx] = mapRow(data);
      else list.push(mapRow(data));
    } else {
      const parsed = [], seen = new Set();
      rawCid.split(/[\r\n]+/).forEach(line => {
        if (!line.trim()) return;
        const parts = line.split('\t');
        const cid = trimVal(parts[0]).toUpperCase();
        if (!cid || seen.has(cid)) return;
        seen.add(cid);
        parsed.push({ cid, remarks: (parts[1] && parts[1].trim()) ? parts[1].trim() : (rawRemarks || null) });
      });
      if (!parsed.length) return showErr('No valid CIDs found.');

      const commonCidSet = new Set(socsCommonRecords.map(r => r.cid));
      const targetList = scope === 'common' ? socsCommonRecords : socsUserRecords;
      const toInsert = [], toUpdate = [];
      let skipped = 0;

      parsed.forEach(item => {
        if (scope === 'company' && commonCidSet.has(item.cid)) { skipped++; return; }
        const existing = targetList.find(r => r.cid === item.cid);
        const mInfo = findMasterFacilityByCid(item.cid);
        if (existing?.id != null) {
          toUpdate.push({ id: existing.id, metal: mInfo?.metal || existing.metal || null, facility_name: mInfo?.facilityName || existing.facilityName || null, country: mInfo?.country || existing.country || null, remarks: item.remarks });
        } else {
          toInsert.push({ scope, company_id: scope === 'company' ? companyId : null, company_name: scope === 'company' ? (companyName || null) : null, user_id: userId, cid: item.cid, metal: mInfo?.metal || null, facility_name: mInfo?.facilityName || null, country: mInfo?.country || null, remarks: item.remarks, updated_at: nowIso });
        }
      });

      if (!toInsert.length && !toUpdate.length && skipped > 0) {
        return showErr(`Skipped ${skipped} CID(s): already registered in Common (Master) list.`);
      }

      if (toInsert.length) {
        const { data, error } = await sb.from('ws_minerals_socs').insert(toInsert).select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at');
        if (error) throw error;
        (data || []).forEach(d => targetList.push(mapRow(d)));
      }
      for (const upd of toUpdate) {
        const { data, error } = await sb.from('ws_minerals_socs').update({ metal: upd.metal, facility_name: upd.facility_name, country: upd.country, remarks: upd.remarks, user_id: userId, updated_at: nowIso }).eq('id', upd.id).select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at').single();
        if (error) throw error;
        const idx = targetList.findIndex(r => String(r.id) === String(upd.id));
        if (idx >= 0) targetList[idx] = mapRow(data);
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
  if (!sb || recordId == null) return;
  const rec = [...socsCommonRecords, ...socsUserRecords].find(r => String(r.id) === String(recordId));
  if (!rec) return;
  if (rec.scope === 'common' && !isSmelterAdmin()) return alert('Admin permission required.');
  if (!confirm(`Delete [${scopeDisplayLabel(rec.scope)}] ${rec.cid}?`)) return;

  try {
    const { error } = await sb.from('ws_minerals_socs').delete().eq('id', recordId);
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
// 5. SUB-TAB SWITCHER & NORMALIZERS
// =========================================================================
const toggleSmelterAuditSection = () => toggleSection('smelterAuditSummaryBody', 'smelterAuditToggleIcon', 'block');
const toggleSmelterLevelMetalSection = () => toggleSection('smelterLevelMetalSummaryBody', 'smelterLevelMetalToggleIcon', 'flex');

function switchSmelterSubTab(tab, btnElem) {
  document.querySelectorAll('#viewSmelter .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewSmelter .smelter-sub-pane').forEach(p => p.classList.remove('active'));
  const cap = tab.charAt(0).toUpperCase() + tab.slice(1);
  (btnElem || document.getElementById(`btnSmelterTab${cap}`))?.classList.add('active');
  document.getElementById(`smelterSubPane${cap}`)?.classList.add('active');

  if (tab === 'intelligence') {
    updateSmelterDashboardCounts();
    renderSmelterHistoryTable();
  } else if (tab === 'analysis') document.getElementById('smelterAnalysisInput')?.focus();
}

function normalizeCellValue(_colIdx, val) {
  const s = cleanVal(val);
  if (!s) return '';
  const map = { 'in operation': 'In Operation', 'pinch point': 'Pinch Point', downstream: 'Downstream', upstream: 'Upstream', mine: 'Mine' };
  return map[s.toLowerCase()] || s;
}

const normalizeRmapStatus = s => {
  const str = cleanVal(s);
  if (!str || /^standard$|^identified$/i.test(str)) return 'Identified';
  if (/conform/i.test(str)) return 'Conformant';
  if (/active|participat/i.test(str)) return 'Active';
  if (/remove/i.test(str)) return 'Removed';
  return str;
};

// =========================================================================
// 6. INDEXEDDB & SUPABASE SYNC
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
    } catch (e) { res(null); }
  });
}

function buildRecentSmelterHistoryDiffs(rawSnapshots = []) {
  if (!Array.isArray(rawSnapshots) || rawSnapshots.length < 2) return [];
  const asc = [...rawSnapshots].sort((a, b) => Number(a.id) - Number(b.id));
  const result = [];
  const recentChangeDates = new Set();

  for (let i = asc.length - 1; i >= 1; i--) {
    const curr = asc[i];
    const prev = asc[i - 1];
    const rowDiffs = [];

    for (const m of SMELTER_HISTORY_METRICS) {
      const vp = prev[m.key];
      const vc = curr[m.key];
      if (vp === null || vp === undefined || vp === '' || vc === null || vc === undefined || vc === '') continue;
      const numPrev = Number(vp);
      const numCurr = Number(vc);
      if (!Number.isNaN(numPrev) && !Number.isNaN(numCurr) && numPrev !== numCurr) {
        rowDiffs.push({
          category: m.category,
          metric: m.label,
          before: numPrev,
          after: numCurr,
          diff: numCurr - numPrev
        });
      }
    }

    if (rowDiffs.length) {
      const harvestDate = formatKstDateTime(curr.logged_at);
      const dateOnly = harvestDate.slice(0, 10);
      if (!recentChangeDates.has(dateOnly) && recentChangeDates.size >= 5) break;
      recentChangeDates.add(dateOnly);
      rowDiffs.forEach(d => result.push({ harvestDate, ...d }));
    }
  }
  return result;
}

async function saveSmelterToDB(headers, rows, lastUpdated, socHeaders = [], socRows = [], cahraCommon = [], historyDiffs = []) {
  try {
    const db = await openSmelterDB();
    if (!db) return;
    const cleanRows = rows.map(r => {
      if (Array.isArray(r)) return r.slice();
      const { _norm, _cahra, _rmap, _socs, ...cleanRow } = r;
      return cleanRow;
    });
    await new Promise(res => {
      const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readwrite');
      const st = tx.objectStore('smelters');
      st.clear();
      st.put({ id: 'payload', headers, lastUpdated, historyDiffs, rows: cleanRows });
      tx.objectStore('socs').clear();
      tx.objectStore('socs').put({ id: 'soc_data', headers: socHeaders, rows: socRows, records: socsCommonRecords });
      tx.objectStore('cahra').clear();
      tx.objectStore('cahra').put({ id: 'cahra_common_data', rows: cahraCommon });
      tx.oncomplete = () => res();
      tx.onerror = () => res();
    });
  } catch (e) {}
}

async function loadSmelterFromDB() {
  try {
    const db = await openSmelterDB();
    if (!db) return null;
    return new Promise(res => {
      const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readonly');
      let payloadRes = null, smelterRes = null, socRes = null, cahraRes = null;
      const st = tx.objectStore('smelters');
      st.get('payload').onsuccess = e => { payloadRes = e.target.result || null; };
      tx.objectStore('socs').get('soc_data').onsuccess = e => { socRes = e.target.result || null; };
      tx.objectStore('cahra').get('cahra_common_data').onsuccess = e => { cahraRes = e.target.result || null; };
      tx.oncomplete = () => {
        if (payloadRes?.rows?.length) {
          return res({
            headers: payloadRes.headers || [],
            lastUpdated: payloadRes.lastUpdated || '',
            historyDiffs: Array.isArray(payloadRes.historyDiffs) ? payloadRes.historyDiffs : [],
            rows: payloadRes.rows,
            socHeaders: socRes?.headers || [], socRows: socRes?.rows || [], socRecords: socRes?.records || null,
            cahraCommonRows: cahraRes?.rows || []
          });
        }
        // Fallback for legacy row-by-row cache
        const fallbackTx = db.transaction(['smelters'], 'readonly');
        fallbackTx.objectStore('smelters').getAll().onsuccess = ev => { smelterRes = ev.target.result || []; };
        fallbackTx.oncomplete = () => {
          if (!smelterRes?.length) return res(null);
          const meta = smelterRes.find(i => i.id === 'metadata');
          res({
            headers: meta?.headers || [],
            lastUpdated: meta?.lastUpdated || '',
            historyDiffs: Array.isArray(meta?.historyDiffs) ? meta.historyDiffs : [],
            rows: smelterRes.filter(i => i.id !== 'metadata' && i.id !== 'payload').map(i => i.rowData).filter(Boolean),
            socHeaders: socRes?.headers || [], socRows: socRes?.rows || [], socRecords: socRes?.records || null,
            cahraCommonRows: cahraRes?.rows || []
          });
        };
        fallbackTx.onerror = () => res(null);
      };
      tx.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearSmelterIndexedDB() {
  try {
    const db = await openSmelterDB();
    if (db) {
      const tx = db.transaction(['smelters', 'socs', 'cahra'], 'readwrite');
      ['smelters', 'socs', 'cahra'].forEach(s => tx.objectStore(s).clear());
    }
  } catch (e) {}
}

function findHeaderColIdx(kws) {
  for (const kw of kws) {
    const cleanKw = kw.toLowerCase().replace(/[^a-z0-9]/g, '');
    const idx = consolidatedHeaderStore.findIndex(h => String(h || '').toLowerCase().replace(/[^a-z0-9]/g, '').includes(cleanKw));
    if (idx !== -1) return idx;
  }
  return -1;
}

function buildHeaderIndexMap() {
  const pick = (kws, fallback) => { const idx = findHeaderColIdx(kws); return idx !== -1 ? idx : fallback; };
  headerIdxMap = {
    source: findHeaderColIdx(['source']),
    metal: pick(['metal'], 2),
    cid: pick(['cid', 'facilityid', 'smelterid'], 3),
    op: pick(['facilityoperationalstatus', 'operationstatus', 'operationalstatus', 'operation'], 4),
    level: pick(['supplychainlevel', 'level'], 5),
    name: pick(['standardfacilityname', 'standardsmeltername', 'facilityname', 'smeltername'], 7),
    country: pick(['countrylocation', 'country'], 8),
    ref: pick(['smelterreference', 'reference'], 9),
    city: pick(['city'], 10),
    state: pick(['stateprovince', 'state'], 11),
    rmap: pick(['ddstatus', 'dd', 'auditstatus', 'rmapstatus', 'assessmentprogramstatus', 'programstatus', 'conformance', 'rmap'], 12),
    audit: pick(['lastaudit', 'audit', 'cycle'], 13)
  };
}
const getColIndex = key => headerIdxMap[key] ?? -1;

function memoizeAndDeduplicateSmelterRows(rawRows) {
  if (!Array.isArray(rawRows) || !rawRows.length) return [];
  buildHeaderIndexMap();
  const idCol = getColIndex('cid'), metalIdx = getColIndex('metal'), levelIdx = getColIndex('level');
  const cIdx = getColIndex('country'), rmapIdx = getColIndex('rmap');
  const seen = new Set(), result = [];
  const masterIdsSet = new Set(socMasterRows.map(r => trimVal(r[0]).toUpperCase()).filter(Boolean));

  rawRows.forEach(r => {
    const cid = trimVal(r[idCol]).toUpperCase();
    if (!cid || cid === '-' || !seen.has(cid)) {
      if (cid && cid !== '-') seen.add(cid);
      const row = Array.isArray(r) ? [...r] : Object.values(r);
      row._cahra = hasMineralsAccess() ? determineCahraClassification(row[cIdx]) : '-';
      row._rmap = normalizeRmapStatus(row[rmapIdx]);
      row._socs = hasMineralsAccess()
        ? (masterIdsSet.has(cid) ? 'Common' : (activeUserDefinedSocsMap.has(cid) ? 'User-defined' : '-'))
        : '-';
      row._norm = {};
      result.push(row);
    }
  });

  const cmpAscBlankLast = (a, b) => {
    const va = cleanVal(a), vb = cleanVal(b);
    if (!va && !vb) return 0;
    if (!va) return 1;
    if (!vb) return -1;
    return va.localeCompare(vb, undefined, { numeric: true, sensitivity: 'base' });
  };

  result.sort((a, b) =>
    cmpAscBlankLast(a[metalIdx], b[metalIdx]) ||
    cmpAscBlankLast(a[idCol], b[idCol]) ||
    cmpAscBlankLast(normalizeCellValue(levelIdx, a[levelIdx]), normalizeCellValue(levelIdx, b[levelIdx])) ||
    cmpAscBlankLast(a._rmap, b._rmap)
  );
  result.forEach((row, idx) => { row[0] = idx + 1; });
  return result;
}

async function initSmelterModule() {
  const canMinerals = hasMineralsAccess();
  if (canMinerals) {
    loadSavedCahraConfig();
    loadSavedUserSocsConfig();
  }
  buildHeaderIndexMap();

  const cached = await loadSmelterFromDB();
  if (cached?.rows?.length) {
    consolidatedHeaderStore = cached.headers?.length >= 12 ? cached.headers : consolidatedHeaderStore;
    buildHeaderIndexMap();
    if (canMinerals && cached.cahraCommonRows?.length) processCahraCommonData(cached.cahraCommonRows);
    consolidatedDataStore = memoizeAndDeduplicateSmelterRows(cached.rows);
    window.consolidatedDataStore = consolidatedDataStore;
    rebuildSmelterMasterCidMap();
    smelterCurrentLastUpdated = cached.lastUpdated || '';
    smelterHistoryRows = cached.historyDiffs || [];

    if (canMinerals) {
      if (cached.socRecords?.length || cached.socRows?.length) processSoCsData(cached.socHeaders, cached.socRows, cached.socRecords);
      else updateMergedSocsSet();
      updateCahraModalUI();
    }
    renderSmelterViewerTable();
    filterSmelterTableRows();
    renderSmelterHistoryTable();
    fetchSmelterData('', false);
  } else {
    if (canMinerals) {
      updateCahraModalUI();
      updateMergedSocsSet();
    }
    await fetchSmelterData('', true);
  }
}

async function fetchMineralsRiskConfigs() {
  const sb = getSmelterSupabase();
  if (!sb || !hasMineralsAccess()) return;
  loadSavedCahraConfig();
  loadSavedUserSocsConfig();
  const { companyId, userId: currentUserId } = await getSmelterCompanyContext();

  try {
    const [cahraRes, socsRes] = await Promise.all([
      sb.from('ws_minerals_cahra').select('id, scope, type, company_id, user_id, iso_alpha2, canonical_country, country_name, remarks, updated_at'),
      sb.from('ws_minerals_socs').select('id, scope, company_id, user_id, cid, metal, facility_name, country, remarks, updated_at')
    ]);

    const cahraRows = Array.isArray(cahraRes.data) ? cahraRes.data : [];
    const cahraCommonRows = cahraRows.filter(r => r.scope === 'common').map(r => ({
      id: r.id, scope: 'common', type: r.type,
      isoAlpha2: r.iso_alpha2 || '', canonicalCountry: r.canonical_country || '',
      country: r.country_name, remarks: r.remarks,
      updated: formatKstDateTime(r.updated_at), userId: r.user_id || ''
    }));
    const userCahraItems = companyId ? cahraRows.filter(r => r.scope === 'company' && r.company_id === companyId).map(r => ({
      id: r.id, scope: 'company', type: 'User-defined', userId: r.user_id || currentUserId,
      isoAlpha2: r.iso_alpha2 || '', canonicalCountry: r.canonical_country || '',
      country: r.country_name, updated: formatKstDateTime(r.updated_at), remarks: r.remarks
    })) : [];
    processCahraCommonData(cahraCommonRows);
    processUserCahraData(userCahraItems);

    const socsRows = Array.isArray(socsRes.data) ? socsRes.data : [];
    const socCommonRecords = socsRows.filter(r => r.scope === 'common').map(r => ({
      id: r.id, scope: 'common', cid: r.cid, metal: r.metal, facilityName: r.facility_name,
      country: r.country, remarks: r.remarks, updated: formatKstDateTime(r.updated_at), userId: r.user_id || ''
    }));
    const socCommonRows = socCommonRecords.map(r => [r.cid || '-', r.metal || '-', r.facilityName || '-', r.country || '-', r.remarks || '-']);
    const userSocItems = companyId ? socsRows.filter(r => r.scope === 'company' && r.company_id === companyId).map(r => ({
      id: r.id, scope: 'company', userId: r.user_id || currentUserId, cid: r.cid, metal: r.metal,
      facilityName: r.facility_name, country: r.country, updated: formatKstDateTime(r.updated_at), remarks: r.remarks
    })) : [];
    processSoCsData(['CID', 'Metal', 'Name', 'Country', 'Remarks'], socCommonRows, socCommonRecords);
    processUserSoCsData(userSocItems);
    await updateSmelterSettingsCacheInDB();
    if (window.MineralsSuite?.invalidateSmelterCache) window.MineralsSuite.invalidateSmelterCache();
  } catch (e) {
    console.error('fetchMineralsRiskConfigs error:', e);
  }
}

async function fetchSmelterRowsFromSupabase() {
  const sb = getSmelterSupabase();
  if (!sb) throw new Error('Supabase client is not initialized.');
  const { data: rowsObj, error } = await sb.from('ws_smelter_log').select('*').range(0, 4999);
  if (error) throw error;
  if (!Array.isArray(rowsObj) || !rowsObj.length) return { headers: [], rows: [] };
  const headers = Object.keys(rowsObj[0]);
  return { headers, rows: rowsObj.map(obj => headers.map(h => obj[h] ?? '')) };
}

async function fetchSmelterData() {
  if (smelterIsFetching) return;
  const sb = getSmelterSupabase();
  if (!sb) return;

  smelterIsFetching = true;
  const canMinerals = hasMineralsAccess();
  if (canMinerals) {
    loadSavedCahraConfig();
    loadSavedUserSocsConfig();
  } else {
    cahraCommonRecords = []; cahraUserRecords = [];
    socsCommonRecords = []; socsUserRecords = [];
    rebuildCahraAnalysisSets();
    rebuildSocsDerivedStores();
  }

  try {
    const [supaData, histRes] = await Promise.all([
      fetchSmelterRowsFromSupabase(),
      sb.from('ws_smelter_summary_history')
        .select('id, logged_at, cmrt, emrt, amrt, revision, eligible, public, total, unique_id, conformant, active, identified, removed, others')
        .order('id', { ascending: false })
        .limit(200),
      canMinerals ? fetchMineralsRiskConfigs() : Promise.resolve()
    ]);

    const rawHistoryRows = Array.isArray(histRes?.data) ? histRes.data : [];
    const latestLoggedAt = rawHistoryRows[0]?.logged_at;
    smelterCurrentLastUpdated = latestLoggedAt ? formatKstDateTime(latestLoggedAt) : formatKstDateTime(new Date());
    smelterHistoryRows = buildRecentSmelterHistoryDiffs(rawHistoryRows);
    renderSmelterHistoryTable();

    if (supaData.rows.length) {
      consolidatedHeaderStore = supaData.headers;
      buildHeaderIndexMap();
      consolidatedDataStore = memoizeAndDeduplicateSmelterRows(supaData.rows);
      window.consolidatedDataStore = consolidatedDataStore;
      rebuildSmelterMasterCidMap();

      await saveSmelterToDB(consolidatedHeaderStore, supaData.rows, smelterCurrentLastUpdated, socMasterHeaders, socMasterRows, canMinerals ? cahraCommonRecords : [], smelterHistoryRows);
      renderSmelterViewerTable();
      filterSmelterTableRows();
      if (canMinerals && window.MineralsSuite?.invalidateSmelterCache) window.MineralsSuite.invalidateSmelterCache();
    }
    return { status: 'success', lastUpdated: smelterCurrentLastUpdated };
  } catch (e) {
    console.error('fetchSmelterData error:', e);
  } finally {
    smelterIsFetching = false;
  }
}

// =========================================================================
// 7. DASHBOARD & MASTER TABLE
// =========================================================================
function renderDashboardSegment(colIdx, colorMap, barWrapId, chipsWrapId, totalLabelId) {
  const rows = getSmelterAvailableRows(colIdx);
  const countMap = {};
  rows.forEach(r => {
    const v = cleanVal(getRowCellValue(r, colIdx)) || 'Unassigned';
    countMap[v] = (countMap[v] || 0) + 1;
  });

  const total = rows.length || 1;
  const filterSet = smelterMultiSelectFilters[String(colIdx)] || new Set();
  const sorted = Object.entries(countMap).sort((a, b) => b[1] - a[1]);

  let barHtml = '', chipsHtml = '';
  sorted.forEach(([tag, count], idx) => {
    const color = colorMap[tag] || PALETTE[idx % PALETTE.length];
    const pct = ((count / total) * 100).toFixed(1);
    barHtml += `<div class="p-segment" style="width:${(count / total) * 100}%; background:${color};" title="${escapeHtmlAttr(tag)}: ${count.toLocaleString()} (${pct}%)"></div>`;
    const isActive = filterSet.has(tag) || (tag === 'Unassigned' && filterSet.has('(blank)'));
    chipsHtml += `<span class="insight-chip tag ${isActive ? 'active' : ''}" data-col="${colIdx}" data-tag="${escapeHtmlAttr(tag)}" onclick="toggleSmelterDashboardFilter(${colIdx}, this.getAttribute('data-tag'))"><span class="legend-dot" style="background:${color}; margin-right:4px;"></span><strong>${escapeHtml(tag)}</strong> <span class="insight-chip-badge">${count.toLocaleString()} (${pct}%)</span></span>`;
  });

  const barEl = document.getElementById(barWrapId); if (barEl && barHtml) barEl.innerHTML = barHtml;
  const chipsEl = document.getElementById(chipsWrapId); if (chipsEl) chipsEl.innerHTML = chipsHtml;
  const totEl = document.getElementById(totalLabelId); if (totEl) totEl.textContent = `${rows.length.toLocaleString()} facilities`;
}

function renderSmelterAuditMultiRows() {
  const container = document.getElementById('smelterAuditContainer');
  if (!container) return;

  buildHeaderIndexMap();
  const rmapIdx = getColIndex('rmap'), srcIdx = getColIndex('source');
  const filterSet = smelterMultiSelectFilters[String(rmapIdx)] || new Set();
  const colorMap = { Conformant: '#16a34a', Active: '#0284c7', Identified: '#64748b', Removed: '#dc2626', 'Facility Standard Assessed': '#7c3aed', 'In Communication': '#d97706', Unassigned: '#94a3b8' };
  const fixedOrder = { Conformant: 1, Active: 2, Identified: 3, Removed: 4 };
  const availableRows = getSmelterAvailableRows(rmapIdx);

  container.innerHTML = [
    { key: 'ALL', title: 'All Facilities' }, { key: 'CMRT', title: 'CMRT' },
    { key: 'EMRT', title: 'EMRT' }, { key: 'AMRT', title: 'AMRT' }
  ].map(src => {
    const scopeRows = src.key === 'ALL' ? availableRows : availableRows.filter(r => trimVal(r[srcIdx]).toUpperCase().includes(src.key));
    const countMap = {};
    scopeRows.forEach(r => {
      const v = cleanVal(r._rmap || normalizeRmapStatus(r[rmapIdx])) || 'Unassigned';
      countMap[v] = (countMap[v] || 0) + 1;
    });

    const total = scopeRows.length || 1;
    const sorted = Object.entries(countMap).sort(([a], [b]) => ((fixedOrder[a] ?? 999) - (fixedOrder[b] ?? 999)) || a.localeCompare(b));
    let barHtml = '', chipsHtml = '';
    sorted.forEach(([tag, count]) => {
      const color = colorMap[tag] || '#64748b';
      const pct = ((count / total) * 100).toFixed(1);
      barHtml += `<div class="p-segment" style="width:${(count / total) * 100}%; background:${color};" title="${escapeHtmlAttr(tag)}: ${count.toLocaleString()} (${pct}%)"></div>`;
      const isActive = filterSet.has(tag) || (tag === 'Unassigned' && filterSet.has('(blank)'));
      chipsHtml += `<span class="insight-chip tag ${isActive ? 'active' : ''}" data-col="${rmapIdx}" data-tag="${escapeHtmlAttr(tag)}" onclick="toggleSmelterDashboardFilter(${rmapIdx}, this.getAttribute('data-tag'))"><span class="legend-dot" style="background:${color}; margin-right:4px;"></span><strong>${escapeHtml(tag)}</strong> <span class="insight-chip-badge">${count.toLocaleString()} (${pct}%)</span></span>`;
    });

    return `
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
  }).join('');
}

function updateSmelterDashboardCounts() {
  buildHeaderIndexMap();
  const updateDateEl = document.getElementById('smelterSummaryUpdateDate');
  if (updateDateEl) updateDateEl.textContent = smelterCurrentLastUpdated ? `Latest Harvest: ${smelterCurrentLastUpdated} KST(UTC+9)` : 'Latest Harvest: Live Synced';

  renderSmelterAuditMultiRows();
  renderDashboardSegment(getColIndex('level'), { 'Pinch Point': '#0284c7', Downstream: '#16a34a', Mine: '#d97706', Upstream: '#7c3aed', Unassigned: '#94a3b8' }, 'levelProgressBarWrap', 'levelLegendGrid', 'levelTotalLabel');
  renderDashboardSegment(getColIndex('metal'), {}, 'metalProgressBarWrap', 'metalLegendGrid', 'metalTotalLabel');
}

function toggleSmelterDashboardFilter(col, val) {
  const key = String(col);
  if (!smelterMultiSelectFilters[key]) smelterMultiSelectFilters[key] = new Set();
  if (val === 'Unassigned') {
    const has = smelterMultiSelectFilters[key].has('Unassigned') || smelterMultiSelectFilters[key].has('(blank)');
    if (has) {
      smelterMultiSelectFilters[key].delete('Unassigned');
      smelterMultiSelectFilters[key].delete('(blank)');
    } else {
      smelterMultiSelectFilters[key].add('Unassigned');
      smelterMultiSelectFilters[key].add('(blank)');
    }
  } else {
    smelterMultiSelectFilters[key].has(val) ? smelterMultiSelectFilters[key].delete(val) : smelterMultiSelectFilters[key].add(val);
  }
  WsDropdown.syncLabel(`smelterMsText_${key}`, smelterMultiSelectFilters[key], `smelterChkAll_${key}`);
  smelterCurrentPage = 1;
  filterSmelterTableRows();
  switchSmelterSubTab('master');
}

function toggleSmelterHistoryDropdown(key) {
  WsDropdown.toggle(`shMsDropdown_${key}`, `shMsBtn_${key}`, dd => {
    if (!smelterHistoryMultiFilters[key]) smelterHistoryMultiFilters[key] = new Set();
    const currentSet = smelterHistoryMultiFilters[key];
    const propMap = { date: 'harvestDate', category: 'category', metric: 'metric' };
    const prop = propMap[key];

    const uniqueSet = new Set();
    smelterHistoryRows.forEach(r => {
      const v = cleanVal(r[prop]);
      if (v) uniqueSet.add(v);
    });
    const values = key === 'date'
      ? Array.from(uniqueSet).sort((a, b) => b.localeCompare(a))
      : Array.from(uniqueSet).sort();

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`shMsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `shChkAll_${key}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`shMsText_${key}`, currentSet, `shChkAll_${key}`);
        renderSmelterHistoryTable();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`shMsText_${key}`, currentSet, `shChkAll_${key}`);
        renderSmelterHistoryTable();
      }
    });
  });
}

function resetSmelterHistoryFilters() {
  ['date', 'category', 'metric'].forEach(k => {
    smelterHistoryMultiFilters[k].clear();
    WsDropdown.syncLabel(`shMsText_${k}`, smelterHistoryMultiFilters[k], `shChkAll_${k}`);
  });
  renderSmelterHistoryTable();
}

function renderSmelterHistoryTable() {
  const tbody = document.getElementById('smelterHistoryTableBody');
  if (!tbody) return;

  const filtered = smelterHistoryRows.filter(r => {
    if (smelterHistoryMultiFilters.date.size && !smelterHistoryMultiFilters.date.has(r.harvestDate)) return false;
    if (smelterHistoryMultiFilters.category.size && !smelterHistoryMultiFilters.category.has(r.category)) return false;
    if (smelterHistoryMultiFilters.metric.size && !smelterHistoryMultiFilters.metric.has(r.metric)) return false;
    return true;
  });

  const badge = document.getElementById('smelterHistoryBadgeCount');
  if (badge) {
    badge.textContent = filtered.length === smelterHistoryRows.length
      ? `${smelterHistoryRows.length} changes`
      : `Showing ${filtered.length} of ${smelterHistoryRows.length} changes`;
  }

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state-row text-sm">No summary history changes found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r, i) => {
    const diffText = r.diff > 0 ? `+${r.diff.toLocaleString()}` : r.diff.toLocaleString();
    return `
      <tr>
        <td class="data-cell text-center text-muted text-sm">${i + 1}</td>
        <td class="data-cell text-center font-mono text-sm cell-ellipsis" title="${escapeHtmlAttr(r.harvestDate)}">${escapeHtml(r.harvestDate)}</td>
        <td class="data-cell text-center text-sm cell-ellipsis" title="${escapeHtmlAttr(r.category)}">${escapeHtml(r.category)}</td>
        <td class="data-cell text-center text-sm cell-ellipsis" title="${escapeHtmlAttr(r.metric)}">${escapeHtml(r.metric)}</td>
        <td class="data-cell text-right font-mono text-sm">${r.before.toLocaleString()}</td>
        <td class="data-cell text-right font-mono text-sm">${r.after.toLocaleString()}</td>
        <td class="data-cell text-right font-mono text-sm">${escapeHtml(diffText)}</td>
      </tr>`;
  }).join('');
}

function buildDisplayColumnMap() {
  buildHeaderIndexMap();
  displayColumnMap = [
    { origIdx: 0, header: 'No.', colClass: 'col-sm-no', isMulti: false },
    { origIdx: getColIndex('source'), header: 'Source', colClass: 'col-sm-source', isMulti: true },
    { origIdx: getColIndex('metal'), header: 'Metal', colClass: 'col-sm-metal', isMulti: true },
    { origIdx: getColIndex('cid'), header: 'CID', colClass: 'col-sm-cid', isMulti: false, isCid: true },
    { origIdx: getColIndex('op'), header: 'Operation', colClass: 'col-sm-op', isMulti: true },
    { origIdx: getColIndex('level'), header: 'Level', colClass: 'col-sm-level', isMulti: true },
    { origIdx: getColIndex('rmap'), header: 'DD Status', colClass: 'col-sm-dd', isMulti: true },
    { origIdx: getColIndex('country'), header: 'Country', colClass: 'col-sm-country', isMulti: false },
    { origIdx: getColIndex('name'), header: 'Standard Facility Name', colClass: 'col-sm-name', isMulti: false },
    { origIdx: getColIndex('audit'), header: 'Auditted/Cycle/Reaudit', colClass: 'col-sm-audit', isMulti: false, isAuditCycle: true }
  ];
}

function renderSmelterViewerTable() {
  const hRow = document.getElementById('smelterTableHeadRow');
  const fRow = document.getElementById('smelterTableFilterRow');
  const tbl = document.getElementById('smelterDataTable');
  if (!hRow || !fRow || !tbl) return;

  buildDisplayColumnMap();
  tbl.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  hRow.innerHTML = ''; fRow.innerHTML = '';
  smelterTableFilters = {}; smelterMultiSelectFilters = {};

  displayColumnMap.forEach(col => {
    const colKey = String(col.origIdx);
    colgroup.innerHTML += `<col class="${col.colClass}">`;
    hRow.innerHTML += `<th class="data-table-th cell-ellipsis ${col.colClass}" title="${escapeHtmlAttr(col.header)}">${escapeHtml(col.header)}</th>`;

    if (col.isMulti) {
      smelterMultiSelectFilters[colKey] = new Set();
      fRow.innerHTML += `
        <th class="filter-th ${col.colClass}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="smelterMsBtn_${colKey}" onclick="toggleSmelterDropdown('${colKey}')">
              <span class="multiselect-btn-text" id="smelterMsText_${colKey}">All</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="smelterMsDropdown_${colKey}"></div>
          </div>
        </th>`;
    } else if (col.origIdx !== 0) {
      fRow.innerHTML += `<th class="filter-th ${col.colClass}"><input type="text" class="filter-input" placeholder="Filter..." oninput="onSmelterFilterChange('${colKey}', this.value)"></th>`;
    } else {
      fRow.innerHTML += `<th class="filter-th ${col.colClass}"></th>`;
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
  if (!filterSet?.size) return true;
  for (const s of filterSet) {
    if ((s === '(blank)' || s === 'Unassigned') && (!rowVal || rowVal === '-')) return true;
    if (s === 'US Dodd-Frank' && (rowVal === 'US Dodd-Frank' || rowVal === 'EU & US')) return true;
    if (s === 'EU CAHRA' && (rowVal === 'EU CAHRA' || rowVal === 'EU & US')) return true;
    if (rowVal === s) return true;
  }
  return false;
}

function getSmelterAvailableRows(excludeKey) {
  const excludeStr = excludeKey != null ? String(excludeKey) : null;
  const filterKeys = Object.entries(smelterTableFilters).filter(([, kw]) => Boolean(kw));
  const multiKeys = Object.entries(smelterMultiSelectFilters).filter(([k, set]) => k !== excludeStr && set.size > 0);

  return consolidatedDataStore.filter(row => {
    for (const [k, kw] of filterKeys) {
      if (!getRowCellValue(row, k).toLowerCase().includes(kw)) return false;
    }
    for (const [k, set] of multiKeys) {
      const target = getRowCellValue(row, k);
      if (k === 'CAHRA') {
        if (!matchesCahraCriteria(target, set)) return false;
      } else if (!target || target === '-') {
        if (!set.has('(blank)') && !set.has('Unassigned')) return false;
      } else if (!set.has(target)) {
        return false;
      }
    }
    return true;
  });
}

function toggleSmelterDropdown(key) {
  const strKey = String(key);
  WsDropdown.toggle(`smelterMsDropdown_${strKey}`, `smelterMsBtn_${strKey}`, dd => {
    const availableRows = getSmelterAvailableRows(strKey);
    if (!smelterMultiSelectFilters[strKey]) smelterMultiSelectFilters[strKey] = new Set();
    const currentSet = smelterMultiSelectFilters[strKey];

    let values = [];
    if (strKey === 'CAHRA' || strKey === 'SOCS') {
      const isCahra = strKey === 'CAHRA';
      const presets = isCahra ? ['(blank)', 'User-defined', 'EU & US', 'EU CAHRA', 'US Dodd-Frank'] : ['(blank)', 'Y (Common)', 'Y (User)'];
      const activeSet = new Set(availableRows.map(r => cleanVal(isCahra ? r._cahra : r._socs) || '(blank)'));
      values = presets.filter(p => activeSet.has(p) || (isCahra && (p === 'EU CAHRA' || p === 'US Dodd-Frank') && activeSet.has('EU & US')));
    } else {
      const uniqueSet = new Set();
      let hasBlank = false;
      availableRows.forEach(r => {
        const v = cleanVal(getRowCellValue(r, strKey));
        if (!v) hasBlank = true;
        else uniqueSet.add(v);
      });
      values = Array.from(uniqueSet).sort();
      if (hasBlank) values.unshift('(blank)');

      for (const v of currentSet) {
        if ((v === '(blank)' || v === 'Unassigned') && !hasBlank) currentSet.delete(v);
        else if (v !== '(blank)' && v !== 'Unassigned' && !uniqueSet.has(v)) currentSet.delete(v);
      }
    }

    const syncChips = () => {
      WsDropdown.syncLabel(`smelterMsText_${strKey}`, currentSet, `smelterChkAll_${strKey}`);
      document.querySelectorAll(`.insight-chip[data-col="${strKey}"]`).forEach(c => {
        const tag = c.getAttribute('data-tag');
        c.classList.toggle('active', currentSet.has(tag) || (tag === 'Unassigned' && currentSet.has('(blank)')));
      });
    };
    syncChips();

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `smelterChkAll_${strKey}`,
      isCheckedFn: v => currentSet.has(v) || (v === '(blank)' && currentSet.has('Unassigned')),
      formatLabel: v => {
        if (strKey === 'CAHRA') return getCahraBadge(v);
        if (strKey === 'SOCS' && v.startsWith('Y')) return `<span class="text-danger">${escapeHtml(v)}</span>`;
        if (strKey === String(getColIndex('rmap'))) return getStatusBadge(v);
        return escapeHtml(v);
      },
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        syncChips();
        smelterCurrentPage = 1;
        filterSmelterTableRows();
      },
      onToggle: (val, checked) => {
        if (val === '(blank)' || val === 'Unassigned') {
          if (checked) { currentSet.add('(blank)'); currentSet.add('Unassigned'); }
          else { currentSet.delete('(blank)'); currentSet.delete('Unassigned'); }
        } else {
          checked ? currentSet.add(val) : currentSet.delete(val);
        }
        syncChips();
        smelterCurrentPage = 1;
        filterSmelterTableRows();
      }
    });
  });
}

function onSmelterFilterChange(idx, val) {
  smelterTableFilters[String(idx)] = val.toLowerCase().trim();
  smelterCurrentPage = 1;
  clearTimeout(smelterFilterDebounceTimer);
  smelterFilterDebounceTimer = setTimeout(filterSmelterTableRows, 120);
}

function filterSmelterTableRows() {
  smelterFilteredIndices = [];
  const availableSet = new Set(getSmelterAvailableRows(null));
  consolidatedDataStore.forEach((row, idx) => {
    if (availableSet.has(row)) smelterFilteredIndices.push(idx);
  });
  renderSmelterCurrentPage();
  try { updateSmelterDashboardCounts(); } catch (e) {}
}

function renderSmelterCurrentPage() {
  const tbody = document.getElementById('smelterTableDataBody');
  if (!tbody) return;
  const total = smelterFilteredIndices.length;
  const totalPages = Math.ceil(total / smelterPageSize) || 1;
  smelterCurrentPage = Math.max(1, Math.min(smelterCurrentPage, totalPages));

  const start = (smelterCurrentPage - 1) * smelterPageSize;
  const end = Math.min(start + smelterPageSize, total);
  const rmapIdx = getColIndex('rmap');

  let html = '';
  for (let i = start; i < end; i++) {
    const r = consolidatedDataStore[smelterFilteredIndices[i]];
    html += '<tr>' + displayColumnMap.map(col => {
      const idx = col.origIdx;
      if (col.isCustom && idx === 'CAHRA') return `<td class="data-cell text-center">${getCahraBadge(r._cahra)}</td>`;
      if (col.isCustom && idx === 'SOCS') {
        const socVal = cleanVal(r._socs);
        return `<td class="data-cell text-center text-sm ${socVal.startsWith('Y') ? 'text-danger' : ''}">${escapeHtml(socVal)}</td>`;
      }
      if (idx === 0) return `<td class="data-cell text-center text-muted text-sm">${i + 1}</td>`;
      if (idx === rmapIdx) return `<td class="data-cell text-center">${getStatusBadge(r._rmap)}</td>`;

      const val = cleanVal(getRowCellValue(r, idx));
      if (col.isCid) {
        return `<td class="data-cell text-center font-mono"><span class="clickable-cid" data-copy="${escapeHtmlAttr(val)}" onclick="copyTextToClipboard(this.getAttribute('data-copy'), this, event)" data-tooltip="Click to copy">${escapeHtml(val)}</span></td>`;
      }
      if (col.isAuditCycle) {
        const displayVal = /\/\s*$/.test(val) ? val.replace(/\/\s*$/, '/ No') : val;
        return `<td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(displayVal)}">${escapeHtml(displayVal)}</td>`;
      }
      return `<td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(val)}">${escapeHtml(val)}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || `<tr><td colspan="${displayColumnMap.length}" class="empty-state-row text-sm">No matching facility records found.</td></tr>`;
  const badge = document.getElementById('smelterViewerBadgeCount');
  if (badge) badge.textContent = `Showing ${total.toLocaleString()} of ${consolidatedDataStore.length.toLocaleString()} unique facilities`;
  syncPaginationUI({ infoId: 'smelterPageInfoDisplay', prevId: 'btnSmelterPrevPage', nextId: 'btnSmelterNextPage', page: smelterCurrentPage, totalPages });
}

const goToSmelterPage = p => { smelterCurrentPage = p; renderSmelterCurrentPage(); };
const changeSmelterPageSize = s => { smelterPageSize = parseInt(s, 10) || 100; smelterCurrentPage = 1; renderSmelterCurrentPage(); };

function resetSmelterFilters() {
  document.querySelectorAll('#smelterTableFilterRow .filter-input').forEach(inp => { inp.value = ''; });
  smelterTableFilters = {};
  Object.keys(smelterMultiSelectFilters).forEach(idx => {
    smelterMultiSelectFilters[idx].clear();
    WsDropdown.syncLabel(`smelterMsText_${idx}`, smelterMultiSelectFilters[idx], `smelterChkAll_${idx}`);
  });
  document.querySelectorAll('#viewSmelter .insight-chip').forEach(c => c.classList.remove('active'));
  smelterCurrentPage = 1;
  filterSmelterTableRows();
}

// =========================================================================
// 8. CID CHECKER & CLIPBOARD EXPORT
// =========================================================================
function clearSmelterAnalysisInput() {
  const inp = document.getElementById('smelterAnalysisInput'); if (inp) inp.value = '';
  const lbl = document.getElementById('analysisInputCountLabel'); if (lbl) lbl.textContent = '0 IDs detected';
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
  const lbl = document.getElementById('analysisInputCountLabel');
  if (lbl) lbl.textContent = `${ids.length} unique IDs detected`;
  if (!ids.length) return alert('Please enter or paste at least one CID (Facility ID).');
  if (!consolidatedDataStore.length) return alert('Master facility data is not loaded yet. Please wait for sync.');

  buildHeaderIndexMap();
  const idIdx = getColIndex('cid'), metalIdx = getColIndex('metal'), opIdx = getColIndex('op');
  const levelIdx = getColIndex('level'), nameIdx = getColIndex('name'), cIdx = getColIndex('country');
  const masterMap = new Map();
  consolidatedDataStore.forEach(r => { const sid = trimVal(r[idIdx]).toUpperCase(); if (sid && !masterMap.has(sid)) masterMap.set(sid, r); });

  smelterAnalysisRawRows = ids.map(id => {
    if (masterMap.has(id)) {
      const r = masterMap.get(id);
      return { metal: r[metalIdx] || '-', smelterId: r[idIdx] || id, opStatus: getRowCellValue(r, opIdx), level: getRowCellValue(r, levelIdx), rmapStatus: r._rmap, country: r[cIdx] || '-', smelterName: r[nameIdx] || '-', remarks: '-' };
    }
    return { metal: '-', smelterId: id, opStatus: '-', level: '-', rmapStatus: 'Unmatched', country: '-', smelterName: 'Unknown / Not in Master DB', remarks: '-' };
  });

  activeAnalysisKpiFilterSet.clear();
  renderSmelterAnalysisKpiBar();

  const badge = document.getElementById('analysisSubTabBadge');
  if (badge) { badge.textContent = smelterAnalysisRawRows.length; badge.style.display = 'inline-flex'; }
  document.getElementById('smelterAnalysisResultCard')?.style.setProperty('display', 'block');

  smelterAnalysisFilters = {};
  smelterAnalysisMultiFilters = { opStatus: new Set(), level: new Set(), rmapStatus: new Set() };
  resetSmelterAnalysisFilterInputs();
  filterSmelterAnalysisRows();
}

function renderSmelterAnalysisKpiBar() {
  const kpiBar = document.getElementById('smelterAnalysisKpiBar');
  if (!kpiBar) return;

  const total = smelterAnalysisRawRows.length;
  let conf = 0, act = 0, ident = 0, unmatch = 0, others = 0;
  smelterAnalysisRawRows.forEach(r => {
    if (r.rmapStatus === 'Conformant') conf++;
    else if (r.rmapStatus === 'Active') act++;
    else if (r.rmapStatus === 'Identified') ident++;
    else if (r.rmapStatus === 'Unmatched') unmatch++;
    else others++;
  });

  const chips = [
    { key: 'ALL', label: '📥 Input IDs:', count: total, active: !activeAnalysisKpiFilterSet.size },
    { key: 'EXCEPT_CONF', label: '⚠️ Except Conformant:', count: total - conf, active: activeAnalysisKpiFilterSet.has('EXCEPT_CONF'), color: '#d97706' },
    { key: 'EXCEPT_CONF_ACT', label: '🚨 Except Conformant & Active:', count: total - conf - act, active: activeAnalysisKpiFilterSet.has('EXCEPT_CONF_ACT'), color: '#7c3aed' }
  ];

  kpiBar.innerHTML = chips.map(c => `
    <div class="smelter-analysis-kpi-chip insight-chip tag ${c.active ? 'active' : ''}" onclick="toggleAnalysisKpiFilter('${c.key}')">
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:600;">${c.label}</span>
      <strong style="${c.color && !c.active ? `color:${c.color};` : ''}">${c.count}</strong>
    </div>`).join('') + `
    <div class="flex-start gap-2 text-muted" style="font-size:0.77rem; padding:4px 8px; background:#fff; border:1px solid var(--border-darker); border-radius:6px; margin-left:auto; white-space:nowrap;">
      <span><strong>Conformant:</strong> <span class="text-primary font-bold">${conf}</span></span><span>·</span>
      <span><strong>Active:</strong> <span class="text-info font-bold">${act}</span></span><span>·</span>
      <span><strong>Identified:</strong> <span class="text-muted font-bold">${ident}</span></span><span>·</span>
      <span><strong>Unmatched:</strong> <span class="text-danger font-bold">${unmatch}</span></span><span>·</span>
      <span><strong>Others:</strong> <span style="color:#7c3aed; font-weight:700;">${others}</span></span>
    </div>`;
}

function toggleAnalysisKpiFilter(type) {
  if (type === 'ALL') activeAnalysisKpiFilterSet.clear();
  else activeAnalysisKpiFilterSet.has(type) ? activeAnalysisKpiFilterSet.delete(type) : activeAnalysisKpiFilterSet.add(type);
  renderSmelterAnalysisKpiBar();
  filterSmelterAnalysisRows();
}

function resetSmelterAnalysisFilterInputs() {
  document.querySelectorAll('#smelterAnalysisFilterRow .filter-input').forEach(inp => { inp.value = ''; });
  ['opStatus', 'level', 'rmapStatus'].forEach(k => {
    smelterAnalysisMultiFilters[k]?.clear();
    WsDropdown.syncLabel(`analysisMsText_${k}`, smelterAnalysisMultiFilters[k], `analysisChkAll_${k}`);
  });
}

function resetSmelterAnalysisFilter() {
  resetSmelterAnalysisFilterInputs();
  smelterAnalysisFilters = {};
  activeAnalysisKpiFilterSet.clear();
  renderSmelterAnalysisKpiBar();
  filterSmelterAnalysisRows();
}

let smelterAnalysisFilterTimer = null;
const onAnalysisFilterChange = (propKey, val) => {
  smelterAnalysisFilters[propKey] = val.trim();
  clearTimeout(smelterAnalysisFilterTimer);
  smelterAnalysisFilterTimer = setTimeout(filterSmelterAnalysisRows, 120);
};

function toggleAnalysisDropdown(key) {
  WsDropdown.toggle(`analysisMsDropdown_${key}`, `analysisMsBtn_${key}`, dd => {
    if (!smelterAnalysisMultiFilters[key]) smelterAnalysisMultiFilters[key] = new Set();
    const currentSet = smelterAnalysisMultiFilters[key];

    let values = [];
    if (key === 'cahra') {
      const cahraSet = new Set(smelterAnalysisRawRows.map(r => cleanVal(r.cahra) || '(blank)'));
      values = ['(blank)', 'User-defined', 'EU & US', 'EU CAHRA', 'US Dodd-Frank'].filter(p => cahraSet.has(p) || ((p === 'EU CAHRA' || p === 'US Dodd-Frank') && cahraSet.has('EU & US')));
    } else {
      const uniqueSet = new Set();
      let hasBlank = false;
      smelterAnalysisRawRows.forEach(r => { const v = cleanVal(r[key]); if (!v) hasBlank = true; else uniqueSet.add(v); });
      values = Array.from(uniqueSet).sort();
      if (hasBlank) values.unshift('(blank)');
      const validSet = new Set(values);
      for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    }
    WsDropdown.syncLabel(`analysisMsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `analysisChkAll_${key}`,
      formatLabel: v => {
        if (key === 'cahra') return getCahraBadge(v);
        if (key === 'rmapStatus') return getStatusBadge(v);
        if (key === 'userSoc' && v.startsWith('Y')) return `<span class="text-danger">${escapeHtml(v)}</span>`;
        return escapeHtml(v);
      },
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`analysisMsText_${key}`, currentSet, `analysisChkAll_${key}`);
        filterSmelterAnalysisRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`analysisMsText_${key}`, currentSet, `analysisChkAll_${key}`);
        filterSmelterAnalysisRows();
      }
    });
  });
}

function filterSmelterAnalysisRows() {
  smelterAnalysisFilteredRows = smelterAnalysisRawRows.filter(r => {
    if (activeAnalysisKpiFilterSet.size) {
      let ok = false;
      if (activeAnalysisKpiFilterSet.has('EXCEPT_CONF') && r.rmapStatus !== 'Conformant') ok = true;
      if (activeAnalysisKpiFilterSet.has('EXCEPT_CONF_ACT') && r.rmapStatus !== 'Conformant' && r.rmapStatus !== 'Active') ok = true;
      if (!ok) return false;
    }
    for (const [propKey, kw] of Object.entries(smelterAnalysisFilters)) {
      if (kw && !trimVal(r[propKey]).toLowerCase().includes(kw.toLowerCase())) return false;
    }
    for (const [key, set] of Object.entries(smelterAnalysisMultiFilters)) {
      if (!set?.size) continue;
      if (!cleanVal(r[key]) ? (!set.has('(blank)') && !set.has('Unassigned')) : !set.has(r[key])) return false;
    }
    return true;
  });
  renderSmelterAnalysisTable();
}

function renderSmelterAnalysisTable() {
  const tbody = document.getElementById('smelterAnalysisTableBody');
  if (!tbody) return;
  const badge = document.getElementById('analysisResultBadge');
  if (badge) badge.textContent = `Showing ${smelterAnalysisFilteredRows.length} of ${smelterAnalysisRawRows.length} records`;

  if (!smelterAnalysisFilteredRows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state-row text-sm">No matching analysis records found.</td></tr>';
    return;
  }

  tbody.innerHTML = smelterAnalysisFilteredRows.map((r, i) => `
      <tr>
        <td class="data-cell text-center text-muted text-sm">${i + 1}</td>
        <td class="data-cell text-center text-sm">${escapeHtml(cleanVal(r.metal))}</td>
        <td class="data-cell text-center font-mono"><span class="clickable-cid" data-copy="${escapeHtmlAttr(r.smelterId)}" onclick="copyTextToClipboard(this.getAttribute('data-copy'), this, event)" data-tooltip="Click to copy">${escapeHtml(r.smelterId)}</span></td>
        <td class="data-cell text-center text-sm">${escapeHtml(cleanVal(r.opStatus))}</td>
        <td class="data-cell text-center text-sm">${escapeHtml(cleanVal(r.level))}</td>
        <td class="data-cell text-center">${getStatusBadge(r.rmapStatus)}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(cleanVal(r.country))}">${escapeHtml(cleanVal(r.country))}</td>
        <td class="data-cell text-left cell-ellipsis text-sm" title="${escapeHtmlAttr(r.smelterName)}">${escapeHtml(r.smelterName)}</td>
        <td class="data-cell text-left cell-remarks text-sm" title="${escapeHtmlAttr(cleanVal(r.remarks))}">${escapeHtml(cleanVal(r.remarks))}</td>
      </tr>`).join('');
}

async function copySmelterAnalysisTable() {
  if (!smelterAnalysisFilteredRows.length) return alert('No analysis records available to copy.');
  const btn = document.getElementById('btnCopySmelterAnalysis');
  const headers = ['No.', 'Metal', 'CID', 'Operation', 'Level', 'DD Status', 'Country', 'Standard Facility Name', 'Remarks'];
  const rowsData = smelterAnalysisFilteredRows.map((r, i) => [i + 1, r.metal, r.smelterId, r.opStatus, r.level, r.rmapStatus, r.country, r.smelterName, r.remarks || '-']);
  const ok = await copyFormattedTableToClipboard(headers, rowsData, btn, btn?.innerHTML || '📋 Copy');
  if (!ok) alert('Failed to copy table to clipboard.');
}

document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('smelterAnalysisInput')?.addEventListener('input', e => {
    const lbl = document.getElementById('analysisInputCountLabel');
    if (lbl) lbl.textContent = `${parseSmelterInputIds(e.target.value).length} unique IDs detected`;
  });
});

Object.assign(window, {
  consolidatedDataStore,
  getColIndex,
  initSmelterModule,
  fetchSmelterData,
  fetchMineralsRiskConfigs,
  clearSmelterIndexedDB,
  toggleSmelterDropdown,
  onSmelterFilterChange,
  toggleSmelterDashboardFilter,
  resetSmelterFilters,
  switchSmelterSubTab,
  toggleSmelterAuditSection,
  toggleSmelterLevelMetalSection,
  updateSmelterDashboardCounts,
  renderSmelterCurrentPage,
  loadSavedCahraConfig,
  loadSavedUserSocsConfig,
  updateCahraModalUI,
  updateMergedSocsSet,
  switchSettingsInnerTab,
  openCurrentSettingsAddModal,
  downloadCurrentSettingsExcel,
  resetCurrentSettingsFilters,
  onCahraSettingsFilterChange,
  onSocsSettingsFilterChange,
  toggleSettingsDropdown,
  openCahraEditModal,
  closeCahraEditModal,
  onCahraModalScopeChange,
  saveCahraRecord,
  deleteCahraRecord,
  openCahraUploadModal,
  closeCahraUploadModal,
  handleCahraDragOver,
  handleCahraDragLeave,
  handleCahraDrop,
  handleCahraExcelFileInput,
  submitCahraParsedUpload,
  openSocsEditModal,
  closeSocsEditModal,
  saveSocsRecord,
  deleteSocsRecord,
  clearSmelterAnalysisInput,
  runSmelterAnalysis,
  toggleAnalysisKpiFilter,
  resetSmelterAnalysisFilter,
  onAnalysisFilterChange,
  toggleAnalysisDropdown,
  copySmelterAnalysisTable,
  goToSmelterPage,
  changeSmelterPageSize,
  toggleSmelterHistoryDropdown,
  resetSmelterHistoryFilters
});