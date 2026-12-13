/* =========================================================================
   a2MDS WORKSPACE - CHEMHUB MODULE (100% Supabase Architecture)
   ========================================================================= */
const SUBST_SUPABASE_URL = window.SUPABASE_URL || 'https://vdsgczytxokselfcqwmu.supabase.co';
const SUBST_SUPABASE_KEY = window.SUPABASE_ANON_KEY || 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';
const substIdb = createIdbStore('a2MDS_SubstanceLog_DB', 11, 'substances');

// Master Dataset States
// Row layout: [0:CAS, 1:Name, 2:Name (Alt), 3:GADSL, 4:ECHA, 5:Prop65, 6:K-REACH/POPs, 7:Group, 8:Emerging, 9:Tags]
let substRawHeaders = [], substDisplayHeaders = [], substanceDataset = [];
let substTableFilters = [], substMultiSelectFilters = {};
let substCurrentPage = 1, substPageSize = 100, substFilteredIndices = [];
let substCurrentLastUpdated = '', substFilterDebounceTimer = null;
let substGroupSearchQuery = '', substGroupOptionItems = [];

// On-demand Cache & Index Maps
const substDetailCache = new Map();
let substMasterCasMap = new Map();
let substMasterNameMap = new Map();
const substIndicesConfig = {
  casIdx: 0,
  nameIdx: 1,
  nameAltIdx: 2,
  gadslIdx: 3,
  echaIdx: 4,
  prop65Idx: 5,
  kreachIdx: 6,
  groupIdx: 7,
  emergingIdx: 8,
  tagsIdx: 9
};

// Substance Checker States
let substCheckerRawRows = [], substCheckerFilteredRows = [];
let substCheckerFilters = {}, substCheckerMultiFilters = {};
let activeSubstCheckerKpiFilterSet = new Set();
let substCheckerFilterDebounceTimer = null;

// Industry Updates States (Supabase: ws_industry_updates)
let substIndustryUpdatesRawData = [];
let substRegNewsRows = [], substRegNewsFilteredRows = [];
let substRegNewsFilters = {};
let substRegNewsMultiFilters = {
  status: new Set(), category: new Set(), jurisdiction: new Set(), regulation: new Set(), type: new Set()
};
let substRegNewsCurrentPage = 1, substRegNewsPageSize = 50;

// Compliance Milestones States (Supabase: ws_compliance_milestones)
let substMilestonesRawData = [];
let substMilestonesInitialScrolled = false;

// Monitoring Channels States (Supabase: ws_monitoring_channels - Admin Only)
let chemhubChannelsRows = [];
let chemhubChannelsFilters = {};
let chemhubChannelsMultiFilters = { region: new Set(), status: new Set() };

// =========================================================================
// 1. HELPERS & NAVIGATION
// =========================================================================
const formatSubstDateStr = val => {
  const s = cleanVal(val);
  if (!s || s === 'null') return '';
  const m = s.match(/^(\d{4})[-\/\.](\d{1,2})[-\/\.](\d{1,2})/);
  if (m) return `${m[1]}-${String(m[2]).padStart(2, '0')}-${String(m[3]).padStart(2, '0')}`;
  const d = new Date(s);
  return !isNaN(d.getTime()) && s.length >= 8 ? d.toISOString().slice(0, 10) : s;
};
const cleanSubstStr = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

function getChemhubSupabase() {
  if (window.supabaseClient) return window.supabaseClient;
  if (window.supabase?.createClient) {
    window.supabaseClient = window.supabase.createClient(SUBST_SUPABASE_URL, SUBST_SUPABASE_KEY);
    return window.supabaseClient;
  }
  return null;
}

function updateChemhubAdminUI(userObj = null) {
  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin(userObj);
  ['btnSubstTabChannels', 'btnRegNewsAdminAdd', 'btnMilestonesAddDomain', 'btnMilestonesDeleteDomain'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? 'inline-flex' : 'none';
  });
  if (!isAdmin && document.getElementById('substSubPaneChannels')?.classList.contains('active')) {
    switchSubstSubTab('master');
  }
}

const toggleSubstSummarySection = () => toggleSection('substSummaryBody', 'substSummaryToggleIcon', 'flex');

function switchSubstSubTab(tab, btnElem) {
  if (tab === 'channels' && typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;

  document.querySelectorAll('#viewChemhub .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#viewChemhub .smelter-sub-pane').forEach(p => p.classList.remove('active'));

  const cap = tab.charAt(0).toUpperCase() + tab.slice(1);
  (btnElem || document.getElementById(`btnSubstTab${cap}`))?.classList.add('active');
  document.getElementById(`substSubPane${cap}`)?.classList.add('active');

  if (tab === 'checker') {
    updateCheckerHeaderHintTooltips();
    document.getElementById('substCheckerInput')?.focus();
  } else if (tab === 'regNews') loadAndRenderIndustryUpdates();
  else if (tab === 'milestones') loadAndRenderMilestones();
  else if (tab === 'channels') loadAndRenderChemhubChannels();
}

function renderGadslBadge(val) {
  const s = cleanVal(val);
  if (!s) return '';
  const up = s.toUpperCase();
  const safe = escapeHtml(s);
  if (up.includes('P')) return `<span class="badge-status-p">${safe}</span>`;
  if (up.includes('D')) return `<span class="badge-status-d">${safe}</span>`;
  return `<span>${safe}</span>`;
}

function openEchaChemSearch(cas, ev) {
  if (ev) ev.stopPropagation();
  const cleanCas = trimVal(cas);
  if (!/^\d{2,7}-\d{2}-\d$/.test(cleanCas)) return;
  window.open(`https://chem.echa.europa.eu/substance-search?searchText=${encodeURIComponent(cleanCas)}&pageIndex=1&pageSize=100`, '_blank', 'noopener,noreferrer');
}

const clearSubstIndexedDB = () => substIdb.clear();

/**
 * Extract unique independent pipe-separated tokens for a given column index
 * across substanceDataset and format them as a multi-line tooltip string.
 */
function buildColumnTokenTooltip(colIdx, labelTitle) {
  const tokenSet = new Set();
  substanceDataset.forEach(row => {
    const raw = trimVal(row[colIdx]);
    if (!raw) return;
    raw.split('|').map(t => t.replace(/\s*\(.*$/, '').trim()).filter(Boolean).forEach(tok => tokenSet.add(tok));
  });

  if (!tokenSet.size) return `${labelTitle}: No values available`;

  const sorted = Array.from(tokenSet).sort((a, b) =>
    a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' })
  );
  const maxItems = 20;
  const shown = sorted.slice(0, maxItems).map(v => `• ${v}`);
  if (sorted.length > maxItems) {
    shown.push(`… +${sorted.length - maxItems} more`);
  }
  return `[${labelTitle} Filter Values]\n${shown.join('\n')}`;
}

function updateSubstHeaderHintTooltips() {
  const hintCols = [
    { idx: substIndicesConfig.echaIdx, label: 'ECHA' },
    { idx: substIndicesConfig.prop65Idx, label: 'Prop65' },
    { idx: substIndicesConfig.kreachIdx, label: 'K-REACH/POPs' }
  ];
  hintCols.forEach(({ idx, label }) => {
    const el = document.getElementById(`substColHint_${idx}`);
    if (el) el.setAttribute('data-tooltip', buildColumnTokenTooltip(idx, label));
  });
}

function updateCheckerHeaderHintTooltips() {
  const hintCols = [
    { id: 'checkerColHint_echa', idx: substIndicesConfig.echaIdx, label: 'ECHA' },
    { id: 'checkerColHint_prop65', idx: substIndicesConfig.prop65Idx, label: 'Prop65' },
    { id: 'checkerColHint_kreachPops', idx: substIndicesConfig.kreachIdx, label: 'K-REACH/POPs' }
  ];
  hintCols.forEach(({ id, idx, label }) => {
    const el = document.getElementById(id);
    if (el) el.setAttribute('data-tooltip', buildColumnTokenTooltip(idx, label));
  });
}

// =========================================================================
// 2. INDEX MAP BUILDER & SUPABASE SYNC
// =========================================================================
function buildSubstanceIndexMaps() {
  substMasterCasMap.clear();
  substMasterNameMap.clear();

  substanceDataset.forEach(r => {
    const casRaw = trimVal(r[0]).toUpperCase();
    const normName = cleanSubstStr(trimVal(r[1]));
    if (casRaw && casRaw !== '-' && casRaw !== 'SYSTEM' && !substMasterCasMap.has(casRaw)) {
      substMasterCasMap.set(casRaw, r);
    }
    if (normName && !substMasterNameMap.has(normName)) {
      substMasterNameMap.set(normName, r);
    }
  });
}

async function initSubstanceModule() {
  try {
    updateChemhubAdminUI();
    const cached = await substIdb.load();
    if (cached?.rows?.length && cached.headers?.length === 10 && cached.headers[2] === 'Name (Alt)') {
      substRawHeaders = cached.headers;
      substanceDataset = cached.rows;
      window.substanceDataset = substanceDataset;
      substCurrentLastUpdated = cached.lastUpdated || '';
      buildSubstanceIndexMaps();
      setupSubstHeadersAndBuildTable();
      filterSubstTableRows();
      updateSubstHeaderHintTooltips();
      updateCheckerHeaderHintTooltips();
    }
  } catch (e) {
    console.error('initSubstanceModule error:', e);
  }
}

async function fetchSupabaseSubstanceLatestTimestamp() {
  const url = `${SUBST_SUPABASE_URL}/rest/v1/ws_substance_master_light?select=updated_at&order=updated_at.desc&limit=1`;
  const resp = await fetch(url, {
    headers: { apikey: SUBST_SUPABASE_KEY, Authorization: `Bearer ${SUBST_SUPABASE_KEY}` }
  });
  if (!resp.ok) return '';
  const rows = await resp.json();
  return Array.isArray(rows) && rows[0]?.updated_at ? formatKstDateTime(rows[0].updated_at) : '';
}

async function fetchSupabaseSubstanceLightAll() {
  const pageSize = 5000, pageCount = 6;
  const baseUrl = `${SUBST_SUPABASE_URL}/rest/v1/ws_substance_master_light?select=row_no,cas,name,name_alt,gadsl,echa,prop65,kreach_pops,substance_group,emerging,tags,updated_at&order=row_no.asc`;

  const chunks = await Promise.all(Array.from({ length: pageCount }, (_, i) => {
    const start = i * pageSize;
    return fetch(baseUrl, {
      headers: {
        apikey: SUBST_SUPABASE_KEY,
        Authorization: `Bearer ${SUBST_SUPABASE_KEY}`,
        Range: `${start}-${start + pageSize - 1}`
      }
    }).then(r => {
      if (!r.ok && r.status !== 416) throw new Error(`Supabase fetch error: ${r.status}`);
      return r.status === 416 ? [] : r.json();
    });
  }));

  let latestIso = '';
  const mappedData = chunks.flat().map(item => {
    if (item.updated_at && item.updated_at > latestIso) latestIso = item.updated_at;
    return [
      item.cas || '',
      item.name || '',
      item.name_alt || '',
      item.gadsl || '',
      item.echa || '',
      item.prop65 || '',
      item.kreach_pops || '',
      item.substance_group || '',
      item.emerging || '',
      item.tags || ''
    ];
  });

  return {
    headers: ['CAS', 'Name', 'Name (Alt)', 'GADSL', 'ECHA', 'Prop65', 'K-REACH/POPs', 'Group', 'Emerging', 'Tags'],
    data: mappedData,
    lastUpdated: latestIso ? formatKstDateTime(latestIso) : ''
  };
}

async function fetchSubstanceData(_authOverride = '', forceReload = false) {
  const countBadge = document.getElementById('substViewerBadgeCount');
  updateChemhubAdminUI();

  try {
    const remoteLatestTs = await fetchSupabaseSubstanceLatestTimestamp().catch(() => '');
    const isUpToDate = Boolean(
      substanceDataset.length > 0 &&
      substRawHeaders.length === 10 &&
      substRawHeaders[2] === 'Name (Alt)' &&
      remoteLatestTs &&
      substCurrentLastUpdated === remoteLatestTs
    );

    if (isUpToDate && !forceReload) {
      window.substanceDataset = substanceDataset;
      renderSubstCurrentPage();
      updateSubstHeaderHintTooltips();
      updateCheckerHeaderHintTooltips();
    } else {
      if (countBadge && !substanceDataset.length) countBadge.textContent = 'Syncing...';
      const sbRes = await fetchSupabaseSubstanceLightAll();
      if (sbRes?.data?.length) {
        substRawHeaders = sbRes.headers;
        substanceDataset = sbRes.data;
        window.substanceDataset = substanceDataset;
        substCurrentLastUpdated = sbRes.lastUpdated || remoteLatestTs || substCurrentLastUpdated;

        await substIdb.save({ headers: substRawHeaders, rows: substanceDataset, lastUpdated: substCurrentLastUpdated });
        buildSubstanceIndexMaps();
        setupSubstHeadersAndBuildTable();
        filterSubstTableRows();
        updateSubstTopTags();
        updateSubstHeaderHintTooltips();
        updateCheckerHeaderHintTooltips();
      }
    }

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

// =========================================================================
// 3. SUBSTANCE MASTER TABLE & INTELLIGENCE TAGS
// =========================================================================
const SUBST_COL_CLASSES = [
  'col-cas',          // 0: CAS
  'col-name',         // 1: Name
  'col-name-alt',     // 2: Name (Alt)
  'col-gadsl',        // 3: GADSL
  'col-echa',         // 4: ECHA
  'col-prop65',       // 5: Prop65
  'col-kreach'        // 6: K-REACH/POPs
];

function setupSubstHeadersAndBuildTable() {
  if (!substRawHeaders?.length) return;
  substDisplayHeaders = substRawHeaders.slice(0, 7);
  substTableFilters = Array(substDisplayHeaders.length).fill('');
  substMultiSelectFilters = {};

  const table = document.getElementById('substDataTable');
  const headRow = document.getElementById('substTableHeadRow');
  const filterRow = document.getElementById('substTableFilterRow');
  if (!table || !headRow || !filterRow) return;

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  colgroup.innerHTML = '<col class="col-no">';
  headRow.innerHTML = '<th class="data-table-th col-no">No.</th>';
  filterRow.innerHTML = '<th class="filter-cell col-no"></th>';

  const hintCols = new Set([
    substIndicesConfig.echaIdx,
    substIndicesConfig.prop65Idx,
    substIndicesConfig.kreachIdx
  ]);
  const dropdownCols = new Set([
    substIndicesConfig.gadslIdx
  ]);

  substDisplayHeaders.forEach((colName, idx) => {
    const colClass = SUBST_COL_CLASSES[idx] || '';
    colgroup.innerHTML += `<col class="${colClass}">`;

    const hintHtml = hintCols.has(idx)
      ? ` <span class="header-hint-badge" id="substColHint_${idx}" data-tooltip="Loading values...">?</span>`
      : '';
    headRow.innerHTML += `<th class="data-table-th ${colClass}">${escapeHtml(colName)}${hintHtml}</th>`;

    if (dropdownCols.has(idx)) {
      substMultiSelectFilters[idx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${colClass}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="substMsBtn_${idx}" onclick="toggleSubstDropdown(${idx})">
              <span class="multiselect-btn-text" id="substMsText_${idx}">All</span>
              <span class="text-xs text-muted">▼</span>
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

  table.insertBefore(colgroup, table.firstChild);
  syncSubstGroupButtonLabel();
  updateSubstHeaderHintTooltips();
}

function matchesSubstMultiToken(rawVal, selectedSet, isPipeSplit = false) {
  if (!selectedSet?.size) return true;
  const val = trimVal(rawVal);
  if (!val) return selectedSet.has('(blank)');
  const tokens = val.split(isPipeSplit ? /[|\r\n]+/ : /[,;|\r\n]+/).map(t => t.trim()).filter(Boolean);
  return Array.from(selectedSet).some(sel => tokens.includes(sel) || val === sel);
}

function getSubstAvailableRows(excludeIdx = -1) {
  return substanceDataset.filter(row => {
    for (let i = 0; i < substTableFilters.length; i++) {
      const kw = substTableFilters[i];
      if (kw && !trimVal(row[i]).toLowerCase().includes(kw)) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === excludeIdx || !selectedSet.size) continue;
      if (!matchesSubstMultiToken(row[i], selectedSet, i === substIndicesConfig.groupIdx)) return false;
    }
    return true;
  });
}

function updateSubstTopTags() {
  const { emergingIdx, tagsIdx, groupIdx } = substIndicesConfig;
  const emergingCounts = {}, funcCounts = {};

  const baseFiltered = substanceDataset.filter(row => {
    for (let i = 0; i < substTableFilters.length; i++) {
      if (substTableFilters[i] && !trimVal(row[i]).toLowerCase().includes(substTableFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      const i = parseInt(idxStr, 10);
      if (i === emergingIdx || i === tagsIdx || i === groupIdx || !selectedSet.size) continue;
      if (!matchesSubstMultiToken(row[i], selectedSet, false)) return false;
    }
    return true;
  });

  const emSel = substMultiSelectFilters[emergingIdx];
  const tgSel = substMultiSelectFilters[tagsIdx];
  const grSel = substMultiSelectFilters[groupIdx];

  const tally = (val, map, regex) => {
    const s = cleanVal(val);
    if (!s) return;
    s.split(regex).map(t => t.trim()).filter(Boolean).forEach(t => { map[t] = (map[t] || 0) + 1; });
  };

  baseFiltered.forEach(row => {
    if (matchesSubstMultiToken(row[tagsIdx], tgSel) && matchesSubstMultiToken(row[groupIdx], grSel, true)) {
      tally(row[emergingIdx], emergingCounts, /[,;\r\n]+/);
    }
    if (matchesSubstMultiToken(row[emergingIdx], emSel) && matchesSubstMultiToken(row[groupIdx], grSel, true)) {
      tally(row[tagsIdx], funcCounts, /[,;\r\n]+/);
    }
  });

  const renderChips = (containerId, badgeId, counts, colIdx, typeCls) => {
    const container = document.getElementById(containerId);
    const badge = document.getElementById(badgeId);
    if (!container) return;
    const keys = Object.keys(counts).sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));
    if (badge) badge.textContent = `${keys.length} tags`;
    const sel = substMultiSelectFilters[colIdx] || new Set();
    container.innerHTML = keys.length
      ? keys.map(k => `<span class="insight-chip ${typeCls} ${sel.has(k) ? 'active' : ''}" data-col="${colIdx}" data-tag="${escapeHtmlAttr(k)}" onclick="onSubstTagChipClick(this)">${escapeHtml(k)} <span class="insight-chip-badge">${counts[k]}</span></span>`).join('')
      : `<span class="text-sm text-muted">No ${typeCls} records</span>`;
  };

  renderChips('emergingTagsContainer', 'emergingCountBadge', emergingCounts, emergingIdx, 'emerging');
  renderChips('functionalTagsContainer', 'functionalCountBadge', funcCounts, tagsIdx, 'tag');
}

function onSubstTagChipClick(el) {
  if (!el) return;
  const colIdx = parseInt(el.getAttribute('data-col'), 10);
  const tagVal = el.getAttribute('data-tag');
  if (isNaN(colIdx) || tagVal === null) return;

  if (!substMultiSelectFilters[colIdx]) substMultiSelectFilters[colIdx] = new Set();
  substMultiSelectFilters[colIdx].has(tagVal) ? substMultiSelectFilters[colIdx].delete(tagVal) : substMultiSelectFilters[colIdx].add(tagVal);
  substCurrentPage = 1;
  filterSubstTableRows();
}

function syncSubstGroupButtonLabel() {
  const idx = substIndicesConfig.groupIdx;
  const selectedSet = substMultiSelectFilters[idx] || new Set();
  const selectedArr = Array.from(selectedSet);
  const btnEl = document.getElementById(`substMsBtn_${idx}`);
  const labelEl = document.getElementById(`substMsText_${idx}`);

  if (labelEl) {
    if (selectedArr.length === 0) {
      labelEl.textContent = 'Substance Group: All';
    } else if (selectedArr.length === 1) {
      labelEl.textContent = `Substance Group: ${selectedArr[0]}`;
    } else {
      labelEl.textContent = `Substance Group: ${selectedArr[0]} (+${selectedArr.length - 1})`;
    }
  }

  if (btnEl) {
    if (selectedArr.length === 0) {
      btnEl.removeAttribute('data-tooltip');
    } else if (selectedArr.length === 1) {
      btnEl.setAttribute('data-tooltip', `Selected Group:\n• ${selectedArr[0]}`);
    } else {
      btnEl.setAttribute('data-tooltip', `Selected Groups (${selectedArr.length}):\n${selectedArr.map(v => `• ${v}`).join('\n')}`);
    }
  }

  const chkAll = document.getElementById(`substChkAll_${idx}`);
  if (chkAll) chkAll.checked = selectedArr.length === 0;
}

function renderSubstGroupOptionsList() {
  const listEl = document.getElementById('substGroupOptionsList');
  if (!listEl) return;

  const idx = substIndicesConfig.groupIdx;
  const currentSet = substMultiSelectFilters[idx] || new Set();
  const kw = substGroupSearchQuery.toLowerCase().trim();
  const filteredItems = kw
    ? substGroupOptionItems.filter(item => item.value.toLowerCase().includes(kw))
    : substGroupOptionItems;

  if (!filteredItems.length) {
    listEl.innerHTML = '<div class="text-xs text-muted p-2 text-center">No matching groups</div>';
    return;
  }

  listEl.innerHTML = filteredItems.map(item => {
    const isChecked = currentSet.has(item.value);
    const labelHtml = item.value === '(blank)'
      ? '<span class="dropdown-blank">(blank)</span>'
      : `<span>${escapeHtml(item.value)}</span>`;
    return `
      <label class="multiselect-item" style="justify-content:space-between; gap:10px;" title="${escapeHtmlAttr(item.value)}">
        <span class="flex-start gap-2" style="min-width:0; overflow:hidden; text-overflow:ellipsis;">
          <input type="checkbox" value="${escapeHtmlAttr(item.value)}" ${isChecked ? 'checked' : ''} onchange="onSubstGroupOptionToggle(this)">
          <span style="overflow:hidden; text-overflow:ellipsis;">${labelHtml}</span>
        </span>
        <span class="text-xs text-muted" style="flex-shrink:0;">(${item.count.toLocaleString()})</span>
      </label>`;
  }).join('');
}

function filterSubstGroupDropdownOptions(val) {
  substGroupSearchQuery = String(val || '');
  const clearBtn = document.getElementById('substGroupSearchClearBtn');
  if (clearBtn) clearBtn.style.display = substGroupSearchQuery ? 'inline-flex' : 'none';
  renderSubstGroupOptionsList();
}

function clearSubstGroupSearch(ev) {
  if (ev) ev.stopPropagation();
  substGroupSearchQuery = '';
  const inp = document.getElementById('substGroupSearchInput');
  if (inp) {
    inp.value = '';
    inp.focus();
  }
  const clearBtn = document.getElementById('substGroupSearchClearBtn');
  if (clearBtn) clearBtn.style.display = 'none';
  renderSubstGroupOptionsList();
}

function onSubstGroupSelectAll(chk) {
  const idx = substIndicesConfig.groupIdx;
  if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
  substMultiSelectFilters[idx].clear();
  chk.checked = true;
  document.querySelectorAll('#substGroupOptionsList input[type="checkbox"]').forEach(c => { c.checked = false; });
  syncSubstGroupButtonLabel();
  substCurrentPage = 1;
  filterSubstTableRows();
}

function onSubstGroupOptionToggle(chk) {
  const idx = substIndicesConfig.groupIdx;
  if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
  const val = chk.value;
  chk.checked ? substMultiSelectFilters[idx].add(val) : substMultiSelectFilters[idx].delete(val);
  syncSubstGroupButtonLabel();
  substCurrentPage = 1;
  filterSubstTableRows();
}

function toggleSubstGroupDropdown() {
  const idx = substIndicesConfig.groupIdx;
  WsDropdown.toggle(`substMsDropdown_${idx}`, `substMsBtn_${idx}`, dd => {
    if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
    const currentSet = substMultiSelectFilters[idx];
    const countsMap = new Map();
    let blankCount = 0;

    getSubstAvailableRows(idx).forEach(row => {
      const val = trimVal(row[idx]);
      if (!val) {
        blankCount++;
      } else {
        const rowTokens = new Set(val.split(/[|\r\n]+/).map(t => t.trim()).filter(Boolean));
        rowTokens.forEach(tok => countsMap.set(tok, (countsMap.get(tok) || 0) + 1));
      }
    });

    const sortedItems = Array.from(countsMap.entries())
      .sort((a, b) => a[0].localeCompare(b[0], undefined, { numeric: true, sensitivity: 'base' }))
      .map(([value, count]) => ({ value, count }));

    if (blankCount > 0) {
      sortedItems.unshift({ value: '(blank)', count: blankCount });
    }
    substGroupOptionItems = sortedItems;

    const validSet = new Set(sortedItems.map(it => it.value));
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    syncSubstGroupButtonLabel();

    dd.innerHTML = `
      <div style="flex-shrink:0; background:#fff; padding:8px 8px 4px; border-bottom:1px solid var(--border-gray);">
        <div style="position:relative; display:flex; align-items:center; width:100%;">
          <input type="text" id="substGroupSearchInput" placeholder="Search substance group..." value="${escapeHtmlAttr(substGroupSearchQuery)}"
            style="width:100%; height:31px; padding:4px 26px 4px 10px; font-size:0.80rem; border:1px solid var(--border-darker); border-radius:5px; outline:none; background:#fff; color:var(--text-main); font-family:inherit; box-sizing:border-box;"
            onfocus="this.style.borderColor='var(--primary-green)'; this.style.boxShadow='0 0 0 2px rgba(22, 163, 74, 0.15)';"
            onblur="this.style.borderColor='var(--border-darker)'; this.style.boxShadow='none';"
            oninput="filterSubstGroupDropdownOptions(this.value)" onclick="event.stopPropagation()">
          <button type="button" id="substGroupSearchClearBtn" onclick="clearSubstGroupSearch(event)" title="Clear search"
            style="display:${substGroupSearchQuery ? 'inline-flex' : 'none'}; position:absolute; right:6px; align-items:center; justify-content:center; width:18px; height:18px; border:none; border-radius:50%; background:#e2e8f0; color:#475569; font-size:0.72rem; line-height:1; cursor:pointer; padding:0;">&times;</button>
        </div>
        <label class="multiselect-item" style="margin-top:6px; padding:4px 4px;">
          <input type="checkbox" id="substChkAll_${idx}" ${currentSet.size === 0 ? 'checked' : ''} onchange="onSubstGroupSelectAll(this)">
          <span>(Select All)</span>
        </label>
      </div>
      <div id="substGroupOptionsList" style="flex:1; min-height:0; overflow-y:auto; padding:6px; display:flex; flex-direction:column; gap:2px;"></div>`;

    renderSubstGroupOptionsList();
    requestAnimationFrame(() => document.getElementById('substGroupSearchInput')?.focus());
  });
}

function toggleSubstDropdown(idx) {
  WsDropdown.toggle(`substMsDropdown_${idx}`, `substMsBtn_${idx}`, dd => {
    if (!substMultiSelectFilters[idx]) substMultiSelectFilters[idx] = new Set();
    const currentSet = substMultiSelectFilters[idx];
    const uniqueSet = new Set();
    let hasBlank = false;
    const splitRegex = idx === substIndicesConfig.groupIdx ? /[|\r\n]+/ : /[,;|\r\n]+/;

    getSubstAvailableRows(idx).forEach(row => {
      const val = trimVal(row[idx]);
      if (!val) hasBlank = true;
      else val.split(splitRegex).map(t => t.trim()).filter(Boolean).forEach(tok => uniqueSet.add(tok));
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`substMsText_${idx}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `substChkAll_${idx}`,
      formatLabel: val => (idx === substIndicesConfig.gadslIdx ? renderGadslBadge(val) || escapeHtml(val) : escapeHtml(val)),
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`substMsText_${idx}`, currentSet, `substChkAll_${idx}`);
        substCurrentPage = 1;
        filterSubstTableRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`substMsText_${idx}`, currentSet, `substChkAll_${idx}`);
        substCurrentPage = 1;
        filterSubstTableRows();
      }
    });
  });
}

function onSubstFilterChange(idx, val) {
  substTableFilters[idx] = val.toLowerCase().trim();
  substCurrentPage = 1;
  clearTimeout(substFilterDebounceTimer);
  substFilterDebounceTimer = setTimeout(filterSubstTableRows, 120);
}

function filterSubstTableRows() {
  substFilteredIndices = [];
  substanceDataset.forEach((row, rIdx) => {
    for (let i = 0; i < substTableFilters.length; i++) {
      if (substTableFilters[i] && !trimVal(row[i]).toLowerCase().includes(substTableFilters[i])) return;
    }
    for (const [idxStr, selectedSet] of Object.entries(substMultiSelectFilters)) {
      if (!selectedSet.size) continue;
      const colIdx = parseInt(idxStr, 10);
      if (!matchesSubstMultiToken(row[colIdx], selectedSet, colIdx === substIndicesConfig.groupIdx)) return;
    }
    substFilteredIndices.push(rIdx);
  });

  updateSubstTopTags();
  renderSubstCurrentPage();
}

function renderSubstCurrentPage() {
  const tbody = document.getElementById('substTableDataBody');
  if (!tbody) return;

  const totalMatches = substFilteredIndices.length;
  const totalPages = Math.ceil(totalMatches / substPageSize) || 1;
  substCurrentPage = Math.max(1, Math.min(substCurrentPage, totalPages));
  const start = (substCurrentPage - 1) * substPageSize;
  const end = Math.min(start + substPageSize, totalMatches);

  let html = '';
  for (let i = start; i < end; i++) {
    const realIdx = substFilteredIndices[i], row = substanceDataset[realIdx];
    const noCellHtml = `<td class="data-cell text-center text-muted text-sm col-no">${(i + 1).toLocaleString()}</td>`;
    html += '<tr>' + noCellHtml + substDisplayHeaders.map((_, cIdx) => {
      const val = trimVal(row[cIdx]);
      const safeVal = escapeHtml(val);
      const safeAttr = escapeHtmlAttr(val);
      const colClass = SUBST_COL_CLASSES[cIdx] || '';

      if (cIdx === substIndicesConfig.casIdx) {
        const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(val);
        return `<td class="data-cell ${colClass}"><div class="flex-between gap-1" style="width:100%; min-width:0;">${val ? `<span class="clickable-cid" data-cas="${safeAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy">${safeVal}</span>` : '<span></span>'}<div class="flex-start gap-1" style="flex-shrink:0;">${isValidCas ? `<button type="button" class="btn-view-drawer" onclick="openEchaChemSearch('${safeAttr}', event)" data-tooltip="Search in ECHACHEM">🔗</button>` : ''}<button type="button" class="btn-view-drawer" onclick="openSubstDetailsDrawer(${realIdx})" data-tooltip="Click to view details">📑</button></div></div></td>`;
      }
      if (cIdx === substIndicesConfig.gadslIdx) {
        return `<td class="data-cell text-center ${colClass}">${renderGadslBadge(val)}</td>`;
      }
      return `<td class="data-cell text-left ${colClass}" title="${safeAttr}" style="padding-left:8px;">${safeVal}</td>`;
    }).join('') + '</tr>';
  }

  tbody.innerHTML = html || '<tr><td colspan="8" class="empty-state-row text-sm">No matching records found.</td></tr>';
  const badge = document.getElementById('substViewerBadgeCount');
  if (badge) badge.textContent = `Showing ${totalMatches.toLocaleString()} of ${substanceDataset.length.toLocaleString()} substances`;
  syncPaginationUI({ infoId: 'pageInfoDisplay', prevId: 'btnPrevPage', nextId: 'btnNextPage', page: substCurrentPage, totalPages });
}

const onSubstCasCellClick = (el, ev) => { if (el) copyTextToClipboard(el.getAttribute('data-cas'), el, ev); };
const goToSubstPage = p => { substCurrentPage = p; renderSubstCurrentPage(); };
const changeSubstPageSize = s => { substPageSize = parseInt(s, 10) || 100; substCurrentPage = 1; renderSubstCurrentPage(); };

function resetSubstanceFilters() {
  document.querySelectorAll('#substTableFilterRow .filter-input').forEach(i => { i.value = ''; });
  substTableFilters = Array(substDisplayHeaders.length).fill('');
  substGroupSearchQuery = '';
  Object.keys(substMultiSelectFilters).forEach(idx => {
    substMultiSelectFilters[idx].clear();
    if (parseInt(idx, 10) === substIndicesConfig.groupIdx) {
      syncSubstGroupButtonLabel();
    } else {
      WsDropdown.syncLabel(`substMsText_${idx}`, substMultiSelectFilters[idx], `substChkAll_${idx}`);
    }
  });
  syncSubstGroupButtonLabel();
  substCurrentPage = 1;
  filterSubstTableRows();
}

// =========================================================================
// 4. ON-DEMAND SUBSTANCE DETAILS DRAWER (K~S Meta Data + J/R/S Details)
// =========================================================================
async function fetchSupabaseSubstanceDetailRpc(casVal, nameVal) {
  const resp = await fetch(`${SUBST_SUPABASE_URL}/rest/v1/rpc/get_substance_detail`, {
    method: 'POST',
    headers: { apikey: SUBST_SUPABASE_KEY, Authorization: `Bearer ${SUBST_SUPABASE_KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_cas: casVal || '', p_name: nameVal || '' })
  });
  if (!resp.ok) throw new Error(`RPC error: ${resp.status}`);
  return await resp.json();
}

async function openSubstDetailsDrawerByCasName(rawCas, rawName, fallbackEmerging = '', fallbackExtra = {}) {
  const casVal = trimVal(rawCas);
  const nameVal = trimVal(rawName);
  const cacheKey = `${casVal}___${nameVal}`;

  const titleEl = document.getElementById('drawerSubstanceTitle');
  if (titleEl) {
    const safeCas = escapeHtml(casVal), safeCasAttr = escapeHtmlAttr(casVal);
    const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(casVal);
    titleEl.innerHTML = `
      <div class="flex-start gap-2 flex-wrap">
        <span class="flex-start gap-1">🧪 CAS: ${cleanVal(casVal) ? `<span class="clickable-cid btn-action-soft text-xs font-bold" data-cas="${safeCasAttr}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy" style="height:24px; padding:0 8px;">${safeCas}</span>` : '-'}</span>
        ${isValidCas ? `<button type="button" onclick="openEchaChemSearch('${safeCasAttr}', event)" data-tooltip="Search in ECHACHEM" class="btn-action-soft text-xs" style="height:24px; padding:0 8px;">🔗 ECHACHEM</button>` : ''}
      </div>`;
  }

  const infoCard = document.getElementById('drawerInfoCard');
  const extContainer = document.getElementById('drawerExtendedContainer');
  if (infoCard) infoCard.innerHTML = '<div class="drawer-info-row empty-state-row text-sm" style="grid-column:1/-1;"><span>Loading metadata...</span></div>';
  if (extContainer) extContainer.innerHTML = '<div class="empty-state-row text-sm bg-slate" style="border-radius:8px;"><span>Loading details on-demand...</span></div>';
  document.getElementById('drawerOverlay')?.style.setProperty('display', 'flex');

  let detail = substDetailCache.get(cacheKey);
  let rateLimitMsg = '';
  if (!detail) {
    try {
      const res = await fetchSupabaseSubstanceDetailRpc(casVal, nameVal);
      if (res?.status === 'rate_limited') rateLimitMsg = res.message || 'Detail view rate limit exceeded. Please try again later.';
      else if (res?.status === 'success' && res.detail) { detail = res.detail; substDetailCache.set(cacheKey, detail); }
    } catch (e) { console.error(e); }
  }

  if (!detail) {
    if (infoCard) infoCard.innerHTML = '';
    if (extContainer) {
      extContainer.innerHTML = rateLimitMsg
        ? `<div style="background:#fef3c7; border:1px solid #f59e0b; color:#92400e; border-radius:8px; padding:16px; text-align:center; font-size:0.84rem; line-height:1.5;">⚠️ ${escapeHtml(rateLimitMsg)}</div>`
        : '<div class="text-danger p-2 text-center">Failed to load detail information.</div>';
    }
    return;
  }

  const cleanD = v => { const s = cleanVal(v); return s === 'null' ? '' : s; };
  const resolvedName = cleanD(detail.name || nameVal);

  // Top 2-column Meta Data layout (4 rows x 2 columns)
  const metaGridFields = [
    { label: 'Name', val: resolvedName },
    { label: 'Name (Alt)', val: cleanD(detail.name_alt), wrap: true },
    { label: 'Emerging', val: cleanD(detail.emerging || fallbackEmerging) },
    { label: 'Tags', val: cleanD(detail.tags), wrap: true },
    { label: 'REACH SVHC Entry & Inclusion Date', val: cleanD(detail.reach_svhc_detail) },
    { label: 'REACH XIV Entry & Sunset Date', val: formatSubstDateStr(detail.reach_xiv_detail) },
    { label: 'REACH XVII Entry', val: cleanD(detail.reach_xvii_detail) },
    { label: 'SC POPs', val: cleanD(detail.sc_pops) }
  ];

  const fullWidthRegFields = [
    { label: 'ECHA', val: cleanD(detail.echa || fallbackExtra.echa) },
    { label: 'Prop65', val: cleanD(detail.prop65 || fallbackExtra.prop65) },
    { label: 'K-REACH/POPs', val: cleanD(detail.kreach_pops || fallbackExtra.kreach_pops) },
    { label: 'Substance Group', val: cleanD(detail.substance_group || fallbackExtra.substance_group) }
  ];

  if (infoCard) {
    const topGridHtml = metaGridFields.map(f => {
      const rowStyle = f.wrap ? ' style="align-items:flex-start; line-height:1.45;"' : '';
      const labelStyle = f.wrap ? ' style="margin-top:1px;"' : '';
      const valStyle = f.wrap ? ' style="white-space:normal; word-break:break-word;"' : '';
      return `<div class="drawer-info-row"${rowStyle}><span class="drawer-info-label"${labelStyle}>${escapeHtml(f.label)}</span><span class="drawer-info-val"${valStyle} title="${escapeHtmlAttr(f.val)}">${escapeHtml(f.val)}</span></div>`;
    }).join('');

    const dividerHtml = '<div style="grid-column:1/-1; border-top:1px dashed #cbd5e1; margin:4px 0;"></div>';

    const bottomRowsHtml = fullWidthRegFields.map(f =>
      `<div class="drawer-info-row" style="grid-column:1/-1; align-items:flex-start; line-height:1.45;"><span class="drawer-info-label" style="margin-top:1px;">${escapeHtml(f.label)}</span><span class="drawer-info-val" style="white-space:normal; word-break:break-word;" title="${escapeHtmlAttr(f.val)}">${escapeHtml(f.val)}</span></div>`
    ).join('');

    infoCard.innerHTML = topGridHtml + dividerHtml + bottomRowsHtml;
  }
  // J column (GADSL Details) placed right after Tags, followed by R & S columns
  const detailRows = [
    { label: 'GADSL Details', val: detail.gadsl_details },
    { label: 'Generic Applications / Remarks', val: detail.remarks },
    { label: 'Regulatory Notes', val: detail.regulatory_notes }
  ];

  if (extContainer) {
    extContainer.innerHTML = `<div class="drawer-matrix-table-wrap"><table class="drawer-matrix-table"><tbody>${detailRows.map(cfg => `<tr><td class="drawer-matrix-label">📝 ${escapeHtml(cfg.label)}</td><td class="drawer-matrix-val">${renderClickableContent(cfg.val)}</td></tr>`).join('')}</tbody></table></div>`;
  }
}

async function openSubstDetailsDrawer(realIdx) {
  const row = substanceDataset[realIdx];
  if (!row) return;
  await openSubstDetailsDrawerByCasName(row[0], row[1], row[8], {
    echa: row[4],
    prop65: row[5],
    kreach_pops: row[6],
    substance_group: row[7]
  });
}

const closeDrawer = () => document.getElementById('drawerOverlay')?.style.setProperty('display', 'none');

// =========================================================================
// 5. SUBSTANCE CHECKER ENGINE
// Columns: No. | CAS | Name | GADSL | ECHA | Prop65 | K-REACH/POPs | Group | Emerging | Details
// =========================================================================
function parseSubstInputItems(text) {
  if (!text) return [];
  const seenKeys = new Set(), parsedItems = [];
  text.split(/\r?\n/).map(l => l.trim()).filter(Boolean).forEach(line => {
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
      rawCas = line;
    }
    const key = `${rawCas.toUpperCase()}___${rawName.toUpperCase()}`;
    if (!seenKeys.has(key)) { seenKeys.add(key); parsedItems.push({ rawCas, rawName }); }
  });
  return parsedItems;
}

function clearSubstCheckerInput() {
  const inp = document.getElementById('substCheckerInput');
  if (inp) inp.value = '';
  const lbl = document.getElementById('substCheckerCountLabel');
  if (lbl) lbl.textContent = '0 items detected';
  document.getElementById('substCheckerResultCard')?.style.setProperty('display', 'none');
  document.getElementById('substCheckerBadge')?.style.setProperty('display', 'none');
  substCheckerRawRows = []; substCheckerFilteredRows = [];
  substCheckerFilters = {}; substCheckerMultiFilters = {};
  activeSubstCheckerKpiFilterSet.clear();
}

function runSubstChecker() {
  const items = parseSubstInputItems(document.getElementById('substCheckerInput')?.value.trim());
  const lbl = document.getElementById('substCheckerCountLabel');
  if (lbl) lbl.textContent = `${items.length} unique items detected`;

  if (!items.length) return alert('Please enter or paste at least one substance/CAS item.');
  if (!substanceDataset.length) return alert('Master substance data is not loaded yet. Please wait for sync.');
  if (!substMasterCasMap.size) buildSubstanceIndexMaps();

  substCheckerRawRows = items.map(({ rawCas, rawName }) => {
    const casUpper = rawCas.toUpperCase();
    const matched = (casUpper && casUpper !== '-' && casUpper !== 'SYSTEM' && substMasterCasMap.get(casUpper))
      || substMasterNameMap.get(cleanSubstStr(rawName))
      || substMasterNameMap.get(cleanSubstStr(rawCas))
      || null;

    return matched
      ? {
          cas: matched[0] || rawCas,
          name: trimVal(matched[1]) || rawName || '',
          nameAlt: trimVal(matched[2]),
          gadsl: trimVal(matched[3]),
          echa: trimVal(matched[4]),
          prop65: trimVal(matched[5]),
          kreachPops: trimVal(matched[6]),
          substanceGroup: trimVal(matched[7]),
          emerging: trimVal(matched[8]),
          unmatched: ''
        }
      : {
          cas: rawCas || '',
          name: rawName || 'Unknown / Not in Master DB',
          nameAlt: '',
          gadsl: '',
          echa: '',
          prop65: '',
          kreachPops: '',
          substanceGroup: '',
          emerging: '',
          unmatched: 'O'
        };
  });

  activeSubstCheckerKpiFilterSet.clear();
  renderSubstCheckerKpiBar();

  const badge = document.getElementById('substCheckerBadge');
  if (badge) { badge.textContent = substCheckerRawRows.length; badge.style.display = 'inline-flex'; }
  document.getElementById('substCheckerResultCard')?.style.setProperty('display', 'block');

  substCheckerFilters = {};
  substCheckerMultiFilters = { gadsl: new Set(), emerging: new Set() };
  resetSubstCheckerFilterInputs();
  updateCheckerHeaderHintTooltips();
  filterSubstCheckerRows();
}

function renderSubstCheckerKpiBar() {
  const kpiBar = document.getElementById('substCheckerKpiBar');
  if (!kpiBar) return;

  const total = substCheckerRawRows.length;
  let gadslPCount = 0, unmatchedCount = 0;
  substCheckerRawRows.forEach(r => {
    const g = trimVal(r.gadsl).toUpperCase();
    if (g === 'P' || g === 'DP' || g.includes('P')) gadslPCount++;
    if (r.unmatched === 'O') unmatchedCount++;
  });

  const chips = [
    { key: 'ALL', label: '📥 CAS entered:', count: total, active: !activeSubstCheckerKpiFilterSet.size },
    { key: 'GADSL_P', label: '🚨 GADSL P:', count: gadslPCount, active: activeSubstCheckerKpiFilterSet.has('GADSL_P'), color: '#dc2626' },
    { key: 'UNMATCHED', label: '⚠️ Unmatched:', count: unmatchedCount, active: activeSubstCheckerKpiFilterSet.has('UNMATCHED'), color: '#ea580c' }
  ];

  kpiBar.innerHTML = chips.map(c => `
    <div class="smelter-analysis-kpi-chip insight-chip tag ${c.active ? 'active' : ''}" onclick="toggleSubstCheckerKpiFilter('${c.key}')">
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:600;">${c.label}</span>
      <span style="${c.color && !c.active ? `color:${c.color};` : ''} font-weight:700;">${c.count}</span>
    </div>`).join('');
}

function toggleSubstCheckerKpiFilter(type) {
  if (type === 'ALL') activeSubstCheckerKpiFilterSet.clear();
  else activeSubstCheckerKpiFilterSet.has(type) ? activeSubstCheckerKpiFilterSet.delete(type) : activeSubstCheckerKpiFilterSet.add(type);
  renderSubstCheckerKpiBar();
  filterSubstCheckerRows();
}

function resetSubstCheckerFilterInputs() {
  ['checkerFilterCas', 'checkerFilterName', 'checkerFilterNameAlt', 'checkerFilterEcha', 'checkerFilterProp65', 'checkerFilterKreach'].forEach(id => {
    const el = document.getElementById(id); if (el) el.value = '';
  });
  ['gadsl', 'emerging'].forEach(k => {
    substCheckerMultiFilters[k]?.clear();
    WsDropdown.syncLabel(`checkerMsText_${k}`, substCheckerMultiFilters[k], `checkerChkAll_${k}`);
  });
}

function resetSubstCheckerFilter() {
  resetSubstCheckerFilterInputs();
  substCheckerFilters = {};
  activeSubstCheckerKpiFilterSet.clear();
  renderSubstCheckerKpiBar();
  filterSubstCheckerRows();
}

function onSubstCheckerFilterChange(propKey, val) {
  substCheckerFilters[propKey] = val.trim();
  clearTimeout(substCheckerFilterDebounceTimer);
  substCheckerFilterDebounceTimer = setTimeout(filterSubstCheckerRows, 120);
}

function toggleSubstCheckerDropdown(key) {
  WsDropdown.toggle(`checkerMsDropdown_${key}`, `checkerMsBtn_${key}`, dd => {
    if (!substCheckerMultiFilters[key]) substCheckerMultiFilters[key] = new Set();
    const currentSet = substCheckerMultiFilters[key];
    const uniqueSet = new Set();
    let hasBlank = false;
    const splitRegex = /[,;|\r\n]+/;

    substCheckerRawRows.forEach(r => {
      const val = cleanVal(r[key]);
      if (!val) hasBlank = true;
      else val.split(splitRegex).map(t => t.trim()).filter(Boolean).forEach(tok => uniqueSet.add(tok));
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`checkerMsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `checkerChkAll_${key}`,
      formatLabel: v => (key === 'gadsl' ? renderGadslBadge(v) || escapeHtml(v) : escapeHtml(v)),
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`checkerMsText_${key}`, currentSet, `checkerChkAll_${key}`);
        filterSubstCheckerRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`checkerMsText_${key}`, currentSet, `checkerChkAll_${key}`);
        filterSubstCheckerRows();
      }
    });
  });
}

function filterSubstCheckerRows() {
  substCheckerFilteredRows = substCheckerRawRows.filter(r => {
    if (activeSubstCheckerKpiFilterSet.size) {
      let ok = false;
      const g = trimVal(r.gadsl).toUpperCase();
      if (activeSubstCheckerKpiFilterSet.has('GADSL_P') && (g === 'P' || g === 'DP' || g.includes('P'))) ok = true;
      if (activeSubstCheckerKpiFilterSet.has('UNMATCHED') && r.unmatched === 'O') ok = true;
      if (!ok) return false;
    }
    for (const [propKey, kw] of Object.entries(substCheckerFilters)) {
      if (kw && !trimVal(r[propKey]).toLowerCase().includes(kw.toLowerCase())) return false;
    }
    for (const [key, set] of Object.entries(substCheckerMultiFilters)) {
      if (!set?.size) continue;
      if (!matchesSubstMultiToken(r[key], set, false)) return false;
    }
    return true;
  });
  renderSubstCheckerTable();
}

function renderSubstCheckerTable() {
  const tbody = document.getElementById('substCheckerTableBody');
  if (!tbody) return;

  const badge = document.getElementById('substCheckerResultBadge');
  if (badge) badge.textContent = `Showing ${substCheckerFilteredRows.length} of ${substCheckerRawRows.length} records`;

  if (!substCheckerFilteredRows.length) {
    tbody.innerHTML = '<tr><td colspan="9" class="empty-state-row text-sm">No matching substance records found.</td></tr>';
    return;
  }

  tbody.innerHTML = substCheckerFilteredRows.map((r, i) => {
    const isValidCas = /^\d{2,7}-\d{2}-\d$/.test(r.cas || '');
    const detailBtnHtml = r.unmatched !== 'O'
      ? `<button type="button" class="btn-view-drawer" onclick="openSubstRemarksModal(${i})" data-tooltip="Click to view details">📑</button>`
      : '';

    return `
      <tr>
        <td class="data-cell text-center text-muted text-sm">${i + 1}</td>
        <td class="data-cell text-left font-mono">
          <div class="flex-between gap-1" style="width:100%; min-width:0;">
            <span class="clickable-cid text-sm" data-cas="${escapeHtmlAttr(r.cas)}" onclick="onSubstCasCellClick(this, event)" data-tooltip="Click to copy">${escapeHtml(r.cas)}</span>
            <div class="flex-start gap-1" style="flex-shrink:0;">
              ${isValidCas ? `<button type="button" class="btn-view-drawer" onclick="openEchaChemSearch('${escapeHtmlAttr(r.cas)}', event)" data-tooltip="Search in ECHACHEM">🔗</button>` : ''}
              ${detailBtnHtml}
            </div>
          </div>
        </td>
        <td class="data-cell text-sm cell-ellipsis" title="${escapeHtmlAttr(r.name)}">${escapeHtml(r.name)}</td>
        <td class="data-cell text-sm cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.nameAlt))}">${escapeHtml(cleanVal(r.nameAlt))}</td>
        <td class="data-cell text-center">${renderGadslBadge(r.gadsl)}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.echa))}">${escapeHtml(cleanVal(r.echa))}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.prop65))}">${escapeHtml(cleanVal(r.prop65))}</td>
        <td class="data-cell text-left text-sm cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.kreachPops))}">${escapeHtml(cleanVal(r.kreachPops))}</td>
        <td class="data-cell text-center text-sm cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.emerging))}">${escapeHtml(cleanVal(r.emerging))}</td>
      </tr>`;
  }).join('');
}

async function openSubstRemarksModal(filteredIdx) {
  const row = substCheckerFilteredRows[filteredIdx];
  if (!row) return;
  await openSubstDetailsDrawerByCasName(row.cas, row.name, row.emerging, {
    echa: row.echa,
    prop65: row.prop65,
    kreach_pops: row.kreachPops,
    substance_group: row.substanceGroup
  });
}

const closeSubstRemarksModal = () => document.getElementById('substRemarksModal')?.style.setProperty('display', 'none');

async function copySubstCheckerTable() {
  if (!substCheckerFilteredRows.length) return alert('No substance analysis records available to copy.');
  const btn = document.getElementById('btnCopySubstChecker');
  const headers = ['No.', 'CAS', 'Name', 'Name (Alt)', 'GADSL', 'ECHA', 'Prop65', 'K-REACH/POPs', 'Emerging'];
  const rowsData = substCheckerFilteredRows.map((r, i) => [
    i + 1, r.cas, r.name, r.nameAlt, r.gadsl, r.echa, r.prop65, r.kreachPops, r.emerging
  ]);
  const ok = await copyFormattedTableToClipboard(headers, rowsData, btn, btn?.innerHTML || '📋 Copy');
  if (!ok) alert('Failed to copy table.');
}

// =========================================================================
// 6. INDUSTRY UPDATES ENGINE (Supabase: ws_industry_updates + Admin CRUD)
// =========================================================================
async function fetchIndustryUpdatesFromSupabase() {
  const sb = getChemhubSupabase();
  if (!sb) return [];

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  const selectCols = 'id, monitored_at, region, source_endpoint, source_url, published_date, title, link_url, jurisdiction, status, category, type, regulation, summary, more_details_url, remarks';
  let mergedRows = [];

  if (!isAdmin) {
    const { data, error } = await sb
      .from('ws_industry_updates')
      .select(selectCols)
      .in('status', ['In Progress', 'in-progress', 'In-Progress', 'Completed', 'completed'])
      .order('monitored_at', { ascending: false })
      .order('id', { ascending: false });
    if (error) { console.error('fetchIndustryUpdatesFromSupabase error:', error); return []; }
    mergedRows = Array.isArray(data) ? data : [];
  } else {
    const queryRange = (from, to) => sb
      .from('ws_industry_updates')
      .select(selectCols)
      .order('monitored_at', { ascending: false })
      .order('id', { ascending: false })
      .range(from, to);

    const [res1, res2] = await Promise.all([queryRange(0, 999), queryRange(1000, 1999)]);
    if (res1.error) { console.error('fetchIndustryUpdatesFromSupabase error:', res1.error); return []; }
    if (res2.error) console.warn('fetchIndustryUpdatesFromSupabase (1000-1999) warning:', res2.error);

    const dedupMap = new Map();
    [...(res1.data || []), ...(res2.data || [])].forEach(row => {
      if (row && row.id != null && !dedupMap.has(row.id)) dedupMap.set(row.id, row);
    });
    mergedRows = Array.from(dedupMap.values());
  }

  substIndustryUpdatesRawData = mergedRows;
  if (document.getElementById('substSubPaneRegNews')?.classList.contains('active')) renderSubstRegNewsTable();
  return substIndustryUpdatesRawData;
}

async function loadAndRenderIndustryUpdates(forceRefresh = false) {
  if (forceRefresh || !substIndustryUpdatesRawData.length) await fetchIndustryUpdatesFromSupabase();
  renderSubstRegNewsTable();
}

const reloadIndustryUpdates = () => loadAndRenderIndustryUpdates(true);

function getSubstRegNewsSummaryText(row) {
  const rawSummary = cleanVal(row.summary);
  if (rawSummary) return { text: rawSummary, isPlaceholder: false };
  const stClean = trimVal(row.status).toLowerCase().replace(/\s+/g, '-');
  if (stClean === 'in-progress') return { text: 'Under Review - To Be Updated Soon', isPlaceholder: true };
  if (stClean === 'completed') return { text: 'No Notable Updates', isPlaceholder: true };
  return { text: '', isPlaceholder: true };
}

function renderSubstRegNewsTable() {
  const table = document.getElementById('substRegNewsTable');
  const headRow = document.getElementById('substRegNewsHeadRow');
  const filterRow = document.getElementById('substRegNewsFilterRow');
  const tbody = document.getElementById('substRegNewsTableBody');
  const badge = document.getElementById('substRegNewsBadgeCount');
  if (!table || !headRow || !filterRow || !tbody) return;

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  updateChemhubAdminUI();

  substRegNewsRows = (substIndustryUpdatesRawData || []).filter(row => {
    if (isAdmin) return true;
    const stClean = trimVal(row.status).toLowerCase().replace(/\s+/g, '-');
    return stClean === 'completed' || stClean === 'in-progress';
  });

  const columns = [
    { label: 'No.', colClass: 'col-iu-no', filterType: 'none' },
    { label: 'Monitored', colClass: 'col-iu-monitored', filterType: 'text', prop: 'monitored_at' },
    { label: 'Source / Endpoint', colClass: 'col-iu-source', filterType: 'text', prop: 'source_endpoint' },
    { label: 'Title', colClass: isAdmin ? 'col-iu-title-admin' : 'col-iu-title', filterType: 'text', prop: 'title' },
    ...(isAdmin ? [{ label: 'Status', colClass: 'col-iu-status', filterType: 'dropdown', key: 'status', prop: 'status' }] : []),
    { label: 'Category', colClass: 'col-iu-category', filterType: 'dropdown', key: 'category', prop: 'category' },
    { label: 'Jurisdiction', colClass: 'col-iu-jurisdiction', filterType: 'dropdown', key: 'jurisdiction', prop: 'jurisdiction' },
    { label: 'Regulation', colClass: 'col-iu-regulation', filterType: 'dropdown', key: 'regulation', prop: 'regulation' },
    { label: 'Type', colClass: 'col-iu-type', filterType: 'dropdown', key: 'type', prop: 'type' },
    { label: 'Summary', colClass: 'col-iu-summary', filterType: 'text', prop: 'summary' },
    ...(isAdmin ? [{ label: 'Action', colClass: 'col-iu-action', filterType: 'none' }] : [])
  ];

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  colgroup.innerHTML = columns.map(c => `<col class="${c.colClass}">`).join('');
  table.insertBefore(colgroup, table.firstChild);

  headRow.innerHTML = columns.map(c => `<th class="data-table-th text-sm ${c.colClass}" title="${escapeHtmlAttr(c.label)}">${escapeHtml(c.label)}</th>`).join('');
  filterRow.innerHTML = columns.map(c => {
    if (c.filterType === 'none') return `<th class="filter-th ${c.colClass}"></th>`;
    if (c.filterType === 'dropdown') {
      const curSet = substRegNewsMultiFilters[c.key] || new Set();
      return `
        <th class="filter-th ${c.colClass}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="substNewsMsBtn_${c.key}" onclick="toggleSubstRegNewsDropdown('${c.key}')">
              <span class="multiselect-btn-text" id="substNewsMsText_${c.key}">${curSet.size ? `${curSet.size} selected` : 'All'}</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="substNewsMsDropdown_${c.key}"></div>
          </div>
        </th>`;
    }
    const curVal = substRegNewsFilters[c.prop] || '';
    return `<th class="filter-th ${c.colClass}"><input type="text" class="filter-input" placeholder="Filter..." value="${escapeHtmlAttr(curVal)}" oninput="onSubstRegNewsFilterChange('${c.prop}', this.value)"></th>`;
  }).join('');

  if (!substRegNewsRows.length) {
    tbody.innerHTML = `<tr><td colspan="${columns.length}" class="empty-state-row text-sm">No Regulatory Updates Found.</td></tr>`;
    if (badge) badge.textContent = '0 items';
    return;
  }
  filterSubstRegNewsRows();
}

function getSubstRegNewsAvailableRows(excludeKey = '') {
  const multiKeys = ['status', 'category', 'jurisdiction', 'regulation', 'type'];
  return substRegNewsRows.filter(row => {
    for (const k of multiKeys) {
      if (k === excludeKey || !substRegNewsMultiFilters[k]?.size) continue;
      if (!substRegNewsMultiFilters[k].has(trimVal(row[k]) || '(blank)')) return false;
    }
    for (const [prop, kw] of Object.entries(substRegNewsFilters)) {
      if (!kw) continue;
      const cellVal = (prop === 'summary' ? getSubstRegNewsSummaryText(row).text : String(row[prop] || '')).toLowerCase();
      if (!cellVal.includes(kw)) return false;
    }
    return true;
  });
}

function toggleSubstRegNewsDropdown(key) {
  WsDropdown.toggle(`substNewsMsDropdown_${key}`, `substNewsMsBtn_${key}`, dd => {
    if (!substRegNewsMultiFilters[key]) substRegNewsMultiFilters[key] = new Set();
    const currentSet = substRegNewsMultiFilters[key];
    const uniqueSet = new Set();
    let hasBlank = false;

    getSubstRegNewsAvailableRows(key).forEach(row => {
      const val = trimVal(row[key]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`substNewsMsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `substNewsChkAll_${key}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`substNewsMsText_${key}`, currentSet, `substNewsChkAll_${key}`);
        filterSubstRegNewsRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`substNewsMsText_${key}`, currentSet, `substNewsChkAll_${key}`);
        filterSubstRegNewsRows();
      }
    });
  });
}

function onSubstRegNewsFilterChange(prop, val) {
  substRegNewsFilters[prop] = val.toLowerCase().trim();
  substRegNewsCurrentPage = 1;
  filterSubstRegNewsRows();
}

function resetSubstRegNewsFilters() {
  substRegNewsFilters = {};
  ['status', 'category', 'jurisdiction', 'regulation', 'type'].forEach(key => {
    substRegNewsMultiFilters[key].clear();
    WsDropdown.syncLabel(`substNewsMsText_${key}`, substRegNewsMultiFilters[key], `substNewsChkAll_${key}`);
  });
  document.querySelectorAll('#substRegNewsFilterRow .filter-input').forEach(i => { i.value = ''; });
  substRegNewsCurrentPage = 1;
  filterSubstRegNewsRows();
}

function filterSubstRegNewsRows() {
  substRegNewsFilteredRows = getSubstRegNewsAvailableRows('');
  renderSubstRegNewsCurrentPage();
}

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
  syncPaginationUI({ infoId: 'substNewsPageInfoDisplay', prevId: 'btnSubstNewsPrevPage', nextId: 'btnSubstNewsNextPage', page: substRegNewsCurrentPage, totalPages });

  if (!totalMatches) {
    tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state-row text-sm">No matching regulatory news found.</td></tr>`;
    return;
  }

  const start = (substRegNewsCurrentPage - 1) * substRegNewsPageSize;
  const end = Math.min(start + substRegNewsPageSize, totalMatches);
  const wrapStyle = 'display:block; white-space:normal; word-break:break-word; line-height:1.4;';
  const isHttp = u => /^https?:\/\//i.test(u);

  let html = '';
  for (let i = start; i < end; i++) {
    const row = substRegNewsFilteredRows[i];
    const execTime = trimVal(row.monitored_at).split(' ')[0] || '-';
    const source = trimVal(row.source_endpoint), sourceUrl = trimVal(row.source_url);
    const title = trimVal(row.title), link = trimVal(row.link_url);
    const { text: summaryText, isPlaceholder } = getSubstRegNewsSummaryText(row);
    const moreDetails = trimVal(row.more_details_url), remarksText = trimVal(row.remarks);

    const sourceHtml = isHttp(sourceUrl)
      ? `<a href="${escapeHtmlAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none; ${wrapStyle}" title="${escapeHtmlAttr(source)}">${escapeHtml(source || '-')}</a>`
      : `<span style="${wrapStyle}" title="${escapeHtmlAttr(source)}">${escapeHtml(source || '-')}</span>`;

    const titleHtml = isHttp(link)
      ? `<a href="${escapeHtmlAttr(link)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none; ${wrapStyle}" title="${escapeHtmlAttr(title)}">${escapeHtml(title || '-')}</a>`
      : `<span style="color:#1f2937; ${wrapStyle}" title="${escapeHtmlAttr(title)}">${escapeHtml(title || '-')}</span>`;

    let summaryHtml = '<span class="text-muted">-</span>';
    if (summaryText) {
      if (isPlaceholder) {
        summaryHtml = `<div style="color:#94a3b8; font-size:0.75rem; line-height:1.4; white-space:pre-line; word-break:break-word;" title="${escapeHtmlAttr(summaryText)}">${escapeHtml(summaryText)}</div>`;
      } else if (isHttp(moreDetails)) {
        summaryHtml = `<a href="${escapeHtmlAttr(moreDetails)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none; font-size:0.75rem; line-height:1.4; display:block; white-space:pre-line; word-break:break-word;" title="${escapeHtmlAttr(summaryText)}">${escapeHtml(summaryText)}</a>`;
      } else {
        summaryHtml = `<div style="color:#475569; font-size:0.75rem; line-height:1.4; white-space:pre-line; word-break:break-word;" title="${escapeHtmlAttr(summaryText)}">${escapeHtml(summaryText)}</div>`;
      }
    }

    const adminStatusCell = isAdmin ? `<td class="data-cell text-center text-xs text-body cell-ellipsis" title="${escapeHtmlAttr(row.status)}">${escapeHtml(row.status)}</td>` : '';
    const adminActionCell = isAdmin
      ? `<td class="data-cell text-center"><button type="button" class="btn-row-action btn-edit" onclick="openIndustryUpdateModal(${row.id})" data-tooltip="${escapeHtmlAttr(remarksText ? `Edit (Remarks: ${remarksText})` : 'Edit item')}">✏️</button></td>`
      : '';

    html += `
      <tr>
        <td class="data-cell text-center text-muted text-sm">${i + 1}</td>
        <td class="data-cell text-center font-mono text-xs text-muted" title="${escapeHtmlAttr(row.monitored_at)}">${escapeHtml(execTime)}</td>
        <td class="data-cell text-sm col-multiline">${sourceHtml}</td>
        <td class="data-cell text-sm col-multiline">${titleHtml}</td>
        ${adminStatusCell}
        <td class="data-cell text-center text-sm text-body cell-ellipsis" title="${escapeHtmlAttr(row.category)}">${escapeHtml(row.category)}</td>
        <td class="data-cell text-center text-sm text-body cell-ellipsis" title="${escapeHtmlAttr(row.jurisdiction)}">${escapeHtml(row.jurisdiction)}</td>
        <td class="data-cell text-center text-sm text-body cell-ellipsis" title="${escapeHtmlAttr(row.regulation)}">${escapeHtml(row.regulation)}</td>
        <td class="data-cell text-center text-sm text-body cell-ellipsis" title="${escapeHtmlAttr(row.type)}">${escapeHtml(row.type)}</td>
        <td class="data-cell text-xs col-multiline">${summaryHtml}</td>
        ${adminActionCell}
      </tr>`;
  }
  tbody.innerHTML = html;
}

const goToSubstRegNewsPage = p => { substRegNewsCurrentPage = p; renderSubstRegNewsCurrentPage(); };
const changeSubstRegNewsPageSize = s => { substRegNewsPageSize = parseInt(s, 10) || 50; substRegNewsCurrentPage = 1; renderSubstRegNewsCurrentPage(); };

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

  const rec = id ? substIndustryUpdatesRawData.find(r => Number(r.id) === Number(id)) : null;
  document.getElementById('iuModalTitle').textContent = rec ? '📰 Edit Industry Update' : '📰 Add Industry Update';
  document.getElementById('btnIuModalDelete').style.display = rec ? 'inline-flex' : 'none';

  const setV = (elId, val) => { const el = document.getElementById(elId); if (el) el.value = val ?? ''; };
  setV('iuModalId', rec ? rec.id : '');
  setV('iuModalStatus', rec ? (rec.status || 'New') : 'In Progress');
  setV('iuModalSource', rec ? rec.source_endpoint : 'Manual Entry');
  setV('iuModalSourceUrl', rec?.source_url);
  setV('iuModalItemTitle', rec?.title);
  setV('iuModalLinkUrl', rec?.link_url);
  setV('iuModalCategory', rec?.category);
  setV('iuModalJurisdiction', rec?.jurisdiction);
  setV('iuModalRegulation', rec?.regulation);
  setV('iuModalType', rec?.type);
  setV('iuModalSummary', rec?.summary);
  setV('iuModalMoreDetailsUrl', rec?.more_details_url);
  setV('iuModalRemarks', rec?.remarks);

  modal.style.display = 'flex';
}

const closeIndustryUpdateModal = () => document.getElementById('industryUpdateModal')?.style.setProperty('display', 'none');

async function saveIndustryUpdateRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');

  const getV = id => trimVal(document.getElementById(id)?.value);
  const idVal = getV('iuModalId');
  const payload = {
    status: getV('iuModalStatus'),
    source_endpoint: getV('iuModalSource'),
    source_url: getV('iuModalSourceUrl'),
    title: getV('iuModalItemTitle'),
    link_url: getV('iuModalLinkUrl'),
    category: getV('iuModalCategory'),
    jurisdiction: getV('iuModalJurisdiction'),
    regulation: getV('iuModalRegulation'),
    type: getV('iuModalType'),
    summary: getV('iuModalSummary'),
    more_details_url: getV('iuModalMoreDetailsUrl'),
    remarks: getV('iuModalRemarks'),
    updated_at: new Date().toISOString()
  };

  if (!payload.status || !payload.source_endpoint || !payload.title) {
    return alert('Status, Source / Endpoint, and Title are required.');
  }

  const saveBtn = document.getElementById('btnIuModalSave');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    if (idVal) {
      const { error } = await sb.from('ws_industry_updates').update(payload).eq('id', Number(idVal));
      if (error) throw error;
    } else {
      const nowKst = formatKstDateTime(new Date());
      Object.assign(payload, {
        unique_key: `MANUAL_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        monitored_at: nowKst,
        region: payload.jurisdiction || 'Global',
        published_date: nowKst.split(' ')[0]
      });
      const { error } = await sb.from('ws_industry_updates').insert(payload);
      if (error) throw error;
    }
    closeIndustryUpdateModal();
    await loadAndRenderIndustryUpdates(true);
  } catch (err) {
    console.error('saveIndustryUpdateRecord error:', err);
    alert(`Failed to save record: ${err.message || err}`);
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Save'; }
  }
}

async function deleteIndustryUpdateRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const idVal = trimVal(document.getElementById('iuModalId')?.value);
  if (!idVal || !confirm('Are you sure you want to delete this record?')) return;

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

// =========================================================================
// 7. COMPLIANCE MILESTONES ENGINE (Supabase: ws_compliance_milestones)
// =========================================================================
const MILESTONE_MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

function formatYmToLabel(ym) {
  const m = String(ym || '').match(/^(\d{4})-(\d{2})$/);
  if (!m) return String(ym || '');
  const moIdx = parseInt(m[2], 10) - 1;
  return (moIdx >= 0 && moIdx <= 11) ? `${MILESTONE_MONTH_NAMES[moIdx]}, ${m[1]}` : String(ym || '');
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

  if (error) { console.error('fetchMilestonesFromSupabase error:', error); return []; }
  substMilestonesRawData = Array.isArray(data) ? data : [];
  if (document.getElementById('substSubPaneMilestones')?.classList.contains('active')) renderSubstMilestonesTable();
  return substMilestonesRawData;
}

async function loadAndRenderMilestones(forceRefresh = false) {
  if (forceRefresh || !substMilestonesRawData.length) await fetchMilestonesFromSupabase();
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
  if (countBadge) countBadge.textContent = `${substMilestonesRawData.length} items`;

  if (!substMilestonesRawData?.length) {
    wrapper.innerHTML = '<div class="empty-state-row text-sm">No Regulatory Milestones available.</div>';
    return;
  }

  const ymSet = new Set(), domainMetaMap = new Map(), cellEventsMap = new Map();
  substMilestonesRawData.forEach(item => {
    const dom = trimVal(item.domain), ym = trimVal(item.target_ym);
    if (!dom || !/^\d{4}-\d{2}$/.test(ym)) return;
    ymSet.add(ym);
    const ord = Number(item.domain_order) || 9999;
    if (!domainMetaMap.has(dom) || ord < domainMetaMap.get(dom).order) domainMetaMap.set(dom, { domain: dom, order: ord });
    const key = `${dom}|||${ym}`;
    if (!cellEventsMap.has(key)) cellEventsMap.set(key, []);
    cellEventsMap.get(key).push(item);
  });

  const sortedYms = Array.from(ymSet).sort();
  const sortedDomains = Array.from(domainMetaMap.values()).sort((a, b) => a.order - b.order || a.domain.localeCompare(b.domain));
  const currentYmStr = getKstDateOnly().slice(0, 7);
  let targetYm = sortedYms.filter(ym => ym <= currentYmStr).pop() || sortedYms[0] || '';

  let html = `
    <table class="timeline-table" style="min-width:${Math.max(900, 180 + sortedYms.length * 165)}px;">
      <thead>
        <tr>
          <th class="data-table-th reg-name-th">Domain</th>
          ${sortedYms.map(ym => {
            const isTarget = ym === targetYm;
            const style = isTarget ? 'background-color:var(--primary-green-subtle); border-bottom:2px solid var(--primary-green); color:var(--primary-green-hover);' : '';
            return `<th class="data-table-th text-center" ${isTarget ? 'data-target-year="true"' : ''} style="min-width:155px; ${style}">${escapeHtml(formatYmToLabel(ym))}</th>`;
          }).join('')}
        </tr>
      </thead>
      <tbody>`;

  sortedDomains.forEach(({ domain: dom }) => {
    const safeDomAttr = escapeHtmlAttr(dom);
    const addBtn = isAdmin ? `<button type="button" class="btn-action-soft text-xs" data-domain="${safeDomAttr}" onclick="openMilestoneModal(null, 'add_to_domain', this.getAttribute('data-domain'))" data-tooltip="Add milestone to ${safeDomAttr}" style="padding:2px 6px; line-height:1.2;">+ Add</button>` : '';

    html += `<tr><td class="data-cell reg-name-td text-main"><div class="flex-col gap-1" style="align-items:flex-start;"><span>${escapeHtml(dom)}</span>${addBtn}</div></td>` +
      sortedYms.map(ym => {
        const events = cellEventsMap.get(`${dom}|||${ym}`) || [];
        if (!events.length) return '<td class="data-cell text-center"></td>';
        const eventsHtml = events.map(ev => {
          const titleHtml = escapeHtml(ev.title || '').replace(/\n/g, '<br>');
          const url = trimVal(ev.link_url);
          const content = /^https?:\/\//i.test(url)
            ? `<a href="${escapeHtmlAttr(url)}" target="_blank" rel="noopener noreferrer" class="link-anchor" style="color:#0284c7;">${titleHtml}</a>`
            : `<span>${titleHtml}</span>`;
          const editBtn = isAdmin ? ` <button type="button" class="btn-row-action btn-edit" onclick="openMilestoneModal(${ev.id}, 'edit')" data-tooltip="Edit milestone" style="font-size:0.72rem; vertical-align:middle;">✏️</button>` : '';
          return `<div class="milestone-badge" style="display:block; margin:${events.length > 1 ? '4px 0' : '0'};">${content}${editBtn}</div>`;
        }).join('');
        return `<td class="data-cell text-center">${eventsHtml}</td>`;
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

function scrollSubstMilestonesToCurrentYear() {
  const wrapper = document.getElementById('substTimelineWrapper');
  if (!wrapper || wrapper.offsetParent === null || wrapper.scrollWidth <= wrapper.clientWidth) return;
  const targetTh = wrapper.querySelector('th[data-target-year="true"]');
  const stickyTh = wrapper.querySelector('th.reg-name-th');
  if (!targetTh) return;
  const anchorRight = stickyTh ? stickyTh.getBoundingClientRect().right : wrapper.getBoundingClientRect().left;
  const delta = targetTh.getBoundingClientRect().left - anchorRight;
  if (Math.abs(delta) > 1) wrapper.scrollLeft = Math.max(0, wrapper.scrollLeft + delta);
  substMilestonesInitialScrolled = true;
}

function getDomainOrderMap() {
  const map = new Map();
  let maxOrder = 0;
  substMilestonesRawData.forEach(item => {
    const d = trimVal(item.domain), ord = Number(item.domain_order) || 1;
    if (ord > maxOrder) maxOrder = ord;
    if (d && (!map.has(d) || ord < map.get(d))) map.set(d, ord);
  });
  return { map, maxOrder };
}

function openMilestoneModal(id = null, mode = 'add_to_domain', presetDomain = '') {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const modal = document.getElementById('milestoneModal');
  if (!modal) return;

  const rec = id ? substMilestonesRawData.find(r => Number(r.id) === Number(id)) : null;
  const defaultYm = getKstDateOnly().slice(0, 7);
  const domIn = document.getElementById('msModalDomain');

  document.getElementById('msModalTitle').textContent = rec ? '🏷️ Edit Milestone' : (mode === 'new_domain' ? '🏷️ Add New Domain' : `🏷️ Add Milestone (${presetDomain})`);
  document.getElementById('btnMsModalDelete').style.display = rec ? 'inline-flex' : 'none';
  document.getElementById('msModalId').value = rec ? rec.id : '';
  document.getElementById('msModalMode').value = rec ? 'edit' : mode;
  domIn.value = rec ? (rec.domain || '') : (mode === 'new_domain' ? '' : presetDomain);
  setIndustryUpdateFieldReadOnly(domIn, Boolean(rec) || mode !== 'new_domain');
  document.getElementById('msModalTargetYm').value = rec ? (rec.target_ym || defaultYm) : defaultYm;
  document.getElementById('msModalEventTitle').value = rec ? (rec.title || '') : '';
  document.getElementById('msModalLinkUrl').value = rec ? (rec.link_url || '') : '';
  modal.style.display = 'flex';
}

const closeMilestoneModal = () => document.getElementById('milestoneModal')?.style.setProperty('display', 'none');

async function saveMilestoneRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');

  const idVal = trimVal(document.getElementById('msModalId')?.value);
  const modeVal = trimVal(document.getElementById('msModalMode')?.value) || 'add_to_domain';
  const domVal = trimVal(document.getElementById('msModalDomain')?.value);
  const ymVal = trimVal(document.getElementById('msModalTargetYm')?.value);
  const titleVal = trimVal(document.getElementById('msModalEventTitle')?.value);
  const linkVal = trimVal(document.getElementById('msModalLinkUrl')?.value);

  if (!domVal || !ymVal || !titleVal) return alert('Domain, Target Month, and Milestone Title are required.');

  const { map: domainOrderMap, maxOrder } = getDomainOrderMap();
  if (modeVal === 'new_domain' && Array.from(domainOrderMap.keys()).some(k => k.toLowerCase() === domVal.toLowerCase())) {
    return alert(`Domain "${domVal}" already exists. Use "+ Add" inside that domain row.`);
  }

  const saveBtn = document.getElementById('btnMsModalSave');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }

  try {
    const payload = {
      domain: domVal, target_ym: ymVal,
      domain_order: domainOrderMap.has(domVal) ? domainOrderMap.get(domVal) : (maxOrder + 1),
      title: titleVal, link_url: linkVal, updated_at: new Date().toISOString()
    };
    const { error } = idVal
      ? await sb.from('ws_compliance_milestones').update(payload).eq('id', Number(idVal))
      : await sb.from('ws_compliance_milestones').insert(payload);
    if (error) throw error;
    closeMilestoneModal();
    await loadAndRenderMilestones(true);
  } catch (err) {
    console.error('saveMilestoneRecord error:', err);
    alert(`Failed to save milestone: ${err.message || err}`);
  } finally {
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Save'; }
  }
}

async function deleteMilestoneRecord() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const idVal = trimVal(document.getElementById('msModalId')?.value);
  if (!idVal || !confirm('Are you sure you want to delete this milestone?')) return;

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

function openDeleteDomainModal() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const modal = document.getElementById('deleteDomainModal');
  const sel = document.getElementById('delDomainSelect');
  if (!modal || !sel) return;

  const domains = Array.from(getDomainOrderMap().map.entries()).sort((a, b) => a[1] - b[1]).map(e => e[0]);
  if (!domains.length) return alert('No domains available to delete.');
  sel.innerHTML = domains.map(d => `<option value="${escapeHtmlAttr(d)}">${escapeHtml(d)}</option>`).join('');
  modal.style.display = 'flex';
}

const closeDeleteDomainModal = () => document.getElementById('deleteDomainModal')?.style.setProperty('display', 'none');

async function executeDeleteDomain() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const targetDomain = trimVal(document.getElementById('delDomainSelect')?.value);
  if (!targetDomain || !confirm(`Delete domain "${targetDomain}" and all of its milestones?`)) return;

  const sb = getChemhubSupabase();
  if (!sb) return alert('Database client unavailable.');
  const btn = document.getElementById('btnConfirmDeleteDomain');
  if (btn) { btn.disabled = true; btn.textContent = 'Deleting...'; }

  try {
    const { error } = await sb.from('ws_compliance_milestones').delete().eq('domain', targetDomain);
    if (error) throw error;
    closeDeleteDomainModal();
    await loadAndRenderMilestones(true);
  } catch (err) {
    console.error('executeDeleteDomain error:', err);
    alert(`Failed to delete domain: ${err.message || err}`);
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '🗑️ Delete Domain'; }
  }
}

// =========================================================================
// 8. MONITORING CHANNELS ENGINE (Admin Only)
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

  if (error) { console.error('fetchChannelsFromSupabase error:', error); return []; }
  chemhubChannelsRows = Array.isArray(data) ? data : [];
  if (document.getElementById('substSubPaneChannels')?.classList.contains('active')) renderChemhubChannelsTable();
  return chemhubChannelsRows;
}

async function loadAndRenderChemhubChannels(forceRefresh = false) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  if (forceRefresh || !chemhubChannelsRows.length) await fetchChannelsFromSupabase();
  renderChemhubChannelsTable();
}

function renderChemhubChannelsTable() {
  const table = document.getElementById('chemhubChannelsTable');
  const headRow = document.getElementById('chemhubChannelsHeadRow');
  const filterRow = document.getElementById('chemhubChannelsFilterRow');
  const tbody = document.getElementById('chemhubChannelsTableBody');
  const badge = document.getElementById('chemhubChannelsBadge');
  const verifiedBadge = document.getElementById('chemhubChannelsLastVerifiedBadge');
  if (!table || !headRow || !filterRow || !tbody) return;

  let latestVerified = '';
  chemhubChannelsRows.forEach(r => { const ts = trimVal(r.last_verified_at); if (ts && ts > latestVerified) latestVerified = ts; });
  if (verifiedBadge) verifiedBadge.textContent = latestVerified ? `Last Verified: ${latestVerified} KST(UTC+9)` : 'Last Verified: -';

  const columns = [
    { label: 'No.', colClass: 'col-ch-no', filterType: 'none' },
    { label: 'Region', colClass: 'col-ch-region', filterType: 'dropdown', key: 'region' },
    { label: 'Source / Endpoint', colClass: 'col-ch-source', filterType: 'text', key: 'source', ph: 'Search Source...' },
    { label: 'Last Verified (KST)', colClass: 'col-ch-verified', filterType: 'text', key: 'verified', ph: 'Search Date...' },
    { label: 'Status', colClass: 'col-ch-status', filterType: 'dropdown', key: 'status' }
  ];

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  colgroup.innerHTML = columns.map(c => `<col class="${c.colClass}">`).join('');
  table.insertBefore(colgroup, table.firstChild);

  headRow.innerHTML = columns.map(c => `<th class="data-table-th text-sm ${c.colClass}">${escapeHtml(c.label)}</th>`).join('');
  filterRow.innerHTML = columns.map(c => {
    if (c.filterType === 'none') return `<th class="filter-th ${c.colClass}"></th>`;
    if (c.filterType === 'dropdown') {
      const curSet = chemhubChannelsMultiFilters[c.key] || new Set();
      return `
        <th class="filter-th ${c.colClass}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="chChannelsMsBtn_${c.key}" onclick="toggleChemhubChannelsDropdown('${c.key}')">
              <span class="multiselect-btn-text" id="chChannelsMsText_${c.key}">${curSet.size ? `${curSet.size} selected` : 'All'}</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="chChannelsMsDropdown_${c.key}"></div>
          </div>
        </th>`;
    }
    return `<th class="filter-th ${c.colClass}"><input type="text" id="filterChChannels_${c.key}" class="filter-input" placeholder="${c.ph}" value="${escapeHtmlAttr(chemhubChannelsFilters[c.key] || '')}" oninput="onChemhubChannelsFilterChange('${c.key}', this.value)"></th>`;
  }).join('');

  if (!chemhubChannelsRows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No Channels Data Synchronized Yet.</td></tr>';
    if (badge) badge.textContent = '0 channels';
    return;
  }
  filterChemhubChannelsRows();
}

function getChemhubChannelsAvailableRows(excludeKey = '') {
  return chemhubChannelsRows.filter(r => {
    if (excludeKey !== 'region' && chemhubChannelsMultiFilters.region?.size && !chemhubChannelsMultiFilters.region.has(trimVal(r.region) || '(blank)')) return false;
    if (excludeKey !== 'status' && chemhubChannelsMultiFilters.status?.size && !chemhubChannelsMultiFilters.status.has(trimVal(r.status) || '(blank)')) return false;
    if (chemhubChannelsFilters.source && !trimVal(r.source_endpoint).toLowerCase().includes(chemhubChannelsFilters.source.toLowerCase())) return false;
    if (chemhubChannelsFilters.verified && !trimVal(r.last_verified_at).toLowerCase().includes(chemhubChannelsFilters.verified.toLowerCase())) return false;
    return true;
  });
}

function toggleChemhubChannelsDropdown(key) {
  WsDropdown.toggle(`chChannelsMsDropdown_${key}`, `chChannelsMsBtn_${key}`, dd => {
    if (!chemhubChannelsMultiFilters[key]) chemhubChannelsMultiFilters[key] = new Set();
    const currentSet = chemhubChannelsMultiFilters[key];
    const uniqueSet = new Set();
    let hasBlank = false;

    getChemhubChannelsAvailableRows(key).forEach(r => {
      const val = trimVal(r[key]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'ko-KR', { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`chChannelsMsText_${key}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `chChannelsChkAll_${key}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`chChannelsMsText_${key}`, currentSet, `chChannelsChkAll_${key}`);
        filterChemhubChannelsRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`chChannelsMsText_${key}`, currentSet, `chChannelsChkAll_${key}`);
        filterChemhubChannelsRows();
      }
    });
  });
}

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
    const source = trimVal(r.source_endpoint) || '-';
    const sourceUrl = trimVal(r.source_url);
    const status = trimVal(r.status) || '-';
    const sourceHtml = /^https?:\/\//i.test(sourceUrl)
      ? `<a href="${escapeHtmlAttr(sourceUrl)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none;">${escapeHtml(source)}</a>`
      : escapeHtml(source);
    const statusBadge = status.toLowerCase() === 'active'
      ? '<span class="text-xs text-muted" style="display:inline-block; padding:2px 8px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px;">Active</span>'
      : `<span class="text-xs text-danger" style="display:inline-block; padding:2px 8px; background:#fef2f2; border:1px solid #fecaca; border-radius:4px;">${escapeHtml(status)}</span>`;

    return `
      <tr>
        <td class="data-cell text-center text-muted text-sm">${idx + 1}</td>
        <td class="data-cell text-center text-sm text-body">${escapeHtml(trimVal(r.region) || '-')}</td>
        <td class="data-cell text-sm cell-ellipsis" style="padding-left:10px;" title="${escapeHtmlAttr(source)}">${sourceHtml}</td>
        <td class="data-cell text-center font-mono text-sm text-muted">${escapeHtml(trimVal(r.last_verified_at) || '-')}</td>
        <td class="data-cell text-center">${statusBadge}</td>
      </tr>`;
  }).join('');
}

const onChemhubChannelsFilterChange = (colKey, val) => { chemhubChannelsFilters[colKey] = val.trim(); filterChemhubChannelsRows(); };

function resetChemhubChannelsFilters() {
  chemhubChannelsFilters = {};
  ['region', 'status'].forEach(k => {
    chemhubChannelsMultiFilters[k].clear();
    WsDropdown.syncLabel(`chChannelsMsText_${k}`, chemhubChannelsMultiFilters[k], `chChannelsChkAll_${k}`);
  });
  ['filterChChannels_source', 'filterChChannels_verified'].forEach(id => { const el = document.getElementById(id); if (el) el.value = ''; });
  filterChemhubChannelsRows();
}

// =========================================================================
// 9. DOM READY & GLOBAL EXPORTS
// =========================================================================
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('substCheckerInput')?.addEventListener('input', e => {
    const lbl = document.getElementById('substCheckerCountLabel');
    if (lbl) lbl.textContent = `${parseSubstInputItems(e.target.value).length} unique items detected`;
  });
});

Object.assign(window, {
  initSubstanceModule,
  fetchSubstanceData,
  syncSubstanceData: fetchSubstanceData,
  reloadSubstanceData: () => fetchSubstanceData('', true),
  clearSubstIndexedDB,
  updateChemhubAdminUI,
  toggleSubstSummarySection,
  switchSubstSubTab,
  openEchaChemSearch,
  onSubstTagChipClick,
  toggleSubstGroupDropdown,
  filterSubstGroupDropdownOptions,
  clearSubstGroupSearch,
  onSubstGroupSelectAll,
  onSubstGroupOptionToggle,
  toggleSubstDropdown,
  onSubstFilterChange,
  filterSubstTableRows,
  onSubstCasCellClick,
  goToSubstPage,
  changeSubstPageSize,
  resetSubstanceFilters,
  resetSubstFilters: resetSubstanceFilters,
  openSubstDetailsDrawer,
  closeDrawer,
  clearSubstCheckerInput,
  runSubstChecker,
  renderSubstCheckerKpiBar,
  toggleSubstCheckerKpiFilter,
  resetSubstCheckerFilter,
  onSubstCheckerFilterChange,
  toggleSubstCheckerDropdown,
  filterSubstCheckerRows,
  renderSubstCheckerTable,
  openSubstRemarksModal,
  closeSubstRemarksModal,
  copySubstCheckerTable,
  reloadIndustryUpdates,
  renderSubstRegNewsTable,
  toggleSubstRegNewsDropdown,
  onSubstRegNewsFilterChange,
  resetSubstRegNewsFilters,
  filterSubstRegNewsRows,
  renderSubstRegNewsCurrentPage,
  goToSubstRegNewsPage,
  changeSubstRegNewsPageSize,
  openIndustryUpdateModal,
  closeIndustryUpdateModal,
  saveIndustryUpdateRecord,
  deleteIndustryUpdateRecord,
  renderSubstMilestonesTable,
  scrollSubstMilestonesToCurrentYear,
  openMilestoneModal,
  closeMilestoneModal,
  saveMilestoneRecord,
  deleteMilestoneRecord,
  openDeleteDomainModal,
  closeDeleteDomainModal,
  executeDeleteDomain,
  renderChemhubChannelsTable,
  toggleChemhubChannelsDropdown,
  filterChemhubChannelsRows,
  onChemhubChannelsFilterChange,
  resetChemhubChannelsFilters
});