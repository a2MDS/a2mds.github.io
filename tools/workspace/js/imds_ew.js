/* =========================================================================
   a2MDS WORKSPACE - IMDS ERRORS & WARNINGS MODULE
   - General (5 sheets merged) + SC90 (Overview, SUBST, CLASSIF) + Release Log
   - Admin-Only Direct .xlsx Upload via ExcelJS (Strike / Red Style Detection)
   - Option B Storage: Clean text + Rev. Status ('New' | 'Updated' | 'Deprecated')
   - Full-text table cells (no ellipsis) & Default 50 rows/page pagination
   ========================================================================= */
const ewIdb = createIdbStore('a2MDS_ImdsEw_DB', 1, 'ew_data');

const EW_GENERAL_HEADERS = [
  'Section', 'Category', 'Type', 'Message', 'Meaning', 'Fix',
  'Within references', 'Company', 'For data modified for OEM', 'Rev. Status'
];
// Display order maps to underlying sheet column indices (8: OEM Mod., 7: Company)
const EW_GENERAL_DISPLAY_ORDER = [0, 1, 2, 3, 4, 5, 6, 8, 7, 9];
const EW_GENERAL_DISPLAY_TITLES = [
  'Section', 'Category', 'Type', 'Message', 'Meaning', 'Fix',
  'Within Ref.', 'Company', 'OEM Mod.', 'Rev.'
];
const EW_GENERAL_COL_CLASSES = [
  'col-ew-section', 'col-ew-category', 'col-ew-type', 'col-ew-message',
  'col-ew-meaning', 'col-ew-fix', 'col-ew-ref', 'col-ew-company',
  'col-ew-oem', 'col-ew-rev'
];
const EW_GENERAL_MULTI_COLS = new Set([0, 1, 6, 7, 8, 9]);

const EW_SC90_SUBST_HEADERS = [
  'Classification number', 'Classification name', 'Must contain',
  'CAS-No. or substance group', 'Must not contain',
  'CAS-No. or substance group (Not Allowed)', 'Rev. Status'
];
const EW_SC90_SUBST_COL_CLASSES = [
  'col-sc-num', 'col-sc-name', 'col-sc-must', 'col-sc-must-cas',
  'col-sc-not', 'col-sc-not-cas', 'col-sc-rev'
];

const EW_SC90_CLASSIF_HEADERS = [
  'Substance content', 'CAS-No. or substance group', 'Concentration',
  'Possible classifications', 'Rev. Status'
];
const EW_SC90_CLASSIF_COL_CLASSES = [
  'col-scc-subst', 'col-scc-cas', 'col-scc-conc', 'col-scc-poss', 'col-scc-rev'
];

const EW_GENERAL_SOURCE_SHEETS = [
  'Ingredients', 'Supplier Data', 'Recipient Data', 'Source of Material', 'PCF'
];

// Module States (ewCurrentPage kept global for inline onclick)
let ewInitialized = false;
let ewActiveInnerTab = 'general';
let ewLastUpdated = '';
let ewSourceFileName = '';
let ewSc90IntroLines = [];

let ewGeneralRows = [];
let ewSc90SubstRows = [];
let ewSc90ClassifRows = [];
let ewChangesRows = [];

let ewGeneralTextFilters = Array(10).fill('');
let ewGeneralMultiFilters = {};
let ewGeneralFilteredIndices = [];
let ewCurrentPage = 1;
let ewPageSize = 50;
let ewFilterDebounceTimer = null;

let ewSc90SubstTextFilters = Array(7).fill('');
let ewSc90SubstRevFilter = new Set();
let ewSc90ClassifTextFilters = Array(5).fill('');
let ewSc90ClassifRevFilter = new Set();

let ewPendingParsedPayload = null;
let ewIsUploading = false;

// =========================================================================
// 1. HELPERS & INITIALIZATION
// =========================================================================
const ewNormHeader = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
const clearEwIndexedDB = () => ewIdb.clear();

function updateEwAdminUI() {
  const btn = document.getElementById('btnEwAdminUpload');
  if (btn) btn.style.display = (typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) ? 'inline-flex' : 'none';
}

function isEwChangesDateHeader(text) {
  const s = trimVal(text);
  if (!s || s.endsWith('.')) return false;
  return /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?,\s+\d{4}(?:\s*\([^)]+\))?$/i.test(s);
}

function buildEwChangesBlocks() {
  const blocks = [];
  let current = null;

  ewChangesRows.forEach(r => {
    const text = trimVal(r[0]);
    if (!text) return;
    const rev = trimVal(r[1]).toLowerCase();
    const isRevised = rev === 'new' || rev === 'updated';

    if (isEwChangesDateHeader(text)) {
      current = { header: text, isRevised, lines: [] };
      blocks.push(current);
    } else {
      if (!current) { current = { header: '', isRevised: false, lines: [] }; blocks.push(current); }
      current.lines.push({ text, isRevised });
    }
  });
  return blocks.reverse();
}

function updateEwMetaBadge() {
  const badge = document.getElementById('ewLastModifiedBadge');
  if (!badge) return;
  const latestBlock = buildEwChangesBlocks().find(b => b.header);
  if (latestBlock) {
    badge.textContent = `Latest: ${latestBlock.header}`;
    badge.title = ewLastUpdated ? `Synced: ${ewLastUpdated} KST` : '';
  } else {
    badge.textContent = ewLastUpdated ? `Synced: ${ewLastUpdated} KST` : 'No DB uploaded yet';
    badge.title = '';
  }
}

async function initImdsEwModule() {
  updateEwAdminUI();
  if (!ewInitialized) {
    ewInitialized = true;
    buildEwGeneralTableShell();
    buildEwSc90TableShells();

    const cached = await ewIdb.load();
    if (cached && (cached.generalRows?.length || cached.sc90SubstRows?.length)) {
      applyEwPayloadToState(cached);
    }
    await fetchEwData(false);
  }
}

function applyEwPayloadToState(payload) {
  ewLastUpdated = payload.lastUpdated || '';
  ewSourceFileName = payload.sourceFileName || '';
  ewSc90IntroLines = Array.isArray(payload.sc90Intro) ? payload.sc90Intro : [];
  ewGeneralRows = Array.isArray(payload.generalRows) ? payload.generalRows : [];
  ewSc90SubstRows = Array.isArray(payload.sc90SubstRows) ? payload.sc90SubstRows : [];
  ewSc90ClassifRows = Array.isArray(payload.sc90ClassifRows) ? payload.sc90ClassifRows : [];
  ewChangesRows = Array.isArray(payload.changesRows) ? payload.changesRows : [];

  updateEwMetaBadge();
  filterEwGeneralRows();
  renderEwSc90SubstTable();
  renderEwSc90ClassifTable();
}

async function fetchEwData(forceReload = false) {
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const { data: metaRow, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_value')
      .eq('meta_key', 'ew')
      .maybeSingle();
    if (metaErr) throw metaErr;

    const metaVal = metaRow?.meta_value || {};
    const serverLastUpdated = trimVal(metaVal.lastUpdated);
    const serverSourceFile = trimVal(metaVal.sourceFileName);
    const serverSc90Intro = Array.isArray(metaVal.sc90Intro) ? metaVal.sc90Intro : [];

    if (!forceReload && ewLastUpdated && serverLastUpdated && ewLastUpdated === serverLastUpdated && (ewGeneralRows.length > 0 || ewSc90SubstRows.length > 0)) {
      updateEwMetaBadge();
      return;
    }

    const [genRes, subRes, claRes, chgRes] = await Promise.all([
      sb.from('ws_imds_ew_general')
        .select('section, category, type, message, meaning, fix, within_references, company, oem_modified, rev_status')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_ew_sc90_sub')
        .select('classification_number, classification_name, must_contain, must_contain_cas, must_not_contain, must_not_contain_cas, rev_status')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_ew_sc90_cla')
        .select('substance_content, cas_or_group, concentration, possible_classifications, rev_status')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_release_logs')
        .select('log_text, rev_status')
        .eq('module', 'ew')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
    ]);

    if (genRes.error) throw genRes.error;
    if (subRes.error) throw subRes.error;
    if (claRes.error) throw claRes.error;
    if (chgRes.error) throw chgRes.error;

    const payload = {
      lastUpdated: serverLastUpdated,
      sourceFileName: serverSourceFile,
      sc90Intro: serverSc90Intro,
      generalRows: (genRes.data || []).map(r => [
        trimVal(r.section), trimVal(r.category), trimVal(r.type), trimVal(r.message), trimVal(r.meaning),
        trimVal(r.fix), trimVal(r.within_references), trimVal(r.company), trimVal(r.oem_modified), trimVal(r.rev_status)
      ]),
      sc90SubstRows: (subRes.data || []).map(r => [
        trimVal(r.classification_number), trimVal(r.classification_name), trimVal(r.must_contain),
        trimVal(r.must_contain_cas), trimVal(r.must_not_contain), trimVal(r.must_not_contain_cas), trimVal(r.rev_status)
      ]),
      sc90ClassifRows: (claRes.data || []).map(r => [
        trimVal(r.substance_content), trimVal(r.cas_or_group), trimVal(r.concentration),
        trimVal(r.possible_classifications), trimVal(r.rev_status)
      ]),
      changesRows: (chgRes.data || []).map(r => [trimVal(r.log_text), trimVal(r.rev_status)])
    };

    await ewIdb.save(payload);
    applyEwPayloadToState(payload);
  } catch (err) {
    console.error('fetchEwData Error:', err);
  }
}

// =========================================================================
// 2. INNER TAB SWITCHER & SC90 GUIDE MODAL
// =========================================================================
function switchEwInnerTab(tab, btnElem) {
  ewActiveInnerTab = tab;
  document.querySelectorAll('#imdsSubPaneEw .gadsl-sub-tab-btn').forEach(b => b.classList.remove('active'));
  document.querySelectorAll('#imdsSubPaneEw .gadsl-tab-pane').forEach(p => p.classList.remove('active'));

  const tabMap = {
    general: { btn: 'btnEwTabGeneral', pane: 'ewInnerPaneGeneral' },
    sc90_sub: { btn: 'btnEwTabSc90Sub', pane: 'ewInnerPaneSc90Sub' },
    sc90_cla: { btn: 'btnEwTabSc90Cla', pane: 'ewInnerPaneSc90Cla' }
  };
  const target = tabMap[tab] || tabMap.general;
  (btnElem || document.getElementById(target.btn))?.classList.add('active');
  document.getElementById(target.pane)?.classList.add('active');
}

function openEwSc90GuideModal() {
  const body = document.getElementById('ewSc90GuideModalBody');
  if (body) {
    const lines = ewSc90IntroLines
      .map(trimVal)
      .filter((l, idx) => l && !(idx === 0 && /^material substance check\s*\(sc90\)$/i.test(l)));

    body.innerHTML = lines.length
      ? lines.map((line, i) => {
          const isNum = /^\d+\.\s/.test(line);
          const nextIsNum = i + 1 < lines.length && /^\d+\.\s/.test(lines[i + 1]);
          const mb = ((line.endsWith(':') && nextIsNum) || (isNum && nextIsNum)) ? '4px' : '12px';
          return `<p style="margin:0 0 ${mb} 0; padding-left:${isNum ? '14px' : '0'};">${escapeHtml(line)}</p>`;
        }).join('')
      : '<div class="empty-state-row text-sm">No SC90 guide text available.</div>';
  }
  document.getElementById('ewSc90GuideModal')?.style.setProperty('display', 'flex');
}

const closeEwSc90GuideModal = () => document.getElementById('ewSc90GuideModal')?.style.setProperty('display', 'none');

// =========================================================================
// 3. GENERAL TABLE SHELL, DYNAMIC MULTISELECT & PAGINATION
// =========================================================================
function buildEwGeneralTableShell() {
  const table = document.getElementById('ewGeneralTable');
  const headRow = document.getElementById('ewGeneralHeadRow');
  const filterRow = document.getElementById('ewGeneralFilterRow');
  if (!table || !headRow || !filterRow) return;

  ewGeneralTextFilters = Array(EW_GENERAL_HEADERS.length).fill('');
  ewGeneralMultiFilters = {};

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  EW_GENERAL_DISPLAY_ORDER.forEach(dataIdx => {
    const title = EW_GENERAL_DISPLAY_TITLES[dataIdx];
    const cls = EW_GENERAL_COL_CLASSES[dataIdx] || '';
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${escapeHtmlAttr(EW_GENERAL_HEADERS[dataIdx])}">${escapeHtml(title)}</th>`;

    if (EW_GENERAL_MULTI_COLS.has(dataIdx)) {
      ewGeneralMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="ewGenMsBtn_${dataIdx}" onclick="toggleEwGenDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="ewGenMsText_${dataIdx}">All</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="ewGenMsDropdown_${dataIdx}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="Search..." oninput="onEwGeneralTextFilter(${dataIdx}, this.value)">
        </th>`;
    }
  });

  table.insertBefore(colgroup, table.firstChild);
}

function getEwGeneralAvailableRows(excludeIdx = -1) {
  return ewGeneralRows.filter(row => {
    for (let i = 0; i < ewGeneralTextFilters.length; i++) {
      if (ewGeneralTextFilters[i] && !trimVal(row[i]).toLowerCase().includes(ewGeneralTextFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(ewGeneralMultiFilters)) {
      const colIdx = parseInt(idxStr, 10);
      if (colIdx === excludeIdx || !selectedSet.size) continue;
      const val = trimVal(row[colIdx]);
      if (!val ? !selectedSet.has('(blank)') : !selectedSet.has(val)) return false;
    }
    return true;
  });
}

function toggleEwGenDropdown(colIdx) {
  WsDropdown.toggle(`ewGenMsDropdown_${colIdx}`, `ewGenMsBtn_${colIdx}`, dd => {
    if (!ewGeneralMultiFilters[colIdx]) ewGeneralMultiFilters[colIdx] = new Set();
    const currentSet = ewGeneralMultiFilters[colIdx];
    const uniqueSet = new Set();
    let hasBlank = false;

    getEwGeneralAvailableRows(colIdx).forEach(row => {
      const val = trimVal(row[colIdx]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`ewGenMsText_${colIdx}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `ewGenChkAll_${colIdx}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`ewGenMsText_${colIdx}`, currentSet, `ewGenChkAll_${colIdx}`);
        ewCurrentPage = 1;
        filterEwGeneralRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`ewGenMsText_${colIdx}`, currentSet, `ewGenChkAll_${colIdx}`);
        ewCurrentPage = 1;
        filterEwGeneralRows();
      }
    });
  });
}

function onEwGeneralTextFilter(colIdx, val) {
  ewGeneralTextFilters[colIdx] = val.toLowerCase().trim();
  ewCurrentPage = 1;
  clearTimeout(ewFilterDebounceTimer);
  ewFilterDebounceTimer = setTimeout(filterEwGeneralRows, 120);
}

function filterEwGeneralRows() {
  ewGeneralFilteredIndices = [];
  ewGeneralRows.forEach((row, idx) => {
    for (let i = 0; i < ewGeneralTextFilters.length; i++) {
      if (ewGeneralTextFilters[i] && !trimVal(row[i]).toLowerCase().includes(ewGeneralTextFilters[i])) return;
    }
    for (const [idxStr, selectedSet] of Object.entries(ewGeneralMultiFilters)) {
      if (!selectedSet.size) continue;
      const val = trimVal(row[parseInt(idxStr, 10)]);
      if (!val ? !selectedSet.has('(blank)') : !selectedSet.has(val)) return;
    }
    ewGeneralFilteredIndices.push(idx);
  });
  renderEwGeneralPage();
}

function getEwRowStatusClass(revStatus) {
  const r = trimVal(revStatus).toLowerCase();
  if (r === 'deprecated') return 'ew-row-deprecated';
  if (r === 'new' || r === 'updated') return 'ew-row-revised';
  return '';
}

function renderEwGeneralPage() {
  const tbody = document.getElementById('ewGeneralTableBody');
  if (!tbody) return;

  const total = ewGeneralFilteredIndices.length;
  const totalPages = Math.ceil(total / ewPageSize) || 1;
  ewCurrentPage = Math.max(1, Math.min(ewCurrentPage, totalPages));
  const start = (ewCurrentPage - 1) * ewPageSize;
  const end = Math.min(start + ewPageSize, total);

  if (!ewGeneralRows.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No Errors &amp; Warnings data found. (Admin can upload the official .xlsx file via Update)</td></tr>';
  } else if (!total) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No matching records found.</td></tr>';
  } else {
    const centerCols = new Set([0, 1, 2, 6, 7, 8, 9]);
    let html = '';
    for (let i = start; i < end; i++) {
      const row = ewGeneralRows[ewGeneralFilteredIndices[i]];
      html += `<tr class="${getEwRowStatusClass(row[9])}">` + EW_GENERAL_DISPLAY_ORDER.map(dataIdx => {
        const cls = EW_GENERAL_COL_CLASSES[dataIdx] || '';
        const alignCls = centerCols.has(dataIdx) ? 'text-center' : 'text-left';
        return `<td class="data-cell ${alignCls} ${cls}">${escapeHtml(trimVal(row[dataIdx]))}</td>`;
      }).join('') + '</tr>';
    }
    tbody.innerHTML = html;
  }

  const genBadge = document.getElementById('ewGeneralCountBadge');
  if (genBadge) genBadge.textContent = `${total.toLocaleString()} / ${ewGeneralRows.length.toLocaleString()}`;
  syncPaginationUI({ infoId: 'ewPageInfoDisplay', prevId: 'btnEwPrevPage', nextId: 'btnEwNextPage', page: ewCurrentPage, totalPages });
}

const goToEwPage = p => { ewCurrentPage = p; renderEwGeneralPage(); };
const changeEwPageSize = s => { ewPageSize = parseInt(s, 10) || 50; ewCurrentPage = 1; renderEwGeneralPage(); };

// =========================================================================
// 4. SC90 TABLES (SC90_SUB & SC90_CLA)
// =========================================================================
function buildEwSc90TableShells() {
  buildSingleSc90Shell('ewSc90SubstTable', 'ewSc90SubstHeadRow', 'ewSc90SubstFilterRow', EW_SC90_SUBST_HEADERS, EW_SC90_SUBST_COL_CLASSES, 'subst');
  buildSingleSc90Shell('ewSc90ClassifTable', 'ewSc90ClassifHeadRow', 'ewSc90ClassifFilterRow', EW_SC90_CLASSIF_HEADERS, EW_SC90_CLASSIF_COL_CLASSES, 'classif');
}

function buildSingleSc90Shell(tableId, headId, filterId, headers, colClasses, kind) {
  const table = document.getElementById(tableId);
  const headRow = document.getElementById(headId);
  const filterRow = document.getElementById(filterId);
  if (!table || !headRow || !filterRow) return;

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  const revColIdx = headers.length - 1;
  headers.forEach((h, idx) => {
    const cls = colClasses[idx] || '';
    const displayLabel = idx === revColIdx ? 'Rev.' : (kind === 'subst' && idx === 0 ? 'Class. No.' : h);
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${escapeHtmlAttr(h)}">${escapeHtml(displayLabel)}</th>`;

    if (idx === revColIdx) {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="ewSc90MsBtn_${kind}" onclick="toggleEwSc90RevDropdown('${kind}')">
              <span class="multiselect-btn-text" id="ewSc90MsText_${kind}">All</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="ewSc90MsDropdown_${kind}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="Search..." oninput="onEwSc90TextFilter('${kind}', ${idx}, this.value)">
        </th>`;
    }
  });

  table.insertBefore(colgroup, table.firstChild);
}

function onEwSc90TextFilter(kind, colIdx, val) {
  const kw = val.toLowerCase().trim();
  if (kind === 'subst') { ewSc90SubstTextFilters[colIdx] = kw; renderEwSc90SubstTable(); }
  else { ewSc90ClassifTextFilters[colIdx] = kw; renderEwSc90ClassifTable(); }
}

function toggleEwSc90RevDropdown(kind) {
  WsDropdown.toggle(`ewSc90MsDropdown_${kind}`, `ewSc90MsBtn_${kind}`, dd => {
    const isSubst = kind === 'subst';
    const rows = isSubst ? ewSc90SubstRows : ewSc90ClassifRows;
    const revIdx = isSubst ? 6 : 4;
    const currentSet = isSubst ? ewSc90SubstRevFilter : ewSc90ClassifRevFilter;

    const uniqueSet = new Set();
    let hasBlank = false;
    rows.forEach(r => {
      const v = trimVal(r[revIdx]);
      if (!v) hasBlank = true;
      else uniqueSet.add(v);
    });
    const values = Array.from(uniqueSet).sort();
    if (hasBlank) values.unshift('(blank)');

    const rerender = () => (isSubst ? renderEwSc90SubstTable() : renderEwSc90ClassifTable());
    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `ewSc90ChkAll_${kind}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`ewSc90MsText_${kind}`, currentSet, `ewSc90ChkAll_${kind}`);
        rerender();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`ewSc90MsText_${kind}`, currentSet, `ewSc90ChkAll_${kind}`);
        rerender();
      }
    });
  });
}

function renderEwSc90Table(tbodyId, badgeId, rows, textFilters, revFilter, colClasses, centerSet, emptyMsg) {
  const tbody = document.getElementById(tbodyId);
  const badge = document.getElementById(badgeId);
  if (!tbody) return;

  const revIdx = colClasses.length - 1;
  const filtered = rows.filter(row => {
    for (let i = 0; i < revIdx; i++) {
      if (textFilters[i] && !trimVal(row[i]).toLowerCase().includes(textFilters[i])) return false;
    }
    if (revFilter.size) {
      const rv = trimVal(row[revIdx]);
      if (!rv ? !revFilter.has('(blank)') : !revFilter.has(rv)) return false;
    }
    return true;
  });

  if (badge) badge.textContent = `${filtered.length} / ${rows.length}`;
  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${colClasses.length}" class="empty-state-row text-sm">${emptyMsg}</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(row =>
    `<tr class="${getEwRowStatusClass(row[revIdx])}">` + colClasses.map((cls, cIdx) =>
      `<td class="data-cell ${centerSet.has(cIdx) ? 'text-center' : 'text-left'} ${cls}">${escapeHtml(trimVal(row[cIdx]))}</td>`
    ).join('') + '</tr>'
  ).join('');
}

const renderEwSc90SubstTable = () => renderEwSc90Table(
  'ewSc90SubstTableBody', 'ewSc90SubstCountBadge', ewSc90SubstRows, ewSc90SubstTextFilters,
  ewSc90SubstRevFilter, EW_SC90_SUBST_COL_CLASSES, new Set([0, 6]), 'No matching SC90_SUB records.'
);

const renderEwSc90ClassifTable = () => renderEwSc90Table(
  'ewSc90ClassifTableBody', 'ewSc90ClassifCountBadge', ewSc90ClassifRows, ewSc90ClassifTextFilters,
  ewSc90ClassifRevFilter, EW_SC90_CLASSIF_COL_CLASSES, new Set([2, 4]), 'No matching SC90_CLA records.'
);

function resetEwFilters() {
  if (ewActiveInnerTab === 'general') {
    document.querySelectorAll('#ewGeneralFilterRow .filter-input').forEach(i => { i.value = ''; });
    ewGeneralTextFilters = Array(EW_GENERAL_HEADERS.length).fill('');
    Object.keys(ewGeneralMultiFilters).forEach(idx => {
      ewGeneralMultiFilters[idx].clear();
      WsDropdown.syncLabel(`ewGenMsText_${idx}`, ewGeneralMultiFilters[idx], `ewGenChkAll_${idx}`);
    });
    ewCurrentPage = 1;
    filterEwGeneralRows();
  } else if (ewActiveInnerTab === 'sc90_sub') {
    document.querySelectorAll('#ewSc90SubstFilterRow .filter-input').forEach(i => { i.value = ''; });
    ewSc90SubstTextFilters = Array(7).fill('');
    ewSc90SubstRevFilter.clear();
    WsDropdown.syncLabel('ewSc90MsText_subst', ewSc90SubstRevFilter, 'ewSc90ChkAll_subst');
    renderEwSc90SubstTable();
  } else if (ewActiveInnerTab === 'sc90_cla') {
    document.querySelectorAll('#ewSc90ClassifFilterRow .filter-input').forEach(i => { i.value = ''; });
    ewSc90ClassifTextFilters = Array(5).fill('');
    ewSc90ClassifRevFilter.clear();
    WsDropdown.syncLabel('ewSc90MsText_classif', ewSc90ClassifRevFilter, 'ewSc90ChkAll_classif');
    renderEwSc90ClassifTable();
  }
}

// =========================================================================
// 5. RELEASE LOG MODAL (Changes Sheet)
// =========================================================================
function openEwChangesModal() {
  const blocks = buildEwChangesBlocks();
  const badge = document.getElementById('ewChangesSourceBadge');
  if (badge) badge.textContent = `${blocks.length} releases`;
  const input = document.getElementById('ewChangesSearchInput');
  if (input) input.value = '';
  renderEwChangesModalBody('');
  document.getElementById('ewChangesModal')?.style.setProperty('display', 'flex');
}

const closeEwChangesModal = () => document.getElementById('ewChangesModal')?.style.setProperty('display', 'none');

function renderEwChangesModalBody(keyword = '') {
  const body = document.getElementById('ewChangesModalBody');
  if (!body) return;

  const blocks = buildEwChangesBlocks();
  if (!blocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No modification log available.</div>';
    return;
  }

  const kw = trimVal(keyword).toLowerCase();
  const filteredBlocks = [];
  blocks.forEach(block => {
    if (!kw || block.header.toLowerCase().includes(kw)) {
      filteredBlocks.push(block);
    } else {
      const matched = block.lines.filter(l => l.text.toLowerCase().includes(kw));
      if (matched.length) filteredBlocks.push({ header: block.header, isRevised: block.isRevised, lines: matched });
    }
  });

  if (!filteredBlocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No matching log entries found.</div>';
    return;
  }

  body.innerHTML = filteredBlocks.map(block => {
    const headerHtml = block.header ? `<div class="ew-log-date ${block.isRevised ? 'is-revised' : ''}">${escapeHtml(block.header)}</div>` : '';
    const linesHtml = block.lines.map(l => `<div class="ew-log-line ${l.isRevised ? 'is-revised' : ''}">${escapeHtml(l.text)}</div>`).join('');
    return `<div class="ew-log-block">${headerHtml}${linesHtml}</div>`;
  }).join('');
}

// =========================================================================
// 6. ADMIN-ONLY EXCEL (.XLSX) PARSER & UPLOADER (ExcelJS Style Detection)
// =========================================================================
function isExcelColorRed(colorObj) {
  if (!colorObj) return false;
  const argb = trimVal(colorObj.argb).toUpperCase();
  if (argb.length < 6) return false;
  const hex = argb.length === 8 ? argb.slice(2) : argb;
  const r = parseInt(hex.slice(0, 2), 16), g = parseInt(hex.slice(2, 4), 16), b = parseInt(hex.slice(4, 6), 16);
  return !isNaN(r) && !isNaN(g) && !isNaN(b) && r >= 180 && g <= 65 && b <= 65;
}

function extractExcelCellTextAndStyle(cell) {
  const val = cell?.value;
  let text = '', isStrike = false, isFullRed = false, isPartialRed = false;
  if (val === null || val === undefined) return { text, isStrike, isFullRed, isPartialRed };

  if (typeof val === 'object' && Array.isArray(val.richText)) {
    const runs = val.richText;
    text = runs.map(rt => String(rt.text || '')).join('').trim();
    const nonEmptyRuns = runs.filter(rt => String(rt.text || '').trim() !== '');
    if (nonEmptyRuns.length) {
      if (nonEmptyRuns.filter(rt => Boolean(rt.font?.strike)).length === nonEmptyRuns.length) isStrike = true;
      const redCnt = nonEmptyRuns.filter(rt => isExcelColorRed(rt.font?.color)).length;
      if (redCnt === nonEmptyRuns.length) isFullRed = true;
      else if (redCnt > 0) isPartialRed = true;
    }
  } else if (typeof val === 'object' && val.text !== undefined) {
    text = String(val.text || '').trim();
  } else if (typeof val === 'object' && val.result !== undefined) {
    text = String(val.result ?? '').trim();
  } else if (val instanceof Date) {
    text = val.toISOString().slice(0, 10);
  } else {
    text = String(val).trim();
  }

  if (text) {
    if (cell.font?.strike) isStrike = true;
    if (!isPartialRed && isExcelColorRed(cell.font?.color)) isFullRed = true;
  }
  return { text, isStrike, isFullRed, isPartialRed };
}

function resolveRowRevStatus(cellInfos) {
  const nonEmpty = cellInfos.filter(c => c.text !== '');
  if (!nonEmpty.length) return '';
  if (nonEmpty.filter(c => c.isStrike).length >= Math.ceil(nonEmpty.length / 2)) return 'Deprecated';
  if (nonEmpty.some(c => c.isPartialRed)) return 'Updated';
  if (nonEmpty.some(c => c.isFullRed)) return 'New';
  return '';
}

async function parseImdsEwWorkbook(file) {
  if (typeof window.ExcelJS === 'undefined') throw new Error('ExcelJS library is not loaded.');

  const workbook = new window.ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const findSheet = targetName => workbook.worksheets.find(ws => ws.name.toLowerCase().trim() === targetName.toLowerCase().trim()) || null;

  const generalRows = [];
  EW_GENERAL_SOURCE_SHEETS.forEach(sheetName => {
    const ws = findSheet(sheetName);
    if (!ws || ws.rowCount < 2) return;

    const headerRow = ws.getRow(1);
    const colMap = {};
    for (let c = 1; c <= ws.columnCount; c++) {
      const norm = ewNormHeader(extractExcelCellTextAndStyle(headerRow.getCell(c)).text);
      if (norm === 'category') colMap.category = c;
      else if (norm === 'message') colMap.message = c;
      else if (norm === 'meaning') colMap.meaning = c;
      else if (norm === 'fix') colMap.fix = c;
      else if (norm === 'type') colMap.type = c;
      else if (norm.includes('withinreference')) colMap.withinRef = c;
      else if (norm === 'company') colMap.company = c;
      else if (norm.includes('modifiedforoem')) colMap.oemMod = c;
    }

    for (let r = 2; r <= ws.rowCount; r++) {
      const rowObj = ws.getRow(r);
      const getInfo = cIdx => (cIdx ? extractExcelCellTextAndStyle(rowObj.getCell(cIdx)) : { text: '', isStrike: false, isFullRed: false, isPartialRed: false });
      const infos = ['category', 'type', 'message', 'meaning', 'fix', 'withinRef', 'company', 'oemMod'].map(k => getInfo(colMap[k]));
      if (!infos.some(x => x.text !== '')) continue;
      generalRows.push([sheetName, ...infos.map(x => x.text), resolveRowRevStatus(infos)]);
    }
  });

  const sc90Intro = [];
  const wsSc90 = findSheet('SC90');
  if (wsSc90) {
    for (let r = 1; r <= wsSc90.rowCount; r++) {
      const info = extractExcelCellTextAndStyle(wsSc90.getRow(r).getCell(1));
      if (info.text) sc90Intro.push(info.text);
    }
  }

  const readSimpleSheet = (name, colCount) => {
    const out = [];
    const ws = findSheet(name);
    if (!ws || ws.rowCount < 2) return out;
    for (let r = 2; r <= ws.rowCount; r++) {
      const rowObj = ws.getRow(r);
      const infos = Array.from({ length: colCount }, (_, i) => extractExcelCellTextAndStyle(rowObj.getCell(i + 1)));
      if (!infos.some(x => x.text !== '')) continue;
      out.push([...infos.map(x => x.text), resolveRowRevStatus(infos)]);
    }
    return out;
  };

  return {
    sourceFileName: file.name,
    sc90Intro,
    general: { headers: EW_GENERAL_HEADERS, rows: generalRows },
    sc90Subst: { headers: EW_SC90_SUBST_HEADERS, rows: readSimpleSheet('SC90_SUBST', 6) },
    sc90Classif: { headers: EW_SC90_CLASSIF_HEADERS, rows: readSimpleSheet('SC90_CLASSIF', 4) },
    changes: { headers: ['Modification Log', 'Rev. Status'], rows: readSimpleSheet('Changes', 1) }
  };
}

function openEwUploadModal() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  resetEwUploadModalState();
  document.getElementById('ewUploadModal')?.style.setProperty('display', 'flex');
}

function closeEwUploadModal() {
  if (ewIsUploading) return;
  document.getElementById('ewUploadModal')?.style.setProperty('display', 'none');
  resetEwUploadModalState();
}

function resetEwUploadModalState() {
  ewPendingParsedPayload = null;
  const input = document.getElementById('ewExcelFileInput'); if (input) input.value = '';
  document.getElementById('ewDropZone')?.classList.remove('is-dragover', 'has-file');
  document.getElementById('ewDropZoneTitle').innerHTML = 'Drag &amp; drop <code>warnings_errors_in_imds_*.xlsx</code> here';
  document.getElementById('ewDropZoneSub').textContent = 'or click to browse file from your computer';
  ['ewUploadSummaryBox', 'ewUploadStatusBox'].forEach(id => {
    const el = document.getElementById(id); if (el) { el.style.display = 'none'; el.innerHTML = ''; }
  });
  const submitBtn = document.getElementById('btnEwUploadSubmit');
  if (submitBtn) { submitBtn.style.display = 'none'; submitBtn.disabled = false; submitBtn.textContent = 'Upload to DB'; }
}

function setEwUploadStatus(type, msg) {
  const box = document.getElementById('ewUploadStatusBox');
  if (!box) return;
  if (!msg) { box.style.display = 'none'; box.textContent = ''; return; }
  box.className = `ew-upload-status is-${type}`;
  box.textContent = msg;
  box.style.display = 'block';
}

const handleEwDragOver = e => { e.preventDefault(); e.stopPropagation(); if (!ewIsUploading) document.getElementById('ewDropZone')?.classList.add('is-dragover'); };
const handleEwDragLeave = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('ewDropZone')?.classList.remove('is-dragover'); };
const handleEwDrop = e => {
  e.preventDefault(); e.stopPropagation();
  document.getElementById('ewDropZone')?.classList.remove('is-dragover');
  if (!ewIsUploading && e.dataTransfer?.files?.[0]) processEwSelectedFile(e.dataTransfer.files[0]);
};
const handleEwExcelFileInput = e => { if (e?.target?.files?.[0]) processEwSelectedFile(e.target.files[0]); };

async function processEwSelectedFile(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) return setEwUploadStatus('error', 'Invalid file format. Please select an .xlsx Excel file.');

  ewPendingParsedPayload = null;
  const submitBtn = document.getElementById('btnEwUploadSubmit');
  const summaryBox = document.getElementById('ewUploadSummaryBox');
  if (submitBtn) submitBtn.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  document.getElementById('ewDropZone')?.classList.add('has-file');
  document.getElementById('ewDropZoneTitle').textContent = file.name;
  document.getElementById('ewDropZoneSub').textContent = 'Drop another .xlsx file or click to replace';
  setEwUploadStatus('info', 'Parsing workbook structure and revision styles...');

  try {
    const parsed = await parseImdsEwWorkbook(file);
    const totalGen = parsed.general.rows.length;
    const revNew = parsed.general.rows.filter(r => r[9] === 'New').length;
    const revUpd = parsed.general.rows.filter(r => r[9] === 'Updated').length;
    const revDep = parsed.general.rows.filter(r => r[9] === 'Deprecated').length;

    if (!totalGen && !parsed.sc90Subst.rows.length && !parsed.sc90Classif.rows.length) {
      return setEwUploadStatus('error', 'No valid IMDS Warnings & Errors sheets found in this workbook.');
    }

    ewPendingParsedPayload = parsed;
    setEwUploadStatus('', '');

    if (summaryBox) {
      summaryBox.innerHTML = `
        <table class="ew-upload-summary-table">
          <thead><tr><th>General</th><th>New</th><th>Updated</th><th>Deprecated</th><th>SC90_SUB</th><th>SC90_CLA</th><th>Changes</th></tr></thead>
          <tbody><tr><td>${totalGen.toLocaleString()}</td><td class="text-danger">${revNew}</td><td class="text-danger">${revUpd}</td><td class="text-muted">${revDep}</td><td>${parsed.sc90Subst.rows.length}</td><td>${parsed.sc90Classif.rows.length}</td><td>${parsed.changes.rows.length}</td></tr></tbody>
        </table>`;
      summaryBox.style.display = 'block';
    }
    if (submitBtn) { submitBtn.textContent = 'Upload to DB'; submitBtn.disabled = false; submitBtn.style.display = 'inline-flex'; }
  } catch (err) {
    console.error('processEwSelectedFile Error:', err);
    setEwUploadStatus('error', `Failed to parse Excel file: ${err.message}`);
  }
}

async function submitEwParsedUpload() {
  if (!ewPendingParsedPayload || ewIsUploading) return;
  ewIsUploading = true;
  const submitBtn = document.getElementById('btnEwUploadSubmit');
  const cancelBtn = document.getElementById('btnEwUploadCancel');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Uploading...'; }
  if (cancelBtn) cancelBtn.disabled = true;
  setEwUploadStatus('info', 'Writing parsed data and upload log to Supabase DB...');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const parsed = ewPendingParsedPayload;
    const genRows = parsed.general.rows || [];
    const chgRows = parsed.changes.rows || [];
    let latestReleaseInfo = '';
    for (let i = chgRows.length - 1; i >= 0; i--) {
      if (isEwChangesDateHeader(chgRows[i][0])) { latestReleaseInfo = trimVal(chgRows[i][0]); break; }
    }

    const { data: res, error } = await sb.rpc('upload_imds_ew', {
      p_source_file_name: parsed.sourceFileName,
      p_latest_release: latestReleaseInfo,
      p_sc90_intro: parsed.sc90Intro || [],
      p_summary: {
        general: genRows.length,
        new: genRows.filter(r => r[9] === 'New').length,
        updated: genRows.filter(r => r[9] === 'Updated').length,
        deprecated: genRows.filter(r => r[9] === 'Deprecated').length,
        sc90_sub: (parsed.sc90Subst.rows || []).length,
        sc90_cla: (parsed.sc90Classif.rows || []).length,
        changes: chgRows.length
      },
      p_general_rows: genRows,
      p_sc90_sub_rows: parsed.sc90Subst.rows || [],
      p_sc90_cla_rows: parsed.sc90Classif.rows || [],
      p_changes_rows: chgRows
    });
    if (error) throw error;

    if (res?.status === 'success') {
      const statePayload = {
        lastUpdated: res.lastUpdated || '',
        sourceFileName: res.sourceFileName || parsed.sourceFileName,
        sc90Intro: parsed.sc90Intro,
        generalRows: genRows,
        sc90SubstRows: parsed.sc90Subst.rows,
        sc90ClassifRows: parsed.sc90Classif.rows,
        changesRows: chgRows
      };
      await ewIdb.save(statePayload);
      applyEwPayloadToState(statePayload);
      ewPendingParsedPayload = null;
      if (submitBtn) submitBtn.style.display = 'none';
      setEwUploadStatus('success', `DB updated and logged to ws_imds_upload_logs (${res.lastUpdated} KST).`);
    } else {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
      setEwUploadStatus('error', `Upload failed: ${res?.message || 'Unknown server error'}`);
    }
  } catch (err) {
    console.error('submitEwParsedUpload Error:', err);
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
    setEwUploadStatus('error', `Upload error: ${err.message}`);
  } finally {
    ewIsUploading = false;
    if (cancelBtn) cancelBtn.disabled = false;
  }
}

Object.assign(window, {
  initImdsEwModule,
  fetchEwData,
  clearEwIndexedDB,
  switchEwInnerTab,
  openEwSc90GuideModal,
  closeEwSc90GuideModal,
  toggleEwGenDropdown,
  onEwGeneralTextFilter,
  goToEwPage,
  changeEwPageSize,
  onEwSc90TextFilter,
  toggleEwSc90RevDropdown,
  resetEwFilters,
  openEwChangesModal,
  closeEwChangesModal,
  renderEwChangesModalBody,
  openEwUploadModal,
  closeEwUploadModal,
  handleEwDragOver,
  handleEwDragLeave,
  handleEwDrop,
  handleEwExcelFileInput,
  submitEwParsedUpload
});