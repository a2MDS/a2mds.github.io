/* =========================================================================
   a2MDS WORKSPACE - IMDS CLASSIFICATION MODULE (REC001a + BPR Matrix)
   - Supabase Direct Read + IndexedDB Caching
   - Independent Tables: ws_imds_classification + ws_imds_bpr_pts + ws_imds_bpr_matrix
   - Admin-Only Web Modal Add / Edit / Delete (auto class_id sorting & meta sync)
   - Admin-Only Full Excel (.xlsx) Export (2 Sheets: Classification & BPR, BPR PT Guide)
   - Cascading Multi-Select Filters with (blank) support
   ========================================================================= */
const clsIdb = createIdbStore('a2MDS_ImdsClassification_DB', 4, 'classification_data');

// Module States
let clsInitialized = false;
let clsLastUpdated = '';
let clsPtList = []; // [{ code: 'PT 2', desc: '...' }, ...]
// Row structure: [0: class_id, 1: classification, 2: definition, 3: example, 4: current_status, 5: remarks, 6+: pt0, pt1, ...]
let clsRows = [];
let clsBuiltSignature = '';
let clsIsSaving = false;

// Filter States (0=ID, 1=Classification, 2=Definition, 3=Example, 4=Current, 6+=PT)
let clsTextFilters = { 0: '', 1: '', 2: '', 3: '' };
let clsMultiFilters = {};
let clsFilterDebounceTimer = null;

// =========================================================================
// 1. HELPERS
// =========================================================================
const clearClsIndexedDB = () => clsIdb.clear();

function compareClsId(a, b) {
  const segsA = trimVal(a).split('.');
  const segsB = trimVal(b).split('.');
  const len = Math.max(segsA.length, segsB.length);

  for (let i = 0; i < len; i++) {
    if (i >= segsA.length) return -1;
    if (i >= segsB.length) return 1;
    const sA = segsA[i], sB = segsB[i];
    if (sA === sB) continue;

    if (/^\d+$/.test(sA) && /^\d+$/.test(sB)) {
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
  const s = trimVal(raw);
  return s ? s.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join(' | ') : '';
}

function splitClsPtDesc(rawDesc) {
  const s = trimVal(rawDesc);
  if (!s) return { en: '', ko: '' };

  const blocks = s.split(/\r?\n\s*\r?\n/)
    .map(b => b.split(/\r?\n/).map(l => l.trim()).filter(Boolean).join(' '))
    .filter(Boolean);

  if (blocks.length >= 2) {
    const koIdx = blocks.findIndex(b => /[가-힣]/.test(b));
    if (koIdx > 0) return { en: blocks.slice(0, koIdx).join(' '), ko: blocks.slice(koIdx).join(' ') };
  }

  const lines = s.split(/\r?\n/).map(l => l.trim()).filter(Boolean);
  return {
    en: lines.filter(l => !/[가-힣]/.test(l)).join(' '),
    ko: lines.filter(l => /[가-힣]/.test(l)).join(' ')
  };
}

function getClsDisplayOrder() {
  const order = [0, 1, 2, 3, 4];
  for (let i = 0; i < clsPtList.length; i++) order.push(6 + i);
  return order;
}

const isClsMultiCol = dataIdx => dataIdx === 4 || dataIdx >= 6;

function getClsColClass(dataIdx) {
  if (dataIdx === 0) return 'col-cls-id';
  if (dataIdx === 1) return 'col-cls-name';
  if (dataIdx === 2) return 'col-cls-def';
  if (dataIdx === 3) return 'col-cls-ex';
  if (dataIdx === 4) return 'col-cls-current';
  return 'col-cls-pt';
}

// =========================================================================
// 2. INITIALIZATION & SUPABASE SYNC
// =========================================================================
function updateClsAdminUI() {
  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
  ['btnClsAdminAdd', 'btnClsAdminDownload'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = isAdmin ? 'inline-flex' : 'none';
  });
  if (clsRows.length) renderClsTable();
}

async function initImdsClassificationModule() {
  updateClsAdminUI();

  if (!clsInitialized) {
    clsInitialized = true;
    const cached = await clsIdb.load();
    if (cached && Array.isArray(cached.rows) && cached.rows.length) {
      applyClsPayloadToState(cached);
    } else {
      const tbody = document.getElementById('clsTableBody');
      if (tbody) tbody.innerHTML = '<tr><td colspan="13" class="empty-state-row text-sm">Loading Classification data...</td></tr>';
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
  const sb = window.supabaseClient;
  if (!sb) return;

  try {
    const { data: metaRows, error: metaErr } = await sb
      .from('ws_imds_meta')
      .select('meta_key, meta_value')
      .in('meta_key', ['classification', 'bpr_matrix']);
    if (metaErr) throw metaErr;

    const metaMap = {};
    (metaRows || []).forEach(m => { metaMap[m.meta_key] = trimVal(m.meta_value?.lastUpdated); });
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

    const ptList = (ptsRes.data || []).map(p => ({ code: trimVal(p.pt_code), desc: trimVal(p.description) }));
    const bprById = {};
    (matRes.data || []).forEach(m => {
      const idKey = trimVal(m.class_id).toLowerCase();
      if (idKey) bprById[idKey] = m.pt_map || {};
    });

    const mergedRows = [...(clsRes.data || [])]
      .sort((a, b) => compareClsId(a.class_id, b.class_id))
      .map(r => {
        const cid = trimVal(r.class_id);
        const ptMap = bprById[cid.toLowerCase()] || {};
        return [
          cid, trimVal(r.classification), trimVal(r.definition), trimVal(r.example),
          trimVal(r.current_status), trimVal(r.remarks),
          ...ptList.map(pt => trimVal(ptMap[pt.code]))
        ];
      });

    const payload = { lastUpdated: combinedVersion, ptList, rows: mergedRows };
    await clsIdb.save(payload);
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

  const fixedTitles = { 0: 'ID', 1: 'Classification', 2: 'Definition', 3: 'Example', 4: 'Current' };

  getClsDisplayOrder().forEach(dataIdx => {
    const cls = getClsColClass(dataIdx);
    colgroup.innerHTML += `<col class="${cls}">`;

    if (dataIdx >= 6) {
      const ptIdx = dataIdx - 6;
      headRow.innerHTML += `<th class="data-table-th ${cls}" data-pt-idx="${ptIdx}">${escapeHtml(clsPtList[ptIdx]?.code || '')}</th>`;
    } else {
      headRow.innerHTML += `<th class="data-table-th ${cls}">${escapeHtml(fixedTitles[dataIdx])}</th>`;
    }

    if (isClsMultiCol(dataIdx)) {
      clsMultiFilters[dataIdx] = new Set();
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="clsMsBtn_${dataIdx}" onclick="toggleClsDropdown(${dataIdx})">
              <span class="multiselect-btn-text" id="clsMsText_${dataIdx}">All</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="clsMsDropdown_${dataIdx}"></div>
          </div>
        </th>`;
    } else {
      filterRow.innerHTML += `
        <th class="filter-cell ${cls}">
          <input type="text" class="filter-input" placeholder="${dataIdx === 0 ? 'ID...' : 'Search...'}" oninput="onClsTextFilter(${dataIdx}, this.value)">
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
    const ptObj = clsPtList[parseInt(th.getAttribute('data-pt-idx'), 10)];
    const tip = document.getElementById('globalLogTooltip');
    if (!tip || !ptObj) return;

    const { en, ko } = splitClsPtDesc(ptObj.desc);
    const titlePrefix = `${escapeHtml(ptObj.code)}${en ? `: ${escapeHtml(en)}` : ''}`;
    tip.innerHTML = `<div>${titlePrefix}</div>${ko ? `<div class="cls-pt-tooltip-ko">${escapeHtml(ko)}</div>` : ''}`;
    tip.classList.remove('pos-top');
    tip.classList.add('pos-bottom', 'cls-pt-tooltip-wrap');
    tip.style.display = 'block';

    const thRect = th.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const clampedLeft = Math.max(12, Math.min(thRect.left + (thRect.width / 2) - (tipRect.width / 2), window.innerWidth - tipRect.width - 12));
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
  if (clsTextFilters[0] && !trimVal(row[0]).toLowerCase().includes(clsTextFilters[0])) return false;
  if (clsTextFilters[1] && !`${trimVal(row[1])} ${trimVal(row[5])}`.toLowerCase().includes(clsTextFilters[1])) return false;
  if (clsTextFilters[2] && !trimVal(row[2]).toLowerCase().includes(clsTextFilters[2])) return false;
  if (clsTextFilters[3] && !trimVal(row[3]).toLowerCase().includes(clsTextFilters[3])) return false;

  for (const [idxStr, selectedSet] of Object.entries(clsMultiFilters)) {
    const colIdx = parseInt(idxStr, 10);
    if (colIdx === excludeMultiIdx || !selectedSet.size) continue;
    const val = trimVal(row[colIdx]);
    if (!val ? !selectedSet.has('(blank)') : !selectedSet.has(val)) return false;
  }
  return true;
}

function toggleClsDropdown(colIdx) {
  WsDropdown.toggle(`clsMsDropdown_${colIdx}`, `clsMsBtn_${colIdx}`, dd => {
    if (!clsMultiFilters[colIdx]) clsMultiFilters[colIdx] = new Set();
    const currentSet = clsMultiFilters[colIdx];
    const uniqueSet = new Set();
    let hasBlank = false;

    clsRows.filter(row => rowMatchesClsFilters(row, colIdx)).forEach(row => {
      const val = trimVal(row[colIdx]);
      if (!val) hasBlank = true;
      else uniqueSet.add(val);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(`clsMsText_${colIdx}`, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId: `clsChkAll_${colIdx}`,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(`clsMsText_${colIdx}`, currentSet, `clsChkAll_${colIdx}`);
        renderClsTable();
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(`clsMsText_${colIdx}`, currentSet, `clsChkAll_${colIdx}`);
        renderClsTable();
      }
    });
  });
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
    WsDropdown.syncLabel(`clsMsText_${idx}`, clsMultiFilters[idx], `clsChkAll_${idx}`);
  });
  renderClsTable();
}

// =========================================================================
// 4. TABLE RENDERER & PT GUIDE MODAL
// =========================================================================
function renderClsTable() {
  const tbody = document.getElementById('clsTableBody');
  const badge = document.getElementById('clsCountBadge');
  if (!tbody) return;

  const isAdmin = typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin();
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
    const cid = trimVal(row[0]);
    const remarksText = formatClsRemarks(row[5]);

    return '<tr>' + displayOrder.map(dataIdx => {
      const cls = getClsColClass(dataIdx);
      const val = trimVal(row[dataIdx]);

      if (dataIdx === 1) {
        const remarksHtml = remarksText ? `<div class="cls-remarks-inline">* ${escapeHtml(remarksText)}</div>` : '';
        const editBtnHtml = isAdmin
          ? `<div class="cls-edit-inline-wrap"><button type="button" class="btn-cls-inline-edit" style="display:inline-flex; align-items:center; gap:4px;" data-cid="${escapeHtmlAttr(cid)}" onclick="openClsEditModal(this.getAttribute('data-cid'))"><span class="ms-inline-icon">${WS_ACTION_ICONS.edit}</span><span>Edit</span></button></div>`
          : '';
        return `<td class="data-cell text-left ${cls}"><div>${escapeHtml(val)}</div>${remarksHtml}${editBtnHtml}</td>`;
      }
      const alignCls = (dataIdx === 2 || dataIdx === 3) ? 'text-left' : 'text-center';
      return `<td class="data-cell ${alignCls} ${cls}">${escapeHtml(val)}</td>`;
    }).join('') + '</tr>';
  }).join('');
}

function openClsPtGuideModal(focusCode = '') {
  const body = document.getElementById('clsPtGuideModalBody');
  if (body) {
    if (!clsPtList.length) {
      body.innerHTML = '<div class="empty-state-row text-sm">No BPR Product-Type (PT) descriptions available.</div>';
    } else {
      const focusNorm = trimVal(focusCode).toLowerCase();
      body.innerHTML = `
        <div class="drawer-matrix-table-wrap">
          <table class="drawer-matrix-table cls-pt-guide-table">
            <tbody>${clsPtList.map(pt => {
              const isFocused = focusNorm && trimVal(pt.code).toLowerCase() === focusNorm;
              const { en, ko } = splitClsPtDesc(pt.desc);
              return `<tr${isFocused ? ' style="background:#f0fdf4;"' : ''}>
                <td class="cls-pt-guide-code">${escapeHtml(pt.code)}</td>
                <td class="cls-pt-guide-desc"><div>${escapeHtml(en)}</div>${ko ? `<div class="cls-pt-guide-ko">${escapeHtml(ko)}</div>` : ''}</td>
              </tr>`;
            }).join('')}</tbody>
          </table>
        </div>`;
    }
  }
  document.getElementById('clsPtGuideModal')?.style.setProperty('display', 'flex');
}

const closeClsPtGuideModal = () => document.getElementById('clsPtGuideModal')?.style.setProperty('display', 'none');

// =========================================================================
// 5. ADMIN-ONLY FULL EXCEL (.XLSX) DOWNLOAD (2 SHEETS)
// =========================================================================
async function downloadClassificationExcel() {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  if (typeof window.ExcelJS === 'undefined' || typeof window.saveAs === 'undefined') {
    return alert('Excel export library is not loaded.');
  }
  if (!clsRows.length) return alert('No Classification data available to export.');

  const workbook = new window.ExcelJS.Workbook();
  workbook.creator = 'a2MDS Consulting';
  workbook.created = new Date();

  const thinBorder = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
  };

  const styleHeaderRow = row => {
    row.height = 24;
    row.eachCell(cell => {
      cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF16A34A' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = thinBorder;
    });
  };

  // Sheet 1: Classification & BPR
  const wsMain = workbook.addWorksheet('Classification & BPR', { views: [{ state: 'frozen', ySplit: 1 }] });
  const ptHeaders = clsPtList.map(pt => pt.code);
  const mainHeaders = ['ID', 'Classification', 'Definition', 'Example', 'Current', 'Remarks', ...ptHeaders];
  styleHeaderRow(wsMain.addRow(mainHeaders));

  clsRows.forEach(r => {
    const row = wsMain.addRow([
      trimVal(r[0]), trimVal(r[1]), trimVal(r[2]), trimVal(r[3]), trimVal(r[4]), trimVal(r[5]),
      ...clsPtList.map((_, idx) => trimVal(r[6 + idx]))
    ]);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'top', horizontal: (colNumber === 1 || colNumber === 5 || colNumber >= 7) ? 'center' : 'left', wrapText: true };
      cell.border = thinBorder;
    });
  });

  wsMain.columns = [{ width: 10 }, { width: 34 }, { width: 55 }, { width: 42 }, { width: 16 }, { width: 38 }, ...ptHeaders.map(() => ({ width: 10 }))];
  wsMain.autoFilter = { from: { row: 1, column: 1 }, to: { row: clsRows.length + 1, column: mainHeaders.length } };

  // Sheet 2: BPR PT Guide
  const wsGuide = workbook.addWorksheet('BPR PT Guide', { views: [{ state: 'frozen', ySplit: 1 }] });
  styleHeaderRow(wsGuide.addRow(['PT Code', 'Description (EN)', 'Description (KO)']));

  clsPtList.forEach(pt => {
    const { en, ko } = splitClsPtDesc(pt.desc);
    const row = wsGuide.addRow([trimVal(pt.code), en, ko]);
    row.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF1E293B' } };
      cell.alignment = { vertical: 'top', horizontal: colNumber === 1 ? 'center' : 'left', wrapText: true };
      cell.border = thinBorder;
    });
  });
  wsGuide.columns = [{ width: 14 }, { width: 65 }, { width: 65 }];

  const buffer = await workbook.xlsx.writeBuffer();
  window.saveAs(
    new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }),
    `IMDS_Classification_BPR_${getKstDateOnly()}.xlsx`
  );
}

// =========================================================================
// 6. ADMIN-ONLY EDIT / ADD / DELETE MODAL
// =========================================================================
function setClsModalError(msg) {
  const el = document.getElementById('clsModalErrorMsg');
  if (!el) return;
  el.textContent = msg || '';
  el.style.display = msg ? 'block' : 'none';
}

function renderClsModalPtInputs(ptValuesByCode = {}) {
  const grid = document.getElementById('clsModalPtGrid');
  if (!grid) return;
  if (!clsPtList.length) {
    grid.innerHTML = '<span class="text-xs text-muted">No BPR PT columns configured.</span>';
    return;
  }
  grid.innerHTML = clsPtList.map((pt, idx) => `
    <div class="cls-modal-pt-item">
      <label for="clsModalPtInput_${idx}">${escapeHtml(pt.code)}</label>
      <input type="text" id="clsModalPtInput_${idx}" data-pt-code="${escapeHtmlAttr(pt.code)}" value="${escapeHtmlAttr(trimVal(ptValuesByCode[pt.code]))}" placeholder="-">
    </div>`).join('');
}

function openClsEditModal(classId = '') {
  if (!(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  setClsModalError('');

  const targetId = trimVal(classId);
  const existingRow = targetId ? clsRows.find(r => trimVal(r[0]).toLowerCase() === targetId.toLowerCase()) : null;
  const isEdit = Boolean(existingRow);

  document.getElementById('clsModalMode').value = isEdit ? 'edit' : 'add';
  document.getElementById('clsModalOrigClassId').value = isEdit ? trimVal(existingRow[0]) : '';
  document.getElementById('clsEditModalTitle').textContent = isEdit ? `✏️ Edit Classification (${trimVal(existingRow[0])})` : '🏷️ Add New Classification';
  document.getElementById('btnClsModalDelete').style.display = isEdit ? 'inline-flex' : 'none';

  document.getElementById('clsModalClassId').value = isEdit ? trimVal(existingRow[0]) : '';
  document.getElementById('clsModalClassification').value = isEdit ? trimVal(existingRow[1]) : '';
  document.getElementById('clsModalDefinition').value = isEdit ? trimVal(existingRow[2]) : '';
  document.getElementById('clsModalExample').value = isEdit ? trimVal(existingRow[3]) : '';
  document.getElementById('clsModalCurrentStatus').value = isEdit ? (trimVal(existingRow[4]) || 'Selectable') : 'Selectable';
  document.getElementById('clsModalRemarks').value = isEdit ? trimVal(existingRow[5]) : '';

  const ptMap = {};
  if (isEdit) clsPtList.forEach((pt, idx) => { ptMap[pt.code] = trimVal(existingRow[6 + idx]); });
  renderClsModalPtInputs(ptMap);

  document.getElementById('clsEditModal')?.style.setProperty('display', 'flex');
}

function closeClsEditModal() {
  if (clsIsSaving) return;
  document.getElementById('clsEditModal')?.style.setProperty('display', 'none');
  setClsModalError('');
}

async function syncClsMetaTimestamps(sb) {
  const nowStr = formatKstDateTime(new Date());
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

  const orderMap = {};
  const updates = [];
  [...(clsList || [])].sort((a, b) => compareClsId(a.class_id, b.class_id)).forEach((item, idx) => {
    const nextOrder = idx + 1;
    orderMap[trimVal(item.class_id).toLowerCase()] = nextOrder;
    if (item.sort_order !== nextOrder) {
      updates.push(sb.from('ws_imds_classification').update({ sort_order: nextOrder }).eq('id', item.id));
    }
  });

  (matList || []).forEach(item => {
    const nextOrder = orderMap[trimVal(item.class_id).toLowerCase()];
    if (nextOrder && item.sort_order !== nextOrder) {
      updates.push(sb.from('ws_imds_bpr_matrix').update({ sort_order: nextOrder }).eq('id', item.id));
    }
  });

  const failed = (await Promise.all(updates)).find(r => r?.error);
  if (failed) throw failed.error;
}

async function saveClsRecord() {
  if (clsIsSaving || !(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;

  const mode = document.getElementById('clsModalMode').value;
  const origClassId = trimVal(document.getElementById('clsModalOrigClassId').value);
  const classId = trimVal(document.getElementById('clsModalClassId').value);
  const classification = trimVal(document.getElementById('clsModalClassification').value);
  const definition = trimVal(document.getElementById('clsModalDefinition').value);
  const example = trimVal(document.getElementById('clsModalExample').value);
  const currentStatus = trimVal(document.getElementById('clsModalCurrentStatus').value) || 'Selectable';
  const remarks = trimVal(document.getElementById('clsModalRemarks').value);

  if (!classId) return setClsModalError('ID (Class ID) is required.');
  if (!classification) return setClsModalError('Classification is required.');

  const isDuplicate = clsRows.some(r => {
    const existingId = trimVal(r[0]).toLowerCase();
    return !(mode === 'edit' && existingId === origClassId.toLowerCase()) && existingId === classId.toLowerCase();
  });
  if (isDuplicate) return setClsModalError(`Class ID "${classId}" already exists.`);

  const ptMap = {};
  document.querySelectorAll('#clsModalPtGrid input[data-pt-code]').forEach(inp => {
    const code = trimVal(inp.getAttribute('data-pt-code')), val = trimVal(inp.value);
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

    const clsPayload = { class_id: classId, classification, definition: definition || null, example: example || null, current_status: currentStatus, remarks };
    if (mode === 'edit') {
      const { error } = await sb.from('ws_imds_classification').update(clsPayload).eq('class_id', origClassId);
      if (error) throw error;
      if (origClassId !== classId) {
        const { error: delOldErr } = await sb.from('ws_imds_bpr_matrix').delete().eq('class_id', origClassId);
        if (delOldErr) throw delOldErr;
      }
    } else {
      const { error } = await sb.from('ws_imds_classification').insert(clsPayload);
      if (error) throw error;
    }

    if (Object.keys(ptMap).length > 0) {
      const { data: existingMat, error: selErr } = await sb.from('ws_imds_bpr_matrix').select('id').eq('class_id', classId).maybeSingle();
      if (selErr) throw selErr;
      const { error: matErr } = existingMat?.id
        ? await sb.from('ws_imds_bpr_matrix').update({ pt_map: ptMap }).eq('id', existingMat.id)
        : await sb.from('ws_imds_bpr_matrix').insert({ class_id: classId, pt_map: ptMap });
      if (matErr) throw matErr;
    } else {
      const { error: matDelErr } = await sb.from('ws_imds_bpr_matrix').delete().eq('class_id', classId);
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
  if (clsIsSaving || !(typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin())) return;
  const origClassId = trimVal(document.getElementById('clsModalOrigClassId').value);
  if (!origClassId || !confirm(`Delete Classification "${origClassId}" and its BPR Matrix mapping?`)) return;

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
    const { error: matErr } = await sb.from('ws_imds_bpr_matrix').delete().eq('class_id', origClassId);
    if (matErr) throw matErr;
    const { error: clsErr } = await sb.from('ws_imds_classification').delete().eq('class_id', origClassId);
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
    if (delBtn) { delBtn.disabled = false; delBtn.textContent = '🗑️ Delete'; }
  }
}

Object.assign(window, {
  initImdsClassificationModule,
  updateClsAdminUI,
  fetchClassificationData,
  clearClsIndexedDB,
  toggleClsDropdown,
  onClsTextFilter,
  resetClsFilters,
  openClsPtGuideModal,
  closeClsPtGuideModal,
  downloadClassificationExcel,
  openClsEditModal,
  closeClsEditModal,
  saveClsRecord,
  deleteClsRecord
});