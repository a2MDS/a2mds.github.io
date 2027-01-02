/**
 * a2MDS Workspace Admin Module (Admin Only)
 * 4 Domains: Users (ws_profiles: WS + APA) | Contacts (ws_admin_contact) | Inquiry (ws_admin_inquiry) | Channels (ws_monitoring_channels)
 */

const ADMIN_ACTION_ICONS = window.WS_ACTION_ICONS;

const ADMIN_TAB_META = {
  wsUsers: { pfx: 'wsu', filterRowId: 'wsuTableFilterRow', badgeId: 'wsUsersBadgeCount', unit: 'users' },
  contacts: { pfx: 'con', filterRowId: 'conTableFilterRow', badgeId: 'conBadgeCount', unit: 'contacts' },
  inquiry: { pfx: 'inq', filterRowId: 'inqTableFilterRow', badgeId: 'inqBadgeCount', unit: 'inquiries' },
  channels: { pfx: 'ch', filterRowId: 'chTableFilterRow', badgeId: 'chBadgeCount', unit: 'channels' }
};

const WS_AVAILABLE_TABS = [
  { key: 'all', label: 'All tabs' },
  { key: 'chemhub', label: 'ChemHub' },
  { key: 'imds', label: 'IMDS' },
  { key: 'mdsdesk', label: 'MDSDesk' },
  { key: 'smelter', label: 'Smelter' },
  { key: 'minerals', label: 'Minerals' }
];

const INQUIRY_STATUS_OPTIONS = ['New', 'Responded', 'Closed'];

let adminState = {
  wsUsers: [],
  contacts: [],
  inquiries: [],
  channels: [],
  currentTab: 'wsUsers',
  isLoaded: false,
  textFilters: { wsUsers: {}, contacts: {}, inquiry: {}, channels: {} },
  multiFilters: {
    wsUsers: { companyId: new Set(), status: new Set(), wsRole: new Set(), digestStatus: new Set() },
    contacts: { imds: new Set(), regRm: new Set(), supplyChain: new Set(), channel: new Set() },
    inquiry: { status: new Set(), sourcePage: new Set(), syncStatus: new Set() },
    channels: { region: new Set(), status: new Set() }
  },
  pagination: {
    wsUsers: { page: 1, pageSize: 50 },
    contacts: { page: 1, pageSize: 50 },
    inquiry: { page: 1, pageSize: 50 }
  }
};

let editingWsUserId = null;
let resettingWsUserId = null;
let editingContactId = null;
let editingInquiryId = null;
let pendingAdminDeleteAction = null;
let pendingAdminSyncAction = null;

// =========================================================================
// 0. SECURITY GUARD, COMMON MODALS & HTML BUILDERS
// =========================================================================
function ensureAdminAccess() {
  if (typeof isWorkspaceAdmin === 'function' && isWorkspaceAdmin()) return true;
  console.warn('Unauthorized access attempt to Admin module blocked.');
  return false;
}

function isProtectedSuperAdmin(email) {
  const target = trimVal(email).toLowerCase();
  if (!target) return false;
  const selfEmail = trimVal(typeof getStoredUserProfile === 'function' ? getStoredUserProfile()?.email : '').toLowerCase();
  return Boolean(selfEmail && target === selfEmail);
}

function showAdminNoticeModal({ title = 'Notice', message = '', isError = false }) {
  let modal = document.getElementById('modalAdminNotice');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminNotice';
    modal.className = 'modal-overlay';
    modal.onclick = e => { if (e.target.id === 'modalAdminNotice') modal.style.display = 'none'; };
    modal.innerHTML = `
      <div class="modal-card" style="max-width:420px; width:92%;" onclick="event.stopPropagation()">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblAdminNoticeTitle">Notice</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalAdminNotice').style.display='none'">&times;</button>
        </div>
        <div id="boxAdminNoticeBody" class="text-body text-base" style="line-height:1.55; white-space:pre-wrap; word-break:break-word;"></div>
        <div class="modal-footer-row">
          <button type="button" class="btn-act btn-save-all" onclick="document.getElementById('modalAdminNotice').style.display='none'">OK</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  document.getElementById('lblAdminNoticeTitle').textContent = title;
  const bodyEl = document.getElementById('boxAdminNoticeBody');
  bodyEl.className = isError ? 'modal-warn-box' : 'text-body text-base';
  bodyEl.style.marginBottom = '0';
  bodyEl.textContent = message;
  modal.style.display = 'flex';
}

function openAdminDeleteConfirmModal({ title, targetLabel, warningText, onConfirm }) {
  let modal = document.getElementById('modalAdminDeleteConfirm');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminDeleteConfirm';
    modal.className = 'modal-overlay';
    modal.onclick = e => {
      if (e.target.id === 'modalAdminDeleteConfirm' && !document.getElementById('btnAdminDeleteConfirmSubmit')?.disabled) {
        modal.style.display = 'none';
      }
    };
    modal.innerHTML = `
      <div class="modal-card" style="max-width:460px; width:92%;" onclick="event.stopPropagation()">
        <div class="modal-header-row">
          <div class="modal-title-wrap">
            <h3 class="modal-title-text" id="lblAdminDeleteTitle">🗑️ Confirm Delete</h3>
            <span class="viewer-badge">Admin</span>
          </div>
          <button type="button" class="drawer-close" id="btnAdminDeleteCloseX" onclick="document.getElementById('modalAdminDeleteConfirm').style.display='none'">&times;</button>
        </div>
        <div class="flex-col gap-3">
          <div class="bg-slate" style="border:1px solid var(--border-gray); border-radius:6px; padding:10px 14px;">
            <div class="text-xs font-semibold text-muted mb-1">Target Record</div>
            <div id="lblAdminDeleteTarget" class="text-main font-semibold text-base" style="word-break:break-word;"></div>
          </div>
          <div id="boxAdminDeleteWarning" class="modal-warn-box" style="margin-bottom:0;"></div>
          <p id="lblAdminDeleteError" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" id="btnAdminDeleteCancel" onclick="document.getElementById('modalAdminDeleteConfirm').style.display='none'">Cancel</button>
          <button type="button" class="btn-logout" id="btnAdminDeleteConfirmSubmit" onclick="executeAdminDeleteConfirm()">🗑️ Delete</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  pendingAdminDeleteAction = onConfirm;
  document.getElementById('lblAdminDeleteTitle').textContent = title || '🗑️ Confirm Delete';
  document.getElementById('lblAdminDeleteTarget').textContent = targetLabel || '-';
  document.getElementById('boxAdminDeleteWarning').textContent = warningText || 'This action cannot be undone.';
  const errEl = document.getElementById('lblAdminDeleteError');
  errEl.textContent = '';
  errEl.style.display = 'none';

  const btnSubmit = document.getElementById('btnAdminDeleteConfirmSubmit');
  btnSubmit.disabled = false;
  btnSubmit.textContent = '🗑️ Delete';
  document.getElementById('btnAdminDeleteCancel').disabled = false;
  document.getElementById('btnAdminDeleteCloseX').disabled = false;

  modal.style.display = 'flex';
}

async function executeAdminDeleteConfirm() {
  if (typeof pendingAdminDeleteAction !== 'function') return;
  const btnSubmit = document.getElementById('btnAdminDeleteConfirmSubmit');
  const btnCancel = document.getElementById('btnAdminDeleteCancel');
  const btnCloseX = document.getElementById('btnAdminDeleteCloseX');
  const errEl = document.getElementById('lblAdminDeleteError');

  btnSubmit.disabled = true;
  btnSubmit.textContent = 'Deleting...';
  btnCancel.disabled = true;
  btnCloseX.disabled = true;
  errEl.style.display = 'none';

  try {
    await pendingAdminDeleteAction();
    pendingAdminDeleteAction = null;
    document.getElementById('modalAdminDeleteConfirm').style.display = 'none';
  } catch (err) {
    errEl.textContent = err?.message || 'Delete failed.';
    errEl.style.display = 'block';
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = '🗑️ Delete';
    btnCancel.disabled = false;
    btnCloseX.disabled = false;
  }
}

function openAdminSyncConfirmModal({ isExisting, previewFields, descText, onConfirm }) {
  let modal = document.getElementById('modalAdminSyncConfirm');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminSyncConfirm';
    modal.className = 'modal-overlay';
    modal.onclick = e => {
      if (e.target.id === 'modalAdminSyncConfirm' && !document.getElementById('btnAdminSyncSubmit')?.disabled) {
        modal.style.display = 'none';
      }
    };
    modal.innerHTML = `
      <div class="modal-card" style="max-width:540px; width:94%;" onclick="event.stopPropagation()">
        <div class="modal-header-row">
          <div class="modal-title-wrap">
            <h3 class="modal-title-text">🔄 Sync to Contacts</h3>
            <span class="viewer-badge" id="badgeAdminSyncMode">New Contact</span>
          </div>
          <button type="button" class="drawer-close" id="btnAdminSyncCloseX" onclick="document.getElementById('modalAdminSyncConfirm').style.display='none'">&times;</button>
        </div>
        <div class="flex-col gap-3">
          <div id="lblAdminSyncDesc" class="text-body text-sm" style="line-height:1.5;"></div>
          <div id="gridAdminSyncPreview" class="bg-slate" style="border:1px solid var(--border-gray); border-radius:8px; padding:12px 14px; display:grid; grid-template-columns:repeat(2, minmax(0, 1fr)); gap:8px 16px;"></div>
          <p id="lblAdminSyncError" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" id="btnAdminSyncCancel" onclick="document.getElementById('modalAdminSyncConfirm').style.display='none'">Cancel</button>
          <button type="button" class="btn-act btn-save-all" id="btnAdminSyncSubmit" onclick="executeAdminSyncConfirm()">Confirm &amp; Sync</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  pendingAdminSyncAction = onConfirm;
  const badge = document.getElementById('badgeAdminSyncMode');
  badge.textContent = isExisting ? 'Existing Contact' : 'New Contact';
  badge.style.background = isExisting ? '#e0f2fe' : 'var(--primary-green-light)';
  badge.style.color = isExisting ? '#0369a1' : 'var(--primary-green-hover)';
  badge.style.borderColor = isExisting ? '#bae6fd' : '#86efac';

  document.getElementById('lblAdminSyncDesc').textContent = descText || '';
  document.getElementById('gridAdminSyncPreview').innerHTML = (previewFields || []).map(item => `
    <div style="display:flex; flex-direction:column; gap:2px; min-width:0;">
      <span class="text-xs font-semibold text-muted">${escapeHtml(item.label)}</span>
      <span class="text-sm font-medium ${item.highlight ? 'text-primary' : 'text-main'} cell-ellipsis" title="${escapeHtmlAttr(item.value || '-')}">${escapeHtml(item.value || '-')}</span>
    </div>`).join('');

  const errEl = document.getElementById('lblAdminSyncError');
  errEl.textContent = '';
  errEl.style.display = 'none';

  const btnSubmit = document.getElementById('btnAdminSyncSubmit');
  btnSubmit.disabled = false;
  btnSubmit.textContent = 'Confirm & Sync';
  document.getElementById('btnAdminSyncCancel').disabled = false;
  document.getElementById('btnAdminSyncCloseX').disabled = false;

  modal.style.display = 'flex';
}

async function executeAdminSyncConfirm() {
  if (typeof pendingAdminSyncAction !== 'function') return;
  const btnSubmit = document.getElementById('btnAdminSyncSubmit');
  const btnCancel = document.getElementById('btnAdminSyncCancel');
  const btnCloseX = document.getElementById('btnAdminSyncCloseX');
  const errEl = document.getElementById('lblAdminSyncError');

  btnSubmit.disabled = true;
  btnSubmit.textContent = 'Syncing...';
  btnCancel.disabled = true;
  btnCloseX.disabled = true;
  errEl.style.display = 'none';

  try {
    await pendingAdminSyncAction();
    pendingAdminSyncAction = null;
    document.getElementById('modalAdminSyncConfirm').style.display = 'none';
  } catch (err) {
    errEl.textContent = err?.message || 'Sync failed.';
    errEl.style.display = 'block';
  } finally {
    btnSubmit.disabled = false;
    btnSubmit.textContent = 'Confirm & Sync';
    btnCancel.disabled = false;
    btnCloseX.disabled = false;
  }
}

function buildAdminMsFilterTh(tab, key) {
  const pfx = ADMIN_TAB_META[tab].pfx;
  return `
    <th class="filter-th">
      <div class="multiselect-container">
        <button type="button" class="multiselect-btn" id="${pfx}MsBtn_${key}" onclick="toggleAdminDropdown('${tab}', '${key}')">
          <span class="multiselect-btn-text" id="${pfx}MsText_${key}">All</span>
          <span class="text-xs text-muted">▼</span>
        </button>
        <div class="multiselect-dropdown" id="${pfx}MsDropdown_${key}"></div>
      </div>
    </th>`;
}

function buildAdminTextFilterTh(tab, col, placeholder) {
  return `<th class="filter-th"><input type="text" class="filter-input" placeholder="${placeholder}" oninput="onAdminTextFilter('${tab}', '${col}', this.value)"></th>`;
}

function buildAdminPaginationBar(tab) {
  const pfx = ADMIN_TAB_META[tab].pfx;
  return `<div class="pagination-bar">${buildPaginationBarHtml({
    pageSizeId: `${pfx}PageSizeSelect`,
    prevId: `${pfx}BtnPrevPage`,
    nextId: `${pfx}BtnNextPage`,
    infoId: `${pfx}PageInfoDisplay`,
    pageSize: 50,
    pageSizeOptions: [25, 50, 100],
    onPageSizeChange: `changeAdminPageSize('${tab}', this.value)`,
    onPrev: `goToAdminPage('${tab}', adminState.pagination['${tab}'].page - 1)`,
    onNext: `goToAdminPage('${tab}', adminState.pagination['${tab}'].page + 1)`
  })}</div>`;
}

function normalizeInquiryStatus(raw) {
  const s = trimVal(raw).toLowerCase();
  if (s === 'responded') return 'Responded';
  if (s === 'closed') return 'Closed';
  return 'New';
}

// =========================================================================
// 1. MODULE ENTRY & BASE LAYOUT
// =========================================================================
function initAdminModule(forceReload = false) {
  if (!ensureAdminAccess()) return;
  const container = document.getElementById('admin-module');
  if (!container) return;

  if (!adminState.isLoaded || forceReload) {
    renderAdminBase(container);
    adminState.isLoaded = true;
    loadWsUsersData();
    loadAdminContactsData();
    loadAdminInquiriesData();
    loadAdminChannelsData();
  }
}

function renderAdminBase(container) {
  container.innerHTML = `
    <div class="smelter-sub-tabs-wrapper flex-between" style="margin-top:4px;">
      <div class="smelter-sub-tabs">
        <button type="button" class="smelter-sub-tab-btn active" id="btnAdminTab_wsUsers" onclick="switchAdminSubTab('wsUsers')">👥 Users</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAdminTab_contacts" onclick="switchAdminSubTab('contacts')">📇 Contacts</button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAdminTab_inquiry" onclick="switchAdminSubTab('inquiry')">📩 Inquiry <span class="viewer-badge" id="inqNewSubTabBadge" style="display:none;">0</span></button>
        <button type="button" class="smelter-sub-tab-btn" id="btnAdminTab_channels" onclick="switchAdminSubTab('channels')">📡 Channels</button>
      </div>
    </div>

    <!-- SUB-PANE 1: Users (Workspace & APA Portal Unified) -->
    <div id="adminPane_wsUsers" class="smelter-sub-pane active">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Users <span class="viewer-badge" id="wsUsersBadgeCount">0 users</span></div>
          <div class="viewer-actions flex-start gap-2">
            <button type="button" class="btn-act btn-save-all" onclick="openWsUserFormModal()">+ New User</button>
            <button type="button" class="btn-action-soft" id="btnSendTestDigest" onclick="sendTestWeeklyDigest()" data-tooltip="Send a preview Weekly Briefing email to your admin inbox">📧 Test Digest</button>
            <button type="button" class="btn-export-excel" onclick="downloadWsUsersExcel()" data-tooltip="Export filtered users (all DB columns) to Excel (.xlsx)">📥 Download</button>
            <button type="button" class="btn-action-soft" onclick="resetAdminFilters('wsUsers')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="adminWsUsersTable">
            <thead>
              <tr>
                <th class="data-table-th col-wsu-no">No.</th>
                <th class="data-table-th col-wsu-email">Email (User ID)</th>
                <th class="data-table-th col-wsu-name">Name</th>
                <th class="data-table-th col-wsu-company">Company</th>
                <th class="data-table-th col-wsu-compid">Company ID</th>
                <th class="data-table-th col-wsu-tabs">Allowed Tabs</th>
                <th class="data-table-th col-wsu-status">Status</th>
                <th class="data-table-th col-wsu-role">WS Role</th>
                <th class="data-table-th col-wsu-briefing">Briefing <span class="header-hint-badge" onclick="event.stopPropagation()" data-tooltip="Auto-sent every Thursday at 09:00 KST&#10;• Regulatory &amp; Industry Updates&#10;• RMI Smelter Changes &amp; 12M Milestones">?</span></th>
                <th class="data-table-th col-wsu-expires">Expires At <span class="header-hint-badge" onclick="event.stopPropagation()" data-tooltip="Paid users only.&#10;Blank indicates a free user.">?</span></th>
                <th class="data-table-th col-wsu-actions">Actions</th>
              </tr>
              <tr id="wsuTableFilterRow">
                <th class="filter-th"></th>
                ${buildAdminTextFilterTh('wsUsers', 'email', 'Email...')}
                ${buildAdminTextFilterTh('wsUsers', 'name', 'Name...')}
                ${buildAdminTextFilterTh('wsUsers', 'companyName', 'Company...')}
                ${buildAdminMsFilterTh('wsUsers', 'companyId')}
                ${buildAdminTextFilterTh('wsUsers', 'allowedTabsText', 'Tabs...')}
                ${buildAdminMsFilterTh('wsUsers', 'status')}
                ${buildAdminMsFilterTh('wsUsers', 'wsRole')}
                ${buildAdminMsFilterTh('wsUsers', 'digestStatus')}
                ${buildAdminTextFilterTh('wsUsers', 'expiresAt', 'YYYY-MM-DD')}
                <th class="filter-th"></th>
              </tr>
            </thead>
            <tbody id="adminWsUsersTableBody"></tbody>
          </table>
        </div>
        ${buildAdminPaginationBar('wsUsers')}
      </div>
    </div>

    <!-- SUB-PANE 2: Contacts -->
    <div id="adminPane_contacts" class="smelter-sub-pane" style="display:none;">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Contacts Directory <span class="viewer-badge" id="conBadgeCount">0 contacts</span></div>
          <div class="viewer-actions flex-start gap-2">
            <button type="button" class="btn-act btn-save-all" onclick="openAdminContactModal()">+ New Contact</button>
            <button type="button" class="btn-export-excel" onclick="downloadAdminContactsExcel()" data-tooltip="Export filtered contacts (all DB columns) to Excel (.xlsx)">📥 Download</button>
            <button type="button" class="btn-action-soft" onclick="resetAdminFilters('contacts')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="adminContactsTable">
            <thead>
              <tr>
                <th class="data-table-th col-con-no">No.</th>
                <th class="data-table-th col-con-name">Name (Email)</th>
                <th class="data-table-th col-con-company">Company</th>
                <th class="data-table-th col-con-title">Job Title</th>
                <th class="data-table-th col-con-phone">Phone</th>
                <th class="data-table-th col-con-imds">IMDS</th>
                <th class="data-table-th col-con-reg">Reg/RM</th>
                <th class="data-table-th col-con-sc">Supply Chain</th>
                <th class="data-table-th col-con-channel">Channel</th>
                <th class="data-table-th col-con-remarks">Remarks</th>
                <th class="data-table-th col-con-actions">Actions</th>
              </tr>
              <tr id="conTableFilterRow">
                <th class="filter-th"></th>
                ${buildAdminTextFilterTh('contacts', 'nameEmail', 'Name / Email...')}
                ${buildAdminTextFilterTh('contacts', 'company', 'Company...')}
                ${buildAdminTextFilterTh('contacts', 'jobTitle', 'Title...')}
                ${buildAdminTextFilterTh('contacts', 'phone', 'Phone...')}
                ${buildAdminMsFilterTh('contacts', 'imds')}
                ${buildAdminMsFilterTh('contacts', 'regRm')}
                ${buildAdminMsFilterTh('contacts', 'supplyChain')}
                ${buildAdminMsFilterTh('contacts', 'channel')}
                ${buildAdminTextFilterTh('contacts', 'remarks', 'Remarks...')}
                <th class="filter-th"></th>
              </tr>
            </thead>
            <tbody id="adminContactsTableBody"></tbody>
          </table>
        </div>
        ${buildAdminPaginationBar('contacts')}
      </div>
    </div>

    <!-- SUB-PANE 3: Inquiry -->
    <div id="adminPane_inquiry" class="smelter-sub-pane" style="display:none;">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Website Inquiries <span class="viewer-badge" id="inqBadgeCount">0 inquiries</span></div>
          <div class="viewer-actions flex-start gap-2">
            <button type="button" class="btn-export-excel" onclick="downloadAdminInquiriesExcel()" data-tooltip="Export filtered inquiries (all DB columns) to Excel (.xlsx)">📥 Download</button>
            <button type="button" class="btn-action-soft" onclick="resetAdminFilters('inquiry')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="adminInquiryTable">
            <thead>
              <tr>
                <th class="data-table-th col-inq-no">No.</th>
                <th class="data-table-th col-inq-date">Created (KST)</th>
                <th class="data-table-th col-inq-status">Status</th>
                <th class="data-table-th col-inq-company">Company</th>
                <th class="data-table-th col-inq-name">Email</th>
                <th class="data-table-th col-inq-msg">Message</th>
                <th class="data-table-th col-inq-source">Source</th>
                <th class="data-table-th col-inq-sync">Sync</th>
                <th class="data-table-th col-inq-memo">Admin Memo</th>
                <th class="data-table-th col-inq-actions">Actions</th>
              </tr>
              <tr id="inqTableFilterRow">
                <th class="filter-th"></th>
                ${buildAdminTextFilterTh('inquiry', 'createdKst', 'YYYY-MM-DD')}
                ${buildAdminMsFilterTh('inquiry', 'status')}
                ${buildAdminTextFilterTh('inquiry', 'company', 'Company...')}
                ${buildAdminTextFilterTh('inquiry', 'nameEmail', 'Email...')}
                ${buildAdminTextFilterTh('inquiry', 'message', 'Message...')}
                ${buildAdminMsFilterTh('inquiry', 'sourcePage')}
                ${buildAdminMsFilterTh('inquiry', 'syncStatus')}
                ${buildAdminTextFilterTh('inquiry', 'adminMemo', 'Memo...')}
                <th class="filter-th"></th>
              </tr>
            </thead>
            <tbody id="adminInquiryTableBody"></tbody>
          </table>
        </div>
        ${buildAdminPaginationBar('inquiry')}
      </div>
    </div>

    <!-- SUB-PANE 4: Channels -->
    <div id="adminPane_channels" class="smelter-sub-pane" style="display:none;">
      <div class="viewer-box">
        <div class="viewer-header">
          <div class="viewer-title">Monitoring Channels <span class="viewer-badge" id="chBadgeCount">0 channels</span></div>
          <div class="viewer-actions flex-start gap-2">
            <span id="adminChannelsLastVerifiedBadge" class="last-modified-badge" style="font-size:0.76rem; padding:4px 8px;">Last Verified: Checking...</span>
            <button type="button" class="btn-action-soft" onclick="resetAdminFilters('channels')" data-tooltip="Clear all filters">🧹 Clear</button>
          </div>
        </div>
        <div class="table-wrapper">
          <table class="data-table" id="adminChannelsTable">
            <thead>
              <tr>
                <th class="data-table-th col-ch-no">No.</th>
                <th class="data-table-th col-ch-region">Region</th>
                <th class="data-table-th col-ch-source">Source / Endpoint</th>
                <th class="data-table-th col-ch-verified">Last Verified (KST)</th>
                <th class="data-table-th col-ch-status">Status</th>
              </tr>
              <tr id="chTableFilterRow">
                <th class="filter-th"></th>
                ${buildAdminMsFilterTh('channels', 'region')}
                ${buildAdminTextFilterTh('channels', 'sourceEndpoint', 'Search Source...')}
                ${buildAdminTextFilterTh('channels', 'lastVerifiedAt', 'Search Date...')}
                ${buildAdminMsFilterTh('channels', 'status')}
              </tr>
            </thead>
            <tbody id="adminChannelsTableBody"></tbody>
          </table>
        </div>
      </div>
    </div>
  `;
}

// =========================================================================
// 2. TAB NAVIGATION, FILTERING & PAGINATION ENGINE
// =========================================================================
function switchAdminSubTab(tab) {
  if (!ensureAdminAccess()) return;
  adminState.currentTab = tab;
  ['wsUsers', 'contacts', 'inquiry', 'channels'].forEach(t => {
    document.getElementById(`btnAdminTab_${t}`)?.classList.toggle('active', t === tab);
    const pane = document.getElementById(`adminPane_${t}`);
    if (pane) pane.style.display = (t === tab) ? 'block' : 'none';
  });

  renderAdminTab(tab);
}

const checkAdminMultiMatch = (cellVal, set) => WsDropdown.matches(cellVal, set);

function toggleAdminDropdown(tab, key) {
  const pfx = ADMIN_TAB_META[tab].pfx;
  WsDropdown.toggle(`${pfx}MsDropdown_${key}`, `${pfx}MsBtn_${key}`, dd => {
    const list = tab === 'inquiry' ? adminState.inquiries : adminState[tab];
    WsDropdown.populate(dd, {
      rawValues: list.map(item => item[key]),
      selectedSet: adminState.multiFilters[tab][key],
      textId: `${pfx}MsText_${key}`,
      chkAllId: `${pfx}ChkAll_${key}`,
      sortFn: (a, b) => a.localeCompare(b, 'ko-KR', { numeric: true }),
      onChange: () => triggerAdminTableRender(tab)
    });
  });
}

function triggerAdminTableRender(tab) {
  if (adminState.pagination[tab]) adminState.pagination[tab].page = 1;
  renderAdminTab(tab);
}

function renderAdminTab(tab) {
  if (tab === 'wsUsers') renderWsUsersTable();
  else if (tab === 'contacts') renderAdminContactsTable();
  else if (tab === 'inquiry') renderAdminInquiriesTable();
  else if (tab === 'channels') renderAdminChannelsTable();
}

const adminTextFilterTimers = {};
function onAdminTextFilter(tab, col, val) {
  adminState.textFilters[tab][col] = val.trim().toLowerCase();
  clearTimeout(adminTextFilterTimers[tab]);
  adminTextFilterTimers[tab] = setTimeout(() => triggerAdminTableRender(tab), 120);
}

function resetAdminFilters(tab) {
  adminState.textFilters[tab] = {};
  Object.values(adminState.multiFilters[tab]).forEach(set => set.clear());
  const { filterRowId } = ADMIN_TAB_META[tab];

  document.querySelectorAll(`#${filterRowId} input`).forEach(el => { el.value = ''; });
  document.querySelectorAll(`#${filterRowId} .multiselect-btn-text`).forEach(el => { el.textContent = 'All'; });
  triggerAdminTableRender(tab);
}

function goToAdminPage(tab, page) {
  const p = adminState.pagination[tab];
  const totalPages = p.totalPages || 1;
  if (page < 1 || page > totalPages) return;
  p.page = page;
  renderAdminTab(tab);
}

function changeAdminPageSize(tab, newSize) {
  adminState.pagination[tab].pageSize = parseInt(newSize, 10) || 50;
  triggerAdminTableRender(tab);
}

function paginateAndSyncAdmin(tab, filteredRows) {
  const { pfx, badgeId, unit } = ADMIN_TAB_META[tab];
  const p = adminState.pagination[tab];
  const totalItems = filteredRows.length;
  const totalPages = Math.max(1, Math.ceil(totalItems / p.pageSize));
  p.totalPages = totalPages;
  if (p.page > totalPages) p.page = totalPages;

  const startIdx = (p.page - 1) * p.pageSize;
  const pagedRows = filteredRows.slice(startIdx, startIdx + p.pageSize);

  const badge = document.getElementById(badgeId);
  if (badge) badge.textContent = `${totalItems} ${unit}`;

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
// 3. TAB 1: UNIFIED USERS MANAGEMENT (ws_profiles + admin-users Edge Function)
// =========================================================================
async function callAdminUsersFunction(payload) {
  if (!ensureAdminAccess()) throw new Error('Admin privilege required.');
  if (!window.supabaseClient) throw new Error('Supabase client not initialized.');
  const { data: sessionData } = await window.supabaseClient.auth.getSession();
  const token = sessionData?.session?.access_token;
  if (!token) throw new Error('Active session token not found.');

  const resp = await fetch(`${SUPABASE_URL}/functions/v1/admin-users`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'Authorization': `Bearer ${token}`,
      'apikey': SUPABASE_ANON_KEY
    },
    body: JSON.stringify(payload)
  });

  const res = await resp.json();
  if (!resp.ok || !res.success) throw new Error(res.error || `Edge Function error (${resp.status})`);
  return res;
}

async function sendTestWeeklyDigest() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  const btn = document.getElementById('btnSendTestDigest');
  if (btn) { btn.disabled = true; btn.textContent = 'Sending...'; }
  try {
    const { data: sessionData } = await window.supabaseClient.auth.getSession();
    const token = sessionData?.session?.access_token;
    const adminEmail = sessionData?.session?.user?.email || '';
    if (!token || !adminEmail) throw new Error('Active admin session not found.');

    const resp = await fetch(`${SUPABASE_URL}/functions/v1/send-weekly-digest`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${token}`,
        'apikey': SUPABASE_ANON_KEY
      },
      body: JSON.stringify({ test_email: adminEmail })
    });
    const res = await resp.json();
    if (!resp.ok || !res.success) throw new Error(res.error || `Edge Function error (${resp.status})`);

    showAdminNoticeModal({
      title: 'Test Digest Sent',
      message: `Sent to ${res.sent_to || adminEmail} (${res.updates_count || 0} updates).`
    });
  } catch (err) {
    showAdminNoticeModal({ title: 'Test Digest Failed', message: err?.message || 'Failed to send test digest.', isError: true });
  } finally {
    if (btn) { btn.disabled = false; btn.textContent = '📧 Test Digest'; }
  }
}

async function loadWsUsersData() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient
      .from('ws_profiles')
      .select('*');
    if (error) throw error;

    adminState.wsUsers = (data || []).map(u => {
      const tabsArr = Array.isArray(u.allowed_tabs) ? u.allowed_tabs : [];
      return {
        raw: u,
        userId: u.user_id,
        email: u.email || '',
        firstName: u.first_name || '',
        lastName: u.last_name || '',
        name: [u.first_name, u.last_name].filter(Boolean).join(' '),
        companyName: u.company_name || '',
        companyId: u.company_id || '',
        allowedTabs: tabsArr,
        allowedTabsText: tabsArr.join(', '),
        status: u.status || 'Active',
        failedAttempts: Number(u.failed_attempts) || 0,
        wsRole: u.role || '',
        digestSubscribed: u.digest_subscribed !== false,
        digestStatus: u.digest_subscribed === false ? 'OFF' : 'ON',
        lastLoginAt: u.last_login_at ? formatKstTimestampDetailed(u.last_login_at) : '',
        expiresAt: u.expires_at || '',
        remarks: u.remarks || ''
      };
    }).sort((a, b) => {
      if (!a.companyId && b.companyId) return -1;
      if (a.companyId && !b.companyId) return 1;
      const cmpCompId = a.companyId.localeCompare(b.companyId, 'ko-KR', { numeric: true });
      if (cmpCompId !== 0) return cmpCompId;
      return (a.name || a.email).localeCompare(b.name || b.email, 'ko-KR', { numeric: true });
    });

    renderWsUsersTable();
  } catch (err) {
    console.error('Failed to load Users:', err);
  }
}

function getFilteredWsUsers() {
  const f = adminState.textFilters.wsUsers;
  const mf = adminState.multiFilters.wsUsers;

  return adminState.wsUsers.filter(row => {
    if (f.email && !row.email.toLowerCase().includes(f.email)) return false;
    if (f.name && !row.name.toLowerCase().includes(f.name)) return false;
    if (f.companyName && !row.companyName.toLowerCase().includes(f.companyName)) return false;
    if (!checkAdminMultiMatch(row.companyId, mf.companyId)) return false;
    if (f.allowedTabsText && !row.allowedTabsText.toLowerCase().includes(f.allowedTabsText)) return false;
    if (!checkAdminMultiMatch(row.status, mf.status)) return false;
    if (!checkAdminMultiMatch(row.wsRole, mf.wsRole)) return false;
    if (!checkAdminMultiMatch(row.digestStatus, mf.digestStatus)) return false;
    if (f.expiresAt && !row.expiresAt.toLowerCase().includes(f.expiresAt)) return false;
    return true;
  });
}

function renderWsUsersTable() {
  const tbody = document.getElementById('adminWsUsersTableBody');
  if (!tbody) return;

  const filtered = getFilteredWsUsers();
  const { pagedRows, startIdx } = paginateAndSyncAdmin('wsUsers', filtered);
  if (!pagedRows.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="empty-state-row text-sm">No users found.</td></tr>';
    return;
  }

  tbody.innerHTML = pagedRows.map((r, idx) => {
    const isLocked = r.status === 'Locked';
    const statusColor = isLocked ? '#dc2626' : (r.status === 'Active' ? 'var(--primary-green)' : '#94a3b8');
    const statusLabel = (isLocked || r.failedAttempts > 0) ? `${r.status} (${r.failedAttempts})` : r.status;
    const wsRoleColor = r.wsRole === 'Admin' ? '#0284c7' : 'var(--text-body)';
    const isProtected = isProtectedSuperAdmin(r.email);
    const delBtnHtml = isProtected
      ? `<button type="button" class="btn-row-action ms-act-btn ms-act-delete" disabled style="opacity:0.35; cursor:not-allowed;" data-tooltip="Protected Admin Account">${ADMIN_ACTION_ICONS.trash}</button>`
      : `<button type="button" class="btn-row-action ms-act-btn ms-act-delete" onclick="deleteWsUser('${r.userId}')" data-tooltip="Delete User">${ADMIN_ACTION_ICONS.trash}</button>`;

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>
        <td class="data-cell cell-left cell-ellipsis text-main" title="${escapeHtmlAttr(r.email)}">${escapeHtml(r.email)}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(r.name)}">${escapeHtml(r.name)}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(r.companyName)}">${escapeHtml(r.companyName)}</td>
        <td class="data-cell cell-center font-mono">${escapeHtml(r.companyId)}</td>
        <td class="data-cell cell-left cell-ellipsis text-muted" title="${escapeHtmlAttr(r.allowedTabsText)}">${escapeHtml(r.allowedTabsText)}</td>
        <td class="data-cell cell-center" style="color:${statusColor};">${escapeHtml(statusLabel)}</td>
        <td class="data-cell cell-center" style="color:${wsRoleColor};">${escapeHtml(r.wsRole)}</td>
        <td class="data-cell cell-center text-muted">${escapeHtml(r.digestStatus)}</td>
        <td class="data-cell cell-center font-mono text-muted">${escapeHtml(r.expiresAt)}</td>
        <td class="data-cell cell-center">
          <div class="flex-center gap-1">
            <button type="button" class="btn-row-action ms-act-btn ms-act-edit" onclick="openWsUserFormModal('${r.userId}')" data-tooltip="Edit User">${ADMIN_ACTION_ICONS.edit}</button>
            <button type="button" class="btn-row-action ms-act-btn ms-act-replace" onclick="openWsUserResetPwModal('${r.userId}')" data-tooltip="Reset Password">${ADMIN_ACTION_ICONS.key}</button>
            ${delBtnHtml}
          </div>
        </td>
      </tr>`;
  }).join('');
}

async function downloadWsUsersExcel() {
  if (!ensureAdminAccess()) return;
  const list = getFilteredWsUsers();
  if (!list.length) {
    showAdminNoticeModal({ title: 'Download', message: 'No users available to download.' });
    return;
  }

  await exportRawTableToXlsx({
    sheetName: 'Users',
    filename: `a2MDS_Users_${getKstDateOnly()}.xlsx`,
    rawRows: list.map(r => r.raw)
  });
}

function openWsUserFormModal(userId = null) {
  if (!ensureAdminAccess()) return;
  editingWsUserId = userId;
  const target = userId ? adminState.wsUsers.find(u => u.userId === userId) : null;

  let modal = document.getElementById('modalAdminWsUserForm');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminWsUserForm';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-card modal-card-flex" style="max-width:560px; width:95%;">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblWsUserModalTitle">Create User</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalAdminWsUserForm').style.display='none'">&times;</button>
        </div>
        <div class="modal-scroll-body">
          <div class="flex-start gap-2">
            <div class="modal-field" style="flex:6;">
              <label class="text-sm font-medium text-muted">Email (User ID) *</label>
              <input type="email" id="inpWsuEmail" placeholder="user@company.com">
            </div>
            <div class="modal-field" id="wrapWsuPassword" style="flex:4;">
              <label class="text-sm font-medium text-muted">Initial Password *</label>
              <input type="text" id="inpWsuPassword" placeholder="Min 8 chars (A-z, 0-9, !@#)">
            </div>
            <div class="modal-field" id="wrapWsuLastLogin" style="flex:4; display:none;">
              <label class="text-sm font-medium text-muted">Last Logged In</label>
              <input type="text" id="inpWsuLastLogin" readonly style="background:#f1f5f9; color:var(--text-muted); font-family:var(--font-mono);">
            </div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">First Name</label><input type="text" id="inpWsuFirstName"></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Last Name</label><input type="text" id="inpWsuLastName"></div>
          </div>
          <div class="flex-start gap-2">
            <div class="modal-field" style="flex:6;"><label class="text-sm font-medium text-muted">Company Name *</label><input type="text" id="inpWsuCompanyName" placeholder="e.g. Hanon Systems"></div>
            <div class="modal-field" style="flex:4;"><label class="text-sm font-medium text-muted">Company ID *</label><input type="text" id="inpWsuCompanyId" list="dlWsuCompanyIds" placeholder="e.g. WS2603"><datalist id="dlWsuCompanyIds"></datalist></div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">WS Role *</label>
              <select id="selWsuRole" class="page-select">
                <option value="User">User</option>
                <option value="Admin">Admin</option>
              </select>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Status</label>
              <select id="selWsuStatus" class="page-select">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
                <option value="Locked">Locked</option>
              </select>
            </div>
          </div>
          <div class="modal-field">
            <label class="text-sm font-medium text-muted">Allowed Tabs</label>
            <div id="wrapWsuAllowedTabs" class="flex-start gap-2 flex-wrap bg-slate" style="border:1px solid var(--border-gray); border-radius:6px; padding:8px 10px;"></div>
          </div>
          <div class="modal-field">
            <label class="text-sm font-medium text-muted">Weekly Briefing</label>
            <div class="flex-start gap-2 bg-slate" style="border:1px solid var(--border-gray); border-radius:6px; padding:8px 10px;">
              <label class="flex-start gap-2 text-sm" style="cursor:pointer; margin:0; white-space:nowrap;">
                <input type="checkbox" id="chkWsuDigestSubscribed" style="width:auto; margin:0; flex:0 0 auto;" checked>
                <span>Receive Weekly Regulatory &amp; Smelter Briefing (Mon 09:00 KST)</span>
              </label>
            </div>
          </div>
          <div class="flex-start gap-2">
            <div class="modal-field" style="flex:4;">
              <label class="text-sm font-medium text-muted">Expires At</label>
              <input type="date" id="inpWsuExpiresAt">
            </div>
            <div class="modal-field" style="flex:6;">
              <label class="text-sm font-medium text-muted">Remarks</label>
              <input type="text" id="inpWsuRemarks">
            </div>
          </div>
          <div class="modal-field" id="wrapWsuActivitiesLog" style="display:none; margin-top:4px;">
            <label class="text-sm font-medium text-muted">Activities Log (Recent 20)</label>
            <div class="table-wrapper" style="max-height:165px; border:1px solid var(--border-gray); border-radius:6px;">
              <table class="data-table" id="tblWsuActivitiesLog">
                <thead>
                  <tr>
                    <th class="data-table-th ws-nosort" style="width:34%;">Time (KST)</th>
                    <th class="data-table-th ws-nosort" style="width:24%;">Event</th>
                    <th class="data-table-th ws-nosort" style="width:42%;">Details</th>
                  </tr>
                </thead>
                <tbody id="tbodyWsuActivitiesLog"></tbody>
              </table>
            </div>
          </div>
          <p id="lblWsuFormError" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="document.getElementById('modalAdminWsUserForm').style.display='none'">Cancel</button>
          <button type="button" class="btn-act btn-save-all" id="btnSubmitWsuForm" onclick="submitWsUserFormModal()">Save User</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  const dl = document.getElementById('dlWsuCompanyIds');
  if (dl) {
    const existingIds = Array.from(new Set(adminState.wsUsers.map(u => u.companyId).filter(Boolean))).sort();
    dl.innerHTML = existingIds.map(id => `<option value="${escapeHtmlAttr(id)}">`).join('');
  }

  const isProtected = Boolean(target && isProtectedSuperAdmin(target.email));

  document.getElementById('lblWsUserModalTitle').textContent = target ? `Edit User: ${target.email}` : 'Create User';
  document.getElementById('lblWsuFormError').style.display = 'none';

  const inpEmail = document.getElementById('inpWsuEmail');
  inpEmail.value = target ? target.email : '';
  inpEmail.readOnly = Boolean(target);
  inpEmail.style.background = target ? '#f1f5f9' : '#fff';

  document.getElementById('wrapWsuPassword').style.display = target ? 'none' : 'flex';
  document.getElementById('inpWsuPassword').value = '';

  const wrapLastLogin = document.getElementById('wrapWsuLastLogin');
  const inpLastLogin = document.getElementById('inpWsuLastLogin');
  if (wrapLastLogin && inpLastLogin) {
    wrapLastLogin.style.display = target ? 'flex' : 'none';
    inpLastLogin.value = target ? (target.lastLoginAt || '-') : '';
  }

  document.getElementById('inpWsuFirstName').value = target ? target.firstName : '';
  document.getElementById('inpWsuLastName').value = target ? target.lastName : '';
  document.getElementById('inpWsuCompanyName').value = target ? target.companyName : '';
  document.getElementById('inpWsuCompanyId').value = target ? target.companyId : '';

  const selRole = document.getElementById('selWsuRole');
  const selStatus = document.getElementById('selWsuStatus');

  selRole.value = isProtected ? 'Admin' : (target && target.wsRole ? target.wsRole : 'User');
  selStatus.value = isProtected ? 'Active' : (target ? target.status : 'Active');

  selRole.disabled = isProtected;
  selStatus.disabled = isProtected;
  selRole.style.background = isProtected ? '#f1f5f9' : '#fff';
  selStatus.style.background = isProtected ? '#f1f5f9' : '#fff';

  document.getElementById('inpWsuExpiresAt').value = target ? target.expiresAt : '';
  document.getElementById('inpWsuRemarks').value = target ? target.remarks : '';
  const chkDigest = document.getElementById('chkWsuDigestSubscribed');
  if (chkDigest) chkDigest.checked = target ? target.digestSubscribed : true;

  const initialTabs = target ? target.allowedTabs : ['chemhub', 'imds', 'smelter', 'minerals'];
  const selectedTabs = new Set(initialTabs.map(t => t.toLowerCase()));

  document.getElementById('wrapWsuAllowedTabs').innerHTML = WS_AVAILABLE_TABS.map(t => `
    <label class="flex-start gap-1 text-sm" style="cursor:pointer; margin-right:8px; white-space:nowrap;">
      <input type="checkbox" class="chk-wsu-tab" value="${t.key}" ${selectedTabs.has(t.key) ? 'checked' : ''}>
      <span>${t.label}</span>
    </label>`).join('');

  modal.style.display = 'flex';

  const actWrap = document.getElementById('wrapWsuActivitiesLog');
  if (actWrap) {
    if (target?.userId) {
      actWrap.style.display = 'flex';
      loadAdminUserActivitiesLog(target.userId);
    } else {
      actWrap.style.display = 'none';
    }
  }
}

async function loadAdminUserActivitiesLog(targetUserId) {
  const tbody = document.getElementById('tbodyWsuActivitiesLog');
  if (!tbody || !window.supabaseClient) return;
  tbody.innerHTML = '<tr><td colspan="3" class="empty-state-row text-xs text-muted">Loading...</td></tr>';
  try {
    const { data, error } = await window.supabaseClient
      .from('ws_activities_log')
      .select('created_at, action, target_label, details')
      .eq('user_id', targetUserId)
      .order('created_at', { ascending: false })
      .limit(20);
    if (error) throw error;
    if (editingWsUserId !== targetUserId) return;

    const rows = Array.isArray(data) ? data : [];
    if (!rows.length) {
      tbody.innerHTML = '<tr><td colspan="3" class="empty-state-row text-xs text-muted">No activity records yet.</td></tr>';
      return;
    }
    const ACTION_LABELS = {
      LOGIN: 'Sign In',
      LOGOUT: 'Sign Out',
      PASSWORD_CHANGED: 'Password Changed',
      PROJECT_CREATE: 'Project Created',
      PROJECT_STATUS_CHANGE: 'Status Changed',
      PROJECT_SCOPE_CHANGE: 'Scope Changed',
      PROJECT_DELETE: 'Project Deleted',
      SLOT_ADD: 'Vendor Added',
      FILE_UPLOAD: 'File Uploaded',
      FILE_REPLACE: 'File Replaced',
      SLOT_DELETE: 'Slot Deleted',
      SLOT_VENDOR_MAP: 'Vendor Mapped'
    };
    tbody.innerHTML = rows.map(r => {
      const ts = formatKstTimestampDetailed(r.created_at).replace(/\s*KST$/i, '');
      const label = ACTION_LABELS[r.action] || r.action || '-';
      const detail = [cleanVal(r.target_label), cleanVal(r.details)].filter(Boolean).join(' · ') || '-';
      return `
        <tr>
          <td class="data-cell cell-center font-mono text-xs text-muted" style="white-space:nowrap;">${escapeHtml(ts)}</td>
          <td class="data-cell cell-center text-xs">${escapeHtml(label)}</td>
          <td class="data-cell cell-left cell-ellipsis text-xs text-muted" title="${escapeHtmlAttr(detail)}">${escapeHtml(detail)}</td>
        </tr>`;
    }).join('');
  } catch (err) {
    tbody.innerHTML = `<tr><td colspan="3" class="empty-state-row text-xs text-danger">${escapeHtml(err?.message || 'Failed to load logs.')}</td></tr>`;
  }
}

async function submitWsUserFormModal() {
  if (!ensureAdminAccess()) return;
  const errEl = document.getElementById('lblWsuFormError');
  const btn = document.getElementById('btnSubmitWsuForm');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } };

  const email = document.getElementById('inpWsuEmail').value.trim().toLowerCase();
  const isProtected = isProtectedSuperAdmin(email);
  const password = document.getElementById('inpWsuPassword').value.trim();
  const first_name = document.getElementById('inpWsuFirstName').value.trim();
  const last_name = document.getElementById('inpWsuLastName').value.trim();
  const company_name = document.getElementById('inpWsuCompanyName').value.trim();
  const company_id = document.getElementById('inpWsuCompanyId').value.trim();
  const ws_role = isProtected ? 'Admin' : (document.getElementById('selWsuRole').value || null);
  const status = isProtected ? 'Active' : document.getElementById('selWsuStatus').value;
  const expires_at = document.getElementById('inpWsuExpiresAt').value || null;
  const remarks = document.getElementById('inpWsuRemarks').value.trim();
  const allowed_tabs = Array.from(document.querySelectorAll('.chk-wsu-tab:checked')).map(c => c.value);
  const digest_subscribed = Boolean(document.getElementById('chkWsuDigestSubscribed')?.checked);

  if (!email || !company_name || !company_id) {
    return showErr('Email, Company Name, and Company ID are required.');
  }
  if (!ws_role) {
    return showErr('WS Role (Admin or User) is required.');
  }
  if (!editingWsUserId) {
    const pwErr = typeof validateStrongPassword === 'function' ? validateStrongPassword(password) : (password.length < 8 ? 'Initial password must be at least 8 characters.' : '');
    if (pwErr) return showErr(pwErr);
  }

  btn.disabled = true; btn.textContent = 'Saving...';
  if (errEl) errEl.style.display = 'none';

  try {
    await callAdminUsersFunction(editingWsUserId
      ? { action: 'update_user', user_id: editingWsUserId, first_name, last_name, company_name, company_id, allowed_tabs, status, ws_role, expires_at, remarks, digest_subscribed }
      : { action: 'create_user', email, password, first_name, last_name, company_name, company_id, allowed_tabs, status, ws_role, expires_at, remarks, digest_subscribed }
    );
    document.getElementById('modalAdminWsUserForm').style.display = 'none';
    await loadWsUsersData();
  } catch (err) {
    showErr(err.message);
  } finally {
    btn.disabled = false; btn.textContent = 'Save User';
  }
}

function openWsUserResetPwModal(userId) {
  if (!ensureAdminAccess()) return;
  const target = adminState.wsUsers.find(u => u.userId === userId);
  if (!target) return;
  resettingWsUserId = userId;

  let modal = document.getElementById('modalAdminWsUserResetPw');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminWsUserResetPw';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-card" style="max-width:400px;">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblWsuResetPwTitle">Reset Password</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalAdminWsUserResetPw').style.display='none'">&times;</button>
        </div>
        <div class="modal-field">
          <label class="text-sm font-medium text-muted">New Password (Min 8 chars: letters, numbers &amp; symbols)</label>
          <input type="text" id="inpWsuNewPw" placeholder="Enter new password">
        </div>
        <p id="lblWsuResetPwErr" class="modal-err-msg"></p>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="document.getElementById('modalAdminWsUserResetPw').style.display='none'">Cancel</button>
          <button type="button" class="btn-act btn-save-all" id="btnSubmitWsuResetPw" onclick="submitWsUserResetPw()">Update Password</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  document.getElementById('lblWsuResetPwTitle').textContent = `Reset PW: ${target.email}`;
  document.getElementById('inpWsuNewPw').value = '';
  document.getElementById('lblWsuResetPwErr').style.display = 'none';
  modal.style.display = 'flex';
}

async function submitWsUserResetPw() {
  if (!ensureAdminAccess() || !resettingWsUserId) return;
  const newPw = document.getElementById('inpWsuNewPw').value.trim();
  const errEl = document.getElementById('lblWsuResetPwErr');
  const btn = document.getElementById('btnSubmitWsuResetPw');

  const pwErr = typeof validateStrongPassword === 'function' ? validateStrongPassword(newPw) : (newPw.length < 8 ? 'Password must be at least 8 characters.' : '');
  if (pwErr) {
    if (errEl) { errEl.textContent = pwErr; errEl.style.display = 'block'; }
    return;
  }

  btn.disabled = true; btn.textContent = 'Updating...';
  try {
    await callAdminUsersFunction({ action: 'reset_password', user_id: resettingWsUserId, new_password: newPw });
    document.getElementById('modalAdminWsUserResetPw').style.display = 'none';
  } catch (err) {
    if (errEl) { errEl.textContent = err.message; errEl.style.display = 'block'; }
  } finally {
    btn.disabled = false; btn.textContent = 'Update Password';
  }
}

function deleteWsUser(userId) {
  if (!ensureAdminAccess()) return;
  const target = adminState.wsUsers.find(u => u.userId === userId);
  if (!target) return;
  if (isProtectedSuperAdmin(target.email)) {
    showAdminNoticeModal({
      title: 'Protected Account',
      message: `Protected account [${target.email}] cannot be deleted.`,
      isError: true
    });
    return;
  }

  const label = [target.email, target.name ? `(${target.name})` : '', target.companyName ? `- ${target.companyName}` : '']
    .filter(Boolean)
    .join(' ');

  openAdminDeleteConfirmModal({
    title: '🗑️ Delete User',
    targetLabel: label,
    warningText: 'This account and its authentication credentials will be permanently deleted.',
    onConfirm: async () => {
      await callAdminUsersFunction({ action: 'delete_user', user_id: userId });
      await loadWsUsersData();
    }
  });
}

// =========================================================================
// 4. TAB 2: CONTACTS MANAGEMENT (Supabase ws_admin_contact — CRUD + XLSX)
// =========================================================================
async function loadAdminContactsData() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient
      .from('ws_admin_contact')
      .select('*');
    if (error) throw error;

    adminState.contacts = (data || []).map(r => ({
      raw: r,
      id: r.id,
      name: cleanVal(r.name),
      company: cleanVal(r.company),
      jobTitle: cleanVal(r.job_title),
      email: cleanVal(r.email),
      phone: cleanVal(r.phone),
      imds: cleanVal(r.imds),
      regRm: cleanVal(r.reg_rm),
      supplyChain: cleanVal(r.supply_chain),
      channel: cleanVal(r.channel),
      remarks: cleanVal(r.remarks),
      createdAt: r.created_at || '',
      updatedAt: r.updated_at || '',
      updatedKst: r.updated_at ? formatKstDateTime(r.updated_at) : ''
    })).sort((a, b) => {
      if (!a.company && b.company) return -1;
      if (a.company && !b.company) return 1;
      const cmpCompany = a.company.localeCompare(b.company, 'ko-KR', { numeric: true });
      if (cmpCompany !== 0) return cmpCompany;
      return (a.name || a.email).localeCompare(b.name || b.email, 'ko-KR', { numeric: true });
    });

    renderAdminContactsTable();
  } catch (err) {
    console.error('Failed to load ws_admin_contact:', err);
  }
}

function getFilteredAdminContacts() {
  const f = adminState.textFilters.contacts;
  const mf = adminState.multiFilters.contacts;

  return adminState.contacts.filter(row => {
    if (f.nameEmail && !row.name.toLowerCase().includes(f.nameEmail) && !row.email.toLowerCase().includes(f.nameEmail)) return false;
    if (f.company && !row.company.toLowerCase().includes(f.company)) return false;
    if (f.jobTitle && !row.jobTitle.toLowerCase().includes(f.jobTitle)) return false;
    if (f.phone && !row.phone.toLowerCase().includes(f.phone)) return false;
    if (['imds', 'regRm', 'supplyChain', 'channel'].some(k => !checkAdminMultiMatch(row[k], mf[k]))) return false;
    if (f.remarks && !row.remarks.toLowerCase().includes(f.remarks)) return false;
    return true;
  });
}

function renderAdminContactsTable() {
  const tbody = document.getElementById('adminContactsTableBody');
  if (!tbody) return;

  const filtered = getFilteredAdminContacts();
  const { pagedRows, startIdx } = paginateAndSyncAdmin('contacts', filtered);
  if (!pagedRows.length) {
    tbody.innerHTML = '<tr><td colspan="11" class="empty-state-row text-sm">No contacts found.</td></tr>';
    return;
  }

  tbody.innerHTML = pagedRows.map((r, idx) => {
    const nameHtml = r.email
      ? `<span class="clickable-cid cell-ellipsis" style="max-width:100%; vertical-align:middle;" data-copy="${escapeHtmlAttr(r.email)}" onclick="copyTextToClipboard(this.getAttribute('data-copy'), this, event)" title="${escapeHtmlAttr(r.email)} (Click to copy)">${escapeHtml(r.name || r.email)}</span>`
      : `<span class="cell-ellipsis" style="display:inline-block; max-width:100%;" title="${escapeHtmlAttr(r.name)}">${escapeHtml(r.name)}</span>`;

    const phoneHtml = r.phone
      ? `<span class="cell-ellipsis" style="display:inline-block; max-width:100%;" title="${escapeHtmlAttr(r.phone)}">${escapeHtml(r.phone)}</span>`
      : '';

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>
        <td class="data-cell cell-left">${nameHtml}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(r.company)}">${escapeHtml(r.company)}</td>
        <td class="data-cell cell-center cell-ellipsis text-muted" title="${escapeHtmlAttr(r.jobTitle)}">${escapeHtml(r.jobTitle)}</td>
        <td class="data-cell cell-center">${phoneHtml}</td>
        <td class="data-cell cell-center">${escapeHtml(r.imds)}</td>
        <td class="data-cell cell-center">${escapeHtml(r.regRm)}</td>
        <td class="data-cell cell-center cell-ellipsis" title="${escapeHtmlAttr(r.supplyChain)}">${escapeHtml(r.supplyChain)}</td>
        <td class="data-cell cell-center">${escapeHtml(r.channel)}</td>
        <td class="data-cell col-multiline">${escapeHtml(r.remarks)}</td>
        <td class="data-cell cell-center">
          <div class="flex-center gap-1">
            <button type="button" class="btn-row-action ms-act-btn ms-act-edit" onclick="openAdminContactModal('${r.id}')" data-tooltip="Edit Contact">${ADMIN_ACTION_ICONS.edit}</button>
            <button type="button" class="btn-row-action ms-act-btn ms-act-delete" onclick="deleteAdminContact('${r.id}')" data-tooltip="Delete Contact">${ADMIN_ACTION_ICONS.trash}</button>
          </div>
        </td>
      </tr>`;
  }).join('');
}

async function exportRawTableToXlsx({ sheetName, filename, rawRows }) {
  if (typeof ensureExcelJsLoaded === 'function') {
    try { await ensureExcelJsLoaded(); } catch (e) { /* handled below */ }
  }
  if (typeof ExcelJS === 'undefined' || typeof saveAs === 'undefined') {
    showAdminNoticeModal({ title: 'Export Error', message: 'Excel export library is not loaded.', isError: true });
    return;
  }

  const colKeys = [];
  const seen = new Set();
  rawRows.forEach(r => {
    if (!r || typeof r !== 'object') return;
    Object.keys(r).forEach(k => {
      if (!seen.has(k)) {
        seen.add(k);
        colKeys.push(k);
      }
    });
  });

  const formatCellVal = v => {
    if (v === null || v === undefined) return '';
    if (Array.isArray(v)) return v.join(', ');
    if (typeof v === 'object') return JSON.stringify(v);
    return v;
  };

  const normalizedRows = rawRows.map(r => {
    const out = {};
    colKeys.forEach(k => {
      out[k] = formatCellVal(r?.[k]);
    });
    return out;
  });

  const columns = colKeys.map(k => {
    let maxLen = k.length;
    normalizedRows.forEach(r => {
      const len = String(r[k] ?? '').length;
      if (len > maxLen) maxLen = len;
    });
    return {
      header: k,
      key: k,
      width: Math.min(48, Math.max(12, maxLen + 4)),
      align: 'left',
      wrap: maxLen > 45
    };
  });

  await exportAdminSheetToXlsx({
    sheetName,
    filename,
    columns,
    rows: normalizedRows
  });
}

async function exportAdminSheetToXlsx({ sheetName, filename, columns, rows }) {
  if (typeof ensureExcelJsLoaded === 'function') {
    try { await ensureExcelJsLoaded(); } catch (e) { /* handled below */ }
  }
  if (typeof ExcelJS === 'undefined' || typeof saveAs === 'undefined') {
    showAdminNoticeModal({ title: 'Export Error', message: 'Excel export library is not loaded.', isError: true });
    return;
  }

  const wb = new ExcelJS.Workbook();
  const ws = wb.addWorksheet(sheetName, { views: [{ state: 'frozen', ySplit: 1 }] });

  ws.columns = columns.map(c => ({ header: c.header, key: c.key, width: c.width || 16 }));
  ws.autoFilter = {
    from: { row: 1, column: 1 },
    to: { row: 1, column: columns.length }
  };

  const borderStyle = {
    top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
    right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
  };

  const headerRow = ws.getRow(1);
  headerRow.height = 24;
  headerRow.eachCell(cell => {
    cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FF0F172A' } };
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
    cell.alignment = { vertical: 'middle', horizontal: 'center' };
    cell.border = {
      top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
      bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
      right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
    };
  });

  rows.forEach((r, idx) => {
    const added = ws.addRow(r);
    added.eachCell({ includeEmpty: true }, (cell, colNumber) => {
      const colDef = columns[colNumber - 1];
      cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF334155' } };
      cell.alignment = {
        vertical: 'middle',
        horizontal: colDef?.align || 'left',
        wrapText: Boolean(colDef?.wrap)
      };
      if (idx % 2 === 1) {
        cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
      }
      cell.border = borderStyle;
    });
  });

  const buffer = await wb.xlsx.writeBuffer();
  saveAs(new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' }), filename);
}

async function downloadAdminContactsExcel() {
  if (!ensureAdminAccess()) return;
  const list = getFilteredAdminContacts();
  if (!list.length) {
    showAdminNoticeModal({ title: 'Download', message: 'No contacts available to download.' });
    return;
  }

  await exportRawTableToXlsx({
    sheetName: 'Contacts',
    filename: `a2MDS_Contacts_${getKstDateOnly()}.xlsx`,
    rawRows: list.map(r => r.raw)
  });
}

function openAdminContactModal(contactId = null) {
  if (!ensureAdminAccess()) return;
  editingContactId = contactId;
  const target = contactId ? adminState.contacts.find(c => c.id === contactId) : null;

  let modal = document.getElementById('modalAdminContactForm');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminContactForm';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-card modal-card-flex" style="max-width:580px; width:95%;">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblContactModalTitle">Add Contact</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalAdminContactForm').style.display='none'">&times;</button>
        </div>
        <div class="modal-scroll-body">
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Name *</label><input type="text" id="inpConName" placeholder="Full name"></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Email</label><input type="email" id="inpConEmail" placeholder="name@company.com"></div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Company</label><input type="text" id="inpConCompany" placeholder="Company name"></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Job Title</label><input type="text" id="inpConJobTitle" placeholder="Title / Department"></div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Phone</label><input type="text" id="inpConPhone" placeholder="010-0000-0000"></div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Channel</label>
              <input type="text" id="inpConChannel" list="dlConChannel" placeholder="e.g. KORECA, a2MDS, MDSK, APA">
              <datalist id="dlConChannel">
                <option value="KORECA">
                <option value="a2MDS">
                <option value="MDSK">
                <option value="APA">
              </datalist>
            </div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Supply Chain</label>
              <input type="text" id="inpConSupplyChain" list="dlConSupplyChain" placeholder="e.g. 모비스(AS), 한온">
              <datalist id="dlConSupplyChain"><option value="모비스(AS)"><option value="한온"></datalist>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Domain Tags (O)</label>
              <div class="flex-start gap-4 bg-slate" style="border:1px solid var(--border-gray); border-radius:4px; height:35px; padding:0 12px;">
                <label class="flex-start gap-1 text-sm" style="cursor:pointer;"><input type="checkbox" id="chkConImds"><span>IMDS</span></label>
                <label class="flex-start gap-1 text-sm" style="cursor:pointer;"><input type="checkbox" id="chkConRegRm"><span>Reg/RM</span></label>
              </div>
            </div>
          </div>
          <div class="modal-field"><label class="text-sm font-medium text-muted">Remarks</label><textarea id="inpConRemarks" rows="2"></textarea></div>
          <p id="lblConFormError" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <button type="button" class="btn-action-soft" onclick="document.getElementById('modalAdminContactForm').style.display='none'">Cancel</button>
          <button type="button" class="btn-act btn-save-all" id="btnSubmitConForm" onclick="submitAdminContactModal()">Save Contact</button>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  document.getElementById('lblContactModalTitle').textContent = target ? `Edit Contact: ${target.name || target.email}` : 'Add New Contact';
  document.getElementById('lblConFormError').style.display = 'none';
  document.getElementById('inpConName').value = target ? target.name : '';
  document.getElementById('inpConEmail').value = target ? target.email : '';
  document.getElementById('inpConCompany').value = target ? target.company : '';
  document.getElementById('inpConJobTitle').value = target ? target.jobTitle : '';
  document.getElementById('inpConPhone').value = target ? target.phone : '';
  document.getElementById('inpConChannel').value = target ? target.channel : '';
  document.getElementById('inpConSupplyChain').value = target ? target.supplyChain : '';
  document.getElementById('chkConImds').checked = Boolean(target && target.imds === 'O');
  document.getElementById('chkConRegRm').checked = Boolean(target && target.regRm === 'O');
  document.getElementById('inpConRemarks').value = target ? target.remarks : '';

  modal.style.display = 'flex';
}

async function submitAdminContactModal() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  const errEl = document.getElementById('lblConFormError');
  const btn = document.getElementById('btnSubmitConForm');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } };

  const name = document.getElementById('inpConName').value.trim();
  const email = document.getElementById('inpConEmail').value.trim();
  const company = document.getElementById('inpConCompany').value.trim();
  const job_title = document.getElementById('inpConJobTitle').value.trim();
  const phone = document.getElementById('inpConPhone').value.trim();
  const channel = document.getElementById('inpConChannel').value.trim() || null;
  const supply_chain = document.getElementById('inpConSupplyChain').value.trim() || null;
  const imds = document.getElementById('chkConImds').checked ? 'O' : null;
  const reg_rm = document.getElementById('chkConRegRm').checked ? 'O' : null;
  const remarks = document.getElementById('inpConRemarks').value.trim() || null;

  if (!name && !email) return showErr('Name or Email is required.');

  btn.disabled = true; btn.textContent = 'Saving...';
  if (errEl) errEl.style.display = 'none';

  const payload = {
    name: name || email,
    email: email || null,
    company: company || null,
    job_title: job_title || null,
    phone: phone || null,
    imds,
    reg_rm,
    supply_chain,
    channel,
    remarks,
    updated_at: new Date().toISOString()
  };

  try {
    if (editingContactId) {
      const { error } = await window.supabaseClient
        .from('ws_admin_contact')
        .update(payload)
        .eq('id', editingContactId);
      if (error) throw error;
    } else {
      const { error } = await window.supabaseClient
        .from('ws_admin_contact')
        .insert([payload]);
      if (error) throw error;
    }

    document.getElementById('modalAdminContactForm').style.display = 'none';
    await loadAdminContactsData();
  } catch (err) {
    showErr(err.message || 'Failed to save contact.');
  } finally {
    btn.disabled = false; btn.textContent = 'Save Contact';
  }
}

function deleteAdminContact(contactId) {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  const target = adminState.contacts.find(c => c.id === contactId);
  if (!target) return;

  const label = [
    target.name || target.email,
    target.email && target.name ? `(${target.email})` : '',
    target.company ? `- ${target.company}` : ''
  ].filter(Boolean).join(' ');

  openAdminDeleteConfirmModal({
    title: '🗑️ Delete Contact',
    targetLabel: label,
    warningText: 'This contact will be permanently deleted, and any linked Inquiry records will be reset to un-synced status.',
    onConfirm: async () => {
      const { error: unlinkErr } = await window.supabaseClient
        .from('ws_admin_inquiry')
        .update({ contact_id: null, synced_at: null })
        .eq('contact_id', contactId);
      if (unlinkErr) throw unlinkErr;

      const { error: delErr } = await window.supabaseClient
        .from('ws_admin_contact')
        .delete()
        .eq('id', contactId);
      if (delErr) throw delErr;

      await Promise.all([loadAdminContactsData(), loadAdminInquiriesData()]);
    }
  });
}

// =========================================================================
// 5. TAB 3: INQUIRY MANAGEMENT (Supabase ws_admin_inquiry — Edit, Sync & XLSX)
// =========================================================================
async function loadAdminInquiriesData() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient
      .from('ws_admin_inquiry')
      .select('*')
      .order('created_at', { ascending: false });
    if (error) throw error;

    adminState.inquiries = (data || []).map(r => ({
      raw: r,
      id: r.id,
      createdAt: r.created_at || '',
      createdKst: r.created_at ? formatKstDateTime(r.created_at) : '',
      company: cleanVal(r.company),
      email: cleanVal(r.email),
      message: cleanVal(r.message),
      name: cleanVal(r.name),
      jobTitle: cleanVal(r.job_title),
      phone: cleanVal(r.phone),
      sourcePage: cleanVal(r.source_page),
      status: normalizeInquiryStatus(r.status),
      adminMemo: cleanVal(r.admin_memo),
      contactId: cleanVal(r.contact_id),
      syncedAt: r.synced_at || '',
      syncedKst: r.synced_at ? formatKstDateTime(r.synced_at) : '',
      syncStatus: r.contact_id ? 'Synced' : ''
    }));

    const newCount = adminState.inquiries.filter(i => i.status === 'New').length;
    const subBadge = document.getElementById('inqNewSubTabBadge');
    if (subBadge) {
      subBadge.textContent = `${newCount} New`;
      subBadge.style.display = newCount > 0 ? 'inline-flex' : 'none';
    }

    renderAdminInquiriesTable();
  } catch (err) {
    console.error('Failed to load ws_admin_inquiry:', err);
  }
}

function getFilteredAdminInquiries() {
  const f = adminState.textFilters.inquiry;
  const mf = adminState.multiFilters.inquiry;

  return adminState.inquiries.filter(row => {
    if (f.createdKst && !row.createdKst.toLowerCase().includes(f.createdKst)) return false;
    if (!checkAdminMultiMatch(row.status, mf.status)) return false;
    if (f.company && !row.company.toLowerCase().includes(f.company)) return false;
    if (f.nameEmail && !row.name.toLowerCase().includes(f.nameEmail) && !row.email.toLowerCase().includes(f.nameEmail)) return false;
    if (f.message && !row.message.toLowerCase().includes(f.message)) return false;
    if (!checkAdminMultiMatch(row.sourcePage, mf.sourcePage)) return false;
    if (!checkAdminMultiMatch(row.syncStatus, mf.syncStatus)) return false;
    if (f.adminMemo && !row.adminMemo.toLowerCase().includes(f.adminMemo)) return false;
    return true;
  });
}

function renderAdminInquiriesTable() {
  const tbody = document.getElementById('adminInquiryTableBody');
  if (!tbody) return;

  const filtered = getFilteredAdminInquiries();
  const { pagedRows, startIdx } = paginateAndSyncAdmin('inquiry', filtered);
  if (!pagedRows.length) {
    tbody.innerHTML = '<tr><td colspan="10" class="empty-state-row text-sm">No inquiries found.</td></tr>';
    return;
  }

  tbody.innerHTML = pagedRows.map((r, idx) => {
    const statusColor = r.status === 'New'
      ? 'var(--danger-red)'
      : (r.status === 'Responded' ? 'var(--primary-green)' : 'var(--text-muted)');

    const nameHtml = r.email
      ? `<span class="cell-ellipsis" style="display:inline-block; max-width:100%; vertical-align:middle; cursor:pointer;" data-copy="${escapeHtmlAttr(r.email)}" onclick="copyTextToClipboard(this.getAttribute('data-copy'), this, event)" title="${escapeHtmlAttr(r.email)} (Click to copy)">${escapeHtml(r.name || r.email)}</span>`
      : `<span class="cell-ellipsis" style="display:inline-block; max-width:100%;" title="${escapeHtmlAttr(r.name)}">${escapeHtml(r.name)}</span>`;

    const syncHtml = r.contactId
      ? `<span class="ms-inline-icon" style="color:#16a34a;" data-tooltip="Synced at ${escapeHtmlAttr(r.syncedKst)}">${ADMIN_ACTION_ICONS.check}</span>`
      : `<button type="button" class="btn-row-action ms-act-btn ms-act-replace" onclick="syncInquiryToContact('${r.id}')" data-tooltip="Sync to Contacts">${ADMIN_ACTION_ICONS.sync}</button>`;

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${startIdx + idx + 1}</td>
        <td class="data-cell cell-center font-mono text-muted text-xs" title="${escapeHtmlAttr(r.createdKst)}">${escapeHtml(r.createdKst)}</td>
        <td class="data-cell cell-center" style="color:${statusColor};">${escapeHtml(r.status)}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(r.company)}">${escapeHtml(r.company)}</td>
        <td class="data-cell cell-left">${nameHtml}</td>
        <td class="data-cell col-multiline">${escapeHtml(r.message)}</td>
        <td class="data-cell cell-center cell-ellipsis text-muted text-xs" title="${escapeHtmlAttr(r.sourcePage)}">${escapeHtml(r.sourcePage)}</td>
        <td class="data-cell cell-center">${syncHtml}</td>
        <td class="data-cell col-multiline text-muted">${escapeHtml(r.adminMemo)}</td>
        <td class="data-cell cell-center">
          <button type="button" class="btn-row-action ms-act-btn ms-act-edit" onclick="openAdminInquiryModal('${r.id}')" data-tooltip="Edit Inquiry">${ADMIN_ACTION_ICONS.edit}</button>
        </td>
      </tr>`;
  }).join('');
}

async function downloadAdminInquiriesExcel() {
  if (!ensureAdminAccess()) return;
  const list = getFilteredAdminInquiries();
  if (!list.length) {
    showAdminNoticeModal({ title: 'Download', message: 'No inquiries available to download.' });
    return;
  }

  await exportRawTableToXlsx({
    sheetName: 'Inquiries',
    filename: `a2MDS_Inquiries_${getKstDateOnly()}.xlsx`,
    rawRows: list.map(r => r.raw)
  });
}

function openAdminInquiryModal(inquiryId) {
  if (!ensureAdminAccess()) return;
  const target = adminState.inquiries.find(i => i.id === inquiryId);
  if (!target) return;
  editingInquiryId = inquiryId;

  let modal = document.getElementById('modalAdminInquiryForm');
  if (!modal) {
    modal = document.createElement('div');
    modal.id = 'modalAdminInquiryForm';
    modal.className = 'modal-overlay';
    modal.innerHTML = `
      <div class="modal-card modal-card-flex" style="max-width:600px; width:95%;">
        <div class="modal-header-row">
          <h3 class="modal-title-text" id="lblInquiryModalTitle">Edit Inquiry</h3>
          <button type="button" class="drawer-close" onclick="document.getElementById('modalAdminInquiryForm').style.display='none'">&times;</button>
        </div>
        <div class="modal-scroll-body">
          <div class="modal-grid-2">
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Status</label>
              <select id="selInqStatus" class="page-select">
                ${INQUIRY_STATUS_OPTIONS.map(s => `<option value="${s}">${s}</option>`).join('')}
              </select>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted">Email (Read-Only)</label>
              <input type="text" id="inpInqEmail" readonly style="background:#f1f5f9;">
            </div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Company</label><input type="text" id="inpInqCompany"></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Name</label><input type="text" id="inpInqName"></div>
          </div>
          <div class="modal-grid-2">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Job Title</label><input type="text" id="inpInqJobTitle"></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Phone</label><input type="text" id="inpInqPhone"></div>
          </div>
          <div class="modal-field">
            <label class="text-sm font-medium text-muted">Inquiry Message (Read-Only)</label>
            <textarea id="inpInqMessage" rows="4" readonly style="background:#f8fafc; color:var(--text-body);"></textarea>
          </div>
          <div class="modal-field">
            <label class="text-sm font-medium text-muted">Admin Memo</label>
            <textarea id="inpInqAdminMemo" rows="3" placeholder="Internal follow-up notes..."></textarea>
          </div>
          <p id="lblInqFormError" class="modal-err-msg"></p>
        </div>
        <div class="modal-footer-row">
          <div class="flex-start gap-2">
            <button type="button" class="btn-action-soft" onclick="document.getElementById('modalAdminInquiryForm').style.display='none'">Cancel</button>
            <button type="button" class="btn-act btn-save-all" id="btnSubmitInqForm" onclick="submitAdminInquiryModal()">Save Changes</button>
          </div>
        </div>
      </div>`;
    document.body.appendChild(modal);
  }

  document.getElementById('lblInquiryModalTitle').textContent = `Edit Inquiry (${target.createdKst})`;
  document.getElementById('lblInqFormError').style.display = 'none';
  document.getElementById('selInqStatus').value = target.status;
  document.getElementById('inpInqEmail').value = target.email;
  document.getElementById('inpInqCompany').value = target.company;
  document.getElementById('inpInqName').value = target.name;
  document.getElementById('inpInqJobTitle').value = target.jobTitle;
  document.getElementById('inpInqPhone').value = target.phone;
  document.getElementById('inpInqMessage').value = target.message;
  document.getElementById('inpInqAdminMemo').value = target.adminMemo;

  modal.style.display = 'flex';
}

async function submitAdminInquiryModal() {
  if (!ensureAdminAccess() || !window.supabaseClient || !editingInquiryId) return;
  const errEl = document.getElementById('lblInqFormError');
  const btn = document.getElementById('btnSubmitInqForm');
  const showErr = msg => { if (errEl) { errEl.textContent = msg; errEl.style.display = 'block'; } };

  const status = document.getElementById('selInqStatus').value;
  const company = document.getElementById('inpInqCompany').value.trim() || null;
  const name = document.getElementById('inpInqName').value.trim() || null;
  const job_title = document.getElementById('inpInqJobTitle').value.trim() || null;
  const phone = document.getElementById('inpInqPhone').value.trim() || null;
  const admin_memo = document.getElementById('inpInqAdminMemo').value.trim() || null;

  btn.disabled = true; btn.textContent = 'Saving...';
  if (errEl) errEl.style.display = 'none';

  try {
    const { error } = await window.supabaseClient
      .from('ws_admin_inquiry')
      .update({ status, company, name, job_title, phone, admin_memo })
      .eq('id', editingInquiryId);
    if (error) throw error;

    document.getElementById('modalAdminInquiryForm').style.display = 'none';
    await loadAdminInquiriesData();
  } catch (err) {
    showErr(err.message || 'Failed to update inquiry.');
  } finally {
    btn.disabled = false; btn.textContent = 'Save Changes';
  }
}

async function syncInquiryToContact(inquiryId, fromModal = false) {
  if (!ensureAdminAccess() || !window.supabaseClient || !inquiryId) return;
  const target = adminState.inquiries.find(i => i.id === inquiryId);
  if (!target) return;

  const email = (fromModal ? document.getElementById('inpInqEmail')?.value : target.email || '').trim();
  const name = (fromModal ? document.getElementById('inpInqName')?.value : target.name || '').trim();
  const company = (fromModal ? document.getElementById('inpInqCompany')?.value : target.company || '').trim();
  const jobTitle = (fromModal ? document.getElementById('inpInqJobTitle')?.value : target.jobTitle || '').trim();
  const phone = (fromModal ? document.getElementById('inpInqPhone')?.value : target.phone || '').trim();
  const adminMemo = (fromModal ? document.getElementById('inpInqAdminMemo')?.value : target.adminMemo || '').trim();

  if (!email && !name) {
    showAdminNoticeModal({
      title: 'Sync Unavailable',
      message: 'Both Email and Name are empty. Please enter at least one before syncing.',
      isError: true
    });
    return;
  }

  if (!adminState.contacts.length) await loadAdminContactsData();

  const existing = email
    ? adminState.contacts.find(c => c.email && c.email.toLowerCase() === email.toLowerCase())
    : null;

  const channelLabel = target.sourcePage.toLowerCase().includes('apa') ? 'APA' : 'a2MDS';

  const previewFields = [
    { label: 'Name', value: existing ? (existing.name || name || email) : (name || email) },
    { label: 'Email', value: email || '-' },
    { label: 'Company', value: existing ? (existing.company || company) : company, highlight: Boolean(existing && !existing.company && company) },
    { label: 'Job Title', value: existing ? (existing.jobTitle || jobTitle) : jobTitle, highlight: Boolean(existing && !existing.jobTitle && jobTitle) },
    { label: 'Phone', value: existing ? (existing.phone || phone) : phone, highlight: Boolean(existing && !existing.phone && phone) },
    { label: 'Channel', value: existing ? (existing.channel || channelLabel) : channelLabel, highlight: Boolean(existing && !existing.channel && channelLabel) }
  ];

  const descText = existing
    ? `An existing contact matching [${email}] was found in Contacts. Blank fields will be filled and linked to this inquiry.`
    : 'A new contact record will be created in Contacts with the details below and linked to this inquiry.';

  openAdminSyncConfirmModal({
    isExisting: Boolean(existing),
    previewFields,
    descText,
    onConfirm: async () => {
      let linkedContactId = existing ? existing.id : null;
      const nowIso = new Date().toISOString();

      if (existing) {
        const patch = { updated_at: nowIso };
        if (!existing.channel) patch.channel = channelLabel;
        if (!existing.phone && phone) patch.phone = phone;
        if (!existing.jobTitle && jobTitle) patch.job_title = jobTitle;
        if (!existing.company && company) patch.company = company;
        const { error: updConErr } = await window.supabaseClient
          .from('ws_admin_contact')
          .update(patch)
          .eq('id', existing.id);
        if (updConErr) throw updConErr;
      } else {
        const { data: inserted, error: insErr } = await window.supabaseClient
          .from('ws_admin_contact')
          .insert([{
            name: name || email,
            company: company || null,
            job_title: jobTitle || null,
            email: email || null,
            phone: phone || null,
            channel: channelLabel,
            remarks: adminMemo || null,
            updated_at: nowIso
          }])
          .select('id')
          .single();
        if (insErr) throw insErr;
        linkedContactId = inserted.id;
      }

      const { error: inqErr } = await window.supabaseClient
        .from('ws_admin_inquiry')
        .update({
          company: company || null,
          name: name || null,
          job_title: jobTitle || null,
          phone: phone || null,
          admin_memo: adminMemo || null,
          contact_id: linkedContactId,
          synced_at: nowIso
        })
        .eq('id', inquiryId);
      if (inqErr) throw inqErr;

      if (fromModal) {
        document.getElementById('modalAdminInquiryForm').style.display = 'none';
      }
      await Promise.all([loadAdminContactsData(), loadAdminInquiriesData()]);
    }
  });
}

// =========================================================================
// 6. TAB 4: MONITORING CHANNELS (Supabase ws_monitoring_channels)
// =========================================================================
async function loadAdminChannelsData() {
  if (!ensureAdminAccess() || !window.supabaseClient) return;
  try {
    const { data, error } = await window.supabaseClient
      .from('ws_monitoring_channels')
      .select('id, region, source_endpoint, source_url, last_verified_at, status, sort_order')
      .order('region', { ascending: true })
      .order('sort_order', { ascending: true })
      .order('id', { ascending: true });
    if (error) throw error;

    adminState.channels = (data || []).map(r => ({
      raw: r,
      id: r.id,
      region: cleanVal(r.region),
      sourceEndpoint: cleanVal(r.source_endpoint),
      sourceUrl: cleanVal(r.source_url),
      lastVerifiedAt: cleanVal(r.last_verified_at),
      status: cleanVal(r.status)
    }));

    const verifiedBadge = document.getElementById('adminChannelsLastVerifiedBadge');
    if (verifiedBadge) {
      let latestVerified = '';
      adminState.channels.forEach(r => {
        if (r.lastVerifiedAt && r.lastVerifiedAt > latestVerified) latestVerified = r.lastVerifiedAt;
      });
      verifiedBadge.textContent = latestVerified ? `Last Verified: ${latestVerified} KST(UTC+9)` : 'Last Verified: -';
    }

    renderAdminChannelsTable();
  } catch (err) {
    console.error('Failed to load ws_monitoring_channels:', err);
  }
}

function getFilteredAdminChannels() {
  const f = adminState.textFilters.channels;
  const mf = adminState.multiFilters.channels;

  return adminState.channels.filter(row => {
    if (!checkAdminMultiMatch(row.region, mf.region)) return false;
    if (!checkAdminMultiMatch(row.status, mf.status)) return false;
    if (f.sourceEndpoint && !row.sourceEndpoint.toLowerCase().includes(f.sourceEndpoint)) return false;
    if (f.lastVerifiedAt && !row.lastVerifiedAt.toLowerCase().includes(f.lastVerifiedAt)) return false;
    return true;
  });
}

function renderAdminChannelsTable() {
  const tbody = document.getElementById('adminChannelsTableBody');
  const badge = document.getElementById('chBadgeCount');
  if (!tbody) return;

  if (!adminState.channels.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No Channels Data Synchronized Yet.</td></tr>';
    if (badge) badge.textContent = '0 channels';
    return;
  }

  const filtered = getFilteredAdminChannels();
  if (badge) badge.textContent = `${filtered.length} of ${adminState.channels.length} channels`;

  if (!filtered.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state-row text-sm">No matching channels found.</td></tr>';
    return;
  }

  tbody.innerHTML = filtered.map((r, idx) => {
    const source = r.sourceEndpoint || '-';
    const status = r.status || '-';
    const sourceHtml = /^https?:\/\//i.test(r.sourceUrl)
      ? `<a href="${escapeHtmlAttr(r.sourceUrl)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none;">${escapeHtml(source)}</a>`
      : escapeHtml(source);
    const statusBadge = status.toLowerCase() === 'active'
      ? '<span class="text-xs text-muted" style="display:inline-block; padding:2px 8px; background:#f1f5f9; border:1px solid #cbd5e1; border-radius:4px;">Active</span>'
      : `<span class="text-xs text-danger" style="display:inline-block; padding:2px 8px; background:#fef2f2; border:1px solid #fecaca; border-radius:4px;">${escapeHtml(status)}</span>`;

    return `
      <tr>
        <td class="data-cell cell-center text-muted text-sm">${idx + 1}</td>
        <td class="data-cell cell-center text-sm text-body">${escapeHtml(r.region || '-')}</td>
        <td class="data-cell text-sm cell-ellipsis" style="padding-left:10px;" title="${escapeHtmlAttr(source)}">${sourceHtml}</td>
        <td class="data-cell cell-center font-mono text-sm text-muted">${escapeHtml(r.lastVerifiedAt || '-')}</td>
        <td class="data-cell cell-center">${statusBadge}</td>
      </tr>`;
  }).join('');
}

Object.assign(window, {
  initAdminModule,
  switchAdminSubTab,
  toggleAdminDropdown,
  onAdminTextFilter,
  resetAdminFilters,
  goToAdminPage,
  changeAdminPageSize,
  loadWsUsersData,
  sendTestWeeklyDigest,
  downloadWsUsersExcel,
  openWsUserFormModal,
  submitWsUserFormModal,
  openWsUserResetPwModal,
  submitWsUserResetPw,
  deleteWsUser,
  executeAdminDeleteConfirm,
  loadAdminContactsData,
  downloadAdminContactsExcel,
  openAdminContactModal,
  submitAdminContactModal,
  deleteAdminContact,
  loadAdminInquiriesData,
  downloadAdminInquiriesExcel,
  openAdminInquiryModal,
  submitAdminInquiryModal,
  syncInquiryToContact,
  executeAdminSyncConfirm,
  loadAdminChannelsData
});