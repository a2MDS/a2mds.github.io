/* =========================================================================
   a2MDS WORKSPACE - IMDS APPLICATION GUIDE MODULE
   - Applications Matrix (Normalized 7-col DB, 5-col Full-Text UI + PAHs Detail)
   - Release Log Modal (Modification Log with A/B/C Indent Hierarchy, Newest-First)
   - Admin-Only Direct .xlsx Upload via ExcelJS (Plain Text Preservation)
   ========================================================================= */
const appGuideIdb = createIdbStore('a2MDS_ImdsAppGuide_DB', 1, 'guide_data');

const APP_GUIDE_SHEET_HEADERS = [
  'Substance Group', 'Group Detail', 'App ID', 'Application',
  'Mat. Group', 'Mat. Classification', 'Condition'
];
const APP_GUIDE_DISPLAY_ORDER = [2, 3, 5, 6, 0];
const APP_GUIDE_COL_CLASSES = ['col-ag-group', '', 'col-ag-id', 'col-ag-app', '', 'col-ag-matcls', 'col-ag-cond'];
const APP_GUIDE_MULTI_COLS = new Set([0, 5, 6]);

// Module States (appGuideCurrentPage kept global for inline onclick)
let appGuideInitialized = false;
let appGuideLastUpdated = '';
let appGuideSourceFileName = '';
let appGuideLatestRelease = '';
let appGuideRows = [];
let appGuideChangesRows = [];

let appGuideTextFilters = Array(7).fill('');
let appGuideMultiFilters = {};
let appGuideFilteredIndices = [];
let appGuideCurrentPage = 1;
let appGuidePageSize = 50;
let appGuideFilterDebounceTimer = null;

let appGuidePendingParsedPayload = null;
let appGuideIsUploading = false;

// =========================================================================
// 1. HELPERS & INITIALIZATION
// =========================================================================
function formatAgMatClassif(raw) {
  const s = trimVal(raw);
  if (!s) return '';
  const m = s.match(/^(.+?)\s+(\d+\.\d+(?:[a-z0-9\/\.\s]*))$/i);
  if (m) return `${m[2].replace(/\s*\/\s*/g, '/').trim()} ${m[1].trim()}`;
  return s;
}

const getAgDisplayCellVal = (row, colIdx) => (colIdx === 5 ? formatAgMatClassif(row[colIdx]) : trimVal(row[colIdx]));
const clearAppGuideIndexedDB = () => appGuideIdb.clear();

function updateAppGuideAdminUI() {
  const btn = document.getElementById('btnAppGuideAdminUpload');
  if (btn) btn.style.display = (typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) ? 'inline-flex' : 'none';
}

function isAppGuideDateHeader(text) {
  const s = trimVal(text);
  if (!s || s.endsWith('.')) return false;
  return /^(Jan(?:uary)?|Feb(?:ruary)?|Mar(?:ch)?|Apr(?:il)?|May|Jun(?:e)?|Jul(?:y)?|Aug(?:ust)?|Sep(?:t|tember)?|Oct(?:ober)?|Nov(?:ember)?|Dec(?:ember)?)\.?\s+\d{1,2}(?:st|nd|rd|th)?,\s+\d{4}(?:\s*\([^)]+\))?$/i.test(s);
}

function buildAppGuideChangesBlocks() {
  const blocks = [];
  let current = null;
  appGuideChangesRows.forEach(r => {
    const indent = parseInt(r[0], 10) || 0;
    const text = trimVal(r[1]);
    if (!text) return;
    if (indent === 0 && isAppGuideDateHeader(text)) {
      current = { header: text, lines: [] };
      blocks.push(current);
    } else {
      if (!current) { current = { header: '', lines: [] }; blocks.push(current); }
      current.lines.push({ indent, text });
    }
  });
  return blocks;
}

function updateAppGuideMetaBadge() {
  const badge = document.getElementById('appGuideLatestBadge');
  if (!badge) return;
  const latest = trimVal(appGuideLatestRelease) || buildAppGuideChangesBlocks().find(b => b.header)?.header || '';
  if (latest) {
    badge.textContent = `Latest: ${latest}`;
    badge.title = appGuideLastUpdated ? `Synced: ${appGuideLastUpdated} KST` : '';
  } else {
    badge.textContent = appGuideLastUpdated ? `Synced: ${appGuideLastUpdated} KST` : 'No DB uploaded yet';
    badge.title = '';
  }
}

async function initImdsAppGuideModule() {
  updateAppGuideAdminUI();
  if (!appGuideInitialized) {
    appGuideInitialized = true;
    buildAppGuideTableShell();
    const cached = await appGuideIdb.load();
    if (cached?.guideRows?.length) applyAppGuidePayloadToState(cached);
    await fetchAppGuideData(false);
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
    const serverLastUpdated = trimVal(metaVal.lastUpdated);
    const serverSourceFile = trimVal(metaVal.sourceFileName);
    const serverLatestRelease = trimVal(metaVal.latestRelease);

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

    const payload = {
      lastUpdated: serverLastUpdated,
      sourceFileName: serverSourceFile,
      latestRelease: serverLatestRelease,
      guideRows: (guideRes.data || []).map(r => [
        trimVal(r.substance_group), trimVal(r.group_detail), trimVal(r.app_id),
        trimVal(r.application), trimVal(r.mat_group), trimVal(r.mat_classification), trimVal(r.condition)
      ]),
      changesRows: (changesRes.data || []).map(r => [String(r.indent ?? 0), trimVal(r.log_text)])
    };
    await appGuideIdb.save(payload);
    applyAppGuidePayloadToState(payload);
  } catch (err) {
    console.error('fetchAppGuideData Error:', err);
  }
}

// =========================================================================
// 2. TABLE SHELL, CASCADING MULTISELECT & PAGINATION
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
    const title = APP_GUIDE_SHEET_HEADERS[dataIdx];
    const cls = APP_GUIDE_COL_CLASSES[dataIdx] || '';
    colgroup.innerHTML += `<col class="${cls}">`;
    headRow.innerHTML += `<th class="data-table-th ${cls}" title="${escapeHtmlAttr(title)}">${escapeHtml(title)}</th>`;

    if (APP_GUIDE_MULTI_COLS.has(dataIdx)) {
      appGuideMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="agMsBtn_${dataIdx}" onclick="toggleAppGuideDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="agMsText_${dataIdx}">All</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="agMsDropdown_${dataIdx}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="${dataIdx === 2 ? 'ID...' : 'Search...'}" oninput="onAppGuideTextFilter(${dataIdx}, this.value)">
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
      if (!val ? !selectedSet.has('(blank)') : !selectedSet.has(val)) return false;
    }
    return true;
  });
}

function toggleAppGuideDropdown(colIdx) {
  WsDropdown.toggle(`agMsDropdown_${colIdx}`, `agMsBtn_${colIdx}`, dd => {
    if (!appGuideMultiFilters[colIdx]) appGuideMultiFilters[colIdx] = new Set();
    const currentSet = appGuideMultiFilters[colIdx];
    const uniqueSet = new Set();
    let hasBlank = false;

    getAppGuideAvailableRows(colIdx).forEach(row => {
      const val = getAgDisplayCellVal(row, colIdx);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`agMsText_${colIdx}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `agChkAll_${colIdx}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`agMsText_${colIdx}`, currentSet, `agChkAll_${colIdx}`);
        appGuideCurrentPage = 1;
        filterAppGuideRows();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`agMsText_${colIdx}`, currentSet, `agChkAll_${colIdx}`);
        appGuideCurrentPage = 1;
        filterAppGuideRows();
      }
    });
  });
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
      if (!val ? !selectedSet.has('(blank)') : !selectedSet.has(val)) return;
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
      const groupDetail = trimVal(row[1]);

      html += '<tr>' + APP_GUIDE_DISPLAY_ORDER.map(dataIdx => {
        const cls = APP_GUIDE_COL_CLASSES[dataIdx] || '';
        const val = getAgDisplayCellVal(row, dataIdx);

        if (dataIdx === 0 && groupDetail) {
          return `<td class="data-cell text-left ${cls}" title="${escapeHtmlAttr(`${val}\n\n${groupDetail}`)}"><span class="ag-group-detail-trigger" onclick="openAppGuideGroupDetailModal(${realIdx})">${escapeHtml(val)}</span></td>`;
        }
        const alignCls = (dataIdx === 2 || dataIdx === 6) ? 'text-center' : 'text-left';
        return `<td class="data-cell ${alignCls} ${cls}">${escapeHtml(val)}</td>`;
      }).join('') + '</tr>';
    }
    tbody.innerHTML = html;
  }

  const badge = document.getElementById('appGuideCountBadge');
  if (badge) badge.textContent = `${total.toLocaleString()} / ${appGuideRows.length.toLocaleString()}`;
  syncPaginationUI({ infoId: 'appGuidePageInfoDisplay', prevId: 'btnAppGuidePrevPage', nextId: 'btnAppGuideNextPage', page: appGuideCurrentPage, totalPages });
}

const goToAppGuidePage = p => { appGuideCurrentPage = p; renderAppGuidePage(); };
const changeAppGuidePageSize = s => { appGuidePageSize = parseInt(s, 10) || 50; appGuideCurrentPage = 1; renderAppGuidePage(); };

function resetAppGuideFilters() {
  document.querySelectorAll('#appGuideFilterRow .filter-input').forEach(i => { i.value = ''; });
  appGuideTextFilters = Array(APP_GUIDE_SHEET_HEADERS.length).fill('');
  Object.keys(appGuideMultiFilters).forEach(idx => {
    appGuideMultiFilters[idx].clear();
    WsDropdown.syncLabel(`agMsText_${idx}`, appGuideMultiFilters[idx], `agChkAll_${idx}`);
  });
  appGuideCurrentPage = 1;
  filterAppGuideRows();
}

// =========================================================================
// 3. GROUP DETAIL & RELEASE LOG MODALS
// =========================================================================
function openAppGuideGroupDetailModal(realIdx) {
  const row = appGuideRows[realIdx];
  if (!row) return;
  document.getElementById('appGuideGroupDetailTitle').textContent = `📋 ${trimVal(row[0])}`;
  document.getElementById('appGuideGroupDetailBody').textContent = trimVal(row[1]) || 'No additional substance details.';
  document.getElementById('appGuideGroupDetailModal')?.style.setProperty('display', 'flex');
}

function openAppGuidePahScopeModal() {
  const seen = new Set(), sections = [];
  appGuideRows.forEach(r => {
    const grp = trimVal(r[0]), detail = trimVal(r[1]);
    if (grp && detail && !seen.has(grp)) { seen.add(grp); sections.push(`[${grp}]\n${detail}`); }
  });
  document.getElementById('appGuideGroupDetailTitle').textContent = '🧪 PAH Substance Scope';
  document.getElementById('appGuideGroupDetailBody').textContent = sections.length
    ? sections.join('\n\n----------------------------------------\n\n')
    : 'No PAH substance scope data available.';
  document.getElementById('appGuideGroupDetailModal')?.style.setProperty('display', 'flex');
}

const closeAppGuideGroupDetailModal = () => document.getElementById('appGuideGroupDetailModal')?.style.setProperty('display', 'none');

function openAppGuideChangesModal() {
  const blocks = buildAppGuideChangesBlocks();
  const badge = document.getElementById('appGuideChangesSourceBadge');
  if (badge) badge.textContent = `${blocks.length} releases`;
  const input = document.getElementById('appGuideChangesSearchInput');
  if (input) input.value = '';
  renderAppGuideChangesModalBody('');
  document.getElementById('appGuideChangesModal')?.style.setProperty('display', 'flex');
}

const closeAppGuideChangesModal = () => document.getElementById('appGuideChangesModal')?.style.setProperty('display', 'none');

function renderAppGuideChangesModalBody(keyword = '') {
  const body = document.getElementById('appGuideChangesModalBody');
  if (!body) return;

  const blocks = buildAppGuideChangesBlocks();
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
      if (matched.length) filteredBlocks.push({ header: block.header, lines: matched });
    }
  });

  if (!filteredBlocks.length) {
    body.innerHTML = '<div class="empty-state-row text-sm">No matching log entries found.</div>';
    return;
  }

  body.innerHTML = filteredBlocks.map(block => {
    const headerHtml = block.header ? `<div class="ew-log-date">${escapeHtml(block.header)}</div>` : '';
    const linesHtml = block.lines.map(l => {
      const indentCls = l.indent === 1 ? 'ag-log-indent-1' : (l.indent >= 2 ? 'ag-log-indent-2' : '');
      return `<div class="ew-log-line ${indentCls}">${escapeHtml(l.text)}</div>`;
    }).join('');
    return `<div class="ew-log-block">${headerHtml}${linesHtml}</div>`;
  }).join('');
}

// =========================================================================
// 4. ADMIN-ONLY EXCEL (.XLSX) PARSER & UPLOADER (ExcelJS)
// =========================================================================
function extractAgCellPlainText(cell) {
  const val = cell?.value;
  if (val === null || val === undefined) return '';
  if (typeof val === 'object' && Array.isArray(val.richText)) return val.richText.map(rt => String(rt.text || '')).join('').trim();
  if (typeof val === 'object' && val.text !== undefined) return String(val.text || '').trim();
  if (typeof val === 'object' && val.result !== undefined) return String(val.result ?? '').trim();
  if (val instanceof Date) return val.toISOString().slice(0, 10);
  return String(val).trim();
}

async function parseImdsAppGuideWorkbook(file) {
  if (typeof window.ExcelJS === 'undefined') throw new Error('ExcelJS library is not loaded.');

  const workbook = new window.ExcelJS.Workbook();
  await workbook.xlsx.load(await file.arrayBuffer());
  const findSheet = targetName => workbook.worksheets.find(ws => ws.name.toLowerCase().trim() === targetName.toLowerCase().trim()) || null;

  const guideRows = [], groupSet = new Set(), appPairSet = new Set();
  const wsApp = findSheet('Applications');
  if (wsApp && wsApp.rowCount >= 4) {
    const row2 = wsApp.getRow(2), row3 = wsApp.getRow(3);
    const matGroups = {}, matClassifs = {}, validCols = [];
    let lastMatGroup = '';

    for (let c = 3; c <= wsApp.columnCount; c++) {
      const gText = extractAgCellPlainText(row2.getCell(c)).replace(/\s+/g, ' ').trim();
      if (gText) lastMatGroup = gText;
      const cText = extractAgCellPlainText(row3.getCell(c)).replace(/\r?\n/g, ' ').replace(/\s+/g, ' ').trim();
      if (cText) { matGroups[c] = lastMatGroup; matClassifs[c] = cText; validCols.push(c); }
    }

    let currentGroup = '', currentGroupDetail = '';
    for (let r = 4; r <= wsApp.rowCount; r++) {
      const rowObj = wsApp.getRow(r);
      const cellA = rowObj.getCell(1), cellB = rowObj.getCell(2);
      const aText = extractAgCellPlainText(cellA), bText = extractAgCellPlainText(cellB);
      if (!aText && !bText) continue;

      const isMergedAB = Boolean(cellB.isMerged && cellB.master && cellB.master.address === cellA.address);
      if (aText && (isMergedAB || !bText)) {
        const lines = aText.split(/\r?\n/).map(l => l.trim());
        currentGroup = lines[0] || aText;
        currentGroupDetail = lines.slice(1).join('\n').trim();
        if (currentGroup) groupSet.add(currentGroup);
        continue;
      }

      if (currentGroup || aText) appPairSet.add(`${currentGroup}||${aText}`);
      validCols.forEach(c => {
        const cond = extractAgCellPlainText(rowObj.getCell(c));
        if (cond) guideRows.push([currentGroup, currentGroupDetail, aText, bText, matGroups[c] || '', matClassifs[c] || '', cond]);
      });
    }
  }

  const changesRows = [];
  let latestRelease = '';
  const wsLog = findSheet('Modification Log');
  if (wsLog && wsLog.rowCount >= 2) {
    const scanCols = Math.min(wsLog.columnCount || 4, 4);
    for (let r = 2; r <= wsLog.rowCount; r++) {
      const rowObj = wsLog.getRow(r);
      let foundText = '', foundIndent = 0;
      for (let c = 1; c <= scanCols; c++) {
        const cell = rowObj.getCell(c);
        if (cell.isMerged && cell.master && cell.master.address !== cell.address) continue;
        const txt = extractAgCellPlainText(cell);
        if (txt) { foundText = txt; foundIndent = Math.min(c - 1, 2); break; }
      }
      if (!foundText) continue;
      if (!latestRelease && foundIndent === 0 && isAppGuideDateHeader(foundText)) latestRelease = foundText;
      changesRows.push([String(foundIndent), foundText]);
    }
  }
  if (!latestRelease && changesRows.length > 0) latestRelease = changesRows[0][1];

  return {
    sourceFileName: file.name,
    latestRelease,
    summaryCounts: { groups: groupSet.size, applications: appPairSet.size, matrixRows: guideRows.length, changes: changesRows.length },
    guide: { headers: APP_GUIDE_SHEET_HEADERS, rows: guideRows },
    changes: { headers: ['Indent', 'Modification Log'], rows: changesRows }
  };
}

function openAppGuideUploadModal() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  resetAppGuideUploadModalState();
  document.getElementById('appGuideUploadModal')?.style.setProperty('display', 'flex');
}

function closeAppGuideUploadModal() {
  if (appGuideIsUploading) return;
  document.getElementById('appGuideUploadModal')?.style.setProperty('display', 'none');
  resetAppGuideUploadModalState();
}

function resetAppGuideUploadModalState() {
  appGuidePendingParsedPayload = null;
  const input = document.getElementById('appGuideExcelFileInput'); if (input) input.value = '';
  document.getElementById('appGuideDropZone')?.classList.remove('is-dragover', 'has-file');
  document.getElementById('appGuideDropZoneTitle').innerHTML = 'Drag &amp; drop <code>Substance_Application_*.xlsx</code> here';
  document.getElementById('appGuideDropZoneSub').textContent = 'or click to browse file from your computer';
  ['appGuideUploadSummaryBox', 'appGuideUploadStatusBox'].forEach(id => {
    const el = document.getElementById(id); if (el) { el.style.display = 'none'; el.innerHTML = ''; }
  });
  const submitBtn = document.getElementById('btnAppGuideUploadSubmit');
  if (submitBtn) { submitBtn.style.display = 'none'; submitBtn.disabled = false; submitBtn.textContent = 'Upload to DB'; }
}

function setAppGuideUploadStatus(type, msg) {
  const box = document.getElementById('appGuideUploadStatusBox');
  if (!box) return;
  if (!msg) { box.style.display = 'none'; box.textContent = ''; return; }
  box.className = `ew-upload-status is-${type}`;
  box.textContent = msg;
  box.style.display = 'block';
}

const handleAppGuideDragOver = e => { e.preventDefault(); e.stopPropagation(); if (!appGuideIsUploading) document.getElementById('appGuideDropZone')?.classList.add('is-dragover'); };
const handleAppGuideDragLeave = e => { e.preventDefault(); e.stopPropagation(); document.getElementById('appGuideDropZone')?.classList.remove('is-dragover'); };
const handleAppGuideDrop = e => {
  e.preventDefault(); e.stopPropagation();
  document.getElementById('appGuideDropZone')?.classList.remove('is-dragover');
  if (!appGuideIsUploading && e.dataTransfer?.files?.[0]) processAppGuideSelectedFile(e.dataTransfer.files[0]);
};
const handleAppGuideExcelFileInput = e => { if (e?.target?.files?.[0]) processAppGuideSelectedFile(e.target.files[0]); };

async function processAppGuideSelectedFile(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) return setAppGuideUploadStatus('error', 'Invalid file format. Please select an .xlsx Excel file.');

  appGuidePendingParsedPayload = null;
  const submitBtn = document.getElementById('btnAppGuideUploadSubmit');
  const summaryBox = document.getElementById('appGuideUploadSummaryBox');
  if (submitBtn) submitBtn.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  document.getElementById('appGuideDropZone')?.classList.add('has-file');
  document.getElementById('appGuideDropZoneTitle').textContent = file.name;
  document.getElementById('appGuideDropZoneSub').textContent = 'Drop another .xlsx file or click to replace';
  setAppGuideUploadStatus('info', 'Parsing Applications matrix and Modification Log...');

  try {
    const parsed = await parseImdsAppGuideWorkbook(file);
    const cnt = parsed.summaryCounts;
    if (!cnt.matrixRows) return setAppGuideUploadStatus('error', 'No valid Applications matrix data found in this workbook.');

    appGuidePendingParsedPayload = parsed;
    setAppGuideUploadStatus('', '');

    if (summaryBox) {
      summaryBox.innerHTML = `
        <table class="ew-upload-summary-table">
          <thead><tr><th>Latest Release</th><th>Groups</th><th>Applications</th><th>Matrix Rows</th><th>Changes</th></tr></thead>
          <tbody><tr><td>${escapeHtml(parsed.latestRelease || '-')}</td><td>${cnt.groups.toLocaleString()}</td><td>${cnt.applications.toLocaleString()}</td><td>${cnt.matrixRows.toLocaleString()}</td><td>${cnt.changes.toLocaleString()}</td></tr></tbody>
        </table>`;
      summaryBox.style.display = 'block';
    }
    if (submitBtn) { submitBtn.textContent = 'Upload to DB'; submitBtn.disabled = false; submitBtn.style.display = 'inline-flex'; }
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
      await appGuideIdb.save(statePayload);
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

Object.assign(window, {
  initImdsAppGuideModule,
  fetchAppGuideData,
  clearAppGuideIndexedDB,
  toggleAppGuideDropdown,
  onAppGuideTextFilter,
  goToAppGuidePage,
  changeAppGuidePageSize,
  resetAppGuideFilters,
  openAppGuideGroupDetailModal,
  openAppGuidePahScopeModal,
  closeAppGuideGroupDetailModal,
  openAppGuideChangesModal,
  closeAppGuideChangesModal,
  renderAppGuideChangesModalBody,
  openAppGuideUploadModal,
  closeAppGuideUploadModal,
  handleAppGuideDragOver,
  handleAppGuideDragLeave,
  handleAppGuideDrop,
  handleAppGuideExcelFileInput,
  submitAppGuideParsedUpload
});