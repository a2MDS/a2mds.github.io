/* =========================================================================
   a2MDS WORKSPACE - IMDS CLASSIFICATION MODULE (REC001a + BPR Matrix)
   - Live Google Sheets Read + IndexedDB Caching (No Upload / Log)
   - 12-Column Unified Matrix: Group, ID, Classification (+Remarks), Current, PT 2~13
   - Cascading Multi-Select Filters with (blank) support
   - PT Header Dotted Underline (Hover Tooltip + Click PT Guide Modal)
   ========================================================================= */

const CLS_DB_NAME = 'a2MDS_ImdsClassification_DB';

// Module States
let clsInitialized = false;
let clsLastUpdated = '';
let clsPtList = [];          // [{ code: 'PT 2', desc: '...' }, ...]
let clsRows = [];            // [group, id, classification, current, remarks, pt0, pt1, ...]
let clsBuiltSignature = '';

// Filter States (keyed by underlying data index: 0=Group, 1=ID, 2=Classification, 3=Current, 5+=PT)
let clsTextFilters = { 1: '', 2: '' };
let clsMultiFilters = {};
let clsFilterDebounceTimer = null;

// Helpers
const getClsApiUrl = () => (typeof URL_IMDS !== 'undefined' ? URL_IMDS : '');
const getClsAuthKey = () => (typeof getStoredAuthKey === 'function' ? getStoredAuthKey() : (localStorage.getItem('a2mds_auth_token') || ''));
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
  const order = [0, 1, 2, 3];
  for (let i = 0; i < clsPtList.length; i++) {
    order.push(5 + i);
  }
  return order;
}

function isClsMultiCol(dataIdx) {
  return dataIdx === 0 || dataIdx === 3 || dataIdx >= 5;
}

function getClsColClass(dataIdx) {
  if (dataIdx === 0) return 'col-cls-group';
  if (dataIdx === 1) return 'col-cls-id';
  if (dataIdx === 2) return 'col-cls-name';
  if (dataIdx === 3) return 'col-cls-current';
  return 'col-cls-pt';
}

// =========================================================================
// 1. INDEXEDDB CACHE OPERATIONS
// =========================================================================
const openClsDB = () => new Promise(res => {
  try {
    const req = indexedDB.open(CLS_DB_NAME, 1);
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
// 2. INITIALIZATION & SYNC
// =========================================================================
async function initImdsClassificationModule() {
  if (!clsInitialized) {
    clsInitialized = true;
    const cached = await loadClsFromDB();
    if (cached && Array.isArray(cached.rows) && cached.rows.length) {
      applyClsPayloadToState(cached);
    } else {
      const tbody = document.getElementById('clsTableBody');
      if (tbody) {
        tbody.innerHTML = '<tr><td colspan="12" class="empty-state-row text-sm">Loading Classification data...</td></tr>';
      }
    }
    await fetchClassificationData(false);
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
  const key = getClsAuthKey();
  const url = getClsApiUrl();
  if (!key || !url) return;

  try {
    const resp = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({
        auth: key,
        action: 'fetch_classification_data',
        clientLastUpdated: forceReload ? '' : clsLastUpdated
      })
    });
    const res = await resp.json();

    if (res?.status === 'not_modified') return;

    if (res?.status === 'success') {
      const payload = {
        lastUpdated: res.lastUpdated || '',
        ptList: Array.isArray(res.ptList) ? res.ptList : [],
        rows: Array.isArray(res.rows) ? res.rows : []
      };
      await saveClsToDB(payload);
      applyClsPayloadToState(payload);
    }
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

  clsTextFilters = { 1: '', 2: '' };
  clsMultiFilters = {};

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  headRow.innerHTML = '';
  filterRow.innerHTML = '';

  const fixedTitles = {
    0: 'Group',
    1: 'ID',
    2: 'Classification',
    3: 'Current'
  };

  const displayOrder = getClsDisplayOrder();

  displayOrder.forEach(dataIdx => {
    const cls = getClsColClass(dataIdx);
    colgroup.innerHTML += `<col class="${cls}">`;

    if (dataIdx >= 5) {
      const ptIdx = dataIdx - 5;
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
      const ph = dataIdx === 1 ? 'ID...' : 'Search...';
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
  if (clsTextFilters[1] && !clsTrim(row[1]).toLowerCase().includes(clsTextFilters[1])) {
    return false;
  }
  if (clsTextFilters[2]) {
    const combined = `${clsTrim(row[2])} ${clsTrim(row[4])}`.toLowerCase();
    if (!combined.includes(clsTextFilters[2])) return false;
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
  clsTextFilters = { 1: '', 2: '' };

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
  const colCount = Math.max(displayOrder.length, 4);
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
    const remarksText = formatClsRemarks(row[4]);

    return '<tr>' + displayOrder.map(dataIdx => {
      const cls = getClsColClass(dataIdx);
      const val = clsTrim(row[dataIdx]);

      // Classification (2): 명칭 + 하단 Remarks 회색 병기
      if (dataIdx === 2) {
        const nameHtml = window.escapeHtml(val);
        const remarksHtml = remarksText
          ? `<div class="cls-remarks-inline">* ${window.escapeHtml(remarksText)}</div>`
          : '';
        return `<td class="data-cell text-left font-normal ${cls}">${nameHtml}${remarksHtml}</td>`;
      }

      // Group (0), ID (1), Current (3), PT 2~13 (5+): 가운데 정렬
      return `<td class="data-cell text-center font-normal ${cls}">${window.escapeHtml(val)}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

// =========================================================================
// 5. PT GUIDE MODAL (BPR Matrix Row 2 Descriptions)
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
// 6. GLOBAL WINDOW EXPORTS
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