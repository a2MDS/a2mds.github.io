/* =========================================================================
   a2MDS WORKSPACE - IMDS ERRORS & WARNINGS MODULE
   - General (5 sheets merged) + SC90 (Overview, SUBST, CLASSIF) + Release Log
   - Admin-Only Direct .xlsx Upload via ExcelJS (Strike / Red Style Detection)
   - Option B Storage: Clean text + Rev. Status ('New' | 'Updated' | 'Deprecated')
   - Full-text table cells (no ellipsis) & Default 50 rows/page pagination
   ========================================================================= */

const EW_DB_NAME = 'a2MDS_ImdsEw_DB';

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

// Module States
let ewInitialized = false;
let ewActiveInnerTab = 'general';
let ewLastUpdated = '';
let ewSourceFileName = '';
let ewSc90IntroLines = [];

let ewGeneralRows = [];
let ewSc90SubstRows = [];
let ewSc90ClassifRows = [];
let ewChangesRows = [];

// General Filter & Pagination States (ewCurrentPage kept global for inline onclick)
let ewGeneralTextFilters = Array(10).fill('');
let ewGeneralMultiFilters = {};
let ewGeneralFilteredIndices = [];
let ewCurrentPage = 1;
let ewPageSize = 50;
let ewFilterDebounceTimer = null;

// SC90 Filter States
let ewSc90SubstTextFilters = Array(7).fill('');
let ewSc90SubstRevFilter = new Set();
let ewSc90ClassifTextFilters = Array(5).fill('');
let ewSc90ClassifRevFilter = new Set();

// Helpers
const ewTrim = v => (v === undefined || v === null ? '' : String(v).trim());
const ewNormHeader = s => String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');

// =========================================================================
// 1. INDEXEDDB CACHE OPERATIONS
// =========================================================================
const openEwDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(EW_DB_NAME, 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('ew_data')) db.deleteObjectStore('ew_data');
      db.createObjectStore('ew_data', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => res(null);
  } catch (e) { res(null); }
});

async function saveEwToDB(payload) {
  try {
    const db = await openEwDB();
    if (!db) return;
    const tx = db.transaction('ew_data', 'readwrite');
    tx.objectStore('ew_data').clear();
    tx.objectStore('ew_data').put({ id: 'all_data', ...payload });
  } catch (e) {}
}

async function loadEwFromDB() {
  try {
    const db = await openEwDB();
    if (!db) return null;
    return new Promise(res => {
      const req = db.transaction('ew_data', 'readonly').objectStore('ew_data').get('all_data');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearEwIndexedDB() {
  try {
    const db = await openEwDB();
    if (db) db.transaction('ew_data', 'readwrite').objectStore('ew_data').clear();
  } catch (e) {}
}

// =========================================================================
// 2. INITIALIZATION & SYNC
// =========================================================================
function updateEwAdminUI() {
  const btn = document.getElementById('btnEwAdminUpload');
  if (!btn) return;
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  btn.style.display = isAdmin ? 'inline-flex' : 'none';
}

function isEwChangesDateHeader(text) {
  const s = ewTrim(text);
  if (!s || s.endsWith('.')) return false;
  return /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?,\s+\d{4}(?:\s*\([^)]+\))?$/i.test(s);
}

function buildEwChangesBlocks() {
  const blocks = [];
  let current = null;

  ewChangesRows.forEach(r => {
    const text = ewTrim(r[0]);
    if (!text) return;
    const rev = ewTrim(r[1]).toLowerCase();
    const isRevised = rev === 'new' || rev === 'updated';

    if (isEwChangesDateHeader(text)) {
      current = { header: text, isRevised, lines: [] };
      blocks.push(current);
    } else {
      if (!current) {
        current = { header: '', isRevised: false, lines: [] };
        blocks.push(current);
      }
      current.lines.push({ text, isRevised });
    }
  });

  return blocks.reverse();
}

function updateEwMetaBadge() {
  const badge = document.getElementById('ewLastModifiedBadge');
  if (!badge) return;

  const blocks = buildEwChangesBlocks();
  const latestBlock = blocks.find(b => b.header);
  if (latestBlock) {
    badge.textContent = `Latest: ${latestBlock.header}`;
    badge.title = ewLastUpdated ? `Synced: ${ewLastUpdated} KST` : '';
    return;
  }

  badge.textContent = ewLastUpdated ? `Synced: ${ewLastUpdated} KST` : 'No DB uploaded yet';
  badge.title = '';
}

async function initImdsEwModule() {
  updateEwAdminUI();

  if (!ewInitialized) {
    ewInitialized = true;
    buildEwGeneralTableShell();
    buildEwSc90TableShells();

    const cached = await loadEwFromDB();
    if (cached && (cached.generalRows?.length || cached.sc90SubstRows?.length)) {
      applyEwPayloadToState(cached);
    }
    await fetchEwData(false);
  } else {
    updateEwAdminUI();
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
  updateEwTabCounts();
}

function updateEwTabCounts() {
  const genBadge = document.getElementById('ewGeneralCountBadge');
  if (genBadge) genBadge.textContent = `${ewGeneralFilteredIndices.length.toLocaleString()} / ${ewGeneralRows.length.toLocaleString()}`;
  const substBadge = document.getElementById('ewSc90SubstCountBadge');
  if (substBadge && !substBadge.textContent.includes('/')) substBadge.textContent = ewSc90SubstRows.length.toLocaleString();
  const classifBadge = document.getElementById('ewSc90ClassifCountBadge');
  if (classifBadge && !classifBadge.textContent.includes('/')) classifBadge.textContent = ewSc90ClassifRows.length.toLocaleString();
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
    const serverLastUpdated = ewTrim(metaVal.lastUpdated);
    const serverSourceFile = ewTrim(metaVal.sourceFileName);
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

    const generalRows = (genRes.data || []).map(r => [
      ewTrim(r.section),
      ewTrim(r.category),
      ewTrim(r.type),
      ewTrim(r.message),
      ewTrim(r.meaning),
      ewTrim(r.fix),
      ewTrim(r.within_references),
      ewTrim(r.company),
      ewTrim(r.oem_modified),
      ewTrim(r.rev_status)
    ]);

    const sc90SubstRows = (subRes.data || []).map(r => [
      ewTrim(r.classification_number),
      ewTrim(r.classification_name),
      ewTrim(r.must_contain),
      ewTrim(r.must_contain_cas),
      ewTrim(r.must_not_contain),
      ewTrim(r.must_not_contain_cas),
      ewTrim(r.rev_status)
    ]);

    const sc90ClassifRows = (claRes.data || []).map(r => [
      ewTrim(r.substance_content),
      ewTrim(r.cas_or_group),
      ewTrim(r.concentration),
      ewTrim(r.possible_classifications),
      ewTrim(r.rev_status)
    ]);

    const changesRows = (chgRes.data || []).map(r => [
      ewTrim(r.log_text),
      ewTrim(r.rev_status)
    ]);

    const payload = {
      lastUpdated: serverLastUpdated,
      sourceFileName: serverSourceFile,
      sc90Intro: serverSc90Intro,
      generalRows,
      sc90SubstRows,
      sc90ClassifRows,
      changesRows
    };
    await saveEwToDB(payload);
    applyEwPayloadToState(payload);
  } catch (err) {
    console.error('fetchEwData Error:', err);
  }
}

// =========================================================================
// 3. INNER TAB SWITCHER & SC90 INTRO ACCORDION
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

  if (btnElem) {
    btnElem.classList.add('active');
  } else {
    document.getElementById(target.btn)?.classList.add('active');
  }
  document.getElementById(target.pane)?.classList.add('active');
}

function openEwSc90GuideModal() {
  const modal = document.getElementById('ewSc90GuideModal');
  const body = document.getElementById('ewSc90GuideModalBody');
  if (body) {
    const lines = ewSc90IntroLines
      .map(l => ewTrim(l))
      .filter((l, idx) => l && !(idx === 0 && /^material substance check\s*\(sc90\)$/i.test(l)));

    if (!lines.length) {
      body.innerHTML = '<div class="empty-state-row text-sm">No SC90 guide text available.</div>';
    } else {
      body.innerHTML = lines.map((line, i) => {
        const isNumbered = /^\d+\.\s/.test(line);
        const nextIsNumbered = i + 1 < lines.length && /^\d+\.\s/.test(lines[i + 1]);
        const isListIntro = line.endsWith(':') && nextIsNumbered;
        const marginBottom = (isListIntro || (isNumbered && nextIsNumbered)) ? '4px' : '12px';
        const paddingLeft = isNumbered ? '14px' : '0';
        return `<p style="margin: 0 0 ${marginBottom} 0; padding-left: ${paddingLeft};">${window.escapeHtml(line)}</p>`;
      }).join('');
    }
  }
  if (modal) modal.style.display = 'flex';
}

function closeEwSc90GuideModal() {
  const modal = document.getElementById('ewSc90GuideModal');
  if (modal) modal.style.display = 'none';
}

// =========================================================================
// 4. GENERAL TABLE SHELL, DYNAMIC MULTISELECT & PAGINATION (50/PAGE)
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
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${window.escapeHtmlAttr(EW_GENERAL_HEADERS[dataIdx])}">${window.escapeHtml(title)}</th>`;

    if (EW_GENERAL_MULTI_COLS.has(dataIdx)) {
      ewGeneralMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="ewGenMsBtn_${dataIdx}" onclick="toggleEwGenDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="ewGenMsText_${dataIdx}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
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
      if (ewGeneralTextFilters[i] && !ewTrim(row[i]).toLowerCase().includes(ewGeneralTextFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(ewGeneralMultiFilters)) {
      const colIdx = parseInt(idxStr, 10);
      if (colIdx === excludeIdx || !selectedSet.size) continue;
      const val = ewTrim(row[colIdx]);
      if (!val) {
        if (!selectedSet.has('(blank)')) return false;
      } else if (!selectedSet.has(val)) {
        return false;
      }
    }
    return true;
  });
}

function populateEwGenDropdown(colIdx) {
  const dd = document.getElementById(`ewGenMsDropdown_${colIdx}`);
  if (!dd) return;

  const available = getEwGeneralAvailableRows(colIdx);
  const uniqueSet = new Set();
  let hasEmpty = false;

  available.forEach(row => {
    const val = ewTrim(row[colIdx]);
    if (!val) hasEmpty = true;
    else uniqueSet.add(val);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmpty) unique.unshift('(blank)');

  const currentSet = ewGeneralMultiFilters[colIdx] || new Set();
  for (const v of currentSet) {
    if (v === '(blank)' && !hasEmpty) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`ewGenMsText_${colIdx}`);
  if (txt) txt.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="ewGenChkAll_${colIdx}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllEwGenDropdown(${colIdx}, this)">
      <span>(Select All)</span>
    </label>
    <hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
    unique.map(val => {
      const displayLabel = val === '(blank)'
        ? '<span class="text-muted font-medium">(blank)</span>'
        : window.escapeHtml(val);
      const safeAttr = window.escapeHtmlAttr(val);
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${safeAttr}" ${currentSet.has(val) ? 'checked' : ''} data-col="${colIdx}" data-val="${safeAttr}" onchange="onEwGenDropdownItemToggle(this)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleEwGenDropdown(colIdx) {
  const dd = document.getElementById(`ewGenMsDropdown_${colIdx}`);
  const btn = document.getElementById(`ewGenMsBtn_${colIdx}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateEwGenDropdown(colIdx);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 240))}px`;
    dd.classList.add('show');
  }
}

function selectAllEwGenDropdown(colIdx, chk) {
  ewGeneralMultiFilters[colIdx].clear();
  document.querySelectorAll(`#ewGenMsDropdown_${colIdx} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const txt = document.getElementById(`ewGenMsText_${colIdx}`);
  if (txt) txt.textContent = 'All';
  ewCurrentPage = 1;
  filterEwGeneralRows();
}

function onEwGenDropdownItemToggle(chk) {
  const colIdx = parseInt(chk.getAttribute('data-col'), 10);
  const val = chk.getAttribute('data-val');
  if (!ewGeneralMultiFilters[colIdx]) ewGeneralMultiFilters[colIdx] = new Set();
  chk.checked ? ewGeneralMultiFilters[colIdx].add(val) : ewGeneralMultiFilters[colIdx].delete(val);

  const cnt = ewGeneralMultiFilters[colIdx].size;
  const chkAll = document.getElementById(`ewGenChkAll_${colIdx}`);
  if (chkAll) chkAll.checked = !cnt;
  const txt = document.getElementById(`ewGenMsText_${colIdx}`);
  if (txt) txt.textContent = !cnt ? 'All' : `${cnt} selected`;

  ewCurrentPage = 1;
  filterEwGeneralRows();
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
      if (ewGeneralTextFilters[i] && !ewTrim(row[i]).toLowerCase().includes(ewGeneralTextFilters[i])) return;
    }
    for (const [idxStr, selectedSet] of Object.entries(ewGeneralMultiFilters)) {
      if (!selectedSet.size) continue;
      const val = ewTrim(row[parseInt(idxStr, 10)]);
      if (!val) {
        if (!selectedSet.has('(blank)')) return;
      } else if (!selectedSet.has(val)) {
        return;
      }
    }
    ewGeneralFilteredIndices.push(idx);
  });
  renderEwGeneralPage();
}

function getEwRowStatusClass(revStatus) {
  const r = ewTrim(revStatus).toLowerCase();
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
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No Errors &amp; Warnings data found. (Admin can upload the official .xlsx file via Update DB)</td></tr>';
  } else if (!total) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No matching records found.</td></tr>';
  } else {
    let html = '';
    for (let i = start; i < end; i++) {
      const row = ewGeneralRows[ewGeneralFilteredIndices[i]];
      const revStatus = ewTrim(row[9]);
      const rowCls = getEwRowStatusClass(revStatus);

      html += `<tr class="${rowCls}">` + EW_GENERAL_DISPLAY_ORDER.map(dataIdx => {
        const cls = EW_GENERAL_COL_CLASSES[dataIdx] || '';
        const val = ewTrim(row[dataIdx]);
        const alignCls = (dataIdx === 0 || dataIdx === 1 || dataIdx === 2 || dataIdx === 6 || dataIdx === 7 || dataIdx === 8 || dataIdx === 9) ? 'text-center' : 'text-left';
        return `<td class="data-cell ${alignCls} ${cls}">${window.escapeHtml(val)}</td>`;
      }).join('') + '</tr>';
    }
    tbody.innerHTML = html;
  }

  const genBadge = document.getElementById('ewGeneralCountBadge');
  if (genBadge) genBadge.textContent = `${total.toLocaleString()} / ${ewGeneralRows.length.toLocaleString()}`;

  const pageInfo = document.getElementById('ewPageInfoDisplay');
  if (pageInfo) pageInfo.textContent = `Page ${ewCurrentPage} of ${totalPages}`;

  const prev = document.getElementById('btnEwPrevPage');
  const next = document.getElementById('btnEwNextPage');
  if (prev) prev.disabled = ewCurrentPage <= 1;
  if (next) next.disabled = ewCurrentPage >= totalPages;
}

function goToEwPage(p) {
  ewCurrentPage = p;
  renderEwGeneralPage();
}

function changeEwPageSize(s) {
  ewPageSize = parseInt(s, 10) || 50;
  ewCurrentPage = 1;
  renderEwGeneralPage();
}

// =========================================================================
// 5. SC90 TABLES (SC90_SUBST & SC90_CLASSIF)
// =========================================================================
function buildEwSc90TableShells() {
  buildSingleSc90Shell(
    'ewSc90SubstTable', 'ewSc90SubstHeadRow', 'ewSc90SubstFilterRow',
    EW_SC90_SUBST_HEADERS, EW_SC90_SUBST_COL_CLASSES, 'subst'
  );
  buildSingleSc90Shell(
    'ewSc90ClassifTable', 'ewSc90ClassifHeadRow', 'ewSc90ClassifFilterRow',
    EW_SC90_CLASSIF_HEADERS, EW_SC90_CLASSIF_COL_CLASSES, 'classif'
  );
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
    let displayLabel = h;
    if (idx === revColIdx) displayLabel = 'Rev.';
    else if (kind === 'subst' && idx === 0) displayLabel = 'Class. No.';
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${window.escapeHtmlAttr(h)}">${window.escapeHtml(displayLabel)}</th>`;

    if (idx === revColIdx) {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="ewSc90MsBtn_${kind}" onclick="toggleEwSc90RevDropdown('${kind}')">
              <span class="multiselect-btn-text" id="ewSc90MsText_${kind}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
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
  if (kind === 'subst') {
    ewSc90SubstTextFilters[colIdx] = kw;
    renderEwSc90SubstTable();
  } else {
    ewSc90ClassifTextFilters[colIdx] = kw;
    renderEwSc90ClassifTable();
  }
}

function toggleEwSc90RevDropdown(kind) {
  const dd = document.getElementById(`ewSc90MsDropdown_${kind}`);
  const btn = document.getElementById(`ewSc90MsBtn_${kind}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    const rows = kind === 'subst' ? ewSc90SubstRows : ewSc90ClassifRows;
    const revIdx = kind === 'subst' ? 6 : 4;
    const currentSet = kind === 'subst' ? ewSc90SubstRevFilter : ewSc90ClassifRevFilter;

    const uniqueSet = new Set();
    let hasEmpty = false;
    rows.forEach(r => {
      const v = ewTrim(r[revIdx]);
      if (!v) hasEmpty = true;
      else uniqueSet.add(v);
    });
    const unique = Array.from(uniqueSet).sort();
    if (hasEmpty) unique.unshift('(blank)');

    dd.innerHTML = `
      <label class="multiselect-item">
        <input type="checkbox" id="ewSc90ChkAll_${kind}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllEwSc90Rev('${kind}', this)">
        <span>(Select All)</span>
      </label>
      <hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">` +
      unique.map(val => {
        const displayLabel = val === '(blank)'
          ? '<span class="text-muted font-medium">(blank)</span>'
          : window.escapeHtml(val);
        const safeAttr = window.escapeHtmlAttr(val);
        return `
          <label class="multiselect-item">
            <input type="checkbox" value="${safeAttr}" ${currentSet.has(val) ? 'checked' : ''} data-kind="${kind}" data-val="${safeAttr}" onchange="onEwSc90RevToggle(this)">
            <span>${displayLabel}</span>
          </label>`;
      }).join('');

    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 220))}px`;
    dd.classList.add('show');
  }
}

function selectAllEwSc90Rev(kind, chk) {
  const targetSet = kind === 'subst' ? ewSc90SubstRevFilter : ewSc90ClassifRevFilter;
  targetSet.clear();
  document.querySelectorAll(`#ewSc90MsDropdown_${kind} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const txt = document.getElementById(`ewSc90MsText_${kind}`);
  if (txt) txt.textContent = 'All';
  kind === 'subst' ? renderEwSc90SubstTable() : renderEwSc90ClassifTable();
}

function onEwSc90RevToggle(chk) {
  const kind = chk.getAttribute('data-kind');
  const val = chk.getAttribute('data-val');
  const targetSet = kind === 'subst' ? ewSc90SubstRevFilter : ewSc90ClassifRevFilter;
  chk.checked ? targetSet.add(val) : targetSet.delete(val);

  const cnt = targetSet.size;
  const chkAll = document.getElementById(`ewSc90ChkAll_${kind}`);
  if (chkAll) chkAll.checked = !cnt;
  const txt = document.getElementById(`ewSc90MsText_${kind}`);
  if (txt) txt.textContent = !cnt ? 'All' : `${cnt} selected`;

  kind === 'subst' ? renderEwSc90SubstTable() : renderEwSc90ClassifTable();
}

function renderEwSc90SubstTable() {
  const tbody = document.getElementById('ewSc90SubstTableBody');
  const badge = document.getElementById('ewSc90SubstCountBadge');
  if (!tbody) return;

  const filtered = ewSc90SubstRows.filter(row => {
    for (let i = 0; i < 6; i++) {
      if (ewSc90SubstTextFilters[i] && !ewTrim(row[i]).toLowerCase().includes(ewSc90SubstTextFilters[i])) return false;
    }
    if (ewSc90SubstRevFilter.size) {
      const rv = ewTrim(row[6]);
      if (!rv) { if (!ewSc90SubstRevFilter.has('(blank)')) return false; }
      else if (!ewSc90SubstRevFilter.has(rv)) return false;
    }
    return true;
  });

  if (badge) badge.textContent = `${filtered.length} / ${ewSc90SubstRows.length}`;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="7" class="empty-state-row text-sm">No matching SC90_SUB records.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(row => {
    const rowCls = getEwRowStatusClass(row[6]);
    return `<tr class="${rowCls}">` + EW_SC90_SUBST_COL_CLASSES.map((cls, cIdx) => {
      const alignCls = (cIdx === 0 || cIdx === 6) ? 'text-center' : 'text-left';
      return `<td class="data-cell ${alignCls} ${cls}">${window.escapeHtml(ewTrim(row[cIdx]))}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

function renderEwSc90ClassifTable() {
  const tbody = document.getElementById('ewSc90ClassifTableBody');
  const badge = document.getElementById('ewSc90ClassifCountBadge');
  if (!tbody) return;

  const filtered = ewSc90ClassifRows.filter(row => {
    for (let i = 0; i < 4; i++) {
      if (ewSc90ClassifTextFilters[i] && !ewTrim(row[i]).toLowerCase().includes(ewSc90ClassifTextFilters[i])) return false;
    }
    if (ewSc90ClassifRevFilter.size) {
      const rv = ewTrim(row[4]);
      if (!rv) { if (!ewSc90ClassifRevFilter.has('(blank)')) return false; }
      else if (!ewSc90ClassifRevFilter.has(rv)) return false;
    }
    return true;
  });

  if (badge) badge.textContent = `${filtered.length} / ${ewSc90ClassifRows.length}`;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No matching SC90_CLA records.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map(row => {
    const rowCls = getEwRowStatusClass(row[4]);
    return `<tr class="${rowCls}">` + EW_SC90_CLASSIF_COL_CLASSES.map((cls, cIdx) => {
      const alignCls = (cIdx === 2 || cIdx === 4) ? 'text-center' : 'text-left';
      return `<td class="data-cell ${alignCls} ${cls}">${window.escapeHtml(ewTrim(row[cIdx]))}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

function resetEwFilters() {
  if (ewActiveInnerTab === 'general') {
    document.querySelectorAll('#ewGeneralFilterRow .filter-input').forEach(i => i.value = '');
    ewGeneralTextFilters = Array(EW_GENERAL_HEADERS.length).fill('');
    Object.keys(ewGeneralMultiFilters).forEach(idx => {
      ewGeneralMultiFilters[idx].clear();
      const txt = document.getElementById(`ewGenMsText_${idx}`);
      if (txt) txt.textContent = 'All';
      const chkAll = document.getElementById(`ewGenChkAll_${idx}`);
      if (chkAll) chkAll.checked = true;
      document.querySelectorAll(`#ewGenMsDropdown_${idx} input[type="checkbox"]`).forEach(c => {
        if (c !== chkAll) c.checked = false;
      });
    });
    ewCurrentPage = 1;
    filterEwGeneralRows();
  } else if (ewActiveInnerTab === 'sc90_sub') {
    document.querySelectorAll('#ewSc90SubstFilterRow .filter-input').forEach(i => i.value = '');
    ewSc90SubstTextFilters = Array(7).fill('');
    ewSc90SubstRevFilter.clear();
    const txt = document.getElementById('ewSc90MsText_subst');
    if (txt) txt.textContent = 'All';
    const chkAll = document.getElementById('ewSc90ChkAll_subst');
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll('#ewSc90MsDropdown_subst input[type="checkbox"]').forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
    renderEwSc90SubstTable();
  } else if (ewActiveInnerTab === 'sc90_cla') {
    document.querySelectorAll('#ewSc90ClassifFilterRow .filter-input').forEach(i => i.value = '');
    ewSc90ClassifTextFilters = Array(5).fill('');
    ewSc90ClassifRevFilter.clear();
    const txt = document.getElementById('ewSc90MsText_classif');
    if (txt) txt.textContent = 'All';
    const chkAll = document.getElementById('ewSc90ChkAll_classif');
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll('#ewSc90MsDropdown_classif input[type="checkbox"]').forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
    renderEwSc90ClassifTable();
  }
}

// =========================================================================
// 6. RELEASE LOG MODAL (Changes Sheet)
// =========================================================================
function openEwChangesModal() {
  const modal = document.getElementById('ewChangesModal');
  const badge = document.getElementById('ewChangesSourceBadge');
  const input = document.getElementById('ewChangesSearchInput');
  const blocks = buildEwChangesBlocks();
  if (badge) badge.textContent = `${blocks.length} releases`;
  if (input) input.value = '';
  renderEwChangesModalBody('');
  if (modal) modal.style.display = 'flex';
}

function closeEwChangesModal() {
  const modal = document.getElementById('ewChangesModal');
  if (modal) modal.style.display = 'none';
}

function renderEwChangesModalBody(keyword = '') {
  const body = document.getElementById('ewChangesModalBody');
  if (!body) return;

  const blocks = buildEwChangesBlocks();
  if (!blocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No modification log available.</div>';
    return;
  }

  const kw = String(keyword || '').toLowerCase().trim();
  const filteredBlocks = [];

  blocks.forEach(block => {
    if (!kw) {
      filteredBlocks.push(block);
      return;
    }
    const headerMatch = block.header.toLowerCase().includes(kw);
    if (headerMatch) {
      filteredBlocks.push(block);
    } else {
      const matchedLines = block.lines.filter(l => l.text.toLowerCase().includes(kw));
      if (matchedLines.length) {
        filteredBlocks.push({ header: block.header, isRevised: block.isRevised, lines: matchedLines });
      }
    }
  });

  if (!filteredBlocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No matching log entries found.</div>';
    return;
  }

  body.innerHTML = filteredBlocks.map(block => {
    const headerHtml = block.header
      ? `<div class="ew-log-date ${block.isRevised ? 'is-revised' : ''}">${window.escapeHtml(block.header)}</div>`
      : '';
    const linesHtml = block.lines.map(l =>
      `<div class="ew-log-line ${l.isRevised ? 'is-revised' : ''}">${window.escapeHtml(l.text)}</div>`
    ).join('');
    return `<div class="ew-log-block">${headerHtml}${linesHtml}</div>`;
  }).join('');
}

// =========================================================================
// 7. ADMIN-ONLY EXCEL (.XLSX) PARSER & UPLOADER (ExcelJS Style Detection)
// =========================================================================
function isExcelColorRed(colorObj) {
  if (!colorObj) return false;
  const argb = String(colorObj.argb || '').toUpperCase().trim();
  if (!argb || argb.length < 6) return false;
  const hex = argb.length === 8 ? argb.slice(2) : argb;
  const r = parseInt(hex.slice(0, 2), 16);
  const g = parseInt(hex.slice(2, 4), 16);
  const b = parseInt(hex.slice(4, 6), 16);
  if (isNaN(r) || isNaN(g) || isNaN(b)) return false;
  return r >= 180 && g <= 65 && b <= 65;
}

function extractExcelCellTextAndStyle(cell) {
  const val = cell?.value;
  let text = '';
  let isStrike = false;
  let isFullRed = false;
  let isPartialRed = false;

  if (val === null || val === undefined) {
    return { text: '', isStrike: false, isFullRed: false, isPartialRed: false };
  }

  if (typeof val === 'object' && Array.isArray(val.richText)) {
    const runs = val.richText;
    text = runs.map(rt => String(rt.text || '')).join('').trim();
    const nonEmptyRuns = runs.filter(rt => String(rt.text || '').trim() !== '');
    if (nonEmptyRuns.length) {
      const strikeCount = nonEmptyRuns.filter(rt => Boolean(rt.font?.strike)).length;
      const redCount = nonEmptyRuns.filter(rt => isExcelColorRed(rt.font?.color)).length;
      if (strikeCount === nonEmptyRuns.length) isStrike = true;
      if (redCount === nonEmptyRuns.length) isFullRed = true;
      else if (redCount > 0) isPartialRed = true;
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

  const strikeCount = nonEmpty.filter(c => c.isStrike).length;
  if (strikeCount > 0 && strikeCount >= Math.ceil(nonEmpty.length / 2)) {
    return 'Deprecated';
  }
  if (nonEmpty.some(c => c.isPartialRed)) {
    return 'Updated';
  }
  if (nonEmpty.some(c => c.isFullRed)) {
    return 'New';
  }
  return '';
}

async function parseImdsEwWorkbook(file) {
  if (typeof window.ExcelJS === 'undefined') {
    throw new Error('ExcelJS library is not loaded.');
  }

  const buffer = await file.arrayBuffer();
  const workbook = new window.ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const findSheet = targetName => {
    const norm = targetName.toLowerCase().trim();
    return workbook.worksheets.find(ws => ws.name.toLowerCase().trim() === norm) || null;
  };

  // 1. General (5 sheets merged into 10-column standard schema)
  const generalRows = [];
  EW_GENERAL_SOURCE_SHEETS.forEach(sheetName => {
    const ws = findSheet(sheetName);
    if (!ws || ws.rowCount < 2) return;

    const headerRow = ws.getRow(1);
    const colMap = {};
    for (let c = 1; c <= ws.columnCount; c++) {
      const hText = extractExcelCellTextAndStyle(headerRow.getCell(c)).text;
      const norm = ewNormHeader(hText);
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

      const cCat = getInfo(colMap.category);
      const cType = getInfo(colMap.type);
      const cMsg = getInfo(colMap.message);
      const cMean = getInfo(colMap.meaning);
      const cFix = getInfo(colMap.fix);
      const cRef = getInfo(colMap.withinRef);
      const cComp = getInfo(colMap.company);
      const cOem = getInfo(colMap.oemMod);

      const allInfos = [cCat, cType, cMsg, cMean, cFix, cRef, cComp, cOem];
      if (!allInfos.some(x => x.text !== '')) continue;

      const revStatus = resolveRowRevStatus(allInfos);
      generalRows.push([
        sheetName,
        cCat.text,
        cType.text,
        cMsg.text,
        cMean.text,
        cFix.text,
        cRef.text,
        cComp.text,
        cOem.text,
        revStatus
      ]);
    }
  });

  // 2. SC90 Overview
  const sc90Intro = [];
  const wsSc90 = findSheet('SC90');
  if (wsSc90) {
    for (let r = 1; r <= wsSc90.rowCount; r++) {
      const info = extractExcelCellTextAndStyle(wsSc90.getRow(r).getCell(1));
      if (info.text) sc90Intro.push(info.text);
    }
  }

  // 3. SC90_SUBST (6 cols + Rev. Status)
  const sc90SubstRows = [];
  const wsSubst = findSheet('SC90_SUBST');
  if (wsSubst && wsSubst.rowCount >= 2) {
    for (let r = 2; r <= wsSubst.rowCount; r++) {
      const rowObj = wsSubst.getRow(r);
      const infos = [1, 2, 3, 4, 5, 6].map(c => extractExcelCellTextAndStyle(rowObj.getCell(c)));
      if (!infos.some(x => x.text !== '')) continue;
      sc90SubstRows.push([...infos.map(x => x.text), resolveRowRevStatus(infos)]);
    }
  }

  // 4. SC90_CLASSIF (4 cols + Rev. Status)
  const sc90ClassifRows = [];
  const wsClassif = findSheet('SC90_CLASSIF');
  if (wsClassif && wsClassif.rowCount >= 2) {
    for (let r = 2; r <= wsClassif.rowCount; r++) {
      const rowObj = wsClassif.getRow(r);
      const infos = [1, 2, 3, 4].map(c => extractExcelCellTextAndStyle(rowObj.getCell(c)));
      if (!infos.some(x => x.text !== '')) continue;
      sc90ClassifRows.push([...infos.map(x => x.text), resolveRowRevStatus(infos)]);
    }
  }

  // 5. Changes (1 col + Rev. Status)
  const changesRows = [];
  const wsChanges = findSheet('Changes');
  if (wsChanges && wsChanges.rowCount >= 2) {
    for (let r = 2; r <= wsChanges.rowCount; r++) {
      const info = extractExcelCellTextAndStyle(wsChanges.getRow(r).getCell(1));
      if (!info.text) continue;
      changesRows.push([info.text, resolveRowRevStatus([info])]);
    }
  }

  return {
    sourceFileName: file.name,
    sc90Intro,
    general: { headers: EW_GENERAL_HEADERS, rows: generalRows },
    sc90Subst: { headers: EW_SC90_SUBST_HEADERS, rows: sc90SubstRows },
    sc90Classif: { headers: EW_SC90_CLASSIF_HEADERS, rows: sc90ClassifRows },
    changes: { headers: ['Modification Log', 'Rev. Status'], rows: changesRows }
  };
}

let ewPendingParsedPayload = null;
let ewIsUploading = false;

function openEwUploadModal() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  resetEwUploadModalState();
  const modal = document.getElementById('ewUploadModal');
  if (modal) modal.style.display = 'flex';
}

function closeEwUploadModal() {
  if (ewIsUploading) return;
  const modal = document.getElementById('ewUploadModal');
  if (modal) modal.style.display = 'none';
  resetEwUploadModalState();
}

function resetEwUploadModalState() {
  ewPendingParsedPayload = null;
  const input = document.getElementById('ewExcelFileInput');
  if (input) input.value = '';

  const dz = document.getElementById('ewDropZone');
  if (dz) dz.classList.remove('is-dragover', 'has-file');

  const title = document.getElementById('ewDropZoneTitle');
  if (title) title.innerHTML = 'Drag &amp; drop <code>warnings_errors_in_imds_*.xlsx</code> here';

  const sub = document.getElementById('ewDropZoneSub');
  if (sub) sub.textContent = 'or click to browse file from your computer';

  const summaryBox = document.getElementById('ewUploadSummaryBox');
  if (summaryBox) { summaryBox.style.display = 'none'; summaryBox.innerHTML = ''; }

  const statusBox = document.getElementById('ewUploadStatusBox');
  if (statusBox) { statusBox.style.display = 'none'; statusBox.textContent = ''; }

  const submitBtn = document.getElementById('btnEwUploadSubmit');
  if (submitBtn) {
    submitBtn.style.display = 'none';
    submitBtn.disabled = false;
    submitBtn.textContent = 'Upload to DB';
  }
}

function setEwUploadStatus(type, msg) {
  const box = document.getElementById('ewUploadStatusBox');
  if (!box) return;
  if (!msg) {
    box.style.display = 'none';
    box.textContent = '';
    return;
  }
  box.className = `ew-upload-status is-${type}`;
  box.textContent = msg;
  box.style.display = 'block';
}

function handleEwDragOver(event) {
  event.preventDefault();
  event.stopPropagation();
  if (ewIsUploading) return;
  document.getElementById('ewDropZone')?.classList.add('is-dragover');
}

function handleEwDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('ewDropZone')?.classList.remove('is-dragover');
}

function handleEwDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('ewDropZone')?.classList.remove('is-dragover');
  if (ewIsUploading) return;

  const file = event.dataTransfer?.files?.[0];
  if (file) processEwSelectedFile(file);
}

function handleEwExcelFileInput(event) {
  const file = event?.target?.files?.[0];
  if (file) processEwSelectedFile(file);
}

async function processEwSelectedFile(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    setEwUploadStatus('error', 'Invalid file format. Please select an .xlsx Excel file.');
    return;
  }

  ewPendingParsedPayload = null;
  const submitBtn = document.getElementById('btnEwUploadSubmit');
  const summaryBox = document.getElementById('ewUploadSummaryBox');
  if (submitBtn) submitBtn.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  const dz = document.getElementById('ewDropZone');
  const title = document.getElementById('ewDropZoneTitle');
  const sub = document.getElementById('ewDropZoneSub');
  if (dz) dz.classList.add('has-file');
  if (title) title.textContent = file.name;
  if (sub) sub.textContent = 'Drop another .xlsx file or click to replace';

  setEwUploadStatus('info', 'Parsing workbook structure and revision styles...');

  try {
    const parsed = await parseImdsEwWorkbook(file);
    const totalGen = parsed.general.rows.length;
    const revNew = parsed.general.rows.filter(r => r[9] === 'New').length;
    const revUpd = parsed.general.rows.filter(r => r[9] === 'Updated').length;
    const revDep = parsed.general.rows.filter(r => r[9] === 'Deprecated').length;

    if (!totalGen && !parsed.sc90Subst.rows.length && !parsed.sc90Classif.rows.length) {
      setEwUploadStatus('error', 'No valid IMDS Warnings & Errors sheets found in this workbook.');
      return;
    }

    ewPendingParsedPayload = parsed;
    setEwUploadStatus('', '');

    if (summaryBox) {
      summaryBox.innerHTML = `
        <table class="ew-upload-summary-table">
          <thead>
            <tr>
              <th>General</th>
              <th>New</th>
              <th>Updated</th>
              <th>Deprecated</th>
              <th>SC90_SUB</th>
              <th>SC90_CLA</th>
              <th>Changes</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>${totalGen.toLocaleString()}</td>
              <td style="color:var(--danger-red);">${revNew}</td>
              <td style="color:var(--danger-red);">${revUpd}</td>
              <td style="color:#64748b;">${revDep}</td>
              <td>${parsed.sc90Subst.rows.length}</td>
              <td>${parsed.sc90Classif.rows.length}</td>
              <td>${parsed.changes.rows.length}</td>
            </tr>
          </tbody>
        </table>`;
      summaryBox.style.display = 'block';
    }

    if (submitBtn) {
      submitBtn.textContent = 'Upload to DB';
      submitBtn.disabled = false;
      submitBtn.style.display = 'inline-flex';
    }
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
    const summaryObj = {
      general: genRows.length,
      new: genRows.filter(r => r[9] === 'New').length,
      updated: genRows.filter(r => r[9] === 'Updated').length,
      deprecated: genRows.filter(r => r[9] === 'Deprecated').length,
      sc90_sub: (parsed.sc90Subst.rows || []).length,
      sc90_cla: (parsed.sc90Classif.rows || []).length,
      changes: (parsed.changes.rows || []).length
    };

    let latestReleaseInfo = '';
    const chgRows = parsed.changes.rows || [];
    for (let i = chgRows.length - 1; i >= 0; i--) {
      const line = ewTrim(chgRows[i][0]);
      if (isEwChangesDateHeader(line)) {
        latestReleaseInfo = line;
        break;
      }
    }

    const { data: res, error } = await sb.rpc('upload_imds_ew', {
      p_source_file_name: parsed.sourceFileName,
      p_latest_release: latestReleaseInfo,
      p_sc90_intro: parsed.sc90Intro || [],
      p_summary: summaryObj,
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
      await saveEwToDB(statePayload);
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

// =========================================================================
// 8. GLOBAL WINDOW EXPORTS
// =========================================================================
window.initImdsEwModule = initImdsEwModule;
window.fetchEwData = fetchEwData;
window.clearEwIndexedDB = clearEwIndexedDB;
window.switchEwInnerTab = switchEwInnerTab;
window.openEwSc90GuideModal = openEwSc90GuideModal;
window.closeEwSc90GuideModal = closeEwSc90GuideModal;
window.toggleEwGenDropdown = toggleEwGenDropdown;
window.selectAllEwGenDropdown = selectAllEwGenDropdown;
window.onEwGenDropdownItemToggle = onEwGenDropdownItemToggle;
window.onEwGeneralTextFilter = onEwGeneralTextFilter;
window.goToEwPage = goToEwPage;
window.changeEwPageSize = changeEwPageSize;
window.onEwSc90TextFilter = onEwSc90TextFilter;
window.toggleEwSc90RevDropdown = toggleEwSc90RevDropdown;
window.selectAllEwSc90Rev = selectAllEwSc90Rev;
window.onEwSc90RevToggle = onEwSc90RevToggle;
window.resetEwFilters = resetEwFilters;
window.openEwChangesModal = openEwChangesModal;
window.closeEwChangesModal = closeEwChangesModal;
window.renderEwChangesModalBody = renderEwChangesModalBody;
window.openEwUploadModal = openEwUploadModal;
window.closeEwUploadModal = closeEwUploadModal;
window.handleEwDragOver = handleEwDragOver;
window.handleEwDragLeave = handleEwDragLeave;
window.handleEwDrop = handleEwDrop;
window.handleEwExcelFileInput = handleEwExcelFileInput;
window.submitEwParsedUpload = submitEwParsedUpload;