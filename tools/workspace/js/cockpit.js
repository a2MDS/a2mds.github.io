/**
 * a2MDS Cockpit Module
 * 3 Domains: Strategy | Finance & Tax (Dashboard + Fixed Costs, Financial Records, Tax Filing) | Accounts
 */

const COCKPIT_API_URL = window.APP_CONFIG?.COCKPIT_API_URL || 'https://script.google.com/macros/s/AKfycbxwPeAGqxjvBHPRF0S4zrXKOJ-luwhdJk7yFAMYqbDAhS4LR_7s11XWbXM62wERlQkn2A/exec';

const DEFAULT_TAX_INPUTS = {
  revenue: 43000000,
  actualExpense: 3000000,
  healthInsurance: 420000,
  baseExpenseRate: 16,
  dedPersonal: 1500000,
  dedYellow: 5000000,
  dedNps: 1600000,
  pensionSavings: 6000000
};

const TAB_META = {
  finance: { pfx: 'fin', filterRowId: 'finTableFilterRow', badgeId: 'finBadgeCount' },
  accounts: { pfx: 'acc', filterRowId: 'accTableFilterRow', badgeId: 'accountsBadgeCount' }
};

let cockpitState = {
  strategy: [],
  finance: [],
  fixedCosts: [],
  accounts: [],
  currentGroup: 'strategy',
  currentFinSub: 'dashboard',
  dashboardYear: String(new Date().getFullYear()),
  isLoaded: false,
  textFilters: { finance: {}, accounts: {} },
  multiFilters: {
    finance: { type: new Set(), category: new Set(), client: new Set(), transaction: new Set(), taxType: new Set() },
    accounts: { site: new Set(), companyId: new Set(), rootOrgUnit: new Set() }
  },
  pagination: {
    finance: { page: 1, pageSize: 50 },
    accounts: { page: 1, pageSize: 50 }
  },
  taxPeriod: '',
  taxInputs: { ...DEFAULT_TAX_INPUTS }
};

// =========================================================================
// 0. COMMON HELPERS & HTML BUILDERS
// =========================================================================
function getCockpitAuthKey() {
  const key = typeof getStoredAuthKey === 'function' ? getStoredAuthKey() : '';
  if (!key) document.getElementById('authLockOverlay')?.style.setProperty('display', 'flex');
  return key;
}

function parseCleanInt(val, fallback = 0) {
  const num = parseInt(String(val || '').replace(/[^\d-]/g, ''), 10);
  return isNaN(num) ? fallback : num;
}

function buildMsFilterTh(tab, key) {
  const pfx = TAB_META[tab].pfx;
  return `
    <th class="filter-th">
      <div class="multiselect-container">
        <button type="button" class="multiselect-btn" id="${pfx}MsBtn_${key}" onclick="toggleCockpitDropdown('${tab}', '${key}')">
          <span class="multiselect-btn-text" id="${pfx}MsText_${key}">All</span>
          <span class="text-xs text-muted">▼</span>
        </button>
        <div class="multiselect-dropdown" id="${pfx}MsDropdown_${key}"></div>
      </div>
    </th>`;
}

function buildTextFilterTh(tab, col, placeholder, id = '') {
  const idAttr = id ? `id="${id}"` : '';
  return `<th class="filter-th"><input type="text" ${idAttr} class="filter-input" placeholder="${placeholder}" oninput="onCockpitTextFilter('${tab}', '${col}', this.value)"></th>`;
}

function buildCockpitPaginationBar(tab) {
  const pfx = TAB_META[tab].pfx;
  return `<div class="pagination-bar">${buildPaginationBarHtml({
    pageSizeId: `${pfx}PageSizeSelect`,
    prevId: `${pfx}BtnPrevPage`,
    nextId: `${pfx}BtnNextPage`,
    infoId: `${pfx}PageInfoDisplay`,
    pageSize: 50,
    pageSizeOptions: [25, 50, 100],
    onPageSizeChange: `changeCockpitPageSize('${tab}', this.value)`,
    onPrev: `goToCockpitPage('${tab}', cockpitState.pagination['${tab}'].page - 1)`,
    onNext: `goToCockpitPage('${tab}', cockpitState.pagination['${tab}'].page + 1)`
  })}</div>`;
}

// =========================================================================
// 1. MODULE ENTRY & BASE LAYOUT
// =========================================================================
function initCockpitModule(forceReload = false) {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const container = document.getElementById('cockpit-module');
  if (!container) return;

  if (!cockpitState.isLoaded || forceReload) {
    renderCockpitBase(container);
    loadCockpitData();
  }
}

function renderCockpitBase(container) {
  container.innerHTML = `
    <div class="smelter-sub-tabs-wrapper flex-between" style="margin-top:4px;">
      <div class="smelter-sub-tabs">
        <button type="button" class="smelter-sub-tab-btn active" id="btnCockpitGroup_strategy" onclick="switchCockpitGroup('strategy')">🎯 Strategy</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnCockpitGroup_financeGroup" onclick="switchCockpitGroup('financeGroup')">💰 Finance &amp; Tax</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnCockpitGroup_accounts" onclick="switchCockpitGroup('accounts')">🔑 Accounts</button>
      </div>
      <div class="flex-start gap-1" style="padding-right:4px;">
        <a href="https://calendar.google.com/" target="_blank" rel="noopener noreferrer" class="btn-action-soft btn-gnb-pw" style="text-decoration:none;" data-tooltip="Open Google Calendar">📅 Calendar ↗</a>
      </div>
    </div>

    <!-- GROUP 1: Strategy -->
    <div id="cockpitGroup_strategy" class="smelter-sub-pane active">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Business Strategy &amp; Roadmap <span class="viewer-badge" id="strategyBadgeCount">4 pillars</span></div>
        </div>
        <div id="cockpitStrategyGrid" class="strategy-grid"></div>
      </div>
    </div>

    <!-- GROUP 2: Finance & Tax -->
    <div id="cockpitGroup_financeGroup" class="smelter-sub-pane" style="display:none;">
      <div class="flex-start mb-3">
        <div class="gadsl-sub-tabs">
          <button type="button" class="gadsl-sub-tab-btn active" id="btnFinSub_dashboard" onclick="switchFinanceSubView('dashboard')">📊 Dashboard</button>
          <button type="button" class="gadsl-sub-tab-btn" id="btnFinSub_finance" onclick="switchFinanceSubView('finance')">📋 Financial Records</button>
          <button type="button" class="gadsl-sub-tab-btn" id="btnFinSub_tax" onclick="switchFinanceSubView('tax')">💰 Tax Filing</button>
        </div>
      </div>

      <!-- 2-A. Dashboard (+ Fixed Costs) -->
      <div id="cockpitSubPaneDashboard" class="gadsl-tab-pane active">
        <div class="viewer-box">
          <div class="viewer-header">
            <div class="viewer-title">Financial Status &amp; Category Breakdown</div>
            <div class="viewer-actions flex-start gap-2">
              <label class="text-sm font-semibold text-muted">Year Filter:</label>
              <select id="cockpitDashboardYearSelect" class="page-select" onchange="onDashboardYearChange(this.value)" style="min-width:110px;"></select>
            </div>
          </div>
          <div id="cockpitDashboardContainer" class="flex-col" style="padding:16px 20px; gap:20px;">
            <div>
              <div class="flex-between mb-2">
                <h4 class="text-main font-bold" style="margin:0; font-size:0.95rem;">📌 Type Summary</h4>
                <span class="text-xs text-muted">💡 카드를 클릭하면 Financial Records 해당 장부로 즉시 이동합니다.</span>
              </div>
              <div id="dashTypeCardsWrap" class="kpi-grid"></div>
            </div>
            <div style="display:grid; grid-template-columns:repeat(auto-fit, minmax(320px, 1fr)); gap:16px;">
              <div class="cat-breakdown-box">
                <div class="cat-breakdown-header">
                  <h5 class="cat-breakdown-title kpi-val-green">🟢 Revenue by Category (매출)</h5>
                  <span id="dashRevTotalBadge" class="cat-breakdown-title kpi-val-green text-sm">₩0</span>
                </div>
                <div id="dashRevCategoryList" class="cat-list"></div>
              </div>
              <div class="cat-breakdown-box">
                <div class="cat-breakdown-header">
                  <h5 class="cat-breakdown-title kpi-val-amber">🟠 Expense by Category (매입)</h5>
                  <span id="dashExpTotalBadge" class="cat-breakdown-title kpi-val-amber text-sm">₩0</span>
                </div>
                <div id="dashExpCategoryList" class="cat-list"></div>
              </div>
            </div>
          </div>
        </div>

        <div class="viewer-box">
          <div class="viewer-header">
            <div class="viewer-title">📌 Fixed Costs Management <span class="viewer-badge" id="fixedBadgeCount">0 items</span></div>
            <div class="viewer-actions flex-start gap-2">
              <span id="fixedTotalCostBadge" class="text-sm font-normal text-main" style="background:#f1f5f9; border:1px solid var(--border-gray); padding:4px 10px; border-radius:6px;">Total Cost: ₩0</span>
            </div>
          </div>
          <div class="table-wrapper" style="min-height:auto;">
            <table class="data-table" id="cockpitFixedTable">
              <thead>
                <tr>
                  <th class="data-table-th col-cf-no">No</th>
                  <th class="data-table-th col-cf-item">Item</th>
                  <th class="data-table-th col-cf-vendor">Vendor</th>
                  <th class="data-table-th col-cf-cost">Cost</th>
                  <th class="data-table-th col-cf-vat">VAT</th>
                  <th class="data-table-th col-cf-first">First Purchase</th>
                  <th class="data-table-th col-cf-interval">Interval</th>
                  <th class="data-table-th col-cf-remarks">Remarks</th>
                </tr>
              </thead>
              <tbody id="cockpitFixedTableBody"></tbody>
            </table>
          </div>
        </div>
      </div>

      <!-- 2-B. Financial Records -->
      <div id="cockpitSubPaneFinance" class="gadsl-tab-pane" style="display:none;">
        <div class="viewer-box">
          <div class="viewer-header">
            <div class="viewer-title">Master Index <span class="viewer-badge" id="finBadgeCount">0 entries</span></div>
            <div class="viewer-actions flex-start gap-2">
              <span id="finFilteredSummaryBadge" class="text-sm font-normal text-main" style="background:#f1f5f9; border:1px solid var(--border-gray); padding:4px 10px; border-radius:6px;">Total(₩): ₩0 | Supply: ₩0 | Tax: ₩0</span>
              <button type="button" class="btn-action-soft" onclick="resetCockpitFilters('finance')" data-tooltip="Clear all filters">🧹 Clear</button>
            </div>
          </div>
          <div class="table-wrapper">
            <table class="data-table" id="cockpitFinanceTable">
              <thead>
                <tr>
                  <th class="data-table-th col-fin-no">No.</th>
                  <th class="data-table-th col-fin-date">Date</th>
                  <th class="data-table-th col-fin-type">Type</th>
                  <th class="data-table-th col-fin-cat">Category</th>
                  <th class="data-table-th col-fin-client">Client</th>
                  <th class="data-table-th col-fin-tx">Transaction</th>
                  <th class="data-table-th col-fin-desc">Description</th>
                  <th class="data-table-th col-fin-tax-type">Tax_Type</th>
                  <th class="data-table-th col-fin-usd">Total($)</th>
                  <th class="data-table-th col-fin-krw">Total(₩)</th>
                  <th class="data-table-th col-fin-supply">Supply</th>
                  <th class="data-table-th col-fin-tax">Tax</th>
                </tr>
                <tr id="finTableFilterRow">
                  <th class="filter-th"></th>
                  ${buildTextFilterTh('finance', 'date', 'Date...', 'filterFinDate')}
                  ${buildMsFilterTh('finance', 'type')}
                  ${buildMsFilterTh('finance', 'category')}
                  ${buildMsFilterTh('finance', 'client')}
                  ${buildMsFilterTh('finance', 'transaction')}
                  ${buildTextFilterTh('finance', 'description', 'Description...')}
                  ${buildMsFilterTh('finance', 'taxType')}
                  ${buildTextFilterTh('finance', 'usd', '$...')}
                  ${buildTextFilterTh('finance', 'krw', '₩...')}
                  <th class="filter-th"></th>
                  <th class="filter-th"></th>
                </tr>
              </thead>
              <tbody id="cockpitFinanceTableBody"></tbody>
            </table>
          </div>
          ${buildCockpitPaginationBar('finance')}
        </div>
      </div>

      <!-- 2-C. Tax Filing -->
      <div id="cockpitSubPaneTax" class="gadsl-tab-pane" style="display:none;">
        <div class="viewer-box">
          <div class="viewer-header">
            <div class="viewer-title">Tax Filing Report</div>
            <div class="viewer-actions flex-start" style="gap:10px;">
              <span class="text-xs text-muted" style="background:#f1f5f9; padding:4px 8px; border-radius:4px; border:1px solid #e2e8f0; white-space:nowrap;">
                🗓 부가세 신고: <strong>1월 &amp; 7월</strong> <span style="color:#cbd5e1; margin:0 4px;">|</span> 종소세 신고: <strong>5월</strong>
              </span>
              <select id="taxFilingPeriodSelect" class="page-select" style="min-width:230px;" onchange="onTaxPeriodChange(this.value)"></select>
            </div>
          </div>
          <div style="padding:16px;">
            <div id="taxVatSectionBlock" style="display:none;">
              <h4 class="text-main flex-between mb-2" style="margin-top:0; font-size:0.95rem; font-weight:600;">
                <span>VAT Declaration</span>
                <span id="taxVatNetBadge" class="text-sm font-medium" style="padding:2px 8px; border-radius:4px;">-</span>
              </h4>
              <div class="table-wrapper" style="border:1px solid var(--border-gray); border-radius:4px; min-height:auto; max-height:none; overflow-y:visible;">
                <table class="data-table" id="taxVatTable">
                  <thead>
                    <tr>
                      <th class="data-table-th col-vat-entry">구분 (Hometax Entry)</th>
                      <th class="data-table-th col-vat-detail">세부 내역 및 증빙</th>
                      <th class="data-table-th col-vat-supply">공급가액 (Supply Value)</th>
                      <th class="data-table-th col-vat-tax">세액 (Tax Amount)</th>
                    </tr>
                  </thead>
                  <tbody id="taxVatTableBody"></tbody>
                </table>
              </div>
            </div>

            <div id="taxIncomeSectionBlock" style="display:none;">
              <div class="flex-between mb-2">
                <h4 class="text-main flex-start gap-2" style="margin:0; font-size:0.95rem; font-weight:600;">
                  <span>절세전략비교 (종합소득세 시뮬레이션)</span>
                  <span class="text-xs font-normal" style="color:#0369a1; background:#e0f2fe; padding:2px 8px; border-radius:12px; border:1px solid #bae6fd;">간편장부 입력 시 기준경비 자동 반영</span>
                </h4>
                <div class="flex-start gap-2">
                  <button type="button" class="btn-action-soft text-xs" onclick="resetTaxInputsToDefault()" style="padding:3px 8px;" title="시트 원본 기본값으로 복원">↺ 원본값 리셋</button>
                  <span id="taxIncomeNetBadge" class="text-sm font-medium" style="padding:2px 8px; border-radius:4px;">-</span>
                </div>
              </div>
              <div class="table-wrapper mb-4" style="border:1px solid var(--border-gray); border-radius:4px; min-height:auto; max-height:none; overflow-y:visible;">
                <table class="data-table" id="taxStrategyTable">
                  <thead><tr></tr></thead>
                  <tbody id="taxStrategyTableBody"></tbody>
                </table>
              </div>
              <div class="bg-slate" style="border:1px solid var(--border-gray); border-radius:4px; padding:12px 16px; font-size:0.82rem; line-height:1.6;">
                <div class="font-semibold mb-1" style="color:#15803d;">💡 무엇이 유리한지 여기서 비교 &amp; 3대 절세 행동 요령</div>
                <div class="text-body">
                  1. <strong>간편장부 작성 필수:</strong> 용인시 일반 창업 감면(산출세액 50%)은 간편장부 기장 시에만 적용되며, 기준경비 추계신고 시 전액 배제됩니다.<br>
                  2. <strong>공제 한도 최대 채우기:</strong> 노란우산공제(최대 500만 원)와 개인연금저축(최대 600만 원)은 한도까지 납입하여 세액공제를 극대화합니다.<br>
                  3. 가계 생활비 등 기타 지출은 <strong>와이프 명의 카드로 집중</strong>하여 대표님 장부 단순성 및 공제 비율을 최적화합니다.
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>

    <!-- GROUP 3: Accounts -->
    <div id="cockpitGroup_accounts" class="smelter-sub-pane" style="display:none;">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">System &amp; Service Accounts <span class="viewer-badge" id="accountsBadgeCount">0 entries</span></div>
          <div class="viewer-actions">
            <button type="button" class="btn-action-soft" onclick="resetCockpitFilters('accounts')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="cockpitAccountsTable">
            <thead>
              <tr>
                <th class="data-table-th col-acc-no">No.</th>
                <th class="data-table-th col-acc-site">Site</th>
                <th class="data-table-th col-acc-compid">Company ID</th>
                <th class="data-table-th col-acc-orgunit">Root / Org Unit</th>
                <th class="data-table-th col-acc-id">ID / Email</th>
                <th class="data-table-th col-acc-remarks">Remarks</th>
              </tr>
              <tr id="accTableFilterRow">
                <th class="filter-th"></th>
                ${buildMsFilterTh('accounts', 'site')}
                ${buildMsFilterTh('accounts', 'companyId')}
                ${buildMsFilterTh('accounts', 'rootOrgUnit')}
                ${buildTextFilterTh('accounts', 'idEmail', 'ID/Email...')}
                ${buildTextFilterTh('accounts', 'remarks', 'Remarks...')}
              </tr>
            </thead>
            <tbody id="cockpitAccountsTableBody"></tbody>
          </table>
        </div>
        ${buildCockpitPaginationBar('accounts')}
      </div>
    </div>
  `;
}

// =========================================================================
// 2. DATA FETCH & INITIALIZATION
// =========================================================================
async function loadCockpitData() {
  if (typeof isWorkspaceAdmin === 'function' && !isWorkspaceAdmin()) return;
  const authKey = getCockpitAuthKey();
  if (!authKey) return;

  try {
    const res = await fetch(COCKPIT_API_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ auth: authKey, action: 'getCockpitData' })
    });
    const json = await res.json();

    if (json.status === 'auth_failed') {
      if (typeof clearStoredAuthKey === 'function') clearStoredAuthKey();
      document.getElementById('authLockOverlay')?.style.setProperty('display', 'flex');
      return;
    }

    if (json.success && json.data) {
      cockpitState.strategy = json.data.strategy || [];
      cockpitState.finance = json.data.finance || [];
      cockpitState.accounts = json.data.accounts || [];
      cockpitState.fixedCosts = (json.data.fixedCosts || []).map((r, idx) => Array.isArray(r) ? ({
        no: idx + 1,
        item: trimVal(r[0]),
        vendor: trimVal(r[1]),
        vendorLink: trimVal(r[2]),
        cost: parseCleanInt(r[3], 0),
        vat: parseCleanInt(r[4], 0),
        firstPurchase: String(r[5] || '').slice(0, 10),
        interval: trimVal(r[6]) || 'Annual',
        remarks: trimVal(r[7])
      }) : { ...r, no: idx + 1 });

      cockpitState.isLoaded = true;
      populateTaxPeriodDropdown();
      populateDashboardYearDropdown();

      renderStrategyView();
      renderDashboardView();
      renderFixedCostsTable();
      renderFinanceTable();
      renderTaxFilingView();
      renderAccountsTable();

      switchCockpitGroup('strategy');
    }
  } catch (err) {
    console.error('Failed to load cockpit data:', err);
  }
}

// =========================================================================
// 3. TAB NAVIGATION
// =========================================================================
function switchCockpitGroup(group) {
  cockpitState.currentGroup = group;
  ['strategy', 'financeGroup', 'accounts'].forEach(g => {
    document.getElementById(`btnCockpitGroup_${g}`)?.classList.toggle('active', g === group);
    const pane = document.getElementById(`cockpitGroup_${g}`);
    if (pane) pane.style.display = (g === group) ? 'block' : 'none';
  });

  if (group === 'strategy') renderStrategyView();
  if (group === 'financeGroup') switchFinanceSubView(cockpitState.currentFinSub || 'dashboard');
  if (group === 'accounts') renderAccountsTable();
}

function switchFinanceSubView(sub) {
  cockpitState.currentFinSub = sub;
  const map = { dashboard: 'cockpitSubPaneDashboard', finance: 'cockpitSubPaneFinance', tax: 'cockpitSubPaneTax' };
  Object.entries(map).forEach(([k, paneId]) => {
    document.getElementById(`btnFinSub_${k}`)?.classList.toggle('active', k === sub);
    const pane = document.getElementById(paneId);
    if (pane) pane.style.display = (k === sub) ? 'block' : 'none';
  });

  if (sub === 'dashboard') { renderDashboardView(); renderFixedCostsTable(); }
  if (sub === 'finance') renderFinanceTable();
  if (sub === 'tax') renderTaxFilingView();
}

// =========================================================================
// 4. UNIFIED MULTISELECT DROPDOWN & PAGINATION / FILTER ENGINE
// =========================================================================
const getCockpitDataset = tab => cockpitState[tab] || [];

function checkCockpitMultiMatch(cellVal, set) {
  if (!set || !set.size) return true;
  const v = cleanVal(cellVal);
  return v ? set.has(v) : set.has('(blank)');
}

function toggleCockpitDropdown(tab, key) {
  const pfx = TAB_META[tab].pfx;
  const ddId = `${pfx}MsDropdown_${key}`;
  const btnId = `${pfx}MsBtn_${key}`;
  const txtId = `${pfx}MsText_${key}`;
  const chkAllId = `${pfx}ChkAll_${key}`;

  WsDropdown.toggle(ddId, btnId, dd => {
    const currentSet = cockpitState.multiFilters[tab][key];
    const uniqueSet = new Set();
    let hasBlank = false;

    getCockpitDataset(tab).forEach(item => {
      const v = cleanVal(item[key]);
      if (!v) hasBlank = true;
      else uniqueSet.add(v);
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
        triggerCockpitTableRender(tab);
      },
      onToggle: (val, checked) => {
        checked ? currentSet.add(val) : currentSet.delete(val);
        WsDropdown.syncLabel(txtId, currentSet, chkAllId);
        triggerCockpitTableRender(tab);
      }
    });
  });
}

function triggerCockpitTableRender(tab) {
  cockpitState.pagination[tab].page = 1;
  renderCockpitTab(tab);
}

function renderCockpitTab(tab) {
  if (tab === 'finance') renderFinanceTable();
  else if (tab === 'accounts') renderAccountsTable();
}

function onCockpitTextFilter(tab, col, val) {
  cockpitState.textFilters[tab][col] = val.trim();
  triggerCockpitTableRender(tab);
}

function resetCockpitFilters(tab) {
  cockpitState.textFilters[tab] = {};
  Object.values(cockpitState.multiFilters[tab]).forEach(set => set.clear());
  const { filterRowId } = TAB_META[tab];

  document.querySelectorAll(`#${filterRowId} input`).forEach(el => { el.value = ''; });
  document.querySelectorAll(`#${filterRowId} .multiselect-btn-text`).forEach(el => { el.textContent = 'All'; });

  triggerCockpitTableRender(tab);
}

function goToCockpitPage(tab, page) {
  const p = cockpitState.pagination[tab];
  const totalPages = p.totalPages || 1;
  if (page < 1 || page > totalPages) return;
  p.page = page;
  renderCockpitTab(tab);
}

function changeCockpitPageSize(tab, newSize) {
  cockpitState.pagination[tab].pageSize = parseInt(newSize, 10) || 50;
  triggerCockpitTableRender(tab);
}

function paginateAndSync(tab, filteredRows) {
  const { pfx, badgeId } = TAB_META[tab];
  const p = cockpitState.pagination[tab];
  const totalItems = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / p.pageSize));
  p.totalPages = totalPages;
  if (p.page > totalPages) p.page = totalPages;

  const startIdx = (p.page - 1) * p.pageSize;
  const pagedRows = filteredRows.slice(startIdx, startIdx + p.pageSize);

  const badge = document.getElementById(badgeId);
  if (badge) badge.textContent = `${totalItems} entries`;

  syncPaginationUI({
    infoId: `${pfx}PageInfoDisplay`,
    prevId: `${pfx}BtnPrevPage`,
    nextId: `${pfx}BtnNextPage`,
    page: p.page,
    totalPages
  });

  return { pagedRows, startIdx };
}

// =========================================================================
// 5. STRATEGY VIEW
// =========================================================================
function renderStrategyView() {
  const container = document.getElementById('cockpitStrategyGrid');
  const badge = document.getElementById('strategyBadgeCount');
  if (!container) return;

  const list = cockpitState.strategy || [];
  if (badge) badge.textContent = `${list.length} pillars`;

  if (!list.length) {
    container.innerHTML = '<div class="empty-state-row" style="grid-column:1/-1; padding:40px;">등록된 전략 데이터가 없습니다. Google Sheets의 Strategy 탭을 확인해 주세요.</div>';
    return;
  }

  const getTheme = title => {
    const t = String(title || '').toLowerCase();
    if (t.includes('목표') || t.includes('objective')) return { cls: 'theme-objective', badge: 'Core Missions' };
    if (t.includes('기본') || t.includes('fundamental')) return { cls: 'theme-activities', badge: 'Daily Operations' };
    if (t.includes('단기') || t.includes('short')) return { cls: 'theme-shortterm', badge: 'Immediate Execution' };
    if (t.includes('장기') || t.includes('long')) return { cls: 'theme-longterm', badge: 'Growth & Expansion' };
    return { cls: 'theme-objective', badge: 'Strategy' };
  };

  container.innerHTML = list.map(item => {
    const meta = getTheme(item.title);
    const korItems = String(item.detailsKor || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const engItems = String(item.detailsEng || '').split(/\r?\n/).map(s => s.trim()).filter(Boolean);
    const count = Math.max(korItems.length, engItems.length);

    let itemsHtml = '';
    for (let i = 0; i < count; i++) {
      itemsHtml += `
        <li class="strategy-item-box">
          <div class="strategy-item-kor"><span class="strategy-bullet-icon">▪</span><span>${escapeHtml(korItems[i] || '')}</span></div>
          ${engItems[i] ? `<div class="strategy-item-eng">${escapeHtml(engItems[i])}</div>` : ''}
        </li>`;
    }

    return `
      <div class="strategy-card ${meta.cls}">
        <div class="strategy-card-header">
          <h4 class="strategy-card-title"><span>${escapeHtml(item.title)}</span></h4>
          <span class="strategy-card-badge">${meta.badge}</span>
        </div>
        <ul class="strategy-items-list">${itemsHtml || '<li class="text-muted text-xs">내역 없음</li>'}</ul>
      </div>`;
  }).join('');
}

// =========================================================================
// 6. DASHBOARD & FIXED COSTS
// =========================================================================
function populateDashboardYearDropdown() {
  const select = document.getElementById('cockpitDashboardYearSelect');
  if (!select) return;

  const years = Array.from(new Set(
    cockpitState.finance.map(r => (r.date || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y))
  )).sort((a, b) => Number(b) - Number(a));

  select.innerHTML = '<option value="ALL">All Years</option>' + years.map(y => `<option value="${y}">${y}</option>`).join('');
  const currentYear = String(new Date().getFullYear());
  const defaultYear = years.includes(currentYear) ? currentYear : (years[0] || 'ALL');
  cockpitState.dashboardYear = (cockpitState.dashboardYear === 'ALL' || years.includes(cockpitState.dashboardYear)) ? cockpitState.dashboardYear : defaultYear;
  select.value = cockpitState.dashboardYear;
}

function onDashboardYearChange(year) {
  cockpitState.dashboardYear = year;
  renderDashboardView();
}

function navigateToFinanceWithFilter(type = null, category = null) {
  resetCockpitFilters('finance');

  if (cockpitState.dashboardYear && cockpitState.dashboardYear !== 'ALL') {
    cockpitState.textFilters.finance.date = cockpitState.dashboardYear;
    const dateInput = document.getElementById('filterFinDate');
    if (dateInput) dateInput.value = cockpitState.dashboardYear;
  }
  if (type) {
    cockpitState.multiFilters.finance.type.add(type);
    WsDropdown.syncLabel('finMsText_type', cockpitState.multiFilters.finance.type);
  }
  if (category) {
    cockpitState.multiFilters.finance.category.add(category);
    WsDropdown.syncLabel('finMsText_category', cockpitState.multiFilters.finance.category);
  }

  switchCockpitGroup('financeGroup');
  switchFinanceSubView('finance');
}

function renderDashboardView() {
  const targetYear = cockpitState.dashboardYear || 'ALL';
  const rows = cockpitState.finance.filter(r => r.date && (targetYear === 'ALL' || r.date.startsWith(targetYear)));

  let revTotal = 0, revSupply = 0, revTax = 0, expTotal = 0, expTaxDeductible = 0, taxTotal = 0;
  const catRevMap = {}, catExpMap = {};

  rows.forEach(r => {
    const krw = Math.round(Number(r.totalKRW) || 0);
    const supply = Math.round(Number(r.supply) || 0);
    const tax = Math.round(Number(r.tax) || 0);
    const cat = trimVal(r.category) || '기타';

    if (r.type === '매출') {
      revTotal += krw; revSupply += supply; revTax += tax;
      catRevMap[cat] = (catRevMap[cat] || 0) + krw;
    } else if (r.type === '매입') {
      expTotal += krw; expTaxDeductible += tax;
      catExpMap[cat] = (catExpMap[cat] || 0) + krw;
    } else if (r.type === '세금') {
      taxTotal += krw;
    }
  });

  const netProfit = revTotal - expTotal;
  const marginPct = revTotal > 0 ? Math.round((netProfit / revTotal) * 100) : 0;

  const cards = [
    { title: '매출 합계 (Revenue)', badge: 'Click ↗', cls: 'kpi-val-green', val: revTotal, sub: `Supply ₩${revSupply.toLocaleString('ko-KR')} / Tax ₩${revTax.toLocaleString('ko-KR')}`, type: "'매출'" },
    { title: '매입 합계 (Expense)', badge: 'Click ↗', cls: 'kpi-val-amber', val: expTotal, sub: `Input Tax Deductible ₩${expTaxDeductible.toLocaleString('ko-KR')}`, type: "'매입'" },
    { title: '순이익 (Revenue - Expense)', badge: 'All ↗', cls: netProfit >= 0 ? 'kpi-val-blue' : 'kpi-val-red', val: netProfit, sub: `Operating Margin: ${marginPct}%`, type: 'null' },
    { title: '세금 납부 합계 (Tax)', badge: 'Click ↗', cls: 'kpi-val-red', val: taxTotal, sub: 'VAT & Income Tax Paid', type: "'세금'" }
  ];

  const wrap = document.getElementById('dashTypeCardsWrap');
  if (wrap) {
    wrap.innerHTML = cards.map(c => `
      <div class="kpi-card clickable" onclick="navigateToFinanceWithFilter(${c.type}, null)">
        <div class="kpi-card-header">
          <span class="kpi-card-title text-body font-bold" style="font-size:0.82rem;">${c.title}</span>
          <span class="kpi-card-badge ${c.cls}">${c.badge}</span>
        </div>
        <div class="kpi-card-value ${c.cls}">₩${c.val.toLocaleString('ko-KR')}</div>
        <div class="kpi-card-sub">${c.sub}</div>
      </div>`).join('');
  }

  const renderBars = (map, total, listId, badgeId, color, typeParam) => {
    const listEl = document.getElementById(listId);
    const badgeEl = document.getElementById(badgeId);
    if (badgeEl) badgeEl.textContent = `₩${total.toLocaleString('ko-KR')}`;
    if (!listEl) return;

    const sorted = Object.entries(map).sort((a, b) => b[1] - a[1]);
    if (!sorted.length || !total) {
      listEl.innerHTML = '<div class="empty-state-row text-sm" style="padding:16px;">내역이 없습니다.</div>';
      return;
    }

    listEl.innerHTML = sorted.map(([name, amt]) => {
      const pct = Math.round((amt / total) * 100);
      return `
        <div class="cat-item" onclick="navigateToFinanceWithFilter('${typeParam}', '${escapeHtmlAttr(name)}')">
          <div class="cat-item-top">
            <span class="cat-item-name">${escapeHtml(name)}</span>
            <span class="cat-item-val">₩${amt.toLocaleString('ko-KR')} (${pct}%) ↗</span>
          </div>
          <div class="cat-bar-bg"><div class="cat-bar-fill" style="width:${pct}%; background:${color};"></div></div>
        </div>`;
    }).join('');
  };

  renderBars(catRevMap, revTotal, 'dashRevCategoryList', 'dashRevTotalBadge', '#16a34a', '매출');
  renderBars(catExpMap, expTotal, 'dashExpCategoryList', 'dashExpTotalBadge', '#d97706', '매입');
}

function renderFixedCostsTable() {
  const tbody = document.getElementById('cockpitFixedTableBody');
  const badge = document.getElementById('fixedBadgeCount');
  const totalBadge = document.getElementById('fixedTotalCostBadge');
  if (!tbody) return;

  const list = cockpitState.fixedCosts || [];
  const sumCost = list.reduce((acc, item) => acc + (Number(item.cost) || 0), 0);
  if (badge) badge.textContent = `${list.length} items`;
  if (totalBadge) totalBadge.textContent = `Total Cost: ₩${sumCost.toLocaleString('ko-KR')}`;

  if (!list.length) {
    tbody.innerHTML = '<tr><td colspan="8" class="empty-state-row text-sm">No fixed costs found.</td></tr>';
    return;
  }

  tbody.innerHTML = list.map((r, idx) => {
    const vLink = cleanVal(r.vendorLink);
    const vName = escapeHtml(r.vendor || '');
    const vendorHtml = vLink
      ? `<a href="${escapeHtmlAttr(vLink)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none;">${vName}</a>`
      : vName;

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${idx + 1}</td>
        <td class="data-cell text-main">${escapeHtml(r.item || '')}</td>
        <td class="data-cell">${vendorHtml}</td>
        <td class="data-cell cell-right">₩${(Number(r.cost) || 0).toLocaleString('ko-KR')}</td>
        <td class="data-cell cell-right text-muted">${Number(r.vat) ? `₩${Number(r.vat).toLocaleString('ko-KR')}` : ''}</td>
        <td class="data-cell cell-center text-muted">${escapeHtml(r.firstPurchase || '')}</td>
        <td class="data-cell cell-center"><span class="text-xs text-muted" style="background:#f1f5f9; padding:2px 6px; border-radius:4px;">${escapeHtml(r.interval || 'Annual')}</span></td>
        <td class="data-cell text-muted cell-ellipsis" title="${escapeHtmlAttr(r.remarks || '')}">${escapeHtml(r.remarks || '')}</td>
      </tr>`;
  }).join('');
}

// =========================================================================
// 7. DATA TABLES (FINANCE, ACCOUNTS)
// =========================================================================
function renderFinanceTable() {
  const tbody = document.getElementById('cockpitFinanceTableBody');
  if (!tbody) return;

  const f = cockpitState.textFilters.finance;
  const mf = cockpitState.multiFilters.finance;

  const filtered = cockpitState.finance.filter(row => {
    if (f.date && !String(row.date || '').includes(f.date)) return false;
    if (!checkCockpitMultiMatch(row.type, mf.type)) return false;
    if (!checkCockpitMultiMatch(row.category, mf.category)) return false;
    if (!checkCockpitMultiMatch(row.client, mf.client)) return false;
    if (!checkCockpitMultiMatch(row.transaction, mf.transaction)) return false;
    if (f.description && !String(row.description || '').toLowerCase().includes(f.description.toLowerCase())) return false;
    if (!checkCockpitMultiMatch(row.taxType, mf.taxType)) return false;
    if (f.usd && !String(row.totalUSD || '').includes(f.usd)) return false;
    if (f.krw && !String(Math.round(row.totalKRW)).includes(f.krw)) return false;
    return true;
  }).sort((a, b) => String(b.date || '').localeCompare(String(a.date || '')));

  const totals = filtered.reduce((acc, r) => {
    acc.usd += Math.round(Number(r.totalUSD) || 0);
    acc.krw += Math.round(Number(r.totalKRW) || 0);
    acc.supply += Math.round(Number(r.supply) || 0);
    acc.tax += Math.round(Number(r.tax) || 0);
    return acc;
  }, { usd: 0, krw: 0, supply: 0, tax: 0 });

  const sumBadge = document.getElementById('finFilteredSummaryBadge');
  if (sumBadge) {
    const usdPart = totals.usd ? `Total($): $${totals.usd.toLocaleString('en-US')} | ` : '';
    sumBadge.textContent = `${usdPart}Total(₩): ₩${totals.krw.toLocaleString('ko-KR')} | Supply: ₩${totals.supply.toLocaleString('ko-KR')} | Tax: ₩${totals.tax.toLocaleString('ko-KR')}`;
  }

  const { pagedRows, startIdx } = paginateAndSync('finance', filtered);
  if (!pagedRows.length) {
    tbody.innerHTML = '<tr><td colspan="12" class="empty-state-row text-sm">No records found.</td></tr>';
    return;
  }

  tbody.innerHTML = pagedRows.map((r, idx) => {
    const isInc = r.type === '매출', isTax = r.type === '세금';
    const tagBg = isInc ? '#ecfdf5' : (isTax ? '#fef3c7' : '#fef2f2');
    const tagColor = isInc ? '#16a34a' : (isTax ? '#d97706' : '#dc2626');
    const usd = r.totalUSD ? `$${Math.round(Number(r.totalUSD)).toLocaleString('en-US')}` : '';

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>
        <td class="data-cell">${escapeHtml(r.date)}</td>
        <td class="data-cell cell-center"><span style="background:${tagBg}; color:${tagColor}; padding:1px 4px; border-radius:4px; font-size:0.72rem;">${escapeHtml(r.type)}</span></td>
        <td class="data-cell text-body">${escapeHtml(r.category)}</td>
        <td class="data-cell">${escapeHtml(r.client)}</td>
        <td class="data-cell text-muted">${escapeHtml(r.transaction)}</td>
        <td class="data-cell cell-ellipsis" title="${escapeHtmlAttr(r.description)}">${escapeHtml(r.description)}</td>
        <td class="data-cell cell-center text-muted text-xs">${escapeHtml(r.taxType)}</td>
        <td class="data-cell cell-right kpi-val-green">${usd}</td>
        <td class="data-cell cell-right">₩${Math.round(Number(r.totalKRW) || 0).toLocaleString('ko-KR')}</td>
        <td class="data-cell cell-right text-muted">₩${Math.round(Number(r.supply) || 0).toLocaleString('ko-KR')}</td>
        <td class="data-cell cell-right text-muted">₩${Math.round(Number(r.tax) || 0).toLocaleString('ko-KR')}</td>
      </tr>`;
  }).join('');
}

function renderAccountsTable() {
  const tbody = document.getElementById('cockpitAccountsTableBody');
  if (!tbody) return;

  const f = cockpitState.textFilters.accounts;
  const mf = cockpitState.multiFilters.accounts;

  const filtered = cockpitState.accounts.filter(row => {
    if (!checkCockpitMultiMatch(row.site, mf.site)) return false;
    if (!checkCockpitMultiMatch(row.companyId, mf.companyId)) return false;
    if (!checkCockpitMultiMatch(row.rootOrgUnit, mf.rootOrgUnit)) return false;
    if (f.idEmail && !cleanVal(row.idEmail).toLowerCase().includes(f.idEmail.toLowerCase())) return false;
    if (f.remarks && !cleanVal(row.remarks).toLowerCase().includes(f.remarks.toLowerCase())) return false;
    return true;
  });

  const { pagedRows, startIdx } = paginateAndSync('accounts', filtered);
  if (!pagedRows.length) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state-row text-sm">No records found.</td></tr>';
    return;
  }

  tbody.innerHTML = pagedRows.map((r, idx) => `
    <tr>
      <td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>
      <td class="data-cell text-main">${escapeHtml(cleanVal(r.site))}</td>
      <td class="data-cell cell-center">${escapeHtml(cleanVal(r.companyId))}</td>
      <td class="data-cell cell-center">${escapeHtml(cleanVal(r.rootOrgUnit))}</td>
      <td class="data-cell">${escapeHtml(cleanVal(r.idEmail))}</td>
      <td class="data-cell col-multiline">${escapeHtml(cleanVal(r.remarks))}</td>
    </tr>`).join('');
}

// =========================================================================
// 8. TAX FILING ENGINE (VAT & INCOME TAX SIMULATION)
// =========================================================================
function populateTaxPeriodDropdown() {
  const select = document.getElementById('taxFilingPeriodSelect');
  if (!select) return;

  const curYear = String(new Date().getFullYear());
  const dataYears = new Set(cockpitState.finance.map(r => (r.date || '').slice(0, 4)).filter(y => /^\d{4}$/.test(y)));
  const allYears = Array.from(new Set([curYear, ...dataYears])).sort((a, b) => Number(b) - Number(a));

  select.innerHTML = allYears.map(y => `
    <option value="${y}-FY">${y} 종소세 (연간)</option>
    <option value="${y}-H2">${y} 하반기 부가세 (2기)</option>
    <option value="${y}-H1">${y} 상반기 부가세 (1기)</option>`).join('');

  if (!cockpitState.taxPeriod || !allYears.includes(cockpitState.taxPeriod.slice(0, 4))) {
    const latestYear = dataYears.has(curYear) ? curYear : (Array.from(dataYears).sort((a, b) => Number(b) - Number(a))[0] || curYear);
    cockpitState.taxPeriod = `${latestYear}-FY`;
  }
  select.value = cockpitState.taxPeriod;
}

const onTaxPeriodChange = period => { cockpitState.taxPeriod = period; renderTaxFilingView(); };
function onTaxInputChange(field, el) {
  const val = parseCleanInt(el.value, 0);
  cockpitState.taxInputs[field] = val;
  el.value = val.toLocaleString('ko-KR');
  renderTaxFilingView();
}
function onTaxRateChange(el) {
  const v = parseFloat(el.value);
  cockpitState.taxInputs.baseExpenseRate = isNaN(v) ? 0 : Math.min(100, Math.max(0, v));
  renderTaxFilingView();
}
function resetTaxInputsToDefault() {
  cockpitState.taxInputs = { ...DEFAULT_TAX_INPUTS };
  renderTaxFilingView();
}

function renderTaxFilingView() {
  const curY = String(new Date().getFullYear());
  const [y = curY, type = 'FY'] = (cockpitState.taxPeriod || `${curY}-FY`).split('-');
  const isVat = type === 'H1' || type === 'H2';
  const start = type === 'H2' ? `${y}-07-01` : `${y}-01-01`;
  const end = type === 'H1' ? `${y}-06-30` : `${y}-12-31`;

  document.getElementById('taxVatSectionBlock')?.style.setProperty('display', isVat ? 'block' : 'none');
  document.getElementById('taxIncomeSectionBlock')?.style.setProperty('display', isVat ? 'none' : 'block');

  const won = n => `₩${Math.round(n).toLocaleString('ko-KR')}`;

  if (isVat) {
    let sTaxSup = 0, sTax = 0, sZero = 0, sEx = 0, pInvSup = 0, pInvTax = 0, pCardSup = 0, pCardTax = 0, pNon = 0;
    cockpitState.finance.filter(r => r.date >= start && r.date <= end).forEach(r => {
      const sup = Math.round(Number(r.supply) || 0), tax = Math.round(Number(r.tax) || 0);
      if (r.type === '매출') {
        if (r.taxType === '과세') { sTaxSup += sup; sTax += tax; }
        else if (r.taxType === '영세') sZero += sup;
        else sEx += sup;
      } else if (r.type === '매입') {
        if (r.transaction === '전자세금계산서' && r.taxType === '과세') { pInvSup += sup; pInvTax += tax; }
        else if (r.transaction === '사업자카드' && r.taxType === '과세') { pCardSup += sup; pCardTax += tax; }
        else pNon += sup;
      }
    });

    const totalPurchTax = pInvTax + pCardTax;
    const netVat = sTax - totalPurchTax;
    const vatTbody = document.getElementById('taxVatTableBody');
    if (vatTbody) {
      vatTbody.innerHTML = `
        <tr style="background:#fafafa;"><td colspan="4" class="data-cell text-main">[과세표준 및 매출세액]</td></tr>
        <tr><td class="data-cell" style="padding-left:20px;">과세 세금계산서 발급분 (10%)</td><td class="data-cell text-muted">국내 일반 용역</td><td class="data-cell cell-right">${won(sTaxSup)}</td><td class="data-cell cell-right text-primary">${won(sTax)}</td></tr>
        <tr><td class="data-cell" style="padding-left:20px;">영세율 (외화획득 용역)</td><td class="data-cell text-muted">해외 기술자문 (APA 등 외화 수임)</td><td class="data-cell cell-right">${won(sZero)}</td><td class="data-cell cell-right text-muted">₩0</td></tr>
        <tr><td class="data-cell" style="padding-left:20px;">면세 / 비과세 매출</td><td class="data-cell text-muted">협회 강의 등 소득세 원천징수분</td><td class="data-cell cell-right">${won(sEx)}</td><td class="data-cell cell-right text-muted">₩0</td></tr>
        <tr style="background:#f1f5f9;"><td colspan="2" class="data-cell cell-right text-body">매출세액 합계</td><td class="data-cell cell-right">${won(sTaxSup + sZero + sEx)}</td><td class="data-cell cell-right text-primary">${won(sTax)}</td></tr>
        <tr style="background:#fafafa;"><td colspan="4" class="data-cell text-main">[매입세액 및 경비공제]</td></tr>
        <tr><td class="data-cell" style="padding-left:20px;">세금계산서 수취분 (일반매입)</td><td class="data-cell text-muted">사무실 임대료 등 과세 세금계산서</td><td class="data-cell cell-right">${won(pInvSup)}</td><td class="data-cell cell-right text-warning">${won(pInvTax)}</td></tr>
        <tr><td class="data-cell" style="padding-left:20px;">신용카드매출전표 수령명세 (과세)</td><td class="data-cell text-muted">사업자카드 결제 (소모품, 비품, 과세 구독)</td><td class="data-cell cell-right">${won(pCardSup)}</td><td class="data-cell cell-right text-warning">${won(pCardTax)}</td></tr>
        <tr><td class="data-cell text-muted" style="padding-left:20px;">불공제 / 비과세 매입 (공제제외)</td><td class="data-cell text-muted">금융수수료, 비과세 해외결제, 세금 납부</td><td class="data-cell cell-right text-muted">${won(pNon)}</td><td class="data-cell cell-right text-muted">₩0</td></tr>
        <tr style="background:#f1f5f9;"><td colspan="2" class="data-cell cell-right text-body">공제대상 매입세액 합계</td><td class="data-cell cell-right">${won(pInvSup + pCardSup)}</td><td class="data-cell cell-right text-warning">${won(totalPurchTax)}</td></tr>
        <tr style="background:#fff; border-top:2px solid var(--border-gray);">
          <td colspan="2" class="data-cell font-semibold text-main" style="font-size:0.95rem;">차감 납부(환급) 세액 (Tax Due / Refund)</td>
          <td colspan="2" class="data-cell cell-right font-semibold" style="font-size:1.05rem; color:${netVat >= 0 ? '#dc2626' : '#16a34a'};">${netVat >= 0 ? `납부 예상 ${won(netVat)}` : `환급 예상 ${won(Math.abs(netVat))}`}</td>
        </tr>`;
    }

    const vatBadge = document.getElementById('taxVatNetBadge');
    if (vatBadge) {
      vatBadge.style.background = netVat >= 0 ? '#fef2f2' : '#ecfdf5';
      vatBadge.style.color = netVat >= 0 ? '#dc2626' : '#16a34a';
      vatBadge.textContent = netVat >= 0 ? `납부 예상: ${won(netVat)}` : `환급 예상: ${won(Math.abs(netVat))}`;
    }
    return;
  }

  const inp = cockpitState.taxInputs;
  const baseRate = inp.baseExpenseRate ?? 16;
  const expBase = Math.round(inp.revenue * (baseRate / 100));
  const incSimp = Math.max(0, inp.revenue - inp.actualExpense - inp.healthInsurance);
  const incBase = Math.max(0, inp.revenue - expBase);
  const dedTotal = inp.dedPersonal + inp.dedYellow + inp.dedNps;
  const tbSimp = Math.max(0, incSimp - dedTotal);
  const tbBase = Math.max(0, incBase - dedTotal);

  const calcTax = b => b <= 0 ? 0 : (b <= 14000000 ? Math.round(b * 0.06) : (b <= 50000000 ? Math.round(b * 0.15 - 1260000) : Math.round(b * 0.24 - 5760000)));
  const cSimp = calcTax(tbSimp), cBase = calcTax(tbBase);
  const redSimp = Math.round(cSimp * 0.5);
  const creditPen = Math.round(inp.pensionSavings * 0.15);
  const itSimp = Math.max(0, (cSimp - redSimp) - creditPen);
  const itBase = Math.max(0, cBase - creditPen);
  const penBase = inp.revenue >= 48000000 ? Math.round(cBase * 0.2) : 0;
  const locSimp = Math.round(itSimp * 0.1), locBase = Math.round((itBase + penBase) * 0.1);
  const finalSimp = itSimp + locSimp, finalBase = itBase + penBase + locBase;
  const diffSaving = finalBase - finalSimp;

  const numInput = (field, val) => `<input type="text" style="width:110px;padding:3px 6px;font-size:0.78rem;text-align:right;border:1px solid #cbd5e1;border-radius:4px;background:#fff;outline:none;" value="${val.toLocaleString('ko-KR')}" onchange="onTaxInputChange('${field}', this)" oninput="this.value=this.value.replace(/[^0-9]/g,'')">`;

  const theadRow = document.querySelector('#taxStrategyTable thead tr');
  if (theadRow) {
    theadRow.innerHTML = `
      <th class="data-table-th col-tax-item">구분 항목</th>
      <th class="data-table-th col-tax-simple">간편장부 ✏️</th>
      <th class="data-table-th col-tax-base">기준경비 (<input type="number" step="0.1" min="0" max="100" style="width:48px;padding:2px 4px;font-size:0.78rem;text-align:center;border:1px solid #93c5fd;border-radius:4px;background:#eff6ff;font-weight:600;color:#1d4ed8;outline:none;" value="${baseRate}" onchange="onTaxRateChange(this)">%) ✏️</th>
      <th class="data-table-th col-tax-note">비고 및 계산 근거</th>`;
  }

  const rows = [
    ['총 매출액 (a)', numInput('revenue', inp.revenue), won(inp.revenue), '외화(USD) 매출 동일 반영'],
    ['인정 경비 (b)', numInput('actualExpense', inp.actualExpense), won(expBase), `간편장부: 실제 지출액 (3대 비용 포함)<br>기준경비적용: 정부인정경비(기타 전문 서비스업[749942] ${baseRate}%) 자동 연산`],
    ['건강 보험 (c)', numInput('healthInsurance', inp.healthInsurance), '₩0', '지역 건강보험료 납부액은 간편장부 시 필요경비 전액 산입 (기준경비 제외)'],
    ['종합소득금액 (A)(a-b-c)', won(incSimp), `<span style="color:#2563eb;">${won(incBase)}</span>`, '경비율 적용 시 소득 차이 발생', 'background:#f8fafc;'],
    ['&nbsp;&nbsp;인적공제 (d)', numInput('dedPersonal', inp.dedPersonal), won(inp.dedPersonal), '본인 기본공제 (150만 원)'],
    ['&nbsp;&nbsp;노란우산공제 (e)', numInput('dedYellow', inp.dedYellow), won(inp.dedYellow), '소기업·소상공인 공제부금 최대 불입'],
    ['&nbsp;&nbsp;국민연금 공제 (f)', numInput('dedNps', inp.dedNps), won(inp.dedNps), '전액(100%) 과세표준에서 차감'],
    ['소득공제 (B)(d+e+f)', won(dedTotal), won(dedTotal), '본인 공제 + 노란우산공제 + 국민연금공제 자동 동기화', 'background:#f8fafc;'],
    ['과세표준 (A-B)', won(tbSimp), won(tbBase), '세금을 매기는 기준 금액', 'background:#f1f5f9;'],
    ['세율 및 산출세액 (C)', won(cSimp), won(cBase), '1400만까지 6%, 5000만까지 15% 세율 구간 적용'],
    ['<span class="text-primary">창업중소기업 세액감면 (D)</span>', `<span class="text-primary">${won(redSimp)}</span>`, '₩0', '<span class="text-primary">\'창업중소기업 세액감면 신청서\' 필수 제출 | 기준경비 시 적용 불가 | 용인시 일반 창업자 50% 감면 (5년간)</span>'],
    ['개인연금저축 (g)', numInput('pensionSavings', inp.pensionSavings), won(inp.pensionSavings), '개인연금저축 연간 납입액 자동 동기화'],
    ['세액공제 (E)(g*0.15)', `<span class="text-primary">${won(creditPen)}</span>`, `<span class="text-primary">${won(creditPen)}</span>`, `개인연금저축 (${(inp.pensionSavings / 10000).toLocaleString('ko-KR')}만 × 15% 공제율)`],
    ['종합소득세 (F)(C-D-E)', won(itSimp), won(itBase), '산출세액 - 세액감면 - 세액공제'],
    ['무기장 가산세 (G)', '₩0', `<span style="color:${penBase > 0 ? '#dc2626' : '#94a3b8'};">${won(penBase)}</span>`, '매출 4,800만 원 미만 면제, 이상은 20% 추가 (간편장부 없음)'],
    ['지방소득세 (H) ((F+G)*0.1)', won(locSimp), won(locBase), '종합소득세 + 가산세의 10% 별도 부과'],
    ['최종 세액 (I)(F+G+H)', `<span style="color:#16a34a;font-size:0.92rem;">${won(finalSimp)}</span>`, `<span style="color:#dc2626;font-size:0.92rem;">${won(finalBase)}</span>`, '<span class="text-info">납부 예상 합계액 (국세 + 지방세)</span>', 'background:#fff;border-top:2px solid var(--border-gray);'],
    ['<span style="color:#15803d;">간편장부 대비 절감</span>', '- (기준)', `<span style="color:#15803d;font-size:0.98rem;">+${won(diffSaving)}</span>`, '<span style="color:#15803d;">무엇이 유리한지 여기서 비교! (간편장부 선택 시 절세 효과)</span>', 'background:#f0fdf4;']
  ];

  const strTbody = document.getElementById('taxStrategyTableBody');
  if (strTbody) {
    strTbody.innerHTML = rows.map(([label, col1, col2, note, trStyle = '']) => `
      <tr style="${trStyle}">
        <td class="data-cell">${label}</td>
        <td class="data-cell cell-right">${col1}</td>
        <td class="data-cell cell-right">${col2}</td>
        <td class="data-cell text-muted col-multiline text-xs">${note}</td>
      </tr>`).join('');
  }

  const incBadge = document.getElementById('taxIncomeNetBadge');
  if (incBadge) {
    incBadge.style.background = '#ecfdf5';
    incBadge.style.color = '#16a34a';
    incBadge.textContent = `간편장부 절세 효과: ${won(diffSaving)}`;
  }
}

Object.assign(window, {
  initCockpitModule, loadCockpitData,
  switchCockpitGroup, switchFinanceSubView,
  onDashboardYearChange, navigateToFinanceWithFilter,
  onTaxPeriodChange, onTaxInputChange, onTaxRateChange, resetTaxInputsToDefault,
  toggleCockpitDropdown, onCockpitTextFilter, resetCockpitFilters, goToCockpitPage, changeCockpitPageSize
});