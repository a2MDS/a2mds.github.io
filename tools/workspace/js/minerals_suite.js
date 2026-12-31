/**
 * js/minerals_suite.js
 * Responsible Minerals Workspace Controller (Supabase Standalone Edition)
 * - Direct Supabase PostgreSQL + Supabase Private Storage (minerals-files) + RLS
 * - Multi-Select Dropdowns unified across Projects, Vendors, All Smelters & Unique CIDs
 * - On-Demand Full Backup Inspection, Signed URL Download & Completed Audit Diff Engine
 */

window.MineralsSuite = (function () {
  'use strict';

  const STORAGE_BUCKET = 'minerals-files';
  const SUBMISSION_SELECT_COLS = 'id, company_id, project_id, company_name_template, company_name_master, template_version, scope_class, status, smelter_verification, quality_status, effective_date, reported_smelters_count, reported_cids, issue_details, file_name, storage_path, remarks, created_at, updated_at';

  const SLOT_ACTION_ICONS = window.WS_ACTION_ICONS;

  function getSb() {
    const sb = window.supabaseClient;
    if (!sb) throw new Error('Supabase client is not initialized.');
    return sb;
  }

  function getUserContext() {
    const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
    const isAdmin = typeof isWorkspaceAdmin === 'function' ? isWorkspaceAdmin(profile) : false;
    return {
      profile,
      isAdmin,
      companyId: trimVal(profile?.companyId || 'WS2601'),
      companyName: trimVal(profile?.company || 'a2MDS Consulting'),
      userName: trimVal(profile?.name || profile?.email || 'Admin')
    };
  }

  let state = {
    isDemoMode: false,
    demoBackupsByProject: {},
    projects: [],
    submissions: [],
    vendors: [],
    activeProjectId: null,
    activeProjectData: null, // { snapshot, backupsBySlotId, backupsLoaded }
    activeProjectSubTab: 'slots',
    activeSmeltersInnerTab: 'allSmelters',
    uploadTargetSlotId: null,
    activeModalSlot: null,
    allSmeltersFilterExceptConf: false,
    uniqueSmeltersFilterExceptConf: false,
    uniqueSmeltersFilterChangedOnly: false,
    initialized: false,

    projectsCurrentPage: 1,
    projectsPageSize: 50,
    filteredProjectsCount: 0,

    vendorsCurrentPage: 1,
    vendorsPageSize: 50,
    filteredVendorsCount: 0,

    filters: {
      projects: { name: '', template: new Set(), declScope: new Set(), creator: '', date: '', status: new Set(), statusChanged: '', remarks: '' },
      slots: { tmplName: '', masterName: '', version: '', scope: new Set(), minerals: new Set(), effDate: '', status: new Set(['Pending', 'Submitted']), verify: new Set(), quality: new Set(), remarks: '' },
      allSmelters: { supplier: new Set(), metal: '', cid: '', status: new Set(), cahra: new Set(), socs: new Set(), level: new Set(), facility: '', country: '' },
      uniqueSmelters: { metal: '', cid: '', status: new Set(), cahra: new Set(), socs: new Set(), level: new Set(), facility: '', country: '', supplier: new Set() },
      products: { supplier: new Set(), responderPartNum: '', responderPartName: '', requesterPartNum: '', requesterPartName: '', comments: '' },
      mines: { supplier: new Set(), metal: '', smelterName: '', mineName: '', mineId: '', status: new Set(), country: '', contactName: '', contactEmail: '', comments: '' },
      batterySc: { supplier: new Set(), eb1: new Set(), stage: new Set(), materials: '', facilityName: '', facilityId: '', status: new Set(), contactName: '', contactEmail: '', associatedSmelters: '', comments: '' },
      vendors: { name: '', code: '', status: new Set(['Active']), contact: '', remarks: '' }
    }
  };

  let isMrtUploading = false;
  let editingVendorId = null;
  let selectedMappingVendorName = '';
  let modalFilterExceptConf = false;
  let filterDebounceTimers = {};

  // ==========================================
  // 0. COMMON UI & DB HELPERS
  // ==========================================
  let toastHideTimer = null;
  function showToast(message, isError = false, durationMs = null) {
    let toast = document.getElementById('toastBox');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toastBox';
      toast.style.cssText = 'position:fixed; bottom:20px; right:20px; z-index:1000000; background:#1e293b; color:#fff; padding:10px 16px; border-radius:6px; box-shadow:0 4px 12px rgba(0,0,0,0.18); font-size:0.82rem; font-weight:500; display:flex; align-items:center; gap:8px; transition:opacity 0.25s, transform 0.25s; opacity:0; transform:translateY(10px); pointer-events:none;';
      document.body.appendChild(toast);
    }
    toast.style.borderLeft = isError ? '4px solid #ef4444' : '4px solid #16a34a';
    toast.innerHTML = `<span>${isError ? '⚠️' : '✓'}</span><span>${escapeHtml(message)}</span>`;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
    clearTimeout(toastHideTimer);
    const delay = durationMs ?? (isError ? 6500 : 4000);
    toastHideTimer = setTimeout(() => { toast.style.opacity = '0'; toast.style.transform = 'translateY(10px)'; }, delay);
  }

  function openConfirmModal(title, message, onConfirm, isDanger = false, onCancel = null) {
    let modal = document.getElementById('modalMineralsConfirm');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsConfirm';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:420px;">
          <div class="modal-header-row mb-2">
            <h3 class="modal-title-text" id="lblConfirmModalTitle">Confirm Action</h3>
            <button type="button" class="drawer-close" id="btnCloseModalConfirm">&times;</button>
          </div>
          <p id="lblConfirmModalMessage" class="text-body text-base mb-4" style="line-height:1.5; white-space:pre-line;"></p>
          <div class="modal-footer-row" style="margin-top:0;">
            <button type="button" class="btn-action-soft" id="btnCancelModalConfirm">Cancel</button>
            <button type="button" id="btnExecuteModalConfirm" class="btn-act btn-save-all">Confirm</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }
    document.getElementById('lblConfirmModalTitle').textContent = title;
    document.getElementById('lblConfirmModalMessage').textContent = message;
    const confirmBtn = document.getElementById('btnExecuteModalConfirm');
    const cancelBtn = document.getElementById('btnCancelModalConfirm');
    const closeBtn = document.getElementById('btnCloseModalConfirm');
    confirmBtn.className = isDanger ? 'btn-act' : 'btn-act btn-save-all';
    confirmBtn.style.backgroundColor = isDanger ? '#dc2626' : '';
    confirmBtn.style.color = '#fff';
    const handleCancel = () => { modal.style.display = 'none'; if (typeof onCancel === 'function') onCancel(); };
    confirmBtn.onclick = () => { modal.style.display = 'none'; if (typeof onConfirm === 'function') onConfirm(); };
    if (cancelBtn) cancelBtn.onclick = handleCancel;
    if (closeBtn) closeBtn.onclick = handleCancel;
    modal.style.display = 'flex';
  }

  function askConfirm(title, message, isDanger = false) {
    return new Promise(res => openConfirmModal(title, message, () => res(true), isDanger, () => res(false)));
  }

  function askSubmissionConflictAction({ fileName, uploadedCompany, existingLabel }) {
    return new Promise(resolve => {
      let modal = document.getElementById('modalMineralsUploadConflict');
      if (!modal) {
        modal = document.createElement('div');
        modal.id = 'modalMineralsUploadConflict';
        modal.className = 'modal-overlay';
        modal.innerHTML = `
          <div class="modal-card" style="max-width:460px; width:92%;" onclick="event.stopPropagation()">
            <div class="modal-header-row mb-3">
              <h3 class="modal-title-text">Existing Submission Found</h3>
              <button type="button" class="drawer-close" id="btnConflictClose">&times;</button>
            </div>
            <div class="bg-slate mb-3" style="border:1px solid var(--border-gray); border-radius:6px; padding:10px 12px; font-size:0.82rem; line-height:1.55;">
              <div class="flex-start gap-2 mb-1"><span class="text-muted" style="width:128px; flex-shrink:0;">Uploaded File</span><span class="font-mono text-main cell-ellipsis" id="lblConflictFileName"></span></div>
              <div class="flex-start gap-2 mb-1"><span class="text-muted" style="width:128px; flex-shrink:0;">Uploaded Company</span><span class="text-main cell-ellipsis" id="lblConflictUploadedComp"></span></div>
              <div class="flex-start gap-2"><span class="text-muted" style="width:128px; flex-shrink:0;">Existing Vendor</span><span class="text-main cell-ellipsis" id="lblConflictExistingVendor"></span></div>
            </div>
            <p class="text-sm text-muted mb-3" style="line-height:1.5;">An active submission already exists for this vendor. Choose how to proceed:</p>
            <div class="modal-footer-row" style="margin-top:0; gap:8px;">
              <button type="button" class="btn-action-soft" id="btnConflictCancel">Cancel</button>
              <button type="button" class="btn-action-soft" id="btnConflictAddNew">Add as New</button>
              <button type="button" class="btn-act btn-save-all" id="btnConflictArchive">Archive &amp; Replace</button>
            </div>
          </div>`;
        document.body.appendChild(modal);
      }

      const fnEl = modal.querySelector('#lblConflictFileName');
      const upEl = modal.querySelector('#lblConflictUploadedComp');
      const exEl = modal.querySelector('#lblConflictExistingVendor');
      if (fnEl) { fnEl.textContent = fileName || ''; fnEl.title = fileName || ''; }
      if (upEl) { upEl.textContent = uploadedCompany || ''; upEl.title = uploadedCompany || ''; }
      if (exEl) { exEl.textContent = existingLabel || ''; exEl.title = existingLabel || ''; }

      const finish = action => { modal.style.display = 'none'; resolve(action); };
      modal.onclick = e => { if (e.target.id === 'modalMineralsUploadConflict') finish('cancel'); };
      modal.querySelector('#btnConflictClose').onclick = () => finish('cancel');
      modal.querySelector('#btnConflictCancel').onclick = () => finish('cancel');
      modal.querySelector('#btnConflictAddNew').onclick = () => finish('new');
      modal.querySelector('#btnConflictArchive').onclick = () => finish('archive');
      modal.style.display = 'flex';
    });
  }

  function normalizeCompanyNameForMatch(name) {
    const s = trimVal(name).toLowerCase();
    if (!s) return '';
    return s
      .replace(/\(주\)|주식회사|유한회사|㈜/g, ' ')
      .replace(/\b(co\.?\s*,?\s*ltd\.?|ltd\.?|limited|inc\.?|incorporated|corp\.?|corporation|llc|llp|gmbh|ag|s\.a\.|s\.r\.l\.|b\.v\.|n\.v\.|k\.k\.|plc|pte\.?\s*ltd\.?|sdn\.?\s*bhd\.?)\b/gi, ' ')
      .replace(/[^a-z0-9가-힣\u4e00-\u9fff\u3040-\u30ff]+/g, ' ')
      .trim();
  }

  function scoreCompanyNameMatch(a, b) {
    const na = normalizeCompanyNameForMatch(a);
    const nb = normalizeCompanyNameForMatch(b);
    if (!na || !nb) return { level: 'none', score: 0 };
    const ca = na.replace(/\s+/g, '');
    const cb = nb.replace(/\s+/g, '');
    if (ca === cb) return { level: 'exact', score: 1 };
    if (ca.length >= 3 && cb.length >= 3 && (ca.includes(cb) || cb.includes(ca))) {
      const ratio = Math.min(ca.length, cb.length) / Math.max(ca.length, cb.length);
      return { level: 'similar', score: 0.75 + ratio * 0.2 };
    }
    if (ca.length >= 3 && cb.length >= 3) {
      const bigrams = str => {
        const m = new Map();
        for (let i = 0; i < str.length - 1; i++) {
          const bg = str.slice(i, i + 2);
          m.set(bg, (m.get(bg) || 0) + 1);
        }
        return m;
      };
      const ma = bigrams(ca), mb = bigrams(cb);
      let inter = 0;
      ma.forEach((cnt, bg) => { if (mb.has(bg)) inter += Math.min(cnt, mb.get(bg)); });
      const dice = (2 * inter) / ((ca.length - 1) + (cb.length - 1));
      if (dice >= 0.72) return { level: 'similar', score: dice };
    }
    return { level: 'none', score: 0 };
  }

  function findBestCompanyMatch(targetName, candidates, getNameFn) {
    let best = null;
    for (const item of candidates) {
      const candName = getNameFn(item);
      const res = scoreCompanyNameMatch(targetName, candName);
      if (res.level === 'none') continue;
      if (!best || (res.level === 'exact' && best.level !== 'exact') || (res.level === best.level && res.score > best.score)) {
        best = { item, name: candName, level: res.level, score: res.score };
      }
    }
    return best;
  }

  const formatDbDateOnly = isoStr => (isoStr ? formatKstTimestampDetailed(isoStr).slice(0, 10) : '');
  const formatDbDateTime = isoStr => (isoStr ? formatKstTimestampDetailed(isoStr).slice(0, 16) : '');
  const updateSyncBadge = text => { const el = document.getElementById('mineralsSyncTimestamp'); if (el) el.textContent = text; };

  const checkMultiMatch = (val, selectedSet) => WsDropdown.matches(val, selectedSet);

  async function allocateEntityIds(prefix, count = 1) {
    const { data, error } = await getSb().rpc('next_ws_entity_ids', { p_prefix: prefix, p_count: count });
    if (error || !Array.isArray(data) || data.length < count) throw new Error(error?.message || `Failed to generate ${prefix} ID.`);
    return data;
  }

  // ==========================================
  // 1. DB ROW <-> UI OBJECT ADAPTERS
  // ==========================================
  function mapProjectRow(row) {
    return {
      'Project ID': row.id,
      'Company ID': row.company_id || '',
      'Project Name': row.project_name || '',
      'Scope': row.scope || 'CMRT',
      'Declaration Scope': row.declaration_scope || 'Company',
      'Status': row.status || 'In Progress',
      'Created By': row.created_by || '',
      'Created At': formatDbDateOnly(row.created_at),
      'Created At Full': formatDbDateTime(row.created_at),
      'Status Changed': formatDbDateOnly(row.status_changed_at),
      'Status Changed Full': formatDbDateTime(row.status_changed_at),
      'Status History': Array.isArray(row.status_history) ? row.status_history : [],
      'Remarks': row.remarks || ''
    };
  }

  function mapSubmissionRow(row, projectName = '') {
    const cidsArr = Array.isArray(row.reported_cids)
      ? row.reported_cids
      : (typeof row.reported_cids === 'string' && row.reported_cids.trim() ? row.reported_cids.split(',').map(c => c.trim()).filter(Boolean) : []);
    return {
      'Slot ID': row.id,
      'Company ID': row.company_id || '',
      'Project ID': row.project_id || '',
      'Project Name': projectName,
      'Company Name (Template)': row.company_name_template || '',
      'Company Name (Master)': row.company_name_master || '',
      'Template Version': row.template_version || '',
      'Scope Class': row.scope_class || '',
      'Status': row.status || 'Pending',
      'Smelter Verification': row.smelter_verification || '',
      'Quality Status': row.quality_status || '',
      'Effective Date': row.effective_date || '',
      'Reported Smelters Count': Number(row.reported_smelters_count) || cidsArr.length,
      'Reported CIDs': cidsArr,
      'Issue Details': Array.isArray(row.issue_details) ? row.issue_details : [],
      'File Name': row.file_name || '',
      'Storage Path': row.storage_path || '',
      'Remarks': row.remarks || '',
      'Created At': row.created_at || '',
      'Updated At': row.updated_at || ''
    };
  }

  function mapVendorRow(row) {
    const c = Array.isArray(row.contacts) ? row.contacts : [];
    return {
      'Vendor ID': row.id,
      'Company ID': row.company_id || '',
      'Vendor Name (Master)': row.vendor_name || '',
      'Master Vendor Name': row.vendor_name || '',
      'Vendor Code (Internal)': row.vendor_code || '',
      'Internal Code': row.vendor_code || '',
      'Status': row.status || 'Active',
      'Contact 1 Name': c[0]?.name || '', 'Contact 1 Email': c[0]?.email || '',
      'Contact 2 Name': c[1]?.name || '', 'Contact 2 Email': c[1]?.email || '',
      'Contact 3 Name': c[2]?.name || '', 'Contact 3 Email': c[2]?.email || '',
      'Contact 4 Name': c[3]?.name || '', 'Contact 4 Email': c[3]?.email || '',
      'Remarks': row.remarks || ''
    };
  }

  function guardDemoWrite(customMsg = '') {
    if (!state.isDemoMode) return false;
    showToast(customMsg || 'Read-only demo mode. Contact us to enable full Minerals access.', true);
    return true;
  }

  function buildDemoDeclarationBackup({ companyName, scope, effectiveDate, contactName, contactEmail, authorizerName, authorizerEmail, policyAns = 'Yes', policyUrl = 'https://example.com/responsible-minerals-policy', responseRate = '100%', checkerD2 = 0, minerals = ['Gold', 'Tin', 'Tantalum', 'Tungsten'] }) {
    const q1Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q2Rows = minerals.map(m => ['', '', m, 'Yes', '', '', '']);
    const q5Rows = minerals.map(m => ['', '', m, responseRate, '', '', '']);
    return {
      declaration: [
        ['Company Name (*):', companyName],
        ['Declaration Scope or Class (*):', scope],
        ['Contact Name (*):', contactName],
        ['Email - Contact (*):', contactEmail],
        ['Authorizer (*):', authorizerName],
        ['Email - Authorizer (*):', authorizerEmail],
        ['Effective Date (*):', effectiveDate],
        ['1. Is any 3TG intentionally added or used in the product or in the production process? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q1Rows,
        ['2. Does any 3TG remain in the product? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q2Rows,
        ['5. What percentage of relevant suppliers have provided a response to your supply chain survey? (*)', '', '', 'Answer', '', '', 'Comments'],
        ...q5Rows,
        ['Answer the following questions at a company level'],
        ['A. Have you established a responsible minerals sourcing policy? (*)', '', '', policyAns, '', '', ''],
        ['B. Is your responsible minerals sourcing policy publicly available on your website? (*)', '', '', policyAns === 'Yes' ? 'Yes' : 'No', '', '', policyUrl]
      ],
      checker: { d2: checkerD2 },
      uploadedAt: new Date().toISOString()
    };
  }

  function loadDemoDataset() {
    const today = getKstDateOnly();
    const demoProjects = [
      {
        'Project ID': 'PRJ-DEMO-01',
        'Company ID': 'DEMO',
        'Project Name': '2026 CMRT Annual Survey (Sample)',
        'Scope': 'CMRT',
        'Declaration Scope': 'Company',
        'Status': 'In Progress',
        'Created By': 'Demo Manager',
        'Created At': today,
        'Created At Full': `${today} 09:00`,
        'Status Changed': today,
        'Status Changed Full': `${today} 09:00`,
        'Status History': [{ at: new Date().toISOString(), from: 'New', to: 'In Progress', by: 'Demo Manager' }],
        'Remarks': 'Sample CMRT project — click project name to explore verification workflow'
      },
      {
        'Project ID': 'PRJ-DEMO-02',
        'Company ID': 'DEMO',
        'Project Name': '2026 EMRT Cobalt & Mica Review (Sample)',
        'Scope': 'EMRT',
        'Declaration Scope': 'Product',
        'Status': 'Completed',
        'Created By': 'Demo Manager',
        'Created At': today,
        'Created At Full': `${today} 09:00`,
        'Status Changed': today,
        'Status Changed Full': `${today} 11:30`,
        'Status History': [{ at: new Date().toISOString(), from: 'In Progress', to: 'Completed', by: 'Demo Manager' }],
        'Remarks': 'Completed sample project with audit snapshot lock'
      }
    ];

    const demoVendors = [
      { 'Vendor ID': 'VND-DEMO-01', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Hansung Precision Co., Ltd.', 'Master Vendor Name': 'Hansung Precision Co., Ltd.', 'Vendor Code (Internal)': 'V-1001', 'Internal Code': 'V-1001', 'Status': 'Active', 'Contact 1 Name': 'Kim Minsoo', 'Contact 1 Email': 'ms.kim@hansung-sample.com', 'Remarks': 'Tier-2 Press & Stamping' },
      { 'Vendor ID': 'VND-DEMO-02', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Daehan Metal Tech Co., Ltd.', 'Master Vendor Name': 'Daehan Metal Tech Co., Ltd.', 'Vendor Code (Internal)': 'V-1002', 'Internal Code': 'V-1002', 'Status': 'Active', 'Contact 1 Name': 'Lee Jiwon', 'Contact 1 Email': 'jw.lee@daehan-sample.com', 'Remarks': 'Die Casting' },
      { 'Vendor ID': 'VND-DEMO-03', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Global Micro Parts Ltd.', 'Master Vendor Name': 'Global Micro Parts Ltd.', 'Vendor Code (Internal)': 'V-1003', 'Internal Code': 'V-1003', 'Status': 'Active', 'Contact 1 Name': 'Sarah Chen', 'Contact 1 Email': 'schen@globalmicro-sample.com', 'Remarks': 'PCB & Connectors' },
      { 'Vendor ID': 'VND-DEMO-04', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Seojin Electronics Co., Ltd.', 'Master Vendor Name': 'Seojin Electronics Co., Ltd.', 'Vendor Code (Internal)': 'V-1004', 'Internal Code': 'V-1004', 'Status': 'Active', 'Contact 1 Name': 'Park Hyunwoo', 'Contact 1 Email': 'hw.park@seojin-sample.com', 'Remarks': 'Sensor Assembly' },
      { 'Vendor ID': 'VND-DEMO-05', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Pacific Alloy Corp.', 'Master Vendor Name': 'Pacific Alloy Corp.', 'Vendor Code (Internal)': 'V-1005', 'Internal Code': 'V-1005', 'Status': 'Active', 'Contact 1 Name': 'Alex Rivera', 'Contact 1 Email': 'arivera@pacificalloy-sample.com', 'Remarks': 'Raw Material Alloy' },
      { 'Vendor ID': 'VND-DEMO-06', 'Company ID': 'DEMO', 'Vendor Name (Master)': 'Koryo Fastener Inc.', 'Master Vendor Name': 'Koryo Fastener Inc.', 'Vendor Code (Internal)': 'V-1006', 'Internal Code': 'V-1006', 'Status': 'Active', 'Contact 1 Name': 'Choi Yuna', 'Contact 1 Email': 'yn.choi@koryo-sample.com', 'Remarks': 'Pending submission' }
    ];

    const demoSubmissions = [
      {
        'Slot ID': 'SUB-DEMO-01', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID001070', 'CID001105'],
        'Issue Details': [], 'File Name': 'Hansung_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Verified clean submission',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-02', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': 'Daehan Metal Tech', 'Company Name (Master)': 'Daehan Metal Tech Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant or Active', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID002779', 'CID003582'],
        'Issue Details': [], 'File Name': 'Daehan_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Contains 1 Active smelter',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-03', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': 'Global Micro Parts Ltd.', 'Company Name (Master)': 'Global Micro Parts Ltd.',
        'Template Version': 'CMRT v6.31', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Attention Required', 'Effective Date': '2025-01-15',
        'Reported Smelters Count': 3, 'Reported CIDs': ['CID000401', 'CID002920', 'Smelter not listed'],
        'Issue Details': ['Smelter not listed in RMI'], 'File Name': 'GlobalMicro_CMRT_6.31_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Revision requested (Outdated & NL smelter)',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-04', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': 'Seojin Electronics Co., Ltd.', 'Company Name (Master)': 'Seojin Electronics Co., Ltd.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID001070', 'CID001105'],
        'Issue Details': [], 'File Name': 'Seojin_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': '',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-05', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': 'Pacific Alloy Corp.', 'Company Name (Master)': 'Pacific Alloy Corp.',
        'Template Version': 'CMRT v6.4', 'Scope Class': 'Company', 'Status': 'Submitted',
        'Smelter Verification': 'Attention Required', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID000401', 'Smelter not yet identified'],
        'Issue Details': ['Unidentified smelter reported'], 'File Name': 'PacificAlloy_CMRT_6.4_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Follow-up on [NYI] smelter',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-06', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-01', 'Project Name': demoProjects[0]['Project Name'],
        'Company Name (Template)': '', 'Company Name (Master)': 'Koryo Fastener Inc.',
        'Template Version': '', 'Scope Class': '', 'Status': 'Pending',
        'Smelter Verification': '', 'Quality Status': '', 'Effective Date': '',
        'Reported Smelters Count': 0, 'Reported CIDs': [],
        'Issue Details': [], 'File Name': '', 'Storage Path': '', 'Remarks': '1st reminder sent',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      },
      {
        'Slot ID': 'SUB-DEMO-07', 'Company ID': 'DEMO', 'Project ID': 'PRJ-DEMO-02', 'Project Name': demoProjects[1]['Project Name'],
        'Company Name (Template)': 'Hansung Precision Co., Ltd.', 'Company Name (Master)': 'Hansung Precision Co., Ltd.',
        'Template Version': 'EMRT v2.0', 'Scope Class': 'Product', 'Status': 'Submitted',
        'Smelter Verification': 'All Conformant', 'Quality Status': 'Acceptable', 'Effective Date': today,
        'Reported Smelters Count': 2, 'Reported CIDs': ['CID003210', 'CID003215'],
        'Issue Details': [], 'File Name': 'Hansung_EMRT_2.0_Sample.xlsx', 'Storage Path': '', 'Remarks': 'Audit snapshot locked',
        'Created At': new Date().toISOString(), 'Updated At': new Date().toISOString()
      }
    ];

    state.demoBackupsByProject = {
      'PRJ-DEMO-01': {
        'SUB-DEMO-01': buildDemoDeclarationBackup({ companyName: 'Hansung Precision Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com', authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com', minerals: ['Tin', 'Gold'] }),
        'SUB-DEMO-02': buildDemoDeclarationBackup({ companyName: 'Daehan Metal Tech', scope: 'Company', effectiveDate: today, contactName: 'Lee Jiwon', contactEmail: 'jw.lee@daehan-sample.com', authorizerName: 'Kang Dongmin', authorizerEmail: 'dm.kang@daehan-sample.com', minerals: ['Tin', 'Tungsten'] }),
        'SUB-DEMO-03': buildDemoDeclarationBackup({ companyName: 'Global Micro Parts Ltd.', scope: 'Company', effectiveDate: '2025-01-15', contactName: 'Sarah Chen', contactEmail: 'schen@globalmicro-sample.com', authorizerName: 'David Lin', authorizerEmail: 'dlin@globalmicro-sample.com', policyAns: 'No', policyUrl: '', responseRate: '75%', checkerD2: 2, minerals: ['Gold', 'Tantalum', 'Tin'] }),
        'SUB-DEMO-04': buildDemoDeclarationBackup({ companyName: 'Seojin Electronics Co., Ltd.', scope: 'Company', effectiveDate: today, contactName: 'Park Hyunwoo', contactEmail: 'hw.park@seojin-sample.com', authorizerName: 'Yoon Seojun', authorizerEmail: 'sj.yoon@seojin-sample.com', minerals: ['Gold', 'Tin'] }),
        'SUB-DEMO-05': buildDemoDeclarationBackup({ companyName: 'Pacific Alloy Corp.', scope: 'Company', effectiveDate: today, contactName: 'Alex Rivera', contactEmail: 'arivera@pacificalloy-sample.com', authorizerName: 'Maria Gomez', authorizerEmail: 'mgomez@pacificalloy-sample.com', minerals: ['Tungsten', 'Tin'] })
      },
      'PRJ-DEMO-02': {
        'SUB-DEMO-07': buildDemoDeclarationBackup({ companyName: 'Hansung Precision Co., Ltd.', scope: 'Product', effectiveDate: today, contactName: 'Kim Minsoo', contactEmail: 'ms.kim@hansung-sample.com', authorizerName: 'Jung Taeho', authorizerEmail: 'th.jung@hansung-sample.com', minerals: ['Cobalt', 'Natural Mica'] })
      }
    };

    state.projects = demoProjects;
    state.submissions = demoSubmissions;
    state.vendors = demoVendors;
  }

  function applyDemoModeUI() {
    const banner = document.getElementById('mineralsDemoBanner');
    const textEl = document.getElementById('mineralsDemoBannerText');
    const settingsBtn = document.getElementById('btnMineralsTabSettings');

    if (banner) banner.style.display = state.isDemoMode ? 'block' : 'none';
    if (settingsBtn) settingsBtn.style.display = state.isDemoMode ? 'none' : 'inline-flex';

    if (state.isDemoMode && textEl) {
      const profile = typeof getStoredUserProfile === 'function' ? getStoredUserProfile() : null;
      const exp = trimVal(profile?.expiresAt);
      const isExpired = Boolean(exp && exp < getKstDateOnly());
      textEl.textContent = isExpired
        ? `Subscription expired on ${exp}. Free modules remain active; contact us to renew Minerals access.`
        : 'Read-only sample preview. Upgrade to upload and manage your CMRT/EMRT/AMRT data.';
    }
  }

  // ==========================================
  // 2. INITIALIZATION & SUPABASE LOAD
  // ==========================================
  async function init() {
    state.isDemoMode = false;
    applyDemoModeUI();
    setupDropZoneEvents();
    const tasks = [fetchInitialSupabaseData()];
    if (typeof fetchMineralsRiskConfigs === 'function') tasks.push(fetchMineralsRiskConfigs());
    await Promise.all(tasks);
    state.initialized = true;
  }

  async function initDemo() {
    state.isDemoMode = true;
    applyDemoModeUI();
    loadDemoDataset();
    updateSyncBadge('Sample Demo Mode');
    renderProjectsDirectory();
    renderVendorMasterTable();
    state.initialized = true;
  }

  async function fetchInitialSupabaseData() {
    updateSyncBadge('Syncing...');
    const sb = getSb();
    const { companyId } = getUserContext();

    try {
      const [projRes, subSummaryRes, vndRes] = await Promise.all([
        sb.from('ws_minerals_projects')
          .select('id, company_id, project_name, scope, declaration_scope, status, created_by, status_changed_at, status_history, remarks, created_at, updated_at')
          .eq('company_id', companyId).neq('status', 'Deleted').order('created_at', { ascending: false }),
        sb.from('ws_minerals_submissions')
          .select('id, company_id, project_id, status')
          .eq('company_id', companyId).neq('status', 'Deleted'),
        sb.from('ws_minerals_vendors')
          .select('*').eq('company_id', companyId).neq('status', 'Deleted').order('vendor_name', { ascending: true })
      ]);
      if (projRes.error) throw projRes.error;
      if (subSummaryRes.error) throw subSummaryRes.error;
      if (vndRes.error) throw vndRes.error;

      state.projects = (projRes.data || []).map(mapProjectRow);
      const activeMap = new Map(state.projects.map(p => [p['Project ID'], p['Project Name']]));
      state.submissions = (subSummaryRes.data || [])
        .filter(s => activeMap.has(s.project_id))
        .map(s => mapSubmissionRow(s, activeMap.get(s.project_id)));
      state.vendors = (vndRes.data || []).map(mapVendorRow);

      updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
      renderProjectsDirectory();
      renderVendorMasterTable();
    } catch (err) {
      console.error('[MineralsSuite] Supabase Load Error:', err);
      updateSyncBadge('Sync Error');
      showToast(`[Sync Error] ${err.message}`, true);
    }
  }

  // ==========================================
  // 3. NAVIGATION & PROJECT WORKSPACE
  // ==========================================
  function switchSubTab(tabKey, btnElem) {
    document.querySelectorAll('#viewMinerals > .smelter-sub-tabs-wrapper .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#viewMinerals > .smelter-sub-pane').forEach(p => p.classList.remove('active'));
    if (btnElem) btnElem.classList.add('active');
    if (tabKey === 'workspace') document.getElementById('mineralsSubPaneWorkspace')?.classList.add('active');
    else if (tabKey === 'vendors') { document.getElementById('mineralsSubPaneVendors')?.classList.add('active'); renderVendorMasterTable(); }
    else if (tabKey === 'settings') {
      document.getElementById('mineralsSubPaneSettings')?.classList.add('active');
      if (typeof updateCahraModalUI === 'function') updateCahraModalUI();
      if (typeof updateMergedSocsSet === 'function') updateMergedSocsSet();
      if (typeof renderCurrentSettingsTable === 'function') renderCurrentSettingsTable();
    }
  }

  async function ensureProjectBackupsLoaded() {
    if (!state.activeProjectId) return;
    if (!state.activeProjectData) state.activeProjectData = { snapshot: null, backupsBySlotId: {}, backupsLoaded: false, backupsLoadingPromise: null };
    if (state.activeProjectData.backupsLoaded) return;
    if (state.activeProjectData.backupsLoadingPromise) return state.activeProjectData.backupsLoadingPromise;

    const projectId = state.activeProjectId;
    const loadPromise = (async () => {
      updateSyncBadge('Loading Sheet Data...');
      try {
        const { data, error } = await getSb()
          .from('ws_minerals_submissions')
          .select('id, full_backup')
          .eq('project_id', projectId)
          .in('status', ['Submitted', 'Archived']);
        if (error) throw error;
        if (state.activeProjectId !== projectId) return;

        const map = state.activeProjectData.backupsBySlotId || {};
        (data || []).forEach(r => { if (r.full_backup) map[r.id] = r.full_backup; });
        state.activeProjectData.backupsBySlotId = map;
        state.activeProjectData.backupsLoaded = true;
        invalidateSmelterAggregationCache();
        updateProjectSubTabBadges();
        if (state.activeProjectSubTab === 'slots') renderSlotsTable();
        updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
      } catch (err) {
        console.error('[MineralsSuite] Backup batch load error:', err);
        updateSyncBadge('Sync Error');
        showToast(`[Load Error] ${err.message}`, true);
      } finally {
        if (state.activeProjectId === projectId && state.activeProjectData) {
          state.activeProjectData.backupsLoadingPromise = null;
        }
      }
    })();

    state.activeProjectData.backupsLoadingPromise = loadPromise;
    return loadPromise;
  }

  function renderActiveProjectTab() {
    if (state.activeProjectSubTab === 'slots') renderSlotsTable();
    else if (state.activeProjectSubTab === 'smelters') {
      if (state.activeSmeltersInnerTab === 'uniqueSmelters') renderUniqueSmeltersTable();
      else renderAllSmeltersTable();
    } else if (state.activeProjectSubTab === 'products') renderProductsTable();
    else if (state.activeProjectSubTab === 'mines') renderMinesTable();
    else if (state.activeProjectSubTab === 'batterySc') renderBatteryScTable();
  }

  function switchSmeltersInnerTab(innerKey, btnElem) {
    state.activeSmeltersInnerTab = innerKey;
    document.querySelectorAll('#projPaneSmelters > .smelter-sub-tabs-wrapper .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#projPaneSmelters > .smelter-sub-pane').forEach(p => p.classList.remove('active'));
    if (btnElem) btnElem.classList.add('active');

    if (innerKey === 'uniqueSmelters') {
      document.getElementById('projPaneUniqueSmelters')?.classList.add('active');
      renderUniqueSmeltersTable();
    } else {
      document.getElementById('projPaneAllSmelters')?.classList.add('active');
      renderAllSmeltersTable();
    }
  }

  async function switchProjectSubTab(subTabKey, btnElem) {
    if (btnElem?.classList.contains('is-inactive') || btnElem?.getAttribute('aria-disabled') === 'true') return;
    state.activeProjectSubTab = subTabKey;
    document.querySelectorAll('#mineralsProjectDetailView > .smelter-sub-tabs-wrapper .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#mineralsProjectDetailView > .smelter-sub-pane').forEach(p => p.classList.remove('active'));
    if (btnElem) btnElem.classList.add('active');

    if (subTabKey === 'slots') {
      document.getElementById('projPaneSlots')?.classList.add('active');
      renderSlotsTable();
    } else if (subTabKey === 'smelters') {
      document.getElementById('projPaneSmelters')?.classList.add('active');
      const innerBtn = document.getElementById(state.activeSmeltersInnerTab === 'uniqueSmelters' ? 'btnSmelterInnerUnique' : 'btnSmelterInnerAll');
      switchSmeltersInnerTab(state.activeSmeltersInnerTab, innerBtn);
    } else if (subTabKey === 'products' || subTabKey === 'mines' || subTabKey === 'batterySc') {
      const paneMap = { products: 'projPaneProducts', mines: 'projPaneMines', batterySc: 'projPaneBatterySc' };
      const bodyMap = { products: 'mineralsProductsTableBody', mines: 'mineralsMinesTableBody', batterySc: 'mineralsBatteryScTableBody' };
      const colSpanMap = { products: 6, mines: 10, batterySc: 11 };
      document.getElementById(paneMap[subTabKey])?.classList.add('active');

      if (!state.activeProjectData?.backupsLoaded) {
        const tbody = document.getElementById(bodyMap[subTabKey]);
        if (tbody) tbody.innerHTML = `<tr><td colspan="${colSpanMap[subTabKey]}" class="empty-state-row text-info text-sm">⏳ Loading submission sheet data...</td></tr>`;
        await ensureProjectBackupsLoaded();
      }
      if (state.activeProjectSubTab === subTabKey) renderActiveProjectTab();
    }
  }

  function goToProjectsDirectory() {
    document.getElementById('mineralsProjectDetailView').style.display = 'none';
    document.getElementById('mineralsProjectsListView').style.display = 'block';
    state.activeProjectId = null;
    state.activeProjectData = null;
    renderProjectsDirectory();
  }

  async function openProjectWorkspace(projectId) {
    state.activeProjectId = projectId;
    state.activeProjectData = { snapshot: null, backupsBySlotId: {}, backupsLoaded: false };
    state.activeSmeltersInnerTab = 'allSmelters';
    state.uniqueSmeltersFilterChangedOnly = false;

    const project = state.projects.find(p => p['Project ID'] === projectId);
    if (!project) return;

    document.getElementById('mineralsProjectsListView').style.display = 'none';
    document.getElementById('mineralsProjectDetailView').style.display = 'flex';
    const titleEl = document.getElementById('mineralsActiveProjectTitleDisplay');
    if (titleEl) titleEl.textContent = project['Project Name'];

    applyProjectLockState(project);
    updateProjectSubTabBadges();
    switchProjectSubTab('slots', document.getElementById('btnProjTabSlots'));

    if (state.isDemoMode) {
      state.activeProjectData.backupsBySlotId = { ...(state.demoBackupsByProject[projectId] || {}) };
      state.activeProjectData.backupsLoaded = true;
      invalidateSmelterAggregationCache();
      renderSlotsTable();
      updateProjectSubTabBadges();
      updateSyncBadge('Sample Demo Mode');
      return;
    }

    updateSyncBadge('Loading Project...');

    try {
      const sb = getSb();
      const { data: rows, error } = await sb
        .from('ws_minerals_submissions')
        .select(SUBMISSION_SELECT_COLS)
        .eq('project_id', projectId).neq('status', 'Deleted').order('created_at', { ascending: true });
      if (error) throw error;

      const mappedSlots = (rows || []).map(r => mapSubmissionRow(r, project['Project Name']));
      state.submissions = [...state.submissions.filter(s => s['Project ID'] !== projectId), ...mappedSlots];

      if (project['Status'] === 'Completed') {
        const { data: projSnap, error: snapErr } = await sb.from('ws_minerals_projects').select('snapshot').eq('id', projectId).single();
        if (!snapErr && projSnap?.snapshot) {
          state.activeProjectData.snapshot = projSnap.snapshot;
        }
      }

      invalidateSmelterAggregationCache();
      renderSlotsTable();
      if (!mappedSlots.some(s => s['Status'] === 'Submitted' || s['Status'] === 'Archived')) {
        state.activeProjectData.backupsLoaded = true;
        updateProjectSubTabBadges();
        updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
      } else {
        updateProjectSubTabBadges();
        updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
        ensureProjectBackupsLoaded();
      }
    } catch (err) {
      console.error('[MineralsSuite] Project Detail Load Error:', err);
      updateSyncBadge('Sync Error');
      showToast(`[Load Error] ${err.message}`, true);
    }
  }

  function applyProjectLockState(project) {
    const isCompleted = project['Status'] === 'Completed';
    const dropZone = document.getElementById('mineralsDropZone');
    const addBtn = document.querySelector("button[onclick*='openAddSlotModal']");
    if (addBtn) addBtn.style.display = (isCompleted || state.isDemoMode) ? 'none' : 'inline-flex';
    if (!dropZone) return;

    if (state.isDemoMode) {
      dropZone.style.display = 'none';
      return;
    }
    dropZone.style.display = '';

    if (isCompleted) {
      Object.assign(dropZone.style, { pointerEvents: 'none', cursor: 'default', borderStyle: 'solid', borderColor: '#cbd5e1', backgroundColor: '#f8fafc' });
      dropZone.innerHTML = `
        <div class="gadsl-upload-icon-wrap" style="background:#fff; border-color:#cbd5e1;"><span>🔒</span></div>
        <div class="gadsl-upload-content">
          <h4 class="gadsl-upload-title text-main">Audit Snapshot Locked</h4>
          <p class="gadsl-upload-subtitle text-body" style="margin-top:2px;">- The current view is fixed to the snapshot captured at the time of completion.<br>- Smelter verification information may differ from the current database records.</p>
        </div>`;
    } else {
      Object.assign(dropZone.style, { pointerEvents: 'auto', cursor: 'pointer', borderStyle: 'dashed', borderColor: '', backgroundColor: '' });
      dropZone.innerHTML = `
        <div class="gadsl-upload-icon-wrap"><span>📥</span></div>
        <div class="gadsl-upload-content">
          <h4 class="gadsl-upload-title" id="mineralsDropZoneTitle">Drop Official ${escapeHtml(project['Scope'] || 'RMI')} Excel Files Here (.xlsx)</h4>
          <p class="gadsl-upload-subtitle">Auto-identifies Company Name, Version &amp; Scope, Extracts template data, Evaluates Conformance</p>
        </div>
        <input type="file" id="mineralsFileInput" accept=".xlsx, .xls" multiple style="display:none;" onchange="MineralsSuite.handleFileInputChange(event)">`;
    }
  }

  // ==========================================
  // 4. PROJECTS DIRECTORY
  // ==========================================
  function onProjectFilterChange(field, val) {
    state.filters.projects[field] = val.trim();
    state.projectsCurrentPage = 1;
    clearTimeout(filterDebounceTimers.projects);
    filterDebounceTimers.projects = setTimeout(renderProjectsDirectory, 120);
  }

  function resetProjectFilters() {
    state.filters.projects = { name: '', template: new Set(), declScope: new Set(), creator: '', date: '', status: new Set(), statusChanged: '', remarks: '' };
    state.projectsCurrentPage = 1;
    document.querySelectorAll('#mineralsProjectsFilterRow input').forEach(inp => { inp.value = ''; });
    ['template', 'declScope', 'status'].forEach(k => WsDropdown.syncLabel(`projMsText_${k}`, state.filters.projects[k], `projChkAll_${k}`));
    renderProjectsDirectory();
  }

  function goToProjectsPage(page) {
    const totalPages = Math.max(1, Math.ceil(state.filteredProjectsCount / state.projectsPageSize));
    if (page < 1 || page > totalPages) return;
    state.projectsCurrentPage = page;
    renderProjectsDirectory();
  }

  function changeProjectsPageSize(newSize) {
    state.projectsPageSize = parseInt(newSize, 10) || 50;
    state.projectsCurrentPage = 1;
    renderProjectsDirectory();
  }

  function renderProjectsDirectory() {
    const tbody = document.getElementById('mineralsProjectsTableBody');
    if (!tbody) return;
    bindProjectDirectoryInlineEvents(tbody);

    const f = state.filters.projects;
    const matched = state.projects.filter(proj => {
      if (trimVal(proj['Status']) === 'Deleted') return false;
      const pName = proj['Project Name'] || '';
      const pCreator = proj['Created By'] || '';
      const pDate = (proj['Created At'] || '').slice(0, 10);
      const pStatusChanged = (proj['Status Changed'] || '').slice(0, 10) || '-';
      const pRemarks = proj['Remarks'] || '';

      if (f.name && !pName.toLowerCase().includes(f.name.toLowerCase())) return false;
      if (!checkMultiMatch(proj['Scope'], f.template)) return false;
      if (!checkMultiMatch(proj['Declaration Scope'], f.declScope)) return false;
      if (f.creator && !pCreator.toLowerCase().includes(f.creator.toLowerCase())) return false;
      if (f.date && !pDate.toLowerCase().includes(f.date.toLowerCase())) return false;
      if (!checkMultiMatch(proj['Status'], f.status)) return false;
      if (f.statusChanged && !pStatusChanged.toLowerCase().includes(f.statusChanged.toLowerCase())) return false;
      if (f.remarks && !pRemarks.toLowerCase().includes(f.remarks.toLowerCase())) return false;
      return true;
    });

    state.filteredProjectsCount = matched.length;
    const totalPages = Math.max(1, Math.ceil(matched.length / state.projectsPageSize));
    state.projectsCurrentPage = Math.max(1, Math.min(state.projectsCurrentPage, totalPages));
    const startIdx = (state.projectsCurrentPage - 1) * state.projectsPageSize;
    const paged = matched.slice(startIdx, startIdx + state.projectsPageSize);

    const scopeClsMap = { CMRT: 'text-info', EMRT: 'text-warning' };
    const statusClsMap = { Completed: 'text-primary', 'In Progress': 'text-body' };

    const slotCountsByProj = new Map();
    for (let i = 0; i < state.submissions.length; i++) {
      const s = state.submissions[i];
      if (s['Status'] === 'Deleted' || s['Status'] === 'Archived') continue;
      const pidKey = s['Project ID'];
      let c = slotCountsByProj.get(pidKey);
      if (!c) { c = { total: 0, submitted: 0 }; slotCountsByProj.set(pidKey, c); }
      c.total++;
      if (s['Status'] === 'Submitted') c.submitted++;
    }

    tbody.innerHTML = paged.map(proj => {
      const pId = proj['Project ID'], pName = proj['Project Name'] || '';
      const rawTemplate = cleanVal(proj['Scope']);
      const rawDeclScope = cleanVal(proj['Declaration Scope']) || 'Company';
      const rawStatus = cleanVal(proj['Status']);
      const isCompleted = rawStatus === 'Completed';
      const counts = slotCountsByProj.get(pId) || { total: 0, submitted: 0 };
      const submitted = counts.submitted, total = counts.total;

      let progressHtml = `<span class="font-mono text-muted">0/${total} (0%)</span>`;
      if (total > 0 && submitted > 0) {
        const pct = Math.round((submitted / total) * 100);
        progressHtml = `<div class="flex-center gap-2"><div style="width:70px; height:6px; background:#e2e8f0; border-radius:3px; overflow:hidden;"><div style="width:${pct}%; height:100%; background:var(--primary-green);"></div></div><span class="font-mono text-body">${submitted}/${total} (${pct}%)</span></div>`;
      }

      const templateHtml = rawTemplate ? `<span class="font-mono ${scopeClsMap[rawTemplate] || 'text-muted'}" ${rawTemplate === 'AMRT' ? 'style="color:#7c3aed;"' : ''}>${escapeHtml(rawTemplate)}</span>` : '';
      const safePid = escapeHtmlAttr(pId);
      const declScopeHtml = `<select class="ms-inline-scope-select" data-pid="${safePid}"${isCompleted ? ' disabled' : ''}><option value="Company"${rawDeclScope === 'Company' ? ' selected' : ''}>Company</option><option value="Product"${rawDeclScope === 'Product' ? ' selected' : ''}>Product</option><option value="User-defined"${rawDeclScope === 'User-defined' ? ' selected' : ''}>User-defined</option></select>`;
      const projRemarks = cleanVal(proj['Remarks']);
      const statusHtml = `<select class="ms-inline-status-select ${statusClsMap[rawStatus] || 'text-muted'}" data-pid="${safePid}"><option value="In Progress"${rawStatus === 'In Progress' ? ' selected' : ''}>In Progress</option><option value="Completed"${rawStatus === 'Completed' ? ' selected' : ''}>Completed</option></select>`;

      return `
        <tr>
          <td class="data-cell cell-left cell-ellipsis" style="padding:8px 12px;">
            <a href="javascript:void(0)" data-pid="${safePid}" onclick="MineralsSuite.openProjectWorkspace(this.getAttribute('data-pid'))" class="text-info flex-start gap-1" style="text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">
              <span class="ms-inline-icon">${SLOT_ACTION_ICONS.folder}</span><span class="cell-ellipsis" style="max-width:200px;">${escapeHtml(pName)}</span>
            </a>
          </td>
          <td class="data-cell cell-center">${progressHtml}</td>
          <td class="data-cell cell-center">${templateHtml}</td>
          <td class="data-cell cell-center">${declScopeHtml}</td>
          <td class="data-cell cell-left cell-ellipsis text-muted" title="${escapeHtmlAttr(proj['Created By'])}">${escapeHtml(proj['Created By'])}</td>
          <td class="data-cell cell-center font-mono text-muted">${escapeHtml((proj['Created At'] || '').slice(0, 10))}</td>
          <td class="data-cell cell-center">${statusHtml}</td>
          <td class="data-cell cell-center font-mono text-muted">${escapeHtml((proj['Status Changed'] || '').slice(0, 10))}</td>
          <td class="data-cell cell-left ms-inline-remarks-cell"><div class="ms-inline-remarks-display" data-pid="${safePid}" title="${escapeHtmlAttr(projRemarks || 'Click to edit')}">${escapeHtml(projRemarks)}</div><span class="ms-inline-save-badge"></span></td>
          <td class="data-cell cell-center">
            <div class="flex-center gap-1">
              <button type="button" class="btn-row-action ms-act-btn ms-act-log" data-pid="${safePid}" onclick="MineralsSuite.openProjectLogModal(this.getAttribute('data-pid'))" data-tooltip="Project Log">${SLOT_ACTION_ICONS.log}</button>
              <button type="button" class="btn-row-action ms-act-btn ms-act-delete" data-pid="${safePid}" onclick="MineralsSuite.deleteProject(this.getAttribute('data-pid'))" data-tooltip="Delete Project">${SLOT_ACTION_ICONS.trash}</button>
            </div>
          </td>
        </tr>`;
    }).join('') || '<tr><td colspan="10" class="empty-state-row text-sm">No matching projects found.</td></tr>';

    const badge = document.getElementById('mineralsProjectsCountBadge');
    if (badge) badge.textContent = `${matched.length} of ${state.projects.length} projects`;
    syncPaginationUI({ infoId: 'mineralsProjectsPageInfoDisplay', prevId: 'btnMineralsProjectsPrevPage', nextId: 'btnMineralsProjectsNextPage', page: state.projectsCurrentPage, totalPages });
  }

  // ==========================================
  // 5. PROJECT DETAIL TABLES (SLOTS, ALL SMELTERS, UNIQUE SMELTERS)
  // ==========================================
  function onSlotFilterChange(field, val) {
    state.filters.slots[field] = val.toLowerCase().trim();
    clearTimeout(filterDebounceTimers.slots);
    filterDebounceTimers.slots = setTimeout(renderSlotsTable, 120);
  }

  function resetSlotFilters() {
    state.filters.slots = { tmplName: '', masterName: '', version: '', scope: new Set(), minerals: new Set(), effDate: '', status: new Set(['Pending', 'Submitted']), verify: new Set(), quality: new Set(), remarks: '' };
    document.querySelectorAll('#mineralsSlotsFilterRow input').forEach(inp => { inp.value = ''; });
    ['scope', 'minerals', 'status', 'verify', 'quality'].forEach(k => WsDropdown.syncLabel(`slotMsText_${k}`, state.filters.slots[k], `slotChkAll_${k}`));
    renderSlotsTable();
  }

  function renderStatusIndicator(variant, tooltipText = '') {
    const tipAttr = tooltipText ? ` data-tooltip="${escapeHtmlAttr(tooltipText)}" aria-label="${escapeHtmlAttr(tooltipText)}"` : '';
    if (variant === 'ok') {
      return `<span class="mq-status-icon mq-ok"${tipAttr}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg></span>`;
    }
    if (variant === 'warn') {
      return `<span class="mq-status-icon mq-warn"${tipAttr}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M10.29 3.86L1.82 18a2 2 0 0 0 1.71 3h16.94a2 2 0 0 0 1.71-3L13.71 3.86a2 2 0 0 0-3.42 0z"/><line x1="12" y1="9" x2="12" y2="13"/><line x1="12" y1="17" x2="12.01" y2="17"/></svg></span>`;
    }
    if (variant === 'nok') {
      return `<span class="mq-status-icon mq-nok"${tipAttr}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="13.5"/><line x1="12" y1="18.5" x2="12.01" y2="18.5"/></svg></span>`;
    }
    return `<span class="mq-status-icon mq-na"${tipAttr}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><line x1="5" y1="12" x2="19" y2="12"/></svg></span>`;
  }

  function getSlotSmelterVariant(slot) {
    if (!slot || (slot['Status'] !== 'Submitted' && slot['Status'] !== 'Archived')) return '';
    const s = cleanVal(slot['Smelter Verification']);
    if (s === 'All Conformant') return 'ok';
    if (s === 'All Conformant or Active') return 'warn';
    return 'nok';
  }

  function getSlotSmelterModalText(variant) {
    if (variant === 'ok') return 'All Conformant';
    if (variant === 'warn') return 'All Conformant or Active';
    return 'Smelters Outside Conformant & Active Status Identified';
  }

  function getSlotSmelterLabel(slot) {
    if (!slot || (slot['Status'] !== 'Submitted' && slot['Status'] !== 'Archived')) return '';
    return getSlotSmelterVariant(slot) === 'ok' ? 'All Conformant' : 'Attention Required';
  }

  function getSlotQualityEval(slot) {
    if (!slot || (slot['Status'] !== 'Submitted' && slot['Status'] !== 'Archived')) return null;
    if (!state.activeProjectData?.backupsLoaded) return null;
    const sid = slot['Slot ID'];
    const backup = state.activeProjectData?.backupsBySlotId?.[sid] || null;
    const cacheKey = `${sid}|${slot['Created At'] || ''}|${slot['Updated At'] || ''}|${slot['Scope Class'] || ''}|${backup ? 1 : 0}`;
    if (slotQualityCache.has(cacheKey)) return slotQualityCache.get(cacheKey);
    const res = MineralsParser.evaluateQuality(backup, slot['Created At'] || slot['Updated At'], slot['Scope Class']);
    slotQualityCache.set(cacheKey, res);
    return res;
  }

  function getSlotQualityLabel(slot) {
    if (!slot || (slot['Status'] !== 'Submitted' && slot['Status'] !== 'Archived')) return '';
    const qEval = getSlotQualityEval(slot);
    if (qEval) return qEval.overall;
    return cleanVal(slot['Quality Status']);
  }

  function formatSlotVersionNumber(rawVer) {
    const s = cleanVal(rawVer);
    if (!s) return '';
    const m = s.match(/(\d+(?:\.\d+)*)/);
    return m ? m[1] : s;
  }

  function getSlotDeclarationMeta(slot) {
    if (!slot || (slot['Status'] !== 'Submitted' && slot['Status'] !== 'Archived')) {
      return { scope: '', effectiveDate: '', policyAnswer: '', policyUrl: '', contacts: [], declaredMinerals: [], declaredMineralsShort: '', declaredMineralsFull: '' };
    }
    const sid = slot['Slot ID'];
    const backup = state.activeProjectData?.backupsBySlotId?.[sid] || null;
    const cacheKey = `${sid}|${slot['Scope Class'] || ''}|${backup ? 1 : 0}`;
    if (slotMetaCache.has(cacheKey)) return slotMetaCache.get(cacheKey);
    const meta = MineralsParser.extractDeclarationSummary(backup, slot['Scope Class']);
    slotMetaCache.set(cacheKey, meta);
    return meta;
  }

  async function addSlotContactsToVendor(slotId) {
    if (guardDemoWrite()) return;
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot || slot['Status'] !== 'Submitted') return showToast('No submitted declaration available for this slot.', true);

    const masterName = trimVal(slot['Company Name (Master)']);
    if (!masterName) return showToast('Please map a Master Vendor first before adding contacts.', true);

    const vendor = getProjectScopedVendors().find(v =>
      v['Status'] !== 'Deleted' &&
      trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']).toLowerCase() === masterName.toLowerCase()
    );
    if (!vendor) return showToast(`Master vendor [${masterName}] not found in Vendor Master.`, true);

    if (!state.activeProjectData?.backupsBySlotId?.[slotId]) {
      await ensureProjectBackupsLoaded();
    }
    const backup = state.activeProjectData?.backupsBySlotId?.[slotId];
    const extracted = MineralsParser.extractDeclarationSummary(backup, slot['Scope Class']).contacts || [];
    if (!extracted.length) return showToast('No contact or authorizer info found in this declaration.', true);

    const existingContacts = [];
    for (let i = 1; i <= 4; i++) {
      const name = trimVal(vendor[`Contact ${i} Name`]);
      const email = trimVal(vendor[`Contact ${i} Email`]);
      if (name || email) existingContacts.push({ name, email });
    }

    const existingKeys = new Set(existingContacts.map(c => (c.email ? c.email.toLowerCase() : `name:${c.name.toLowerCase()}`)));
    const newToAdd = extracted.filter(c => {
      const key = c.email ? c.email.toLowerCase() : `name:${c.name.toLowerCase()}`;
      return !existingKeys.has(key);
    });

    if (!newToAdd.length) return showToast(`Contact(s) already registered in [${masterName}].`);

    const remainingSlots = Math.max(0, 4 - existingContacts.length);
    if (remainingSlots === 0) return showToast(`[${masterName}] already has the maximum of 4 contacts.`, true);

    const addedList = newToAdd.slice(0, remainingSlots).map(c => ({ name: c.name, email: c.email }));
    const skippedCount = newToAdd.length - addedList.length;
    const updatedContacts = [...existingContacts, ...addedList];

    try {
      const { data: updatedRow, error } = await getSb().from('ws_minerals_vendors')
        .update({ contacts: updatedContacts })
        .eq('id', vendor['Vendor ID'])
        .select('*').single();
      if (error) throw error;

      const idx = state.vendors.findIndex(v => v['Vendor ID'] === vendor['Vendor ID']);
      if (idx !== -1 && updatedRow) state.vendors[idx] = mapVendorRow(updatedRow);
      renderVendorMasterTable();
      showToast(`Added ${addedList.length} contact(s) to [${masterName}]${skippedCount ? ` (${skippedCount} skipped: max 4)` : ''}.`);
    } catch (err) {
      showToast(`[Add Contacts Error] ${err.message}`, true);
    }
  }

  async function downloadSubmissionFile(slotId) {
    if (guardDemoWrite()) return;
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot?.['Storage Path']) return showToast('No file stored for this submission.', true);

    try {
      const downloadName = slot['File Name'] || 'submission.xlsx';
      const { data, error } = await getSb().storage.from(STORAGE_BUCKET).createSignedUrl(slot['Storage Path'], 60, { download: downloadName });
      if (error || !data?.signedUrl) throw new Error(error?.message || 'Failed to generate download link.');
      const a = document.createElement('a');
      a.href = data.signedUrl; a.download = downloadName;
      document.body.appendChild(a); a.click(); document.body.removeChild(a);
    } catch (err) {
      showToast(`[Download Error] ${err.message}`, true);
    }
  }

  const SLOT_STATUS_ORDER = { Pending: 0, Submitted: 1, Archived: 2 };

  function compareSlotsForDisplay(a, b) {
    const rankA = SLOT_STATUS_ORDER[a['Status']] ?? 3;
    const rankB = SLOT_STATUS_ORDER[b['Status']] ?? 3;
    if (rankA !== rankB) return rankA - rankB;

    const timeA = Date.parse(a['Updated At'] || a['Created At'] || '') || 0;
    const timeB = Date.parse(b['Updated At'] || b['Created At'] || '') || 0;
    if (timeA !== timeB) return timeB - timeA;

    const nameA = cleanVal(a['Company Name (Master)']) || cleanVal(a['Company Name (Template)']) || '';
    const nameB = cleanVal(b['Company Name (Master)']) || cleanVal(b['Company Name (Template)']) || '';
    return nameA.localeCompare(nameB, undefined, { numeric: true, sensitivity: 'base' });
  }

  function renderSlotsTable() {
    const tbody = document.getElementById('mineralsSlotsTableBody');
    if (!tbody) return;
    bindSlotRemarksInlineEvents(tbody);

    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    const slots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted');
    const f = state.filters.slots;
    const availableStatuses = new Set(slots.map(s => cleanVal(s['Status'])).filter(Boolean));
    const effectiveStatusSet = new Set([...f.status].filter(v => availableStatuses.has(v)));
    WsDropdown.syncLabel('slotMsText_status', effectiveStatusSet);

    const matched = slots.filter(s => {
      const meta = getSlotDeclarationMeta(s);
      const effDateDisplay = meta.effectiveDate || cleanVal(s['Effective Date']);
      const verNum = formatSlotVersionNumber(s['Template Version']);
      const smelterLabel = getSlotSmelterLabel(s);
      const qualityLabel = getSlotQualityLabel(s);
      if (f.tmplName && !(s['Company Name (Template)'] || '').toLowerCase().includes(f.tmplName)) return false;
      if (f.masterName && !(s['Company Name (Master)'] || '').toLowerCase().includes(f.masterName)) return false;
      if (f.version && !verNum.toLowerCase().includes(f.version) && !(s['Template Version'] || '').toLowerCase().includes(f.version)) return false;
      if (!checkMultiMatch(meta.scope, f.scope)) return false;
      if (f.minerals.size) {
        const mins = Array.isArray(meta.declaredMinerals) ? meta.declaredMinerals : [];
        const matchedMin = mins.length ? mins.some(m => f.minerals.has(m)) : f.minerals.has('(blank)');
        if (!matchedMin) return false;
      }
      if (f.effDate && !effDateDisplay.toLowerCase().includes(f.effDate)) return false;
      if (!checkMultiMatch(s['Status'], f.status)) return false;
      if (!checkMultiMatch(smelterLabel, f.verify)) return false;
      if (!checkMultiMatch(qualityLabel, f.quality)) return false;
      if (f.remarks && !(s['Remarks'] || '').toLowerCase().includes(f.remarks)) return false;
      return true;
    }).sort(compareSlotsForDisplay);

    tbody.innerHTML = matched.map(slot => {
      const isSubmitted = slot['Status'] === 'Submitted';
      const isArchived = slot['Status'] === 'Archived';
      const hasSubmission = isSubmitted || isArchived;
      const sid = escapeHtmlAttr(slot['Slot ID']);
      const tmplName = cleanVal(slot['Company Name (Template)']);
      const masterName = cleanVal(slot['Company Name (Master)']);
      const remarks = cleanVal(slot['Remarks']);
      const versionNum = formatSlotVersionNumber(slot['Template Version']);
      const meta = getSlotDeclarationMeta(slot);
      const effDateDisplay = meta.effectiveDate || cleanVal(slot['Effective Date']);
      const smelterLabel = getSlotSmelterLabel(slot);
      const qualityLabel = getSlotQualityLabel(slot);

      const tmplCellHtml = tmplName
        ? (hasSubmission
            ? `<a href="javascript:void(0)" data-sid="${sid}" onclick="MineralsSuite.openMrtInspectionDrawer(this.getAttribute('data-sid'))" class="text-info" style="text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'" data-tooltip="Click to View Declaration Details"><span class="cell-ellipsis" style="max-width:180px;">${escapeHtml(tmplName)}</span></a>`
            : `<span class="text-muted">${escapeHtml(tmplName)}</span>`)
        : '';

      const smelterVariant = getSlotSmelterVariant(slot);
      const smelterCopyBtn = (hasSubmission && smelterVariant !== 'ok')
        ? `<button type="button" class="btn-row-action ms-act-btn ms-act-btn-sm mq-copy-btn" data-sid="${sid}" onclick="MineralsSuite.copySlotNonConformantSmelters(this.getAttribute('data-sid'))" data-tooltip="Copy non-conformant smelters for email">${SLOT_ACTION_ICONS.copy}</button>`
        : '';
      const verifyHtml = hasSubmission
        ? `<div class="flex-center gap-1"><a href="javascript:void(0)" class="mq-icon-link" data-sid="${sid}" onclick="MineralsSuite.openSmelterVerificationModal(this.getAttribute('data-sid'))">${renderStatusIndicator(smelterVariant, `${smelterLabel} (Click to View Details)`)}</a>${smelterCopyBtn}</div>`
        : '';

      const qualityCopyBtn = (hasSubmission && qualityLabel === 'Attention Required')
        ? `<button type="button" class="btn-row-action ms-act-btn ms-act-btn-sm mq-copy-btn" data-sid="${sid}" onclick="MineralsSuite.copySlotQualityWarnings(this.getAttribute('data-sid'))" data-tooltip="Copy quality warning reasons for email">${SLOT_ACTION_ICONS.copy}</button>`
        : '';
      const qualityHtml = hasSubmission
        ? (qualityLabel
            ? `<div class="flex-center gap-1"><a href="javascript:void(0)" class="mq-icon-link" data-sid="${sid}" onclick="MineralsSuite.openQualityInspectionModal(this.getAttribute('data-sid'))">${renderStatusIndicator(qualityLabel === 'Acceptable' ? 'ok' : 'warn', `${qualityLabel} (Click to View Details)`)}</a>${qualityCopyBtn}</div>`
            : '<span class="text-muted">-</span>')
        : '';

      const editMapBtn = (isCompleted || isArchived) ? '' : `<button type="button" class="btn-row-action ms-act-btn ms-act-btn-sm ms-act-edit" data-sid="${sid}" onclick="MineralsSuite.editSlotMasterMapping(this.getAttribute('data-sid'))" data-tooltip="Select standard master vendor">${SLOT_ACTION_ICONS.edit}</button>`;
      const downloadBtn = slot['Storage Path']
        ? `<button type="button" class="btn-row-action ms-act-btn ms-act-download" data-sid="${sid}" onclick="MineralsSuite.downloadSubmissionFile(this.getAttribute('data-sid'))" data-tooltip="Download: ${escapeHtmlAttr(slot['File Name'] || 'submission.xlsx')}">${SLOT_ACTION_ICONS.download}</button>`
        : '';
      const addContactBtn = isSubmitted
        ? `<button type="button" class="btn-row-action ms-act-btn ms-act-contact" data-sid="${sid}" onclick="MineralsSuite.addSlotContactsToVendor(this.getAttribute('data-sid'))" data-tooltip="Add Contacts to Master Vendor">${SLOT_ACTION_ICONS.contact}</button>`
        : '';
      const deleteBtn = `<button type="button" class="btn-row-action ms-act-btn ms-act-delete" data-sid="${sid}" onclick="MineralsSuite.deleteSlot(this.getAttribute('data-sid'))" data-tooltip="${isArchived ? 'Delete Archived Slot' : 'Delete Slot'}">${SLOT_ACTION_ICONS.trash}</button>`;
      const lockSpan = `<span class="ms-inline-icon text-muted" style="width:26px; height:26px;" data-tooltip="Completed project locked">${SLOT_ACTION_ICONS.lock}</span>`;
      const actionBtns = isArchived
        ? `<div class="flex-center gap-1">${downloadBtn}${isCompleted ? lockSpan : deleteBtn}</div>`
        : (isCompleted
          ? `<div class="flex-center gap-1">${downloadBtn}${addContactBtn}${lockSpan}</div>`
          : `<div class="flex-center gap-1">
              ${downloadBtn}
              ${addContactBtn}
              <button type="button" class="btn-row-action ms-act-btn ms-act-replace" data-sid="${sid}" onclick="MineralsSuite.triggerSlotFileUpload(this.getAttribute('data-sid'))" data-tooltip="Replace / Re-upload Revised Template">${SLOT_ACTION_ICONS.replace}</button>
              ${deleteBtn}
            </div>`);

      const remarksCellHtml = (isCompleted || isArchived)
        ? `<td class="data-cell cell-left" style="white-space:pre-wrap; word-break:break-word;" title="${escapeHtmlAttr(remarks)}">${escapeHtml(remarks)}</td>`
        : `<td class="data-cell cell-left ms-inline-remarks-cell"><div class="ms-inline-remarks-display" data-sid="${sid}" title="${escapeHtmlAttr(remarks || 'Click to edit')}">${escapeHtml(remarks)}</div><span class="ms-inline-save-badge"></span></td>`;

      return `
        <tr data-sid="${sid}"${isArchived ? ' data-archived="1" style="opacity:0.72;"' : ''}>
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px;">${tmplCellHtml}</td>
          <td class="data-cell cell-left cell-ellipsis text-body"><div class="flex-start gap-1" style="max-width:100%;"><span class="cell-ellipsis" title="${escapeHtmlAttr(masterName)}">${masterName ? escapeHtml(masterName) : '<span class="text-muted">(Unmapped)</span>'}</span>${editMapBtn}</div></td>
          <td class="data-cell cell-center font-mono text-body" title="${escapeHtmlAttr(cleanVal(slot['Template Version']))}">${escapeHtml(versionNum)}</td>
          <td class="data-cell cell-center cell-ellipsis text-body" title="${escapeHtmlAttr(meta.scope)}">${escapeHtml(meta.scope)}</td>
          <td class="data-cell cell-center cell-ellipsis text-body" title="${escapeHtmlAttr(meta.declaredMineralsFull || '')}">${escapeHtml(meta.declaredMineralsShort || '')}</td>
          <td class="data-cell cell-center font-mono text-muted" title="${escapeHtmlAttr(effDateDisplay)}">${escapeHtml(effDateDisplay)}</td>
          <td class="data-cell cell-center" style="color:${isSubmitted ? 'var(--primary-green)' : '#94a3b8'};">${escapeHtml(slot['Status'])}</td>
          <td class="data-cell cell-center">${verifyHtml}</td>
          <td class="data-cell cell-center">${qualityHtml}</td>
          ${remarksCellHtml}
          <td class="data-cell cell-center">${actionBtns}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="11" class="empty-state-row text-sm">No matching slots found.</td></tr>';

    const badge = document.getElementById('mineralsSlotsCountBadge');
    if (badge) badge.textContent = `${matched.length} slots`;
    updateProjectSubTabBadges();
  }

  function onAllSmeltersFilterChange(field, val) {
    state.filters.allSmelters[field] = val.trim();
    clearTimeout(filterDebounceTimers.allSmelters);
    filterDebounceTimers.allSmelters = setTimeout(renderAllSmeltersTable, 120);
  }

  function resetAllSmeltersFilters() {
    state.filters.allSmelters = { supplier: new Set(), metal: '', cid: '', status: new Set(), cahra: new Set(), socs: new Set(), level: new Set(), facility: '', country: '' };
    document.querySelectorAll('#mineralsAllSmeltersFilterRow input').forEach(inp => { inp.value = ''; });
    ['supplier', 'status', 'cahra', 'socs', 'level'].forEach(k => WsDropdown.syncLabel(`allMsText_${k}`, state.filters.allSmelters[k], `allChkAll_${k}`));
    state.allSmeltersFilterExceptConf = false;
    renderAllSmeltersTable();
  }

  function filterAllSmeltersExceptConf() {
    state.allSmeltersFilterExceptConf = !state.allSmeltersFilterExceptConf;
    renderAllSmeltersTable();
  }

  const smelterAggregationCache = { all: null, unique: null, products: null, mines: null, batterySc: null };
  const slotMetaCache = new Map();
  const slotQualityCache = new Map();
  function invalidateSmelterAggregationCache() {
    smelterAggregationCache.all = null;
    smelterAggregationCache.unique = null;
    smelterAggregationCache.products = null;
    smelterAggregationCache.mines = null;
    smelterAggregationCache.batterySc = null;
    slotMetaCache.clear();
    slotQualityCache.clear();
  }

  function getActiveSheetRows(sheetKey) {
    const masterDb = window.consolidatedDataStore || [];
    const backups = state.activeProjectData?.backupsBySlotId || {};
    const cached = smelterAggregationCache[sheetKey];
    if (cached && cached.projectId === state.activeProjectId && cached.masterDb === masterDb && cached.backups === backups) {
      return cached.rows;
    }

    let rows = [];
    if (sheetKey === 'products') rows = MineralsParser.aggregateProducts(state.submissions, state.activeProjectId, backups).rows;
    else if (sheetKey === 'mines') rows = MineralsParser.aggregateMines(state.submissions, state.activeProjectId, backups, masterDb).rows;
    else if (sheetKey === 'batterySc') rows = MineralsParser.aggregateBatterySc(state.submissions, state.activeProjectId, backups, masterDb).rows;

    smelterAggregationCache[sheetKey] = { projectId: state.activeProjectId, masterDb, backups, rows };
    return rows;
  }

  function getActiveSmelterRows(tableType) {
    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    const masterDb = window.consolidatedDataStore || [];
    const snapshot = state.activeProjectData?.snapshot || null;
    const key = tableType === 'all' ? 'all' : 'unique';
    const cached = smelterAggregationCache[key];

    if (cached && cached.projectId === state.activeProjectId && cached.isCompleted === isCompleted && cached.masterDb === masterDb && cached.snapshot === snapshot) {
      return cached.rows;
    }

    let rows;
    if (key === 'all') {
      rows = (isCompleted && snapshot?.allSmelters)
        ? snapshot.allSmelters
        : MineralsParser.aggregateAllSmelters(state.submissions, state.activeProjectId, masterDb).rows;
    } else {
      rows = (isCompleted && snapshot?.uniqueSmelters)
        ? MineralsParser.compareUniqueSmeltersDiff(snapshot.uniqueSmelters, masterDb)
        : MineralsParser.aggregateUniqueSmelters(state.submissions, state.activeProjectId, masterDb).rows;
    }

    smelterAggregationCache[key] = { projectId: state.activeProjectId, isCompleted, masterDb, snapshot, rows };
    return rows;
  }

  function renderAllSmeltersTable() {
    const tbody = document.getElementById('mineralsAllSmeltersTableBody');
    if (!tbody) return;

    const f = state.filters.allSmelters;
    const filtered = getActiveSmelterRows('all').filter(r => {
      if (state.allSmeltersFilterExceptConf && r.ddStatus === 'Conformant') return false;
      if (!checkMultiMatch(r.supplierLabel, f.supplier)) return false;
      if (f.metal && !r.metal.toLowerCase().includes(f.metal.toLowerCase())) return false;
      if (f.cid && !r.cid.toLowerCase().includes(f.cid.toLowerCase())) return false;
      if (!checkMultiMatch(r.ddStatus, f.status) || !checkMultiMatch(r.cahra, f.cahra) || !checkMultiMatch(r.socs, f.socs) || !checkMultiMatch(r.level, f.level)) return false;
      if (f.facility && !r.facName.toLowerCase().includes(f.facility.toLowerCase())) return false;
      if (f.country && !r.country.toLowerCase().includes(f.country.toLowerCase())) return false;
      return true;
    });

    tbody.innerHTML = filtered.map(r => {
      const socVal = MineralsParser.normalizeSocValue(r.socs);
      return `
        <tr>
          <td class="data-cell cell-left cell-ellipsis text-main" style="padding-left:10px;" title="${escapeHtmlAttr(r.supplierLabel)}">${escapeHtml(r.supplierLabel)}</td>
          <td class="data-cell cell-center">${escapeHtml(cleanVal(r.metal))}</td>
          <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
          <td class="data-cell cell-center">${r.statusHtml}</td>
          <td class="data-cell cell-center">${r.cahraHtml}</td>
          <td class="data-cell cell-center">${escapeHtml(socVal)}</td>
          <td class="data-cell cell-center">${MineralsParser.getLevelBadge(cleanVal(r.level))}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.facName))}">${escapeHtml(cleanVal(r.facName))}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.country))}">${escapeHtml(cleanVal(r.country))}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="9" class="empty-state-row text-sm">No matching smelters found.</td></tr>';

    const badge = document.getElementById('mineralsAllSmeltersBadge');
    if (badge) badge.textContent = `${filtered.length} records`;
  }

  function onUniqueSmeltersFilterChange(field, val) {
    state.filters.uniqueSmelters[field] = val.trim();
    clearTimeout(filterDebounceTimers.uniqueSmelters);
    filterDebounceTimers.uniqueSmelters = setTimeout(renderUniqueSmeltersTable, 120);
  }

  function resetUniqueSmeltersFilters() {
    state.filters.uniqueSmelters = { metal: '', cid: '', status: new Set(), cahra: new Set(), socs: new Set(), level: new Set(), facility: '', country: '', supplier: new Set() };
    document.querySelectorAll('#mineralsUniqueSmeltersFilterRow input').forEach(inp => { inp.value = ''; });
    ['status', 'cahra', 'socs', 'level', 'supplier'].forEach(k => WsDropdown.syncLabel(`uniqueMsText_${k}`, state.filters.uniqueSmelters[k], `uniqueChkAll_${k}`));
    state.uniqueSmeltersFilterExceptConf = false;
    state.uniqueSmeltersFilterChangedOnly = false;
    renderUniqueSmeltersTable();
  }

  function filterUniqueSmeltersExceptConf() { state.uniqueSmeltersFilterExceptConf = !state.uniqueSmeltersFilterExceptConf; renderUniqueSmeltersTable(); }
  function toggleUniqueChangedOnlyFilter() { state.uniqueSmeltersFilterChangedOnly = !state.uniqueSmeltersFilterChangedOnly; renderUniqueSmeltersTable(); }

  function renderUniqueSmeltersTable() {
    const tbody = document.getElementById('mineralsUniqueSmeltersTableBody');
    if (!tbody) return;

    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    const processedRows = getActiveSmelterRows('unique');
    updateDiffFilterButtonUI(isCompleted, processedRows);

    const f = state.filters.uniqueSmelters;
    const filtered = processedRows.filter(r => {
      if (state.uniqueSmeltersFilterExceptConf && (r.liveStatus || r.ddStatus) === 'Conformant') return false;
      if (state.uniqueSmeltersFilterChangedOnly && !r.isChanged) return false;
      if (f.metal && !r.metal.toLowerCase().includes(f.metal.toLowerCase())) return false;
      if (f.cid && !r.cid.toLowerCase().includes(f.cid.toLowerCase())) return false;
      if (!checkMultiMatch(r.ddStatus, f.status) || !checkMultiMatch(r.cahra, f.cahra) || !checkMultiMatch(r.socs, f.socs) || !checkMultiMatch(r.level, f.level)) return false;
      if (f.facility && !r.facName.toLowerCase().includes(f.facility.toLowerCase())) return false;
      if (f.country && !r.country.toLowerCase().includes(f.country.toLowerCase())) return false;
      if (f.supplier?.size && !r.suppliersArr.some(s => checkMultiMatch(s, f.supplier))) return false;
      return true;
    });

    tbody.innerHTML = filtered.map(r => {
      const statusHtml = (isCompleted && r.diffStatusHtml) ? r.diffStatusHtml : r.statusHtml;
      const cahraHtml = (isCompleted && r.diffCahraHtml) ? r.diffCahraHtml : r.cahraHtml;
      const socsHtml = (isCompleted && r.diffSocsHtml) ? r.diffSocsHtml : MineralsParser.getSocBadge(r.socs);
      return `
        <tr style="${isCompleted && r.isChanged ? 'background-color:#fffbeb;' : ''}">
          <td class="data-cell cell-center">${escapeHtml(cleanVal(r.metal))}</td>
          <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
          <td class="data-cell cell-center">${statusHtml}</td>
          <td class="data-cell cell-center">${cahraHtml}</td>
          <td class="data-cell cell-center">${socsHtml}</td>
          <td class="data-cell cell-center">${MineralsParser.getLevelBadge(cleanVal(r.level))}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.facName))}">${escapeHtml(cleanVal(r.facName))}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.country))}">${escapeHtml(cleanVal(r.country))}</td>
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px;" title="${escapeHtmlAttr(r.suppliersText)}"><span class="text-muted">[${r.suppliersArr.length}]</span> ${escapeHtml(r.suppliersText)}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="9" class="empty-state-row text-sm">No unique smelters found.</td></tr>';

    const badge = document.getElementById('mineralsUniqueSmeltersBadge');
    if (badge) badge.textContent = `${filtered.length} unique CIDs`;
  }

  function updateDiffFilterButtonUI(isCompleted, rows) {
    let btn = document.getElementById('btnUniqueFilterChangedOnly');
    const actionsContainer = document.querySelector('#projPaneUniqueSmelters .viewer-actions');
    if (!isCompleted) { if (btn) btn.style.display = 'none'; return; }

    const changedCount = rows.filter(r => r.isChanged).length;
    if (!btn && actionsContainer) {
      btn = document.createElement('button');
      btn.id = 'btnUniqueFilterChangedOnly';
      btn.type = 'button';
      btn.className = 'btn-action-soft';
      btn.onclick = () => MineralsSuite.toggleUniqueChangedOnlyFilter();
      actionsContainer.insertBefore(btn, actionsContainer.firstChild);
    }
    if (btn) {
      btn.style.display = 'inline-flex';
      btn.innerHTML = `🔄 Status Changed <span style="background:${changedCount > 0 ? '#dc2626' : '#64748b'}; color:#fff; padding:1px 7px; border-radius:10px; font-size:0.72rem; font-weight:700; margin-left:2px;">${changedCount}</span>`;
      Object.assign(btn.style, state.uniqueSmeltersFilterChangedOnly
        ? { backgroundColor: '#fee2e2', color: '#b91c1c', borderColor: '#f87171', boxShadow: '0 0 0 2px rgba(220,38,38,0.2)' }
        : { backgroundColor: '#fef3c7', color: '#92400e', borderColor: '#f59e0b', boxShadow: 'none' }
      );
    }
  }

  // ---- PRODUCTS TAB ----
  function onProductsFilterChange(field, val) {
    state.filters.products[field] = val.trim();
    clearTimeout(filterDebounceTimers.products);
    filterDebounceTimers.products = setTimeout(renderProductsTable, 120);
  }

  function resetProductsFilters() {
    state.filters.products = { supplier: new Set(), responderPartNum: '', responderPartName: '', requesterPartNum: '', requesterPartName: '', comments: '' };
    document.querySelectorAll('#mineralsProductsFilterRow input').forEach(inp => { inp.value = ''; });
    WsDropdown.syncLabel('prodMsText_supplier', state.filters.products.supplier, 'prodChkAll_supplier');
    renderProductsTable();
  }

  function renderProductsTable() {
    const tbody = document.getElementById('mineralsProductsTableBody');
    if (!tbody) return;

    const f = state.filters.products;
    const filtered = getActiveSheetRows('products').filter(r => {
      if (!checkMultiMatch(r.supplierLabel, f.supplier)) return false;
      if (f.responderPartNum && !r.responderPartNum.toLowerCase().includes(f.responderPartNum.toLowerCase())) return false;
      if (f.responderPartName && !r.responderPartName.toLowerCase().includes(f.responderPartName.toLowerCase())) return false;
      if (f.requesterPartNum && !r.requesterPartNum.toLowerCase().includes(f.requesterPartNum.toLowerCase())) return false;
      if (f.requesterPartName && !r.requesterPartName.toLowerCase().includes(f.requesterPartName.toLowerCase())) return false;
      if (f.comments && !r.comments.toLowerCase().includes(f.comments.toLowerCase())) return false;
      return true;
    });

    tbody.innerHTML = filtered.map(r => `
      <tr>
        <td class="data-cell cell-left cell-ellipsis text-main" style="padding-left:10px; max-width:220px;" title="${escapeHtmlAttr(r.supplierLabel)}">${escapeHtml(r.supplierLabel)}</td>
        <td class="data-cell cell-left cell-ellipsis font-mono" style="max-width:200px;" title="${escapeHtmlAttr(r.responderPartNum)}">${escapeHtml(r.responderPartNum)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:240px;" title="${escapeHtmlAttr(r.responderPartName)}">${escapeHtml(r.responderPartName)}</td>
        <td class="data-cell cell-left cell-ellipsis font-mono" style="max-width:200px;" title="${escapeHtmlAttr(r.requesterPartNum)}">${escapeHtml(r.requesterPartNum)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:240px;" title="${escapeHtmlAttr(r.requesterPartName)}">${escapeHtml(r.requesterPartName)}</td>
        <td class="data-cell cell-left cell-ellipsis text-muted" style="max-width:240px;" title="${escapeHtmlAttr(r.comments)}">${escapeHtml(r.comments)}</td>
      </tr>`).join('') || '<tr><td colspan="6" class="empty-state-row text-sm">No matching products found.</td></tr>';

    const badge = document.getElementById('mineralsProductsBadge');
    if (badge) badge.textContent = `${filtered.length} records`;
  }

  // ---- MINES TAB ----
  function onMinesFilterChange(field, val) {
    state.filters.mines[field] = val.trim();
    clearTimeout(filterDebounceTimers.mines);
    filterDebounceTimers.mines = setTimeout(renderMinesTable, 120);
  }

  function resetMinesFilters() {
    state.filters.mines = { supplier: new Set(), metal: '', smelterName: '', mineName: '', mineId: '', status: new Set(), country: '', contactName: '', contactEmail: '', comments: '' };
    document.querySelectorAll('#mineralsMinesFilterRow input').forEach(inp => { inp.value = ''; });
    ['supplier', 'status'].forEach(k => WsDropdown.syncLabel(`mineMsText_${k}`, state.filters.mines[k], `mineChkAll_${k}`));
    renderMinesTable();
  }

  function renderMinesTable() {
    const tbody = document.getElementById('mineralsMinesTableBody');
    if (!tbody) return;

    const f = state.filters.mines;
    const filtered = getActiveSheetRows('mines').filter(r => {
      if (!checkMultiMatch(r.supplierLabel, f.supplier)) return false;
      if (f.metal && !r.metal.toLowerCase().includes(f.metal.toLowerCase())) return false;
      if (f.smelterName && !r.smelterName.toLowerCase().includes(f.smelterName.toLowerCase())) return false;
      if (f.mineName && !r.mineName.toLowerCase().includes(f.mineName.toLowerCase())) return false;
      if (f.mineId && !r.mineId.toLowerCase().includes(f.mineId.toLowerCase())) return false;
      if (!checkMultiMatch(r.ddStatus, f.status)) return false;
      if (f.country && !r.country.toLowerCase().includes(f.country.toLowerCase())) return false;
      if (f.contactName && !r.contactName.toLowerCase().includes(f.contactName.toLowerCase())) return false;
      if (f.contactEmail && !r.contactEmail.toLowerCase().includes(f.contactEmail.toLowerCase())) return false;
      if (f.comments && !r.comments.toLowerCase().includes(f.comments.toLowerCase())) return false;
      return true;
    });

    tbody.innerHTML = filtered.map(r => `
      <tr>
        <td class="data-cell cell-left cell-ellipsis text-main" style="padding-left:10px; max-width:210px;" title="${escapeHtmlAttr(r.supplierLabel)}">${escapeHtml(r.supplierLabel)}</td>
        <td class="data-cell cell-center cell-ellipsis" style="max-width:120px;" title="${escapeHtmlAttr(r.metal)}">${escapeHtml(r.metal)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:240px;" title="${escapeHtmlAttr(r.smelterName)}">${escapeHtml(r.smelterName)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:220px;" title="${escapeHtmlAttr(r.mineName)}">${escapeHtml(r.mineName)}</td>
        <td class="data-cell cell-center font-mono">${r.mineIdHtml || ''}</td>
        <td class="data-cell cell-center">${r.statusHtml || ''}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:170px;" title="${escapeHtmlAttr(r.country)}">${escapeHtml(r.country)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:180px;" title="${escapeHtmlAttr(r.contactName)}">${escapeHtml(r.contactName)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:210px;" title="${escapeHtmlAttr(r.contactEmail)}">${escapeHtml(r.contactEmail)}</td>
        <td class="data-cell cell-left cell-ellipsis text-muted" style="max-width:220px;" title="${escapeHtmlAttr(r.comments)}">${escapeHtml(r.comments)}</td>
      </tr>`).join('') || '<tr><td colspan="10" class="empty-state-row text-sm">No matching mine records found.</td></tr>';

    const badge = document.getElementById('mineralsMinesBadge');
    if (badge) badge.textContent = `${filtered.length} records`;
  }

  // ---- BATTERY SC TAB ----
  function onBatteryScFilterChange(field, val) {
    state.filters.batterySc[field] = val.trim();
    clearTimeout(filterDebounceTimers.batterySc);
    filterDebounceTimers.batterySc = setTimeout(renderBatteryScTable, 120);
  }

  function resetBatteryScFilters() {
    state.filters.batterySc = { supplier: new Set(), eb1: new Set(), stage: new Set(), materials: '', facilityName: '', facilityId: '', status: new Set(), contactName: '', contactEmail: '', associatedSmelters: '', comments: '' };
    document.querySelectorAll('#mineralsBatteryScFilterRow input').forEach(inp => { inp.value = ''; });
    ['supplier', 'eb1', 'stage', 'status'].forEach(k => WsDropdown.syncLabel(`bscMsText_${k}`, state.filters.batterySc[k], `bscChkAll_${k}`));
    renderBatteryScTable();
  }

  function renderBatteryScTable() {
    const tbody = document.getElementById('mineralsBatteryScTableBody');
    if (!tbody) return;

    const f = state.filters.batterySc;
    const filtered = getActiveSheetRows('batterySc').filter(r => {
      if (!checkMultiMatch(r.supplierLabel, f.supplier)) return false;
      if (!checkMultiMatch(r.eb1Answer, f.eb1)) return false;
      if (!checkMultiMatch(r.stage, f.stage)) return false;
      if (f.materials && !r.materials.toLowerCase().includes(f.materials.toLowerCase())) return false;
      if (f.facilityName && !r.facilityName.toLowerCase().includes(f.facilityName.toLowerCase())) return false;
      if (f.facilityId && !r.facilityId.toLowerCase().includes(f.facilityId.toLowerCase())) return false;
      if (!checkMultiMatch(r.ddStatus, f.status)) return false;
      if (f.contactName && !r.contactName.toLowerCase().includes(f.contactName.toLowerCase())) return false;
      if (f.contactEmail && !r.contactEmail.toLowerCase().includes(f.contactEmail.toLowerCase())) return false;
      if (f.associatedSmelters && !r.associatedSmelters.toLowerCase().includes(f.associatedSmelters.toLowerCase())) return false;
      if (f.comments && !r.comments.toLowerCase().includes(f.comments.toLowerCase())) return false;
      return true;
    });

    tbody.innerHTML = filtered.map(r => `
      <tr>
        <td class="data-cell cell-left cell-ellipsis text-main" style="padding-left:10px; max-width:210px;" title="${escapeHtmlAttr(r.supplierLabel)}">${escapeHtml(r.supplierLabel)}</td>
        <td class="data-cell cell-center cell-ellipsis" style="max-width:120px;" title="${escapeHtmlAttr(r.eb1Answer)}">${escapeHtml(r.eb1Answer)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:200px;" title="${escapeHtmlAttr(r.stage)}">${escapeHtml(r.stage)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:160px;" title="${escapeHtmlAttr(r.materials)}">${escapeHtml(r.materials)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:220px;" title="${escapeHtmlAttr(r.facilityName)}">${escapeHtml(r.facilityName)}</td>
        <td class="data-cell cell-center font-mono">${r.facilityIdHtml || ''}</td>
        <td class="data-cell cell-center">${r.statusHtml || ''}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:180px;" title="${escapeHtmlAttr(r.contactName)}">${escapeHtml(r.contactName)}</td>
        <td class="data-cell cell-left cell-ellipsis" style="max-width:210px;" title="${escapeHtmlAttr(r.contactEmail)}">${escapeHtml(r.contactEmail)}</td>
        <td class="data-cell cell-left cell-ellipsis font-mono" style="max-width:220px;" title="${escapeHtmlAttr(r.associatedSmelters)}">${escapeHtml(r.associatedSmelters)}</td>
        <td class="data-cell cell-left cell-ellipsis text-muted" style="max-width:220px;" title="${escapeHtmlAttr(r.comments)}">${escapeHtml(r.comments)}</td>
      </tr>`).join('') || '<tr><td colspan="11" class="empty-state-row text-sm">No matching Battery SC records found.</td></tr>';

    const badge = document.getElementById('mineralsBatteryScBadge');
    if (badge) badge.textContent = `${filtered.length} records`;
  }

  // ==========================================
  // 6. EXPORT & CLIPBOARD HELPERS
  // ==========================================
  async function exportProjectWorkbookExcel() {
    if (typeof window.ExcelJS === 'undefined') return showToast('ExcelJS library is not loaded.', true);
    if (!state.activeProjectId) return showToast('No active project selected.', true);

    try {
      if (!state.activeProjectData?.backupsLoaded) {
        showToast('Loading full project data for export...');
        await ensureProjectBackupsLoaded();
      }

      const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
      const pName = project?.['Project Name'] || 'Project';
      const cleanPName = pName.replace(/[^a-zA-Z0-9가-힣_-]/g, '_');

      const wb = new window.ExcelJS.Workbook();
      let sheetCount = 0;

      const calcVisualLen = str => {
        let len = 0;
        for (const ch of String(str || '')) {
          len += /[\u3000-\u9FFF\uAC00-\uD7AF\uFF00-\uFFEF]/.test(ch) ? 2 : 1;
        }
        return len;
      };

      const cellBorder = {
        top: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        left: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        bottom: { style: 'thin', color: { argb: 'FFE2E8F0' } },
        right: { style: 'thin', color: { argb: 'FFE2E8F0' } }
      };
      const headerBorder = {
        top: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        left: { style: 'thin', color: { argb: 'FFCBD5E1' } },
        bottom: { style: 'medium', color: { argb: 'FFCBD5E1' } },
        right: { style: 'thin', color: { argb: 'FFCBD5E1' } }
      };

      const appendSheet = (name, colDefs, dataRows) => {
        const ws = wb.addWorksheet(name, { views: [{ state: 'frozen', ySplit: 1 }] });
        const headers = colDefs.map(c => c.header);

        ws.columns = colDefs.map((c, ci) => {
          let maxLen = calcVisualLen(c.header);
          for (let ri = 0; ri < dataRows.length; ri++) {
            const val = String(dataRows[ri][ci] ?? '');
            for (const line of val.split('\n')) {
              const l = calcVisualLen(line);
              if (l > maxLen) maxLen = l;
            }
          }
          const minW = c.minWidth || 10;
          const maxW = c.maxWidth || 52;
          return { header: c.header, key: `c${ci}`, width: Math.min(Math.max(maxLen + 4, minW), maxW) };
        });

        ws.autoFilter = {
          from: { row: 1, column: 1 },
          to: { row: 1, column: headers.length }
        };

        const headerRow = ws.getRow(1);
        headerRow.height = 24;
        headerRow.eachCell(cell => {
          cell.font = { name: 'Pretendard', size: 10, bold: true, color: { argb: 'FF0F172A' } };
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1F5F9' } };
          cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: false };
          cell.border = headerBorder;
        });

        dataRows.forEach((rowVals, rIdx) => {
          const added = ws.addRow(rowVals);
          added.height = 20;
          added.eachCell({ includeEmpty: true }, (cell, colNum) => {
            const colDef = colDefs[colNum - 1] || {};
            cell.font = { name: 'Pretendard', size: 10, color: { argb: 'FF334155' } };
            cell.alignment = {
              vertical: 'middle',
              horizontal: colDef.align || 'left',
              wrapText: Boolean(colDef.wrap)
            };
            if (rIdx % 2 === 1) {
              cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFFAFAFA' } };
            }
            cell.border = cellBorder;
          });
        });

        sheetCount++;
      };

      // 1. Survey Progress
      const slots = state.submissions
        .filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted')
        .sort(compareSlotsForDisplay);
      const slotRows = slots.map(slot => {
        const hasSub = slot['Status'] === 'Submitted' || slot['Status'] === 'Archived';
        const meta = getSlotDeclarationMeta(slot);
        const effDate = meta.effectiveDate || cleanVal(slot['Effective Date']);
        const smelterText = hasSub ? getSlotSmelterModalText(getSlotSmelterVariant(slot)) : '';
        const qualityText = hasSub ? getSlotQualityLabel(slot) : '';
        return [
          cleanVal(slot['Company Name (Template)']),
          cleanVal(slot['Company Name (Master)']),
          formatSlotVersionNumber(slot['Template Version']),
          meta.scope || '',
          meta.declaredMineralsFull || '',
          effDate,
          cleanVal(slot['Status']),
          smelterText,
          qualityText,
          cleanVal(slot['Remarks'])
        ];
      });
      appendSheet(
        'Survey Progress',
        [
          { header: 'Name (Template)', align: 'left' },
          { header: 'Name (Master)', align: 'left' },
          { header: 'Version', align: 'center', minWidth: 10 },
          { header: 'Scope', align: 'center', minWidth: 12 },
          { header: 'Minerals', align: 'left', minWidth: 14 },
          { header: 'Effective Date', align: 'center', minWidth: 15 },
          { header: 'Status', align: 'center', minWidth: 12 },
          { header: 'Smelter', align: 'left', maxWidth: 56 },
          { header: 'Quality', align: 'center', minWidth: 18 },
          { header: 'Remarks', align: 'left', wrap: true, minWidth: 18 }
        ],
        slotRows
      );

      // 2. Smelters (All by Vendor)
      const allSmelters = getActiveSmelterRows('all');
      appendSheet(
        'Smelters (All by Vendor)',
        [
          { header: 'Reported by (Vendor)', align: 'left' },
          { header: 'Metal', align: 'center', minWidth: 10 },
          { header: 'CID', align: 'center', minWidth: 14 },
          { header: 'DD Status', align: 'center', minWidth: 14 },
          { header: 'CAHRA Basis', align: 'center', minWidth: 14 },
          { header: 'SoCs', align: 'center', minWidth: 12 },
          { header: 'Level', align: 'center', minWidth: 14 },
          { header: 'Standard Facility Name', align: 'left' },
          { header: 'Country', align: 'left', minWidth: 14 }
        ],
        allSmelters.map(r => [
          cleanVal(r.supplierLabel),
          cleanVal(r.metal),
          cleanVal(r.cid),
          cleanVal(r.ddStatus),
          cleanVal(r.cahra),
          MineralsParser.normalizeSocValue(r.socs),
          cleanVal(r.level),
          cleanVal(r.facName),
          cleanVal(r.country)
        ])
      );

      // 3. Smelters (Unique IDs)
      const uniqueSmelters = getActiveSmelterRows('unique');
      appendSheet(
        'Smelters (Unique IDs)',
        [
          { header: 'Metal', align: 'center', minWidth: 10 },
          { header: 'CID', align: 'center', minWidth: 14 },
          { header: 'DD Status', align: 'center', minWidth: 14 },
          { header: 'CAHRA Basis', align: 'center', minWidth: 14 },
          { header: 'SoCs', align: 'center', minWidth: 12 },
          { header: 'Level', align: 'center', minWidth: 14 },
          { header: 'Standard Facility Name', align: 'left' },
          { header: 'Country', align: 'left', minWidth: 14 },
          { header: 'Reported by (Vendor)', align: 'left', maxWidth: 60 }
        ],
        uniqueSmelters.map(r => [
          cleanVal(r.metal),
          cleanVal(r.cid),
          cleanVal(r.liveStatus || r.ddStatus),
          cleanVal(r.cahra),
          MineralsParser.normalizeSocValue(r.socs),
          cleanVal(r.level),
          cleanVal(r.facName),
          cleanVal(r.country),
          `[${(r.suppliersArr || []).length}] ${cleanVal(r.suppliersText)}`
        ])
      );

      // 4. Products (only if data exists)
      const prodRows = getActiveSheetRows('products');
      if (prodRows.length) {
        appendSheet(
          'Products',
          [
            { header: 'Reported by (Vendor)', align: 'left' },
            { header: 'Responder Product Number (*)', align: 'left' },
            { header: 'Responder Product Name', align: 'left' },
            { header: 'Requester Product Number', align: 'left' },
            { header: 'Requester Product Name', align: 'left' },
            { header: 'Comments', align: 'left', wrap: true }
          ],
          prodRows.map(r => [
            cleanVal(r.supplierLabel),
            cleanVal(r.responderPartNum),
            cleanVal(r.responderPartName),
            cleanVal(r.requesterPartNum),
            cleanVal(r.requesterPartName),
            cleanVal(r.comments)
          ])
        );
      }

      // 5. Mines (only if data exists)
      const mineRows = getActiveSheetRows('mines');
      if (mineRows.length) {
        appendSheet(
          'Mines',
          [
            { header: 'Reported by (Vendor)', align: 'left' },
            { header: 'Metal', align: 'center', minWidth: 10 },
            { header: 'Name of Smelter(s) sourcing from this Mine Facility', align: 'left' },
            { header: 'Mine Facility (Site) Name', align: 'left' },
            { header: 'Mine Identification (e.g. CID)', align: 'center' },
            { header: 'DD Status', align: 'center', minWidth: 14 },
            { header: 'Mine Facility Country', align: 'left' },
            { header: 'Mine Facility Contact Name', align: 'left' },
            { header: 'Mine Facility Contact Email', align: 'left' },
            { header: 'Comments', align: 'left', wrap: true }
          ],
          mineRows.map(r => [
            cleanVal(r.supplierLabel),
            cleanVal(r.metal),
            cleanVal(r.smelterName),
            cleanVal(r.mineName),
            cleanVal(r.mineId),
            cleanVal(r.ddStatus),
            cleanVal(r.country),
            cleanVal(r.contactName),
            cleanVal(r.contactEmail),
            cleanVal(r.comments)
          ])
        );
      }

      // 6. Battery SC (only if data exists)
      const bscRows = getActiveSheetRows('batterySc');
      if (bscRows.length) {
        appendSheet(
          'Battery SC',
          [
            { header: 'Reported by (Vendor)', align: 'left' },
            { header: 'EB1', align: 'center', minWidth: 10 },
            { header: 'Battery Supply Chain Stage (*)', align: 'left' },
            { header: 'Materials', align: 'left' },
            { header: 'Facility Name', align: 'left' },
            { header: 'Facility ID', align: 'center' },
            { header: 'DD Status', align: 'center', minWidth: 14 },
            { header: 'Contact Name', align: 'left' },
            { header: 'Contact Email', align: 'left' },
            { header: 'Associated Smelters', align: 'left' },
            { header: 'Comments', align: 'left', wrap: true }
          ],
          bscRows.map(r => [
            cleanVal(r.supplierLabel),
            cleanVal(r.eb1Answer),
            cleanVal(r.stage),
            cleanVal(r.materials),
            cleanVal(r.facilityName),
            cleanVal(r.facilityId),
            cleanVal(r.ddStatus),
            cleanVal(r.contactName),
            cleanVal(r.contactEmail),
            cleanVal(r.associatedSmelters),
            cleanVal(r.comments)
          ])
        );
      }

      const fileName = `${cleanPName}_Export_${getKstDateOnly().replace(/-/g, '')}.xlsx`;
      const buffer = await wb.xlsx.writeBuffer();
      const blob = new Blob([buffer], { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' });
      if (typeof window.saveAs === 'function') {
        window.saveAs(blob, fileName);
      } else {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = fileName;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        setTimeout(() => URL.revokeObjectURL(url), 1000);
      }
      showToast(`Exported project workbook (${sheetCount} sheets) to Excel.`);
    } catch (e) {
      showToast(`[Export Error] ${e.message}`, true);
    }
  }

  function copyCidsFromContainer(selector) {
    const cids = Array.from(document.querySelectorAll(`${selector} .clickable-cid`))
      .map(el => el.getAttribute('data-cid') || el.textContent.trim())
      .filter(t => t && t !== '-');
    if (!cids.length) return showToast('No CIDs to copy.', true);
    copyTextToClipboard(cids.join('\n')).then(() => showToast(`Copied ${cids.length} CIDs to clipboard!`));
  }

  const copyUniqueCidsOnly = () => copyCidsFromContainer('#mineralsUniqueSmeltersTable tbody tr');

  async function copyTableRows(selector, headers, btnId, label) {
    const rowsData = [];
    document.querySelectorAll(selector).forEach(tr => {
      const cells = Array.from(tr.querySelectorAll('td')).map(td => {
        const badgeEl = td.querySelector('.clickable-cid');
        return badgeEl?.getAttribute('data-cid') || td.textContent.trim().replace(/\s+/g, ' ');
      });
      if (cells.length === headers.length) rowsData.push(cells);
    });
    if (!rowsData.length) return showToast('No records to copy.', true);
    const ok = await MineralsParser.copyFormattedTable(headers, rowsData, document.getElementById(btnId), '📑 Copy (All)');
    if (ok) showToast(`Copied ${rowsData.length} ${label}!`);
  }

  const copyUniqueSmeltersAll = () => copyTableRows(
    '#mineralsUniqueSmeltersTable tbody tr',
    ['Metal', 'CID', 'DD Status', 'CAHRA Basis', 'SoCs', 'Level', 'Standard Facility Name', 'Country', 'Reported By (Vendor)'],
    'btnCopyUniqueAll', 'records formatted for Email'
  );

  const copyModalAll = () => copyTableRows(
    '#minVerifModalTableBody tr',
    ['Metal', 'CID', 'DD Status', 'CAHRA Basis', 'SoCs', 'Level', 'Standard Facility Name', 'Country'],
    'btnCopyModalAll', 'inspection records'
  );

  function updateProjectSubTabBadges() {
    const slots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted' && s['Status'] !== 'Archived');
    let totalReported = 0;
    const uniqueSet = new Set();
    slots.filter(s => s['Status'] === 'Submitted').forEach(s => {
      const cids = Array.isArray(s['Reported CIDs']) ? s['Reported CIDs'] : [];
      totalReported += cids.length;
      cids.forEach(c => uniqueSet.add(String(c).toUpperCase()));
    });
    const setBadge = (id, val) => { const el = document.getElementById(id); if (el) el.textContent = val; };
    setBadge('badgeProjSlotsCount', slots.length);
    setBadge('badgeProjSmeltersCount', uniqueSet.size);
    setBadge('badgeProjAllSmeltersCount', totalReported);
    setBadge('badgeProjUniqueSmeltersCount', uniqueSet.size);

    const setOptionalTabState = (btnId, count, loaded) => {
      const btn = document.getElementById(btnId);
      if (!btn) return;
      const isActive = loaded && count > 0;
      btn.classList.toggle('is-inactive', !isActive);
      if (isActive) {
        btn.removeAttribute('aria-disabled');
        btn.removeAttribute('data-tooltip');
      } else {
        btn.setAttribute('aria-disabled', 'true');
        if (loaded) btn.setAttribute('data-tooltip', 'No data available');
        else btn.removeAttribute('data-tooltip');
      }
    };

    if (state.activeProjectData?.backupsLoaded) {
      const productsCount = getActiveSheetRows('products').length;
      const minesCount = getActiveSheetRows('mines').length;
      const batteryScCount = getActiveSheetRows('batterySc').length;
      setBadge('badgeProjProductsCount', productsCount);
      setBadge('badgeProjMinesCount', minesCount);
      setBadge('badgeProjBatteryScCount', batteryScCount);
      setOptionalTabState('btnProjTabProducts', productsCount, true);
      setOptionalTabState('btnProjTabMines', minesCount, true);
      setOptionalTabState('btnProjTabBatterySc', batteryScCount, true);

      const optionalCounts = { products: productsCount, mines: minesCount, batterySc: batteryScCount };
      if (Object.prototype.hasOwnProperty.call(optionalCounts, state.activeProjectSubTab) && optionalCounts[state.activeProjectSubTab] === 0) {
        switchProjectSubTab('slots', document.getElementById('btnProjTabSlots'));
      }
    } else {
      setBadge('badgeProjProductsCount', '-');
      setBadge('badgeProjMinesCount', '-');
      setBadge('badgeProjBatteryScCount', '-');
      setOptionalTabState('btnProjTabProducts', 0, false);
      setOptionalTabState('btnProjTabMines', 0, false);
      setOptionalTabState('btnProjTabBatterySc', 0, false);
    }
  }

  // ==========================================
  // 7. MRT EXCEL UPLOAD (SUPABASE STORAGE + DB UPSERT)
  // ==========================================
  function setupDropZoneEvents() {
    const dropZone = document.getElementById('mineralsDropZone');
    if (!dropZone) return;
    ['dragenter', 'dragover'].forEach(ev => dropZone.addEventListener(ev, e => {
      e.preventDefault(); e.stopPropagation();
      dropZone.style.borderColor = 'var(--primary-green)';
      dropZone.style.backgroundColor = 'var(--primary-green-subtle)';
    }));
    ['dragleave', 'drop'].forEach(ev => dropZone.addEventListener(ev, e => {
      e.preventDefault(); e.stopPropagation();
      dropZone.style.borderColor = ''; dropZone.style.backgroundColor = '';
    }));
    dropZone.addEventListener('drop', e => {
      if (e.dataTransfer?.files?.length) handleIncomingMrtFiles(e.dataTransfer.files, state.uploadTargetSlotId);
    });
  }

  function handleFileInputChange(e) {
    if (e.target.files?.length) handleIncomingMrtFiles(e.target.files, state.uploadTargetSlotId);
    e.target.value = '';
    const inp = document.getElementById('mineralsFileInput');
    if (inp) inp.multiple = true;
  }

  function triggerSlotFileUpload(slotId) {
    if (guardDemoWrite()) return;
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (!project) return;
    if (project['Status'] === 'Completed') return showToast('Completed project is locked. Upload is not permitted.', true);

    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;
    state.uploadTargetSlotId = slotId;

    const targetLabel = cleanVal(slot['Company Name (Master)']) || cleanVal(slot['Company Name (Template)']) || slotId;
    const currentFile = cleanVal(slot['File Name']);

    let modal = document.getElementById('modalMineralsSlotReplaceUpload');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsSlotReplaceUpload';
      modal.className = 'modal-overlay';
      modal.onclick = e => {
        if (e.target.id === 'modalMineralsSlotReplaceUpload') {
          modal.style.display = 'none';
          state.uploadTargetSlotId = null;
        }
      };
      modal.innerHTML = `
        <div class="modal-card" style="max-width:500px; width:92%;" onclick="event.stopPropagation()">
          <div class="modal-header-row">
            <h3 class="modal-title-text">🔄 Replace / Re-upload File</h3>
            <button type="button" class="drawer-close" id="btnCloseSlotReplaceModal">&times;</button>
          </div>
          <div class="text-xs text-muted mb-3" id="lblSlotReplaceTarget"></div>
          <div id="slotReplaceDropZone" class="ew-dropzone">
            <div class="ew-dropzone-icon">📥</div>
            <div class="ew-dropzone-title" id="slotReplaceDropTitle">Drag &amp; drop Excel file here (.xlsx, .xls)</div>
            <div class="ew-dropzone-sub">or click to browse file from your computer</div>
            <input type="file" id="inpSlotReplaceFile" accept=".xlsx, .xls" style="display:none;">
          </div>
          <div class="modal-footer-row">
            <button type="button" class="btn-action-soft" id="btnCancelSlotReplaceModal">Cancel</button>
          </div>
        </div>`;
      document.body.appendChild(modal);

      const closeModal = () => { modal.style.display = 'none'; state.uploadTargetSlotId = null; };
      modal.querySelector('#btnCloseSlotReplaceModal').onclick = closeModal;
      modal.querySelector('#btnCancelSlotReplaceModal').onclick = closeModal;

      const dz = modal.querySelector('#slotReplaceDropZone');
      const fileInp = modal.querySelector('#inpSlotReplaceFile');
      dz.onclick = () => fileInp.click();

      const processPickedFile = file => {
        if (!file) return;
        const sid = state.uploadTargetSlotId;
        modal.style.display = 'none';
        if (sid) handleIncomingMrtFile(file, sid);
      };

      fileInp.onchange = e => {
        const f = e.target.files?.[0];
        e.target.value = '';
        processPickedFile(f);
      };

      ['dragenter', 'dragover'].forEach(ev => dz.addEventListener(ev, e => {
        e.preventDefault(); e.stopPropagation();
        dz.classList.add('is-dragover');
      }));
      ['dragleave', 'drop'].forEach(ev => dz.addEventListener(ev, e => {
        e.preventDefault(); e.stopPropagation();
        dz.classList.remove('is-dragover');
      }));
      dz.addEventListener('drop', e => {
        const f = e.dataTransfer?.files?.[0];
        if (f) processPickedFile(f);
      });
    }

    const lbl = modal.querySelector('#lblSlotReplaceTarget');
    if (lbl) {
      lbl.innerHTML = `Target Vendor: <strong class="text-main">${escapeHtml(targetLabel)}</strong>${currentFile ? `<br>Current File: <span class="font-mono">${escapeHtml(currentFile)}</span>` : ''}`;
    }
    const titleEl = modal.querySelector('#slotReplaceDropTitle');
    if (titleEl) titleEl.textContent = `Drag & drop ${project['Scope'] || 'RMI'} Excel file here (.xlsx, .xls)`;

    modal.style.display = 'flex';
  }

  async function handleIncomingMrtFiles(fileList, forcedSlotId = null) {
    const files = Array.from(fileList || []);
    const targetSlot = files.length === 1 ? forcedSlotId : null;
    for (let i = 0; i < files.length; i++) {
      if (files.length > 1) updateSyncBadge(`Uploading (${i + 1}/${files.length})...`);
      await handleIncomingMrtFile(files[i], targetSlot);
    }
  }

  async function handleIncomingMrtFile(file, forcedSlotId = null) {
    if (guardDemoWrite()) return;
    if (isMrtUploading) return;
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (!project) return showToast('No active project found.', true);
    if (project['Status'] === 'Completed') return showToast('Completed project is locked. Upload is not permitted.', true);

    isMrtUploading = true;
    updateSyncBadge('Parsing Excel...');
    let uploadedStoragePath = '';

    try {
      const sb = getSb();
      const targetCompanyId = project['Company ID'] || getUserContext().companyId;
      const parsed = await MineralsParser.parseMrtFile(file, project['Scope'], window.consolidatedDataStore || []);

      let targetSlotId = forcedSlotId;
      let archiveTargetSlot = null;
      let suggestedMasterName = '';
      let inheritedRemarks = '';

      if (targetSlotId) {
        const forcedSlot = state.submissions.find(s => s['Slot ID'] === targetSlotId);
        if (forcedSlot && forcedSlot['Status'] === 'Submitted') {
          archiveTargetSlot = forcedSlot;
          targetSlotId = (await allocateEntityIds('SUB', 1))[0];
          suggestedMasterName = forcedSlot['Company Name (Master)'] || '';
          inheritedRemarks = forcedSlot['Remarks'] || '';
        }
      } else {
        const parsedCompName = trimVal(parsed.summary.companyNameTemplate);
        const projectSlots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted' && s['Status'] !== 'Archived');

        // 1. Check Pending slots (by Master Name)
        const pendingSlots = projectSlots.filter(s => s['Status'] === 'Pending');
        const pendingMatch = parsedCompName ? findBestCompanyMatch(parsedCompName, pendingSlots, s => s['Company Name (Master)'] || s['Company Name (Template)']) : null;

        if (pendingMatch?.level === 'exact') {
          targetSlotId = pendingMatch.item['Slot ID'];
        } else if (pendingMatch?.level === 'similar') {
          const mapToPending = await askConfirm(
            'Match Existing Pending Slot?',
            `Uploaded company: [${parsedCompName}]\nExisting Pending slot: [${pendingMatch.name}]\n\nMap and upload [${file.name}] to this Pending slot?`
          );
          if (mapToPending) targetSlotId = pendingMatch.item['Slot ID'];
        }

        // 2. Check Submitted slots (by both Template Name & Master Name, exact or similar)
        if (!targetSlotId && parsedCompName) {
          const submittedSlots = projectSlots.filter(s => s['Status'] === 'Submitted');
          const tmplMatch = findBestCompanyMatch(parsedCompName, submittedSlots, s => s['Company Name (Template)']);
          const masterMatch = findBestCompanyMatch(parsedCompName, submittedSlots, s => s['Company Name (Master)']);
          let dupMatch = tmplMatch;
          if (masterMatch && (!dupMatch || (masterMatch.level === 'exact' && dupMatch.level !== 'exact') || (masterMatch.level === dupMatch.level && masterMatch.score > dupMatch.score))) {
            dupMatch = masterMatch;
          }
          if (dupMatch) {
            const dupLabel = dupMatch.item['Company Name (Master)'] || dupMatch.item['Company Name (Template)'] || dupMatch.name;
            const action = await askSubmissionConflictAction({
              fileName: file.name,
              uploadedCompany: parsedCompName,
              existingLabel: dupLabel
            });
            if (action === 'cancel') {
              updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
              showToast('Upload cancelled.');
              return;
            }
            if (action === 'archive') {
              archiveTargetSlot = dupMatch.item;
              targetSlotId = (await allocateEntityIds('SUB', 1))[0];
              suggestedMasterName = dupMatch.item['Company Name (Master)'] || '';
              inheritedRemarks = dupMatch.item['Remarks'] || '';
            }
          }
        }

        // 3. New slot -> suggest Master Vendor mapping if a match exists in Vendor Master
        if (!targetSlotId) {
          targetSlotId = (await allocateEntityIds('SUB', 1))[0];
          if (parsedCompName) {
            const activeVendors = getProjectScopedVendors().filter(v => v['Status'] === 'Active');
            const vndMatch = findBestCompanyMatch(parsedCompName, activeVendors, v => v['Vendor Name (Master)'] || v['Master Vendor Name']);
            if (vndMatch) {
              const acceptMap = await askConfirm(
                'Suggested Master Vendor Mapping',
                `Uploaded company: [${parsedCompName}]\nMatched Master Vendor: [${vndMatch.name}]\n\nMap this new submission to [${vndMatch.name}]?`
              );
              if (acceptMap) suggestedMasterName = vndMatch.name;
            }
          }
        }
      }

      const existingSlot = state.submissions.find(s => s['Slot ID'] === targetSlotId);
      const oldStoragePath = existingSlot?.['Storage Path'] || '';
      const currentMaster = existingSlot?.['Company Name (Master)'] || suggestedMasterName || '';
      const currentRemarks = existingSlot?.['Remarks'] || inheritedRemarks || '';

      updateSyncBadge('Uploading File...');
      const ext = (file.name.match(/\.(xlsx|xls)$/i) || ['.xlsx'])[0].toLowerCase();
      const slug = str => String(str || '').replace(/[^a-zA-Z0-9_-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
      const folderName = slug(project['Project Name']) ? `${slug(project['Project Name'])}_${state.activeProjectId}` : state.activeProjectId;
      const fileSlug = slug(currentMaster || parsed.summary.companyNameTemplate) ? `${slug(currentMaster || parsed.summary.companyNameTemplate)}_${targetSlotId}` : targetSlotId;
      const newStoragePath = `${targetCompanyId}/${folderName}/${fileSlug}${ext}`;
      const mime = ext === '.xls' ? 'application/vnd.ms-excel' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

      const { error: uploadErr } = await sb.storage.from(STORAGE_BUCKET).upload(newStoragePath, new Blob([file], { type: mime }), { upsert: true, contentType: mime });
      if (uploadErr) throw new Error(`Storage upload failed: ${uploadErr.message}`);
      uploadedStoragePath = newStoragePath;

      updateSyncBadge('Saving to DB...');
      const declSummary = MineralsParser.extractDeclarationSummary(parsed.fullBackup, parsed.summary.scopeClass || '');
      const qualityEval = MineralsParser.evaluateQuality(parsed.fullBackup, parsed.fullBackup.uploadedAt, parsed.summary.scopeClass || '');
      const { data: savedRow, error: dbErr } = await sb
        .from('ws_minerals_submissions')
        .upsert({
          id: targetSlotId, company_id: targetCompanyId, project_id: state.activeProjectId,
          company_name_template: parsed.summary.companyNameTemplate, company_name_master: currentMaster,
          template_version: parsed.summary.templateVersion, scope_class: parsed.summary.scopeClass || '',
          status: 'Submitted', smelter_verification: parsed.summary.verificationResult,
          quality_status: qualityEval.overall, effective_date: declSummary.effectiveDate || '',
          reported_smelters_count: parsed.summary.smelterCount, reported_cids: parsed.summary.cids,
          issue_details: parsed.summary.issueDetails || [], file_name: file.name,
          storage_path: newStoragePath, full_backup: parsed.fullBackup, remarks: currentRemarks
        }, { onConflict: 'id' })
        .select(SUBMISSION_SELECT_COLS)
        .single();

      if (dbErr) {
        await sb.storage.from(STORAGE_BUCKET).remove([newStoragePath]).catch(() => {});
        throw new Error(`Database save failed: ${dbErr.message}`);
      }

      if (archiveTargetSlot) {
        const { error: archErr } = await sb.from('ws_minerals_submissions')
          .update({ status: 'Archived' })
          .eq('id', archiveTargetSlot['Slot ID']);
        if (archErr) throw new Error(`Failed to archive previous submission: ${archErr.message}`);
        archiveTargetSlot['Status'] = 'Archived';
      } else if (oldStoragePath && oldStoragePath !== newStoragePath) {
        sb.storage.from(STORAGE_BUCKET).remove([oldStoragePath]).catch(() => {});
      }

      const mapped = mapSubmissionRow(savedRow, project['Project Name']);
      if (state.activeProjectData?.backupsBySlotId) state.activeProjectData.backupsBySlotId[targetSlotId] = parsed.fullBackup;
      const idx = state.submissions.findIndex(s => s['Slot ID'] === targetSlotId);
      if (idx !== -1) state.submissions[idx] = mapped;
      else state.submissions.push(mapped);

      invalidateSmelterAggregationCache();
      renderSlotsTable();
      if (state.activeProjectSubTab !== 'slots') renderActiveProjectTab();
      showToast(archiveTargetSlot
        ? `Uploaded ${parsed.summary.companyNameTemplate} (Previous submission archived)`
        : `Uploaded ${parsed.summary.companyNameTemplate} (${parsed.summary.verificationResult})`);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);
    } catch (err) {
      if (uploadedStoragePath) getSb().storage.from(STORAGE_BUCKET).remove([uploadedStoragePath]).catch(() => {});
      showToast(`[Upload Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    } finally {
      isMrtUploading = false;
      state.uploadTargetSlotId = null;
    }
  }

  // ==========================================
  // 8. SLOT, PROJECT & VENDOR MODALS
  // ==========================================
  function getProjectScopedVendors() {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const targetCompId = project?.['Company ID'] || getUserContext().companyId;
    return state.vendors.filter(v => !v['Company ID'] || v['Company ID'] === targetCompId);
  }

  function openAddSlotModal() {
    if (guardDemoWrite()) return;
    if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') {
      return showToast('Completed project is locked. Cannot add vendor.', true);
    }
    let modal = document.getElementById('modalMineralsAddSlot');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsAddSlot';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:540px; width:95%; padding:18px 22px;">
          <div class="modal-header-row"><div class="modal-title-wrap"><span>🎯</span><h3 class="modal-title-text">Add Vendor to the Project</h3></div><button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsAddSlot').style.display='none'">&times;</button></div>
          <div class="mb-2"><input type="text" id="inpAddSlotSearchVendor" class="auth-input-field" placeholder="Search Vendor Name or Code..." oninput="MineralsSuite.filterAddSlotVendorList(this.value)"></div>
          <div class="table-wrapper" style="flex:1; max-height:360px; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table"><colgroup><col style="width:55%;"><col style="width:33%;"><col style="width:12%;"></colgroup>
              <thead><tr><th class="data-table-th">Vendor Name (Master)</th><th class="data-table-th">Vendor Code (Internal)</th><th class="data-table-th"><input type="checkbox" id="chkAddSlotSelectAll" onchange="MineralsSuite.toggleAddSlotSelectAll(this.checked)" title="Select / Deselect All"></th></tr></thead>
              <tbody id="tblAddSlotVendorBody"></tbody>
            </table>
          </div>
          <div class="modal-footer-row flex-between"><span id="lblAddSlotSelectedCount" class="text-sm font-semibold text-info">0 vendor(s) selected</span><div class="flex-start gap-2"><button type="button" class="btn-action-soft" onclick="document.getElementById('modalMineralsAddSlot').style.display='none'">Cancel</button><button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitAddSlotModal()">+ Add Selected Vendor(s)</button></div></div>
        </div>`;
      document.body.appendChild(modal);
    }
    document.getElementById('inpAddSlotSearchVendor').value = '';
    const chk = document.getElementById('chkAddSlotSelectAll'); if (chk) chk.checked = false;
    renderAddSlotVendorList('');
    updateAddSlotSelectedCount();
    modal.style.display = 'flex';
  }

  function filterAddSlotVendorList(query) {
    clearTimeout(filterDebounceTimers.addSlotVendor);
    filterDebounceTimers.addSlotVendor = setTimeout(() => renderAddSlotVendorList(query), 120);
  }

  function renderAddSlotVendorList(query) {
    const tbody = document.getElementById('tblAddSlotVendorBody');
    if (!tbody) return;
    const q = trimVal(query).toLowerCase();
    const existingSet = new Set(state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted' && s['Status'] !== 'Archived').map(s => trimVal(s['Company Name (Master)']).toLowerCase()));

    tbody.innerHTML = getProjectScopedVendors().filter(v => v['Status'] === 'Active').map(v => {
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = v['Vendor Code (Internal)'] || v['Internal Code'] || '';
      if (q && !vName.toLowerCase().includes(q) && !vCode.toLowerCase().includes(q)) return '';
      const added = existingSet.has(vName.toLowerCase());
      return `
        <tr style="${added ? 'background-color:#f8fafc;' : ''}">
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px; color:${added ? '#94a3b8' : '#0f172a'};" title="${escapeHtmlAttr(vName)}">${escapeHtml(vName)} ${added ? '<span class="text-xs text-muted">(Already Added)</span>' : ''}</td>
          <td class="data-cell cell-center font-mono text-xs" style="color:${added ? '#cbd5e1' : '#475569'};">${escapeHtml(vCode || '-')}</td>
          <td class="data-cell cell-center"><input type="checkbox" class="chk-add-slot-item" value="${escapeHtmlAttr(vName)}" ${added ? 'disabled' : ''} onchange="MineralsSuite.updateAddSlotSelectedCount()"></td>
        </tr>`;
    }).join('') || '<tr><td colspan="3" class="empty-state-row text-sm">No matching active vendors found in Master Pool.</td></tr>';
  }

  function toggleAddSlotSelectAll(checked) {
    document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:not(:disabled)').forEach(chk => { chk.checked = checked; });
    updateAddSlotSelectedCount();
  }

  function updateAddSlotSelectedCount() {
    const lbl = document.getElementById('lblAddSlotSelectedCount');
    if (lbl) lbl.textContent = `${document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:checked').length} vendor(s) selected`;
  }

  async function submitAddSlotModal() {
    const selected = Array.from(document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:checked')).map(c => c.value.trim()).filter(Boolean);
    if (!selected.length) return showToast('Please select at least one vendor.', true);
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (!project) return;

    document.getElementById('modalMineralsAddSlot').style.display = 'none';
    updateSyncBadge('Adding Vendors...');

    try {
      const ids = await allocateEntityIds('SUB', selected.length);
      const { data: inserted, error } = await getSb().from('ws_minerals_submissions')
        .insert(selected.map((vendorName, i) => ({
          id: ids[i], company_id: project['Company ID'] || getUserContext().companyId, project_id: state.activeProjectId,
          company_name_template: '', company_name_master: vendorName, template_version: '', scope_class: '',
          status: 'Pending', smelter_verification: '', quality_status: '', effective_date: '', reported_smelters_count: 0, reported_cids: [], issue_details: [],
          file_name: '', storage_path: '', remarks: ''
        })))
        .select(SUBMISSION_SELECT_COLS);
      if (error) throw error;

      (inserted || []).forEach(r => state.submissions.push(mapSubmissionRow(r, project['Project Name'])));
      invalidateSmelterAggregationCache();
      renderSlotsTable();
      showToast(`Added ${selected.length} vendor(s) to project slots.`);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);
    } catch (err) {
      showToast(`[Add Vendor Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    }
  }

  function editSlotMasterMapping(slotId) {
    if (guardDemoWrite()) return;
    if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') {
      return showToast('Completed project is locked. Master vendor mapping cannot be modified.', true);
    }
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    const currentMaster = trimVal(slot['Company Name (Master)']);
    const isActive = getProjectScopedVendors().some(v => v['Status'] === 'Active' && trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']).toLowerCase() === currentMaster.toLowerCase());
    selectedMappingVendorName = isActive ? currentMaster : '';

    let modal = document.getElementById('modalMineralsEditMapping');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsEditMapping';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:520px; width:95%; padding:18px 22px;">
          <div class="modal-header-row"><div class="modal-title-wrap"><span>✏️</span><h3 class="modal-title-text">Map Master Vendor</h3></div><button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsEditMapping').style.display='none'">&times;</button></div>
          <div class="mb-2"><label class="text-sm font-semibold text-muted mb-1" style="display:block;">Select from Vendor Master</label><input type="text" id="inpEditMappingSearch" class="auth-input-field" placeholder="Search Vendor Name or Code..." oninput="MineralsSuite.filterMappingVendorList(this.value)"></div>
          <div class="table-wrapper" style="flex:1; max-height:320px; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table"><colgroup><col style="width:60%;"><col style="width:40%;"></colgroup>
              <thead><tr><th class="data-table-th">Vendor Name (Master)</th><th class="data-table-th">Vendor Code (Internal)</th></tr></thead>
              <tbody id="tblEditMappingVendorBody"></tbody>
            </table>
          </div>
          <div class="modal-footer-row flex-between"><div class="flex-start gap-2"><span id="lblSelectedMappingName" class="text-sm font-semibold text-info">Selected: None</span><button type="button" class="btn-action-soft" onclick="MineralsSuite.clearMappingSelection()">Unmap</button></div><div class="flex-start gap-2"><button type="button" class="btn-action-soft" onclick="document.getElementById('modalMineralsEditMapping').style.display='none'">Cancel</button><button type="button" class="btn-act btn-save-all" id="btnSubmitMappingModal">Apply Mapping</button></div></div>
        </div>`;
      document.body.appendChild(modal);
    }
    document.getElementById('inpEditMappingSearch').value = '';
    renderMappingVendorList('');
    updateMappingSelectionUI();

    document.getElementById('btnSubmitMappingModal').onclick = async () => {
      try {
        const { error } = await getSb().from('ws_minerals_submissions').update({ company_name_master: selectedMappingVendorName }).eq('id', slotId);
        if (error) throw error;
        slot['Company Name (Master)'] = selectedMappingVendorName;
        invalidateSmelterAggregationCache();
        renderSlotsTable();
        if (state.activeProjectSubTab !== 'slots') renderActiveProjectTab();
        modal.style.display = 'none';
        showToast(selectedMappingVendorName ? `Master vendor mapped to [${selectedMappingVendorName}]` : 'Master mapping cleared.');
      } catch (err) { showToast(`[Mapping Error] ${err.message}`, true); }
    };
    modal.style.display = 'flex';
  }

  function filterMappingVendorList(query) {
    clearTimeout(filterDebounceTimers.mappingVendor);
    filterDebounceTimers.mappingVendor = setTimeout(() => renderMappingVendorList(query), 120);
  }

  function renderMappingVendorList(query) {
    const tbody = document.getElementById('tblEditMappingVendorBody');
    if (!tbody) return;
    const q = trimVal(query).toLowerCase();
    tbody.innerHTML = getProjectScopedVendors().filter(v => v['Status'] === 'Active').map(v => {
      const vName = trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']);
      const vCode = trimVal(v['Vendor Code (Internal)'] || v['Internal Code']);
      if (q && !vName.toLowerCase().includes(q) && !vCode.toLowerCase().includes(q)) return '';
      const sel = selectedMappingVendorName && selectedMappingVendorName.toLowerCase() === vName.toLowerCase();
      return `
        <tr style="cursor:pointer; ${sel ? 'background-color:#e0f2fe;' : ''}" data-vendor="${escapeHtmlAttr(vName)}" onclick="MineralsSuite.selectMappingVendor(this.getAttribute('data-vendor'))">
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:12px; color:${sel ? '#0284c7' : '#0f172a'};" title="${escapeHtmlAttr(vName)}">${sel ? '✓ ' : ''}${escapeHtml(vName)}</td>
          <td class="data-cell cell-center font-mono text-xs text-muted">${escapeHtml(vCode || '-')}</td>
        </tr>`;
    }).join('') || '<tr><td colspan="2" class="empty-state-row text-sm">No active master vendors available.</td></tr>';
  }

  function selectMappingVendor(vName) { selectedMappingVendorName = vName; renderMappingVendorList(document.getElementById('inpEditMappingSearch')?.value || ''); updateMappingSelectionUI(); }
  function clearMappingSelection() { selectMappingVendor(''); }
  function updateMappingSelectionUI() {
    const lbl = document.getElementById('lblSelectedMappingName');
    if (lbl) { lbl.textContent = selectedMappingVendorName ? `Selected: ${selectedMappingVendorName}` : 'Selected: None (Unmapped)'; lbl.style.color = selectedMappingVendorName ? '#0284c7' : '#94a3b8'; }
  }

  function bindSlotRemarksInlineEvents(tbody) {
    if (!tbody || tbody.dataset.inlineRemarksBound === '1') return;
    tbody.dataset.inlineRemarksBound = '1';
    tbody.addEventListener('click', (e) => {
      const displayEl = e.target.closest('.ms-inline-remarks-display');
      if (displayEl) activateSlotRemarksInlineEditor(displayEl);
    });
    tbody.addEventListener('input', (e) => {
      if (e.target.classList.contains('ms-inline-remarks-editor')) autoResizeSlotRemarksTextarea(e.target);
    });
    tbody.addEventListener('keydown', (e) => {
      if (!e.target.classList.contains('ms-inline-remarks-editor')) return;
      if (e.key === 'Escape') { e.preventDefault(); cancelSlotRemarksInlineEdit(e.target); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
    });
    tbody.addEventListener('focusout', (e) => {
      if (e.target.classList.contains('ms-inline-remarks-editor')) saveSlotRemarksInlineEdit(e.target);
    });
    tbody.addEventListener('dragover', (e) => {
      if (!e.dataTransfer?.types?.includes('Files')) return;
      if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') return;
      const tr = e.target.closest('tr[data-sid]');
      if (!tr || tr.getAttribute('data-archived') === '1') return;
      e.preventDefault(); e.stopPropagation();
      tbody.querySelectorAll('tr.ms-slot-row-dragover').forEach(r => { if (r !== tr) r.classList.remove('ms-slot-row-dragover'); });
      tr.classList.add('ms-slot-row-dragover');
    });
    tbody.addEventListener('dragleave', (e) => {
      const tr = e.target.closest('tr[data-sid]');
      if (tr && !tr.contains(e.relatedTarget)) tr.classList.remove('ms-slot-row-dragover');
    });
    tbody.addEventListener('drop', (e) => {
      const tr = e.target.closest('tr[data-sid]');
      tbody.querySelectorAll('tr.ms-slot-row-dragover').forEach(r => r.classList.remove('ms-slot-row-dragover'));
      if (!tr || tr.getAttribute('data-archived') === '1' || !e.dataTransfer?.files?.length) return;
      if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') return;
      e.preventDefault(); e.stopPropagation();
      const sid = tr.getAttribute('data-sid');
      if (sid) handleIncomingMrtFile(e.dataTransfer.files[0], sid);
    });
  }

  function autoResizeSlotRemarksTextarea(el) {
    if (!el) return;
    el.style.height = '0px';
    el.style.height = `${Math.max(24, el.scrollHeight)}px`;
  }

  function activateSlotRemarksInlineEditor(displayEl) {
    if (!displayEl || guardDemoWrite()) return;
    if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') return;
    const slotId = displayEl.getAttribute('data-sid');
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    const td = displayEl.closest('td');
    const badge = td?.querySelector('.ms-inline-save-badge');
    if (badge) badge.textContent = '';
    if (td) td.classList.add('is-editing');

    const ta = document.createElement('textarea');
    ta.className = 'ms-inline-remarks-editor';
    ta.rows = 1;
    ta.spellcheck = false;
    ta.dataset.sid = slotId;
    ta.title = 'Auto-saves on blur or Ctrl+Enter (Esc to cancel)';
    ta.value = cleanVal(slot['Remarks']);

    displayEl.replaceWith(ta);
    autoResizeSlotRemarksTextarea(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function restoreSlotRemarksDisplayView(ta, slot, badgeText = '') {
    if (!ta?.parentNode) return;
    const td = ta.closest('td');
    if (td) td.classList.remove('is-editing');
    const remarks = cleanVal(slot['Remarks']);
    const div = document.createElement('div');
    div.className = 'ms-inline-remarks-display';
    div.dataset.sid = slot['Slot ID'];
    div.title = remarks || 'Click to edit';
    div.textContent = remarks;
    ta.replaceWith(div);

    const badge = td?.querySelector('.ms-inline-save-badge');
    if (badge) {
      badge.textContent = badgeText;
      if (badgeText === '✓ Saved') {
        setTimeout(() => { if (badge.textContent === '✓ Saved') badge.textContent = ''; }, 1800);
      }
    }
  }

  function cancelSlotRemarksInlineEdit(ta) {
    if (!ta) return;
    ta.dataset.cancelled = '1';
    const slot = state.submissions.find(s => s['Slot ID'] === ta.getAttribute('data-sid'));
    if (slot) restoreSlotRemarksDisplayView(ta, slot, '');
  }

  async function saveSlotRemarksInlineEdit(el) {
    if (!el || el.dataset.cancelled === '1' || el.dataset.saving === '1') return;
    const slotId = el.getAttribute('data-sid');
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    const newRemarks = trimVal(el.value);
    if (newRemarks === cleanVal(slot['Remarks'])) return restoreSlotRemarksDisplayView(el, slot, '');

    el.dataset.saving = '1';
    el.disabled = true;
    const badge = el.closest('td')?.querySelector('.ms-inline-save-badge');
    if (badge) badge.textContent = 'Saving...';

    try {
      const { error } = await getSb().from('ws_minerals_submissions').update({ remarks: newRemarks }).eq('id', slotId);
      if (error) throw error;
      slot['Remarks'] = newRemarks;
      restoreSlotRemarksDisplayView(el, slot, '✓ Saved');
    } catch (err) {
      restoreSlotRemarksDisplayView(el, slot, '');
      showToast(`[Remarks Error] ${err.message}`, true);
    }
  }

  function deleteSlot(slotId) {
    if (guardDemoWrite()) return;
    if (state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed') {
      return showToast('Completed project is locked. Slot deletion is not permitted.', true);
    }
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    const label = slot?.['Company Name (Master)'] || slot?.['Company Name (Template)'] || 'this slot';
    openConfirmModal('Delete Slot', `Delete supplier slot [${label}] and its reported smelters?`, async () => {
      try {
        const { error } = await getSb().from('ws_minerals_submissions').update({ status: 'Deleted' }).eq('id', slotId);
        if (error) throw error;
        state.submissions = state.submissions.filter(s => s['Slot ID'] !== slotId);
        if (state.activeProjectData?.backupsBySlotId) delete state.activeProjectData.backupsBySlotId[slotId];
        invalidateSmelterAggregationCache();
        renderSlotsTable();
        if (state.activeProjectSubTab !== 'slots') renderActiveProjectTab();
        showToast('Slot deleted.');
      } catch (err) { showToast(`[Delete Error] ${err.message}`, true); }
    }, true);
  }

  function bindProjectDirectoryInlineEvents(tbody) {
    if (!tbody || tbody.dataset.inlineProjBound === '1') return;
    tbody.dataset.inlineProjBound = '1';
    tbody.addEventListener('change', (e) => {
      if (e.target.classList.contains('ms-inline-status-select')) handleInlineProjectStatusChange(e.target);
      else if (e.target.classList.contains('ms-inline-scope-select')) handleInlineProjectScopeChange(e.target);
    });
    tbody.addEventListener('click', (e) => {
      const displayEl = e.target.closest('.ms-inline-remarks-display');
      if (displayEl) activateProjectRemarksInlineEditor(displayEl);
    });
    tbody.addEventListener('input', (e) => {
      if (e.target.classList.contains('ms-inline-remarks-editor')) autoResizeSlotRemarksTextarea(e.target);
    });
    tbody.addEventListener('keydown', (e) => {
      if (!e.target.classList.contains('ms-inline-remarks-editor')) return;
      if (e.key === 'Escape') { e.preventDefault(); cancelProjectRemarksInlineEdit(e.target); }
      else if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') { e.preventDefault(); e.target.blur(); }
    });
    tbody.addEventListener('focusout', (e) => {
      if (e.target.classList.contains('ms-inline-remarks-editor')) saveProjectRemarksInlineEdit(e.target);
    });
  }

  async function handleInlineProjectStatusChange(selectEl) {
    if (!selectEl || selectEl.dataset.saving === '1') return;
    if (guardDemoWrite()) {
      const proj = state.projects.find(p => p['Project ID'] === selectEl.getAttribute('data-pid'));
      if (proj) selectEl.value = proj['Status'] || 'In Progress';
      return;
    }
    const targetProjId = selectEl.getAttribute('data-pid');
    const project = state.projects.find(p => p['Project ID'] === targetProjId);
    if (!project) return;

    const oldStatus = project['Status'] || 'In Progress';
    const newStatus = selectEl.value || 'In Progress';
    if (newStatus === oldStatus) return;

    selectEl.dataset.saving = '1';
    selectEl.disabled = true;

    try {
      const sb = getSb();
      let generatedSnapshot = null;

      if (newStatus === 'Completed' && oldStatus !== 'Completed') {
        const { data: fullSlots, error: slotsErr } = await sb
          .from('ws_minerals_submissions')
          .select(SUBMISSION_SELECT_COLS)
          .eq('project_id', targetProjId).neq('status', 'Deleted');
        if (slotsErr) throw slotsErr;

        state.submissions = [...state.submissions.filter(s => s['Project ID'] !== targetProjId), ...(fullSlots || []).map(r => mapSubmissionRow(r, project['Project Name']))];
        const harvestDate = document.getElementById('smelterSummaryUpdateDate')?.textContent?.replace('Latest Harvest:', '').trim();
        generatedSnapshot = MineralsParser.buildProjectSnapshot(project, state.submissions, window.consolidatedDataStore || [], getUserContext().userName, harvestDate);
      }

      const nowIso = new Date().toISOString();
      const prevHistory = Array.isArray(project['Status History']) ? project['Status History'] : [];
      const newHistoryEntry = {
        at: nowIso,
        from: oldStatus,
        to: newStatus,
        by: getUserContext().userName || ''
      };
      const nextHistory = [newHistoryEntry, ...prevHistory];
      const updatePayload = { status: newStatus, status_changed_at: nowIso, status_history: nextHistory };
      if (newStatus === 'Completed' && generatedSnapshot) updatePayload.snapshot = generatedSnapshot;
      else if (newStatus === 'In Progress') updatePayload.snapshot = null;

      const { error: updErr } = await sb.from('ws_minerals_projects').update(updatePayload).eq('id', targetProjId);
      if (updErr) throw updErr;

      project['Status Changed'] = getKstDateOnly();
      project['Status Changed Full'] = formatDbDateTime(nowIso);
      project['Status History'] = nextHistory;
      project['Status'] = newStatus;
      renderProjectsDirectory();

      if (state.activeProjectId === targetProjId) {
        if (!state.activeProjectData) state.activeProjectData = { snapshot: null, backupsBySlotId: {} };
        state.activeProjectData.snapshot = newStatus === 'Completed' ? (generatedSnapshot || state.activeProjectData.snapshot) : null;
        applyProjectLockState(project);
        invalidateSmelterAggregationCache();
        renderSlotsTable();
        if (state.activeProjectSubTab !== 'slots') renderActiveProjectTab();
      }
      showToast(newStatus === 'Completed' ? 'Project marked as Completed & Snapshot Frozen.' : 'Project status updated.');
    } catch (err) {
      selectEl.value = oldStatus;
      showToast(`[Status Update Error] ${err.message}`, true);
    } finally {
      selectEl.dataset.saving = '0';
      selectEl.disabled = false;
    }
  }

  async function handleInlineProjectScopeChange(selectEl) {
    if (!selectEl || selectEl.dataset.saving === '1') return;
    if (guardDemoWrite()) {
      const proj = state.projects.find(p => p['Project ID'] === selectEl.getAttribute('data-pid'));
      if (proj) selectEl.value = proj['Declaration Scope'] || 'Company';
      return;
    }
    const targetProjId = selectEl.getAttribute('data-pid');
    const project = state.projects.find(p => p['Project ID'] === targetProjId);
    if (!project) return;

    const oldDeclScope = project['Declaration Scope'] || 'Company';
    if (project['Status'] === 'Completed') {
      selectEl.value = oldDeclScope;
      return;
    }

    const newDeclScope = selectEl.value;
    if (!['Company', 'Product', 'User-defined'].includes(newDeclScope) || newDeclScope === oldDeclScope) {
      selectEl.value = oldDeclScope;
      return;
    }

    selectEl.dataset.saving = '1';
    selectEl.disabled = true;

    try {
      const { error } = await getSb().from('ws_minerals_projects')
        .update({ declaration_scope: newDeclScope })
        .eq('id', targetProjId);
      if (error) throw error;

      project['Declaration Scope'] = newDeclScope;
      renderProjectsDirectory();
      showToast('Project scope updated.');
    } catch (err) {
      selectEl.value = oldDeclScope;
      showToast(`[Scope Update Error] ${err.message}`, true);
    } finally {
      selectEl.dataset.saving = '0';
      selectEl.disabled = project['Status'] === 'Completed';
    }
  }

  function activateProjectRemarksInlineEditor(displayEl) {
    if (!displayEl || guardDemoWrite()) return;
    const projId = displayEl.getAttribute('data-pid');
    const project = state.projects.find(p => p['Project ID'] === projId);
    if (!project) return;

    const td = displayEl.closest('td');
    const badge = td?.querySelector('.ms-inline-save-badge');
    if (badge) badge.textContent = '';
    if (td) td.classList.add('is-editing');

    const ta = document.createElement('textarea');
    ta.className = 'ms-inline-remarks-editor';
    ta.rows = 1;
    ta.spellcheck = false;
    ta.dataset.pid = projId;
    ta.title = 'Auto-saves on blur or Ctrl+Enter (Esc to cancel)';
    ta.value = cleanVal(project['Remarks']);

    displayEl.replaceWith(ta);
    autoResizeSlotRemarksTextarea(ta);
    ta.focus();
    ta.setSelectionRange(ta.value.length, ta.value.length);
  }

  function restoreProjectRemarksDisplayView(ta, project, badgeText = '') {
    if (!ta?.parentNode) return;
    const td = ta.closest('td');
    if (td) td.classList.remove('is-editing');
    const remarks = cleanVal(project['Remarks']);
    const div = document.createElement('div');
    div.className = 'ms-inline-remarks-display';
    div.dataset.pid = project['Project ID'];
    div.title = remarks || 'Click to edit';
    div.textContent = remarks;
    ta.replaceWith(div);

    const badge = td?.querySelector('.ms-inline-save-badge');
    if (badge) {
      badge.textContent = badgeText;
      if (badgeText === '✓ Saved') {
        setTimeout(() => { if (badge.textContent === '✓ Saved') badge.textContent = ''; }, 1800);
      }
    }
  }

  function cancelProjectRemarksInlineEdit(ta) {
    if (!ta) return;
    ta.dataset.cancelled = '1';
    const project = state.projects.find(p => p['Project ID'] === ta.getAttribute('data-pid'));
    if (project) restoreProjectRemarksDisplayView(ta, project, '');
  }

  async function saveProjectRemarksInlineEdit(el) {
    if (!el || el.dataset.cancelled === '1' || el.dataset.saving === '1') return;
    const projId = el.getAttribute('data-pid');
    const project = state.projects.find(p => p['Project ID'] === projId);
    if (!project) return;

    const newRemarks = trimVal(el.value);
    if (newRemarks === cleanVal(project['Remarks'])) return restoreProjectRemarksDisplayView(el, project, '');

    el.dataset.saving = '1';
    el.disabled = true;
    const badge = el.closest('td')?.querySelector('.ms-inline-save-badge');
    if (badge) badge.textContent = 'Saving...';

    try {
      const { error } = await getSb().from('ws_minerals_projects').update({ remarks: newRemarks }).eq('id', projId);
      if (error) throw error;
      project['Remarks'] = newRemarks;
      restoreProjectRemarksDisplayView(el, project, '✓ Saved');
    } catch (err) {
      restoreProjectRemarksDisplayView(el, project, '');
      showToast(`[Remarks Error] ${err.message}`, true);
    }
  }

  function deleteProject(pId) {
    if (guardDemoWrite()) return;
    const pName = state.projects.find(p => p['Project ID'] === pId)?.['Project Name'] || 'this project';
    openConfirmModal('Delete Project', `Are you sure you want to delete [${pName}] and all its submission slots?`, async () => {
      try {
        const sb = getSb();
        const { error } = await sb.from('ws_minerals_projects').update({ status: 'Deleted' }).eq('id', pId);
        if (error) throw error;
        await sb.from('ws_minerals_submissions').update({ status: 'Deleted' }).eq('project_id', pId).neq('status', 'Deleted');
        state.projects = state.projects.filter(p => p['Project ID'] !== pId);
        state.submissions = state.submissions.filter(s => s['Project ID'] !== pId);
        renderProjectsDirectory();
        showToast('Project deleted.');
      } catch (err) { showToast(`[Delete Error] ${err.message}`, true); }
    }, true);
  }

  function openCreateProjectModal() {
    if (guardDemoWrite()) return;
    let modal = document.getElementById('modalMineralsCreateProject');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsCreateProject';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:440px;">
          <div class="modal-header-row"><h3 class="modal-title-text">📁 Create New Project</h3><button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsCreateProject').style.display='none'">&times;</button></div>
          <div class="flex-col gap-3">
            <div class="modal-field"><label class="text-sm font-medium text-muted">Project Name *</label><input type="text" id="inpNewProjName" placeholder="e.g. Ford_Company Level" autofocus></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Template *</label><select id="selNewProjScope" class="page-select"><option value="" selected>-- Select Template --</option><option value="CMRT">CMRT (Conflict Minerals: 3TG)</option><option value="EMRT">EMRT (Extended Minerals: Cobalt, Mica, etc.)</option><option value="AMRT">AMRT (Additional Minerals: Aluminum, etc.)</option></select></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Scope *</label><select id="selNewProjDeclScope" class="page-select"><option value="" selected>-- Select Scope --</option><option value="Company">Company</option><option value="Product">Product</option><option value="User-defined">User-defined</option></select></div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Remarks (Optional)</label><input type="text" id="inpNewProjRemarks" placeholder="e.g. Due by Sep & Dec"></div>
          </div>
          <div class="modal-footer-row"><button type="button" class="btn-action-soft" onclick="document.getElementById('modalMineralsCreateProject').style.display='none'">Cancel</button><button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitCreateProject()">Create Project</button></div>
        </div>`;
      document.body.appendChild(modal);
    }
    document.getElementById('inpNewProjName').value = '';
    document.getElementById('selNewProjScope').value = '';
    document.getElementById('selNewProjDeclScope').value = '';
    document.getElementById('inpNewProjRemarks').value = '';
    modal.style.display = 'flex';
  }

  async function submitCreateProject() {
    const rawName = trimVal(document.getElementById('inpNewProjName')?.value);
    if (!rawName) return showToast('Please enter project name.', true);
    const scope = document.getElementById('selNewProjScope')?.value || '';
    if (!scope) return showToast('Please select a template.', true);
    const declarationScope = document.getElementById('selNewProjDeclScope')?.value || '';
    if (!declarationScope) return showToast('Please select a scope.', true);
    const remarks = trimVal(document.getElementById('inpNewProjRemarks')?.value);
    const ctx = getUserContext();

    updateSyncBadge('Creating Project...');
    document.getElementById('modalMineralsCreateProject').style.display = 'none';

    try {
      const [newProjId] = await allocateEntityIds('PRJ', 1);
      const { data: inserted, error } = await getSb().from('ws_minerals_projects')
        .insert({ id: newProjId, company_id: ctx.companyId, project_name: rawName, scope, declaration_scope: declarationScope, status: 'In Progress', created_by: ctx.userName, remarks })
        .select('id, company_id, project_name, scope, declaration_scope, status, created_by, status_changed_at, status_history, remarks, created_at, updated_at').single();
      if (error) throw error;

      const mapped = mapProjectRow(inserted);
      state.projects.unshift(mapped);
      renderProjectsDirectory();
      showToast(`Project Created: ${mapped['Project Name']}`);
      await openProjectWorkspace(newProjId);
    } catch (err) {
      showToast(`[Create Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    }
  }

  function openProjectLogModal(pId) {
    const project = state.projects.find(p => p['Project ID'] === pId);
    if (!project) return;

    let modal = document.getElementById('modalMineralsProjectLog');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsProjectLog';
      modal.className = 'modal-overlay';
      modal.onclick = (e) => { if (e.target === modal) modal.style.display = 'none'; };
      modal.innerHTML = `
        <div class="modal-card" style="max-width:560px; width:92%;" onclick="event.stopPropagation()">
          <div class="modal-header-row">
            <h3 class="modal-title-text">🕒 Project Log</h3>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsProjectLog').style.display='none'">&times;</button>
          </div>
          <div id="mineralsProjectLogBody" style="border:1px solid var(--border-light); border-radius:8px; overflow:hidden;"></div>
          <div class="modal-footer-row">
            <button type="button" class="btn-action-soft" onclick="document.getElementById('modalMineralsProjectLog').style.display='none'">Close</button>
          </div>
        </div>`;
      document.body.appendChild(modal);
    }

    const rawHistory = Array.isArray(project['Status History']) ? [...project['Status History']] : [];
    rawHistory.sort((a, b) => String(b?.at || '').localeCompare(String(a?.at || '')));

    let statusChangedHtml = '<span class="text-muted">-</span>';
    if (rawHistory.length) {
      statusChangedHtml = `<div class="ms-proj-log-list">${rawHistory.map(item => {
        const dt = formatDbDateTime(item?.at) || '-';
        const fromSt = cleanVal(item?.from) || '-';
        const toSt = cleanVal(item?.to) || '-';
        const actor = cleanVal(item?.by);
        const actorHtml = actor ? `<span class="text-muted">(${escapeHtml(actor)})</span>` : '';
        return `<div class="ms-proj-log-entry"><span class="font-mono text-muted text-xs">${escapeHtml(dt)}</span><span>${escapeHtml(fromSt)} → ${escapeHtml(toSt)}</span>${actorHtml}</div>`;
      }).join('')}</div>`;
    } else if (project['Status Changed Full'] || project['Status Changed']) {
      const legacyDt = project['Status Changed Full'] || project['Status Changed'];
      statusChangedHtml = `<div class="ms-proj-log-entry"><span class="font-mono text-muted text-xs">${escapeHtml(legacyDt)}</span><span>${escapeHtml(project['Status'] || '-')}</span></div>`;
    }

    const bodyEl = document.getElementById('mineralsProjectLogBody');
    if (bodyEl) {
      bodyEl.innerHTML = `
        <table class="ms-proj-log-table">
          <tbody>
            <tr><th>Project Name</th><td>${escapeHtml(project['Project Name'] || '-')}</td></tr>
            <tr><th>Created By</th><td>${escapeHtml(project['Created By'] || '-')}</td></tr>
            <tr><th>Created At</th><td class="font-mono text-xs">${escapeHtml(project['Created At Full'] || project['Created At'] || '-')}</td></tr>
            <tr><th>Status Changed</th><td>${statusChangedHtml}</td></tr>
          </tbody>
        </table>`;
    }

    modal.style.display = 'flex';
  }

  // ==========================================
  // 9. SMELTER VERIFICATION MODAL, QUALITY MODAL & MRT INSPECTION DRAWER
  // ==========================================
  async function openQualityInspectionModal(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    if (!state.activeProjectData?.backupsLoaded) {
      await ensureProjectBackupsLoaded();
    }
    const evalRes = getSlotQualityEval(slot);
    if (!evalRes) return;

    let modalEl = document.getElementById('mineralsQualityModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'mineralsQualityModal';
      modalEl.className = 'modal-overlay';
      modalEl.onclick = e => { if (e.target.id === 'mineralsQualityModal') modalEl.style.display = 'none'; };
      modalEl.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:640px; width:94%; padding:18px 22px;" onclick="event.stopPropagation()">
          <div class="modal-header-row">
            <div class="modal-title-wrap">
              <span>📋</span>
              <h3 class="modal-title-text" id="minQualityModalTitle">Template Quality Check</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('mineralsQualityModal').style.display='none'">&times;</button>
          </div>
          <div id="minQualityModalSummaryBar" class="bg-slate text-body text-xs" style="border:1px solid var(--border-gray); border-radius:6px; padding:8px 12px; margin-bottom:12px; display:flex; align-items:center; justify-content:space-between; gap:8px;"></div>
          <div class="table-wrapper" style="border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" id="minQualityModalTable">
              <colgroup>
                <col style="width:24%;">
                <col style="width:14%;">
                <col style="width:62%;">
              </colgroup>
              <thead>
                <tr>
                  <th class="data-table-th">Check Item</th>
                  <th class="data-table-th">Result</th>
                  <th class="data-table-th">Details</th>
                </tr>
              </thead>
              <tbody id="minQualityModalTableBody"></tbody>
            </table>
          </div>
        </div>`;
      document.body.appendChild(modalEl);
    }

    const supplierName = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Supplier';
    const titleEl = document.getElementById('minQualityModalTitle');
    if (titleEl) titleEl.textContent = `${supplierName} — Quality Check`;

    const summaryBar = document.getElementById('minQualityModalSummaryBar');
    if (summaryBar) {
      const overallColor = evalRes.overall === 'Acceptable' ? '#16a34a' : '#d97706';
      summaryBar.innerHTML = `
        <span>Overall Result: <span style="color:${overallColor};">${escapeHtml(evalRes.overall)}</span></span>
        <span class="text-muted">Upload Date: ${escapeHtml(evalRes.uploadDate)} (Valid window: ${escapeHtml(evalRes.minDate)} ~ ${escapeHtml(evalRes.uploadDate)})</span>`;
    }

    const renderModalResultIcon = status => {
      if (status === 'OK') return renderStatusIndicator('ok');
      if (status === 'NOK') return renderStatusIndicator('warn');
      return renderStatusIndicator('na');
    };

    const QUALITY_CHECK_TOOLTIPS = {
      completeness: 'Green (OK): Checker D2 = 0\nYellow (NOK): Checker D2 > 0 or invalid\nGray (N/A): Checker D2 not recorded',
      effectiveDate: 'Green (OK): Within 10 months\nYellow (NOK): Blank, future, or >10 mos',
      responseRate: 'Green (OK): All minerals are 100%\nYellow (NOK): Any mineral below 100%\nGray (N/A): All rates are blank',
      policy: 'Green (OK): Question A is "Yes"\nYellow (NOK): Question A is not "Yes"\nGray (N/A): Question A is blank'
    };
    const renderHelpIcon = tip => {
      if (!tip) return '';
      const escaped = escapeHtmlAttr(tip);
      return `<span class="ms-inline-icon" style="width:15px; height:15px; color:#94a3b8; cursor:help; flex-shrink:0;" data-tooltip="${escaped}" aria-label="${escaped}"><svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"></circle><path d="M9.09 9a3 3 0 0 1 5.83 1c0 2-3 3-3 3"></path><line x1="12" y1="17" x2="12.01" y2="17"></line></svg></span>`;
    };

    const tbody = document.getElementById('minQualityModalTableBody');
    if (tbody) {
      const BLANK_PLACEHOLDERS = new Set(['Blank', 'All blank', 'Not recorded']);
      tbody.innerHTML = evalRes.checks.map(chk => {
        const rawDetail = cleanVal(chk.detail);
        const displayDetail = BLANK_PLACEHOLDERS.has(rawDetail) ? '' : rawDetail;
        let detailHtml = escapeHtml(displayDetail);
        if (chk.key === 'completeness' && chk.subtext) {
          detailHtml = displayDetail
            ? `<div>${escapeHtml(displayDetail)}</div><div class="text-xs text-muted">${escapeHtml(chk.subtext)}</div>`
            : '';
        } else if (chk.key === 'responseRate' && Array.isArray(chk.minerals) && chk.minerals.length) {
          detailHtml = chk.minerals.map(m => `${escapeHtml(m.name)}: ${escapeHtml(m.answer)}`).join('<br>');
        } else if (chk.key === 'policy' && chk.url) {
          const linkLabel = displayDetail
            ? `${displayDetail} (Click to check the publicly available policy)`
            : 'Click to check the publicly available policy';
          detailHtml = `<a href="${escapeHtmlAttr(chk.url)}" target="_blank" rel="noopener noreferrer" class="text-info" style="text-decoration:none;" onmouseover="this.style.textDecoration='underline'" onmouseout="this.style.textDecoration='none'">${escapeHtml(linkLabel)} ↗</a>`;
        }
        return `
          <tr>
            <td class="data-cell cell-left text-main" style="padding-left:12px;"><div style="display:inline-flex; align-items:center; gap:5px;"><span>${escapeHtml(chk.label)}</span>${renderHelpIcon(QUALITY_CHECK_TOOLTIPS[chk.key])}</div></td>
            <td class="data-cell cell-center">${renderModalResultIcon(chk.status)}</td>
            <td class="data-cell cell-left text-body" style="white-space:normal; word-break:break-word; line-height:1.5;">${detailHtml}</td>
          </tr>`;
      }).join('');
    }

    modalEl.style.display = 'flex';
  }

  function sortSmelterRowsByDdStatus(rows) {
    return [...(rows || [])].sort((a, b) => {
      const sa = cleanVal(a.ddStatus).toLowerCase();
      const sb = cleanVal(b.ddStatus).toLowerCase();
      if (sa !== sb) return sa.localeCompare(sb);
      const ma = cleanVal(a.metal).toLowerCase();
      const mb = cleanVal(b.metal).toLowerCase();
      if (ma !== mb) return ma.localeCompare(mb);
      return cleanVal(a.cid).localeCompare(cleanVal(b.cid));
    });
  }

  async function copySlotNonConformantSmelters(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;
    const cids = Array.isArray(slot['Reported CIDs']) ? slot['Reported CIDs'] : [];
    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    const mappedRows = (isCompleted && state.activeProjectData?.snapshot?.slotSmelters?.[slotId])
      ? state.activeProjectData.snapshot.slotSmelters[slotId]
      : MineralsParser.mapModalSmelterRows(cids, window.consolidatedDataStore || []);

    const nonConf = sortSmelterRowsByDdStatus(mappedRows.filter(r => r.ddStatus !== 'Conformant'));
    if (!nonConf.length) return showToast('All reported smelters are Conformant.');

    const headers = ['Metal', 'CID', 'DD Status', 'CAHRA Basis', 'SoCs', 'Level', 'Standard Facility Name', 'Country'];
    const rowsData = nonConf.map(r => [
      cleanVal(r.metal),
      cleanVal(r.cid),
      cleanVal(r.ddStatus),
      cleanVal(r.cahra),
      MineralsParser.normalizeSocValue(r.socs),
      cleanVal(r.level),
      cleanVal(r.facName),
      cleanVal(r.country)
    ]);

    const ok = await MineralsParser.copyFormattedTable(headers, rowsData);
    showToast(ok ? `Copied ${rowsData.length} non-conformant smelter(s) for email.` : 'Copy failed.', !ok);
  }

  async function copySlotQualityWarnings(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;
    if (!state.activeProjectData?.backupsLoaded) {
      await ensureProjectBackupsLoaded();
    }
    const evalRes = getSlotQualityEval(slot);
    if (!evalRes) return showToast('Quality check data is not available.', true);

    const nokChecks = evalRes.checks.filter(c => c.status === 'NOK');
    if (!nokChecks.length) return showToast('No quality warnings to copy.');

    const formatWarningDetail = chk => {
      if (chk.key === 'completeness') {
        return `${chk.detail} (Required fields remaining to be completed - Checker D2)`;
      }
      if (chk.key === 'effectiveDate' && chk.windowText) {
        return `${chk.detail} (Valid window: ${chk.windowText})`;
      }
      if (chk.key === 'responseRate' && Array.isArray(chk.minerals) && chk.minerals.length) {
        return chk.minerals.map(m => `${m.name}: ${m.answer}`).join(' / ');
      }
      return chk.detail || '';
    };

    const htmlRows = nokChecks.map((chk, i) => {
      const bg = i % 2 === 1 ? '#fafafa' : '#ffffff';
      let detailHtml = escapeHtml(formatWarningDetail(chk));
      if (chk.key === 'responseRate' && Array.isArray(chk.minerals) && chk.minerals.length) {
        detailHtml = chk.minerals.map(m => `${escapeHtml(m.name)}: ${escapeHtml(m.answer)}`).join('<br>');
      }
      return `<tr style="background-color:${bg};"><td style="border:1px solid #cbd5e1; padding:7px 12px; font-weight:500; color:#0f172a; text-align:left; white-space:nowrap;">${escapeHtml(chk.label)}</td><td style="border:1px solid #cbd5e1; padding:7px 12px; color:#334155; text-align:left;">${detailHtml}</td></tr>`;
    }).join('');

    const tableHtml = `<table border="1" cellpadding="6" cellspacing="0" style="border-collapse:collapse; font-family:'Pretendard','Inter',sans-serif,Arial; font-size:12px; color:#334155; border:1px solid #cbd5e1; width:auto;"><thead style="background-color:#f8fafc;"><tr><th style="border:1px solid #cbd5e1; padding:7px 12px; font-weight:600; color:#0f172a; text-align:left; white-space:nowrap;">Quality Check Item</th><th style="border:1px solid #cbd5e1; padding:7px 12px; font-weight:600; color:#0f172a; text-align:left; white-space:nowrap;">Warning Details</th></tr></thead><tbody>${htmlRows}</tbody></table>`;
    const plainText = nokChecks.map(chk => `- ${chk.label}: ${formatWarningDetail(chk)}`).join('\n');

    try {
      if (navigator.clipboard?.write) {
        await navigator.clipboard.write([
          new ClipboardItem({
            'text/html': new Blob([tableHtml], { type: 'text/html' }),
            'text/plain': new Blob([plainText], { type: 'text/plain' })
          })
        ]);
      } else {
        await navigator.clipboard.writeText(plainText);
      }
      showToast(`Copied ${nokChecks.length} quality warning(s) for email.`);
    } catch (err) {
      showToast(`[Copy Error] ${err.message}`, true);
    }
  }

  function openSmelterVerificationModal(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;
    state.activeModalSlot = slot;
    modalFilterExceptConf = false;
    const cids = Array.isArray(slot['Reported CIDs']) ? slot['Reported CIDs'] : [];

    let modalEl = document.getElementById('mineralsVerificationModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'mineralsVerificationModal';
      modalEl.className = 'modal-overlay';
      modalEl.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:960px; width:95%; padding:18px 22px;">
          <div class="modal-header-row"><div class="modal-title-wrap"><span>🏭</span><h3 class="modal-title-text" id="minVerifModalTitle">Reported Smelter Inspection</h3></div><button type="button" class="drawer-close" onclick="document.getElementById('mineralsVerificationModal').style.display='none'">&times;</button></div>
          <div id="minVerifModalDisclaimerBar" class="bg-slate text-body text-xs" style="display:none; border:1px solid #cbd5e1; border-radius:6px; padding:8px 12px; margin-bottom:10px; line-height:1.45;"></div>
          <div class="flex-between gap-2 mb-3" style="align-items:center;">
            <div id="minVerifModalStatusSummary" class="flex-start gap-2 text-sm text-main" style="align-items:center;"></div>
            <div class="flex-start gap-1">
              <button type="button" class="btn-action-soft" id="btnModalFilterExcept" onclick="MineralsSuite.toggleModalExceptConformant()">⚠️ Except Conformant</button>
              <button type="button" class="btn-action-soft" id="btnCopyModalAll" onclick="MineralsSuite.copyModalAll()" data-tooltip="Copy formatted table for Email / Outlook">📑 Copy (All)</button>
            </div>
          </div>
          <div class="table-wrapper" style="flex:1; max-height:460px; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" id="minVerifModalTable">
              <colgroup><col class="col-mvm-metal"><col class="col-mvm-cid"><col class="col-mvm-dd"><col class="col-mvm-cahra"><col class="col-mvm-socs"><col class="col-mvm-level"><col class="col-mvm-name"><col class="col-mvm-country"></colgroup>
              <thead><tr><th class="data-table-th">Metal</th><th class="data-table-th">CID</th><th class="data-table-th">DD Status</th><th class="data-table-th">CAHRA Basis</th><th class="data-table-th">SoCs</th><th class="data-table-th">Level</th><th class="data-table-th">Standard Facility Name</th><th class="data-table-th">Country</th></tr></thead>
              <tbody id="minVerifModalTableBody"></tbody>
            </table>
          </div>
        </div>`;
      document.body.appendChild(modalEl);
    }

    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    document.getElementById('minVerifModalTitle').textContent = `${slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Supplier'} (${cids.length} Facilities)`;
    const bar = document.getElementById('minVerifModalDisclaimerBar');
    if (bar) {
      bar.style.display = isCompleted ? 'block' : 'none';
      if (isCompleted) bar.innerHTML = '🔒 <strong>Snapshot Record</strong><br>The smelter verification details below reflect the statuses at the time of project completion and may differ from current database records.';
    }
    const statusSummaryEl = document.getElementById('minVerifModalStatusSummary');
    if (statusSummaryEl) {
      const variant = getSlotSmelterVariant(slot);
      const statusText = getSlotSmelterModalText(variant);
      statusSummaryEl.innerHTML = `${renderStatusIndicator(variant)}<span>${escapeHtml(statusText)}</span>`;
    }
    const btn = document.getElementById('btnModalFilterExcept');
    if (btn) Object.assign(btn.style, { backgroundColor: '', color: '', borderColor: '', fontWeight: '' });

    renderModalSmelterRows(slotId, cids, 'all');
    modalEl.style.display = 'flex';
  }

  function toggleModalExceptConformant() {
    if (!state.activeModalSlot) return;
    modalFilterExceptConf = !modalFilterExceptConf;
    const btn = document.getElementById('btnModalFilterExcept');
    if (btn) Object.assign(btn.style, modalFilterExceptConf ? { backgroundColor: '#fef3c7', color: '#b45309', borderColor: '#f59e0b', fontWeight: '600' } : { backgroundColor: '', color: '', borderColor: '', fontWeight: '' });
    renderModalSmelterRows(state.activeModalSlot['Slot ID'], state.activeModalSlot['Reported CIDs'] || [], modalFilterExceptConf ? 'except-conf' : 'all');
  }

  function renderModalSmelterRows(slotId, cids, filterType) {
    const tbody = document.getElementById('minVerifModalTableBody');
    if (!tbody) return;
    const isCompleted = state.projects.find(p => p['Project ID'] === state.activeProjectId)?.['Status'] === 'Completed';
    const mappedRows = (isCompleted && state.activeProjectData?.snapshot?.slotSmelters?.[slotId])
      ? state.activeProjectData.snapshot.slotSmelters[slotId]
      : MineralsParser.mapModalSmelterRows(cids, window.consolidatedDataStore || []);

    const filtered = sortSmelterRowsByDdStatus(
      mappedRows.filter(r => !(filterType === 'except-conf' && r.ddStatus === 'Conformant'))
    );
    tbody.innerHTML = filtered.map(r => `
      <tr>
        <td class="data-cell cell-center">${escapeHtml(cleanVal(r.metal))}</td>
        <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
        <td class="data-cell cell-center">${r.statusHtml}</td>
        <td class="data-cell cell-center">${r.cahraHtml}</td>
        <td class="data-cell cell-center">${escapeHtml(MineralsParser.normalizeSocValue(r.socs))}</td>
        <td class="data-cell cell-center">${MineralsParser.getLevelBadge(cleanVal(r.level))}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.facName))}">${escapeHtml(cleanVal(r.facName))}</td>
        <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(cleanVal(r.country))}">${escapeHtml(cleanVal(r.country))}</td>
      </tr>`).join('') || '<tr><td colspan="8" class="empty-state-row text-sm">No facilities matching filter.</td></tr>';
  }

  async function openMrtInspectionDrawer(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    let drawer = document.getElementById('modalMrtInspectionDrawer');
    if (!drawer) {
      drawer = document.createElement('div');
      drawer.id = 'modalMrtInspectionDrawer';
      drawer.className = 'modal-overlay';
      drawer.style.alignItems = 'flex-start';
      drawer.style.paddingTop = '6vh';
      drawer.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:760px; width:95%; height:82vh; max-height:82vh; padding:18px 22px;">
          <div class="modal-header-row"><div class="modal-title-wrap"><span>📑</span><h3 class="modal-title-text" id="lblMrtInspectTitle">Template Declaration Details</h3></div><button type="button" class="drawer-close" onclick="document.getElementById('modalMrtInspectionDrawer').style.display='none'">&times;</button></div>
          <div id="mrtInspectBodyContainer" style="flex:1; overflow-y:auto; padding-right:4px;"></div>
          <div class="modal-footer-row"><button type="button" class="btn-action-soft" onclick="document.getElementById('modalMrtInspectionDrawer').style.display='none'">Close</button></div>
        </div>`;
      document.body.appendChild(drawer);
    }

    document.getElementById('lblMrtInspectTitle').textContent = `Declaration Inspection: ${slot['Company Name (Template)'] || 'Supplier'}`;
    const container = document.getElementById('mrtInspectBodyContainer');
    container.innerHTML = '<div class="empty-state-row text-info text-base" style="padding:35px;">⏳ Loading declaration details from database...</div>';
    drawer.style.display = 'flex';

    let backupObj = state.activeProjectData?.backupsBySlotId?.[slotId] || null;
    if (!backupObj) {
      try {
        const { data, error } = await getSb().from('ws_minerals_submissions').select('full_backup').eq('id', slotId).single();
        if (!error && data?.full_backup) {
          backupObj = data.full_backup;
          if (!state.activeProjectData) state.activeProjectData = { snapshot: null, backupsBySlotId: {} };
          state.activeProjectData.backupsBySlotId[slotId] = backupObj;
        }
      } catch (err) { console.warn('[MineralsSuite] On-demand backup fetch error:', err); }
    }

    if (backupObj && window.MineralsParser?.renderMrtInspectionHtml) {
      container.innerHTML = window.MineralsParser.renderMrtInspectionHtml(slot, {
        backup: backupObj,
        summary: { templateVersion: slot['Template Version'] || '-', scopeClass: slot['Scope Class'] || '-', companyNameTemplate: slot['Company Name (Template)'] || '-', fileName: slot['File Name'] || '-' }
      });
    } else {
      container.innerHTML = `<div class="modal-warn-box"><strong>⚠️ Detailed Backup Data Not Found.</strong><br>Company: ${escapeHtml(slot['Company Name (Template)'] || '-')} | File: ${escapeHtml(slot['File Name'] || '-')} | Slot ID: <span class="font-mono">${escapeHtml(slotId)}</span></div>`;
    }
  }

  // ==========================================
  // 10. VENDOR MASTER POOL
  // ==========================================
  function onVendorFilterChange(field, val) {
    state.filters.vendors[field] = val.toLowerCase().trim();
    state.vendorsCurrentPage = 1;
    clearTimeout(filterDebounceTimers.vendors);
    filterDebounceTimers.vendors = setTimeout(renderVendorMasterTable, 120);
  }

  function resetVendorFilters() {
    state.filters.vendors = { name: '', code: '', status: new Set(), contact: '', remarks: '' };
    state.vendorsCurrentPage = 1;
    document.querySelectorAll('#mineralsVendorFilterRow input').forEach(inp => { inp.value = ''; });
    WsDropdown.syncLabel('vndMsText_status', state.filters.vendors.status, 'vndChkAll_status');
    renderVendorMasterTable();
  }

  function getFilteredVendors() {
    const f = state.filters.vendors;
    return state.vendors.filter(v => {
      if (v['Status'] === 'Deleted') return false;
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = v['Vendor Code (Internal)'] || v['Internal Code'] || '';
      const contactsText = [1, 2, 3, 4].map(i => `${v[`Contact ${i} Name`] || ''} ${v[`Contact ${i} Email`] || ''}`).join(' ');
      if (f.name && !vName.toLowerCase().includes(f.name)) return false;
      if (f.code && !vCode.toLowerCase().includes(f.code)) return false;
      if (!checkMultiMatch(v['Status'], f.status)) return false;
      if (f.contact && !contactsText.toLowerCase().includes(f.contact)) return false;
      if (f.remarks && !(v['Remarks'] || '').toLowerCase().includes(f.remarks)) return false;
      return true;
    });
  }

  function exportVendorMaster() {
    const matched = getFilteredVendors();
    if (!matched.length) return showToast('No matching vendor data to export.', true);
    try { MineralsParser.exportVendorsToExcel(matched, 'Vendor_Master'); showToast(`Exported ${matched.length} vendor(s) to Excel.`); }
    catch (err) { showToast(`[Export Error] ${err.message}`, true); }
  }

  function triggerVendorBulkUpload() {
    if (guardDemoWrite()) return;
    let input = document.getElementById('mineralsVendorFileInput');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file'; input.id = 'mineralsVendorFileInput'; input.accept = '.xlsx, .xls'; input.style.display = 'none';
      input.onchange = e => MineralsSuite.handleVendorFileInputChange(e);
      document.body.appendChild(input);
    }
    input.value = ''; input.click();
  }

  async function handleVendorFileInputChange(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    updateSyncBadge('Parsing Vendors...');
    try {
      const targetCompanyId = getUserContext().companyId;
      const parsed = await MineralsParser.parseVendorMasterFile(file, state.vendors.filter(v => !v['Company ID'] || v['Company ID'] === targetCompanyId));
      const { toInsert, toUpdate, skipped, allPayloadVendors } = parsed;
      if (!allPayloadVendors?.length) { showToast('No valid vendor records found to upload.', true); updateSyncBadge('Ready'); return; }

      updateSyncBadge('Saving Vendors to DB...');
      const sb = getSb();
      const newIds = toInsert?.length ? await allocateEntityIds('VND', toInsert.length) : [];
      let newIdx = 0;

      const { error } = await sb.from('ws_minerals_vendors').upsert(allPayloadVendors.map(pv => ({
        id: String(pv.id || '').startsWith('vnd-') ? (newIds[newIdx++] || pv.id) : pv.id,
        company_id: targetCompanyId, vendor_name: pv.name, vendor_code: pv.code || '',
        status: pv.status === 'Inactive' ? 'Inactive' : 'Active',
        contacts: Array.isArray(pv.contacts) ? pv.contacts.filter(c => c.name || c.email) : [],
        remarks: pv.remarks || ''
      })), { onConflict: 'id' });
      if (error) throw error;

      const { data: refreshed } = await sb.from('ws_minerals_vendors').select('*').eq('company_id', targetCompanyId).neq('status', 'Deleted').order('vendor_name', { ascending: true });
      if (refreshed) state.vendors = refreshed.map(mapVendorRow);
      renderVendorMasterTable();
      showToast(`Bulk Upload Complete: Added ${toInsert.length}, Updated ${toUpdate.length}${skipped.length ? `, Skipped ${skipped.length}` : ''}`);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);
    } catch (err) {
      showToast(`[Upload Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    } finally { e.target.value = ''; }
  }

  function renderVendorMasterTable() {
    const tbody = document.getElementById('mineralsVendorTableBody');
    if (!tbody) return;

    WsDropdown.syncLabel('vndMsText_status', state.filters.vendors.status);
    const matched = getFilteredVendors();
    state.filteredVendorsCount = matched.length;
    const totalPages = Math.max(1, Math.ceil(matched.length / state.vendorsPageSize));
    state.vendorsCurrentPage = Math.max(1, Math.min(state.vendorsCurrentPage, totalPages));
    const startIdx = (state.vendorsCurrentPage - 1) * state.vendorsPageSize;
    const paged = matched.slice(startIdx, startIdx + state.vendorsPageSize);

    tbody.innerHTML = paged.map(v => {
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = cleanVal(v['Vendor Code (Internal)'] || v['Internal Code']);
      const rawStatus = cleanVal(v['Status']);
      const remarks = cleanVal(v['Remarks']);

      const emailList = [];
      const seenEmails = new Set();
      const contactsLines = [1, 2, 3, 4].map(i => {
        const name = trimVal(v[`Contact ${i} Name`]), email = trimVal(v[`Contact ${i} Email`]);
        if (!name && !email) return '';
        if (email) {
          const lower = email.toLowerCase();
          if (!seenEmails.has(lower)) { seenEmails.add(lower); emailList.push(email); }
        }
        const fullLineText = email ? `${name || 'Contact'}: ${email}` : (name || 'Contact');
        return `<div class="cell-ellipsis" style="line-height:1.45;" title="${escapeHtmlAttr(fullLineText)}"><span class="text-body">${escapeHtml(name || 'Contact')}:</span> ${email ? `<span class="font-mono text-muted" style="cursor:pointer;" data-email="${escapeHtmlAttr(email)}" onclick="MineralsSuite.copyEmail(this.getAttribute('data-email'))" data-tooltip="${escapeHtmlAttr(email + ' (Click to copy)')}">${escapeHtml(email)}</span>` : ''}</div>`;
      }).join('');

      const safeVid = escapeHtmlAttr(v['Vendor ID']);
      const copyEmailsBtn = emailList.length
        ? `<button type="button" class="btn-row-action ms-act-btn ms-act-copy" style="flex-shrink:0;" data-vid="${safeVid}" onclick="MineralsSuite.copyVendorEmails(this.getAttribute('data-vid'))" data-tooltip="Copy All Emails">${SLOT_ACTION_ICONS.copy}</button>`
        : '';
      const contactsCellHtml = contactsLines
        ? `<div class="flex-between gap-2" style="align-items:center; width:100%; min-width:0;"><div style="min-width:0; flex:1; overflow:hidden;">${contactsLines}</div>${copyEmailsBtn}</div>`
        : '';

      const statusHtml = rawStatus ? `<span class="${rawStatus === 'Active' ? 'text-primary' : 'text-muted'}">${escapeHtml(rawStatus)}</span>` : '';
      return `
        <tr>
          <td class="data-cell cell-left text-main" style="padding-left:12px;">${escapeHtml(vName)}</td>
          <td class="data-cell cell-center font-mono text-muted">${escapeHtml(vCode)}</td>
          <td class="data-cell cell-center">${statusHtml}</td>
          <td class="data-cell cell-left">${contactsCellHtml}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escapeHtmlAttr(remarks)}">${escapeHtml(remarks)}</td>
          <td class="data-cell cell-center"><button type="button" class="btn-row-action ms-act-btn ms-act-edit" data-vid="${safeVid}" onclick="MineralsSuite.openEditVendorModal(this.getAttribute('data-vid'))" data-tooltip="Edit Vendor Details">${SLOT_ACTION_ICONS.edit}</button></td>
        </tr>`;
    }).join('') || '<tr><td colspan="6" class="empty-state-row text-sm">No matching vendors found.</td></tr>';

    const badge = document.getElementById('mineralsVendorTableBadge');
    if (badge) badge.textContent = `${matched.length} of ${state.vendors.length} vendors`;
    syncPaginationUI({ infoId: 'mineralsVendorsPageInfoDisplay', prevId: 'btnMineralsVendorsPrevPage', nextId: 'btnMineralsVendorsNextPage', page: state.vendorsCurrentPage, totalPages });
  }

  function copyEmail(email) {
    if (!email) return;
    copyTextToClipboard(email).then(() => showToast(`Copied to clipboard: ${email}`));
  }

  function copyVendorEmails(vendorId) {
    const vendor = state.vendors.find(v => v['Vendor ID'] === vendorId);
    if (!vendor) return;
    const seen = new Set();
    const emails = [];
    for (let i = 1; i <= 4; i++) {
      const email = trimVal(vendor[`Contact ${i} Email`]);
      if (!email) continue;
      const key = email.toLowerCase();
      if (!seen.has(key)) { seen.add(key); emails.push(email); }
    }
    if (!emails.length) return showToast('No email addresses registered for this vendor.', true);
    const formatted = emails.join('; ');
    copyTextToClipboard(formatted).then(() => showToast(`Copied ${emails.length} email(s): ${formatted}`));
  }

  function openAddVendorModal() {
    if (guardDemoWrite()) return;
    editingVendorId = null;
    openVendorFormModal('🏭 Add Vendor', null);
  }

  function openEditVendorModal(vId) {
    if (guardDemoWrite()) return;
    const v = state.vendors.find(item => item['Vendor ID'] === vId);
    if (!v) return;
    editingVendorId = vId;
    openVendorFormModal('📝 Edit Vendor', v);
  }

  function openVendorFormModal(title, v) {
    const isEdit = Boolean(editingVendorId);
    let modal = document.getElementById('modalMineralsVendorForm');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsVendorForm';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card modal-card-flex" style="max-width:540px; width:95%; padding:18px 22px;">
          <div class="modal-header-row"><h3 class="modal-title-text" id="lblVendorFormTitle">Vendor Form</h3><button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsVendorForm').style.display='none'">&times;</button></div>
          <div class="modal-scroll-body">
            <div class="flex-start gap-2">
              <div class="modal-field" style="flex:7;"><div class="flex-between"><label class="text-sm font-medium text-muted">Vendor Name (Master)</label><span id="badgeVendorNameLock" class="text-xs text-muted" style="display:none;">🔒 Locked</span></div><input type="text" id="inpVendorFormName"></div>
              <div class="modal-field" style="flex:5;"><label class="text-sm font-medium text-muted">Vendor Code (Internal)</label><input type="text" id="inpVendorFormCode"></div>
            </div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Status</label><select id="selVendorFormStatus" class="page-select"><option value="Active">Active</option><option value="Inactive">Inactive</option></select></div>
            <div class="bg-slate flex-col gap-2 p-2" style="border:1px solid var(--border-gray); border-radius:6px;">
              <span class="text-sm font-semibold text-main">Contacts Directory (Up to 4 Persons)</span>
              ${[1, 2, 3, 4].map(i => `<div class="flex-start gap-1"><span class="text-xs text-muted" style="width:28px;">#${i}</span><input type="text" id="inpVendorFormC${i}Name" class="tbl-input-text" placeholder="Name" style="flex:4;"><input type="email" id="inpVendorFormC${i}Email" class="tbl-input-text" placeholder="email@domain.com" style="flex:6;"></div>`).join('')}
            </div>
            <div class="modal-field"><label class="text-sm font-medium text-muted">Remarks</label><input type="text" id="inpVendorFormRemarks"></div>
          </div>
          <div class="modal-footer-row"><button type="button" class="btn-action-soft" onclick="document.getElementById('modalMineralsVendorForm').style.display='none'">Cancel</button><button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitVendorFormModal()">Save Vendor</button></div>
        </div>`;
      document.body.appendChild(modal);
    }

    document.getElementById('lblVendorFormTitle').textContent = title;
    const inpName = document.getElementById('inpVendorFormName');
    inpName.value = v ? (v['Vendor Name (Master)'] || v['Master Vendor Name'] || '') : '';
    inpName.readOnly = isEdit;
    Object.assign(inpName.style, isEdit ? { background: '#f1f5f9', color: '#475569', cursor: 'not-allowed' } : { background: '#fff', color: '', cursor: '' });
    document.getElementById('badgeVendorNameLock').style.display = isEdit ? 'inline' : 'none';
    document.getElementById('inpVendorFormCode').value = v ? (v['Vendor Code (Internal)'] || v['Internal Code'] || '') : '';
    document.getElementById('selVendorFormStatus').value = v?.['Status'] || 'Active';
    [1, 2, 3, 4].forEach(i => {
      document.getElementById(`inpVendorFormC${i}Name`).value = v?.[`Contact ${i} Name`] || '';
      document.getElementById(`inpVendorFormC${i}Email`).value = v?.[`Contact ${i} Email`] || '';
    });
    document.getElementById('inpVendorFormRemarks').value = v?.['Remarks'] || '';
    modal.style.display = 'flex';
  }

  async function submitVendorFormModal() {
    const vName = trimVal(document.getElementById('inpVendorFormName')?.value);
    const vCode = trimVal(document.getElementById('inpVendorFormCode')?.value);
    const vStatus = document.getElementById('selVendorFormStatus')?.value || 'Active';
    const vRemarks = trimVal(document.getElementById('inpVendorFormRemarks')?.value);
    if (!vName) return showToast('Please enter vendor name.', true);

    const targetCompanyId = getUserContext().companyId;
    if (vCode) {
      const dup = state.vendors.find(v => (!v['Company ID'] || v['Company ID'] === targetCompanyId) && (!editingVendorId || v['Vendor ID'] !== editingVendorId) && trimVal(v['Vendor Code (Internal)'] || v['Internal Code']).toLowerCase() === vCode.toLowerCase());
      if (dup) { showToast(`Vendor Code [${vCode}] is already in use by [${dup['Vendor Name (Master)'] || 'Existing Vendor'}].`, true); return; }
    }
    if (!editingVendorId && state.vendors.some(v => (!v['Company ID'] || v['Company ID'] === targetCompanyId) && trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']).toLowerCase() === vName.toLowerCase())) {
      return showToast(`Vendor [${vName}] already exists in master pool.`, true);
    }

    const contacts = [1, 2, 3, 4].map(i => ({
      name: trimVal(document.getElementById(`inpVendorFormC${i}Name`)?.value),
      email: trimVal(document.getElementById(`inpVendorFormC${i}Email`)?.value)
    })).filter(c => c.name || c.email);

    try {
      const vendorId = editingVendorId || (await allocateEntityIds('VND', 1))[0];
      const { data: savedRow, error } = await getSb().from('ws_minerals_vendors')
        .upsert({ id: vendorId, company_id: targetCompanyId, vendor_name: vName, vendor_code: vCode, status: vStatus === 'Inactive' ? 'Inactive' : 'Active', contacts, remarks: vRemarks }, { onConflict: 'id' })
        .select('*').single();
      if (error) throw error;

      const mapped = mapVendorRow(savedRow);
      const idx = state.vendors.findIndex(v => v['Vendor ID'] === vendorId);
      if (idx !== -1) state.vendors[idx] = mapped;
      else state.vendors.push(mapped);
      renderVendorMasterTable();
      document.getElementById('modalMineralsVendorForm').style.display = 'none';
      showToast(editingVendorId ? 'Vendor updated successfully.' : `Vendor registered: ${vName}`);
    } catch (err) { showToast(`[Save Vendor Error] ${err.message}`, true); }
    finally { editingVendorId = null; }
  }

  function goToVendorsPage(page) {
    const totalPages = Math.max(1, Math.ceil(state.filteredVendorsCount / state.vendorsPageSize));
    if (page < 1 || page > totalPages) return;
    state.vendorsCurrentPage = page;
    renderVendorMasterTable();
  }

  function changeVendorsPageSize(newSize) {
    state.vendorsPageSize = parseInt(newSize, 10) || 50;
    state.vendorsCurrentPage = 1;
    renderVendorMasterTable();
  }

  // ==========================================
  // 11. UNIFIED MULTI-SELECT DROPDOWN ENGINE (proj | vnd | all | unique)
  // ==========================================
  function toggleDropdown(tableType, key) {
    WsDropdown.toggle(`${tableType}MsDropdown_${key}`, `${tableType}MsBtn_${key}`, dd => {
      let currentSet, rawList = [], rerender;

      if (tableType === 'proj') {
        currentSet = state.filters.projects[key];
        const prop = key === 'template' ? 'Scope' : (key === 'declScope' ? 'Declaration Scope' : 'Status');
        rawList = state.projects.filter(p => p['Status'] !== 'Deleted').map(p => p[prop]);
        rerender = () => { state.projectsCurrentPage = 1; renderProjectsDirectory(); };
      } else if (tableType === 'slot') {
        currentSet = state.filters.slots[key];
        const slots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted');
        if (key === 'minerals') {
          slots.forEach(s => {
            const mins = getSlotDeclarationMeta(s).declaredMinerals || [];
            if (mins.length) rawList.push(...mins);
            else rawList.push('');
          });
        } else {
          rawList = slots.map(s => {
            if (key === 'status') return s['Status'];
            if (key === 'verify') return getSlotSmelterLabel(s);
            if (key === 'quality') return getSlotQualityLabel(s);
            return getSlotDeclarationMeta(s).scope;
          });
        }
        rerender = () => renderSlotsTable();
      } else if (tableType === 'vnd') {
        currentSet = state.filters.vendors[key];
        rawList = state.vendors.filter(v => v['Status'] !== 'Deleted').map(v => v['Status']);
        rerender = () => { state.vendorsCurrentPage = 1; renderVendorMasterTable(); };
      } else if (tableType === 'prod') {
        currentSet = state.filters.products[key];
        rawList = getActiveSheetRows('products').map(r => r.supplierLabel);
        rerender = () => renderProductsTable();
      } else if (tableType === 'mine') {
        currentSet = state.filters.mines[key];
        rawList = getActiveSheetRows('mines').map(r => (key === 'supplier' ? r.supplierLabel : r.ddStatus));
        rerender = () => renderMinesTable();
      } else if (tableType === 'bsc') {
        currentSet = state.filters.batterySc[key];
        rawList = getActiveSheetRows('batterySc').map(r => {
          if (key === 'supplier') return r.supplierLabel;
          if (key === 'eb1') return r.eb1Answer;
          if (key === 'stage') return r.stage;
          return r.ddStatus;
        });
        rerender = () => renderBatteryScTable();
      } else {
        currentSet = (tableType === 'all' ? state.filters.allSmelters : state.filters.uniqueSmelters)[key];
        getActiveSmelterRows(tableType).forEach(r => {
          if (key === 'supplier') {
            if (tableType === 'all' && r.supplierLabel) rawList.push(r.supplierLabel);
            else if (tableType === 'unique' && Array.isArray(r.suppliersArr)) rawList.push(...r.suppliersArr);
          } else if (key === 'status') rawList.push(r.ddStatus);
          else rawList.push(r[key]);
        });
        rerender = () => (tableType === 'all' ? renderAllSmeltersTable() : renderUniqueSmeltersTable());
      }

      WsDropdown.populate(dd, {
        rawValues: rawList,
        selectedSet: currentSet,
        textId: `${tableType}MsText_${key}`,
        chkAllId: `${tableType}ChkAll_${key}`,
        sortFn: (a, b) => a.localeCompare(b),
        formatLabel: v => {
          if ((tableType === 'all' || tableType === 'unique' || tableType === 'mine' || tableType === 'bsc') && key === 'status') return MineralsParser.getStatusBadge(v);
          if (key === 'cahra') return MineralsParser.getCahraBadge(v);
          if (key === 'level') return MineralsParser.getLevelBadge(v);
          if (key === 'socs') return MineralsParser.getSocBadge(v);
          return escapeHtml(v);
        },
        onChange: rerender
      });
    });
  }

  return {
    init, initDemo, switchSubTab, switchProjectSubTab, switchSmeltersInnerTab, goToProjectsDirectory, openProjectWorkspace,
    onProjectFilterChange, resetProjectFilters, goToProjectsPage, changeProjectsPageSize,
    getProjectsCurrentPage: () => state.projectsCurrentPage,
    onSlotFilterChange, resetSlotFilters, downloadSubmissionFile, addSlotContactsToVendor, exportProjectWorkbookExcel,
    onAllSmeltersFilterChange, resetAllSmeltersFilters, filterAllSmeltersExceptConf,
    onUniqueSmeltersFilterChange, resetUniqueSmeltersFilters, filterUniqueSmeltersExceptConf, toggleUniqueChangedOnlyFilter, copyUniqueCidsOnly, copyUniqueSmeltersAll,
    onProductsFilterChange, resetProductsFilters,
    onMinesFilterChange, resetMinesFilters,
    onBatteryScFilterChange, resetBatteryScFilters,
    onVendorFilterChange, resetVendorFilters, goToVendorsPage, changeVendorsPageSize,
    getVendorsCurrentPage: () => state.vendorsCurrentPage,
    exportVendorMaster, triggerVendorBulkUpload, handleVendorFileInputChange,
    handleFileInputChange, triggerSlotFileUpload,
    openSmelterVerificationModal, openQualityInspectionModal, copySlotNonConformantSmelters, copySlotQualityWarnings, toggleModalExceptConformant, copyModalAll, copyEmail, copyVendorEmails,
    openCreateProjectModal, submitCreateProject, openProjectLogModal,
    editSlotMasterMapping, filterMappingVendorList, selectMappingVendor, clearMappingSelection,
    openAddSlotModal, filterAddSlotVendorList, toggleAddSlotSelectAll, updateAddSlotSelectedCount, submitAddSlotModal,
    deleteProject, deleteSlot,
    openAddVendorModal, openEditVendorModal, submitVendorFormModal,
    openMrtInspectionDrawer,
    invalidateSmelterCache: () => {
      invalidateSmelterAggregationCache();
      if (state.activeProjectId) {
        renderAllSmeltersTable();
        renderUniqueSmeltersTable();
      }
    },
    toggleDropdown
  };
})();

window.changeVendorsPageSize = newSize => MineralsSuite.changeVendorsPageSize(newSize);
window.initMineralsModule = () => MineralsSuite.init();
window.initMineralsDemoModule = () => MineralsSuite.initDemo();