/* =========================================================================
   a2MDS WORKSPACE - IMDS CLASSIFICATION MODULE (REC001a + BPR Matrix)
   - Supabase Direct Read + IndexedDB Caching (Group column removed)
   - Independent Tables: ws_imds_classification + ws_imds_bpr_pts + ws_imds_bpr_matrix
   - Admin-Only Direct .xlsx Upload for REC001a & BPR Matrix separately
   - Cascading Multi-Select Filters with (blank) support
   ========================================================================= */

const CLS_DB_NAME = 'a2MDS_ImdsClassification_DB';

// Module States
let clsInitialized = false;
let clsLastUpdated = '';
let clsPtList = [];          // [{ code: 'PT 2', desc: '...' }, ...]
let clsRows = [];            // [id, classification, current, remarks, pt0, pt1, ...]
let clsBuiltSignature = '';

// Filter States (0=ID, 1=Classification, 2=Current, 4+=PT; index 3=Remarks)
let clsTextFilters = { 0: '', 1: '' };
let clsMultiFilters = {};
let clsFilterDebounceTimer = null;

// Admin Upload States
let clsUploadTarget = 'classification'; // 'classification' | 'bpr_matrix'
let clsPendingParsedPayload = null;
let clsIsUploading = false;

// Helpers
const clsTrim = v => (v === undefined || v === null ? '' : String(v).trim());

function formatClsRemarks(raw) {
  const s = clsTrim(raw);
  if (!s) return '';
  return s.split(/\r?\n/).map(line => line.trim()).filter(Boolean).join(' | ');
}

function splitClsPtDesc(rawDesc) {
  const s = clsTrim(rawDesc);
  if (!s) return { en: '', ko: '' };

  const blocks = s.split(/\r?\n\s*\r?\n/)
    .map(b => b.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join(' '))
    .filter(Boolean);

  if (blocks.length >= 2) {
    const koIdx = blocks.findIndex(b => /[가-힣]/.test(b));
    if (koIdx > 0) {
      return {
        en: blocks.slice(0, koIdx).join(' '),
        ko: blocks.slice(koIdx).join(' ')
      };
    }
  }

  const lines = s.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  const enLines = lines.filter(l => !/[가-힣]/.test(l));
  const koLines = lines.filter(l => /[가-힣]/.test(l));
  return {
    en: enLines.join(' '),
    ko: koLines.join(' ')
  };
}

function getClsDisplayOrder() {
  const order = [0, 1, 2];
  for (let i = 0; i < clsPtList.length; i++) {
    order.push(4 + i);
  }
  return order;
}

function isClsMultiCol(dataIdx) {
  return dataIdx === 2 || dataIdx >= 4;
}

function getClsColClass(dataIdx) {
  if (dataIdx === 0) return 'col-cls-id';
  if (dataIdx === 1) return 'col-cls-name';
  if (dataIdx === 2) return 'col-cls-current';
  return 'col-cls-pt';
}

// =========================================================================
// 1. INDEXEDDB CACHE OPERATIONS
// =========================================================================
const openClsDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(CLS_DB_NAME, 2);
    req.onupgradeneeded = e => {
      const db = e.target.result;
      if (db.objectStoreNames.contains('classification_data')) {
        db.deleteObjectStore('classification_data');
      }
      db.createObjectStore('classification_data', { keyPath: 'id' });
    };
    req.onsuccess = () => res(req.result);
    req.onerror = () => res(null);
  } catch (e) { res(null); }
});

async function saveClsToDB(payload) {
  try {
    const db = await openClsDB();
    if (!db) return;
    const tx = db.transaction('classification_data', 'readwrite');
    tx.objectStore('classification_data').clear();
    tx.objectStore('classification_data').put({ id: 'all_data', ...payload });
  } catch (e) {}
}

async function loadClsFromDB() {
  try {
    const db = await openClsDB();
    if (!db) return null;
    return new Promise(res => {
      const req = db.transaction('classification_data', 'readonly')
        .objectStore('classification_data')
        .get('all_data');
      req.onsuccess = () => res(req.result || null);
      req.onerror = () => res(null);
    });
  } catch (e) { return null; }
}

async function clearClsIndexedDB() {
  try {
    const db = await openClsDB();
    if (db) db.transaction('classification_data', 'readwrite').objectStore('classification_data').clear();
  } catch (e) {}
}

// =========================================================================
// 2. INITIALIZATION & SUPABASE SYNC
// =========================================================================
function updateClsAdminUI() {
  const btn = document.getElementById('btnClsAdminUpload');
  if (!btn) return;
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  btn.style.display = isAdmin ? 'inline-flex' : 'none';
}

async function initImdsClassificationModule() {
  updateClsAdminUI();

  if (!clsInitialized) {
    clsInitialized = true;
    const cached = await loadClsFromDB();
    if (cached && Array.isArray(cached.rows) && cached.rows.length) {
      applyClsPayloadToState(cached);
    } else {
      const tbody = document.getElementById('clsTableBody');
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="11" class="empty-state-row text-sm">Loading Classification data...</td></tr>';
      }
    }
    await fetchClassificationData(false);
  } else {
    updateClsAdminUI();
  }
}

function applyClsPayloadToState(payload) {
  clsLastUpdated = payload.lastUpdated || '';
  clsPtList = Array.isArray(payload.ptList) ? payload.ptList : [];
  clsRows = Array.isArray(payload.rows) ? payload.rows : [];

  const sig = clsPtList.map(p => `${p.code}::${p.desc}`).join('|');
  if (sig !== clsBuiltSignature || !document.querySelector('#clsTableHeadRow th')) {
    clsBuiltSignature = sig;
    buildClsTableShell();
  }

  renderClsTable();
}

async function fetchClassificationData(forceReload = false) {
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const { data: metaRows, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_key, meta_value')
      .in('meta_key', ['classification', 'bpr_matrix']);
    if (metaErr) throw metaErr;

    const metaMap = {};
    (metaRows || []).forEach(m => {
      metaMap[m.meta_key] = clsTrim(m.meta_value?.lastUpdated);
    });
    const combinedVersion = `${metaMap.classification || ''}|${metaMap.bpr_matrix || ''}`;

    if (!forceReload && clsLastUpdated && combinedVersion !== '|' && clsLastUpdated === combinedVersion && clsRows.length > 0) {
      return;
    }

    const [clsRes, ptsRes, matRes] = await Promise.all([
      sb.from('ws_imds_classification')
        .select('class_id, classification, current_status, remarks')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_bpr_pts')
        .select('pt_code, description')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true }),
      sb.from('ws_imds_bpr_matrix')
        .select('class_id, pt_map')
        .order('sort_order', { ascending: true })
        .order('id', { ascending: true })
    ]);

    if (clsRes.error) throw clsRes.error;
    if (ptsRes.error) throw ptsRes.error;
    if (matRes.error) throw matRes.error;

    const ptList = (ptsRes.data || []).map(p => ({
      code: clsTrim(p.pt_code),
      desc: clsTrim(p.description)
    }));

    const bprById = {};
    (matRes.data || []).forEach(m => {
      const idKey = clsTrim(m.class_id).toLowerCase();
      if (idKey) bprById[idKey] = m.pt_map || {};
    });

    const mergedRows = (clsRes.data || []).map(r => {
      const cid = clsTrim(r.class_id);
      const ptMap = bprById[cid.toLowerCase()] || {};
      const ptVals = ptList.map(pt => clsTrim(ptMap[pt.code]));
      return [
        cid,
        clsTrim(r.classification),
        clsTrim(r.current_status),
        clsTrim(r.remarks),
        ...ptVals
      ];
    });

    const payload = {
      lastUpdated: combinedVersion,
      ptList,
      rows: mergedRows
    };
    await saveClsToDB(payload);
    applyClsPayloadToState(payload);
  } catch (err) {
    console.error('fetchClassificationData Error:', err);
  }
}

// =========================================================================
// 3. TABLE SHELL & CASCADING MULTI-SELECT FILTERS
// =========================================================================
function buildClsTableShell() {
  const table = document.getElementById('clsDataTable');
  const headRow = document.getElementById('clsTableHeadRow');
  const filterRow = document.getElementById('clsTableFilterRow');
  if (!table || !headRow || !filterRow) return;

  clsTextFilters = { 0: '', 1: '' };
  clsMultiFilters = {};

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  const fixedTitles = {
    0: 'ID',
    1: 'Classification',
    2: 'Current'
  };

  const displayOrder = getClsDisplayOrder();

  displayOrder.forEach(dataIdx => {
    const cls = getClsColClass(dataIdx);
    colgroup.innerHTML += `<col class="${cls}">`;

    if (dataIdx >= 4) {
      const ptIdx = dataIdx - 4;
      const ptObj = clsPtList[ptIdx] || { code: '', desc: '' };
      headRow.innerHTML += `<th class="data-table-th ${cls}" data-pt-idx="${ptIdx}">${window.escapeHtml(ptObj.code)}</th>`;
    } else {
      const title = fixedTitles[dataIdx];
      headRow.innerHTML += `<th class="data-table-th ${cls}">${window.escapeHtml(title)}</th>`;
    }

    if (isClsMultiCol(dataIdx)) {
      clsMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="clsMsBtn_${dataIdx}" onclick="toggleClsDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="clsMsText_${dataIdx}">All</span>
              <span style="font-size:0.6rem; color:#64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="clsMsDropdown_${dataIdx}"></div>
          </div>
        </th>`;
    } else {
      const ph = dataIdx === 0 ? 'ID...' : 'Search...';
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="${ph}" oninput="onClsTextFilter(${dataIdx}, this.value)">
        </th>`;
    }
  });

  table.insertBefore(colgroup, table.firstChild);
  bindClsPtHeaderTooltip(headRow);
}

function bindClsPtHeaderTooltip(headRow) {
  if (!headRow || headRow.dataset.ptTooltipBound === '1') return;
  headRow.dataset.ptTooltipBound = '1';

  headRow.addEventListener('mouseover', e => {
    const th = e.target.closest('th[data-pt-idx]');
    if (!th) return;
    const ptIdx = parseInt(th.getAttribute('data-pt-idx'), 10);
    const ptObj = clsPtList[ptIdx];
    const tip = document.getElementById('globalLogTooltip');
    if (!tip || !ptObj) return;

    const { en, ko } = splitClsPtDesc(ptObj.desc);
    const titlePrefix = `${window.escapeHtml(ptObj.code)}${en ? `: ${window.escapeHtml(en)}` : ''}`;
    const koHtml = ko ? `<div class="cls-pt-tooltip-ko">${window.escapeHtml(ko)}</div>` : '';

    tip.innerHTML = `<div>${titlePrefix}</div>${koHtml}`;
    tip.classList.remove('pos-top');
    tip.classList.add('pos-bottom', 'cls-pt-tooltip-wrap');
    tip.style.display = 'block';

    const thRect = th.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const idealLeft = thRect.left + (thRect.width / 2) - (tipRect.width / 2);
    const clampedLeft = Math.max(12, Math.min(idealLeft, window.innerWidth - tipRect.width - 12));

    tip.style.left = `${clampedLeft}px`;
    tip.style.top = `${thRect.bottom + 6}px`;
    tip.style.opacity = '1';
  });

  headRow.addEventListener('mouseout', e => {
    const th = e.target.closest('th[data-pt-idx]');
    if (!th || (e.relatedTarget && th.contains(e.relatedTarget))) return;
    const tip = document.getElementById('globalLogTooltip');
    if (!tip) return;
    tip.style.opacity = '0';
    tip.style.display = 'none';
    tip.classList.remove('pos-bottom', 'cls-pt-tooltip-wrap');
  });
}

function rowMatchesClsFilters(row, excludeMultiIdx = -1) {
  if (clsTextFilters[0] && !clsTrim(row[0]).toLowerCase().includes(clsTextFilters[0])) {
    return false;
  }
  if (clsTextFilters[1]) {
    const combined = `${clsTrim(row[1])} ${clsTrim(row[3])}`.toLowerCase();
    if (!combined.includes(clsTextFilters[1])) return false;
  }

  for (const [idxStr, selectedSet] of Object.entries(clsMultiFilters)) {
    const colIdx = parseInt(idxStr, 10);
    if (colIdx === excludeMultiIdx || !selectedSet.size) continue;
    const val = clsTrim(row[colIdx]);
    if (!val) {
      if (!selectedSet.has('(blank)')) return false;
    } else if (!selectedSet.has(val)) {
      return false;
    }
  }
  return true;
}

function populateClsDropdown(colIdx) {
  const dd = document.getElementById(`clsMsDropdown_${colIdx}`);
  if (!dd) return;

  const available = clsRows.filter(row => rowMatchesClsFilters(row, colIdx));
  const uniqueSet = new Set();
  let hasEmpty = false;

  available.forEach(row => {
    const val = clsTrim(row[colIdx]);
    if (!val) hasEmpty = true;
    else uniqueSet.add(val);
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
  if (hasEmpty) unique.unshift('(blank)');

  const currentSet = clsMultiFilters[colIdx] || new Set();
  for (const v of currentSet) {
    if (v === '(blank)' && !hasEmpty) currentSet.delete(v);
    else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
  }

  const txt = document.getElementById(`clsMsText_${colIdx}`);
  if (txt) txt.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="clsChkAll_${colIdx}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllClsDropdown(${colIdx}, this)">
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
          <input type="checkbox" value="${safeAttr}" ${currentSet.has(val) ? 'checked' : ''} data-col="${colIdx}" data-val="${safeAttr}" onchange="onClsDropdownItemToggle(this)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleClsDropdown(colIdx) {
  const dd = document.getElementById(`clsMsDropdown_${colIdx}`);
  const btn = document.getElementById(`clsMsBtn_${colIdx}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateClsDropdown(colIdx);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 230))}px`;
    dd.classList.add('show');
  }
}

function selectAllClsDropdown(colIdx, chk) {
  clsMultiFilters[colIdx].clear();
  document.querySelectorAll(`#clsMsDropdown_${colIdx} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const txt = document.getElementById(`clsMsText_${colIdx}`);
  if (txt) txt.textContent = 'All';
  renderClsTable();
}

function onClsDropdownItemToggle(chk) {
  const colIdx = parseInt(chk.getAttribute('data-col'), 10);
  const val = chk.getAttribute('data-val');
  if (!clsMultiFilters[colIdx]) clsMultiFilters[colIdx] = new Set();
  chk.checked ? clsMultiFilters[colIdx].add(val) : clsMultiFilters[colIdx].delete(val);

  const cnt = clsMultiFilters[colIdx].size;
  const chkAll = document.getElementById(`clsChkAll_${colIdx}`);
  if (chkAll) chkAll.checked = !cnt;
  const txt = document.getElementById(`clsMsText_${colIdx}`);
  if (txt) txt.textContent = !cnt ? 'All' : `${cnt} selected`;

  renderClsTable();
}

function onClsTextFilter(colIdx, val) {
  clsTextFilters[colIdx] = val.toLowerCase().trim();
  clearTimeout(clsFilterDebounceTimer);
  clsFilterDebounceTimer = setTimeout(renderClsTable, 120);
}

function resetClsFilters() {
  document.querySelectorAll('#clsTableFilterRow .filter-input').forEach(i => { i.value = ''; });
  clsTextFilters = { 0: '', 1: '' };

  Object.keys(clsMultiFilters).forEach(idx => {
    clsMultiFilters[idx].clear();
    const txt = document.getElementById(`clsMsText_${idx}`);
    if (txt) txt.textContent = 'All';
    const chkAll = document.getElementById(`clsChkAll_${idx}`);
    if (chkAll) chkAll.checked = true;
    document.querySelectorAll(`#clsMsDropdown_${idx} input[type="checkbox"]`).forEach(c => {
      if (c !== chkAll) c.checked = false;
    });
  });

  renderClsTable();
}

// =========================================================================
// 4. TABLE RENDERER
// =========================================================================
function renderClsTable() {
  const tbody = document.getElementById('clsTableBody');
  const badge = document.getElementById('clsCountBadge');
  if (!tbody) return;

  const displayOrder = getClsDisplayOrder();
  const colCount = Math.max(displayOrder.length, 3);
  const filtered = clsRows.filter(row => rowMatchesClsFilters(row));

  if (badge) badge.textContent = `${filtered.length.toLocaleString()} / ${clsRows.length.toLocaleString()}`;

  if (!clsRows.length) {
    tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state-row text-sm">No Classification data found.</td></tr>`;
    return;
  }

  if (!filtered.length) {
    tbody.innerHTML = `<tr><td colspan="${colCount}" class="empty-state-row text-sm">No matching records found.</td></tr>`;
    return;
  }

  tbody.innerHTML = filtered.map(row => {
    const remarksText = formatClsRemarks(row[3]);

    return '<tr>' + displayOrder.map(dataIdx => {
      const cls = getClsColClass(dataIdx);
      const val = clsTrim(row[dataIdx]);

      // Classification (1): 명칭 + 하단 Remarks 회색 병기
      if (dataIdx === 1) {
        const nameHtml = window.escapeHtml(val);
        const remarksHtml = remarksText
          ? `<div class="cls-remarks-inline">* ${window.escapeHtml(remarksText)}</div>`
          : '';
        return `<td class="data-cell text-left font-normal ${cls}">${nameHtml}${remarksHtml}</td>`;
      }

      // ID (0), Current (2), PT 2~13 (4+): 가운데 정렬
      return `<td class="data-cell text-center font-normal ${cls}">${window.escapeHtml(val)}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

// =========================================================================
// 5. PT GUIDE MODAL (BPR Product-Type Descriptions)
// =========================================================================
function openClsPtGuideModal(focusCode = '') {
  const modal = document.getElementById('clsPtGuideModal');
  const body = document.getElementById('clsPtGuideModalBody');

  if (body) {
    if (!clsPtList.length) {
      body.innerHTML = '<div class="empty-state-row text-sm">No BPR Product-Type (PT) descriptions available.</div>';
    } else {
      const focusNorm = clsTrim(focusCode).toLowerCase();
      body.innerHTML = `
        <div class="drawer-matrix-table-wrap">
          <table class="drawer-matrix-table cls-pt-guide-table">
            <tbody>
              ${clsPtList.map(pt => {
                const isFocused = focusNorm && clsTrim(pt.code).toLowerCase() === focusNorm;
                const rowStyle = isFocused ? ' style="background:#f0fdf4;"' : '';
                const { en, ko } = splitClsPtDesc(pt.desc);
                const koHtml = ko ? `<div class="cls-pt-guide-ko">${window.escapeHtml(ko)}</div>` : '';
                return `<tr${rowStyle}>
                  <td class="cls-pt-guide-code">${window.escapeHtml(pt.code)}</td>
                  <td class="cls-pt-guide-desc"><div>${window.escapeHtml(en)}</div>${koHtml}</td>
                </tr>`;
              }).join('')}
            </tbody>
          </table>
        </div>`;
    }
  }

  if (modal) modal.style.display = 'flex';
}

function closeClsPtGuideModal() {
  const modal = document.getElementById('clsPtGuideModal');
  if (modal) modal.style.display = 'none';
}

// =========================================================================
// 6. ADMIN-ONLY EXCEL (.XLSX) UPLOAD FOR REC001a & BPR MATRIX SEPARATELY
// =========================================================================
function extractClsCellText(cell) {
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
  return String(val).trim();
}

function openClsUploadModal() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  selectClsUploadTarget('classification');
  const modal = document.getElementById('clsUploadModal');
  if (modal) modal.style.display = 'flex';
}

function closeClsUploadModal() {
  if (clsIsUploading) return;
  const modal = document.getElementById('clsUploadModal');
  if (modal) modal.style.display = 'none';
  resetClsUploadModalState();
}

function selectClsUploadTarget(target) {
  if (clsIsUploading) return;
  clsUploadTarget = target === 'bpr_matrix' ? 'bpr_matrix' : 'classification';
  document.getElementById('btnClsTargetRec001a')?.classList.toggle('active', clsUploadTarget === 'classification');
  document.getElementById('btnClsTargetBpr')?.classList.toggle('active', clsUploadTarget === 'bpr_matrix');
  resetClsUploadModalState();
}

function resetClsUploadModalState() {
  clsPendingParsedPayload = null;
  const input = document.getElementById('clsExcelFileInput');
  if (input) input.value = '';

  const dz = document.getElementById('clsDropZone');
  if (dz) dz.classList.remove('is-dragover', 'has-file');

  const title = document.getElementById('clsDropZoneTitle');
  if (title) {
    title.innerHTML = clsUploadTarget === 'bpr_matrix'
      ? 'Drag &amp; drop <code>BPR_Matrix.xlsx</code> here'
      : 'Drag &amp; drop <code>REC001a.xlsx</code> here';
  }

  const sub = document.getElementById('clsDropZoneSub');
  if (sub) sub.textContent = 'or click to browse file from your computer';

  const summaryBox = document.getElementById('clsUploadSummaryBox');
  if (summaryBox) { summaryBox.style.display = 'none'; summaryBox.innerHTML = ''; }

  const statusBox = document.getElementById('clsUploadStatusBox');
  if (statusBox) { statusBox.style.display = 'none'; statusBox.textContent = ''; }

  const submitBtn = document.getElementById('btnClsUploadSubmit');
  if (submitBtn) {
    submitBtn.style.display = 'none';
    submitBtn.disabled = false;
    submitBtn.textContent = 'Upload to DB';
  }
}

function setClsUploadStatus(type, msg) {
  const box = document.getElementById('clsUploadStatusBox');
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

function handleClsDragOver(event) {
  event.preventDefault();
  event.stopPropagation();
  if (clsIsUploading) return;
  document.getElementById('clsDropZone')?.classList.add('is-dragover');
}

function handleClsDragLeave(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('clsDropZone')?.classList.remove('is-dragover');
}

function handleClsDrop(event) {
  event.preventDefault();
  event.stopPropagation();
  document.getElementById('clsDropZone')?.classList.remove('is-dragover');
  if (clsIsUploading) return;

  const file = event.dataTransfer?.files?.[0];
  if (file) processClsSelectedFile(file);
}

function handleClsExcelFileInput(event) {
  const file = event?.target?.files?.[0];
  if (file) processClsSelectedFile(file);
}

async function parseRec001aWorkbook(file) {
  if (typeof window.ExcelJS === 'undefined') throw new Error('ExcelJS library is not loaded.');
  const buffer = await file.arrayBuffer();
  const workbook = new window.ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const ws = workbook.worksheets.find(s => s.name.toLowerCase().trim() === 'rec001a') || workbook.worksheets[0];
  if (!ws || ws.rowCount < 2) throw new Error('No valid REC001a worksheet found.');

  // Header column mapping (supports 4-col ID/Classification/Current/Remarks or legacy 5-col with Group)
  const hRow = ws.getRow(1);
  const hTexts = [];
  for (let c = 1; c <= Math.max(ws.columnCount, 5); c++) {
    hTexts.push(extractClsCellText(hRow.getCell(c)).toLowerCase());
  }

  let idCol = hTexts.findIndex(h => h === 'id') + 1;
  let clsCol = hTexts.findIndex(h => h.includes('classification')) + 1;
  let curCol = hTexts.findIndex(h => h.includes('current')) + 1;
  let remCol = hTexts.findIndex(h => h.includes('remark')) + 1;

  if (!idCol) idCol = 1;
  if (!clsCol) clsCol = 2;
  if (!curCol) curCol = 3;
  if (!remCol) remCol = 4;

  const rows = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const rowObj = ws.getRow(r);
    const cid = extractClsCellText(rowObj.getCell(idCol));
    const cname = extractClsCellText(rowObj.getCell(clsCol));
    if (!cid && !cname) continue;
    const cur = extractClsCellText(rowObj.getCell(curCol));
    const rem = extractClsCellText(rowObj.getCell(remCol));
    rows.push([cid, cname, cur, rem]);
  }

  return {
    target: 'classification',
    sourceFileName: file.name,
    rows
  };
}

async function parseBprMatrixWorkbook(file) {
  if (typeof window.ExcelJS === 'undefined') throw new Error('ExcelJS library is not loaded.');
  const buffer = await file.arrayBuffer();
  const workbook = new window.ExcelJS.Workbook();
  await workbook.xlsx.load(buffer);

  const ws = workbook.worksheets.find(s => s.name.toLowerCase().trim() === 'bpr matrix') || workbook.worksheets[0];
  if (!ws || ws.rowCount < 3 || ws.columnCount < 2) throw new Error('No valid BPR Matrix worksheet found.');

  const row1 = ws.getRow(1);
  const row2 = ws.getRow(2);
  const ptRows = [];
  const ptCols = [];

  for (let c = 2; c <= ws.columnCount; c++) {
    const code = extractClsCellText(row1.getCell(c));
    if (code) {
      const desc = extractClsCellText(row2.getCell(c));
      ptCols.push({ c, code });
      ptRows.push([code, desc]);
    }
  }

  const matrixRows = [];
  for (let r = 3; r <= ws.rowCount; r++) {
    const rowObj = ws.getRow(r);
    const rawLabel = extractClsCellText(rowObj.getCell(1));
    if (!rawLabel) continue;
    const m = rawLabel.match(/^([0-9][0-9a-z.]*)\b/i);
    if (!m) continue;

    const classId = m[1];
    const ptMap = {};
    ptCols.forEach(({ c, code }) => {
      const val = extractClsCellText(rowObj.getCell(c));
      if (val) ptMap[code] = val;
    });

    matrixRows.push([classId, ptMap]);
  }

  return {
    target: 'bpr_matrix',
    sourceFileName: file.name,
    ptRows,
    matrixRows
  };
}

async function processClsSelectedFile(file) {
  if (!file.name.toLowerCase().endsWith('.xlsx')) {
    setClsUploadStatus('error', 'Invalid file format. Please select an .xlsx Excel file.');
    return;
  }

  clsPendingParsedPayload = null;
  const submitBtn = document.getElementById('btnClsUploadSubmit');
  const summaryBox = document.getElementById('clsUploadSummaryBox');
  if (submitBtn) submitBtn.style.display = 'none';
  if (summaryBox) summaryBox.style.display = 'none';

  const dz = document.getElementById('clsDropZone');
  const title = document.getElementById('clsDropZoneTitle');
  const sub = document.getElementById('clsDropZoneSub');
  if (dz) dz.classList.add('has-file');
  if (title) title.textContent = file.name;
  if (sub) sub.textContent = 'Drop another .xlsx file or click to replace';

  setClsUploadStatus('info', 'Parsing Excel workbook...');

  try {
    if (clsUploadTarget === 'classification') {
      const parsed = await parseRec001aWorkbook(file);
      if (!parsed.rows.length) {
        setClsUploadStatus('error', 'No valid classification rows found in this file.');
        return;
      }
      clsPendingParsedPayload = parsed;
      setClsUploadStatus('', '');

      if (summaryBox) {
        summaryBox.innerHTML = `
          <table class="ew-upload-summary-table">
            <thead>
              <tr><th>Target Table</th><th>Classification Rows</th></tr>
            </thead>
            <tbody>
              <tr><td>ws_imds_classification (REC001a)</td><td>${parsed.rows.length.toLocaleString()}</td></tr>
            </tbody>
          </table>`;
        summaryBox.style.display = 'block';
      }
    } else {
      const parsed = await parseBprMatrixWorkbook(file);
      if (!parsed.ptRows.length || !parsed.matrixRows.length) {
        setClsUploadStatus('error', 'No valid BPR PT columns or matrix rows found in this file.');
        return;
      }
      clsPendingParsedPayload = parsed;
      setClsUploadStatus('', '');

      if (summaryBox) {
        summaryBox.innerHTML = `
          <table class="ew-upload-summary-table">
            <thead>
              <tr><th>Target Tables</th><th>BPR PTs</th><th>Mapped IDs</th></tr>
            </thead>
            <tbody>
              <tr>
                <td>ws_imds_bpr_pts &amp; ws_imds_bpr_matrix</td>
                <td>${parsed.ptRows.length.toLocaleString()}</td>
                <td>${parsed.matrixRows.length.toLocaleString()}</td>
              </tr>
            </tbody>
          </table>`;
        summaryBox.style.display = 'block';
      }
    }

    if (submitBtn) {
      submitBtn.textContent = 'Upload to DB';
      submitBtn.disabled = false;
      submitBtn.style.display = 'inline-flex';
    }
  } catch (err) {
    console.error('processClsSelectedFile Error:', err);
    setClsUploadStatus('error', `Failed to parse Excel file: ${err.message}`);
  }
}

async function submitClsParsedUpload() {
  if (!clsPendingParsedPayload || clsIsUploading) return;

  clsIsUploading = true;
  const submitBtn = document.getElementById('btnClsUploadSubmit');
  const cancelBtn = document.getElementById('btnClsUploadCancel');
  if (submitBtn) { submitBtn.disabled = true; submitBtn.textContent = 'Uploading...'; }
  if (cancelBtn) cancelBtn.disabled = true;

  setClsUploadStatus('info', 'Writing parsed data to Supabase DB...');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const parsed = clsPendingParsedPayload;
    let rpcRes;

    if (parsed.target === 'classification') {
      const { data, error } = await sb.rpc('upload_imds_classification', {
        p_source_file_name: parsed.sourceFileName,
        p_rows: parsed.rows
      });
      if (error) throw error;
      rpcRes = data;
    } else {
      const { data, error } = await sb.rpc('upload_imds_bpr_matrix', {
        p_source_file_name: parsed.sourceFileName,
        p_pt_rows: parsed.ptRows,
        p_matrix_rows: parsed.matrixRows
      });
      if (error) throw error;
      rpcRes = data;
    }

    if (rpcRes?.status === 'success') {
      await clearClsIndexedDB();
      await fetchClassificationData(true);

      clsPendingParsedPayload = null;
      if (submitBtn) submitBtn.style.display = 'none';
      setClsUploadStatus('success', `DB updated and logged to ws_imds_upload_logs (${rpcRes.lastUpdated} KST).`);
    } else {
      if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
      setClsUploadStatus('error', `Upload failed: ${rpcRes?.message || 'Unknown server error'}`);
    }
  } catch (err) {
    console.error('submitClsParsedUpload Error:', err);
    if (submitBtn) { submitBtn.disabled = false; submitBtn.textContent = 'Retry Upload'; }
    setClsUploadStatus('error', `Upload error: ${err.message}`);
  } finally {
    clsIsUploading = false;
    if (cancelBtn) cancelBtn.disabled = false;
  }
}

// =========================================================================
// 7. GLOBAL WINDOW EXPORTS
// =========================================================================
window.initImdsClassificationModule = initImdsClassificationModule;
window.fetchClassificationData = fetchClassificationData;
window.clearClsIndexedDB = clearClsIndexedDB;
window.toggleClsDropdown = toggleClsDropdown;
window.selectAllClsDropdown = selectAllClsDropdown;
window.onClsDropdownItemToggle = onClsDropdownItemToggle;
window.onClsTextFilter = onClsTextFilter;
window.resetClsFilters = resetClsFilters;
window.openClsPtGuideModal = openClsPtGuideModal;
window.closeClsPtGuideModal = closeClsPtGuideModal;
window.openClsUploadModal = openClsUploadModal;
window.closeClsUploadModal = closeClsUploadModal;
window.selectClsUploadTarget = selectClsUploadTarget;
window.handleClsDragOver = handleClsDragOver;
window.handleClsDragLeave = handleClsDragLeave;
window.handleClsDrop = handleClsDrop;
window.handleClsExcelFileInput = handleClsExcelFileInput;
window.submitClsParsedUpload = submitClsParsedUpload;