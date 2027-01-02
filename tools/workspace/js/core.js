/* =========================================================================
   GLOBAL CONFIGURATION, COMMON UI ENGINE & USER AUTHENTICATION
   ========================================================================= */
window.SUPABASE_URL = 'https://vdsgczytxokselfcqwmu.supabase.co';
window.SUPABASE_ANON_KEY = 'sb_publishable_f9KlMLyja2kwFzqlUZfl0Q_HyXCGik5';

const USER_PROFILE_KEY = 'a2mds_user_profile';
const DEVICE_ID_KEY = 'a2mds_device_id';
const PALETTE = ['#16a34a', '#0284c7', '#ea580c', '#dc2626', '#7c3aed', '#059669', '#d97706', '#2563eb', '#db2777', '#4b5563', '#0d9488', '#e11d48'];

const SHARED_REFRESH_ICON_SVG = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="23 4 23 10 17 10"/><polyline points="1 20 1 14 7 14"/><path d="M3.51 9a9 9 0 0 1 14.85-3.36L23 10M1 14l4.64 4.36A9 9 0 0 0 20.49 15"/></svg>';

window.WS_ACTION_ICONS = {
  edit: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>',
  trash: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6v14a2 2 0 0 1-2 2H7a2 2 0 0 1-2-2V6m3 0V4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2"/><line x1="10" y1="11" x2="10" y2="17"/><line x1="14" y1="11" x2="14" y2="17"/></svg>',
  download: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="7 10 12 15 17 10"/><line x1="12" y1="15" x2="12" y2="3"/></svg>',
  contact: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M16 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="8.5" cy="7" r="4"/><line x1="20" y1="8" x2="20" y2="14"/><line x1="23" y1="11" x2="17" y2="11"/></svg>',
  replace: SHARED_REFRESH_ICON_SVG,
  sync: SHARED_REFRESH_ICON_SVG,
  copy: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="9" y="9" width="13" height="13" rx="2" ry="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>',
  folder: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 19a2 2 0 0 1-2 2H4a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h5l2 3h9a2 2 0 0 1 2 2z"/></svg>',
  lock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>',
  key: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 2l-2 2m-7.61 7.61a5.5 5.5 0 1 1-7.778 7.778 5.5 5.5 0 0 1 7.777-7.777zm0 0L15.5 7.5m0 0l3 3L22 7l-3-3m-3.5 3.5L19 4"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M22 11.08V12a10 10 0 1 1-5.93-9.14"/><polyline points="22 4 12 14.01 9 11.01"/></svg>',
  log: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>',
  report: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/><polyline points="10 9 9 9 8 9"/></svg>'
};

function getOrCreateWorkspaceDeviceId() {
  const createId = () => (window.crypto && typeof window.crypto.randomUUID === 'function')
    ? window.crypto.randomUUID()
    : `dev_${Date.now()}_${Math.random().toString(36).slice(2, 11)}`;
  try {
    let deviceId = localStorage.getItem(DEVICE_ID_KEY);
    if (!deviceId) {
      deviceId = createId();
      localStorage.setItem(DEVICE_ID_KEY, deviceId);
    }
    return deviceId;
  } catch (e) {
    return createId();
  }
}

const WORKSPACE_DEVICE_ID = getOrCreateWorkspaceDeviceId();

const supabaseClient = (window.supabase && typeof window.supabase.createClient === 'function')
  ? window.supabase.createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
      global: {
        headers: {
          'x-device-id': WORKSPACE_DEVICE_ID
        }
      }
    })
  : null;
window.supabaseClient = supabaseClient;

// =========================================================================
// 1. GLOBAL CORE UTILITIES (전역 공통 유틸리티 일원화)
// =========================================================================
function escapeHtml(str) {
  return str == null
    ? ''
    : String(str)
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
}

function escapeHtmlAttr(str) {
  return escapeHtml(str);
}

function trimVal(val) {
  return val === undefined || val === null ? '' : String(val).trim();
}

function cleanVal(val) {
  const s = trimVal(val);
  return (!s || s === '-') ? '' : s;
}

function getStatusBadge(status) {
  const s = cleanVal(status);
  if (!s) return '';
  return s === 'Conformant'
    ? '<span class="text-conformant-green">Conformant</span>'
    : `<span class="text-body font-normal">${escapeHtml(s)}</span>`;
}

function getCahraBadge(cahra) {
  const c = cleanVal(cahra);
  if (!c || c === '(blank)') return '';
  return `<span class="text-body font-normal">${escapeHtml(c)}</span>`;
}

function renderClickableContent(val) {
  const s = cleanVal(val);
  if (!s) return '';
  return escapeHtml(s).replace(
    /(https?:\/\/[^\s<]+)/g,
    '<a href="$1" target="_blank" rel="noopener noreferrer" class="text-info font-normal" style="text-decoration:underline;">$1</a>'
  );
}

function formatKstTimestampDetailed(rawTs) {
  let dateObj = !rawTs ? new Date() : (rawTs instanceof Date ? rawTs : new Date(String(rawTs).trim()));
  if (isNaN(dateObj.getTime())) dateObj = new Date();
  if (typeof rawTs === 'string' && /^\d{4}-\d{2}-\d{2}\s+\d{2}:\d{2}:\d{2}\s+KST$/i.test(rawTs.trim())) return rawTs.trim();

  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Seoul', year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit', hour12: false
  }).formatToParts(dateObj);
  const p = t => parts.find(x => x.type === t)?.value || '00';
  return `${p('year')}-${p('month')}-${p('day')} ${p('hour')}:${p('minute')}:${p('second')} KST`;
}

function formatKstDateTime(rawTs) {
  return formatKstTimestampDetailed(rawTs).replace(/\s+KST$/i, '');
}

function getKstTimestamp() {
  return formatKstTimestampDetailed(new Date());
}

function getKstDateOnly() {
  return formatKstTimestampDetailed(new Date()).slice(0, 10);
}

function toggleSection(bodyId, iconId, openDisplay = 'block') {
  const body = document.getElementById(bodyId);
  const icon = iconId ? document.getElementById(iconId) : null;
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? openDisplay : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
}

async function copyTextToClipboard(text, el, ev) {
  if (ev) ev.stopPropagation();
  const clean = trimVal(text);
  if (!clean || clean === '-' || clean === 'Unknown / Not in Master DB' || clean === 'Unknown') return;
  try {
    if (navigator.clipboard?.writeText) {
      await navigator.clipboard.writeText(clean);
    } else {
      const temp = document.createElement('textarea');
      temp.value = clean;
      temp.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(temp);
      temp.select();
      document.execCommand('copy');
      document.body.removeChild(temp);
    }
    if (el) {
      el.classList.add('copy-success');
      setTimeout(() => el.classList.remove('copy-success'), 900);
    }
  } catch (e) {
    console.warn('Copy error:', e);
  }
}

async function copyFormattedTableToClipboard(headers, rowsData, btn = null, origHtml = '') {
  if (!rowsData || !rowsData.length) return false;
  let tableHtml = `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse; font-family:'Pretendard','Inter',sans-serif,Arial; font-size:12px; color:#334155; border:1px solid #cbd5e1; width:100%;">
    <thead style="background-color:#f8fafc;">
      <tr>${headers.map(h => `<th style="border:1px solid #cbd5e1; padding:7px 8px; font-weight:600; color:#0f172a; text-align:center;">${escapeHtml(h)}</th>`).join('')}</tr>
    </thead>
    <tbody>`;

  rowsData.forEach((r, i) => {
    const bg = (i % 2 === 1) ? '#fafafa' : '#ffffff';
    tableHtml += `<tr style="background-color:${bg};">`;
    r.forEach((cellVal, colIdx) => {
      const header = String(headers[colIdx] || '');
      let align = 'center';
      let styleStr = 'border:1px solid #cbd5e1;';
      if (/facility|country|vendor|name|remarks|notes|source|driver/i.test(header)) align = 'left';
      if (header === 'CID' || header === 'CAS') styleStr += " font-family:'Consolas',monospace; color:#0284c7; font-weight:600;";
      else if (header.includes('Status')) {
        const statusColor = (cellVal === 'Conformant') ? '#16a34a' : '#334155';
        styleStr += ` color:${statusColor}; font-weight:500;`;
      }
      tableHtml += `<td style="${styleStr} text-align:${align};">${escapeHtml(cellVal)}</td>`;
    });
    tableHtml += '</tr>';
  });
  tableHtml += '</tbody></table>';

  let plainText = headers.join('\t') + '\n';
  rowsData.forEach(r => { plainText += r.join('\t') + '\n'; });

  try {
    if (navigator.clipboard?.write) {
      await navigator.clipboard.write([
        new ClipboardItem({
          'text/html': new Blob([tableHtml], { type: 'text/html' }),
          'text/plain': new Blob([plainText], { type: 'text/plain' })
        })
      ]);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(plainText);
    }
    if (btn) {
      btn.innerHTML = '✓ Copied!';
      btn.style.color = '#16a34a';
      setTimeout(() => {
        btn.innerHTML = origHtml || '📋 Copy';
        btn.style.color = '';
      }, 1500);
    }
    return true;
  } catch (err) {
    console.warn('Table copy error:', err);
    return false;
  }
}

// =========================================================================
// 2. COMMON INDEXEDDB, MULTISELECT DROPDOWN & PAGINATION ENGINES
// =========================================================================
function createIdbStore(dbName, version = 1, storeName = 'data') {
  const open = () => new Promise(res => {
    try {
      const req = indexedDB.open(dbName, version);
      req.onupgradeneeded = e => {
        const db = e.target.result;
        if (db.objectStoreNames.contains(storeName)) db.deleteObjectStore(storeName);
        db.createObjectStore(storeName, { keyPath: 'id' });
      };
      req.onsuccess = () => res(req.result);
      req.onerror = () => res(null);
    } catch (e) { res(null); }
  });

  return {
    open,
    async save(payload, key = 'all_data') {
      try {
        const db = await open();
        if (!db) return;
        const tx = db.transaction(storeName, 'readwrite');
        const st = tx.objectStore(storeName);
        st.clear();
        st.put({ id: key, ...payload });
      } catch (e) {}
    },
    async load(key = 'all_data') {
      try {
        const db = await open();
        if (!db) return null;
        return new Promise(res => {
          const req = db.transaction(storeName, 'readonly').objectStore(storeName).get(key);
          req.onsuccess = () => res(req.result || null);
          req.onerror = () => res(null);
        });
      } catch (e) { return null; }
    },
    async clear() {
      try {
        const db = await open();
        if (db) db.transaction(storeName, 'readwrite').objectStore(storeName).clear();
      } catch (e) {}
    }
  };
}

const WsDropdown = {
  _openEl: null,

  closeAll() {
    if (this._openEl) {
      this._openEl.classList.remove('show');
      this._openEl = null;
    }
    document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));
  },

  toggle(ddId, btnId, populateFn) {
    const dd = document.getElementById(ddId);
    const btn = document.getElementById(btnId);
    if (!dd || !btn) return;

    const isShowing = dd.classList.contains('show');
    this.closeAll();

    if (!isShowing) {
      if (typeof populateFn === 'function') populateFn(dd, btn);
      dd.style.visibility = 'hidden';
      dd.classList.add('show');
      this._openEl = dd;

      const r = btn.getBoundingClientRect();
      const ddHeight = dd.offsetHeight || 250;
      const ddWidth = dd.offsetWidth || 220;
      const spaceBelow = window.innerHeight - r.bottom - 8;
      const spaceAbove = r.top - 8;

      const top = (spaceBelow < ddHeight && spaceAbove > spaceBelow)
        ? Math.max(8, r.top - ddHeight - 4)
        : r.bottom + 4;
      const left = Math.max(10, Math.min(r.left, window.innerWidth - ddWidth - 10));

      dd.style.top = `${top}px`;
      dd.style.left = `${left}px`;
      dd.style.visibility = '';

      const searchInput = dd.querySelector('.multiselect-search-input');
      if (searchInput) searchInput.focus({ preventScroll: true });
    }
  },

  syncLabel(textId, selectedSet, chkAllId = '') {
    const cnt = selectedSet ? selectedSet.size : 0;
    const txt = document.getElementById(textId);
    if (txt) txt.textContent = cnt ? `${cnt} selected` : 'All';
    if (chkAllId) {
      const chkAll = document.getElementById(chkAllId);
      if (chkAll) chkAll.checked = !cnt;
    }
  },

  render(dd, { values = [], selectedSet = new Set(), chkAllId = '', onSelectAll, onSelectVisible, onToggle, formatLabel, isCheckedFn, searchable = 'auto', searchThreshold = 6 } = {}) {
    if (!dd) return;
    dd.innerHTML = '';

    const showSearch = searchable === true || (searchable !== false && values.length >= searchThreshold);
    let searchQuery = '';
    let searchInput = null;

    if (showSearch) {
      const searchWrap = document.createElement('div');
      searchWrap.className = 'multiselect-search-wrap';
      searchInput = document.createElement('input');
      searchInput.type = 'text';
      searchInput.className = 'multiselect-search-input';
      searchInput.placeholder = 'Search...';
      searchInput.autocomplete = 'off';
      searchInput.addEventListener('click', e => e.stopPropagation());
      searchInput.addEventListener('keydown', e => {
        if (e.key === 'Escape') this.closeAll();
      });
      searchWrap.appendChild(searchInput);
      dd.appendChild(searchWrap);
    }

    const allLabel = document.createElement('label');
    allLabel.className = 'multiselect-item';
    const allChk = document.createElement('input');
    allChk.type = 'checkbox';
    if (chkAllId) allChk.id = chkAllId;
    allChk.checked = !selectedSet.size;
    const allSpan = document.createElement('span');
    allSpan.textContent = '(Select All)';
    allLabel.append(allChk, allSpan);
    dd.appendChild(allLabel);

    const hr = document.createElement('hr');
    hr.className = 'multiselect-divider';
    dd.appendChild(hr);

    const itemEntries = [];
    values.forEach(val => {
      const itemLabel = document.createElement('label');
      itemLabel.className = 'multiselect-item';
      const chk = document.createElement('input');
      chk.type = 'checkbox';
      chk.value = val;
      chk.checked = typeof isCheckedFn === 'function' ? isCheckedFn(val) : selectedSet.has(val);
      const span = document.createElement('span');
      if (val === '(blank)') {
        span.innerHTML = '<span class="dropdown-blank">(blank)</span>';
      } else if (typeof formatLabel === 'function') {
        span.innerHTML = formatLabel(val);
      } else {
        span.textContent = val;
      }
      itemLabel.append(chk, span);
      dd.appendChild(itemLabel);
      itemEntries.push({ val, label: itemLabel, chk, searchText: String(val || '').toLowerCase() });
    });

    const emptyEl = document.createElement('div');
    emptyEl.className = 'multiselect-empty';
    emptyEl.textContent = 'No matching items';
    emptyEl.style.display = 'none';
    dd.appendChild(emptyEl);

    const getVisibleEntries = () => (searchQuery
      ? itemEntries.filter(e => e.searchText.includes(searchQuery))
      : itemEntries);

    const updateSelectAllState = () => {
      if (!searchQuery) {
        allLabel.style.display = '';
        hr.style.display = '';
        emptyEl.style.display = 'none';
        allSpan.textContent = '(Select All)';
        allChk.indeterminate = false;
        allChk.checked = !selectedSet.size;
        return;
      }
      const visible = getVisibleEntries();
      if (!visible.length) {
        allLabel.style.display = 'none';
        hr.style.display = 'none';
        emptyEl.style.display = '';
        allChk.indeterminate = false;
        allChk.checked = false;
        return;
      }
      allLabel.style.display = '';
      hr.style.display = '';
      emptyEl.style.display = 'none';
      allSpan.textContent = '(Select All Matching)';
      const checkedCount = visible.filter(e => e.chk.checked).length;
      allChk.checked = checkedCount === visible.length;
      allChk.indeterminate = checkedCount > 0 && checkedCount < visible.length;
    };

    allChk.addEventListener('change', () => {
      if (!searchQuery) {
        if (typeof onSelectAll === 'function') onSelectAll(allChk);
        updateSelectAllState();
        return;
      }
      const visible = getVisibleEntries();
      const targetChecked = allChk.checked;
      if (typeof onSelectVisible === 'function') {
        visible.forEach(e => { e.chk.checked = targetChecked; });
        onSelectVisible(visible.map(e => e.val), targetChecked);
      } else {
        visible.forEach(e => {
          if (e.chk.checked !== targetChecked) {
            e.chk.checked = targetChecked;
            if (typeof onToggle === 'function') onToggle(e.val, targetChecked, e.chk);
          }
        });
      }
      updateSelectAllState();
    });

    itemEntries.forEach(entry => {
      entry.chk.addEventListener('change', () => {
        if (typeof onToggle === 'function') onToggle(entry.val, entry.chk.checked, entry.chk);
        updateSelectAllState();
      });
    });

    if (searchInput) {
      searchInput.addEventListener('input', () => {
        searchQuery = searchInput.value.trim().toLowerCase();
        itemEntries.forEach(e => {
          e.label.style.display = (!searchQuery || e.searchText.includes(searchQuery)) ? '' : 'none';
        });
        updateSelectAllState();
      });
    }
  },

  matches(val, selectedSet, cleanFn = cleanVal) {
    if (!selectedSet || !selectedSet.size) return true;
    const s = cleanFn(val);
    return s ? selectedSet.has(s) : selectedSet.has('(blank)');
  },

  populate(dd, {
    rawValues = [],
    presetValues = null,
    selectedSet = new Set(),
    textId = '',
    chkAllId = '',
    onChange,
    onSync = null,
    formatLabel = null,
    splitRegex = null,
    cleanFn = cleanVal,
    includeBlank = true,
    pruneInvalid = true,
    searchable = 'auto',
    searchThreshold = 6,
    sortFn = (a, b) => a.localeCompare(b, undefined, { numeric: true })
  } = {}) {
    let values;
    if (Array.isArray(presetValues)) {
      values = presetValues.slice();
    } else {
      const uniqueSet = new Set();
      let hasBlank = false;
      rawValues.forEach(raw => {
        const s = cleanFn(raw);
        if (!s) {
          if (includeBlank) hasBlank = true;
        } else if (splitRegex) {
          const toks = s.split(splitRegex).map(t => t.trim()).filter(Boolean);
          if (!toks.length) {
            if (includeBlank) hasBlank = true;
          } else {
            toks.forEach(tok => uniqueSet.add(tok));
          }
        } else {
          uniqueSet.add(s);
        }
      });
      values = Array.from(uniqueSet);
      if (typeof sortFn === 'function') values.sort(sortFn);
      else values.sort();
      if (includeBlank && hasBlank) values.unshift('(blank)');
    }

    if (pruneInvalid) {
      const validSet = new Set(values);
      for (const v of selectedSet) if (!validSet.has(v)) selectedSet.delete(v);
    }

    const syncUI = (withChkAll = false) => {
      if (typeof onSync === 'function') onSync();
      else if (textId) this.syncLabel(textId, selectedSet, withChkAll ? chkAllId : '');
    };
    syncUI(false);

    this.render(dd, {
      values,
      selectedSet,
      chkAllId,
      formatLabel,
      searchable,
      searchThreshold,
      onSelectAll: chk => {
        selectedSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        syncUI(true);
        if (typeof onChange === 'function') onChange();
      },
      onSelectVisible: (visibleValues, checked) => {
        visibleValues.forEach(v => { checked ? selectedSet.add(v) : selectedSet.delete(v); });
        syncUI(true);
        if (typeof onChange === 'function') onChange();
      },
      onToggle: (val, checked) => {
        checked ? selectedSet.add(val) : selectedSet.delete(val);
        syncUI(true);
        if (typeof onChange === 'function') onChange();
      }
    });
  }
};

function buildPaginationBarHtml({
  pageSizeId = '',
  prevId = '',
  nextId = '',
  infoId = '',
  onPageSizeChange = '',
  onPrev = '',
  onNext = '',
  pageSize = 50,
  pageSizeOptions = [25, 50, 100],
  page = 1,
  totalPages = 1
}) {
  const optsHtml = pageSizeOptions
    .map(n => `<option value="${n}" ${Number(pageSize) === n ? 'selected' : ''}>${n}</option>`)
    .join('');

  return `
    <div class="flex-start pagination-size-wrap">
      <span>Show</span>
      <select ${pageSizeId ? `id="${pageSizeId}"` : ''} class="page-select" onchange="${onPageSizeChange}">
        ${optsHtml}
      </select>
      <span>per page</span>
    </div>
    <div class="pagination-controls">
      <button type="button" class="pagination-btn" ${prevId ? `id="${prevId}"` : ''} ${page <= 1 ? 'disabled' : ''} onclick="${onPrev}">◀ Prev</button>
      <span ${infoId ? `id="${infoId}"` : ''} class="pagination-info">Page ${page} of ${totalPages}</span>
      <button type="button" class="pagination-btn" ${nextId ? `id="${nextId}"` : ''} ${page >= totalPages ? 'disabled' : ''} onclick="${onNext}">Next ▶</button>
    </div>`;
}

function syncPaginationUI({ infoId, prevId, nextId, page, totalPages }) {
  const infoEl = document.getElementById(infoId);
  const prevEl = document.getElementById(prevId);
  const nextEl = document.getElementById(nextId);
  if (infoEl) infoEl.textContent = `Page ${page.toLocaleString()} of ${totalPages.toLocaleString()}`;
  if (prevEl) prevEl.disabled = page <= 1;
  if (nextEl) nextEl.disabled = page >= totalPages;
}

// =========================================================================
// 3. AUTHENTICATION STORE & SUPABASE PROFILE RESOLVER
// =========================================================================
const AuthStore = {
  get: k => { try { return sessionStorage.getItem(k) || ''; } catch (e) { return ''; } },
  set: (k, v) => { try { sessionStorage.setItem(k, v); } catch (e) {} },
  getJSON: k => { try { const r = sessionStorage.getItem(k); return r ? JSON.parse(r) : null; } catch (e) { return null; } },
  clear: () => {
    [USER_PROFILE_KEY, 'a2mds_unified_auth_key', 'a2mds_session_id', 'a2mds_data_sources', 'a2mds_auth_key', 'a2mds_auth_token'].forEach(k => {
      try { sessionStorage.removeItem(k); localStorage.removeItem(k); } catch (e) {}
    });
    try {
      Object.keys(localStorage).forEach(k => {
        if (k.startsWith('a2mds_minerals_cache_')) localStorage.removeItem(k);
      });
    } catch (e) {}
  }
};

const getStoredUserProfile = () => AuthStore.getJSON(USER_PROFILE_KEY);
const setStoredUserProfile = p => AuthStore.set(USER_PROFILE_KEY, JSON.stringify(p));
const clearStoredAuthKey = () => AuthStore.clear();

function validateStrongPassword(pw) {
  const s = String(pw || '');
  if (s.length < 8) return 'Password must be at least 8 characters long.';
  if (!/[A-Za-z]/.test(s) || !/\d/.test(s) || !/[^A-Za-z0-9\s]/.test(s)) {
    return 'Password must include letters, numbers, and special characters.';
  }
  return '';
}

function buildWorkspaceProfileFromSupabaseUser(sbUser) {
  if (!sbUser) return { valid: false, message: 'Invalid user session.' };

  const appMeta = sbUser.app_metadata || {};
  const userMeta = sbUser.user_metadata || {};
  const wsRole = trimVal(appMeta.ws_role).toLowerCase();

  if (wsRole !== 'admin' && wsRole !== 'user') {
    return { valid: false, message: 'Access denied: No Workspace permissions assigned to this account.' };
  }

  const wsStatus = trimVal(appMeta.ws_status || 'Active');
  if (wsStatus.toLowerCase() === 'locked') {
    return { valid: false, message: 'Account locked due to multiple failed login attempts. Please contact administrator.' };
  }
  if (wsStatus.toLowerCase() !== 'active') {
    return { valid: false, message: 'Your account is inactive. Please contact administrator.' };
  }

  const expiresAt = trimVal(appMeta.ws_expires_at);
  const fullName = [trimVal(userMeta.first_name), trimVal(userMeta.last_name)].filter(Boolean).join(' ')
    || (sbUser.email || '').split('@')[0]
    || 'User';

  return {
    valid: true,
    profile: {
      userId: sbUser.email || '',
      supabaseUid: sbUser.id,
      email: sbUser.email || '',
      name: fullName,
      company: trimVal(appMeta.company_name || 'a2MDS Consulting'),
      companyId: trimVal(appMeta.company_id),
      role: wsRole === 'admin' ? 'Admin' : 'User',
      allowedTabs: Array.isArray(appMeta.allowed_tabs) ? appMeta.allowed_tabs : [],
      expiresAt,
      mustChangePw: Boolean(appMeta.must_change_pw)
    }
  };
}

function getNormalizedAllowedTabs(user) {
  if (!user) return [];
  const raw = user.allowedTabs || user.allowed_tabs || user['Allowed Tabs'] || '';
  if (!raw) return [];
  return (Array.isArray(raw) ? raw : String(raw).split(','))
    .map(t => String(t).trim().toLowerCase())
    .filter(Boolean);
}

const ADMIN_ONLY_TABS = ['admin'];
const PAID_TABS = ['minerals', 'mdsdesk'];

function isWorkspaceAdmin(userObj = null) {
  const user = userObj || getStoredUserProfile();
  return Boolean(user?.role && trimVal(user.role).toLowerCase() === 'admin');
}

function canAccessTab(tabKey, userObj = null) {
  const key = trimVal(tabKey).toLowerCase();
  if (!key) return false;

  const user = userObj || getStoredUserProfile();
  if (!user) return false;

  if (isWorkspaceAdmin(user)) return true;
  if (ADMIN_ONLY_TABS.includes(key)) return false;

  const expiresAt = trimVal(user.expiresAt);
  if (PAID_TABS.includes(key) && expiresAt && expiresAt < getKstDateOnly()) {
    return false;
  }

  const allowed = getNormalizedAllowedTabs(user);
  return allowed.includes('all') || allowed.includes(key);
}

// =========================================================================
// 4. SUPABASE AUTHENTICATION & 2FA ACTIONS
// =========================================================================
window.__wsAuthenticated = false;
let authOverlayGuardObserver = null;

function enableAuthOverlayGuard() {
  window.__wsAuthenticated = true;
  const lockEl = document.getElementById('authLockOverlay');
  if (!lockEl) return;
  lockEl.style.display = 'none';

  if (authOverlayGuardObserver) authOverlayGuardObserver.disconnect();
  authOverlayGuardObserver = new MutationObserver(() => {
    if (window.__wsAuthenticated && lockEl.style.display !== 'none') {
      lockEl.style.display = 'none';
    }
  });
  authOverlayGuardObserver.observe(lockEl, { attributes: true, attributeFilter: ['style'] });
}

async function recordSupabaseLastLogin(userId) {
  if (!supabaseClient || !userId) return;
  try {
    const { error } = await supabaseClient.rpc('reset_ws_login_failure', {
      p_update_last_login: true
    });
    if (error) console.warn('Last login / failure reset warning:', error);
  } catch (e) {
    console.warn('Last login update warning:', e);
  }
}

async function logWorkspaceActivity({
  category = 'auth',
  action = '',
  projectId = null,
  targetLabel = '',
  details = '',
  companyId = null,
  profileOverride = null
} = {}) {
  if (!window.supabaseClient || !action) return;
  try {
    const prof = profileOverride || getStoredUserProfile() || {};
    const uid = prof.supabaseUid || (await window.supabaseClient.auth.getUser())?.data?.user?.id;
    const email = trimVal(prof.email).toLowerCase();
    if (!uid || !email) return;
    await window.supabaseClient.from('ws_activities_log').insert([{
      company_id: companyId || prof.companyId || null,
      user_id: uid,
      user_email: email,
      user_name: trimVal(prof.name || [prof.firstName, prof.lastName].filter(Boolean).join(' ')) || null,
      category: category === 'project' ? 'project' : 'auth',
      action: trimVal(action),
      project_id: projectId ? trimVal(projectId) : null,
      target_label: trimVal(targetLabel) || null,
      details: trimVal(details) || null
    }]);
  } catch (e) {
    console.warn('Activity log warning:', e);
  }
}

async function openMyActivityLogModal() {
  let modal = document.getElementById('modalWsMyActivityLog');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalWsMyActivityLog';
    modal.className = 'modal-overlay';
    modal.onclick = e => { if (e.target.id === 'modalWsMyActivityLog') modal.style.display = 'none'; };
    modal.innerHTML = `
      <div class="modal-card modal-card-flex" style="max-width:560px; width:94%;" onclick="event.stopPropagation()">
        <div class="modal-header-row">
          <h3 class="modal-title-text">🕒 Activities Log</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalWsMyActivityLog').style.display='none'">&times;</button>
        </div>
        <div class="modal-scroll-body">
          <div class="text-xs text-muted" style="margin-bottom:8px;">Recent sign-in, sign-out, and password security events (last 20 records).</div>
          <div class="table-wrapper" style="max-height:360px; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" id="tblWsMyActivityLog">
              <thead>
                <tr>
                  <th class="data-table-th ws-nosort" style="width:34%;">Time (KST)</th>
                  <th class="data-table-th ws-nosort" style="width:28%;">Event</th>
                  <th class="data-table-th ws-nosort" style="width:38%;">Details</th>
                </tr>
              </thead>
              <tbody id="tbodyWsMyActivityLog"></tbody>
            </table>
          </div>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="document.getElementById('modalWsMyActivityLog').style.display='none'">Close</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  const tbody = document.getElementById('tbodyWsMyActivityLog');
  if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="empty-state-row text-sm text-muted">Loading...</td></tr>';
  modal.style.display = 'flex';

  try {
    const prof = getStoredUserProfile() || {};
    if (!window.supabaseClient || !prof.supabaseUid) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="empty-state-row text-sm text-muted">No session found.</td></tr>';
      return;
    }
    const { data, error } = await window.supabaseClient
      .from('ws_activities_log')
      .select('created_at, action, details')
      .eq('category', 'auth')
      .eq('user_id', prof.supabaseUid)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;

    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) {
      if (tbody) tbody.innerHTML = '<tr><td colspan="3" class="empty-state-row text-sm text-muted">No activity records yet.</td></tr>';
      return;
    }
    const ACTION_LABELS = {
      LOGIN: 'Sign In',
      LOGOUT: 'Sign Out',
      PASSWORD_CHANGED: 'Password Changed'
    };
    if (tbody) {
      tbody.innerHTML = rows.map(r => {
        const ts = formatKstTimestampDetailed(r.created_at).replace(/\s*KST$/i, '');
        const label = ACTION_LABELS[r.action] || r.action || '-';
        const detail = cleanVal(r.details) || '-';
        return `
          <tr>
            <td class="data-cell cell-center font-mono text-xs text-muted">${escapeHtml(ts)}</td>
            <td class="data-cell cell-center text-sm">${escapeHtml(label)}</td>
            <td class="data-cell cell-left cell-ellipsis text-sm text-muted" title="${escapeHtmlAttr(detail)}">${escapeHtml(detail)}</td>
          </tr>`;
      }).join('');
    }
  } catch (err) {
    if (tbody) tbody.innerHTML = `<tr><td colspan="3" class="empty-state-row text-sm text-danger">${escapeHtml(err?.message || 'Failed to load activity log.')}</td></tr>`;
  }
}

async function executeLogout(reason = '') {
  stopIdleSessionMonitor();
  window.__wsAuthenticated = false;
  if (authOverlayGuardObserver) {
    authOverlayGuardObserver.disconnect();
    authOverlayGuardObserver = null;
  }

  if (reason) {
    try { sessionStorage.setItem('ws_logout_reason', reason); } catch (_) {}
  }

  // Record LOGOUT before revoking JWT (capped at 600ms so logout never hangs)
  await Promise.race([
    logWorkspaceActivity({
      category: 'auth',
      action: 'LOGOUT',
      details: reason === 'idle_timeout' ? 'Auto sign-out (30m inactivity)' : 'Manual sign-out'
    }),
    new Promise(r => setTimeout(r, 600))
  ]);

  const lockEl = document.getElementById('authLockOverlay');
  if (lockEl) lockEl.style.display = 'flex';

  clearStoredAuthKey();

  if (supabaseClient) {
    try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) { console.warn('Supabase signOut warning:', e); }
  }

  const dbs = ['clearSubstIndexedDB', 'clearAppIndexedDB', 'clearSmelterIndexedDB'];
  await Promise.allSettled(dbs.filter(fn => typeof window[fn] === 'function').map(fn => window[fn]()));
  window.location.reload();
}

// =========================================================================
// 4B. 30-MINUTE IDLE SESSION TIMEOUT MONITOR (SEC-07)
// =========================================================================
const WS_IDLE_TIMEOUT_MS = 30 * 60 * 1000;
const WS_IDLE_WARNING_MS = 28 * 60 * 1000;
const WS_IDLE_STORAGE_KEY = 'ws_last_activity_at';
let _wsIdleCheckTimer = null;
let _wsIdleCountdownTimer = null;
let _wsIdleLastWriteAt = 0;
let _wsIdleListenersBound = false;

function readLastActivityTs() {
  try {
    const raw = Number(localStorage.getItem(WS_IDLE_STORAGE_KEY));
    if (Number.isFinite(raw) && raw > 0) return raw;
  } catch (_) {}
  return Date.now();
}

function recordIdleActivity(force = false) {
  if (!window.__wsAuthenticated) return;
  const now = Date.now();
  if (!force && (now - _wsIdleLastWriteAt < 15000)) return;
  _wsIdleLastWriteAt = now;
  try { localStorage.setItem(WS_IDLE_STORAGE_KEY, String(now)); } catch (_) {}
}

function hideIdleWarningModal() {
  if (_wsIdleCountdownTimer) {
    clearInterval(_wsIdleCountdownTimer);
    _wsIdleCountdownTimer = null;
  }
  const modal = document.getElementById('modalWsIdleWarning');
  if (modal) modal.style.display = 'none';
}

function showIdleWarningModal() {
  let modal = document.getElementById('modalWsIdleWarning');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalWsIdleWarning';
    modal.className = 'modal-overlay';
    modal.style.zIndex = '1000002';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:420px; width:92%;">
        <div class="modal-header-row">
          <h3 class="modal-title-text">⏱️ Session Expiring Soon</h3>
        </div>
        <p id="lblWsIdleWarningMsg" class="text-body text-sm" style="margin:0 0 14px; line-height:1.55;"></p>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="executeLogout('idle_timeout')">Logout Now</button>
          <button type="button" class="btn-act btn-save-all" id="btnWsIdleStaySignedIn" onclick="staySignedInFromIdleWarning()">Stay Signed In</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  const updateCountdownText = () => {
    const leftSec = Math.max(0, Math.ceil((WS_IDLE_TIMEOUT_MS - (Date.now() - readLastActivityTs())) / 1000));
    const mm = Math.floor(leftSec / 60);
    const ss = String(leftSec % 60).padStart(2, '0');
    const lbl = document.getElementById('lblWsIdleWarningMsg');
    if (lbl) {
      lbl.textContent = `Your session will expire in ${mm}:${ss} due to inactivity. Click "Stay Signed In" to continue working.`;
    }
    if (leftSec <= 0) {
      hideIdleWarningModal();
      executeLogout('idle_timeout');
    }
  };

  if (modal.style.display !== 'flex') {
    modal.style.display = 'flex';
    updateCountdownText();
    if (_wsIdleCountdownTimer) clearInterval(_wsIdleCountdownTimer);
    _wsIdleCountdownTimer = setInterval(updateCountdownText, 1000);
  }
}

function staySignedInFromIdleWarning() {
  recordIdleActivity(true);
  hideIdleWarningModal();
}

function checkIdleSessionTimeout() {
  if (!window.__wsAuthenticated) return;
  const elapsed = Date.now() - readLastActivityTs();
  if (elapsed >= WS_IDLE_TIMEOUT_MS) {
    hideIdleWarningModal();
    executeLogout('idle_timeout');
  } else if (elapsed >= WS_IDLE_WARNING_MS) {
    showIdleWarningModal();
  } else {
    hideIdleWarningModal();
  }
}

function handleIdleUserEvent() {
  const modal = document.getElementById('modalWsIdleWarning');
  if (modal && modal.style.display === 'flex') return; // require explicit Stay Signed In click while warning is open
  recordIdleActivity(false);
}

function startIdleSessionMonitor() {
  recordIdleActivity(true);
  if (!_wsIdleListenersBound) {
    _wsIdleListenersBound = true;
    ['click', 'keydown', 'mousedown', 'mousemove', 'scroll', 'touchstart'].forEach(ev => {
      window.addEventListener(ev, handleIdleUserEvent, { passive: true });
    });
    window.addEventListener('storage', e => {
      if (e.key === WS_IDLE_STORAGE_KEY && window.__wsAuthenticated) {
        checkIdleSessionTimeout();
      }
    });
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible' && window.__wsAuthenticated) {
        checkIdleSessionTimeout();
      }
    });
  }
  if (_wsIdleCheckTimer) clearInterval(_wsIdleCheckTimer);
  _wsIdleCheckTimer = setInterval(checkIdleSessionTimeout, 10000);
}

function stopIdleSessionMonitor() {
  if (_wsIdleCheckTimer) {
    clearInterval(_wsIdleCheckTimer);
    _wsIdleCheckTimer = null;
  }
  hideIdleWarningModal();
}

let pending2faContext = null;

async function checkDevice2faStatus() {
  if (!supabaseClient) return false;
  try {
    const { data, error } = await supabaseClient.functions.invoke('verify-device-2fa', {
      body: { action: 'check' }
    });
    return !error && Boolean(data?.valid);
  } catch (e) {
    console.warn('Device 2FA check warning:', e);
    return false;
  }
}

function showAuthStepOtp(email) {
  const stepCred = document.getElementById('authStepCredentials');
  const stepOtp = document.getElementById('authStepOtp');
  const targetEl = document.getElementById('authOtpTargetEmail');
  const otpInput = document.getElementById('authOtpInput');
  const errBox = document.getElementById('authErrorMsg');

  if (targetEl) targetEl.textContent = email;
  if (otpInput) otpInput.value = '';
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
  if (stepCred) stepCred.style.display = 'none';
  if (stepOtp) stepOtp.style.display = 'block';
  setTimeout(() => otpInput?.focus(), 50);
}

let pendingResetEmail = '';

function setAuthNotice(errBox, html, isSuccess = false) {
  if (!errBox) return;
  errBox.style.color = isSuccess ? 'var(--primary-green)' : '';
  errBox.innerHTML = html;
  errBox.style.display = 'block';
}

function clearAuthNotice(errBox) {
  if (!errBox) return;
  errBox.style.display = 'none';
  errBox.style.color = '';
  errBox.innerHTML = '';
}

function hideAllAuthSteps() {
  ['authStepCredentials', 'authStepOtp', 'authStepResetRequest', 'authStepResetVerify'].forEach(id => {
    const el = document.getElementById(id);
    if (el) el.style.display = 'none';
  });
}

async function resetAuthToCredentials(preserveNotice = false) {
  pending2faContext = null;
  pendingResetEmail = '';
  if (supabaseClient) {
    try { await supabaseClient.auth.signOut({ scope: 'local' }); } catch (e) {}
  }
  const stepCred = document.getElementById('authStepCredentials');
  const pwInput = document.getElementById('authPasswordInput');
  const otpInput = document.getElementById('authOtpInput');
  const resetOtpInput = document.getElementById('authResetOtpInput');
  const resetNewPw = document.getElementById('authResetNewPassword');
  const resetConfPw = document.getElementById('authResetConfirmPassword');
  const errBox = document.getElementById('authErrorMsg');

  if (otpInput) otpInput.value = '';
  if (pwInput) pwInput.value = '';
  if (resetOtpInput) resetOtpInput.value = '';
  if (resetNewPw) resetNewPw.value = '';
  if (resetConfPw) resetConfPw.value = '';
  if (!preserveNotice) clearAuthNotice(errBox);

  hideAllAuthSteps();
  if (stepCred) stepCred.style.display = 'block';
  setTimeout(() => document.getElementById('authUserIdInput')?.focus(), 50);
}

function openPasswordResetFlow() {
  const errBox = document.getElementById('authErrorMsg');
  const loginEmail = document.getElementById('authUserIdInput')?.value.trim().toLowerCase() || '';
  const resetEmailInput = document.getElementById('authResetEmailInput');

  pendingResetEmail = '';
  clearAuthNotice(errBox);
  hideAllAuthSteps();

  const stepReq = document.getElementById('authStepResetRequest');
  if (stepReq) stepReq.style.display = 'block';
  if (resetEmailInput) {
    resetEmailInput.value = loginEmail;
    setTimeout(() => resetEmailInput.focus(), 50);
  }
}

async function sendPasswordResetOtp() {
  const emailInput = document.getElementById('authResetEmailInput');
  const errBox = document.getElementById('authErrorMsg');
  const btn = document.getElementById('authBtnSendResetOtp');
  const email = emailInput ? emailInput.value.trim().toLowerCase() : '';

  if (!email) {
    setAuthNotice(errBox, 'Please enter your registered Email.');
    emailInput?.focus();
    return;
  }
  if (!supabaseClient) {
    setAuthNotice(errBox, 'Authentication client failed to initialize. Please refresh.');
    return;
  }

  if (btn) { btn.textContent = 'Checking...'; btn.disabled = true; }
  clearAuthNotice(errBox);

  try {
    const { data: elig, error: rpcErr } = await supabaseClient.rpc('check_ws_password_reset_eligible', { p_email: email });
    if (rpcErr) {
      setAuthNotice(errBox, 'Unable to verify account status. Please retry.');
      return;
    }

    if (!elig?.eligible) {
      if (elig?.reason === 'locked') {
        setAuthNotice(
          errBox,
          'Account locked due to 5 failed login attempts. Password reset is restricted—please <a href="https://a2mds.com/contact" target="_blank" rel="noopener noreferrer" style="color:inherit; text-decoration:underline; font-weight:700;">contact administrator</a>.'
        );
      } else {
        setAuthNotice(errBox, 'This email address is not registered.');
      }
      return;
    }

    if (btn) btn.textContent = 'Sending Code...';
    const { error: otpErr } = await supabaseClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }
    });

    if (otpErr) {
      setAuthNotice(errBox, `Failed to send verification code: ${escapeHtml(otpErr.message)}`);
      return;
    }

    pendingResetEmail = email;
    const targetEl = document.getElementById('authResetTargetEmail');
    if (targetEl) targetEl.textContent = email;

    ['authResetOtpInput', 'authResetNewPassword', 'authResetConfirmPassword'].forEach(id => {
      const el = document.getElementById(id);
      if (el) el.value = '';
    });

    hideAllAuthSteps();
    const stepVerify = document.getElementById('authStepResetVerify');
    if (stepVerify) stepVerify.style.display = 'block';
    setTimeout(() => document.getElementById('authResetOtpInput')?.focus(), 50);
  } catch (e) {
    console.error('Password reset request error:', e);
    setAuthNotice(errBox, 'Connection error. Please retry.');
  } finally {
    if (btn) { btn.textContent = 'Send Verification Code'; btn.disabled = false; }
  }
}

async function resendPasswordResetOtp() {
  const errBox = document.getElementById('authErrorMsg');
  const btn = document.getElementById('authBtnResendResetOtp');
  if (!pendingResetEmail || !supabaseClient) {
    await resetAuthToCredentials();
    return;
  }

  if (btn) { btn.textContent = 'Sending...'; btn.disabled = true; }
  clearAuthNotice(errBox);

  try {
    const { error } = await supabaseClient.auth.signInWithOtp({
      email: pendingResetEmail,
      options: { shouldCreateUser: false }
    });
    if (error) {
      setAuthNotice(errBox, escapeHtml(error.message || 'Failed to resend code.'));
    } else {
      setAuthNotice(errBox, 'A new verification code has been sent to your email.', true);
    }
  } catch (e) {
    setAuthNotice(errBox, 'Connection error while resending code.');
  } finally {
    if (btn) { btn.textContent = 'Resend Code'; btn.disabled = false; }
  }
}

async function executePasswordResetVerify() {
  const otpInput = document.getElementById('authResetOtpInput');
  const newPwInput = document.getElementById('authResetNewPassword');
  const confPwInput = document.getElementById('authResetConfirmPassword');
  const errBox = document.getElementById('authErrorMsg');
  const btn = document.getElementById('authBtnSubmitResetPw');

  const code = otpInput ? otpInput.value.trim() : '';
  const newPassword = newPwInput ? newPwInput.value.trim() : '';
  const confirmPassword = confPwInput ? confPwInput.value.trim() : '';

  if (!pendingResetEmail || !supabaseClient) {
    await resetAuthToCredentials();
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    setAuthNotice(errBox, 'Please enter the 6-digit numeric verification code.');
    otpInput?.focus();
    return;
  }
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) {
    setAuthNotice(errBox, pwErr);
    newPwInput?.focus();
    return;
  }
  if (newPassword !== confirmPassword) {
    setAuthNotice(errBox, 'New password and confirmation do not match.');
    confPwInput?.focus();
    return;
  }

  if (btn) { btn.textContent = 'Resetting...'; btn.disabled = true; }
  clearAuthNotice(errBox);

  try {
    const { error: verifyErr } = await supabaseClient.auth.verifyOtp({
      email: pendingResetEmail,
      token: code,
      type: 'email'
    });

    if (verifyErr) {
      setAuthNotice(errBox, escapeHtml(verifyErr.message || 'Invalid or expired verification code.'));
      if (otpInput) { otpInput.value = ''; otpInput.focus(); }
      return;
    }

    const { error: updErr } = await supabaseClient.auth.updateUser({ password: newPassword });
    if (updErr) {
      await supabaseClient.auth.signOut({ scope: 'local' });
      setAuthNotice(errBox, escapeHtml(updErr.message || 'Failed to reset password.'));
      return;
    }

    try {
      await supabaseClient.rpc('reset_ws_login_failure', { p_update_last_login: false });
      await supabaseClient.rpc('clear_ws_must_change_password');
      await supabaseClient.rpc('revoke_ws_2fa_devices', { p_keep_device_id: null });
      await logWorkspaceActivity({ category: 'auth', action: 'PASSWORD_CHANGED', details: 'Password reset via email OTP' });
    } catch (resetErr) {
      console.warn('Failure counter / flag reset warning:', resetErr);
    }

    const resetEmail = pendingResetEmail;
    await resetAuthToCredentials(true);
    const idInput = document.getElementById('authUserIdInput');
    if (idInput) idInput.value = resetEmail;
    setAuthNotice(errBox, 'Password reset successful. Please log in with your new password.', true);
    setTimeout(() => document.getElementById('authPasswordInput')?.focus(), 60);
  } catch (e) {
    console.error('Password reset verify error:', e);
    setAuthNotice(errBox, 'Connection error while resetting password. Please retry.');
  } finally {
    if (btn) { btn.textContent = 'Reset Password'; btn.disabled = false; }
  }
}

async function completeWorkspaceUnlock(sbUser) {
  const check = buildWorkspaceProfileFromSupabaseUser(sbUser);
  if (!check.valid) {
    await supabaseClient.auth.signOut({ scope: 'local' });
    return { ok: false, message: check.message };
  }

  const profile = check.profile;
  await enrichProfileFromWsProfiles(profile);
  setStoredUserProfile(profile);
  enableAuthOverlayGuard();
  startIdleSessionMonitor();
  recordSupabaseLastLogin(sbUser.id);
  logWorkspaceActivity({ category: 'auth', action: 'LOGIN', details: 'Workspace sign-in', profileOverride: profile });

  await initializeAuthorizedModules(profile);
  applyUserTabPermissions(profile, true);
  synchronizeAuthorizedData(profile, true);
  if (profile.mustChangePw) {
    openPasswordModal(true);
  }
  return { ok: true };
}

async function executeAuth() {
  const idInput = document.getElementById('authUserIdInput');
  const pwInput = document.getElementById('authPasswordInput');
  const email = idInput ? idInput.value.trim().toLowerCase() : '';
  const password = pwInput ? pwInput.value.trim() : '';
  const errBox = document.getElementById('authErrorMsg');

  if (!email || !password) {
    setAuthNotice(errBox, 'Please enter both Email and Password.');
    return;
  }
  if (!supabaseClient) {
    setAuthNotice(errBox, 'Authentication client failed to initialize. Please refresh.');
    return;
  }

  const btn = document.getElementById('authBtnSubmit');
  btn.textContent = 'Authenticating...';
  btn.disabled = true;
  clearAuthNotice(errBox);

  try {
    const resp = await fetch(`${SUPABASE_URL}/functions/v1/ws-login`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'apikey': SUPABASE_ANON_KEY,
        'x-device-id': WORKSPACE_DEVICE_ID
      },
      body: JSON.stringify({ email, password })
    });

    const loginRes = await resp.json().catch(() => ({}));

    if (!resp.ok || !loginRes?.success || !loginRes?.session || !loginRes?.user) {
      const resetHint = ' If you forgot your password, please use <strong>Forgot Password?</strong> above.';
      let errHtml = `${escapeHtml(loginRes?.error || 'Incorrect Email or Password.')}${resetHint}`;
      const failRes = loginRes?.failure;
      if (failRes?.tracked) {
        if (failRes.status === 'Locked') {
          errHtml = 'Account locked due to 5 failed login attempts. Please <a href="https://a2mds.com/contact" target="_blank" rel="noopener noreferrer" style="color:inherit; text-decoration:underline; font-weight:700;">contact administrator</a>.';
        } else if (typeof failRes.remaining === 'number' && failRes.remaining > 0) {
          errHtml = `Incorrect Email or Password. (${failRes.remaining} attempt(s) remaining before lock)${resetHint}`;
        }
      }
      setAuthNotice(errBox, errHtml);
      if (pwInput) pwInput.value = '';
      return;
    }

    const { error: sessErr } = await supabaseClient.auth.setSession({
      access_token: loginRes.session.access_token,
      refresh_token: loginRes.session.refresh_token
    });
    if (sessErr) {
      setAuthNotice(errBox, escapeHtml(sessErr.message || 'Failed to establish session.'));
      return;
    }

    const check = buildWorkspaceProfileFromSupabaseUser(loginRes.user);
    if (!check.valid) {
      await supabaseClient.auth.signOut({ scope: 'local' });
      if (errBox) { errBox.textContent = check.message; errBox.style.display = 'block'; }
      if (pwInput) pwInput.value = '';
      return;
    }

    // 24시간 이내 인증된 기기인지 서버 검증
    btn.textContent = 'Checking Device...';
    const isDeviceValid = await checkDevice2faStatus();
    if (isDeviceValid) {
      await completeWorkspaceUnlock(loginRes.user);
      return;
    }

    // 미인증 또는 만료 기기 -> 6자리 이메일 OTP 발송
    btn.textContent = 'Sending Verification Code...';
    const { error: otpErr } = await supabaseClient.auth.signInWithOtp({
      email,
      options: { shouldCreateUser: false }
    });

    if (otpErr) {
      await supabaseClient.auth.signOut({ scope: 'local' });
      if (errBox) { errBox.textContent = `Failed to send verification code: ${otpErr.message}`; errBox.style.display = 'block'; }
      return;
    }

    pending2faContext = { user: loginRes.user, email };
    showAuthStepOtp(email);
  } catch (e) {
    console.error('Auth error:', e);
    if (errBox) { errBox.textContent = 'Authentication connection error. Please retry.'; errBox.style.display = 'block'; }
  } finally {
    btn.textContent = 'Log in';
    btn.disabled = false;
  }
}

async function executeOtpVerify() {
  const otpInput = document.getElementById('authOtpInput');
  const errBox = document.getElementById('authErrorMsg');
  const btn = document.getElementById('authBtnVerifyOtp');
  const code = otpInput ? otpInput.value.trim() : '';

  if (!pending2faContext?.user || !supabaseClient) {
    await resetAuthToCredentials();
    return;
  }
  if (!/^\d{6}$/.test(code)) {
    if (errBox) { errBox.textContent = 'Please enter the 6-digit numeric verification code.'; errBox.style.display = 'block'; }
    otpInput?.focus();
    return;
  }

  if (btn) { btn.textContent = 'Verifying...'; btn.disabled = true; }
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }

  try {
    const { data, error } = await supabaseClient.functions.invoke('verify-device-2fa', {
      body: { action: 'verify', otp_token: code }
    });

    if (error || !data?.valid) {
      const msg = data?.error || 'Invalid or expired verification code.';
      if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; }
      if (otpInput) { otpInput.value = ''; otpInput.focus(); }
      return;
    }

    const { user } = pending2faContext;
    pending2faContext = null;
    await completeWorkspaceUnlock(user);
  } catch (e) {
    console.error('OTP verify error:', e);
    if (errBox) { errBox.textContent = 'Verification connection error. Please retry.'; errBox.style.display = 'block'; }
  } finally {
    if (btn) { btn.textContent = 'Verify & Unlock'; btn.disabled = false; }
  }
}

async function resendAuthOtp() {
  const errBox = document.getElementById('authErrorMsg');
  const btn = document.getElementById('authBtnResendOtp');
  if (!pending2faContext?.email || !supabaseClient) {
    await resetAuthToCredentials();
    return;
  }

  if (btn) { btn.textContent = 'Sending...'; btn.disabled = true; }
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }

  try {
    const { error } = await supabaseClient.auth.signInWithOtp({
      email: pending2faContext.email,
      options: { shouldCreateUser: false }
    });
    if (error) {
      if (errBox) { errBox.textContent = error.message || 'Failed to resend code.'; errBox.style.display = 'block'; }
    } else if (errBox) {
      errBox.style.color = 'var(--primary-green)';
      errBox.textContent = 'A new verification code has been sent to your email.';
      errBox.style.display = 'block';
      setTimeout(() => { errBox.style.color = ''; }, 4000);
    }
  } catch (e) {
    if (errBox) { errBox.textContent = 'Connection error while resending code.'; errBox.style.display = 'block'; }
  } finally {
    if (btn) { btn.textContent = 'Resend Code'; btn.disabled = false; }
  }
}

// =========================================================================
// 5. USER PASSWORD CHANGE HANDLERS
// =========================================================================
let isForcedPasswordChange = false;

function openPasswordModal(forced = false) {
  isForcedPasswordChange = Boolean(forced);
  const modal = document.getElementById('passwordModal');
  const errBox = document.getElementById('passwordModalErrorMsg');
  const curPw = document.getElementById('inputCurrentPassword');
  const newPw = document.getElementById('inputNewPassword');
  const confPw = document.getElementById('inputConfirmPassword');
  const closeX = document.getElementById('btnClosePasswordModalX');
  const cancelBtn = document.getElementById('btnCancelPasswordModal');
  const forceNotice = document.getElementById('passwordModalForceNotice');

  if (curPw) curPw.value = '';
  if (newPw) newPw.value = '';
  if (confPw) confPw.value = '';
  if (errBox) { errBox.style.display = 'none'; errBox.textContent = ''; }
  if (closeX) closeX.style.display = isForcedPasswordChange ? 'none' : '';
  if (cancelBtn) cancelBtn.style.display = isForcedPasswordChange ? 'none' : '';
  if (forceNotice) forceNotice.style.display = isForcedPasswordChange ? 'block' : 'none';

  if (modal) {
    modal.style.display = 'flex';
    setTimeout(() => curPw?.focus(), 50);
  }
}

function closePasswordModal(forceClose = false) {
  if (isForcedPasswordChange && !forceClose) return;
  const modal = document.getElementById('passwordModal');
  if (modal) modal.style.display = 'none';
}

async function executePasswordChange() {
  const user = getStoredUserProfile();
  const curPwInput = document.getElementById('inputCurrentPassword');
  const newPwInput = document.getElementById('inputNewPassword');
  const confPwInput = document.getElementById('inputConfirmPassword');
  const errBox = document.getElementById('passwordModalErrorMsg');
  const submitBtn = document.getElementById('btnSubmitPasswordChange');

  const currentPassword = curPwInput ? curPwInput.value.trim() : '';
  const newPassword = newPwInput ? newPwInput.value.trim() : '';
  const confirmPassword = confPwInput ? confPwInput.value.trim() : '';
  const showError = msg => { if (errBox) { errBox.textContent = msg; errBox.style.display = 'block'; } };

  if (!user?.email || !supabaseClient) return showError('Session invalid. Please refresh the page.');
  if (!currentPassword || !newPassword || !confirmPassword) return showError('Please fill in all password fields.');
  const pwErr = validateStrongPassword(newPassword);
  if (pwErr) return showError(pwErr);
  if (newPassword !== confirmPassword) return showError('New password and confirmation do not match.');
  if (currentPassword === newPassword) return showError('New password must be different from current password.');

  if (submitBtn) { submitBtn.textContent = 'Updating...'; submitBtn.disabled = true; }
  if (errBox) errBox.style.display = 'none';

  try {
    const { error: verifyErr } = await supabaseClient.auth.signInWithPassword({
      email: user.email,
      password: currentPassword
    });
    if (verifyErr) {
      showError('Current password is incorrect.');
      if (curPwInput) curPwInput.value = '';
      return;
    }

    const { error: updErr } = await supabaseClient.auth.updateUser({ password: newPassword });
    if (updErr) return showError(updErr.message || 'Failed to update password.');

    try {
      await supabaseClient.rpc('clear_ws_must_change_password');
      await supabaseClient.rpc('revoke_ws_2fa_devices', { p_keep_device_id: null });
      await logWorkspaceActivity({ category: 'auth', action: 'PASSWORD_CHANGED', details: 'Password updated by user' });
    } catch (flagErr) {
      console.warn('Clear must_change_pw / revoke 2FA warning:', flagErr);
    }

    isForcedPasswordChange = false;
    closePasswordModal(true);

    let doneModal = document.getElementById('passwordUpdatedModal');
    if (!doneModal) {
      doneModal = document.createElement('div');
      doneModal.id = 'passwordUpdatedModal';
      doneModal.className = 'modal-overlay';
      doneModal.innerHTML = `
        <div class="modal-card" style="max-width:400px; width:92%;">
          <div class="modal-header-row">
            <h3 class="modal-title-text">🔑 Password Updated</h3>
          </div>
          <p class="text-body text-base" style="margin:0; line-height:1.55;">
            Password successfully updated. Please log in again with your new password.
          </p>
          <div class="modal-footer-row">
            <button type="button" class="btn-act btn-save-all" id="btnConfirmPwUpdated">OK</button>
          </div>
        </div>`;
      document.body.appendChild(doneModal);
    }

    const confirmBtn = document.getElementById('btnConfirmPwUpdated');
    if (confirmBtn) confirmBtn.onclick = () => executeLogout();
    doneModal.style.display = 'flex';
    setTimeout(() => confirmBtn?.focus(), 50);
  } catch (e) {
    showError('Connection error while updating password. Please try again.');
  } finally {
    if (submitBtn) { submitBtn.textContent = 'Update Password'; submitBtn.disabled = false; }
  }
}

// =========================================================================
// 6. PERMISSION & VIEW CONTROLLER
// =========================================================================
async function enrichProfileFromWsProfiles(profile) {
  if (!supabaseClient || !profile?.supabaseUid) return profile;
  try {
    const { data } = await supabaseClient
      .from('ws_profiles')
      .select('first_name, last_name, company_name, company_id')
      .eq('user_id', profile.supabaseUid)
      .maybeSingle();

    if (data) {
      const fullName = [trimVal(data.first_name), trimVal(data.last_name)].filter(Boolean).join(' ');
      if (fullName) profile.name = fullName;
      if (trimVal(data.company_name)) profile.company = trimVal(data.company_name);
      if (trimVal(data.company_id)) profile.companyId = trimVal(data.company_id);
    }
  } catch (e) {
    console.warn('Profile enrichment warning:', e);
  }
  return profile;
}

function renderGnbAccountDropdown(user) {
  const wrap = document.getElementById('gnbAccountMenuWrap');
  const toggleBtn = document.getElementById('btnGnbAccountToggle');
  const menu = document.getElementById('gnbAccountDropdownMenu');
  if (!wrap || !toggleBtn || !menu) return;

  const isAdmin = isWorkspaceAdmin(user);
  const roleLabel = isAdmin ? 'Admin' : 'User';
  const displayName = escapeHtml(user?.name || user?.userId || 'User');
  const companyName = escapeHtml(user?.company || 'a2MDS Consulting');
  const emailText = escapeHtml(user?.email || user?.userId || '');

  toggleBtn.innerHTML = `👤 Account <span class="gnb-role-pill ${isAdmin ? 'admin' : 'user'}">${roleLabel}</span> ▾`;
  menu.innerHTML = `
    <div class="gnb-account-profile-box">
      <div class="gnb-account-name">${displayName}</div>
      <div class="gnb-account-meta">${companyName}</div>
      ${emailText ? `<div class="gnb-account-meta">${emailText}</div>` : ''}
    </div>
    <div class="gnb-db-divider"></div>
    <button type="button" class="gnb-db-item gnb-account-action-btn" onclick="document.getElementById('gnbAccountDropdownMenu')?.classList.remove('show'); openPasswordModal();">
      <span>🔑 Change PW</span>
    </button>
    <button type="button" class="gnb-db-item gnb-account-action-btn" onclick="document.getElementById('gnbAccountDropdownMenu')?.classList.remove('show'); openMyActivityLogModal();">
      <span>🕒 Activities Log</span>
    </button>
  `;
  wrap.style.display = 'inline-block';
  renderGnbExpiryIndicator(user);
}

async function renderGnbExpiryIndicator(user) {
  const btn = document.getElementById('btnGnbExpiryAlert');
  if (!btn) return;
  btn.style.display = 'none';
  btn.onclick = null;
  if (!user) return;

  const todayStr = getKstDateOnly();
  const toDayNum = ymd => {
    const m = String(ymd || '').slice(0, 10).match(/^(\d{4})-(\d{2})-(\d{2})$/);
    if (!m) return NaN;
    return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 86400000);
  };
  const todayNum = toDayNum(todayStr);

  if (isWorkspaceAdmin(user)) {
    if (!window.supabaseClient) return;
    try {
      const { data, error } = await window.supabaseClient
        .from('ws_profiles')
        .select('email, company_name, expires_at')
        .eq('status', 'Active')
        .not('expires_at', 'is', null);
      if (error || !Array.isArray(data)) return;

      const expiring = data
        .map(u => {
          const exp = String(u.expires_at || '').slice(0, 10);
          const diff = toDayNum(exp) - todayNum;
          return { email: u.email || '', company: u.company_name || '', exp, diff };
        })
        .filter(item => !Number.isNaN(item.diff) && item.diff <= 60)
        .sort((a, b) => a.diff - b.diff);

      if (!expiring.length) return;

      const lines = expiring.slice(0, 8).map(item => {
        const tag = item.diff < 0 ? 'Expired' : (item.diff === 0 ? 'Today' : `D-${item.diff}`);
        const label = item.company ? `${item.company} (${item.email})` : item.email;
        return `${label}: ${item.exp} (${tag})`;
      });
      if (expiring.length > 8) lines.push(`+${expiring.length - 8} more...`);

      btn.textContent = `⏳ Expiring: ${expiring.length}`;
      btn.setAttribute('data-tooltip', `Accounts expiring within 60 days:\n${lines.join('\n')}\nClick to open Admin > Users`);
      btn.onclick = () => {
        switchView('admin');
        if (typeof switchAdminSubTab === 'function') switchAdminSubTab('wsUsers');
      };
      btn.style.display = 'inline-flex';
    } catch (e) {
      console.warn('Expiry indicator check warning:', e);
    }
    return;
  }

  const expStr = String(user.expiresAt || '').slice(0, 10);
  if (!expStr) return;
  const daysLeft = toDayNum(expStr) - todayNum;
  if (Number.isNaN(daysLeft) || daysLeft < 0 || daysLeft > 60) return;

  btn.textContent = daysLeft === 0 ? '⏳ Expires today' : `⏳ Expires in ${daysLeft}d`;
  btn.setAttribute('data-tooltip', `Subscription expires on ${expStr}. Click to request renewal.`);
  btn.onclick = () => openSupportInquiryModal('support');
  btn.style.display = 'inline-flex';
}

function isMineralsDemoMode(userObj = null) {
  const user = userObj || getStoredUserProfile();
  if (!user) return false;
  return !canAccessTab('minerals', user);
}

function isMdsdeskDemoMode(userObj = null) {
  const user = userObj || getStoredUserProfile();
  if (!user) return false;
  return !canAccessTab('mdsdesk', user);
}

function applyUserTabPermissions(user, skipInitialSync = false) {
  let firstVisibleTab = '';

  document.querySelectorAll('.gnb-tab-btn').forEach(btn => {
    const tabKey = (btn.getAttribute('data-tab') || '').toLowerCase();
    const canView = canAccessTab(tabKey, user);
    if (tabKey === 'minerals' && user && !canView) {
      btn.style.display = 'inline-flex';
      btn.textContent = 'Minerals 🔒';
      btn.setAttribute('data-tooltip', 'Minerals (PRO) — Sample Demo Preview');
    } else if (tabKey === 'mdsdesk' && user && !canView) {
      btn.style.display = 'inline-flex';
      btn.textContent = 'MDSDesk 🔒';
      btn.setAttribute('data-tooltip', 'MDSDesk (PRO) — Coming Soon');
    } else {
      btn.style.display = canView ? 'inline-flex' : 'none';
      if (tabKey === 'minerals') {
        btn.textContent = 'Minerals';
        btn.removeAttribute('data-tooltip');
      } else if (tabKey === 'mdsdesk') {
        btn.textContent = 'MDSDesk';
        btn.removeAttribute('data-tooltip');
      }
      if (canView && !firstVisibleTab) firstVisibleTab = tabKey;
    }
  });

  renderGnbAccountDropdown(user);

  if (typeof updateChemhubAdminUI === 'function') updateChemhubAdminUI(user);
  if (firstVisibleTab) switchView(firstVisibleTab, skipInitialSync);
}

function toggleGnbAccountDropdown(e) {
  if (e) e.stopPropagation();
  const menu = document.getElementById('gnbAccountDropdownMenu');
  if (!menu) return;
  WsDropdown.closeAll();
  menu.classList.toggle('show');
}

const _lazyInitializedModules = new Set();

function ensureModuleInitializedOnce(fnName) {
  if (_lazyInitializedModules.has(fnName) || typeof window[fnName] !== 'function') return Promise.resolve();
  _lazyInitializedModules.add(fnName);
  return Promise.resolve(window[fnName]()).catch(e => {
    _lazyInitializedModules.delete(fnName);
    console.warn(`Module init error (${fnName}):`, e);
  });
}

async function initializeAuthorizedModules(_profile) {
  // UX-03: Reset lazy module registry; actual module init runs on-demand in switchView() for the active tab only
  _lazyInitializedModules.clear();
}

function synchronizeAuthorizedData(userOrTabs, forceAll = false) {
  const user = typeof userOrTabs === 'object' && !Array.isArray(userOrTabs) ? userOrTabs : { allowedTabs: userOrTabs };

  // UX-03: Only sync the currently active tab on initial unlock/visibility; other tabs load lazily on switchView()
  const activePanel = document.querySelector('.tab-view-panel.active');
  const activeKey = activePanel ? activePanel.id.replace(/^view/i, '').toLowerCase() : '';

  const neededKeys = new Set();
  if (activeKey === 'chemhub') neededKeys.add('chemhub');
  else if (activeKey === 'imds') neededKeys.add('imds');
  else if (activeKey === 'smelter') neededKeys.add('smelter');
  else if (activeKey === 'minerals') neededKeys.add('smelter'); // Minerals needs Smelter master DB
  else if (!activeKey) neededKeys.add('chemhub');

  const syncMap = [
    { key: 'chemhub', fn: 'syncSubstanceData', checkLoaded: () => Boolean(window.substanceDataset?.length) },
    { key: 'imds', fn: 'fetchApplicationData', checkLoaded: () => Boolean(window.applicationDataset?.length) },
    { key: 'smelter', fn: 'fetchSmelterData', checkLoaded: () => Boolean(window.consolidatedDataStore?.length) }
  ];

  syncMap.forEach(m => {
    if (!neededKeys.has(m.key)) return;
    if (canAccessTab(m.key, user) && typeof window[m.fn] === 'function') {
      try {
        if (forceAll || !m.checkLoaded || !m.checkLoaded()) {
          window[m.fn]();
        }
      } catch (e) {
        console.warn(`Sync error on ${m.key}:`, e);
      }
    }
  });
}

function switchView(tabKey, skipSync = false) {
  const normalizedKey = trimVal(tabKey).toLowerCase();
  const isDemoMinerals = normalizedKey === 'minerals' && isMineralsDemoMode();
  const isPreviewMdsdesk = normalizedKey === 'mdsdesk' && isMdsdeskDemoMode();
  if (!canAccessTab(normalizedKey) && !isDemoMinerals && !isPreviewMdsdesk) return;

  document.querySelectorAll('.gnb-tab-btn').forEach(btn => btn.classList.remove('active'));
  document.querySelectorAll('.tab-view-panel').forEach(p => p.classList.remove('active'));

  const capKey = normalizedKey.charAt(0).toUpperCase() + normalizedKey.slice(1);
  document.getElementById(`btnTab${capKey}`)?.classList.add('active');
  document.getElementById(`view${capKey}`)?.classList.add('active');

  try {
    if (normalizedKey === 'chemhub') {
      if (typeof updateChemhubAdminUI === 'function') updateChemhubAdminUI();
      if (!document.querySelector('#viewChemhub .smelter-sub-pane.active')) {
        const firstBtn = document.getElementById('btnSubstTabMaster');
        if (typeof switchSubstSubTab === 'function') switchSubstSubTab('master', firstBtn);
        else firstBtn?.click();
      }
      ensureModuleInitializedOnce('initSubstanceModule').then(() => {
        if (!skipSync && typeof syncSubstanceData === 'function') syncSubstanceData('', !window.substanceDataset?.length);
      });
    } else if (normalizedKey === 'imds') {
      if (!_lazyInitializedModules.has('initApplicationModule')) {
        ensureModuleInitializedOnce('initApplicationModule');
      } else if (!skipSync && !window.applicationDataset?.length && typeof fetchApplicationData === 'function') {
        fetchApplicationData();
      }
    } else if (normalizedKey === 'smelter') {
      if (!document.querySelector('#viewSmelter .smelter-sub-pane.active')) {
        const firstBtn = document.getElementById('btnSmelterTabMaster');
        if (typeof switchSmelterSubTab === 'function') switchSmelterSubTab('master', firstBtn);
        else firstBtn?.click();
      }

      if (!_lazyInitializedModules.has('initSmelterModule')) {
        ensureModuleInitializedOnce('initSmelterModule');
      } else if (!skipSync && !window.consolidatedDataStore?.length && typeof fetchSmelterData === 'function') {
        fetchSmelterData();
      } else {
        if (typeof updateSmelterDashboardCounts === 'function') updateSmelterDashboardCounts();
        if (typeof renderSmelterCurrentPage === 'function') renderSmelterCurrentPage();
      }
    } else if (normalizedKey === 'minerals') {
      if (isDemoMinerals) {
        if (!window.mineralsInitialized && typeof window.initMineralsDemoModule === 'function') {
          window.mineralsInitialized = true;
          window.initMineralsDemoModule();
        }
      } else {
        if (!_lazyInitializedModules.has('initSmelterModule')) {
          ensureModuleInitializedOnce('initSmelterModule');
        } else if (!skipSync && !window.consolidatedDataStore?.length && typeof fetchSmelterData === 'function') {
          fetchSmelterData();
        }
        if (typeof loadSavedCahraConfig === 'function') loadSavedCahraConfig();
        if (typeof loadSavedUserSocsConfig === 'function') loadSavedUserSocsConfig();
        if (typeof updateCahraModalUI === 'function') updateCahraModalUI();
        if (typeof updateMergedSocsSet === 'function') updateMergedSocsSet();
        if (!window.mineralsInitialized && typeof window.initMineralsModule === 'function') {
          window.mineralsInitialized = true;
          window.initMineralsModule();
        }
      }
    } else if (normalizedKey === 'admin') {
      if (isWorkspaceAdmin() && typeof initAdminModule === 'function') initAdminModule();
    }
  } catch (e) {
    console.error(`Error switching to tab ${tabKey}:`, e);
  }
}

// =========================================================================
// 6B. DYNAMIC LIBRARY LOADER (UX-06) & IN-APP SUPPORT MODAL
// =========================================================================
let _excelJsLoadPromise = null;
function loadExternalScriptOnce(src, integrity = '') {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[src="${src}"]`);
    if (existing) {
      if (existing.dataset.loaded === '1') return resolve();
      existing.addEventListener('load', () => resolve(), { once: true });
      existing.addEventListener('error', () => reject(new Error(`Failed to load ${src}`)), { once: true });
      return;
    }
    const s = document.createElement('script');
    s.src = src;
    s.async = true;
    if (integrity) {
      s.integrity = integrity;
      s.crossOrigin = 'anonymous';
    }
    s.onload = () => { s.dataset.loaded = '1'; resolve(); };
    s.onerror = () => reject(new Error(`Failed to load ${src}`));
    document.head.appendChild(s);
  });
}

async function ensureExcelJsLoaded() {
  if (typeof window.ExcelJS !== 'undefined' && typeof window.saveAs !== 'undefined') return true;
  if (!_excelJsLoadPromise) {
    _excelJsLoadPromise = Promise.all([
      typeof window.ExcelJS === 'undefined'
        ? loadExternalScriptOnce(
            'https://cdn.jsdelivr.net/npm/exceljs@4.4.0/dist/exceljs.min.js',
            'sha384-Pqp51FUN2/qzfxZxBCtF0stpc9ONI6MYZpVqmo8m20SoaQCzf+arZvACkLkirlPz'
          )
        : Promise.resolve(),
      typeof window.saveAs === 'undefined'
        ? loadExternalScriptOnce(
            'https://cdn.jsdelivr.net/npm/file-saver@2.0.5/dist/FileSaver.min.js',
            'sha384-PlRSzpewlarQuj5alIadXwjNUX+2eNMKwr0f07ShWYLy8B6TjEbm7ZlcN/ScSbwy'
          )
        : Promise.resolve()
    ]).catch(err => {
      _excelJsLoadPromise = null;
      throw err;
    });
  }
  await _excelJsLoadPromise;
  return true;
}

function getActiveWorkspaceTabLabel() {
  const activeBtn = document.querySelector('.gnb-tab-btn.active');
  if (activeBtn) return activeBtn.textContent.replace(/🔒/g, '').trim();
  const activePanel = document.querySelector('.tab-view-panel.active');
  return activePanel ? activePanel.id.replace(/^view/i, '') : 'Workspace';
}

let _supportModalMode = 'support';

function openSupportInquiryModal(mode = 'support') {
  _supportModalMode = mode === 'access' ? 'access' : 'support';
  const isAccess = _supportModalMode === 'access';
  const profile = getStoredUserProfile() || {};

  let modal = document.getElementById('modalWsSupportInquiry');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalWsSupportInquiry';
    modal.className = 'modal-overlay';
    modal.style.zIndex = '1000005';
    modal.onclick = e => { if (e.target.id === 'modalWsSupportInquiry') modal.style.display = 'none'; };
    modal.innerHTML = `
      <div class="modal-card modal-card-flex" style="max-width:520px; width:94%;" onclick="event.stopPropagation()">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblSupportModalTitle">💬 Contact Support &amp; Consulting</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalWsSupportInquiry').style.display='none'">&times;</button>
        </div>
        <div class="modal-scroll-body">
          <div class="modal-grid-2">
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">First Name *</label>
              <input type="text" id="inpSupportFirstName" placeholder="First name">
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Last Name *</label>
              <input type="text" id="inpSupportLastName" placeholder="Last name">
            </div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Company *</label>
              <input type="text" id="inpSupportCompany" placeholder="Company name">
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Email *</label>
              <input type="email" id="inpSupportEmail" placeholder="name@company.com">
            </div>
          </div>
          <div class="modal-field">
            <label class="text-sm font-medium text-muted" id="lblSupportMessageTitle">Message *</label>
            <textarea id="txtSupportMessage" rows="5" placeholder="Describe your question, technical issue, or consulting request..." style="width:100%; padding:8px 10px; border:1px solid var(--border-gray); border-radius:6px; font-family:inherit; font-size:0.875rem; resize:vertical;"></textarea>
          </div>
          <p id="lblSupportStatusMsg" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="document.getElementById('modalWsSupportInquiry').style.display='none'">Close</button>
          <button type="button" class="btn-act btn-save-all" id="btnSubmitSupportInquiry" onclick="submitSupportInquiryModal()">Send Inquiry</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  let firstName = trimVal(profile.firstName);
  let lastName = trimVal(profile.lastName);
  if (!firstName && !lastName && profile.name) {
    const parts = trimVal(profile.name).split(/\s+/);
    firstName = parts[0] || '';
    lastName = parts.slice(1).join(' ');
  }

  document.getElementById('lblSupportModalTitle').textContent = isAccess
    ? '🔑 Access Request'
    : '💬 Contact Support & Consulting';
  document.getElementById('lblSupportMessageTitle').textContent = isAccess
    ? 'Message (Optional)'
    : 'Message *';

  const txtMsg = document.getElementById('txtSupportMessage');
  if (txtMsg) {
    txtMsg.placeholder = isAccess
      ? 'Note: Please use company email instead of personal email for access requests.'
      : 'Describe your question, technical issue, or consulting request...';
    txtMsg.value = '';
  }

  const inpFirst = document.getElementById('inpSupportFirstName');
  const inpLast = document.getElementById('inpSupportLastName');
  const inpComp = document.getElementById('inpSupportCompany');
  const inpEmail = document.getElementById('inpSupportEmail');

  inpFirst.value = firstName;
  inpLast.value = lastName;
  inpComp.value = profile.company || profile.companyName || profile.company_name || '';
  inpEmail.value = profile.email || '';

  [inpFirst, inpLast, inpComp, inpEmail].forEach(el => {
    el.readOnly = !isAccess;
    el.style.background = isAccess ? '#ffffff' : '#f1f5f9';
    el.style.color = isAccess ? '' : 'var(--text-muted)';
  });

  const msgEl = document.getElementById('lblSupportStatusMsg');
  if (msgEl) { msgEl.style.display = 'none'; msgEl.textContent = ''; msgEl.style.color = ''; }

  const btn = document.getElementById('btnSubmitSupportInquiry');
  if (btn) {
    btn.disabled = false;
    btn.textContent = isAccess ? 'Request Access' : 'Send Inquiry';
  }

  modal.style.display = 'flex';
  setTimeout(() => {
    if (isAccess) document.getElementById('inpSupportFirstName')?.focus();
    else document.getElementById('txtSupportMessage')?.focus();
  }, 50);
}

async function submitSupportInquiryModal() {
  const isAccess = _supportModalMode === 'access';
  const firstName = trimVal(document.getElementById('inpSupportFirstName')?.value);
  const lastName = trimVal(document.getElementById('inpSupportLastName')?.value);
  const company = trimVal(document.getElementById('inpSupportCompany')?.value);
  const email = trimVal(document.getElementById('inpSupportEmail')?.value).toLowerCase();
  const rawMessage = trimVal(document.getElementById('txtSupportMessage')?.value);
  const sourcePage = isAccess ? 'Workspace - Access Request' : `Workspace - ${getActiveWorkspaceTabLabel()}`;
  const msgEl = document.getElementById('lblSupportStatusMsg');
  const btn = document.getElementById('btnSubmitSupportInquiry');

  const showMsg = (text, isOk = false) => {
    if (!msgEl) return;
    msgEl.textContent = text;
    msgEl.style.color = isOk ? 'var(--primary-green)' : '#dc2626';
    msgEl.style.display = 'block';
  };

  if (!firstName || !lastName) return showMsg('Please enter both First Name and Last Name.');
  if (!company) return showMsg('Please enter your Company name.');
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return showMsg('Please enter a valid Email address.');
  if (!isAccess && !rawMessage) return showMsg('Please enter your inquiry message.');
  if (!window.supabaseClient) return showMsg('Connection is not ready. Please refresh.');

  const fullName = [firstName, lastName].filter(Boolean).join(' ');
  const message = rawMessage || 'Workspace access request';

  if (btn) { btn.disabled = true; btn.textContent = 'Sending...'; }
  if (msgEl) msgEl.style.display = 'none';

  try {
    const { error } = await window.supabaseClient
      .from('ws_admin_inquiry')
      .insert([{
        company,
        name: fullName,
        email,
        source_page: sourcePage,
        message,
        status: 'New',
        contact_id: null,
        synced_at: null,
        admin_memo: null
      }]);
    if (error) throw error;

    showMsg(
      isAccess
        ? 'Your access request has been submitted. Our team will contact you shortly.'
        : 'Your inquiry has been submitted. Our team will respond shortly.',
      true
    );
    document.getElementById('txtSupportMessage').value = '';
    setTimeout(() => {
      const m = document.getElementById('modalWsSupportInquiry');
      if (m) m.style.display = 'none';
    }, 1400);
  } catch (err) {
    showMsg(err?.message || 'Failed to submit request. Please try again.');
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = isAccess ? 'Request Access' : 'Send Inquiry'; }
  }
}

function initGlobalTableHeaderSorting() {
  const NON_SORT_LABELS = new Set(['', 'no.', 'no', 'actions', 'action', 'check', 'select']);

  const extractCellSortValue = td => {
    if (!td) return '';
    const sel = td.querySelector('select');
    if (sel) return trimVal(sel.value || sel.options[sel.selectedIndex]?.text || '');
    const cidEl = td.querySelector('.clickable-cid');
    if (cidEl) return trimVal(cidEl.getAttribute('data-cid') || cidEl.textContent);
    const txt = trimVal(td.textContent).replace(/\s+/g, ' ');
    if (txt) return txt;
    return trimVal(td.getAttribute('title') || td.querySelector('[data-tooltip]')?.getAttribute('data-tooltip') || '');
  };

  const compareSortValues = (rawA, rawB, dir) => {
    const aEmpty = !rawA || rawA === '-';
    const bEmpty = !rawB || rawB === '-';
    if (aEmpty && bEmpty) return 0;
    if (aEmpty) return 1;
    if (bEmpty) return -1;

    const pctA = rawA.match(/(\d+(?:\.\d+)?)\s*%/);
    const pctB = rawB.match(/(\d+(?:\.\d+)?)\s*%/);
    if (pctA && pctB) {
      const diff = Number(pctA[1]) - Number(pctB[1]);
      if (diff !== 0) return dir === 'asc' ? diff : -diff;
    }

    const numA = Number(rawA.replace(/,/g, ''));
    const numB = Number(rawB.replace(/,/g, ''));
    if (!Number.isNaN(numA) && !Number.isNaN(numB) && /^[\d,.\-]+$/.test(rawA) && /^[\d,.\-]+$/.test(rawB)) {
      return dir === 'asc' ? (numA - numB) : (numB - numA);
    }

    const cmp = rawA.localeCompare(rawB, 'ko-KR', { numeric: true, sensitivity: 'base' });
    return dir === 'asc' ? cmp : -cmp;
  };

  document.addEventListener('click', e => {
    const th = e.target?.closest?.('table.data-table thead tr:first-child th.data-table-th');
    if (!th || e.target.closest('button, input, select, a, .ms-inline-icon')) return;

    const label = trimVal(th.textContent).replace(/\s+/g, ' ').toLowerCase();
    if (NON_SORT_LABELS.has(label)) return;

    const tr = th.parentElement;
    const table = th.closest('table.data-table');
    const tbody = table?.querySelector('tbody');
    if (!tr || !tbody) return;

    // Auto-clear sort indicator whenever table rows are externally re-rendered (filter/page/tab change)
    if (!tbody.dataset.wsSortObserved) {
      tbody.dataset.wsSortObserved = '1';
      const obs = new MutationObserver(() => {
        if (tbody.dataset.wsSorting === '1') return;
        Array.from(tr.children).forEach(h => h.classList.remove('ws-sort-asc', 'ws-sort-desc'));
      });
      obs.observe(tbody, { childList: true });
    }

    const thList = Array.from(tr.children);
    const colIdx = thList.indexOf(th);
    if (colIdx < 0) return;

    const dataRows = Array.from(tbody.querySelectorAll(':scope > tr')).filter(row => {
      if (row.children.length <= colIdx) return false;
      if (row.querySelector('td.empty-state-row, td[colspan]')) return false;
      return true;
    });
    if (dataRows.length < 2) return;

    // Preserve original DOM order once per rendered batch so 3rd click restores default order
    const hasOrigStamp = dataRows.every(r => r.dataset.wsOrigIdx !== undefined);
    if (!hasOrigStamp) {
      dataRows.forEach((r, idx) => { r.dataset.wsOrigIdx = String(idx); });
    }

    const nextDir = th.classList.contains('ws-sort-asc')
      ? 'desc'
      : (th.classList.contains('ws-sort-desc') ? 'none' : 'asc');

    thList.forEach(h => h.classList.remove('ws-sort-asc', 'ws-sort-desc'));
    if (nextDir === 'asc') th.classList.add('ws-sort-asc');
    else if (nextDir === 'desc') th.classList.add('ws-sort-desc');

    const firstHeaderLabel = trimVal(thList[0]?.textContent).toLowerCase();
    const hasSeqNoCol = firstHeaderLabel === 'no.' || firstHeaderLabel === 'no';
    const baseNo = hasSeqNoCol ? (parseInt(trimVal(dataRows[0]?.children[0]?.textContent), 10) || 1) : 1;

    const keyed = dataRows.map((row, idx) => ({
      row,
      idx,
      origIdx: parseInt(row.dataset.wsOrigIdx, 10) || 0,
      val: extractCellSortValue(row.children[colIdx])
    }));

    if (nextDir === 'none') {
      keyed.sort((a, b) => a.origIdx - b.origIdx);
    } else {
      keyed.sort((a, b) => {
        const c = compareSortValues(a.val, b.val, nextDir);
        return c !== 0 ? c : (a.origIdx - b.origIdx);
      });
    }

    const frag = document.createDocumentFragment();
    keyed.forEach((item, i) => {
      if (hasSeqNoCol && item.row.children[0]) {
        item.row.children[0].textContent = String(baseNo + i);
      }
      frag.appendChild(item.row);
    });
    tbody.dataset.wsSorting = '1';
    tbody.appendChild(frag);
    Promise.resolve().then(() => { delete tbody.dataset.wsSorting; });
  });
}

// =========================================================================
// 7. GLOBAL INITIALIZATION & EVENT LISTENERS
// =========================================================================
document.addEventListener('DOMContentLoaded', async () => {
  initGlobalTableHeaderSorting();
  const tip = document.getElementById('globalLogTooltip');
  let activeTipTarget = null;

  function hideGlobalTooltip() {
    if (!tip) return;
    activeTipTarget = null;
    tip.style.opacity = '0';
    tip.style.display = 'none';
    tip.classList.remove('pos-bottom', 'pos-top');
    tip.style.removeProperty('--arrow-left');
  }

  function migrateNativeTitles(startEl) {
    let el = startEl;
    while (el && el.nodeType === 1) {
      if (el.hasAttribute('title')) {
        const nativeTitle = el.getAttribute('title');
        if (nativeTitle && !el.hasAttribute('data-tooltip')) {
          el.setAttribute('data-tooltip', nativeTitle);
        }
        el.removeAttribute('title');
      }
      el = el.parentElement;
    }
  }

  document.addEventListener('mouseover', e => {
    if (!tip || !e.target || e.target.nodeType !== 1) return;
    migrateNativeTitles(e.target);

    const t = e.target.closest('[data-tooltip]');
    if (!t) {
      if (activeTipTarget) hideGlobalTooltip();
      return;
    }
    if (t === activeTipTarget && tip.style.display === 'block') return;

    const msg = t.getAttribute('data-tooltip');
    if (!msg) {
      if (activeTipTarget) hideGlobalTooltip();
      return;
    }

    const isRedundantCellTip =
      (t.classList.contains('cell-ellipsis') || t.matches('td, th, .ms-inline-remarks-display')) &&
      msg.trim() === (t.textContent || '').trim();
    if (isRedundantCellTip) {
      const checkEl = t.classList.contains('cell-ellipsis') ? t : (t.querySelector('.cell-ellipsis') || t);
      const isOverflowing = (checkEl.scrollWidth > checkEl.clientWidth + 1) || (checkEl.scrollHeight > checkEl.clientHeight + 1);
      if (!isOverflowing) {
        if (activeTipTarget) hideGlobalTooltip();
        return;
      }
    }

    activeTipTarget = t;
    tip.textContent = msg;
    tip.style.display = 'block';
    tip.style.opacity = '1';

    const r = t.getBoundingClientRect();
    const tr = tip.getBoundingClientRect();
    let top = r.top - tr.height - 8;
    let isBottom = false;

    if (top < 10) {
      top = r.bottom + 8;
      isBottom = true;
    }

    const triggerCenter = r.left + (r.width / 2);
    let left = triggerCenter - (tr.width / 2);
    left = Math.max(10, Math.min(left, window.innerWidth - tr.width - 10));

    const arrowLeft = Math.max(12, Math.min(triggerCenter - left, tr.width - 12));
    tip.style.setProperty('--arrow-left', `${arrowLeft}px`);

    tip.classList.toggle('pos-bottom', isBottom);
    tip.classList.toggle('pos-top', !isBottom);
    tip.style.top = `${top}px`;
    tip.style.left = `${left}px`;
  });

  document.addEventListener('mouseout', e => {
    if (!tip || !activeTipTarget) return;
    if (e.relatedTarget && activeTipTarget.contains(e.relatedTarget)) return;
    const nextTarget = e.relatedTarget?.nodeType === 1 ? e.relatedTarget.closest?.('[data-tooltip], [title]') : null;
    if (!nextTarget || nextTarget !== activeTipTarget) hideGlobalTooltip();
  });

  document.addEventListener('mousedown', () => {
    if (activeTipTarget) hideGlobalTooltip();
  });

  window.addEventListener('scroll', () => {
    if (activeTipTarget) hideGlobalTooltip();
  }, true);

  document.addEventListener('click', e => {
    if (WsDropdown._openEl && !e.target.closest('.multiselect-container')) {
      WsDropdown.closeAll();
    }
    if (!e.target.closest('#gnbAccountMenuWrap')) {
      document.getElementById('gnbAccountDropdownMenu')?.classList.remove('show');
    }
  });

  window.addEventListener('scroll', e => {
    if (!WsDropdown._openEl) return;
    if (e.target && e.target.closest && e.target.closest('.multiselect-dropdown')) return;
    WsDropdown.closeAll();
  }, true);

  let lastVisibilitySyncAt = Date.now();
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') {
      const profile = getStoredUserProfile();
      if (profile && (Date.now() - lastVisibilitySyncAt > 300000)) {
        lastVisibilitySyncAt = Date.now();
        synchronizeAuthorizedData(profile, false);
      }
    }
  });

  const lockEl = document.getElementById('authLockOverlay');

  if (supabaseClient) {
    const { data } = await supabaseClient.auth.getSession();
    const session = data?.session;

    if (session?.user) {
      const check = buildWorkspaceProfileFromSupabaseUser(session.user);
      const isDeviceValid = check.valid ? await checkDevice2faStatus() : false;

      if (check.valid && isDeviceValid) {
        const profile = check.profile;
        await enrichProfileFromWsProfiles(profile);
        setStoredUserProfile(profile);
        enableAuthOverlayGuard();
        startIdleSessionMonitor();
        await initializeAuthorizedModules(profile);
        applyUserTabPermissions(profile, true);
        synchronizeAuthorizedData(profile, false);
        if (profile.mustChangePw) {
          openPasswordModal(true);
        }
        return;
      } else {
        await supabaseClient.auth.signOut({ scope: 'local' });
        clearStoredAuthKey();
      }
    }
  }

  if (lockEl) lockEl.style.display = 'flex';
  try {
    const logoutReason = sessionStorage.getItem('ws_logout_reason');
    if (logoutReason === 'idle_timeout') {
      sessionStorage.removeItem('ws_logout_reason');
      setAuthNotice(document.getElementById('authErrorMsg'), 'Signed out automatically after 30 minutes of inactivity.');
    }
  } catch (_) {}
  setTimeout(() => document.getElementById('authUserIdInput')?.focus(), 50);
});

// =========================================================================
// 8. GLOBAL WINDOW EXPORTS
// =========================================================================
Object.assign(window, {
  validateStrongPassword,
  escapeHtml,
  escapeHtmlAttr,
  trimVal,
  cleanVal,
  getStatusBadge,
  getCahraBadge,
  renderClickableContent,
  formatKstTimestampDetailed,
  formatKstDateTime,
  getKstTimestamp,
  getKstDateOnly,
  toggleSection,
  copyTextToClipboard,
  copyFormattedTableToClipboard,
  createIdbStore,
  WsDropdown,
  buildPaginationBarHtml,
  syncPaginationUI,
  isWorkspaceAdmin,
  canAccessTab,
  isMineralsDemoMode,
  isMdsdeskDemoMode,
  executeAuth,
  executeOtpVerify,
  resendAuthOtp,
  resetAuthToCredentials,
  openPasswordResetFlow,
  sendPasswordResetOtp,
  resendPasswordResetOtp,
  executePasswordResetVerify,
  executeLogout,
  staySignedInFromIdleWarning,
  logWorkspaceActivity,
  openMyActivityLogModal,
  openPasswordModal,
  closePasswordModal,
  executePasswordChange,
  applyUserTabPermissions,
  synchronizeAuthorizedData,
  ensureExcelJsLoaded,
  openSupportInquiryModal,
  submitSupportInquiryModal,
  switchView,
  toggleGnbAccountDropdown
});