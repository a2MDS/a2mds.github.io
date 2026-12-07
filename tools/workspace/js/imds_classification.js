/* =========================================================================
   a2MDS WORKSPACE - IMDS CLASSIFICATION MODULE (REC001a + BPR Matrix)
   - Supabase Direct Read + IndexedDB Caching
   - Independent Tables: ws_imds_classification + ws_imds_bpr_pts + ws_imds_bpr_matrix
   - Admin-Only Web Modal Add / Edit / Delete (auto class_id sorting & meta sync)
   - Admin-Only Full Excel (.xlsx) Export (2 Sheets: Classification & BPR, BPR PT Guide)
   - Cascading Multi-Select Filters with (blank) support
   ========================================================================= */

const CLS_DB_NAME = 'a2MDS_ImdsClassification_DB';
const CLS_DB_VERSION = 4;

// Module States
let clsInitialized = false;
let clsLastUpdated = '';
let clsPtList = [];          // [{ code: 'PT 2', desc: '...' }, ...]
// Row structure: [0: class_id, 1: classification, 2: definition, 3: example, 4: current_status, 5: remarks, 6+: pt0, pt1, ...]
let clsRows = [];
let clsBuiltSignature = '';
let clsIsSaving = false;

// Filter States (0=ID, 1=Classification, 2=Definition, 3=Example, 4=Current, 6+=PT)
let clsTextFilters = { 0: '', 1: '', 2: '', 3: '' };
let clsMultiFilters = {};
let clsFilterDebounceTimer = null;

// Helpers
const clsTrim = v => (v === undefined || v === null ? '' : String(v).trim());

function getClsNowKstString() {
  const now = new Date();
  const kst = new Date(now.getTime() + 9 * 60 * 60 * 1000);
  return kst.toISOString().replace('T', ' ').slice(0, 19);
}

function compareClsId(a, b) {
  const segsA = clsTrim(a).split('.');
  const segsB = clsTrim(b).split('.');
  const len = Math.max(segsA.length, segsB.length);

  for (let i = 0; i < len; i++) {
    if (i >= segsA.length) return -1;
    if (i >= segsB.length) return 1;

    const sA = segsA[i];
    const sB = segsB[i];
    if (sA === sB) continue;

    const isNumA = /^\d+$/.test(sA);
    const isNumB = /^\d+$/.test(sB);
    if (isNumA && isNumB) {
      const diff = Number(sA) - Number(sB);
      if (diff !== 0) return diff;
    } else {
      const cmp = sA.localeCompare(sB, undefined, { numeric: true, sensitivity: 'base' });
      if (cmp !== 0) return cmp;
    }
  }
  return 0;
}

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
  const order = [0, 1, 2, 3, 4];
  for (let i = 0; i < clsPtList.length; i++) {
    order.push(6 + i);
  }
  return order;
}

function isClsMultiCol(dataIdx) {
  return dataIdx === 4 || dataIdx >= 6;
}

function getClsColClass(dataIdx) {
  if (dataIdx === 0) return 'col-cls-id';
  if (dataIdx === 1) return 'col-cls-name';
  if (dataIdx === 2) return 'col-cls-def';
  if (dataIdx === 3) return 'col-cls-ex';
  if (dataIdx === 4) return 'col-cls-current';
  return 'col-cls-pt';
}

// =========================================================================
// 1. INDEXEDDB CACHE OPERATIONS
// =========================================================================
const openClsDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(CLS_DB_NAME, CLS_DB_VERSION);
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
  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  const addBtn = document.getElementById('btnClsAdminAdd');
  const dlBtn = document.getElementById('btnClsAdminDownload');
  if (addBtn) addBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  if (dlBtn) dlBtn.style.display = isAdmin ? 'inline-flex' : 'none';
  if (clsRows.length) renderClsTable();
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
        tbody.innerHTML = '<tr><td colspan="13" class="empty-state-row text-sm">Loading Classification data...</td></tr>';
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
        .select('class_id, classification, definition, example, current_status, remarks, sort_order')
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

    const sortedCls = [...(clsRes.data || [])].sort((a, b) => compareClsId(a.class_id, b.class_id));

    const mergedRows = sortedCls.map(r => {
      const cid = clsTrim(r.class_id);
      const ptMap = bprById[cid.toLowerCase()] || {};
      const ptVals = ptList.map(pt => clsTrim(ptMap[pt.code]));
      return [
        cid,
        clsTrim(r.classification),
        clsTrim(r.definition),
        clsTrim(r.example),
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

  clsTextFilters = { 0: '', 1: '', 2: '', 3: '' };
  clsMultiFilters = {};

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  const fixedTitles = {
    0: 'ID',
    1: 'Classification',
    2: 'Definition',
    3: 'Example',
    4: 'Current'
  };

  const displayOrder = getClsDisplayOrder();

  displayOrder.forEach(dataIdx => {
    const cls = getClsColClass(dataIdx);
    colgroup.innerHTML += `<col class="${cls}">`;

    if (dataIdx >= 6) {
      const ptIdx = dataIdx - 6;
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
    const combined = `${clsTrim(row[1])} ${clsTrim(row[5])}`.toLowerCase();
    if (!combined.includes(clsTextFilters[1])) return false;
  }
  if (clsTextFilters[2] && !clsTrim(row[2]).toLowerCase().includes(clsTextFilters[2])) {
    return false;
  }
  if (clsTextFilters[3] && !clsTrim(row[3]).toLowerCase().includes(clsTextFilters[3])) {
    return false;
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
  clsTextFilters = { 0: '', 1: '', 2: '', 3: '' };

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

  const isAdmin = typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin();
  const displayOrder = getClsDisplayOrder();
  const colCount = Math.max(displayOrder.length, 5);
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
    const cid = clsTrim(row[0]);
    const remarksText = formatClsRemarks(row[5]);

    return '<tr>' + displayOrder.map(dataIdx => {
      const cls = getClsColClass(dataIdx);
      const val = clsTrim(row[dataIdx]);

      // Classification (1): 명칭 + 하단 Remarks 회색 병기 + Admin 전용 Edit 버튼
      if (dataIdx === 1) {
        const nameHtml = `<div>${window.escapeHtml(val)}</div>`;
        const remarksHtml = remarksText
          ? `<div class="cls-remarks-inline">* ${window.escapeHtml(remarksText)}</div>`
          : '';
        const editBtnHtml = isAdmin
          ? `<div class="cls-edit-inline-wrap"><button type="button" class="btn-cls-inline-edit" onclick="openClsEditModal('${window.escapeHtmlAttr(cid)}')">✏️ Edit</button></div>`
          : '';
        return `<td class="data-cell text-left font-normal ${cls}">${nameHtml}${remarksHtml}${editBtnHtml}</td>`;
      }

      // Definition (2), Example (3): 좌측 정렬 & 줄바꿈
      if (dataIdx === 2 || dataIdx === 3) {
        return `<td class="data-cell text-left font-normal ${cls}">${window.escapeHtml(val)}</td>`;
      }

      // ID (0), Current (4), PT 2~13 (6+): 가운데 정렬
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
// 6. ADMIN-ONLY FULL EXCEL (.XLSX) DOWNLOAD (2 SHEETS)
// =========================================================================
async function downloadClassificationExcel() {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  if (typeof window.ExcelJS === 'undefined' || typeof window.saveAs === 'undefined') {
    window.alert('Excel export library is not loaded.');
    return;
  }
  if (!clsRows.length) {
    window.alert('No Classification data available to export.');
    return;
  }

  const workbook = new window.ExcelJS.Workbook();
  workbook.creator = 'a2MDS Consulting';
  workbook.created = new Date();

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
  };

  // Sheet 1: Classification & BPR
  const wsMain = workbook.addWorksheet('Classification & BPR', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  const ptHeaders = clsPtList.map(pt => pt.code);
  const mainHeaders = ['ID', 'Classification', 'Definition', 'Example', 'Current', 'Remarks', ...ptHeaders];
  const headerRow1 = wsMain.addRow(mainHeaders);
  headerRow1.height = 24;
  headerRow1.eachCell(cell => {
    cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });

  clsRows.forEach(r => {
    const ptVals = clsPtList.map((_, idx) => clsTrim(r[6 + idx]));
    const rowData = [
      clsTrim(r[0]),
      clsTrim(r[1]),
      clsTrim(r[2]),
      clsTrim(r[3]),
      clsTrim(r[4]),
      clsTrim(r[5]),
      ...ptVals
    ];
    const row = wsMain.addRow(rowData);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const isCentered = colNumber === 1 || colNumber === 5 || colNumber >= 7;
      cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = {
        vertical: 'top',
        horizontal: isCentered ? 'center' : 'left',
        wrapText: true
      };
      cell.border = thinBorder;
    });
  });

  wsMain.columns = [
    { width: 10 },
    { width: 34 },
    { width: 55 },
    { width: 42 },
    { width: 16 },
    { width: 38 },
    ...ptHeaders.map(() => ({ width: 10 }))
  ];
  wsMain.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: clsRows.length + 1, column: mainHeaders.length }
  };

  // Sheet 2: BPR PT Guide
  const wsGuide = workbook.addWorksheet('BPR PT Guide', {
    views: [{ state: 'frozen', ySplit: 1 }]
  });

  const headerRow2 = wsGuide.addRow(['PT Code', 'Description (EN)', 'Description (KO)']);
  headerRow2.height = 24;
  headerRow2.eachCell(cell => {
    cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
    cell.border = thinBorder;
  });

  clsPtList.forEach(pt => {
    const { en, ko } = splitClsPtDesc(pt.desc);
    const row = wsGuide.addRow([clsTrim(pt.code), en, ko]);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = {
        vertical: 'top',
        horizontal: colNumber === 1 ? 'center' : 'left',
        wrapText: true
      };
      cell.border = thinBorder;
    });
  });

  wsGuide.columns = [
    { width: 14 },
    { width: 65 },
    { width: 65 }
  ];

  const dateStamp = getClsNowKstString().slice(0, 10);
  const buffer = await workbook.xlsx.writeBuffer();
  const blob = new Blob([buffer], {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
  });
  window.saveAs(blob, `IMDS_Classification_BPR_${dateStamp}.xlsx`);
}

// =========================================================================
// 7. ADMIN-ONLY EDIT / ADD / DELETE MODAL
// =========================================================================
function setClsModalError(msg) {
  const el = document.getElementById('clsModalErrorMsg');
  if (!el) return;
  if (!msg) {
    el.style.display = 'none';
    el.textContent = '';
  } else {
    el.textContent = msg;
    el.style.display = 'block';
  }
}

function renderClsModalPtInputs(ptValuesByCode = {}) {
  const grid = document.getElementById('clsModalPtGrid');
  if (!grid) return;

  if (!clsPtList.length) {
    grid.innerHTML = '<span class="text-xs text-muted">No BPR PT columns configured.</span>';
    return;
  }

  grid.innerHTML = clsPtList.map((pt, idx) => {
    const val = clsTrim(ptValuesByCode[pt.code]);
    return `
      <div class="cls-modal-pt-item">
        <label for="clsModalPtInput_${idx}">${window.escapeHtml(pt.code)}</label>
        <input type="text" id="clsModalPtInput_${idx}" data-pt-code="${window.escapeHtmlAttr(pt.code)}" value="${window.escapeHtmlAttr(val)}" placeholder="-">
      </div>`;
  }).join('');
}

function openClsEditModal(classId = '') {
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;
  setClsModalError('');

  const targetId = clsTrim(classId);
  const existingRow = targetId
    ? clsRows.find(r => clsTrim(r[0]).toLowerCase() === targetId.toLowerCase())
    : null;

  const isEdit = Boolean(existingRow);
  document.getElementById('clsModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('clsModalOrigClassId').value = isEdit ? clsTrim(existingRow[0]) : '';
  document.getElementById('clsEditModalTitle').textContent = isEdit
    ? `✏️ Edit Classification (${clsTrim(existingRow[0])})`
    : '🏷️ Add New Classification';

  const delBtn = document.getElementById('btnClsModalDelete');
  if (delBtn) delBtn.style.display = isEdit ? 'inline-flex' : 'none';

  if (isEdit) {
    document.getElementById('clsModalClassId').value = clsTrim(existingRow[0]);
    document.getElementById('clsModalClassification').value = clsTrim(existingRow[1]);
    document.getElementById('clsModalDefinition').value = clsTrim(existingRow[2]);
    document.getElementById('clsModalExample').value = clsTrim(existingRow[3]);
    document.getElementById('clsModalCurrentStatus').value = clsTrim(existingRow[4]) || 'Selectable';
    document.getElementById('clsModalRemarks').value = clsTrim(existingRow[5]);

    const ptMap = {};
    clsPtList.forEach((pt, idx) => {
      ptMap[pt.code] = clsTrim(existingRow[6 + idx]);
    });
    renderClsModalPtInputs(ptMap);
  } else {
    document.getElementById('clsModalClassId').value = '';
    document.getElementById('clsModalClassification').value = '';
    document.getElementById('clsModalDefinition').value = '';
    document.getElementById('clsModalExample').value = '';
    document.getElementById('clsModalCurrentStatus').value = 'Selectable';
    document.getElementById('clsModalRemarks').value = '';
    renderClsModalPtInputs({});
  }

  const modal = document.getElementById('clsEditModal');
  if (modal) modal.style.display = 'flex';
}

function closeClsEditModal() {
  if (clsIsSaving) return;
  const modal = document.getElementById('clsEditModal');
  if (modal) modal.style.display = 'none';
  setClsModalError('');
}

async function syncClsMetaTimestamps(sb) {
  const nowStr = getClsNowKstString();
  const { error } = await sb
    .from('ws_imds_meta')
    .upsert([
      { meta_key: 'classification', meta_value: { lastUpdated: nowStr } },
      { meta_key: 'bpr_matrix', meta_value: { lastUpdated: nowStr } }
    ], { onConflict: 'meta_key' });
  if (error) throw error;
}

async function reindexClsSortOrder(sb) {
  const [{ data: clsList, error: cErr }, { data: matList, error: mErr }] = await Promise.all([
    sb.from('ws_imds_classification').select('id, class_id, sort_order'),
    sb.from('ws_imds_bpr_matrix').select('id, class_id, sort_order')
  ]);
  if (cErr) throw cErr;
  if (mErr) throw mErr;

  const sortedCls = [...(clsList || [])].sort((a, b) => compareClsId(a.class_id, b.class_id));
  const orderMap = {};
  const clsUpdates = [];

  sortedCls.forEach((item, idx) => {
    const nextOrder = idx + 1;
    orderMap[clsTrim(item.class_id).toLowerCase()] = nextOrder;
    if (item.sort_order !== nextOrder) {
      clsUpdates.push(
        sb.from('ws_imds_classification').update({ sort_order: nextOrder }).eq('id', item.id)
      );
    }
  });

  const matUpdates = [];
  (matList || []).forEach(item => {
    const nextOrder = orderMap[clsTrim(item.class_id).toLowerCase()];
    if (nextOrder && item.sort_order !== nextOrder) {
      matUpdates.push(
        sb.from('ws_imds_bpr_matrix').update({ sort_order: nextOrder }).eq('id', item.id)
      );
    }
  });

  const results = await Promise.all([...clsUpdates, ...matUpdates]);
  const failed = results.find(r => r && r.error);
  if (failed) throw failed.error;
}

async function saveClsRecord() {
  if (clsIsSaving) return;
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;

  const mode = document.getElementById('clsModalMode').value;
  const origClassId = clsTrim(document.getElementById('clsModalOrigClassId').value);
  const classId = clsTrim(document.getElementById('clsModalClassId').value);
  const classification = clsTrim(document.getElementById('clsModalClassification').value);
  const definition = clsTrim(document.getElementById('clsModalDefinition').value);
  const example = clsTrim(document.getElementById('clsModalExample').value);
  const currentStatus = clsTrim(document.getElementById('clsModalCurrentStatus').value) || 'Selectable';
  const remarks = clsTrim(document.getElementById('clsModalRemarks').value);

  if (!classId) {
    setClsModalError('ID (Class ID) is required.');
    return;
  }
  if (!classification) {
    setClsModalError('Classification is required.');
    return;
  }

  const isDuplicate = clsRows.some(r => {
    const existingId = clsTrim(r[0]).toLowerCase();
    if (mode === 'edit' && existingId === origClassId.toLowerCase()) return false;
    return existingId === classId.toLowerCase();
  });
  if (isDuplicate) {
    setClsModalError(`Class ID "${classId}" already exists.`);
    return;
  }

  const ptMap = {};
  document.querySelectorAll('#clsModalPtGrid input[data-pt-code]').forEach(inp => {
    const code = clsTrim(inp.getAttribute('data-pt-code'));
    const val = clsTrim(inp.value);
    if (code && val) ptMap[code] = val;
  });

  clsIsSaving = true;
  const saveBtn = document.getElementById('btnClsModalSave');
  const cancelBtn = document.getElementById('btnClsModalCancel');
  const delBtn = document.getElementById('btnClsModalDelete');
  if (saveBtn) { saveBtn.disabled = true; saveBtn.textContent = 'Saving...'; }
  if (cancelBtn) cancelBtn.disabled = true;
  if (delBtn) delBtn.disabled = true;
  setClsModalError('');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const clsPayload = {
      class_id: classId,
      classification,
      definition: definition || null,
      example: example || null,
      current_status: currentStatus,
      remarks
    };

    if (mode === 'edit') {
      const { error: updErr } = await sb
        .from('ws_imds_classification')
        .update(clsPayload)
        .eq('class_id', origClassId);
      if (updErr) throw updErr;

      if (origClassId !== classId) {
        const { error: delOldMatErr } = await sb
          .from('ws_imds_bpr_matrix')
          .delete()
          .eq('class_id', origClassId);
        if (delOldMatErr) throw delOldMatErr;
      }
    } else {
      const { error: insErr } = await sb
        .from('ws_imds_classification')
        .insert(clsPayload);
      if (insErr) throw insErr;
    }

    if (Object.keys(ptMap).length > 0) {
      const { data: existingMat, error: selMatErr } = await sb
        .from('ws_imds_bpr_matrix')
        .select('id')
        .eq('class_id', classId)
        .maybeSingle();
      if (selMatErr) throw selMatErr;

      if (existingMat?.id) {
        const { error: matUpdErr } = await sb
          .from('ws_imds_bpr_matrix')
          .update({ pt_map: ptMap })
          .eq('id', existingMat.id);
        if (matUpdErr) throw matUpdErr;
      } else {
        const { error: matInsErr } = await sb
          .from('ws_imds_bpr_matrix')
          .insert({ class_id: classId, pt_map: ptMap });
        if (matInsErr) throw matInsErr;
      }
    } else {
      const { error: matDelErr } = await sb
        .from('ws_imds_bpr_matrix')
        .delete()
        .eq('class_id', classId);
      if (matDelErr) throw matDelErr;
    }

    await reindexClsSortOrder(sb);
    await syncClsMetaTimestamps(sb);
    await clearClsIndexedDB();
    await fetchClassificationData(true);

    clsIsSaving = false;
    closeClsEditModal();
  } catch (err) {
    console.error('saveClsRecord Error:', err);
    setClsModalError(`Save failed: ${err.message}`);
  } finally {
    clsIsSaving = false;
    if (saveBtn) { saveBtn.disabled = false; saveBtn.textContent = '💾 Save'; }
    if (cancelBtn) cancelBtn.disabled = false;
    if (delBtn) delBtn.disabled = false;
  }
}

async function deleteClsRecord() {
  if (clsIsSaving) return;
  if (!(typeof window.isWorkspaceAdmin === 'function' && window.isWorkspaceAdmin())) return;

  const origClassId = clsTrim(document.getElementById('clsModalOrigClassId').value);
  if (!origClassId) return;

  if (!window.confirm(`Delete Classification "${origClassId}" and its BPR Matrix mapping?`)) return;

  clsIsSaving = true;
  const saveBtn = document.getElementById('btnClsModalSave');
  const cancelBtn = document.getElementById('btnClsModalCancel');
  const delBtn = document.getElementById('btnClsModalDelete');
  if (saveBtn) saveBtn.disabled = true;
  if (cancelBtn) cancelBtn.disabled = true;
  if (delBtn) { delBtn.disabled = true; delBtn.textContent = 'Deleting...'; }
  setClsModalError('');

  try {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');

    const { error: matErr } = await sb
      .from('ws_imds_bpr_matrix')
      .delete()
      .eq('class_id', origClassId);
    if (matErr) throw matErr;

    const { error: clsErr } = await sb
      .from('ws_imds_classification')
      .delete()
      .eq('class_id', origClassId);
    if (clsErr) throw clsErr;

    await reindexClsSortOrder(sb);
    await syncClsMetaTimestamps(sb);
    await clearClsIndexedDB();
    await fetchClassificationData(true);

    clsIsSaving = false;
    closeClsEditModal();
  } catch (err) {
    console.error('deleteClsRecord Error:', err);
    setClsModalError(`Delete failed: ${err.message}`);
  } finally {
    clsIsSaving = false;
    if (saveBtn) saveBtn.disabled = false;
    if (cancelBtn) cancelBtn.disabled = false;
    if (delBtn) { delBtn.textContent = '🗑️ Delete'; }
  }
}

// =========================================================================
// 8. GLOBAL WINDOW EXPORTS
// =========================================================================
window.initImdsClassificationModule = initImdsClassificationModule;
window.updateClsAdminUI = updateClsAdminUI;
window.fetchClassificationData = fetchClassificationData;
window.clearClsIndexedDB = clearClsIndexedDB;
window.toggleClsDropdown = toggleClsDropdown;
window.selectAllClsDropdown = selectAllClsDropdown;
window.onClsDropdownItemToggle = onClsDropdownItemToggle;
window.onClsTextFilter = onClsTextFilter;
window.resetClsFilters = resetClsFilters;
window.openClsPtGuideModal = openClsPtGuideModal;
window.closeClsPtGuideModal = closeClsPtGuideModal;
window.downloadClassificationExcel = downloadClassificationExcel;
window.openClsEditModal = openClsEditModal;
window.closeClsEditModal = closeClsEditModal;
window.saveClsRecord = saveClsRecord;
window.deleteClsRecord = deleteClsRecord;