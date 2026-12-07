/**
 * a2MDS Assets Module - Family Wealth, Cashflow & Real Assets Analytics Engine
 * Sub-Tabs: Fixed Costs (Default) | Monthly Balance | Rent | Car
 */

const ASSETS_API_URL = window.APP_CONFIG?.ASSETS_API_URL || 'https://script.google.com/macros/s/AKfycbxH-IZXtuaSPWKimEHBilRjiMcXA4ntQkfBAjDXeOvEPV1EzfxtWkvMzvQw3SGbynn1tg/exec';

let assetsState = {
  currentSubTab: 'fixed',
  selectedMonthlyYear: null,
  isLoaded: false,
  data: {
    fixed: { headers: [], rows: [] },
    monthly: { headers: [], rows: [] },
    officetel: { headers: [], rows: [] },
    officetel_summary: { headers: [], rows: [] },
    car: { headers: [], rows: [] },
    principles: { headers: [], rows: [] }
  },
  filters: { fixed: {}, monthly: {}, officetel: {}, car: {} },
  multiFilters: { fixed: {}, monthly: {}, officetel: {}, car: {} },
  pagination: {
    fixed: { page: 1, pageSize: 50 },
    monthly: { page: 1, pageSize: 50 },
    officetel: { page: 1, pageSize: 50 },
    car: { page: 1, pageSize: 50 }
  }
};

const ASSETS_TAB_PANES = [
  { key: 'fixed', cap: 'Fixed', tabLabel: '📌 Fixed Costs', title: 'Fixed Costs', hasSummaryBox: true },
  { key: 'monthly', cap: 'Monthly', tabLabel: '📊 Monthly Balance', title: 'Monthly Asset Overview', hasSummaryBox: false },
  { key: 'officetel', cap: 'Officetel', tabLabel: '🏢 Rent', title: 'Property Cash Flow', hasSummaryBox: true },
  { key: 'car', cap: 'Car', tabLabel: '🚗 Car', title: 'Vehicle Maintenance Log', hasSummaryBox: true }
];

const ASSETS_TABLE_CONFIGS = {
  fixed: {
    domPrefix: 'assetsFixed',
    noColClass: 'col-af-no',
    colConfigs: [
      { col: '구분', colClass: 'col-af-type', align: 'center' },
      { col: '지불자', colClass: 'col-af-payer', align: 'center', isDropdown: true },
      { col: '대상', colClass: 'col-af-target', align: 'center', isDropdown: true },
      { col: '사용처', colClass: 'col-af-merchant', align: 'left', isMultiline: true },
      { col: '분류', colClass: 'col-af-cat', align: 'center', isDropdown: true },
      { col: '금액', colClass: 'col-af-amount', align: 'right', isNumber: true },
      { col: '결제방식', colClass: 'col-af-method', align: 'center', isDropdown: true },
      { col: '메모', colClass: 'col-af-memo', align: 'left', isMultiline: true }
    ],
    excludeCols: ['활성여부'],
    sortDescending: false
  },
  monthly: {
    domPrefix: 'assetsMonthly',
    noColClass: 'col-am-no',
    colConfigs: [
      { col: '년-월', colClass: 'col-am-ym', align: 'center' },
      { col: '현금추가', colClass: 'col-am-add', align: 'right', isFloat: true },
      { col: '현금인출', colClass: 'col-am-withdraw', align: 'right', isFloat: true },
      { col: '투자원금', colClass: 'col-am-principal', align: 'right', isFloat: true },
      { col: '잔고(계좌)', colClass: 'col-am-balance', align: 'right', isFloat: true },
      { col: '평가손익', colClass: 'col-am-eval', align: 'right', isFloat: true },
      { col: '실현손익', colClass: 'col-am-realized', align: 'right', isFloat: true },
      { col: '누적손익', colClass: 'col-am-cum', align: 'right', isFloat: true },
      { col: '투자 노트', colClass: 'col-am-note', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  },
  officetel: {
    domPrefix: 'assetsOfficetel',
    noColClass: 'col-ao-no',
    colConfigs: [
      { col: '날짜', colClass: 'col-ao-date', align: 'center' },
      { col: '호실', colClass: 'col-ao-room', align: 'center', isDropdown: true },
      { col: '임차인', colClass: 'col-ao-tenant', align: 'center', isDropdown: true },
      { col: '항목(1)', colClass: 'col-ao-item1', align: 'center', isDropdown: true },
      { col: '항목(2)', colClass: 'col-ao-item2', align: 'left', isDropdown: true },
      { col: '비용', colClass: 'col-ao-cost', align: 'right', isNumber: true },
      { col: '상세', colClass: 'col-ao-detail', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  },
  car: {
    domPrefix: 'assetsCar',
    noColClass: 'col-ac-no',
    colConfigs: [
      { col: '날짜', colClass: 'col-ac-date', align: 'center' },
      { col: '차량', colClass: 'col-ac-car', align: 'center', isDropdown: true },
      { col: '마일리지(km)', colClass: 'col-ac-mileage', align: 'right', isNumber: true },
      { col: '이력', colClass: 'col-ac-history', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  }
};

// =========================================================================
// 0. AUTH HELPER & MODULE ENTRY
// =========================================================================
function getAssetsAuthKey() {
  const key = typeof getStoredAuthKey === 'function' ? getStoredAuthKey() : '';
  if (!key) document.getElementById('authLockOverlay')?.style.setProperty('display', 'flex');
  return key;
}

const toggleAssetsFixedSummary = () => toggleSection('assetsFixedSummaryBody', 'assetsFixedSummaryToggleIcon', 'grid');
const toggleAssetsOfficetelSummary = () => toggleSection('assetsOfficetelSummaryBody', 'assetsOfficetelSummaryToggleIcon', 'grid');

function initAssetsModule(forceReload = false) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const container = document.getElementById('assets-module');
  if (!container) return;
  if (!container.hasChildNodes() || forceReload) renderAssetsBase(container);
  if (assetsState.isLoaded && !forceReload) renderActiveTab();
  else loadAssetsData();
}

// =========================================================================
// 1. BASE LAYOUT
// =========================================================================
function renderAssetsBase(container) {
  const tabBtnsHtml = ASSETS_TAB_PANES.map((t, i) => `
    <button type="button" class="smelter-sub-tab-btn ${i === 0 ? 'active' : ''}" id="btnAssetsTab${t.cap}" onclick="switchAssetsSubTab('${t.key}')">${t.tabLabel}</button>
  `).join('');

  const panesHtml = ASSETS_TAB_PANES.map((t, i) => `
    <div id="assetsSubPane${t.cap}" class="smelter-sub-pane ${i === 0 ? 'active' : ''}" ${i > 0 ? 'style="display:none;"' : ''}>
      <div id="assets${t.cap}SummaryCard" class="${t.hasSummaryBox ? 'summary-section' : ''}" style="margin-bottom:14px;"></div>
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">${t.title} <span class="viewer-badge" id="assets${t.cap}BadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-action-soft" onclick="resetAssetsFilters('${t.key}')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="assets${t.cap}Table">
            <thead>
              <tr id="assets${t.cap}TableHeadRow"></tr>
              <tr id="assets${t.cap}TableFilterRow"></tr>
            </thead>
            <tbody id="assets${t.cap}TableBody"></tbody>
          </table>
        </div>
        <div class="pagination-bar" id="assets${t.cap}PaginationBar"></div>
      </div>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="smelter-sub-tabs-wrapper flex-between" style="margin-top:4px;">
      <div class="smelter-sub-tabs">${tabBtnsHtml}</div>
    </div>
    ${panesHtml}
  `;
}

// =========================================================================
// 2. DATA FETCH & SUB-TAB NAVIGATION
// =========================================================================
async function loadAssetsData() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const authKey = getAssetsAuthKey();
  if (!authKey) return;

  try {
    const res = await fetch(ASSETS_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ auth: authKey, action: 'getAssetsData' })
    });
    const json = await res.json();

    if (json.status === 'auth_failed') {
      if (typeof clearStoredAuthKey === 'function') clearStoredAuthKey();
      document.getElementById('authLockOverlay')?.style.setProperty('display', 'flex');
      return;
    }

    if (json.success && json.data) {
      const s = json.data.assets || json.data || {};
      assetsState.data.fixed = s.FIXED || s.fixed || { headers: [], rows: [] };
      assetsState.data.monthly = s.MONTHLY || s.monthly || { headers: [], rows: [] };
      assetsState.data.officetel = s.OFFICETEL || s.officetel || { headers: [], rows: [] };
      assetsState.data.officetel_summary = s.OFFICETEL_SUMMARY || s.officetel_summary || { headers: [], rows: [] };
      assetsState.data.car = s.CAR || s.car || { headers: [], rows: [] };
      assetsState.data.principles = s.PRINCIPLES || s.principles || { headers: [], rows: [] };

      assetsState.isLoaded = true;
      renderActiveTab();
    }
  } catch (err) {
    console.error('Failed to load assets data:', err);
  }
}

function switchAssetsSubTab(tabKey) {
  assetsState.currentSubTab = tabKey;
  ASSETS_TAB_PANES.forEach(t => {
    const btn = document.getElementById(`btnAssetsTab${t.cap}`);
    const pane = document.getElementById(`assetsSubPane${t.cap}`);
    const isActive = t.key === tabKey;
    if (btn) btn.classList.toggle('active', isActive);
    if (pane) pane.style.display = isActive ? 'block' : 'none';
  });
  renderActiveTab();
}

function renderActiveTab() {
  const tab = assetsState.currentSubTab;
  if (tab === 'fixed') renderFixedSummary();
  else if (tab === 'monthly') renderMonthlySummary();
  else if (tab === 'officetel') renderOfficetelSummary();
  else if (tab === 'car') renderCarSummary();

  const cfg = ASSETS_TABLE_CONFIGS[tab];
  if (cfg) renderTabTable(tab, cfg);
}

// =========================================================================
// 3. FORMATTERS
// =========================================================================
function parseNum(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const n = parseFloat(String(val).replace(/[^\d.-]/g, ''));
  return isNaN(n) ? 0 : n;
}

function cleanFloat(val) {
  const s = cleanVal(val);
  if (!s) return '';
  const n = parseNum(s);
  return isNaN(n) ? s : String(parseFloat(n.toFixed(2)));
}

function formatKmOrNumber(val) {
  const s = cleanVal(val);
  if (!s) return '';
  if (s === '???') return '???';
  return parseNum(s).toLocaleString('ko-KR');
}

function formatCheonmanToKorean(val) {
  const totalMan = Math.round(parseNum(val) * 1000);
  if (totalMan === 0) return '0원';
  const sign = totalMan < 0 ? '-' : '';
  const absMan = Math.abs(totalMan);
  const eok = Math.floor(absMan / 10000);
  const man = absMan % 10000;
  if (eok > 0 && man > 0) return `${sign}${eok.toLocaleString('ko-KR')}억 ${man.toLocaleString('ko-KR')}만`;
  if (eok > 0) return `${sign}${eok.toLocaleString('ko-KR')}억`;
  return `${sign}${man.toLocaleString('ko-KR')}만`;
}

// =========================================================================
// 4. SUMMARY CARDS & CHARTS
// =========================================================================
function renderFixedSummary() {
  const container = document.getElementById('assetsFixedSummaryCard');
  if (!container) return;

  const rows = (assetsState.data.fixed.rows || []).filter(r => String(r['활성여부'] || 'Y').toUpperCase() === 'Y');
  let expTotal = 0, incTotal = 0, jpExp = 0, jennyExp = 0;
  let allTarget = 0, jpTarget = 0, jennyTarget = 0, simonTarget = 0;

  rows.forEach(r => {
    const amt = parseNum(r['금액']);
    const type = trimVal(r['구분']);
    const payer = trimVal(r['지불자']);
    const target = trimVal(r['대상']);

    if (type === '수입') {
      incTotal += amt;
    } else {
      expTotal += amt;
      if (payer === 'JP') jpExp += amt;
      if (payer === 'Jenny') jennyExp += amt;
      if (target === 'All') allTarget += amt;
      else if (target === 'JP') jpTarget += amt;
      else if (target === 'Jenny') jennyTarget += amt;
      else if (target === 'Simon') simonTarget += amt;
    }
  });

  const netFixed = incTotal - expTotal;
  container.innerHTML = `
    <div class="summary-header accordion-header" onclick="toggleAssetsFixedSummary()">
      <h3 class="summary-title">
        <span>🏷️ 고정비용 현금흐름 요약</span>
        <span id="assetsFixedSummaryToggleIcon" class="accordion-icon">▼</span>
      </h3>
    </div>
    <div class="kpi-grid" id="assetsFixedSummaryBody" style="display:none; margin-top:14px;">
      <div class="kpi-card">
        <div class="kpi-card-header"><span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">월 고정지출 (Expense)</span></div>
        <div class="kpi-card-value kpi-val-red">₩${expTotal.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">Jenny: ₩${jennyExp.toLocaleString('ko-KR')} | JP: ₩${jpExp.toLocaleString('ko-KR')}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header"><span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">월 고정수입 (Income)</span></div>
        <div class="kpi-card-value kpi-val-green">₩${incTotal.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">메디팰리스 602호 &amp; 904호 월세</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header"><span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">순 고정 유출 (수입 - 지출)</span></div>
        <div class="kpi-card-value ${netFixed >= 0 ? 'kpi-val-green' : 'kpi-val-blue'}">₩${netFixed.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">실제 가계 순부담액</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header"><span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">대상별 지출 비중</span></div>
        <div style="display:grid; grid-template-columns:1fr 1fr; gap:6px 12px; margin-top:8px;">
          <div class="flex-between text-xs"><span class="text-muted font-semibold">공통</span><strong class="text-main font-bold">₩${allTarget.toLocaleString('ko-KR')}</strong></div>
          <div class="flex-between text-xs"><span class="text-muted font-semibold">JP</span><strong class="text-main font-bold">₩${jpTarget.toLocaleString('ko-KR')}</strong></div>
          <div class="flex-between text-xs"><span class="text-muted font-semibold">Jenny</span><strong class="text-main font-bold">₩${jennyTarget.toLocaleString('ko-KR')}</strong></div>
          <div class="flex-between text-xs"><span class="text-muted font-semibold">Simon</span><strong class="text-main font-bold">₩${simonTarget.toLocaleString('ko-KR')}</strong></div>
        </div>
      </div>
    </div>
  `;
}

function onMonthlyYearChange(year) {
  assetsState.selectedMonthlyYear = String(year);
  renderMonthlySummary();
}

function renderMonthlySummary() {
  const container = document.getElementById('assetsMonthlySummaryCard');
  if (!container) return;

  const allRows = assetsState.data.monthly.rows || [];
  if (!allRows.length) {
    container.innerHTML = '<div class="p-2 text-muted text-sm">월별자산현황 데이터가 존재하지 않습니다.</div>';
    return;
  }

  const yearSet = new Set();
  allRows.forEach(r => {
    const m = String(r['년-월'] || '').match(/(\d{4})/);
    if (m) yearSet.add(m[1]);
  });

  const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  if (!availableYears.length) {
    container.innerHTML = '<div class="p-2 text-muted text-sm">연도 정보를 파싱할 수 있는 데이터가 없습니다.</div>';
    return;
  }

  const currentYear = String(new Date().getFullYear());
  if (!assetsState.selectedMonthlyYear || !availableYears.includes(assetsState.selectedMonthlyYear)) {
    assetsState.selectedMonthlyYear = availableYears.includes(currentYear) ? currentYear : availableYears[0];
  }
  const selectedYear = assetsState.selectedMonthlyYear;

  const yearRows = allRows
    .filter(r => (String(r['년-월'] || '').match(/(\d{4})/) || [])[1] === selectedYear)
    .sort((a, b) => {
      const mA = parseInt((String(a['년-월'] || '').match(/(\d{1,2})\s*월/) || [])[1] || '0', 10);
      const mB = parseInt((String(b['년-월'] || '').match(/(\d{1,2})\s*월/) || [])[1] || '0', 10);
      return mA - mB;
    });

  const cashAddSum = yearRows.reduce((acc, r) => acc + parseNum(r['현금추가']), 0);
  const cashWithdrawSum = yearRows.reduce((acc, r) => acc + parseNum(r['현금인출']), 0);

  const getLatestNonEmpty = colName => {
    for (let i = yearRows.length - 1; i >= 0; i--) {
      if (cleanVal(yearRows[i][colName])) {
        return { val: parseNum(yearRows[i][colName]), month: String(yearRows[i]['년-월'] || '').replace(/^\d{4}년\s*/, '').trim() };
      }
    }
    return { val: 0, month: '-' };
  };

  const latestPrincipal = getLatestNonEmpty('투자원금');
  const latestBalance = getLatestNonEmpty('잔고(계좌)');

  const parseNullableNum = val => {
    const s = cleanVal(val);
    if (!s) return null;
    const n = parseFloat(s.replace(/[^\d.-]/g, ''));
    return isNaN(n) ? null : n;
  };

  const labels = yearRows.map(r => String(r['년-월'] || '').replace(/^\d{4}년\s*/, '').trim());
  const cumVals = yearRows.map(r => parseNullableNum(r['누적손익']));
  const evalVals = yearRows.map(r => parseNullableNum(r['평가손익']));
  const netVals = yearRows.map((_, i) =>
    (cumVals[i] !== null && evalVals[i] !== null) ? parseFloat((cumVals[i] + evalVals[i]).toFixed(2)) : null
  );

  const series = [
    { label: '순손익(누적+평가)', color: '#16a34a', isDashed: false, width: 2.0, vals: netVals },
    { label: '누적손익', color: '#f59e0b', isDashed: false, width: 1.4, vals: cumVals },
    { label: '평가손익', color: '#6366f1', isDashed: true, width: 1.3, vals: evalVals }
  ];

  let minVal = 0, maxVal = 0;
  series.forEach(s => s.vals.forEach(v => {
    if (v === null) return;
    if (v < minVal) minVal = v;
    if (v > maxVal) maxVal = v;
  }));

  if (maxVal === minVal) {
    maxVal = minVal + 1;
  } else {
    const padRange = (maxVal - minVal) * 0.15;
    maxVal = Math.ceil((maxVal + padRange) * 10) / 10;
    minVal = minVal < 0 ? Math.floor((minVal - padRange) * 10) / 10 : 0;
  }

  const w = 540, h = 165, padLeft = 62, padRight = 16, padTop = 12, padBottom = 24;
  const chartW = w - padLeft - padRight, chartH = h - padTop - padBottom;
  const getX = idx => labels.length <= 1 ? padLeft + chartW / 2 : padLeft + (chartW / (labels.length - 1)) * idx;
  const getY = val => padTop + chartH - ((val - minVal) / ((maxVal - minVal) || 1)) * chartH;

  let gridLines = '';
  for (let i = 0; i <= 4; i++) {
    const val = minVal + ((maxVal - minVal) / 4) * i;
    const y = getY(val);
    gridLines += `
      <line x1="${padLeft}" y1="${y}" x2="${w - padRight}" y2="${y}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="3,3" />
      <text x="${padLeft - 6}" y="${y + 3}" text-anchor="end" font-size="8.5" fill="#94a3b8">${formatCheonmanToKorean(val)}</text>`;
  }
  if (minVal < 0 && maxVal > 0) {
    gridLines += `<line x1="${padLeft}" y1="${getY(0)}" x2="${w - padRight}" y2="${getY(0)}" stroke="#94a3b8" stroke-width="1" />`;
  }

  const xLabels = labels.map((lbl, idx) => `<text x="${getX(idx)}" y="${h - 6}" text-anchor="middle" font-size="8.8" font-weight="500" fill="#64748b">${lbl}</text>`).join('');

  let paths = '', points = '';
  series.forEach(s => {
    const dParts = [];
    let drawing = false;
    s.vals.forEach((v, idx) => {
      if (v === null) { drawing = false; return; }
      const x = getX(idx), y = getY(v);
      dParts.push(drawing ? `L ${x} ${y}` : `M ${x} ${y}`);
      drawing = true;
      points += `<circle cx="${x}" cy="${y}" r="2.8" fill="#ffffff" stroke="${s.color}" stroke-width="${s.width}"><title>${selectedYear}년 ${labels[idx]} [${s.label}]: ${formatCheonmanToKorean(v)}</title></circle>`;
    });
    if (dParts.length) {
      paths += `<path d="${dParts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.width}" ${s.isDashed ? 'stroke-dasharray="3,3"' : ''} stroke-linecap="round" stroke-linejoin="round" />`;
    }
  });

  const legendHtml = series.map(s => `
    <div class="flex-start gap-1 font-semibold text-body" style="font-size:0.72rem; white-space:nowrap;">
      <span style="display:inline-block; width:14px; height:${s.isDashed ? '0px' : '3px'}; border-radius:2px; background:${s.isDashed ? 'transparent' : s.color}; ${s.isDashed ? 'border-top:2px dashed ' + s.color : ''}; flex-shrink:0;"></span>
      <span>${s.label}</span>
    </div>`).join('');

  const yearOptionsHtml = availableYears.map(y => `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}년</option>`).join('');

  const groupedPrinciples = {};
  (assetsState.data.principles.rows || []).forEach(r => {
    const title = trimVal(r['Title']), desc = trimVal(r['Description']);
    if (!title && !desc) return;
    if (!groupedPrinciples[title]) groupedPrinciples[title] = [];
    if (desc) groupedPrinciples[title].push(desc);
  });

  const groupEntries = Object.entries(groupedPrinciples);
  const principlesRowsHtml = groupEntries.length
    ? groupEntries.map(([title, descList]) => `
        <div class="bg-slate flex-start" style="align-items:stretch; border:1px solid var(--border-gray); border-radius:6px; overflow:hidden; min-height:48px;">
          <div class="flex-start font-bold text-main" style="width:140px; min-width:140px; background:#f1f5f9; border-right:1px solid var(--border-gray); padding:6px 10px; font-size:0.76rem; line-height:1.3;">${escapeHtml(title)}</div>
          <div class="flex-col gap-1 text-body" style="flex:1; padding:6px 12px; justify-content:center; font-size:0.75rem; line-height:1.35;">${descList.map(d => `<div>• ${escapeHtml(d)}</div>`).join('')}</div>
        </div>`).join('')
    : '<div class="empty-state-row text-sm" style="padding:30px 0;">등록된 투자원칙 데이터가 없습니다.</div>';

  container.innerHTML = `
    <div style="display:grid; grid-template-columns:1.4fr 1fr; gap:14px; align-items:stretch;">
      <div style="background:#fff; border:1px solid var(--border-gray); border-radius:8px; padding:12px 14px; display:flex; flex-direction:column; justify-content:space-between; gap:10px;">
        <div class="flex-between flex-wrap gap-2">
          <div class="flex-start gap-2">
            <h3 class="summary-title" style="margin:0; font-size:0.88rem;"><span>📊 연도별 투자 현황</span></h3>
            <select id="assetsMonthlyYearSelect" class="page-select" onchange="onMonthlyYearChange(this.value)" style="height:26px; padding:2px 8px; font-size:0.78rem; font-weight:600;">${yearOptionsHtml}</select>
          </div>
        </div>
        <div style="display:grid; grid-template-columns:repeat(4, minmax(0, 1fr)); gap:8px;">
          <div class="kpi-card" style="padding:8px 10px;"><div class="kpi-card-title text-xs">현금 추가 합계</div><div class="kpi-card-value kpi-val-blue" style="font-size:0.96rem;">${formatCheonmanToKorean(cashAddSum)}</div><div class="kpi-card-sub" style="font-size:0.68rem;">${selectedYear}년 누계</div></div>
          <div class="kpi-card" style="padding:8px 10px;"><div class="kpi-card-title text-xs">현금 인출 합계</div><div class="kpi-card-value kpi-val-red" style="font-size:0.96rem;">${formatCheonmanToKorean(cashWithdrawSum)}</div><div class="kpi-card-sub" style="font-size:0.68rem;">${selectedYear}년 누계</div></div>
          <div class="kpi-card" style="padding:8px 10px;"><div class="kpi-card-title text-xs">투자 원금</div><div class="kpi-card-value kpi-val-main" style="font-size:0.96rem;">${formatCheonmanToKorean(latestPrincipal.val)}</div><div class="kpi-card-sub" style="font-size:0.68rem;">최신 (${latestPrincipal.month})</div></div>
          <div class="kpi-card" style="padding:8px 10px;"><div class="kpi-card-title text-xs">평가 금액</div><div class="kpi-card-value kpi-val-green" style="font-size:0.96rem;">${formatCheonmanToKorean(latestBalance.val)}</div><div class="kpi-card-sub" style="font-size:0.68rem;">잔고(계좌) (${latestBalance.month})</div></div>
        </div>
        <div style="display:flex; align-items:center; gap:12px; width:100%;">
          <div style="flex:1; min-width:0; overflow-x:auto;">
            <svg viewBox="0 0 ${w} ${h}" style="width:100%; height:auto; min-width:340px; max-height:170px; display:block;">${gridLines}${paths}${points}${xLabels}</svg>
          </div>
          <div class="flex-col gap-2 bg-slate" style="flex-shrink:0; padding:8px 10px; border:1px solid var(--border-gray); border-radius:6px;">${legendHtml}</div>
        </div>
      </div>
      <div class="flex-col gap-1" style="background:#fff; border:1px solid var(--border-gray); border-radius:8px; padding:10px 12px; justify-content:space-between;">${principlesRowsHtml}</div>
    </div>
  `;
}

function renderOfficetelSummary() {
  const container = document.getElementById('assetsOfficetelSummaryCard');
  if (!container) return;

  const rows4 = (assetsState.data.officetel_summary?.rows || []).slice(-4);
  if (!rows4.length) {
    container.innerHTML = '<div class="p-2 text-muted text-sm" style="background:#fff; border:1px solid var(--border-gray); border-radius:6px;">🏢 <strong>오피스텔_요약</strong> 시트 데이터를 집계 중이거나 불러오는 중입니다.</div>';
    return;
  }

  let minCost = Infinity, maxIncome = 0;
  rows4.forEach(r => {
    const inc = parseNum(r['Income']);
    const exp = parseNum(r['Expense(General)']) + parseNum(r['Expense(Interest)']);
    if (exp < minCost) minCost = exp;
    if (inc > maxIncome) maxIncome = inc;
  });
  const baseline = Math.floor(minCost * 0.65);

  const yearCardsHtml = rows4.map(r => {
    const year = r['Year'] || '-';
    const inc = parseNum(r['Income']);
    const totalExp = parseNum(r['Expense(General)']) + parseNum(r['Expense(Interest)']);
    const net = parseNum(r['Net Income']);
    const roi = r['RoI'] ? (typeof r['RoI'] === 'number' ? (r['RoI'] * 100).toFixed(2) + '%' : String(r['RoI'])) : '-';
    const loan = parseNum(r['Outstanding Loan Balance']);
    const incPct = Math.round(Math.max(0.25, Math.min(0.95, (inc - baseline) / (maxIncome - baseline || 1))) * 100);
    const expPct = Math.round(Math.max(0.25, Math.min(0.95, (totalExp - baseline) / (maxIncome - baseline || 1))) * 100);

    return `
      <div class="kpi-card" style="padding:10px 12px;">
        <div>
          <div class="flex-between mb-1" style="border-bottom:1px solid #f1f5f9; padding-bottom:4px;">
            <span class="font-bold text-main" style="font-size:0.92rem;">${year}년</span>
            <span class="font-bold text-xs" style="background:#e0f2fe; color:#0369a1; padding:1px 6px; border-radius:4px;">RoI: ${roi}</span>
          </div>
          <div style="height:65px; display:flex; align-items:flex-end; gap:14px; margin:8px 0 10px; padding-bottom:4px; border-bottom:1px solid #e2e8f0;">
            <div style="flex:1; display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end;">
              <div style="width:100%; background:#22c55e; height:${incPct}%; border-radius:3px 3px 0 0;" title="수입: ₩${inc.toLocaleString('ko-KR')}"></div>
              <div class="text-primary font-semibold" style="font-size:0.65rem; margin-top:3px;">수입</div>
            </div>
            <div style="flex:1; display:flex; flex-direction:column; align-items:center; height:100%; justify-content:flex-end;">
              <div style="width:100%; background:#ef4444; height:${expPct}%; border-radius:3px 3px 0 0;" title="총비용: ₩${totalExp.toLocaleString('ko-KR')}"></div>
              <div class="text-danger font-semibold" style="font-size:0.65rem; margin-top:3px;">지출</div>
            </div>
          </div>
          <div class="text-muted text-xs" style="line-height:1.5;">
            <div class="flex-between" style="border-bottom:1px dashed #f1f5f9; padding-bottom:3px;">
              <span>수입: <strong class="kpi-val-green">₩${inc.toLocaleString('ko-KR')}</strong></span>
              <span>지출: <strong class="kpi-val-red">₩${totalExp.toLocaleString('ko-KR')}</strong></span>
            </div>
            <div class="flex-between" style="margin-top:4px;"><span>순수익:</span><strong class="kpi-val-blue" style="font-size:0.8rem;">₩${net.toLocaleString('ko-KR')}</strong></div>
          </div>
        </div>
        <div class="flex-between text-muted text-xs bg-slate" style="margin-top:8px; padding:5px 8px; border-radius:4px;">
          <span>대출잔액</span><strong class="text-body">₩${loan.toLocaleString('ko-KR')}</strong>
        </div>
      </div>`;
  }).join('');

  container.innerHTML = `
    <div class="summary-header accordion-header" onclick="toggleAssetsOfficetelSummary()">
      <h3 class="summary-title">
        <span>🏢 메디팰리스 4개년 종합 손익 현황</span>
        <span id="assetsOfficetelSummaryToggleIcon" class="accordion-icon">▼</span>
      </h3>
    </div>
    <div id="assetsOfficetelSummaryBody" style="display:none; margin-top:14px; grid-template-columns:repeat(auto-fit, minmax(220px, 1fr)); gap:10px;">${yearCardsHtml}</div>
  `;
}

function renderCarSummary() {
  const container = document.getElementById('assetsCarSummaryCard');
  if (!container) return;

  const carMap = {};
  (assetsState.data.car.rows || []).forEach(r => {
    const carName = trimVal(r['차량']);
    if (!carMap[carName]) carMap[carName] = { latestMileage: '', latestHistory: '', latestDate: '' };
    if (r['마일리지(km)']) carMap[carName].latestMileage = formatKmOrNumber(r['마일리지(km)']);
    carMap[carName].latestHistory = r['이력'] || '';
    carMap[carName].latestDate = r['날짜'] || '';
  });

  const cardsHtml = Object.entries(carMap).map(([car, info]) => `
    <div class="kpi-card">
      <div class="kpi-card-header"><span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">🚗 ${escapeHtml(car)}</span></div>
      <div class="kpi-card-value kpi-val-main">${info.latestMileage ? info.latestMileage + ' km' : ''}</div>
      <div class="kpi-card-sub" title="${escapeHtmlAttr(info.latestHistory)}">${info.latestDate ? '최근(' + escapeHtml(info.latestDate) + '): ' : ''}${escapeHtml(info.latestHistory)}</div>
    </div>`).join('');

  container.innerHTML = `
    <div class="flex-between mb-3"><h3 class="summary-title"><span>🏷️ 차량별 정비 이력</span></h3></div>
    <div class="kpi-grid" style="grid-template-columns:repeat(auto-fit, minmax(260px, 1fr));">${cardsHtml || '<div class="text-muted text-sm">등록된 차량 데이터가 없습니다.</div>'}</div>
  `;
}

// =========================================================================
// 5. UNIFIED TABLE RENDERING, DROPDOWNS & PAGINATION
// =========================================================================
function getAssetsAvailableRows(tabKey, cfg, excludeCol = '') {
  let rows = [...(assetsState.data[tabKey]?.rows || [])];
  if (cfg.sortDescending) rows.reverse();

  const filters = assetsState.filters[tabKey] || {};
  const multiFilters = assetsState.multiFilters[tabKey] || {};

  return rows.filter(r => {
    for (const [col, selSet] of Object.entries(multiFilters)) {
      if (col === excludeCol || !selSet?.size) continue;
      const cell = trimVal(r[col]);
      if (!cell ? !selSet.has('(blank)') : !selSet.has(cell)) return false;
    }
    for (const [col, kw] of Object.entries(filters)) {
      if (col === excludeCol || !kw) continue;
      if (!trimVal(r[col]).toLowerCase().includes(kw.toLowerCase())) return false;
    }
    return true;
  });
}

function renderAssetsTableBody(tabKey) {
  const cfg = ASSETS_TABLE_CONFIGS[tabKey];
  if (!cfg) return;

  const { domPrefix, colConfigs, excludeCols } = cfg;
  const headers = (assetsState.data[tabKey].headers || []).filter(h => !excludeCols.includes(h));
  const p = assetsState.pagination[tabKey];

  const tbody = document.getElementById(`${domPrefix}TableBody`);
  const badge = document.getElementById(`${domPrefix}BadgeCount`);
  const paginationBar = document.getElementById(`${domPrefix}PaginationBar`);
  if (!tbody) return;

  const configMap = Object.fromEntries(colConfigs.map(c => [c.col, c]));
  const filteredRows = getAssetsAvailableRows(tabKey, cfg);
  const totalItems = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / p.pageSize));
  if (p.page > totalPages) p.page = totalPages;

  const startIdx = (p.page - 1) * p.pageSize;
  const pagedRows = filteredRows.slice(startIdx, startIdx + p.pageSize);

  if (badge) badge.textContent = `${totalItems} entries`;

  if (!pagedRows.length) {
    tbody.innerHTML = `<tr><td colspan="${headers.length + 1}" class="empty-state-row text-sm">No records found.</td></tr>`;
  } else {
    tbody.innerHTML = pagedRows.map((r, idx) => {
      const noCell = `<td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>`;
      const cells = headers.map(h => {
        const conf = configMap[h] || { align: 'left' };
        let val = trimVal(r[h]);
        if (conf.isFloat) val = cleanFloat(r[h]);
        if (conf.isNumber) val = formatKmOrNumber(r[h]);

        const alignCls = conf.align === 'center' ? 'cell-center' : (conf.align === 'right' ? 'cell-right' : 'cell-left');
        const multiCls = conf.isMultiline ? 'col-multiline ' : '';
        return `<td class="data-cell ${multiCls}${alignCls}" title="${escapeHtmlAttr(val)}">${escapeHtml(val)}</td>`;
      }).join('');
      return `<tr>${noCell}${cells}</tr>`;
    }).join('');
  }

  if (paginationBar) {
    paginationBar.innerHTML = buildPaginationBarHtml({
      pageSize: p.pageSize,
      pageSizeOptions: [25, 50, 100],
      page: p.page,
      totalPages,
      onPageSizeChange: `changeAssetsPageSize('${tabKey}', this.value)`,
      onPrev: `goToAssetsPage('${tabKey}', ${p.page - 1})`,
      onNext: `goToAssetsPage('${tabKey}', ${p.page + 1})`
    });
  }
}

function renderTabTable(tabKey, cfg) {
  const { domPrefix, noColClass, colConfigs, excludeCols } = cfg;
  const headers = (assetsState.data[tabKey].headers || []).filter(h => !excludeCols.includes(h));
  if (!assetsState.multiFilters[tabKey]) assetsState.multiFilters[tabKey] = {};
  if (!assetsState.filters[tabKey]) assetsState.filters[tabKey] = {};

  const table = document.getElementById(`${domPrefix}Table`);
  const theadRow = document.getElementById(`${domPrefix}TableHeadRow`);
  const filterRow = document.getElementById(`${domPrefix}TableFilterRow`);
  if (!table || !theadRow || !filterRow) return;

  const configMap = Object.fromEntries(colConfigs.map(c => [c.col, c]));

  table.querySelector('colgroup')?.remove();
  const colgroup = document.createElement('colgroup');
  colgroup.innerHTML = `<col class="${noColClass}">` + headers.map(h => `<col class="${configMap[h]?.colClass || ''}">`).join('');
  table.insertBefore(colgroup, table.firstChild);

  theadRow.innerHTML = `<th class="data-table-th ${noColClass}">No.</th>` +
    headers.map(h => `<th class="data-table-th ${configMap[h]?.colClass || ''}">${escapeHtml(h)}</th>`).join('');

  filterRow.innerHTML = `<th class="filter-th ${noColClass}"></th>` + headers.map(h => {
    const conf = configMap[h] || {};
    const safeColId = encodeURIComponent(h).replace(/%/g, '_');

    if (conf.isDropdown) {
      const curSet = assetsState.multiFilters[tabKey][h] || new Set();
      return `
        <th class="filter-th ${conf.colClass || ''}">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="assetsMsBtn_${tabKey}_${safeColId}" onclick="toggleAssetsDropdown('${tabKey}', '${escapeHtmlAttr(h)}')">
              <span class="multiselect-btn-text" id="assetsMsText_${tabKey}_${safeColId}">${curSet.size ? `${curSet.size} selected` : 'All'}</span>
              <span class="text-xs text-muted">▼</span>
            </button>
            <div class="multiselect-dropdown" id="assetsMsDropdown_${tabKey}_${safeColId}"></div>
          </div>
        </th>`;
    }
    const curVal = assetsState.filters[tabKey][h] || '';
    return `
      <th class="filter-th ${conf.colClass || ''}">
        <input type="text" class="filter-input" placeholder="${escapeHtmlAttr(h)}..." value="${escapeHtmlAttr(curVal)}" oninput="onAssetsFilterChange('${tabKey}', '${escapeHtmlAttr(h)}', this.value)">
      </th>`;
  }).join('');

  renderAssetsTableBody(tabKey);
}

function toggleAssetsDropdown(tabKey, col) {
  const safeColId = encodeURIComponent(col).replace(/%/g, '_');
  const ddId = `assetsMsDropdown_${tabKey}_${safeColId}`;
  const btnId = `assetsMsBtn_${tabKey}_${safeColId}`;
  const txtId = `assetsMsText_${tabKey}_${safeColId}`;
  const chkAllId = `assetsChkAll_${tabKey}_${safeColId}`;

  WsDropdown.toggle(ddId, btnId, dd => {
    if (!assetsState.multiFilters[tabKey]) assetsState.multiFilters[tabKey] = {};
    if (!assetsState.multiFilters[tabKey][col]) assetsState.multiFilters[tabKey][col] = new Set();
    const currentSet = assetsState.multiFilters[tabKey][col];

    const uniqueSet = new Set();
    let hasBlank = false;
    (assetsState.data[tabKey]?.rows || []).forEach(r => {
      const s = trimVal(r[col]);
      if (!s) hasBlank = true;
      else uniqueSet.add(s);
    });

    const values = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'ko-KR', { numeric: true }));
    if (hasBlank) values.unshift('(blank)');

    const validSet = new Set(values);
    for (const v of currentSet) if (!validSet.has(v)) currentSet.delete(v);
    WsDropdown.syncLabel(txtId, currentSet);

    WsDropdown.render(dd, {
      values,
      selectedSet: currentSet,
      chkAllId,
      onSelectAll: chk => {
        currentSet.clear();
        dd.querySelectorAll('input[type="checkbox"]').forEach(c => { if (c !== chk) c.checked = false; });
        WsDropdown.syncLabel(txtId, currentSet, chkAllId);
        assetsState.pagination[tabKey].page = 1;
        renderAssetsTableBody(tabKey);
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(txtId, currentSet, chkAllId);
        assetsState.pagination[tabKey].page = 1;
        renderAssetsTableBody(tabKey);
      }
    });
  });
}

function onAssetsFilterChange(tabKey, col, val) {
  assetsState.filters[tabKey][col] = val.trim();
  assetsState.pagination[tabKey].page = 1;
  renderAssetsTableBody(tabKey);
}

function resetAssetsFilters(tabKey) {
  assetsState.filters[tabKey] = {};
  assetsState.multiFilters[tabKey] = {};
  assetsState.pagination[tabKey].page = 1;

  const paneId = `assetsSubPane${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)}`;
  document.querySelectorAll(`#${paneId} .filter-input`).forEach(el => { if (el.tagName === 'INPUT') el.value = ''; });
  document.querySelectorAll(`#${paneId} .multiselect-btn-text`).forEach(el => { el.textContent = 'All'; });
  renderAssetsTableBody(tabKey);
}

function goToAssetsPage(tabKey, targetPage) {
  assetsState.pagination[tabKey].page = targetPage;
  renderAssetsTableBody(tabKey);
}

function changeAssetsPageSize(tabKey, newSize) {
  assetsState.pagination[tabKey].pageSize = parseInt(newSize, 10) || 50;
  assetsState.pagination[tabKey].page = 1;
  renderAssetsTableBody(tabKey);
}

Object.assign(window, {
  initAssetsModule,
  loadAssetsData,
  switchAssetsSubTab,
  toggleAssetsFixedSummary,
  toggleAssetsOfficetelSummary,
  onAssetsFilterChange,
  resetAssetsFilters,
  goToAssetsPage,
  changeAssetsPageSize,
  toggleAssetsDropdown,
  onMonthlyYearChange
});