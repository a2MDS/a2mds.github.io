/**
 * a2MDS Assets Module - Family Wealth, Cashflow & Real Assets Analytics Engine
 * Sub-Tabs: 고정비용 (Default) | 월별자산현황 | 오피스텔 | 자동차
 * Features: Sheets SSoT Direct Viewer, Dropdown Filters with Blank(-) Support, 
 *           Interactive Multi-Line Chart, Real-Estate 4-Year Summary Chart (Option 1 Layout),
 *           Descending Date Sorting for History Tables, Global .col-multiline & .kpi-card Engine Integrated
 */

const ASSETS_API_URL = window.APP_CONFIG?.ASSETS_API_URL || 'https://script.google.com/macros/s/AKfycbxH-IZXtuaSPWKimEHBilRjiMcXA4ntQkfBAjDXeOvEPV1EzfxtWkvMzvQw3SGbynn1tg/exec';

let assetsState = {
  currentSubTab: 'fixed', // 'fixed' | 'monthly' | 'officetel' | 'car'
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
  filters: {
    fixed: {},
    monthly: {},
    officetel: {},
    car: {}
  },
  multiFilters: {
    fixed: {},
    monthly: {},
    officetel: {},
    car: {}
  },
  pagination: {
    fixed: { page: 1, pageSize: 50 },
    monthly: { page: 1, pageSize: 50 },
    officetel: { page: 1, pageSize: 50 },
    car: { page: 1, pageSize: 50 }
  }
};

const ASSETS_TAB_MAP = {
  fixed: { key: 'fixed', sheetName: '고정비용', label: '📌 Fixed Costs' },
  monthly: { key: 'monthly', sheetName: '월별자산현황', label: '📊 Monthly Balance' },
  officetel: { key: 'officetel', sheetName: '오피스텔', label: '🏢 Rent' },
  car: { key: 'car', sheetName: '자동차', label: '🚗 Car' }
};

const ASSETS_TABLE_CONFIGS = {
  fixed: {
    domPrefix: 'assetsFixed',
    colConfigs: [
      { col: '구분', width: '65px', align: 'center' },
      { col: '지불자', width: '75px', align: 'center', isDropdown: true },
      { col: '대상', width: '75px', align: 'center', isDropdown: true },
      { col: '사용처', width: '180px', align: 'left', isMultiline: true },
      { col: '분류', width: '80px', align: 'center', isDropdown: true },
      { col: '금액', width: '100px', align: 'right', isNumber: true },
      { col: '결제방식', width: '80px', align: 'center', isDropdown: true },
      { col: '메모', width: 'auto', align: 'left', isMultiline: true }
    ],
    excludeCols: ['활성여부'],
    sortDescending: false
  },
  monthly: {
    domPrefix: 'assetsMonthly',
    colConfigs: [
      { col: '년-월', width: '88px', align: 'center' },
      { col: '현금추가', width: '72px', align: 'right', isFloat: true },
      { col: '현금인출', width: '72px', align: 'right', isFloat: true },
      { col: '투자원금', width: '76px', align: 'right', isFloat: true },
      { col: '잔고(계좌)', width: '80px', align: 'right', isFloat: true },
      { col: '평가손익', width: '76px', align: 'right', isFloat: true },
      { col: '실현손익', width: '76px', align: 'right', isFloat: true },
      { col: '누적손익', width: '76px', align: 'right', isFloat: true },
      { col: '투자 노트', width: 'auto', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  },
  officetel: {
    domPrefix: 'assetsOfficetel',
    colConfigs: [
      { col: '날짜', width: '95px', align: 'center' },
      { col: '호실', width: '80px', align: 'center', isDropdown: true },
      { col: '임차인', width: '90px', align: 'center', isDropdown: true },
      { col: '항목(1)', width: '80px', align: 'center', isDropdown: true },
      { col: '항목(2)', width: '160px', align: 'left', isDropdown: true },
      { col: '비용', width: '105px', align: 'right', isNumber: true },
      { col: '상세', width: 'auto', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  },
  car: {
    domPrefix: 'assetsCar',
    colConfigs: [
      { col: '날짜', width: '105px', align: 'center' },
      { col: '차량', width: '150px', align: 'center', isDropdown: true },
      { col: '마일리지(km)', width: '120px', align: 'right', isNumber: true },
      { col: '이력', width: 'auto', align: 'left', isMultiline: true }
    ],
    excludeCols: [],
    sortDescending: true
  }
};

// -------------------------------------------------------------
// 0. 인증 헬퍼 및 진입점
// -------------------------------------------------------------
function getAssetsAuthKey() {
  const key = (typeof getStoredAuthKey === 'function') ? getStoredAuthKey() : '';
  if (!key) {
    document.getElementById('authLockOverlay')?.style.setProperty('display', 'flex');
  }
  return key;
}

// 상단 현황 섹션 토글 헬퍼 (Compliance 양식 일치)
function toggleAssetsFixedSummary() {
  const body = document.getElementById('assetsFixedSummaryBody');
  const icon = document.getElementById('assetsFixedSummaryToggleIcon');
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'grid' : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
}

function toggleAssetsOfficetelSummary() {
  const body = document.getElementById('assetsOfficetelSummaryBody');
  const icon = document.getElementById('assetsOfficetelSummaryToggleIcon');
  if (!body) return;
  const isHidden = body.style.display === 'none';
  body.style.display = isHidden ? 'grid' : 'none';
  if (icon) icon.textContent = isHidden ? '▲' : '▼';
}

function initAssetsModule(forceReload = false) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const container = document.getElementById('assets-module');
  if (!container) return;
  if (!container.hasChildNodes() || forceReload) {
    renderAssetsBase(container);
  }

  if (assetsState.isLoaded && !forceReload) {
    renderActiveTab();
  } else {
    loadAssetsData();
  }
}

// -------------------------------------------------------------
// 1. 기본 레이아웃 구성
// -------------------------------------------------------------
function renderAssetsBase(container) {
  container.innerHTML = `
    <!-- Sub Tabs -->
    <div class="smelter-sub-tabs-wrapper flex-between" style="margin-top: 4px;">
      <div class="smelter-sub-tabs">
        <button type="button" class="smelter-sub-tab-btn active" id="btnAssetsTabFixed" onclick="switchAssetsSubTab('fixed')">📌 Fixed Costs</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAssetsTabMonthly" onclick="switchAssetsSubTab('monthly')">📊 Monthly Balance</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAssetsTabOfficetel" onclick="switchAssetsSubTab('officetel')">🏢 Rent</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAssetsTabCar" onclick="switchAssetsSubTab('car')">🚗 Car</button>
      </div>
    </div>

    <!-- SUB-PANE 1: 고정비용 -->
    <div id="assetsSubPaneFixed" class="smelter-sub-pane active">
      <div id="assetsFixedSummaryCard" class="summary-section" style="margin-bottom: 14px;"></div>
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Fixed Costs <span class="viewer-badge" id="assetsFixedBadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-act" onclick="resetAssetsFilters('fixed')">🧹 Clear Filters</button>
          </div>
        </div>
        <div class="table-wrapper" style="overflow-x: auto;">
          <table class="data-table" id="assetsFixedTable" style="table-layout: fixed; width: 100%; min-width: 900px; font-size: 0.78rem;">
            <thead>
              <tr id="assetsFixedTableHeadRow"></tr>
              <tr id="assetsFixedTableFilterRow"></tr>
            </thead>
            <tbody id="assetsFixedTableBody"></tbody>
          </table>
        </div>
        <div class="pagination-bar" id="assetsFixedPaginationBar"></div>
      </div>
    </div>

    <!-- SUB-PANE 2: 월별자산현황 -->
    <div id="assetsSubPaneMonthly" class="smelter-sub-pane" style="display: none;">
      <div id="assetsMonthlySummaryCard" style="margin-bottom: 14px;"></div>
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Monthly Asset Overview <span class="viewer-badge" id="assetsMonthlyBadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-act" onclick="resetAssetsFilters('monthly')">🧹 Clear Filters</button>
          </div>
        </div>
        <div class="table-wrapper" style="overflow-x: auto;">
          <table class="data-table" id="assetsMonthlyTable" style="table-layout: fixed; width: 100%; min-width: 1050px; font-size: 0.78rem;">
            <thead>
              <tr id="assetsMonthlyTableHeadRow"></tr>
              <tr id="assetsMonthlyTableFilterRow"></tr>
            </thead>
            <tbody id="assetsMonthlyTableBody"></tbody>
          </table>
        </div>
        <div class="pagination-bar" id="assetsMonthlyPaginationBar"></div>
      </div>
    </div>

    <!-- SUB-PANE 3: 오피스텔 -->
    <div id="assetsSubPaneOfficetel" class="smelter-sub-pane" style="display: none;">
      <div id="assetsOfficetelSummaryCard" class="summary-section" style="margin-bottom: 14px;"></div>
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Property Cash Flow <span class="viewer-badge" id="assetsOfficetelBadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-act" onclick="resetAssetsFilters('officetel')">🧹 Clear Filters</button>
          </div>
        </div>
        <div class="table-wrapper" style="overflow-x: auto;">
          <table class="data-table" id="assetsOfficetelTable" style="table-layout: fixed; width: 100%; min-width: 900px; font-size: 0.78rem;">
            <thead>
              <tr id="assetsOfficetelTableHeadRow"></tr>
              <tr id="assetsOfficetelTableFilterRow"></tr>
            </thead>
            <tbody id="assetsOfficetelTableBody"></tbody>
          </table>
        </div>
        <div class="pagination-bar" id="assetsOfficetelPaginationBar"></div>
      </div>
    </div>

    <!-- SUB-PANE 4: 자동차 -->
    <div id="assetsSubPaneCar" class="smelter-sub-pane" style="display: none;">
      <div id="assetsCarSummaryCard" class="summary-section" style="margin-bottom: 14px;"></div>
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Vehicle Maintenance Log <span class="viewer-badge" id="assetsCarBadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-act" onclick="resetAssetsFilters('car')">🧹 Clear Filters</button>
          </div>
        </div>
        <div class="table-wrapper" style="overflow-x: auto;">
          <table class="data-table" id="assetsCarTable" style="table-layout: fixed; width: 100%; min-width: 800px; font-size: 0.78rem;">
            <thead>
              <tr id="assetsCarTableHeadRow"></tr>
              <tr id="assetsCarTableFilterRow"></tr>
            </thead>
            <tbody id="assetsCarTableBody"></tbody>
          </table>
        </div>
        <div class="pagination-bar" id="assetsCarPaginationBar"></div>
      </div>
    </div>
  `;
}

// -------------------------------------------------------------
// 2. 백엔드 데이터 조회 & 정규화
// -------------------------------------------------------------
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
      const sAssets = json.data.assets || json.data || {};

      assetsState.data.fixed = sAssets.FIXED || sAssets.fixed || { headers: [], rows: [] };
      assetsState.data.monthly = sAssets.MONTHLY || sAssets.monthly || { headers: [], rows: [] };
      assetsState.data.officetel = sAssets.OFFICETEL || sAssets.officetel || { headers: [], rows: [] };
      assetsState.data.officetel_summary = sAssets.OFFICETEL_SUMMARY || sAssets.officetel_summary || { headers: [], rows: [] };
      assetsState.data.car = sAssets.CAR || sAssets.car || { headers: [], rows: [] };
      assetsState.data.principles = sAssets.PRINCIPLES || sAssets.principles || { headers: [], rows: [] };

      assetsState.isLoaded = true;
      renderActiveTab();
    }
  } catch (err) {
    console.error('Failed to load assets data:', err);
  }
}

// -------------------------------------------------------------
// 3. 서브탭 전환 핸들러
// -------------------------------------------------------------
function switchAssetsSubTab(tabKey) {
  assetsState.currentSubTab = tabKey;

  Object.keys(ASSETS_TAB_MAP).forEach(k => {
    const capKey = k.charAt(0).toUpperCase() + k.slice(1);
    const btn = document.getElementById(`btnAssetsTab${capKey}`);
    const pane = document.getElementById(`assetsSubPane${capKey}`);
    if (btn && pane) {
      if (k === tabKey) {
        btn.classList.add('active');
        pane.style.display = 'block';
      } else {
        btn.classList.remove('active');
        pane.style.display = 'none';
      }
    }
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
  if (cfg) {
    renderTabTable(tab, cfg.domPrefix, cfg.colConfigs, cfg.excludeCols, cfg.sortDescending);
  }
}

// -------------------------------------------------------------
// 4. 유틸리티 함수 (빈 값/하이픈 완전 공백 처리)
// -------------------------------------------------------------
function parseNum(val) {
  if (typeof val === 'number') return val;
  if (!val) return 0;
  const clean = String(val).replace(/[^\d.-]/g, '');
  const n = parseFloat(clean);
  return isNaN(n) ? 0 : n;
}

function cleanFloat(val) {
  if (val === null || val === undefined || val === '' || String(val).trim() === '-') return '';
  const n = parseNum(val);
  if (isNaN(n)) return String(val);
  return String(parseFloat(n.toFixed(2)));
}

function formatKmOrNumber(val) {
  if (val === null || val === undefined || val === '' || String(val).trim() === '-') return '';
  const clean = String(val).trim();
  if (clean === '???') return '???';
  const n = parseNum(clean);
  return n.toLocaleString('ko-KR');
}

function formatCheonmanToKorean(val) {
  const num = parseNum(val);
  const totalMan = Math.round(num * 1000); // 시트 단위: 천만 원 (= 1,000만 원)
  if (totalMan === 0) return '0원';

  const sign = totalMan < 0 ? '-' : '';
  const absMan = Math.abs(totalMan);
  const eok = Math.floor(absMan / 10000);
  const man = absMan % 10000;

  if (eok > 0 && man > 0) return `${sign}${eok.toLocaleString('ko-KR')}억 ${man.toLocaleString('ko-KR')}만`;
  if (eok > 0) return `${sign}${eok.toLocaleString('ko-KR')}억`;
  return `${sign}${man.toLocaleString('ko-KR')}만`;
}

// -------------------------------------------------------------
// 5. 상단 요약 카드 & 인터랙티브 그래프 엔진 (.kpi-card & 볼드 라벨 적용)
// -------------------------------------------------------------

// (1) 고정비용 상단 요약
function renderFixedSummary() {
  const container = document.getElementById('assetsFixedSummaryCard');
  if (!container) return;

  const rows = (assetsState.data.fixed.rows || []).filter(r => String(r['활성여부'] || 'Y').toUpperCase() === 'Y');
  let expTotal = 0, incTotal = 0;
  let jpExp = 0, jennyExp = 0;
  let allTarget = 0, jpTarget = 0, jennyTarget = 0, simonTarget = 0;

  rows.forEach(r => {
    const amt = parseNum(r['금액']);
    const type = String(r['구분'] || '').trim();
    const payer = String(r['지불자'] || '').trim();
    const target = String(r['대상'] || '').trim();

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
    <div class="summary-header" style="cursor: pointer; user-select: none; margin-bottom: 0;" onclick="toggleAssetsFixedSummary()">
      <h3 class="summary-title">
        <span>🏷️ 고정비용 현금흐름 요약</span>
        <span id="assetsFixedSummaryToggleIcon" style="font-size: 0.75rem; color: var(--text-muted); margin-left: 6px; transition: transform 0.2s ease;">▼</span>
      </h3>
    </div>
    <div class="kpi-grid" id="assetsFixedSummaryBody" style="display: none; margin-top: 14px;">
      <div class="kpi-card">
        <div class="kpi-card-header">
          <span class="kpi-card-title text-body font-bold" style="font-size: 0.82rem;">월 고정지출 (Expense)</span>
        </div>
        <div class="kpi-card-value kpi-val-red">₩${expTotal.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">Jenny: ₩${jennyExp.toLocaleString('ko-KR')} | JP: ₩${jpExp.toLocaleString('ko-KR')}</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header">
          <span class="kpi-card-title text-body font-bold" style="font-size: 0.82rem;">월 고정수입 (Income)</span>
        </div>
        <div class="kpi-card-value kpi-val-green">₩${incTotal.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">메디팰리스 602호 &amp; 904호 월세</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header">
          <span class="kpi-card-title text-body font-bold" style="font-size: 0.82rem;">순 고정 유출 (수입 - 지출)</span>
        </div>
        <div class="kpi-card-value ${netFixed >= 0 ? 'kpi-val-green' : 'kpi-val-blue'}">₩${netFixed.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">실제 가계 순부담액</div>
      </div>
      <div class="kpi-card">
        <div class="kpi-card-header">
          <span class="kpi-card-title text-body font-bold" style="font-size: 0.82rem;">대상별 지출 비중</span>
        </div>
        <div style="display: grid; grid-template-columns: 1fr 1fr; gap: 6px 12px; margin-top: 8px;">
          <div class="flex-between text-xs">
            <span class="text-muted font-semibold">공통</span>
            <strong class="text-main font-bold">₩${allTarget.toLocaleString('ko-KR')}</strong>
          </div>
          <div class="flex-between text-xs">
            <span class="text-muted font-semibold">JP</span>
            <strong class="text-main font-bold">₩${jpTarget.toLocaleString('ko-KR')}</strong>
          </div>
          <div class="flex-between text-xs">
            <span class="text-muted font-semibold">Jenny</span>
            <strong class="text-main font-bold">₩${jennyTarget.toLocaleString('ko-KR')}</strong>
          </div>
          <div class="flex-between text-xs">
            <span class="text-muted font-semibold">Simon</span>
            <strong class="text-main font-bold">₩${simonTarget.toLocaleString('ko-KR')}</strong>
          </div>
        </div>
      </div>
    </div>
  `;
}

function onMonthlyYearChange(year) {
  assetsState.selectedMonthlyYear = String(year);
  renderMonthlySummary();
}

// (2) 월별자산현황 상단: 연도별 핵심 지표 + 손익현황 월별 추이 그래프 (좌) & 투자원칙 (우)
function renderMonthlySummary() {
  const container = document.getElementById('assetsMonthlySummaryCard');
  if (!container) return;

  const allRows = assetsState.data.monthly.rows || [];
  if (allRows.length === 0) {
    container.innerHTML = `<div class="p-2 text-muted text-sm">월별자산현황 데이터가 존재하지 않습니다.</div>`;
    return;
  }

  // --- [A. 연도 추출 및 기본 연도 결정 (올해 기준, 부재 시 최신 연도 자동 폴백)] ---
  const yearSet = new Set();
  allRows.forEach(r => {
    const match = String(r['년-월'] || '').match(/(\d{4})/);
    if (match) yearSet.add(match[1]);
  });

  const availableYears = Array.from(yearSet).sort((a, b) => Number(b) - Number(a));
  if (availableYears.length === 0) {
    container.innerHTML = `<div class="p-2 text-muted text-sm">연도 정보를 파싱할 수 있는 데이터가 없습니다.</div>`;
    return;
  }

  const currentYear = String(new Date().getFullYear());
  if (!assetsState.selectedMonthlyYear || !availableYears.includes(assetsState.selectedMonthlyYear)) {
    assetsState.selectedMonthlyYear = availableYears.includes(currentYear) ? currentYear : availableYears[0];
  }
  const selectedYear = assetsState.selectedMonthlyYear;

  const yearRows = allRows
    .filter(r => {
      const match = String(r['년-월'] || '').match(/(\d{4})/);
      return match && match[1] === selectedYear;
    })
    .sort((a, b) => {
      const mA = parseInt((String(a['년-월'] || '').match(/(\d{1,2})\s*월/) || [])[1] || '0', 10);
      const mB = parseInt((String(b['년-월'] || '').match(/(\d{1,2})\s*월/) || [])[1] || '0', 10);
      return mA - mB;
    });

  // --- [B. 핵심 지표 집계] ---
  const cashAddSum = yearRows.reduce((acc, r) => acc + parseNum(r['현금추가']), 0);
  const cashWithdrawSum = yearRows.reduce((acc, r) => acc + parseNum(r['현금인출']), 0);

  const getLatestNonEmpty = (colName) => {
    for (let i = yearRows.length - 1; i >= 0; i--) {
      const raw = yearRows[i][colName];
      if (raw !== undefined && raw !== null && String(raw).trim() !== '' && String(raw).trim() !== '-') {
        return { val: parseNum(raw), month: String(yearRows[i]['년-월'] || '').replace(/^\d{4}년\s*/, '').trim() };
      }
    }
    return { val: 0, month: '-' };
  };

  const latestPrincipal = getLatestNonEmpty('투자원금');
  const latestBalance = getLatestNonEmpty('잔고(계좌)');

  // --- [C. 손익현황 월별 추이 그래프 (누적손익, 평가손익, 순손익 = 누적손익 + 평가손익)] ---
  const parseNullableNum = (val) => {
    if (val === null || val === undefined) return null;
    const str = String(val).trim();
    if (str === '' || str === '-') return null;
    const clean = str.replace(/[^\d.-]/g, '');
    const n = parseFloat(clean);
    return isNaN(n) ? null : n;
  };

  const labels = yearRows.map(r => String(r['년-월'] || '').replace(/^\d{4}년\s*/, '').trim());
  const cumVals = yearRows.map(r => parseNullableNum(r['누적손익']));
  const evalVals = yearRows.map(r => parseNullableNum(r['평가손익']));
  const netVals = yearRows.map((_, i) =>
    (cumVals[i] !== null && evalVals[i] !== null)
      ? parseFloat((cumVals[i] + evalVals[i]).toFixed(2))
      : null
  );

  const series = [
    { key: '순손익', label: '순손익(누적+평가)', color: '#16a34a', isDashed: false, width: 2.0, vals: netVals },
    { key: '누적손익', label: '누적손익', color: '#f59e0b', isDashed: false, width: 1.4, vals: cumVals },
    { key: '평가손익', label: '평가손익', color: '#6366f1', isDashed: true, width: 1.3, vals: evalVals }
  ];

  let minVal = 0;
  let maxVal = 0;
  series.forEach(s => {
    s.vals.forEach(v => {
      if (v === null) return;
      if (v < minVal) minVal = v;
      if (v > maxVal) maxVal = v;
    });
  });

  if (maxVal === minVal) {
    maxVal = minVal + 1;
  } else {
    const padRange = (maxVal - minVal) * 0.15;
    maxVal = Math.ceil((maxVal + padRange) * 10) / 10;
    minVal = minVal < 0 ? Math.floor((minVal - padRange) * 10) / 10 : 0;
  }

  const w = 540, h = 165;
  const padLeft = 62, padRight = 16, padTop = 12, padBottom = 24;
  const chartW = w - padLeft - padRight;
  const chartH = h - padTop - padBottom;

  const getX = (idx) => labels.length <= 1 ? padLeft + chartW / 2 : padLeft + (chartW / (labels.length - 1)) * idx;
  const getY = (val) => padTop + chartH - ((val - minVal) / ((maxVal - minVal) || 1)) * chartH;

  let gridLines = '';
  for (let i = 0; i <= 4; i++) {
    const val = minVal + ((maxVal - minVal) / 4) * i;
    const y = getY(val);
    gridLines += `
      <line x1="${padLeft}" y1="${y}" x2="${w - padRight}" y2="${y}" stroke="#e2e8f0" stroke-width="1" stroke-dasharray="3,3" />
      <text x="${padLeft - 6}" y="${y + 3}" text-anchor="end" font-size="8.5" fill="#94a3b8">${formatCheonmanToKorean(val)}</text>
    `;
  }

  if (minVal < 0 && maxVal > 0) {
    const zeroY = getY(0);
    gridLines += `<line x1="${padLeft}" y1="${zeroY}" x2="${w - padRight}" y2="${zeroY}" stroke="#94a3b8" stroke-width="1" />`;
  }

  const xLabels = labels.map((lbl, idx) => `
    <text x="${getX(idx)}" y="${h - 6}" text-anchor="middle" font-size="8.8" font-weight="500" fill="#64748b">${lbl}</text>
  `).join('');

  let paths = '';
  let points = '';
  series.forEach(s => {
    const strokeDash = s.isDashed ? 'stroke-dasharray="3,3"' : '';
    const dParts = [];
    let isDrawing = false;

    s.vals.forEach((v, idx) => {
      if (v === null) {
        isDrawing = false;
        return;
      }
      const x = getX(idx);
      const y = getY(v);
      dParts.push(isDrawing ? `L ${x} ${y}` : `M ${x} ${y}`);
      isDrawing = true;

      points += `
        <circle cx="${x}" cy="${y}" r="2.8" fill="#ffffff" stroke="${s.color}" stroke-width="${s.width}" class="chart-point">
          <title>${selectedYear}년 ${labels[idx]} [${s.label}]: ${formatCheonmanToKorean(v)}</title>
        </circle>
      `;
    });

    if (dParts.length > 0) {
      paths += `<path d="${dParts.join(' ')}" fill="none" stroke="${s.color}" stroke-width="${s.width}" ${strokeDash} stroke-linecap="round" stroke-linejoin="round" />`;
    }
  });

  const legendHtml = series.map(s => `
    <div class="flex-start gap-1 font-semibold text-body" style="font-size: 0.72rem; white-space: nowrap;">
      <span style="display: inline-block; width: 14px; height: ${s.isDashed ? '0px' : '3px'}; border-radius: 2px; background: ${s.isDashed ? 'transparent' : s.color}; ${s.isDashed ? 'border-top: 2px dashed ' + s.color : ''}; flex-shrink: 0;"></span>
      <span>${s.label}</span>
    </div>
  `).join('');

  const yearOptionsHtml = availableYears.map(y =>
    `<option value="${y}" ${y === selectedYear ? 'selected' : ''}>${y}년</option>`
  ).join('');

  // --- [D. 우측 투자원칙: [타이틀 좌측 : 세부사항 우측] 2열 슬림 그리드] ---
  const principleRows = assetsState.data.principles.rows || [];
  const groupedPrinciples = {};

  principleRows.forEach(r => {
    const title = String(r['Title'] || '').trim();
    const desc = String(r['Description'] || '').trim();
    if (!title && !desc) return;
    if (!groupedPrinciples[title]) groupedPrinciples[title] = [];
    if (desc) groupedPrinciples[title].push(desc);
  });

  let principlesRowsHtml = '';
  const groupEntries = Object.entries(groupedPrinciples);

  if (groupEntries.length === 0) {
    principlesRowsHtml = `<div class="empty-state-row text-sm" style="padding: 30px 0;">등록된 투자원칙 데이터가 없습니다.</div>`;
  } else {
    principlesRowsHtml = groupEntries.map(([title, descList]) => `
      <div class="bg-slate flex-start" style="align-items: stretch; border: 1px solid var(--border-gray); border-radius: 6px; overflow: hidden; min-height: 48px;">
        <div class="flex-start font-bold text-main" style="width: 140px; min-width: 140px; background: #f1f5f9; border-right: 1px solid var(--border-gray); padding: 6px 10px; font-size: 0.76rem; line-height: 1.3;">
          ${title}
        </div>
        <div class="flex-col gap-1 text-body" style="flex: 1; padding: 6px 12px; justify-content: center; font-size: 0.75rem; line-height: 1.35;">
          ${descList.map(d => `<div>• ${d}</div>`).join('')}
        </div>
      </div>
    `).join('');
  }

  // --- [E. 1.4fr : 1fr 비율 분할 배치] ---
  container.innerHTML = `
    <div style="display: grid; grid-template-columns: 1.4fr 1fr; gap: 14px; align-items: stretch;">
      <div style="background: #ffffff; border: 1px solid var(--border-gray); border-radius: 8px; padding: 12px 14px; box-shadow: 0 1px 3px rgba(0,0,0,0.02); display: flex; flex-direction: column; justify-content: space-between; gap: 10px;">
        <div class="flex-between" style="flex-wrap: wrap; gap: 8px;">
          <div class="flex-start gap-2">
            <h3 class="summary-title" style="margin: 0; font-size: 0.88rem;"><span>📊 연도별 투자 현황</span></h3>
            <select id="assetsMonthlyYearSelect" class="page-select" onchange="onMonthlyYearChange(this.value)" style="height: 26px; padding: 2px 8px; font-size: 0.78rem; font-weight: 600;">
              ${yearOptionsHtml}
            </select>
          </div>
        </div>

        <div style="display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 8px;">
          <div class="kpi-card" style="padding: 8px 10px;">
            <div class="kpi-card-title" style="font-size: 0.72rem;">현금 추가 합계</div>
            <div class="kpi-card-value kpi-val-blue" style="font-size: 0.96rem;">${formatCheonmanToKorean(cashAddSum)}</div>
            <div class="kpi-card-sub" style="font-size: 0.68rem;">${selectedYear}년 누계</div>
          </div>
          <div class="kpi-card" style="padding: 8px 10px;">
            <div class="kpi-card-title" style="font-size: 0.72rem;">현금 인출 합계</div>
            <div class="kpi-card-value kpi-val-red" style="font-size: 0.96rem;">${formatCheonmanToKorean(cashWithdrawSum)}</div>
            <div class="kpi-card-sub" style="font-size: 0.68rem;">${selectedYear}년 누계</div>
          </div>
          <div class="kpi-card" style="padding: 8px 10px;">
            <div class="kpi-card-title" style="font-size: 0.72rem;">투자 원금</div>
            <div class="kpi-card-value kpi-val-main" style="font-size: 0.96rem;">${formatCheonmanToKorean(latestPrincipal.val)}</div>
            <div class="kpi-card-sub" style="font-size: 0.68rem;">최신 (${latestPrincipal.month})</div>
          </div>
          <div class="kpi-card" style="padding: 8px 10px;">
            <div class="kpi-card-title" style="font-size: 0.72rem;">평가 금액</div>
            <div class="kpi-card-value kpi-val-green" style="font-size: 0.96rem;">${formatCheonmanToKorean(latestBalance.val)}</div>
            <div class="kpi-card-sub" style="font-size: 0.68rem;">잔고(계좌) (${latestBalance.month})</div>
          </div>
        </div>

        <div style="display: flex; align-items: center; gap: 12px; width: 100%;">
          <div style="flex: 1; min-width: 0; overflow-x: auto;">
            <svg viewBox="0 0 ${w} ${h}" style="width: 100%; height: auto; min-width: 340px; max-height: 170px; display: block;">
              ${gridLines}
              ${paths}
              ${points}
              ${xLabels}
            </svg>
          </div>
          <div class="flex-col gap-2" style="flex-shrink: 0; padding: 8px 10px; background: var(--bg-slate); border: 1px solid var(--border-gray); border-radius: 6px;">
            ${legendHtml}
          </div>
        </div>
      </div>

      <div class="flex-col gap-1" style="background: #ffffff; border: 1px solid var(--border-gray); border-radius: 8px; padding: 10px 12px; box-shadow: 0 1px 3px rgba(0,0,0,0.02); justify-content: space-between;">
        ${principlesRowsHtml}
      </div>
    </div>
  `;
}

// (3) 오피스텔 최신 4개년 (높낮이 증폭 막대 + 텍스트 인라인 요약)
function renderOfficetelSummary() {
  const container = document.getElementById('assetsOfficetelSummaryCard');
  if (!container) return;

  const summaryData = assetsState.data.officetel_summary?.rows || [];
  const rows4 = summaryData.slice(-4);

  if (rows4.length === 0) {
    container.innerHTML = `
      <div class="p-2 text-muted text-sm" style="background: #ffffff; border: 1px solid var(--border-gray); border-radius: 6px;">
        🏢 <strong>오피스텔_요약</strong> 시트 데이터를 집계 중이거나 불러오는 중입니다.
      </div>
    `;
    return;
  }

  let minCost = Infinity;
  let maxIncome = 0;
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
    const expGen = parseNum(r['Expense(General)']);
    const expInt = parseNum(r['Expense(Interest)']);
    const totalExp = expGen + expInt;
    const net = parseNum(r['Net Income']);
    const roi = r['RoI'] ? (typeof r['RoI'] === 'number' ? (r['RoI'] * 100).toFixed(2) + '%' : String(r['RoI'])) : '-';
    const loan = parseNum(r['Outstanding Loan Balance']);

    const incRatio = Math.max(0.25, Math.min(0.95, (inc - baseline) / (maxIncome - baseline || 1)));
    const expRatio = Math.max(0.25, Math.min(0.95, (totalExp - baseline) / (maxIncome - baseline || 1)));

    const incHeightPct = Math.round(incRatio * 100);
    const expHeightPct = Math.round(expRatio * 100);

    return `
      <div class="kpi-card" style="padding: 10px 12px;">
        <div>
          <div class="flex-between mb-1" style="border-bottom: 1px solid #f1f5f9; padding-bottom: 4px;">
            <span class="font-bold text-main" style="font-size: 0.92rem;">${year}년</span>
            <span class="font-bold text-xs" style="background: #e0f2fe; color: #0369a1; padding: 1px 6px; border-radius: 4px;">RoI: ${roi}</span>
          </div>
          
          <div style="height: 65px; display: flex; align-items: flex-end; gap: 14px; margin: 8px 0 10px 0; padding-bottom: 4px; border-bottom: 1px solid #e2e8f0;">
            <div style="flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end;">
              <div style="width: 100%; background: #22c55e; height: ${incHeightPct}%; border-radius: 3px 3px 0 0;" title="수입: ₩${inc.toLocaleString('ko-KR')}"></div>
              <div class="text-primary font-semibold" style="font-size: 0.65rem; margin-top: 3px;">수입</div>
            </div>
            <div style="flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; justify-content: flex-end;">
              <div style="width: 100%; background: #ef4444; height: ${expHeightPct}%; border-radius: 3px 3px 0 0;" title="총비용: ₩${totalExp.toLocaleString('ko-KR')}"></div>
              <div class="text-danger font-semibold" style="font-size: 0.65rem; margin-top: 3px;">지출</div>
            </div>
          </div>

          <div class="text-muted text-xs" style="line-height: 1.5;">
            <div class="flex-between" style="border-bottom: 1px dashed #f1f5f9; padding-bottom: 3px;">
              <span>수입: <strong class="kpi-val-green">₩${inc.toLocaleString('ko-KR')}</strong></span>
              <span>지출: <strong class="kpi-val-red">₩${totalExp.toLocaleString('ko-KR')}</strong></span>
            </div>
            <div class="flex-between" style="margin-top: 4px;">
              <span>순수익:</span> 
              <strong class="kpi-val-blue" style="font-size: 0.8rem;">₩${net.toLocaleString('ko-KR')}</strong>
            </div>
          </div>
        </div>

        <div class="flex-between text-muted text-xs" style="margin-top: 8px; background: #f8fafc; padding: 5px 8px; border-radius: 4px;">
          <span>대출잔액</span>
          <strong class="text-body">₩${loan.toLocaleString('ko-KR')}</strong>
        </div>
      </div>
    `;
  }).join('');

  container.innerHTML = `
    <div class="summary-header" style="cursor: pointer; user-select: none; margin-bottom: 0;" onclick="toggleAssetsOfficetelSummary()">
      <h3 class="summary-title">
        <span>🏢 메디팰리스 4개년 종합 손익 현황</span>
        <span id="assetsOfficetelSummaryToggleIcon" style="font-size: 0.75rem; color: var(--text-muted); margin-left: 6px; transition: transform 0.2s ease;">▼</span>
      </h3>
    </div>
    <div id="assetsOfficetelSummaryBody" style="display: none; margin-top: 14px; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 10px;">
      ${yearCardsHtml}
    </div>
  `;
}

// (4) 자동차 상단 요약
function renderCarSummary() {
  const container = document.getElementById('assetsCarSummaryCard');
  if (!container) return;

  const rows = assetsState.data.car.rows || [];
  const carMap = {};

  rows.forEach(r => {
    const carName = String(r['차량'] || '').trim();
    if (!carMap[carName]) {
      carMap[carName] = { latestMileage: '', latestHistory: '', latestDate: '' };
    }
    if (r['마일리지(km)']) {
      carMap[carName].latestMileage = formatKmOrNumber(r['마일리지(km)']);
    }
    carMap[carName].latestHistory = r['이력'] || '';
    carMap[carName].latestDate = r['날짜'] || '';
  });

  const cardsHtml = Object.entries(carMap).map(([car, info]) => `
    <div class="kpi-card">
      <div class="kpi-card-header">
        <span class="kpi-card-title text-body font-bold" style="font-size: 0.82rem;">🚗 ${car}</span>
      </div>
      <div class="kpi-card-value kpi-val-main">${info.latestMileage ? info.latestMileage + ' km' : ''}</div>
      <div class="kpi-card-sub" title="${info.latestHistory}">
        ${info.latestDate ? '최근(' + info.latestDate + '): ' : ''}${info.latestHistory}
      </div>
    </div>
  `).join('');

  container.innerHTML = `
    <div class="flex-between mb-3">
      <h3 class="summary-title"><span>🏷️ 차량별 정비 이력</span></h3>      
    </div>
    <div class="kpi-grid" style="grid-template-columns: repeat(auto-fit, minmax(260px, 1fr));">
      ${cardsHtml || '<div class="text-muted text-sm">등록된 차량 데이터가 없습니다.</div>'}
    </div>
  `;
}

// -------------------------------------------------------------
// 6. 공통 동적 테이블 렌더링 (다중 선택 팝오버, (blank) 연한 회색 지원)
// -------------------------------------------------------------
function getAssetsAvailableRows(tabKey, sortDescending, colConfigs, excludeCols, excludeCol = '') {
  const tableData = assetsState.data[tabKey];
  let rows = [...(tableData.rows || [])];
  if (sortDescending) rows.reverse();

  const filters = assetsState.filters[tabKey] || {};
  const multiFilters = assetsState.multiFilters[tabKey] || {};
  const configMap = {};
  colConfigs.forEach(c => configMap[c.col] = c);

  return rows.filter(r => {
    // 1. 다중 선택 드랍다운 필터 검증
    for (const [col, selSet] of Object.entries(multiFilters)) {
      if (col === excludeCol) continue;
      if (selSet && selSet.size > 0) {
        const strCell = String(r[col] !== undefined && r[col] !== null ? r[col] : '').trim();
        if (!strCell) {
          if (!selSet.has('(blank)')) return false;
        } else {
          if (!selSet.has(strCell)) return false;
        }
      }
    }

    // 2. 텍스트 검색 필터 검증
    for (const [col, filterVal] of Object.entries(filters)) {
      if (col === excludeCol || !filterVal) continue;
      const strCell = String(r[col] !== undefined && r[col] !== null ? r[col] : '').trim();
      if (!strCell.toLowerCase().includes(filterVal.toLowerCase())) return false;
    }

    return true;
  });
}

// 본문(tbody) 및 페이지네이션만 부분 갱신하는 렌더러 (드롭다운 DOM 파괴 방지)
function renderAssetsTableBody(tabKey) {
  const cfg = ASSETS_TABLE_CONFIGS[tabKey];
  if (!cfg) return;

  const { domPrefix, colConfigs, excludeCols, sortDescending } = cfg;
  const tableData = assetsState.data[tabKey];
  const allHeaders = tableData.headers || [];
  const headers = allHeaders.filter(h => !excludeCols.includes(h));
  const p = assetsState.pagination[tabKey];

  const tbody = document.getElementById(`${domPrefix}TableBody`);
  const badge = document.getElementById(`${domPrefix}BadgeCount`);
  const paginationBar = document.getElementById(`${domPrefix}PaginationBar`);

  if (!tbody) return;

  const configMap = {};
  colConfigs.forEach(c => configMap[c.col] = c);

  const filteredRows = getAssetsAvailableRows(tabKey, sortDescending, colConfigs, excludeCols);
  const totalItems = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / p.pageSize));
  if (p.page > totalPages) p.page = totalPages;

  const startIdx = (p.page - 1) * p.pageSize;
  const pagedRows = filteredRows.slice(startIdx, startIdx + p.pageSize);

  if (badge) badge.innerText = `${totalItems} entries`;

  if (pagedRows.length === 0) {
    tbody.innerHTML = `<tr><td colspan="${headers.length + 1}" class="empty-state-row text-sm">No records found.</td></tr>`;
  } else {
    tbody.innerHTML = pagedRows.map((r, idx) => {
      const actualNo = startIdx + idx + 1;
      const noCell = `<td class="data-cell cell-center text-muted font-normal text-sm">${actualNo}</td>`;

      const cells = headers.map(h => {
        const conf = configMap[h] || { align: 'left' };
        let rawVal = r[h];
        let strVal = rawVal !== undefined && rawVal !== null ? String(rawVal).trim() : '';
        let val = strVal;

        if (conf.isFloat) val = cleanFloat(rawVal);
        if (conf.isNumber) val = formatKmOrNumber(rawVal);

        const alignCls = conf.align === 'center' ? 'cell-center' : (conf.align === 'right' ? 'cell-right' : 'cell-left');
        const multilineCls = conf.isMultiline ? 'col-multiline ' : '';
        return `<td class="data-cell ${multilineCls}${alignCls} font-normal" title="${val.replace(/"/g, '&quot;')}">${val}</td>`;
      }).join('');

      return `<tr>${noCell}${cells}</tr>`;
    }).join('');
  }

  if (paginationBar) {
    paginationBar.innerHTML = `
      <div class="flex-start gap-1">
        <span>Show</span>
        <select class="filter-input" onchange="changeAssetsPageSize('${tabKey}', this.value)" style="padding: 2px 6px; font-size: 0.76rem; border: 1px solid #cbd5e1; border-radius: 4px;">
          <option value="25" ${p.pageSize === 25 ? 'selected' : ''}>25</option>
          <option value="50" ${p.pageSize === 50 ? 'selected' : ''}>50</option>
          <option value="100" ${p.pageSize === 100 ? 'selected' : ''}>100</option>
        </select>
        <span>per page</span>
      </div>
      <div class="flex-start" style="gap: 10px;">
        <button type="button" class="btn-act" ${p.page <= 1 ? 'disabled' : ''} onclick="goToAssetsPage('${tabKey}', ${p.page - 1})" style="padding: 3px 8px; font-size: 0.75rem;">◀ Prev</button>
        <span class="font-normal text-main">Page ${p.page} of ${totalPages}</span>
        <button type="button" class="btn-act" ${p.page >= totalPages ? 'disabled' : ''} onclick="goToAssetsPage('${tabKey}', ${p.page + 1})" style="padding: 3px 8px; font-size: 0.75rem;">Next ▶</button>
      </div>
    `;
  }
}

function renderTabTable(tabKey, domPrefix, colConfigs = [], excludeCols = [], sortDescending = false) {
  const tableData = assetsState.data[tabKey];
  const allHeaders = tableData.headers || [];
  const headers = allHeaders.filter(h => !excludeCols.includes(h));

  if (!assetsState.multiFilters[tabKey]) assetsState.multiFilters[tabKey] = {};
  if (!assetsState.filters[tabKey]) assetsState.filters[tabKey] = {};

  const theadRow = document.getElementById(`${domPrefix}TableHeadRow`);
  const filterRow = document.getElementById(`${domPrefix}TableFilterRow`);

  if (!theadRow || !filterRow) return;

  const configMap = {};
  colConfigs.forEach(c => configMap[c.col] = c);

  // 헤더 렌더링 (No. 컬럼 선두 자동 주입, 가운데 정렬 클래스 적용)
  const noHeadHtml = `<th class="data-table-th text-center" style="width: 45px;">No.</th>`;
  theadRow.innerHTML = noHeadHtml + headers.map(h => {
    const conf = configMap[h] || { width: 'auto', align: 'left' };
    return `<th class="data-table-th text-center" style="width: ${conf.width};">${h}</th>`;
  }).join('');

  // 필터 행 렌더링 (filter-th 클래스로 40px Sticky 오프셋 보장)
  const noFilterHtml = `<th class="filter-th" style="width: 45px; padding: 4px 2px;"></th>`;
  filterRow.innerHTML = noFilterHtml + headers.map(h => {
    const conf = configMap[h] || {};
    const safeColId = encodeURIComponent(h).replace(/%/g, '_');

    if (conf.isDropdown) {
      const curSet = assetsState.multiFilters[tabKey][h] || new Set();
      const btnText = !curSet.size ? 'All' : `${curSet.size} selected`;

      return `
        <th class="filter-th" style="padding: 4px 2px; box-sizing: border-box;">
          <div class="multiselect-container">
            <button type="button" class="multiselect-btn" id="assetsMsBtn_${tabKey}_${safeColId}" onclick="toggleAssetsDropdown('${tabKey}', '${h}')" style="padding: 3px 4px; font-size: 0.72rem;">
              <span class="multiselect-btn-text" id="assetsMsText_${tabKey}_${safeColId}">${btnText}</span>
              <span style="font-size: 0.6rem; color: #64748b;">▼</span>
            </button>
            <div class="multiselect-dropdown" id="assetsMsDropdown_${tabKey}_${safeColId}"></div>
          </div>
        </th>
      `;
    } else {
      const curVal = assetsState.filters[tabKey][h] || '';
      return `
        <th class="filter-th" style="padding: 4px 3px; box-sizing: border-box;">
          <input type="text" class="filter-input" placeholder="${h}..." value="${curVal}" oninput="onAssetsFilterChange('${tabKey}', '${h}', this.value)" style="padding: 2px 3px; font-size: 0.72rem; width: 100%; box-sizing: border-box;">
        </th>
      `;
    }
  }).join('');

  // 본문 및 페이지네이션 최초 로드 위임
  renderAssetsTableBody(tabKey);
}

// -------------------------------------------------------------
// 6-1. 다중 선택 드랍다운 팝오버 동적 빌더 & 핸들러
// -------------------------------------------------------------
function populateSingleAssetsDropdown(tabKey, col) {
  const safeColId = encodeURIComponent(col).replace(/%/g, '_');
  const dd = document.getElementById(`assetsMsDropdown_${tabKey}_${safeColId}`);
  if (!dd) return;

  const tableData = assetsState.data[tabKey];
  const rows = tableData.rows || [];

  if (!assetsState.multiFilters[tabKey]) assetsState.multiFilters[tabKey] = {};
  if (!assetsState.multiFilters[tabKey][col]) assetsState.multiFilters[tabKey][col] = new Set();
  const currentSet = assetsState.multiFilters[tabKey][col];

  const uniqueSet = new Set();
  let hasEmptyCell = false;

  rows.forEach(r => {
    const rawVal = r[col];
    const strVal = String(rawVal !== undefined && rawVal !== null ? rawVal : '').trim();
    if (!strVal) {
      hasEmptyCell = true;
    } else {
      uniqueSet.add(strVal);
    }
  });

  const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b, 'ko-KR', { numeric: true }));
  if (hasEmptyCell) {
    unique.unshift('(blank)');
  }

  const validSet = new Set(unique);
  for (const v of currentSet) {
    if (!validSet.has(v)) currentSet.delete(v);
  }

  const msText = document.getElementById(`assetsMsText_${tabKey}_${safeColId}`);
  if (msText) msText.textContent = !currentSet.size ? 'All' : `${currentSet.size} selected`;

  dd.innerHTML = `
    <label class="multiselect-item">
      <input type="checkbox" id="assetsChkAll_${tabKey}_${safeColId}" ${!currentSet.size ? 'checked' : ''} onchange="selectAllAssetsDropdown('${tabKey}', '${col}', this)">
      <span>(Select All)</span>
    </label>
    <hr style="margin: 3px 0; border: 0; border-top: 1px solid #e5e7eb;">` +
    unique.map(val => {
      let displayLabel = String(val).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      if (val === '(blank)') displayLabel = '<span class="text-muted font-normal">(blank)</span>';
      const safeAttrVal = String(val).replace(/"/g, '&quot;').replace(/'/g, '&#39;');
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${safeAttrVal}" ${currentSet.has(val) ? 'checked' : ''} onchange="toggleAssetsDropdownItem('${tabKey}', '${col}', '${safeAttrVal}', this.checked)">
          <span>${displayLabel}</span>
        </label>`;
    }).join('');
}

function toggleAssetsDropdown(tabKey, col) {
  const safeColId = encodeURIComponent(col).replace(/%/g, '_');
  const dd = document.getElementById(`assetsMsDropdown_${tabKey}_${safeColId}`);
  const btn = document.getElementById(`assetsMsBtn_${tabKey}_${safeColId}`);
  if (!dd || !btn) return;

  const isShowing = dd.classList.contains('show');
  document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

  if (!isShowing) {
    populateSingleAssetsDropdown(tabKey, col);
    const r = btn.getBoundingClientRect();
    dd.style.top = `${r.bottom + 4}px`;
    dd.style.left = `${Math.max(10, Math.min(r.left, window.innerWidth - 240))}px`;
    dd.classList.add('show');
  }
}

function selectAllAssetsDropdown(tabKey, col, chk) {
  const safeColId = encodeURIComponent(col).replace(/%/g, '_');
  if (assetsState.multiFilters[tabKey]?.[col]) {
    assetsState.multiFilters[tabKey][col].clear();
  }
  document.querySelectorAll(`#assetsMsDropdown_${tabKey}_${safeColId} input[type="checkbox"]`).forEach(c => {
    if (c !== chk) c.checked = false;
  });
  const msText = document.getElementById(`assetsMsText_${tabKey}_${safeColId}`);
  if (msText) msText.textContent = 'All';

  assetsState.pagination[tabKey].page = 1;
  renderAssetsTableBody(tabKey);
}

function toggleAssetsDropdownItem(tabKey, col, val, checked) {
  if (!assetsState.multiFilters[tabKey]) assetsState.multiFilters[tabKey] = {};
  if (!assetsState.multiFilters[tabKey][col]) assetsState.multiFilters[tabKey][col] = new Set();

  const set = assetsState.multiFilters[tabKey][col];
  checked ? set.add(val) : set.delete(val);

  const safeColId = encodeURIComponent(col).replace(/%/g, '_');
  const chkAll = document.getElementById(`assetsChkAll_${tabKey}_${safeColId}`);
  if (chkAll) chkAll.checked = !set.size;
  const msText = document.getElementById(`assetsMsText_${tabKey}_${safeColId}`);
  if (msText) msText.textContent = !set.size ? 'All' : `${set.size} selected`;

  assetsState.pagination[tabKey].page = 1;
  renderAssetsTableBody(tabKey);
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

  document.querySelectorAll(`#assetsSubPane${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)} .filter-input`).forEach(input => {
    if (input.tagName === 'INPUT') input.value = '';
  });

  document.querySelectorAll(`#assetsSubPane${tabKey.charAt(0).toUpperCase() + tabKey.slice(1)} .multiselect-btn-text`).forEach(el => {
    el.textContent = 'All';
  });

  renderAssetsTableBody(tabKey);
}

// 드롭다운 외부 클릭 시 자동 닫기 핸들러 연동
document.addEventListener('click', e => {
  if (!e.target.closest('.multiselect-container')) {
    document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));
  }
});

function goToAssetsPage(tabKey, targetPage) {
  assetsState.pagination[tabKey].page = targetPage;
  renderAssetsTableBody(tabKey);
}

function changeAssetsPageSize(tabKey, newSize) {
  assetsState.pagination[tabKey].pageSize = parseInt(newSize, 10) || 50;
  assetsState.pagination[tabKey].page = 1;
  renderAssetsTableBody(tabKey);
}

// Window 전역 export
window.initAssetsModule = initAssetsModule;
window.loadAssetsData = loadAssetsData;
window.switchAssetsSubTab = switchAssetsSubTab;
window.toggleAssetsFixedSummary = toggleAssetsFixedSummary;
window.toggleAssetsOfficetelSummary = toggleAssetsOfficetelSummary;
window.onAssetsFilterChange = onAssetsFilterChange;
window.resetAssetsFilters = resetAssetsFilters;
window.goToAssetsPage = goToAssetsPage;
window.changeAssetsPageSize = changeAssetsPageSize;
window.toggleAssetsDropdown = toggleAssetsDropdown;
window.selectAllAssetsDropdown = selectAllAssetsDropdown;
window.toggleAssetsDropdownItem = toggleAssetsDropdownItem;
window.onMonthlyYearChange = onMonthlyYearChange;