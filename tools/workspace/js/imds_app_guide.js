/* =========================================================================
   a2MDS WORKSPACE - IMDS APPLICATION GUIDE MODULE
   - Applications Matrix (Normalized 7-col DB, 6-col Full-Text UI + PAHs Detail)
   - Release Log Modal (Modification Log with A/B/C Indent Hierarchy, Newest-First)
   - Admin-Only Direct .xlsx Upload via ExcelJS (Plain Text Preservation)
   ========================================================================= */

const APP_GUIDE_DB_NAME = 'a2MDS_ImdsAppGuide_DB';

// Google Sheets (App_Guide) 7-column schema
const APP_GUIDE_SHEET_HEADERS = [
  'Substance Group', 'Group Detail', 'App ID', 'Application',
  'Mat. Group', 'Mat. Classification', 'Condition'
];

// Display 5 columns (Mat. Group[4] hidden in UI; Group Detail[1] shown via tooltip & modal on Substance Group[0])
const APP_GUIDE_DISPLAY_ORDER = [2, 3, 5, 6, 0];
const APP_GUIDE_DISPLAY_TITLES = [
  'Substance Group', 'Group Detail', 'App ID', 'Application',
  'Mat. Group', 'Mat. Classification', 'Condition'
];
const APP_GUIDE_COL_CLASSES = [
  'col-ag-group', '', 'col-ag-id', 'col-ag-app',
  '', 'col-ag-matcls', 'col-ag-cond'
];
const APP_GUIDE_MULTI_COLS = new Set([0, 5, 6]);

// Module States
let appGuideInitialized = false;
let appGuideLastUpdated = '';
let appGuideSourceFileName = '';
let appGuideLatestRelease = '';

let appGuideRows = [];
let appGuideChangesRows = [];

// Filter & Pagination States (appGuideCurrentPage kept global for inline onclick)
let appGuideTextFilters = Array(7).fill('');
let appGuideMultiFilters = {};
let appGuideFilteredIndices = [];
let appGuideCurrentPage = 1;
let appGuidePageSize = 50;
let appGuideFilterDebounceTimer = null;

// Upload States
let appGuidePendingParsedPayload = null;
let appGuideIsUploading = false;

// Helpers
const agTrim = v => (v === undefined || v === null ? '' : String(v).trim());

function formatAgMatClassif(raw) {
  const s = agTrim(raw);
  if (!s) return '';
  const m = s.match(/^(.+?)\s+(\d+\.\d+(?:[a-z0-9\/\.\s]*))$/i);
  if (m) {
    const code = m[2].replace(/\s*\/\s*/g, '/').trim();
    const name = m[1].trim();
    return `${code} ${name}`;
  }
  return s;
}

function getAgDisplayCellVal(row, colIdx) {
  const raw = agTrim(row[colIdx]);
  return colIdx === 5 ? formatAgMatClassif(raw) : raw;
}

// =========================================================================
// 1. INDEXEDDB CACHE OPERATIONS
// =========================================================================
const openAppGuideDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(APP_GUIDE_DB_NAME, 1);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('guide_data')) db.deleteObjectStore('guide_data');
      db.createObjectStore('guide_data', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => res(null);
  } catch (e) { res(null); }
});

async function saveAppGuideToDB(payload) {
  try {
    const db = await openAppGuideDB();
    if (!db) return;
    const tx = db.transaction('guide_data', 'readwrite');
    tx.objectStore('guide_data').clear();
    tx.objectStore('guide_data').put({ id: 'all_data', ...payload });
  } catch (e) {}
}

async function loadAppGuideFromDB() {
  try {
    const db = await openAppGuideDB();
    if (!db) return null;
    return new Promise(res => {
      const req = db.transaction('guide_data', 'readonly').objectStore('guide_data').get('all_data');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearAppGuideIndexedDB() {
  try {
    const db = await openAppGuideDB();
    if (db) db.transaction('guide_data', 'readwrite').objectStore('guide_data').clear();
  } catch (e) {}
}

// =========================================================================
// 2. INITIALIZATION & SYNC
// =========================================================================
function updateAppGuideAdminUI() {
  const btn = document.getElementById('btnAppGuideAdminUpload');
  if (!btn) return;
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  btn.style.display = isAdmin ? 'inline-flex' : 'none';
}

function isAppGuideDateHeader(text) {
  const s = agTrim(text);
  if (!s || s.endsWith('.')) return false;
  return /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?,\s+\d{4}(?:\s*\([^)]+\))?$/i.test(s);
}

function buildAppGuideChangesBlocks() {
  const blocks = [];
  let current = null;

  appGuideChangesRows.forEach(r => {
    const indent = parseInt(r[0], 10) || 0;
    const text = agTrim(r[1]);
    if (!text) return;

    if (indent === 0 && isAppGuideDateHeader(text)) {
      current = { header: text, lines: [] };
      blocks.push(current);
    } else {
      if (!current) {
        current = { header: '', lines: [] };
        blocks.push(current);
      }
      current.lines.push({ indent, text });
    }
  });

  // Modification Log is already newest-first
  return blocks;
}

function updateAppGuideMetaBadge() {
  const badge = document.getElementById('appGuideLatestBadge');
  if (!badge) return;

  let latest = agTrim(appGuideLatestRelease);
  if (!latest) {
    const blocks = buildAppGuideChangesBlocks();
    const first = blocks.find(b => b.header);
    if (first) latest = first.header;
  }

  if (latest) {
    badge.textContent = `Latest: ${latest}`;
    badge.title = appGuideLastUpdated ? `Synced: ${appGuideLastUpdated} KST` : '';
  } else if (appGuideLastUpdated) {
    badge.textContent = `Synced: ${appGuideLastUpdated} KST`;
    badge.title = '';
  } else {
    badge.textContent = 'No DB uploaded yet';
    badge.title = '';
  }
}

async function initImdsAppGuideModule() {
  updateAppGuideAdminUI();

  if (!appGuideInitialized) {
    appGuideInitialized = true;
    buildAppGuideTableShell();

    const cached = await loadAppGuideFromDB();
    if (cached && cached.guideRows?.length) {
      applyAppGuidePayloadToState(cached);
    }
    await fetchAppGuideData(false);
  } else {
    updateAppGuideAdminUI();
  }
}

function applyAppGuidePayloadToState(payload) {
  appGuideLastUpdated = payload.lastUpdated || '';
  appGuideSourceFileName = payload.sourceFileName || '';
  appGuideLatestRelease = payload.latestRelease || '';
  appGuideRows = Array.isArray(payload.guideRows) ? payload.guideRows : [];
  appGuideChangesRows = Array.isArray(payload.changesRows) ? payload.changesRows : [];

  updateAppGuideMetaBadge();
  filterAppGuideRows();
}

async function fetchAppGuideData(forceReload = false) {
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const { data: metaRow, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_value')
      .eq('meta_key', 'app_guide')
      .maybeSingle();
    if (metaErr) throw metaErr;

    const metaVal = metaRow?.meta_value || {};
    const serverLastUpdated = agTrim(metaVal.lastUpdated);
    const serverSourceFile = agTrim(metaVal.sourceFileName);
    const serverLatestRelease = agTrim(metaVal.latestRelease);

    if (!forceReload && appGuideLastUpdated && serverLastUpdated && appGuideLastUpdated === serverLastUpdated && appGuideRows.length > 0) {
      if (serverLatestRelease) appGuideLatestRelease = serverLatestRelease;
      updateAppGuideMetaBadge();
      return;
    }

    const [guideRes, changesRes] = await Promise.all([
      sb.from('ws_imds_app_guide')
        .select('substance_group, group_detail, app_id, application, mat_group, mat_classification, condition')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_release_logs')
        .select('indent, log_text')
        .eq('module', 'app_guide')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
    ]);

    if (guideRes.error) throw guideRes.error;
    if (changesRes.error) throw changesRes.error;

    const guideRows = (guideRes.data || []).map(r => [
      agTrim(r.substance_group),
      agTrim(r.group_detail),
      agTrim(r.app_id),
      agTrim(r.application),
      agTrim(r.mat_group),
      agTrim(r.mat_classification),
      agTrim(r.condition)
    ]);

    const changesRows = (changesRes.data || []).map(r => [
      String(r.indent ?? 0),
      agTrim(r.log_text)
    ]);

    const payload = {
      lastUpdated: serverLastUpdated,
      sourceFileName: serverSourceFile,
      latestRelease: serverLatestRelease,
      guideRows,
      changesRows
    };
    await saveAppGuideToDB(payload);
    applyAppGuidePayloadToState(payload);
  } catch (err) {
    console.error('fetchAppGuideData Error:', err);
  }
}

// =========================================================================
// 3. TABLE SHELL, CASCADING MULTISELECT & PAGINATION (50/PAGE)
// =========================================================================
function buildAppGuideTableShell() {
  const table = document.getElementById('appGuideTable');
  const headRow = document.getElementById('appGuideHeadRow');
  const filterRow = document.getElementById('appGuideFilterRow');
  if (!table || !headRow || !filterRow) return;

  appGuideTextFilters = Array(APP_GUIDE_SHEET_HEADERS.length).fill('');
  appGuideMultiFilters = {};

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  APP_GUIDE_DISPLAY_ORDER.forEach(dataIdx => {
    const title = APP_GUIDE_DISPLAY_TITLES[dataIdx];
    const cls = APP_GUIDE_COL_CLASSES[dataIdx] || '';
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${window.escapeHtmlAttr(title)}">${window.escapeHtml(title)}</th>`;

    if (APP_GUIDE_MULTI_COLS.has(dataIdx)) {
      appGuideMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="agMsBtn_${dataIdx}" onclick="toggleAppGuideDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="agMsText_${dataIdx}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="agMsDropdown_${dataIdx}"></div>
          </div>
        </th>`;
    } else {
      const ph = dataIdx === 2 ? 'ID...' : 'Search...';
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="${ph}" oninput="onAppGuideTextFilter(${dataIdx}, this.value)">
        </th>`;
    }
  });

  table.insertBefore(colgroup, table.firstChild);
}

function getAppGuideAvailableRows(excludeIdx = -1) {
  return appGuideRows.filter(row => {
    for (let i = 0; i < appGuideTextFilters.length; i++) {
      if (appGuideTextFilters[i] && !getAgDisplayCellVal(row, i).toLowerCase().includes(appGuideTextFilters[i])) return false;
    }
    for (const [idxStr, selectedSet] of Object.entries(appGuideMultiFilters)) {
      const colIdx = parseInt(idxStr, 10);
      if (colIdx === excludeIdx || !selectedSet.size) continue;
      const val = getAgDisplayCellVal(row, colIdx);
      if (!val) {
        if (!selectedSet.has('(blank)')) return false;
      } else if (!selectedSet.has(val)) {
        return false;
      }
    }
    return true;
  });
}

function populateAppGuideDropdown(colIdx) {
  const dd = document.getElementById(`agMsDropdown_${colIdx}`);
  if (!dd) return;

  const available = getAppGuideAvailableRows(colIdx);
  const uniqueSet = new Set();
  let hasEmpty = false;

  available.forEach(row => {
    const val = getAgDisplayCellVal(row, colIdx);
    if (!val) hasEmpty = true;
    else uniqueSet.add(val);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmpty) unique.unshift('(blank)');

  const currentSet = appGuideMultiFilters[colIdx] || new Set();
  for (const v of currentSet) {
    if (v === '(blank)' && !hasEmpty) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`agMsText_${colIdx}`);
  if (txt) txt.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="agChkAll_${colIdx}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllAppGuideDropdown(${colIdx}, this)">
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
          <input type="checkbox" value="${safeAttr}" ${currentSet.has(val) ? 'checked' : ''} data-col="${colIdx}" data-val="${safeAttr}" onchange="onAppGuideDropdownItemToggle(this)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleAppGuideDropdown(colIdx) {
  const dd = document.getElementById(`agMsDropdown_${colIdx}`);
  const btn = document.getElementById(`agMsBtn_${colIdx}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateAppGuideDropdown(colIdx);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 260))}px`;
    dd.classList.add('show');
  }
}

function selectAllAppGuideDropdown(colIdx, chk) {
  appGuideMultiFilters[colIdx].clear();
  document.querySelectorAll(`#agMsDropdown_${colIdx} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const txt = document.getElementById(`agMsText_${colIdx}`);
  if (txt) txt.textContent = 'All';
  appGuideCurrentPage = 1;
  filterAppGuideRows();
}

function onAppGuideDropdownItemToggle(chk) {
  const colIdx = parseInt(chk.getAttribute('data-col'), 10);
  const val = chk.getAttribute('data-val');
  if (!appGuideMultiFilters[colIdx]) appGuideMultiFilters[colIdx] = new Set();
  chk.checked ? appGuideMultiFilters[colIdx].add(val) : appGuideMultiFilters[colIdx].delete(val);

  const cnt = appGuideMultiFilters[colIdx].size;
  const chkAll = document.getElementById(`agChkAll_${colIdx}`);
  if (chkAll) chkAll.checked = !cnt;
  const txt = document.getElementById(`agMsText_${colIdx}`);
  if (txt) txt.textContent = !cnt ? 'All' : `${cnt} selected`;

  appGuideCurrentPage = 1;
  filterAppGuideRows();
}

function onAppGuideTextFilter(colIdx, val) {
  appGuideTextFilters[colIdx] = val.toLowerCase().trim();
  appGuideCurrentPage = 1;
  clearTimeout(appGuideFilterDebounceTimer);
  appGuideFilterDebounceTimer = setTimeout(filterAppGuideRows, 120);
}

function filterAppGuideRows() {
  appGuideFilteredIndices = [];
  appGuideRows.forEach((row, idx) => {
    for (let i = 0; i < appGuideTextFilters.length; i++) {
      if (appGuideTextFilters[i] && !getAgDisplayCellVal(row, i).toLowerCase().includes(appGuideTextFilters[i])) return;
    }
    for (const [idxStr, selectedSet] of Object.entries(appGuideMultiFilters)) {
      if (!selectedSet.size) continue;
      const val = getAgDisplayCellVal(row, parseInt(idxStr, 10));
      if (!val) {
        if (!selectedSet.has('(blank)')) return;
      } else if (!selectedSet.has(val)) {
        return;
      }
    }
    appGuideFilteredIndices.push(idx);
  });
  renderAppGuidePage();
}

function renderAppGuidePage() {
  const tbody = document.getElementById('appGuideTableBody');
  if (!tbody) return;

  const total = appGuideFilteredIndices.length;
  const totalPages = Math.ceil(total / appGuidePageSize) || 1;
  appGuideCurrentPage = Math.max(1, Math.min(appGuideCurrentPage, totalPages));

  const start = (appGuideCurrentPage - 1) * appGuidePageSize;
  const end = Math.min(start + appGuidePageSize, total);

  if (!appGuideRows.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No Application Guide data found. (Admin can upload the official Substance_Application_*.xlsx file via Update)</td></tr>';
  } else if (!total) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No matching records found.</td></tr>';
  } else {
    let html = '';
    for (let i = start; i < end; i++) {
      const realIdx = appGuideFilteredIndices[i];
      const row = appGuideRows[realIdx];
      const groupDetail = agTrim(row[1]);

      html += '<tr>' + APP_GUIDE_DISPLAY_ORDER.map(dataIdx => {
        const cls = APP_GUIDE_COL_CLASSES[dataIdx] || '';
        const val = getAgDisplayCellVal(row, dataIdx);

        // Substance Group (0): dotted underline trigger + hover tooltip when Group Detail exists (PAHs)
        if (dataIdx === 0) {
          if (groupDetail) {
            const hoverText = `${val}\n\n${groupDetail}`;
            return `<td class="data-cell text-left font-normal ${cls}" title="${window.escapeHtmlAttr(hoverText)}"><span class="ag-group-detail-trigger" onclick="openAppGuideGroupDetailModal(${realIdx})">${window.escapeHtml(val)}</span></td>`;
          }
          return `<td class="data-cell text-left font-normal ${cls}">${window.escapeHtml(val)}</td>`;
        }

        // App ID (2): centered plain text
        if (dataIdx === 2) {
          return `<td class="data-cell text-center font-normal ${cls}">${window.escapeHtml(val)}</td>`;
        }

        // Condition (6): centered
        if (dataIdx === 6) {
          return `<td class="data-cell text-center font-normal ${cls}">${window.escapeHtml(val)}</td>`;
        }

        // Application (3), Mat. Group (4), Mat. Classification (5): left-aligned full text
        return `<td class="data-cell text-left font-normal ${cls}">${window.escapeHtml(val)}</td>`;
      }).join('') + '</tr>';
    }
    tbody.innerHTML = html;
  }

  const countBadge = document.getElementById('appGuideCountBadge');
  if (countBadge) countBadge.textContent = `${total.toLocaleString()} / ${appGuideRows.length.toLocaleString()}`;

  const pageInfo = document.getElementById('appGuidePageInfoDisplay');
  if (pageInfo) pageInfo.textContent = `Page ${appGuideCurrentPage} of ${totalPages}`;

  const prev = document.getElementById('btnAppGuidePrevPage');
  const next = document.getElementById('btnAppGuideNextPage');
  if (prev) prev.disabled = appGuideCurrentPage <= 1;
  if (next) next.disabled = appGuideCurrentPage >= totalPages;
}

function goToAppGuidePage(p) {
  appGuideCurrentPage = p;
  renderAppGuidePage();
}

function changeAppGuidePageSize(s) {
  appGuidePageSize = parseInt(s, 10) || 50;
  appGuideCurrentPage = 1;
  renderAppGuidePage();
}

function resetAppGuideFilters() {
  document.querySelectorAll('#appGuideFilterRow .filter-input').forEach(i => i.value = '');
  appGuideTextFilters = Array(APP_GUIDE_SHEET_HEADERS.length).fill('');
  Object.keys(appGuideMultiFilters).forEach(idx => {
    appGuideMultiFilters[idx].clear();
    const txt = document.getElementById(`agMsText_${idx}`);
    if (txt) txt.textContent = 'All';
    const chkAll = document.getElementById(`agChkAll_${idx}`);
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll(`#agMsDropdown_${idx} input[type="checkbox"]`).forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
  });
  appGuideCurrentPage = 1;
  filterAppGuideRows();
}

// =========================================================================
// 4. GROUP DETAIL MODAL (PAHs CAS List)
// =========================================================================
function openAppGuideGroupDetailModal(realIdx) {
  const row = appGuideRows[realIdx];
  if (!row) return;
  const title = document.getElementById('appGuideGroupDetailTitle');
  const body = document.getElementById('appGuideGroupDetailBody');
  const modal = document.getElementById('appGuideGroupDetailModal');

  if (title) title.textContent = `📋 ${agTrim(row[0])}`;
  if (body) body.textContent = agTrim(row[1]) || 'No additional substance details.';
  if (modal) modal.style.display = 'flex';
}

function openAppGuidePahScopeModal() {
  const title = document.getElementById('appGuideGroupDetailTitle');
  const body = document.getElementById('appGuideGroupDetailBody');
  const modal = document.getElementById('appGuideGroupDetailModal');

  const seen = new Set();
  const sections = [];
  appGuideRows.forEach(r => {
    const grp = agTrim(r[0]);
    const detail = agTrim(r[1]);
    if (grp && detail && !seen.has(grp)) {
      seen.add(grp);
      sections.push(`[${grp}]\n${detail}`);
    }
  });

  if (title) title.textContent = '🧪 PAH Substance Scope';
  if (body) body.textContent = sections.length ? sections.join('\n\n----------------------------------------\n\n') : 'No PAH substance scope data available.';
  if (modal) modal.style.display = 'flex';
}

function closeAppGuideGroupDetailModal() {
  const modal = document.getElementById('appGuideGroupDetailModal');
  if (modal) modal.style.display = 'none';
}

// =========================================================================
// 5. RELEASE LOG MODAL (Modification Log Sheet)
// =========================================================================
function openAppGuideChangesModal() {
  const modal = document.getElementById('appGuideChangesModal');
  const badge = document.getElementById('appGuideChangesSourceBadge');
  const input = document.getElementById('appGuideChangesSearchInput');
  const blocks = buildAppGuideChangesBlocks();
  if (badge) badge.textContent = `${blocks.length} releases`;
  if (input) input.value = '';
  renderAppGuideChangesModalBody('');
  if (modal) modal.style.display = 'flex';
}

function closeAppGuideChangesModal() {
  const modal = document.getElementById('appGuideChangesModal');
  if (modal) modal.style.display = 'none';
}

function renderAppGuideChangesModalBody(keyword = '') {
  const body = document.getElementById('appGuideChangesModalBody');
  if (!body) return;

  const blocks = buildAppGuideChangesBlocks();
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
    if (block.header.toLowerCase().includes(kw)) {
      filteredBlocks.push(block);
    } else {
      const matchedLines = block.lines.filter(l => l.text.toLowerCase().includes(kw));
      if (matchedLines.length) {
        filteredBlocks.push({ header: block.header, lines: matchedLines });
      }
    }
  });

  if (!filteredBlocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No matching log entries found.</div>';
    return;
  }

  body.innerHTML = filteredBlocks.map(block => {
    const headerHtml = block.header
      ? `<div class="ew-log-date">${window.escapeHtml(block.header)}</div>`
      : '';
    const linesHtml = block.lines.map(l => {
      const indentCls = l.indent === 1 ? 'ag-log-indent-1' : (l.indent >= 2 ? 'ag-log-indent-2' : '');
      return `<div class="ew-log-line ${indentCls}">${window.escapeHtml(l.text)}</div>`;
    }).join('');
    return `<div class="ew-log-block">${headerHtml}${linesHtml}</div>`;
  }).join('');
}

// =========================================================================
// 6. ADMIN-ONLY EXCEL (.XLSX) PARSER & UPLOADER (ExcelJS Plain Text)
// =========================================================================
function extractAgCellPlainText(cell) {
  const val = cell?.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && Array.isArray(val.richText)) {
    return val.richText.map(rt => String(rt.text || '')).join('').trim();
  }
  if (typeof val === 'object' && val.text !== undefined) {
    return String(val.text || '').trim();
  }
  if (typeof val === 'object' && val.result !== undefined) {
    return String(val.result ?? '').trim();
  }
  if (val instanceof Date) {
    return val.toISOString().slice(0, 10);
  }
  return String(val).trim();
}

async function parseImdsAppGuideWorkbook(file) {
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

  // 1. Parse 'Applications' sheet into normalized 7-column rows
  const guideRows = [];
  const groupSet = new Set();
  const appPairSet = new Set();

  const wsApp = findSheet('Applications');
  if (wsApp && wsApp.rowCount >= 4) {
    const row2 = wsApp.getRow(2);
    const row3 = wsApp.getRow(3);
    const maxCol = wsApp.columnCount;

    // Build Material Group (row 2, carry-forward for merged cells) & Material Classification (row 3)
    const matGroups = {};
    const matClassifs = {};
    let lastMatGroup = '';
    const validCols = [];

    for (let c = 3; c <= maxCol; c++) {
      const gText = extractAgCellPlainText(row2.getCell(c)).replace(/\s+/g, ' ').trim();
      if (gText) lastMatGroup = gText;
      const cText = extractAgCellPlainText(row3.getCell(c)).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
      if (cText) {
        matGroups[c] = lastMatGroup;
        matClassifs[c] = cText;
        validCols.push(c);
      }
    }

    let currentGroup = '';
    let currentGroupDetail = '';

    for (let r = 4; r <= wsApp.rowCount; r++) {
      const rowObj = wsApp.getRow(r);
      const cellA = rowObj.getCell(1);
      const cellB = rowObj.getCell(2);
      const aText = extractAgCellPlainText(cellA);
      const bText = extractAgCellPlainText(cellB);

      if (!aText && !bText) continue;

      // Detect merged A:B substance group header row in ExcelJS
      const isMergedAB = Boolean(cellB.isMerged && cellB.master && cellB.master.address === cellA.address);
      const isGroupHeader = Boolean(aText && (isMergedAB || !bText));

      if (isGroupHeader) {
        const lines = aText.split(/\r?\n/).map(l => l.trim());
        currentGroup = lines[0] || aText;
        currentGroupDetail = lines.slice(1).join('\n').trim();
        if (currentGroup) groupSet.add(currentGroup);
        continue;
      }

      const appId = aText;
      const appText = bText;
      if (currentGroup || appId) appPairSet.add(`${currentGroup}||${appId}`);

      validCols.forEach(c => {
        const cond = extractAgCellPlainText(rowObj.getCell(c));
        if (cond) {
          guideRows.push([
            currentGroup,
            currentGroupDetail,
            appId,
            appText,
            matGroups[c] || '',
            matClassifs[c] || '',
            cond
          ]);
        }
      });
    }
  }

  // 2. Parse 'Modification Log' sheet (A~D cols with Indent 0/1/2, newest-first preserved)
  const changesRows = [];
  let latestRelease = '';
  const wsLog = findSheet('Modification Log');
  if (wsLog && wsLog.rowCount >= 2) {
    const scanCols = Math.min(wsLog.columnCount || 4, 4);
    for (let r = 2; r <= wsLog.rowCount; r++) {
      const rowObj = wsLog.getRow(r);
      let foundText = '';
      let foundIndent = 0;

      for (let c = 1; c <= scanCols; c++) {
        const cell = rowObj.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const txt = extractAgCellPlainText(cell);
        if (txt) {
          foundText = txt;
          foundIndent = Math.min(c - 1, 2);
          break;
        }
      }

      if (!foundText) continue;
      if (!latestRelease && foundIndent === 0 && isAppGuideDateHeader(foundText)) {
        latestRelease = foundText;
      }
      changesRows.push([String(foundIndent), foundText]);
    }
  }

  if (!latestRelease && changesRows.length > 0) {
    latestRelease = changesRows[0][1];
  }

  return {
    sourceFileName: file.name,
    latestRelease,
    summaryCounts: {
      groups: groupSet.size,
      applications: appPairSet.size,
      matrixRows: guideRows.length,
      changes: changesRows.length
    },
    guide: { headers: APP_GUIDE_SHEET_HEADERS, rows: guideRows },
    changes: { headers: ['Indent', 'Modification Log'], rows: changesRows }
  };
}

function openAppGuideUploadModal() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  resetAppGuideUploadModalState();
  const modal = document.getElementById('appGuideUploadModal');
  if (modal) modal.style.display = 'flex';
}

function closeAppGuideUploadModal() {
  if (appGuideIsUploading) return;
  const modal = document.getElementById('appGuideUploadModal');
  if (modal) modal.style.display = 'none';
  resetAppGuideUploadModalState();
}

function resetAppGuideUploadModalState() {
  appGuidePendingParsedPayload = null;
  const input = document.getElementById('appGuideExcelFileInput');
  if (input) input.value = '';

  const dz = document.getElementById('appGuideDropZone');
  if (dz) dz.classList.remove('is-dragover', 'has-file');

  const title = document.getElementById('appGuideDropZoneTitle');
  if (title) title.innerHTML = 'Drag &amp; drop <code>Substance_Application_*.xlsx</code> here';

  const sub = document.getElementById('appGuideDropZoneSub');
  if (sub) sub.textContent = 'or click to browse file from your computer';

  const summaryBox = document.getElementById('appGuideUploadSummaryBox');
  if (summaryBox) { summaryBox.style.display = 'none'; summaryBox.innerHTML = ''; }

  const statusBox = document.getElementById('appGuideUploadStatusBox');
  if (statusBox) { statusBox.style.display = 'none'; statusBox.textContent = ''; }

  const submitBtn = document.getElementById('btnAppGuideUploadSubmit');
  if (submitBtn) {
    submitBtn.style.display = 'none';
    submitBtn.disabled = false;
    submitBtn.textContent = 'Upload to DB';
  }
}

function setAppGuideUploadStatus(type, msg) {
  const box = document.getElementById('appGuideUploadStatusBox');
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

function handleAppGuideDragOver(event) {
  event.preventDefault();
  event.stopPropagation();
  if (appGuideIsUploading) return;
  document.getElementById('appGuideDropZone')?.classList.add('is-dragover');
}

function handleAppGuideDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('appGuideDropZone')?.classList.remove('is-dragover');
}

function handleAppGuideDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('appGuideDropZone')?.classList.remove('is-dragover');
  if (appGuideIsUploading) return;

  const file = event.dataTransfer?.files?.[0];
  if (file) processAppGuideSelectedFile(file);
}

function handleAppGuideExcelFileInput(event) {
  const file = event?.target?.files?.[0];
  if (file) processAppGuideSelectedFile(file);
}

async function processAppGuideSelectedFile(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    setAppGuideUploadStatus('error', 'Invalid file format. Please select an .xlsx Excel file.');
    return;
  }

  appGuidePendingParsedPayload = null;
  const submitBtn = document.getElementById('btnAppGuideUploadSubmit');
  const summaryBox = document.getElementById('appGuideUploadSummaryBox');
  if (submitBtn) submitBtn.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  const dz = document.getElementById('appGuideDropZone');
  const title = document.getElementById('appGuideDropZoneTitle');
  const sub = document.getElementById('appGuideDropZoneSub');
  if (dz) dz.classList.add('has-file');
  if (title) title.textContent = file.name;
  if (sub) sub.textContent = 'Drop another .xlsx file or click to replace';

  setAppGuideUploadStatus('info', 'Parsing Applications matrix and Modification Log...');

  try {
    const parsed = await parseImdsAppGuideWorkbook(file);
    const cnt = parsed.summaryCounts;

    if (!cnt.matrixRows) {
      setAppGuideUploadStatus('error', 'No valid Applications matrix data found in this workbook.');
      return;
    }

    appGuidePendingParsedPayload = parsed;
    setAppGuideUploadStatus('', '');

    if (summaryBox) {
      summaryBox.innerHTML = `
        <table class="ew-upload-summary-table">
          <thead>
            <tr>
              <th>Latest Release</th>
              <th>Groups</th>
              <th>Applications</th>
              <th>Matrix Rows</th>
              <th>Changes</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <td>${window.escapeHtml(parsed.latestRelease || '-')}</td>
              <td>${cnt.groups.toLocaleString()}</td>
              <td>${cnt.applications.toLocaleString()}</td>
              <td>${cnt.matrixRows.toLocaleString()}</td>
              <td>${cnt.changes.toLocaleString()}</td>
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
    console.error('processAppGuideSelectedFile Error:', err);
    setAppGuideUploadStatus('error', `Failed to parse Excel file: ${err.message}`);
  }
}

async function submitAppGuideParsedUpload() {
  if (!appGuidePendingParsedPayload || appGuideIsUploading) return;

  appGuideIsUploading = true;
  const submitBtn = document.getElementById('btnAppGuideUploadSubmit');
  const cancelBtn = document.getElementById('btnAppGuideUploadCancel');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Uploading...'; }
  if (cancelBtn) cancelBtn.disabled = true;

  setAppGuideUploadStatus('info', 'Writing parsed data and upload log to Supabase DB...');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const parsed = appGuidePendingParsedPayload;
    const { data: res, error } = await sb.rpc('upload_imds_app_guide', {
      p_source_file_name: parsed.sourceFileName,
      p_latest_release: parsed.latestRelease || '',
      p_summary: parsed.summaryCounts || {},
      p_guide_rows: parsed.guide.rows,
      p_changes_rows: parsed.changes.rows
    });
    if (error) throw error;

    if (res?.status === 'success') {
      const statePayload = {
        lastUpdated: res.lastUpdated || '',
        sourceFileName: res.sourceFileName || parsed.sourceFileName,
        latestRelease: res.latestRelease || parsed.latestRelease,
        guideRows: parsed.guide.rows,
        changesRows: parsed.changes.rows
      };
      await saveAppGuideToDB(statePayload);
      applyAppGuidePayloadToState(statePayload);

      appGuidePendingParsedPayload = null;
      if (submitBtn) submitBtn.style.display = 'none';
      setAppGuideUploadStatus('success', `DB updated and logged to ws_imds_upload_logs (${res.lastUpdated} KST).`);
    } else {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
      setAppGuideUploadStatus('error', `Upload failed: ${res?.message || 'Unknown server error'}`);
    }
  } catch (err) {
    console.error('submitAppGuideParsedUpload Error:', err);
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
    setAppGuideUploadStatus('error', `Upload error: ${err.message}`);
  } finally {
    appGuideIsUploading = false;
    if (cancelBtn) cancelBtn.disabled = false;
  }
}

// =========================================================================
// 7. GLOBAL WINDOW EXPORTS
// =========================================================================
window.initImdsAppGuideModule = initImdsAppGuideModule;
window.fetchAppGuideData = fetchAppGuideData;
window.clearAppGuideIndexedDB = clearAppGuideIndexedDB;
window.toggleAppGuideDropdown = toggleAppGuideDropdown;
window.selectAllAppGuideDropdown = selectAllAppGuideDropdown;
window.onAppGuideDropdownItemToggle = onAppGuideDropdownItemToggle;
window.onAppGuideTextFilter = onAppGuideTextFilter;
window.goToAppGuidePage = goToAppGuidePage;
window.changeAppGuidePageSize = changeAppGuidePageSize;
window.resetAppGuideFilters = resetAppGuideFilters;
window.openAppGuideGroupDetailModal = openAppGuideGroupDetailModal;
window.openAppGuidePahScopeModal = openAppGuidePahScopeModal;
window.closeAppGuideGroupDetailModal = closeAppGuideGroupDetailModal;
window.openAppGuideChangesModal = openAppGuideChangesModal;
window.closeAppGuideChangesModal = closeAppGuideChangesModal;
window.renderAppGuideChangesModalBody = renderAppGuideChangesModalBody;
window.openAppGuideUploadModal = openAppGuideUploadModal;
window.closeAppGuideUploadModal = closeAppGuideUploadModal;
window.handleAppGuideDragOver = handleAppGuideDragOver;
window.handleAppGuideDragLeave = handleAppGuideDragLeave;
window.handleAppGuideDrop = handleAppGuideDrop;
window.handleAppGuideExcelFileInput = handleAppGuideExcelFileInput;
window.submitAppGuideParsedUpload = submitAppGuideParsedUpload;