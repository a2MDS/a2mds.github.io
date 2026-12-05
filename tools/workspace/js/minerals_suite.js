/**
 * js/minerals_suite.js
 * Responsible Minerals Workspace Controller (v4.0 Supabase Standalone Edition)
 * - Direct Supabase PostgreSQL + Supabase Private Storage (minerals-files) + RLS
 * - Zero Google Apps Script / Google Sheets / Google Drive / localStorage Cache Dependency
 * - Single-Query Project Detail Rendering (Slots, All Smelters, Unique CIDs)
 * - On-Demand Full Backup Inspection & Signed URL Binary Download
 * - Completed Status Freeze & Audit Diff Engine
 */

window.MineralsSuite = (function () {
  'use strict';

  const STORAGE_BUCKET = 'minerals-files';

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
      companyId: String(profile?.companyId || 'WS2601').trim(),
      companyName: String(profile?.company || 'a2MDS Consulting').trim(),
      userName: String(profile?.name || profile?.email || 'Admin').trim()
    };
  }

  let state = {
    projects: [],
    submissions: [],
    vendors: [],
    tenants: [], // [{ company_id, company_name }] for Admin selection
    activeProjectId: null,
    activeProjectData: null, // { snapshot, backupsBySlotId }
    activeProjectSubTab: 'slots', // 'slots' | 'allSmelters' | 'uniqueSmelters'
    uploadTargetSlotId: null,
    activeModalSlot: null,
    allSmeltersFilterExceptConf: false,
    uniqueSmeltersFilterExceptConf: false,
    uniqueSmeltersFilterChangedOnly: false,
    initialized: false,

    // Projects Directory Pagination State
    projectsCurrentPage: 1,
    projectsPageSize: 50,
    filteredProjectsCount: 0,

    // Vendor Master Pagination State
    vendorsCurrentPage: 1,
    vendorsPageSize: 50,
    filteredVendorsCount: 0,

    filters: {
      projects: { name: '', scope: '', creator: '', date: '', status: '', statusChanged: '', remarks: '' },
      slots: { tmplName: '', masterName: '', version: '', status: '', verify: '', file: '', remarks: '' },
      allSmelters: {
        supplier: new Set(),
        metal: '',
        cid: '',
        status: new Set(),
        cahra: new Set(),
        socs: new Set(),
        level: new Set(),
        facility: '',
        country: ''
      },
      uniqueSmelters: {
        metal: '',
        cid: '',
        status: new Set(),
        cahra: new Set(),
        socs: new Set(),
        level: new Set(),
        facility: '',
        country: '',
        supplier: new Set()
      },
      vendors: { name: '', code: '', status: 'Active', contact: '', remarks: '' }
    }
  };

  let isMrtUploading = false;
  let editingProjectId = null;
  let editingSlotIdForRemarks = null;
  let editingVendorId = null;
  let filterDebounceTimers = {};

  // ==========================================
  // [UI 유틸] 공통 토스트 및 확인 모달
  // ==========================================
  function escHtml(str) {
    return String(str ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;')
      .replace(/'/g, '&#39;');
  }

  function showToast(message, isError = false) {
    let toast = document.getElementById('toastBox');
    if (!toast) {
      toast = document.createElement('div');
      toast.id = 'toastBox';
      toast.style.cssText = `
        position: fixed; bottom: 20px; right: 20px; z-index: 1000000;
        background: #1e293b; color: #fff; padding: 10px 16px; border-radius: 6px;
        box-shadow: 0 4px 12px rgba(0,0,0,0.18); font-size: 0.82rem; font-weight: 500;
        display: flex; align-items: center; gap: 8px; transition: opacity 0.25s, transform 0.25s;
        opacity: 0; transform: translateY(10px); pointer-events: none;
      `;
      document.body.appendChild(toast);
    }
    toast.style.borderLeft = isError ? '4px solid #ef4444' : '4px solid #16a34a';
    toast.innerHTML = `<span>${isError ? '⚠️' : '✓'}</span><span>${escHtml(message)}</span>`;
    toast.style.opacity = '1';
    toast.style.transform = 'translateY(0)';
    setTimeout(() => {
      toast.style.opacity = '0';
      toast.style.transform = 'translateY(10px)';
    }, 2800);
  }

  function openConfirmModal(title, message, onConfirm, isDanger = false) {
    let modal = document.getElementById('modalMineralsConfirm');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsConfirm';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:400px;">
          <div class="modal-header-row mb-2">
            <h3 class="modal-title-text" id="lblConfirmModalTitle">Confirm Action</h3>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsConfirm').style.display='none'">&times;</button>
          </div>
          <p id="lblConfirmModalMessage" class="text-body text-base mb-4" style="line-height:1.5; white-space:pre-line;"></p>
          <div class="modal-footer-row" style="margin-top:0;">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsConfirm').style.display='none'">Cancel</button>
            <button type="button" id="btnExecuteModalConfirm" class="btn-act btn-save-all">Confirm</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('lblConfirmModalTitle').textContent = title;
    document.getElementById('lblConfirmModalMessage').textContent = message;

    const confirmBtn = document.getElementById('btnExecuteModalConfirm');
    confirmBtn.className = isDanger ? 'btn-act' : 'btn-act btn-save-all';
    confirmBtn.style.backgroundColor = isDanger ? '#dc2626' : '';
    confirmBtn.style.color = '#fff';
    confirmBtn.onclick = () => {
      modal.style.display = 'none';
      if (typeof onConfirm === 'function') onConfirm();
    };

    modal.style.display = 'flex';
  }

  function populateSelectOptions(selectId, optionsSet, currentVal) {
    const sel = document.getElementById(selectId);
    if (!sel) return;
    const sorted = Array.from(optionsSet || []).filter(v => v !== undefined && v !== null && v !== '').sort((a, b) => {
      if (a === '(blank)') return -1;
      if (b === '(blank)') return 1;
      return a.localeCompare(b);
    });
    let html = '<option value="">All</option>';
    sorted.forEach(opt => {
      const selected = (currentVal === opt) ? 'selected' : '';
      const styleAttr = (opt === '(blank)') ? 'style="color: #94a3b8; font-weight: 500;"' : '';
      html += `<option value="${escHtml(opt)}" ${styleAttr} ${selected}>${escHtml(opt)}</option>`;
    });
    sel.innerHTML = html;
    sel.value = currentVal || '';
  }

  function formatDbDateOnly(isoStr) {
    if (!isoStr) return '';
    if (typeof formatKstTimestampDetailed === 'function') {
      return formatKstTimestampDetailed(isoStr).slice(0, 10);
    }
    return String(isoStr).slice(0, 10);
  }

  function getKstTimestamp() {
    return (typeof window.getKstTimestamp === 'function')
      ? window.getKstTimestamp()
      : new Date().toISOString().replace('T', ' ').slice(0, 19) + ' KST';
  }

  function updateSyncBadge(text) {
    const el = document.getElementById('mineralsSyncTimestamp');
    if (el) el.textContent = text;
  }

  async function allocateEntityIds(prefix, count = 1) {
    const sb = getSb();
    const { data, error } = await sb.rpc('next_ws_entity_ids', {
      p_prefix: prefix,
      p_count: count
    });
    if (error || !Array.isArray(data) || data.length < count) {
      throw new Error(error?.message || `Failed to generate ${prefix} ID.`);
    }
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
      'Status': row.status || 'In Progress',
      'Created By': row.created_by || '',
      'Created At': formatDbDateOnly(row.created_at),
      'Status Changed': formatDbDateOnly(row.status_changed_at),
      'Remarks': row.remarks || ''
    };
  }

  function mapSubmissionRow(row, projectName = '') {
    const cidsArr = Array.isArray(row.reported_cids)
      ? row.reported_cids
      : (typeof row.reported_cids === 'string' && row.reported_cids.trim()
        ? row.reported_cids.split(',').map(c => c.trim()).filter(Boolean)
        : []);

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
      'Reported Smelters Count': Number(row.reported_smelters_count) || cidsArr.length,
      'Reported CIDs': cidsArr,
      'Issue Details': Array.isArray(row.issue_details) ? row.issue_details : [],
      'File Name': row.file_name || '',
      'Storage Path': row.storage_path || '',
      'Remarks': row.remarks || '',
      'Updated At': row.updated_at || ''
    };
  }

  function mapVendorRow(row) {
    const contacts = Array.isArray(row.contacts) ? row.contacts : [];
    return {
      'Vendor ID': row.id,
      'Company ID': row.company_id || '',
      'Vendor Name (Master)': row.vendor_name || '',
      'Master Vendor Name': row.vendor_name || '',
      'Vendor Code (Internal)': row.vendor_code || '',
      'Internal Code': row.vendor_code || '',
      'Status': row.status || 'Active',
      'Contact 1 Name': contacts[0]?.name || '',
      'Contact 1 Email': contacts[0]?.email || '',
      'Contact 2 Name': contacts[1]?.name || '',
      'Contact 2 Email': contacts[1]?.email || '',
      'Contact 3 Name': contacts[2]?.name || '',
      'Contact 3 Email': contacts[2]?.email || '',
      'Contact 4 Name': contacts[3]?.name || '',
      'Contact 4 Email': contacts[3]?.email || '',
      'Remarks': row.remarks || ''
    };
  }

  // ==========================================
  // 2. 초기화 및 Supabase 데이터 로드
  // ==========================================
  async function init() {
    setupDropZoneEvents();
    await fetchInitialSupabaseData();
    state.initialized = true;
  }

  async function fetchInitialSupabaseData() {
    updateSyncBadge('Syncing...');
    const sb = getSb();
    const ctx = getUserContext();

    try {
      const queries = [
        sb.from('ws_minerals_projects')
          .select('id, company_id, project_name, scope, status, created_by, status_changed_at, remarks, created_at, updated_at')
          .neq('status', 'Deleted')
          .order('created_at', { ascending: false }),
        sb.from('ws_minerals_submissions')
          .select('id, company_id, project_id, status')
          .neq('status', 'Deleted'),
        sb.from('ws_minerals_vendors')
          .select('*')
          .neq('status', 'Deleted')
          .order('vendor_name', { ascending: true })
      ];

      if (ctx.isAdmin) {
        queries.push(
          sb.from('ws_profiles')
            .select('company_id, company_name')
            .order('company_id', { ascending: true })
        );
      }

      const results = await Promise.all(queries);
      const [projRes, subSummaryRes, vndRes, profRes] = results;

      if (projRes.error) throw projRes.error;
      if (subSummaryRes.error) throw subSummaryRes.error;
      if (vndRes.error) throw vndRes.error;

      state.projects = (projRes.data || []).map(mapProjectRow);
      const activeProjectMap = new Map(state.projects.map(p => [p['Project ID'], p['Project Name']]));

      // 디렉토리 진행률 계산용 경량 슬롯 목록 (상세 진입 시 해당 프로젝트 전체 슬롯으로 교체)
      state.submissions = (subSummaryRes.data || [])
        .filter(s => activeProjectMap.has(s.project_id))
        .map(s => mapSubmissionRow(s, activeProjectMap.get(s.project_id)));

      state.vendors = (vndRes.data || []).map(mapVendorRow);

      if (profRes && !profRes.error && Array.isArray(profRes.data)) {
        const tenantMap = new Map();
        profRes.data.forEach(p => {
          const cid = String(p.company_id || '').trim();
          if (cid && !tenantMap.has(cid)) {
            tenantMap.set(cid, String(p.company_name || cid).trim());
          }
        });
        state.tenants = Array.from(tenantMap.entries()).map(([company_id, company_name]) => ({ company_id, company_name }));
      } else {
        state.tenants = [{ company_id: ctx.companyId, company_name: ctx.companyName }];
      }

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
  // 3. 네비게이션 제어 및 단일 쿼리 프로젝트 상세 오픈
  // ==========================================
  function switchSubTab(tabKey, btnElem) {
    document.querySelectorAll('#viewMinerals > .smelter-sub-tabs-wrapper .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#viewMinerals > .smelter-sub-pane').forEach(p => p.classList.remove('active'));

    if (btnElem) btnElem.classList.add('active');

    if (tabKey === 'workspace') {
      document.getElementById('mineralsSubPaneWorkspace')?.classList.add('active');
    } else if (tabKey === 'vendors') {
      document.getElementById('mineralsSubPaneVendors')?.classList.add('active');
      renderVendorMasterTable();
    }
  }

  function switchProjectSubTab(subTabKey, btnElem) {
    state.activeProjectSubTab = subTabKey;
    document.querySelectorAll('#mineralsProjectDetailView .smelter-sub-tab-btn').forEach(b => b.classList.remove('active'));
    document.querySelectorAll('#mineralsProjectDetailView .smelter-sub-pane').forEach(p => p.classList.remove('active'));

    if (btnElem) btnElem.classList.add('active');

    if (subTabKey === 'slots') {
      document.getElementById('projPaneSlots')?.classList.add('active');
      renderSlotsTable();
    } else if (subTabKey === 'allSmelters') {
      document.getElementById('projPaneAllSmelters')?.classList.add('active');
      renderAllSmeltersTable();
    } else if (subTabKey === 'uniqueSmelters') {
      document.getElementById('projPaneUniqueSmelters')?.classList.add('active');
      renderUniqueSmeltersTable();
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
    state.activeProjectData = { snapshot: null, backupsBySlotId: {} };
    state.uniqueSmeltersFilterChangedOnly = false;

    const project = state.projects.find(p => p['Project ID'] === projectId);
    if (!project) return;

    document.getElementById('mineralsProjectsListView').style.display = 'none';
    const detailView = document.getElementById('mineralsProjectDetailView');
    detailView.style.display = 'flex';

    const titleEl = document.getElementById('mineralsActiveProjectTitleDisplay');
    if (titleEl) titleEl.textContent = `${project['Project Name']} (${project['Scope'] || 'CMRT'})`;

    applyProjectLockState(project);
    switchProjectSubTab('slots', document.getElementById('btnProjTabSlots'));
    updateSyncBadge('Loading Project...');

    try {
      const sb = getSb();
      // 단 1회 경량 쿼리로 슬롯·전체 제련소·고유 CID 렌더링 데이터 일괄 조회 (full_backup 제외)
      const { data: rows, error } = await sb
        .from('ws_minerals_submissions')
        .select('id, company_id, project_id, company_name_template, company_name_master, template_version, scope_class, status, smelter_verification, reported_smelters_count, reported_cids, issue_details, file_name, storage_path, remarks, created_at, updated_at')
        .eq('project_id', projectId)
        .neq('status', 'Deleted')
        .order('created_at', { ascending: true });

      if (error) throw error;

      const mappedSlots = (rows || []).map(r => mapSubmissionRow(r, project['Project Name']));
      state.submissions = [
        ...state.submissions.filter(s => s['Project ID'] !== projectId),
        ...mappedSlots
      ];

      renderSlotsTable();
      renderAllSmeltersTable();
      renderUniqueSmeltersTable();
      updateProjectSubTabBadges();

      // Completed 프로젝트인 경우에만 저장된 Audit Snapshot 조회
      if (project['Status'] === 'Completed') {
        const { data: projSnap, error: snapErr } = await sb
          .from('ws_minerals_projects')
          .select('snapshot')
          .eq('id', projectId)
          .single();

        if (!snapErr && projSnap?.snapshot) {
          state.activeProjectData.snapshot = projSnap.snapshot;
          renderAllSmeltersTable();
          renderUniqueSmeltersTable();
        }
      }

      updateSyncBadge(`Last Synced: ${getKstTimestamp()}`);
    } catch (err) {
      console.error('[MineralsSuite] Project Detail Load Error:', err);
      updateSyncBadge('Sync Error');
      showToast(`[Load Error] ${err.message}`, true);
    }
  }

  function applyProjectLockState(project) {
    const isCompleted = (project['Status'] === 'Completed');
    const dropZone = document.getElementById('mineralsDropZone');
    const addVendorBtn = document.querySelector("button[onclick*='openAddSlotModal']");

    if (addVendorBtn) {
      addVendorBtn.style.display = isCompleted ? 'none' : 'inline-flex';
    }

    if (!dropZone) return;

    if (isCompleted) {
      dropZone.style.pointerEvents = 'none';
      dropZone.style.cursor = 'default';
      dropZone.style.borderStyle = 'solid';
      dropZone.style.borderColor = '#cbd5e1';
      dropZone.style.backgroundColor = '#f8fafc';

      dropZone.innerHTML = `
        <div class="gadsl-upload-icon-wrap" style="width:42px; height:42px; font-size:1.3rem; background:#ffffff; border-color:#cbd5e1;">
          <span>🔒</span>
        </div>
        <div class="gadsl-upload-content">
          <h4 class="gadsl-upload-title text-main flex-start gap-2" style="font-size:0.92rem;">
            <span>Audit Snapshot Locked</span>
          </h4>
          <p class="gadsl-upload-subtitle text-body" style="font-size:0.78rem; margin:2px 0 0;">
            - The current view is fixed to the snapshot captured at the time of completion.<br>
            - Smelter verification information may differ from the current database records.
          </p>
        </div>
      `;
    } else {
      dropZone.style.pointerEvents = 'auto';
      dropZone.style.cursor = 'pointer';
      dropZone.style.borderStyle = 'dashed';
      dropZone.style.borderColor = '';
      dropZone.style.backgroundColor = '';

      dropZone.innerHTML = `
        <div class="gadsl-upload-icon-wrap" style="width:42px; height:42px; font-size:1.3rem;">
          <span>📥</span>
        </div>
        <div class="gadsl-upload-content">
          <h4 class="gadsl-upload-title" style="font-size:0.92rem;" id="mineralsDropZoneTitle">Drop Official ${escHtml(project['Scope'] || 'RMI')} Excel Files Here (.xlsx)</h4>
          <p class="gadsl-upload-subtitle text-xs text-muted">Auto-identifies Company Name, Version &amp; Scope, Extracts template data, Evaluates Conformance</p>
        </div>
        <input type="file" id="mineralsFileInput" accept=".xlsx, .xls" multiple style="display:none;" onchange="MineralsSuite.handleFileInputChange(event)">
      `;
    }
  }

  // ==========================================
  // 4. 프로젝트 디렉토리 (Projects Directory - 50개 페이징)
  // ==========================================
  function onProjectFilterChange(field, val) {
    state.filters.projects[field] = val.trim();
    state.projectsCurrentPage = 1;
    clearTimeout(filterDebounceTimers['projects']);
    filterDebounceTimers['projects'] = setTimeout(renderProjectsDirectory, 120);
  }

  function resetProjectFilters() {
    state.filters.projects = { name: '', scope: '', creator: '', date: '', status: '', statusChanged: '', remarks: '' };
    state.projectsCurrentPage = 1;
    document.querySelectorAll('#mineralsProjectsFilterRow input').forEach(inp => inp.value = '');
    document.querySelectorAll('#mineralsProjectsFilterRow select').forEach(sel => sel.value = '');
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

    const ctx = getUserContext();
    const f = state.filters.projects;
    const optScopes = new Set();
    const optStatuses = new Set();

    state.projects.forEach(proj => {
      const s = String(proj['Scope'] || '').trim();
      const st = String(proj['Status'] || '').trim();
      if (st === 'Deleted') return;

      if (!s || s === '-') optScopes.add('(blank)');
      else optScopes.add(s);

      if (!st || st === '-') optStatuses.add('(blank)');
      else optStatuses.add(st);
    });

    populateSelectOptions('filterProject_scope', optScopes, f.scope);
    populateSelectOptions('filterProject_status', optStatuses, f.status);

    const matchedProjects = state.projects.filter(proj => {
      const pName = proj['Project Name'] || '';
      const rawScope = String(proj['Scope'] || '').trim();
      const pCreator = proj['Created By'] || '';
      const pDate = (proj['Created At'] || '').slice(0, 10);
      const rawStatus = String(proj['Status'] || '').trim();
      const pRemarks = proj['Remarks'] || '';

      if (rawStatus === 'Deleted') return false;

      const rawStatusChanged = String(proj['Status Changed'] || '').trim();
      const pStatusChanged = rawStatusChanged.length >= 10 ? rawStatusChanged.slice(0, 10) : (rawStatusChanged || '-');

      if (f.name && !pName.toLowerCase().includes(f.name.toLowerCase())) return false;

      if (f.scope) {
        if (f.scope === '(blank)') {
          if (rawScope && rawScope !== '-') return false;
        } else if (rawScope !== f.scope) {
          return false;
        }
      }

      if (f.creator && !pCreator.toLowerCase().includes(f.creator.toLowerCase())) return false;
      if (f.date && !pDate.toLowerCase().includes(f.date.toLowerCase())) return false;

      if (f.status) {
        if (f.status === '(blank)') {
          if (rawStatus && rawStatus !== '-') return false;
        } else if (rawStatus !== f.status) {
          return false;
        }
      }

      if (f.statusChanged && !pStatusChanged.toLowerCase().includes(f.statusChanged.toLowerCase())) return false;
      if (f.remarks && !pRemarks.toLowerCase().includes(f.remarks.toLowerCase())) return false;
      return true;
    });

    state.filteredProjectsCount = matchedProjects.length;
    const totalPages = Math.max(1, Math.ceil(state.filteredProjectsCount / state.projectsPageSize));
    if (state.projectsCurrentPage > totalPages) state.projectsCurrentPage = totalPages;
    if (state.projectsCurrentPage < 1) state.projectsCurrentPage = 1;

    const startIdx = (state.projectsCurrentPage - 1) * state.projectsPageSize;
    const pagedProjects = matchedProjects.slice(startIdx, startIdx + state.projectsPageSize);

    let html = '';

    pagedProjects.forEach(proj => {
      const pName = proj['Project Name'] || '';
      const rawScope = String(proj['Scope'] || '').trim();
      const pCreator = proj['Created By'] || '';
      const pDate = (proj['Created At'] || '').slice(0, 10);
      const rawStatus = String(proj['Status'] || '').trim();
      const pRemarks = proj['Remarks'] || '';
      const rawStatusChanged = String(proj['Status Changed'] || '').trim();
      const pStatusChanged = rawStatusChanged.length >= 10 ? rawStatusChanged.slice(0, 10) : '';

      const pId = proj['Project ID'];
      const pCompId = proj['Company ID'] || '';
      const slots = state.submissions.filter(s => s['Project ID'] === pId && s['Status'] !== 'Deleted');
      const submitted = slots.filter(s => s['Status'] === 'Submitted').length;
      const total = slots.length;

      let progressHtml = `<span class="font-mono text-muted">0/0 (0%)</span>`;
      if (total > 0 && submitted > 0) {
        const pct = Math.round((submitted / total) * 100);
        progressHtml = `
          <div class="flex-center gap-2">
            <div style="width:70px; height:6px; background:#e2e8f0; border-radius:3px; overflow:hidden;">
              <div style="width:${pct}%; height:100%; background:var(--primary-green);"></div>
            </div>
            <span class="font-mono text-body">${submitted}/${total} (${pct}%)</span>
          </div>
        `;
      } else if (total > 0) {
        progressHtml = `<span class="font-mono text-muted">0/${total} (0%)</span>`;
      }

      let scopeHtml = '';
      if (rawScope === 'CMRT') scopeHtml = '<span class="font-mono text-info">CMRT</span>';
      else if (rawScope === 'EMRT') scopeHtml = '<span class="font-mono text-warning">EMRT</span>';
      else if (rawScope === 'AMRT') scopeHtml = '<span class="font-mono" style="color:#7c3aed;">AMRT</span>';
      else if (rawScope && rawScope !== '-') scopeHtml = `<span class="font-mono text-muted">${escHtml(rawScope)}</span>`;

      let statusHtml = '';
      if (rawStatus === 'Completed') statusHtml = '<span class="text-primary">Completed</span>';
      else if (rawStatus === 'In Progress') statusHtml = '<span class="text-info">In Progress</span>';
      else if (rawStatus && rawStatus !== '-') statusHtml = `<span class="text-muted">${escHtml(rawStatus)}</span>`;

      const tenantTag = (ctx.isAdmin && pCompId && pCompId !== ctx.companyId)
        ? `<span class="font-mono text-xs text-muted" style="background:#f1f5f9; padding:1px 5px; border-radius:4px; margin-left:4px;">${escHtml(pCompId)}</span>`
        : '';

      html += `
        <tr>
          <td class="data-cell cell-left cell-ellipsis" style="padding:8px 12px;">
            <a href="javascript:void(0)" onclick="MineralsSuite.openProjectWorkspace('${escHtml(pId)}')"
               class="text-info flex-start gap-1"
               style="text-decoration:none; cursor:pointer;"
               onmouseover="this.style.textDecoration='underline'"
               onmouseout="this.style.textDecoration='none'"
               title="${escHtml(pName)}">
              <span style="font-size:0.95rem;">📁</span>
              <span class="cell-ellipsis" style="max-width:200px;">${escHtml(pName)}</span>
              ${tenantTag}
            </a>
          </td>
          <td class="data-cell cell-center">${progressHtml}</td>
          <td class="data-cell cell-center">${scopeHtml}</td>
          <td class="data-cell cell-center cell-ellipsis text-muted" title="${escHtml(pCreator)}">${escHtml(pCreator)}</td>
          <td class="data-cell cell-center font-mono text-muted">${escHtml(pDate)}</td>
          <td class="data-cell cell-center">${statusHtml}</td>
          <td class="data-cell cell-center font-mono text-muted">${escHtml(pStatusChanged)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(pRemarks)}">${escHtml(pRemarks)}</td>
          <td class="data-cell cell-center">
            <div class="flex-center gap-1">
              <button type="button" class="btn-row-action btn-edit" onclick="MineralsSuite.openEditProjectModal('${escHtml(pId)}')" title="Edit Project Status & Remarks">📝</button>
              <button type="button" class="btn-row-action btn-del" onclick="MineralsSuite.deleteProject('${escHtml(pId)}')" title="Delete Project">🗑️</button>
            </div>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="9" class="empty-state-row text-sm">No matching projects found.</td></tr>`;

    const badge = document.getElementById('mineralsProjectsCountBadge');
    if (badge) badge.textContent = `${state.filteredProjectsCount} of ${state.projects.length} projects`;

    const pageInfo = document.getElementById('mineralsProjectsPageInfoDisplay');
    if (pageInfo) pageInfo.textContent = `Page ${state.projectsCurrentPage} of ${totalPages}`;

    const btnPrev = document.getElementById('btnMineralsProjectsPrevPage');
    const btnNext = document.getElementById('btnMineralsProjectsNextPage');
    if (btnPrev) btnPrev.disabled = (state.projectsCurrentPage <= 1);
    if (btnNext) btnNext.disabled = (state.projectsCurrentPage >= totalPages);
  }

  // ==========================================
  // 5-A. [서브탭 1] 슬롯 진행 현황 (Slots Table)
  // ==========================================
  function onSlotFilterChange(field, val) {
    state.filters.slots[field] = val.toLowerCase().trim();
    clearTimeout(filterDebounceTimers['slots']);
    filterDebounceTimers['slots'] = setTimeout(renderSlotsTable, 120);
  }

  function resetSlotFilters() {
    state.filters.slots = { tmplName: '', masterName: '', version: '', status: '', verify: '', file: '', remarks: '' };
    document.querySelectorAll('#mineralsSlotsFilterRow input').forEach(inp => inp.value = '');
    renderSlotsTable();
  }

  async function downloadSubmissionFile(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot || !slot['Storage Path']) {
      showToast('No file stored for this submission.', true);
      return;
    }

    try {
      const sb = getSb();
      const downloadName = slot['File Name'] || 'submission.xlsx';
      const { data, error } = await sb.storage
        .from(STORAGE_BUCKET)
        .createSignedUrl(slot['Storage Path'], 60, { download: downloadName });

      if (error || !data?.signedUrl) {
        throw new Error(error?.message || 'Failed to generate download link.');
      }

      const a = document.createElement('a');
      a.href = data.signedUrl;
      a.download = downloadName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
    } catch (err) {
      showToast(`[Download Error] ${err.message}`, true);
    }
  }

  function renderSlotsTable() {
    const tbody = document.getElementById('mineralsSlotsTableBody');
    if (!tbody) return;

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');
    const slots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted');
    const f = state.filters.slots;

    let html = '';
    let matchCount = 0;

    slots.forEach(slot => {
      const isSubmitted = slot['Status'] === 'Submitted';
      const tmplName = slot['Company Name (Template)'] || '';
      const masterName = slot['Company Name (Master)'] || '';
      const version = slot['Template Version'] || '';
      const status = slot['Status'] || '';
      const verify = slot['Smelter Verification'] || '';
      const fileName = slot['File Name'] || '';
      const remarks = slot['Remarks'] || '';

      if (f.tmplName && !tmplName.toLowerCase().includes(f.tmplName)) return;
      if (f.masterName && !masterName.toLowerCase().includes(f.masterName)) return;
      if (f.version && !version.toLowerCase().includes(f.version)) return;
      if (f.status && !status.toLowerCase().includes(f.status)) return;
      if (f.verify && !verify.toLowerCase().includes(f.verify)) return;
      if (f.file && !fileName.toLowerCase().includes(f.file)) return;
      if (f.remarks && !remarks.toLowerCase().includes(f.remarks)) return;

      matchCount++;

      let verifyBadgeHtml = '';
      if (isSubmitted) {
        verifyBadgeHtml = `
          <a href="javascript:void(0)" onclick="MineralsSuite.openSmelterVerificationModal('${escHtml(slot['Slot ID'])}')"
             class="text-info font-normal" style="text-decoration:none; cursor:pointer;"
             onmouseover="this.style.textDecoration='underline'"
             onmouseout="this.style.textDecoration='none'"
             title="Click to inspect reported smelters">
            ${escHtml(verify || 'Action Needed')}
          </a>
        `;
      }

      let fileCell = '';
      if (slot['Storage Path']) {
        fileCell = `
          <a href="javascript:void(0)" onclick="MineralsSuite.downloadSubmissionFile('${escHtml(slot['Slot ID'])}')"
             class="text-info" style="text-decoration:none; font-size:1.05rem; cursor:pointer;"
             data-tooltip="${escHtml(fileName || 'Click to download')}">
            <span>📄</span>
          </a>
        `;
      }

      let tmplCellHtml = '';
      if (tmplName && tmplName !== '-' && isSubmitted) {
        tmplCellHtml = `
          <a href="javascript:void(0)" onclick="MineralsSuite.openMrtInspectionDrawer('${escHtml(slot['Slot ID'])}')"
             class="text-info" style="text-decoration:none; cursor:pointer;"
             onmouseover="this.style.textDecoration='underline'"
             onmouseout="this.style.textDecoration='none'"
             title="Click to inspect uploaded declaration & products">
            <span class="cell-ellipsis" style="max-width:180px;">${escHtml(tmplName)}</span>
          </a>
        `;
      } else if (tmplName && tmplName !== '-') {
        tmplCellHtml = `<span class="text-muted">${escHtml(tmplName)}</span>`;
      }

      const editMappingBtn = isCompleted ? '' : `<button type="button" class="btn-row-action btn-edit" onclick="MineralsSuite.editSlotMasterMapping('${escHtml(slot['Slot ID'])}')" data-tooltip="Select standard master vendor">✏️</button>`;
      const actionButtons = isCompleted ? '<span class="text-muted">🔒 Locked</span>' : `
        <div class="flex-center gap-1">
          <button type="button" class="btn-row-action text-info" onclick="MineralsSuite.triggerSlotFileUpload('${escHtml(slot['Slot ID'])}')" title="Replace / Re-upload Revision File">🔄</button>
          <button type="button" class="btn-row-action btn-edit" onclick="MineralsSuite.openEditRemarksModal('${escHtml(slot['Slot ID'])}')" title="Edit Remarks">📝</button>
          <button type="button" class="btn-row-action btn-del" onclick="MineralsSuite.deleteSlot('${escHtml(slot['Slot ID'])}')" title="Delete Slot">🗑️</button>
        </div>
      `;

      const versionClean = (version && version !== '-') ? version : '';
      const remarksClean = (remarks && remarks !== '-') ? remarks : '';

      html += `
        <tr>
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px;">${tmplCellHtml}</td>
          <td class="data-cell cell-left cell-ellipsis text-body">
            <div class="flex-start gap-1" style="max-width:100%;">
              <span class="cell-ellipsis" title="${escHtml(masterName)}">${masterName ? escHtml(masterName) : '<span class="text-muted">(Unmapped)</span>'}</span>
              ${editMappingBtn}
            </div>
          </td>
          <td class="data-cell cell-center text-body">${escHtml(versionClean)}</td>
          <td class="data-cell cell-center" style="color:${isSubmitted ? 'var(--primary-green)' : '#94a3b8'};">${escHtml(status)}</td>
          <td class="data-cell cell-center">${verifyBadgeHtml}</td>
          <td class="data-cell cell-center">${fileCell}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(remarksClean)}">${escHtml(remarksClean)}</td>
          <td class="data-cell cell-center">${actionButtons}</td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="8" class="empty-state-row text-sm">No matching slots found.</td></tr>`;
    const badgeEl = document.getElementById('mineralsSlotsCountBadge');
    if (badgeEl) badgeEl.textContent = `${matchCount} slots`;
    updateProjectSubTabBadges();
  }

  // ==========================================
  // 5-B. [서브탭 2] Smelters (All by vendor)
  // ==========================================
  function checkMineralsMultiMatch(val, selectedSet) {
    if (!selectedSet || !selectedSet.size) return true;
    const s = String(val || '').trim();
    if (!s || s === '-') {
      return selectedSet.has('(blank)');
    }
    return selectedSet.has(s);
  }

  function onAllSmeltersFilterChange(field, val) {
    state.filters.allSmelters[field] = val.trim();
    clearTimeout(filterDebounceTimers['allSmelters']);
    filterDebounceTimers['allSmelters'] = setTimeout(renderAllSmeltersTable, 120);
  }

  function resetAllSmeltersFilters() {
    state.filters.allSmelters = {
      supplier: new Set(),
      metal: '',
      cid: '',
      status: new Set(),
      cahra: new Set(),
      socs: new Set(),
      level: new Set(),
      facility: '',
      country: ''
    };
    document.querySelectorAll('#mineralsAllSmeltersFilterRow input').forEach(inp => inp.value = '');
    ['supplier', 'status', 'cahra', 'socs', 'level'].forEach(k => {
      const txt = document.getElementById(`allMsText_${k}`);
      if (txt) txt.textContent = 'All';
    });
    state.allSmeltersFilterExceptConf = false;
    renderAllSmeltersTable();
  }

  function filterAllSmeltersExceptConf() {
    state.allSmeltersFilterExceptConf = !state.allSmeltersFilterExceptConf;
    renderAllSmeltersTable();
  }

  function renderAllSmeltersTable() {
    const tbody = document.getElementById('mineralsAllSmeltersTableBody');
    if (!tbody) return;

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');

    let rawRows = [];
    if (isCompleted && state.activeProjectData?.snapshot?.allSmelters) {
      rawRows = state.activeProjectData.snapshot.allSmelters;
    } else {
      const masterDb = window.consolidatedDataStore || [];
      const aggregated = MineralsParser.aggregateAllSmelters(state.submissions, state.activeProjectId, masterDb);
      rawRows = aggregated.rows;
    }

    const f = state.filters.allSmelters;
    let totalRowCount = 0;
    let html = '';

    rawRows.forEach(r => {
      if (state.allSmeltersFilterExceptConf && r.ddStatus === 'Conformant') return;

      if (f.supplier?.size && !checkMineralsMultiMatch(r.supplierLabel, f.supplier)) return;
      if (f.metal && !r.metal.toLowerCase().includes(f.metal.toLowerCase())) return;
      if (f.cid && !r.cid.toLowerCase().includes(f.cid.toLowerCase())) return;
      if (f.status?.size && !checkMineralsMultiMatch(r.ddStatus, f.status)) return;
      if (f.cahra?.size && !checkMineralsMultiMatch(r.cahra, f.cahra)) return;
      if (f.socs?.size && !checkMineralsMultiMatch(r.socs, f.socs)) return;
      if (f.level?.size && !checkMineralsMultiMatch(r.level, f.level)) return;
      if (f.facility && !r.facName.toLowerCase().includes(f.facility.toLowerCase())) return;
      if (f.country && !r.country.toLowerCase().includes(f.country.toLowerCase())) return;

      totalRowCount++;

      const cleanVal = v => (!v || v === '-') ? '' : v;
      const metal = cleanVal(r.metal);
      const level = cleanVal(r.level);
      const country = cleanVal(r.country);
      const facName = cleanVal(r.facName);
      const socVal = (r.socs && r.socs.startsWith('Y')) ? r.socs : '';

      html += `
        <tr>
          <td class="data-cell cell-left cell-ellipsis text-main" style="padding-left:10px;" title="${escHtml(r.supplierLabel)}">${escHtml(r.supplierLabel)}</td>
          <td class="data-cell cell-center">${escHtml(metal)}</td>
          <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
          <td class="data-cell cell-center">${r.statusHtml}</td>
          <td class="data-cell cell-center">${r.cahraHtml}</td>
          <td class="data-cell cell-center text-danger">${escHtml(socVal)}</td>
          <td class="data-cell cell-center">${MineralsParser.getLevelBadge(level)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(facName)}">${escHtml(facName)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(country)}">${escHtml(country)}</td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="9" class="empty-state-row text-sm">No matching smelters found.</td></tr>`;
    const badge = document.getElementById('mineralsAllSmeltersBadge');
    if (badge) badge.textContent = `${totalRowCount} records`;
  }

  // ==========================================
  // 5-C. [서브탭 3] Smelters (Unique IDs) - In-cell Diff Engine
  // ==========================================
  function onUniqueSmeltersFilterChange(field, val) {
    state.filters.uniqueSmelters[field] = val.trim();
    clearTimeout(filterDebounceTimers['uniqueSmelters']);
    filterDebounceTimers['uniqueSmelters'] = setTimeout(renderUniqueSmeltersTable, 120);
  }

  function resetUniqueSmeltersFilters() {
    state.filters.uniqueSmelters = {
      metal: '',
      cid: '',
      status: new Set(),
      cahra: new Set(),
      socs: new Set(),
      level: new Set(),
      facility: '',
      country: '',
      supplier: new Set()
    };
    document.querySelectorAll('#mineralsUniqueSmeltersFilterRow input').forEach(inp => inp.value = '');
    ['status', 'cahra', 'socs', 'level', 'supplier'].forEach(k => {
      const txt = document.getElementById(`uniqueMsText_${k}`);
      if (txt) txt.textContent = 'All';
    });
    state.uniqueSmeltersFilterExceptConf = false;
    state.uniqueSmeltersFilterChangedOnly = false;
    renderUniqueSmeltersTable();
  }

  function filterUniqueSmeltersExceptConf() {
    state.uniqueSmeltersFilterExceptConf = !state.uniqueSmeltersFilterExceptConf;
    renderUniqueSmeltersTable();
  }

  function toggleUniqueChangedOnlyFilter() {
    state.uniqueSmeltersFilterChangedOnly = !state.uniqueSmeltersFilterChangedOnly;
    renderUniqueSmeltersTable();
  }

  function renderUniqueSmeltersTable() {
    const tbody = document.getElementById('mineralsUniqueSmeltersTableBody');
    if (!tbody) return;

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');
    const masterDb = window.consolidatedDataStore || [];

    let processedRows = [];

    if (isCompleted && state.activeProjectData?.snapshot?.uniqueSmelters) {
      processedRows = MineralsParser.compareUniqueSmeltersDiff(state.activeProjectData.snapshot.uniqueSmelters, masterDb);
    } else {
      const aggregated = MineralsParser.aggregateUniqueSmelters(state.submissions, state.activeProjectId, masterDb);
      processedRows = aggregated.rows;
    }

    updateDiffFilterButtonUI(isCompleted, processedRows);

    const f = state.filters.uniqueSmelters;
    let uniqueRenderedCount = 0;
    let html = '';

    processedRows.forEach(r => {
      if (state.uniqueSmeltersFilterExceptConf && (r.liveStatus || r.ddStatus) === 'Conformant') return;
      if (state.uniqueSmeltersFilterChangedOnly && !r.isChanged) return;

      if (f.metal && !r.metal.toLowerCase().includes(f.metal.toLowerCase())) return;
      if (f.cid && !r.cid.toLowerCase().includes(f.cid.toLowerCase())) return;
      if (f.status?.size && !checkMineralsMultiMatch(r.ddStatus, f.status)) return;
      if (f.cahra?.size && !checkMineralsMultiMatch(r.cahra, f.cahra)) return;
      if (f.socs?.size && !checkMineralsMultiMatch(r.socs, f.socs)) return;
      if (f.level?.size && !checkMineralsMultiMatch(r.level, f.level)) return;
      if (f.facility && !r.facName.toLowerCase().includes(f.facility.toLowerCase())) return;
      if (f.country && !r.country.toLowerCase().includes(f.country.toLowerCase())) return;
      if (f.supplier?.size && !r.suppliersArr.some(s => checkMineralsMultiMatch(s, f.supplier))) return;

      uniqueRenderedCount++;

      const cleanVal = v => (!v || v === '-') ? '' : v;
      const metal = cleanVal(r.metal);
      const level = cleanVal(r.level);
      const country = cleanVal(r.country);
      const facName = cleanVal(r.facName);

      const statusCellHtml = (isCompleted && r.diffStatusHtml) ? r.diffStatusHtml : r.statusHtml;
      const cahraCellHtml = (isCompleted && r.diffCahraHtml) ? r.diffCahraHtml : r.cahraHtml;
      const socsCellHtml = (isCompleted && r.diffSocsHtml) ? r.diffSocsHtml : (r.socs && r.socs.startsWith('Y') ? `<span class="text-danger">${escHtml(r.socs)}</span>` : '');

      const trBg = (isCompleted && r.isChanged) ? 'background-color:#fffbeb;' : '';

      html += `
        <tr style="${trBg}">
          <td class="data-cell cell-center">${escHtml(metal)}</td>
          <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
          <td class="data-cell cell-center">${statusCellHtml}</td>
          <td class="data-cell cell-center">${cahraCellHtml}</td>
          <td class="data-cell cell-center">${socsCellHtml}</td>
          <td class="data-cell cell-center">${MineralsParser.getLevelBadge(level)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(facName)}">${escHtml(facName)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(country)}">${escHtml(country)}</td>
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px;" title="${escHtml(r.suppliersText)}">
            <span class="text-muted">[${r.suppliersArr.length}]</span> ${escHtml(r.suppliersText)}
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="9" class="empty-state-row text-sm">No unique smelters found.</td></tr>`;
    const badge = document.getElementById('mineralsUniqueSmeltersBadge');
    if (badge) badge.textContent = `${uniqueRenderedCount} unique CIDs`;
  }

  function updateDiffFilterButtonUI(isCompleted, rows) {
    let btn = document.getElementById('btnUniqueFilterChangedOnly');
    const actionsContainer = document.querySelector('#projPaneUniqueSmelters .viewer-actions');

    if (!isCompleted) {
      if (btn) btn.style.display = 'none';
      return;
    }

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
      btn.style.alignItems = 'center';
      btn.style.gap = '5px';
      btn.style.fontWeight = '700';
      btn.style.fontSize = '0.80rem';
      btn.style.transition = 'all 0.15s ease';

      btn.innerHTML = `🔄 Status Changed <span style="background:${changedCount > 0 ? '#dc2626' : '#64748b'}; color:#ffffff; padding:1px 7px; border-radius:10px; font-size:0.72rem; font-weight:700; margin-left:2px;">${changedCount}</span>`;

      if (state.uniqueSmeltersFilterChangedOnly) {
        btn.style.backgroundColor = '#fee2e2';
        btn.style.color = '#b91c1c';
        btn.style.borderColor = '#f87171';
        btn.style.boxShadow = '0 0 0 2px rgba(220, 38, 38, 0.2)';
      } else {
        btn.style.backgroundColor = '#fef3c7';
        btn.style.color = '#92400e';
        btn.style.borderColor = '#f59e0b';
        btn.style.boxShadow = 'none';
      }
    }
  }

  // ==========================================
  // [엑셀 Export & 클립보드 복사 엔진 - Parser 위임]
  // ==========================================
  function exportAllSmeltersExcel() {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const pName = project ? project['Project Name'] : 'Project';
    try {
      const ok = MineralsParser.exportHtmlTableToExcel('mineralsAllSmeltersTable', 'All_Reported_Smelters', 'All Smelters', pName);
      if (!ok) showToast('No data to export.', true);
      else showToast('Exported All Smelters to Excel.');
    } catch (e) {
      showToast(`[Export Error] ${e.message}`, true);
    }
  }

  function exportUniqueSmeltersExcel() {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const pName = project ? project['Project Name'] : 'Project';
    try {
      const ok = MineralsParser.exportHtmlTableToExcel('mineralsUniqueSmeltersTable', 'Unique_Smelters', 'Unique Smelters', pName);
      if (!ok) showToast('No data to export.', true);
      else showToast('Exported Unique Smelters to Excel.');
    } catch (e) {
      showToast(`[Export Error] ${e.message}`, true);
    }
  }

  function copyUniqueCidsOnly() {
    const table = document.getElementById('mineralsUniqueSmeltersTable');
    if (!table) return;

    const cids = [];
    table.querySelectorAll('tbody tr').forEach(tr => {
      const cidEl = tr.querySelector('.clickable-cid');
      const cidText = cidEl ? (cidEl.getAttribute('data-cid') || cidEl.textContent.trim()) : '';
      if (cidText && cidText !== '-') cids.push(cidText);
    });

    if (!cids.length) {
      showToast('No CIDs to copy.', true);
      return;
    }

    navigator.clipboard.writeText(cids.join('\n'))
      .then(() => showToast(`Copied ${cids.length} unique CIDs to clipboard!`))
      .catch(() => showToast('Failed to copy CIDs.', true));
  }

  async function copyUniqueSmeltersAll() {
    const table = document.getElementById('mineralsUniqueSmeltersTable');
    if (!table) return;

    const rowsData = [];
    const headers = ['Metal', 'CID', 'DD Status', 'CAHRA Basis', 'SoCs', 'Level', 'Standard Facility Name', 'Country', 'Reported By (Vendor)'];

    table.querySelectorAll('tbody tr').forEach(tr => {
      const cells = [];
      tr.querySelectorAll('td').forEach(td => {
        const badgeEl = td.querySelector('.clickable-cid');
        cells.push(badgeEl && badgeEl.getAttribute('data-cid') ? badgeEl.getAttribute('data-cid') : td.textContent.trim().replace(/\s+/g, ' '));
      });
      if (cells.length === headers.length) rowsData.push(cells);
    });

    if (!rowsData.length) {
      showToast('No unique smelters to copy.', true);
      return;
    }

    const btn = document.getElementById('btnCopyUniqueAll');
    const ok = await MineralsParser.copyFormattedTable(headers, rowsData, btn, '📑 Copy (All)');
    if (ok) showToast(`Copied ${rowsData.length} records formatted for Email!`);
  }

  function updateProjectSubTabBadges() {
    const slots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted');
    const submittedSlots = slots.filter(s => s['Status'] === 'Submitted');

    let totalReportedCount = 0;
    const uniqueSet = new Set();

    submittedSlots.forEach(s => {
      const cids = Array.isArray(s['Reported CIDs']) ? s['Reported CIDs'] : [];
      totalReportedCount += cids.length;
      cids.forEach(c => uniqueSet.add(String(c).toUpperCase()));
    });

    const bSlots = document.getElementById('badgeProjSlotsCount');
    if (bSlots) bSlots.textContent = slots.length;

    const bAll = document.getElementById('badgeProjAllSmeltersCount');
    if (bAll) bAll.textContent = totalReportedCount;

    const bUni = document.getElementById('badgeProjUniqueSmeltersCount');
    if (bUni) bUni.textContent = uniqueSet.size;
  }

  // ==========================================
  // 6. 엑셀 업로드 핸들러 (Supabase Storage 바이너리 + DB Upsert)
  // ==========================================
  function setupDropZoneEvents() {
    const dropZone = document.getElementById('mineralsDropZone');
    if (!dropZone) return;

    ['dragenter', 'dragover'].forEach(name => {
      dropZone.addEventListener(name, e => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.style.borderColor = 'var(--primary-green)';
        dropZone.style.backgroundColor = 'var(--primary-green-subtle)';
      });
    });

    ['dragleave', 'drop'].forEach(name => {
      dropZone.addEventListener(name, e => {
        e.preventDefault();
        e.stopPropagation();
        dropZone.style.borderColor = '';
        dropZone.style.backgroundColor = '';
      });
    });

    dropZone.addEventListener('drop', e => {
      e.preventDefault();
      e.stopPropagation();
      const files = e.dataTransfer.files;
      if (files && files.length > 0) handleIncomingMrtFiles(files, state.uploadTargetSlotId);
    });
  }

  function handleFileInputChange(e) {
    const files = e.target.files;
    if (files && files.length > 0) handleIncomingMrtFiles(files, state.uploadTargetSlotId);
    e.target.value = '';
    const inp = document.getElementById('mineralsFileInput');
    if (inp) inp.multiple = true;
  }

  function triggerSlotFileUpload(slotId) {
    state.uploadTargetSlotId = slotId;
    const inp = document.getElementById('mineralsFileInput');
    if (inp) {
      inp.multiple = false;
      inp.click();
    }
  }

  async function handleIncomingMrtFiles(fileList, forcedSlotId = null) {
    const files = Array.from(fileList || []);
    if (!files.length) return;

    const targetSlot = files.length === 1 ? forcedSlotId : null;
    for (let i = 0; i < files.length; i++) {
      if (files.length > 1) {
        updateSyncBadge(`Uploading (${i + 1}/${files.length})...`);
      }
      await handleIncomingMrtFile(files[i], targetSlot);
    }
  }

  async function handleIncomingMrtFile(file, forcedSlotId = null) {
    if (isMrtUploading) return;

    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (!project) {
      showToast('No active project found.', true);
      return;
    }

    if (project['Status'] === 'Completed') {
      showToast('Completed project is locked. Upload is not permitted.', true);
      return;
    }

    isMrtUploading = true;
    updateSyncBadge('Parsing Excel...');

    let uploadedStoragePath = '';

    try {
      const sb = getSb();
      const ctx = getUserContext();
      const targetCompanyId = project['Company ID'] || ctx.companyId;
      const masterDb = window.consolidatedDataStore || [];

      const parsed = await MineralsParser.parseMrtFile(file, project['Scope'], masterDb);

      let targetSlotId = forcedSlotId;
      if (!targetSlotId) {
        const parsedCompName = (parsed.summary.companyNameTemplate || '').trim().toLowerCase();
        const duplicateSlot = state.submissions.find(s => {
          if (s['Project ID'] !== state.activeProjectId || s['Status'] !== 'Submitted') return false;
          const sTmpl = String(s['Company Name (Template)'] || '').trim().toLowerCase();
          return (sTmpl && sTmpl === parsedCompName);
        });

        if (duplicateSlot) {
          const compLabel = duplicateSlot['Company Name (Template)'];
          const proceed = await new Promise(resolve => {
            openConfirmModal(
              'Duplicate Submission Detected',
              `A submission from [${compLabel}] already exists.\nOverwrite and replace previous submission with [${file.name}]?`,
              () => resolve(true),
              false
            );
          });
          targetSlotId = proceed ? duplicateSlot['Slot ID'] : (await allocateEntityIds('SUB', 1))[0];
        } else {
          targetSlotId = (await allocateEntityIds('SUB', 1))[0];
        }
      }

      const existingSlot = state.submissions.find(s => s['Slot ID'] === targetSlotId);
      const oldStoragePath = existingSlot ? (existingSlot['Storage Path'] || '') : '';
      const currentMaster = existingSlot ? (existingSlot['Company Name (Master)'] || '') : '';
      const currentRemarks = existingSlot ? (existingSlot['Remarks'] || '') : '';

      // 1. Supabase Private Storage 바이너리 직접 업로드 (ASCII 안전 이름 + ID 병기)
      updateSyncBadge('Uploading File...');
      const extMatch = file.name.match(/\.(xlsx|xls)$/i);
      const ext = extMatch ? extMatch[0].toLowerCase() : '.xlsx';
      const toSafeSlug = (str) => String(str || '')
        .replace(/[^a-zA-Z0-9_-]+/g, '_')
        .replace(/^_+|_+$/g, '')
        .slice(0, 40);

      const projSlug = toSafeSlug(project['Project Name']);
      const vendorSlug = toSafeSlug(currentMaster || parsed.summary.companyNameTemplate);
      const folderName = projSlug ? `${projSlug}_${state.activeProjectId}` : state.activeProjectId;
      const fileSlug = vendorSlug ? `${vendorSlug}_${targetSlotId}` : targetSlotId;
      const newStoragePath = `${targetCompanyId}/${folderName}/${fileSlug}${ext}`;

      const standardMime = ext === '.xls'
        ? 'application/vnd.ms-excel'
        : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
      const normalizedBlob = new Blob([file], { type: standardMime });

      const { error: uploadErr } = await sb.storage
        .from(STORAGE_BUCKET)
        .upload(newStoragePath, normalizedBlob, {
          upsert: true,
          contentType: standardMime
        });

      if (uploadErr) throw new Error(`Storage upload failed: ${uploadErr.message}`);
      uploadedStoragePath = newStoragePath;

      // 2. ws_minerals_submissions DB Upsert (reported_cids jsonb + full_backup jsonb)
      updateSyncBadge('Saving to DB...');
      const dbPayload = {
        id: targetSlotId,
        company_id: targetCompanyId,
        project_id: state.activeProjectId,
        company_name_template: parsed.summary.companyNameTemplate,
        company_name_master: currentMaster,
        template_version: parsed.summary.templateVersion,
        scope_class: parsed.summary.scopeClass || '',
        status: 'Submitted',
        smelter_verification: parsed.summary.verificationResult,
        reported_smelters_count: parsed.summary.smelterCount,
        reported_cids: parsed.summary.cids,
        issue_details: parsed.summary.issueDetails || [],
        file_name: file.name,
        storage_path: newStoragePath,
        full_backup: parsed.fullBackup,
        remarks: currentRemarks
      };

      const { data: savedRow, error: dbErr } = await sb
        .from('ws_minerals_submissions')
        .upsert(dbPayload, { onConflict: 'id' })
        .select('id, company_id, project_id, company_name_template, company_name_master, template_version, scope_class, status, smelter_verification, reported_smelters_count, reported_cids, issue_details, file_name, storage_path, remarks, created_at, updated_at')
        .single();

      if (dbErr) {
        // DB 저장 실패 시 방금 올린 Storage 고아 파일 정리
        await sb.storage.from(STORAGE_BUCKET).remove([newStoragePath]).catch(() => {});
        throw new Error(`Database save failed: ${dbErr.message}`);
      }

      // 3. 기존 Storage 파일이 있으면 정리 (Best-effort)
      if (oldStoragePath && oldStoragePath !== newStoragePath) {
        sb.storage.from(STORAGE_BUCKET).remove([oldStoragePath]).catch(() => {});
      }

      // 4. 메모리 상태 및 화면 즉시 갱신
      const mapped = mapSubmissionRow(savedRow, project['Project Name']);
      if (state.activeProjectData?.backupsBySlotId) {
        state.activeProjectData.backupsBySlotId[targetSlotId] = parsed.fullBackup;
      }

      const idx = state.submissions.findIndex(s => s['Slot ID'] === targetSlotId);
      if (idx !== -1) state.submissions[idx] = mapped;
      else state.submissions.push(mapped);

      renderSlotsTable();
      renderAllSmeltersTable();
      renderUniqueSmeltersTable();

      showToast(`Uploaded ${parsed.summary.companyNameTemplate} (${parsed.summary.verificationResult})`);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);
    } catch (err) {
      if (uploadedStoragePath) {
        getSb().storage.from(STORAGE_BUCKET).remove([uploadedStoragePath]).catch(() => {});
      }
      showToast(`[Upload Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    } finally {
      isMrtUploading = false;
      state.uploadTargetSlotId = null;
    }
  }

  // ==========================================
  // 7. 슬롯 관리 & 다중 협력사 추가 모달
  // ==========================================
  function getProjectScopedVendors() {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const targetCompId = project?.['Company ID'] || getUserContext().companyId;
    return state.vendors.filter(v => (!v['Company ID'] || v['Company ID'] === targetCompId));
  }

  function openAddSlotModal() {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (project?.['Status'] === 'Completed') {
      showToast('Completed project is locked. Cannot add vendor.', true);
      return;
    }

    let modal = document.getElementById('modalMineralsAddSlot');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsAddSlot';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:540px; width:95%; max-height:85vh; display:flex; flex-direction:column; padding:18px 22px;">
          <div class="modal-header-row">
            <div class="modal-title-wrap">
              <span style="font-size:1.15rem;">🎯</span>
              <h3 class="modal-title-text">Add Vendor to the Project</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsAddSlot').style.display='none'">&times;</button>
          </div>

          <div class="mb-2">
            <input type="text" id="inpAddSlotSearchVendor" class="auth-input-field" placeholder="Search Vendor Name or Code..." oninput="MineralsSuite.filterAddSlotVendorList(this.value)">
          </div>

          <div class="table-wrapper" style="flex:1; max-height:360px; overflow-y:auto; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" style="table-layout:fixed; width:100%;">
              <colgroup>
                <col style="width: 55%;">
                <col style="width: 33%;">
                <col style="width: 12%;">
              </colgroup>
              <thead>
                <tr>
                  <th class="data-table-th text-center" style="padding-left:10px;">Vendor Name (Master)</th>
                  <th class="data-table-th text-center">Vendor Code (Internal)</th>
                  <th class="data-table-th text-center">
                    <input type="checkbox" id="chkAddSlotSelectAll" onchange="MineralsSuite.toggleAddSlotSelectAll(this.checked)" title="Select / Deselect All">
                  </th>
                </tr>
              </thead>
              <tbody id="tblAddSlotVendorBody"></tbody>
            </table>
          </div>

          <div class="modal-footer-row flex-between" style="padding-top:10px;">
            <span id="lblAddSlotSelectedCount" class="text-sm font-semibold text-info">0 vendor(s) selected</span>
            <div class="flex-start gap-2">
              <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsAddSlot').style.display='none'">Cancel</button>
              <button type="button" class="btn-act btn-save-all" id="btnSubmitAddSlotBatch" onclick="MineralsSuite.submitAddSlotModal()">+ Add Selected Vendor(s)</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('inpAddSlotSearchVendor').value = '';
    const selectAllChk = document.getElementById('chkAddSlotSelectAll');
    if (selectAllChk) selectAllChk.checked = false;

    renderAddSlotVendorList('');
    updateAddSlotSelectedCount();
    modal.style.display = 'flex';
  }

  function filterAddSlotVendorList(query) {
    clearTimeout(filterDebounceTimers['addSlotVendor']);
    filterDebounceTimers['addSlotVendor'] = setTimeout(() => renderAddSlotVendorList(query), 120);
  }

  function renderAddSlotVendorList(query) {
    const tbody = document.getElementById('tblAddSlotVendorBody');
    if (!tbody) return;

    const q = (query || '').toLowerCase().trim();
    const existingSlots = state.submissions.filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted');
    const existingMasterNames = new Set(existingSlots.map(s => String(s['Company Name (Master)'] || '').trim().toLowerCase()));

    const activeVendors = getProjectScopedVendors().filter(v => v['Status'] === 'Active');
    let html = '';

    activeVendors.forEach(v => {
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = v['Vendor Code (Internal)'] || v['Internal Code'] || '';

      if (q && !vName.toLowerCase().includes(q) && !vCode.toLowerCase().includes(q)) return;

      const isAlreadyAdded = existingMasterNames.has(vName.toLowerCase());
      const rowBg = isAlreadyAdded ? 'background-color:#f8fafc;' : '';

      html += `
        <tr style="${rowBg}">
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:10px; color:${isAlreadyAdded ? '#94a3b8' : '#0f172a'};" title="${escHtml(vName)}">
            ${escHtml(vName)} ${isAlreadyAdded ? '<span class="text-xs text-muted" style="font-style:italic;">(Already Added)</span>' : ''}
          </td>
          <td class="data-cell cell-center font-mono text-xs" style="color:${isAlreadyAdded ? '#cbd5e1' : '#475569'};">
            ${escHtml(vCode || '-')}
          </td>
          <td class="data-cell cell-center">
            <input type="checkbox" class="chk-add-slot-item" value="${escHtml(vName)}"
                   ${isAlreadyAdded ? 'disabled' : ''}
                   onchange="MineralsSuite.updateAddSlotSelectedCount()">
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="3" class="empty-state-row text-sm">No matching active vendors found in Master Pool.</td></tr>`;
  }

  function toggleAddSlotSelectAll(checked) {
    const checkboxes = document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:not(:disabled)');
    checkboxes.forEach(chk => chk.checked = checked);
    updateAddSlotSelectedCount();
  }

  function updateAddSlotSelectedCount() {
    const checked = document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:checked');
    const lbl = document.getElementById('lblAddSlotSelectedCount');
    if (lbl) lbl.textContent = `${checked.length} vendor(s) selected`;
  }

  async function submitAddSlotModal() {
    const checkedBoxes = Array.from(document.querySelectorAll('#tblAddSlotVendorBody .chk-add-slot-item:checked'));
    if (checkedBoxes.length === 0) {
      showToast('Please select at least one vendor.', true);
      return;
    }

    const selectedVendorNames = checkedBoxes.map(chk => chk.value.trim()).filter(Boolean);
    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (!currentProject) return;

    const targetCompanyId = currentProject['Company ID'] || getUserContext().companyId;
    const projectName = currentProject['Project Name'] || '';

    document.getElementById('modalMineralsAddSlot').style.display = 'none';
    updateSyncBadge('Adding Vendors...');

    try {
      const sb = getSb();
      const allocatedIds = await allocateEntityIds('SUB', selectedVendorNames.length);
      const insertRows = selectedVendorNames.map((vendorName, idx) => ({
        id: allocatedIds[idx],
        company_id: targetCompanyId,
        project_id: state.activeProjectId,
        company_name_template: '',
        company_name_master: vendorName,
        template_version: '',
        scope_class: '',
        status: 'Pending',
        smelter_verification: '',
        reported_smelters_count: 0,
        reported_cids: [],
        issue_details: [],
        file_name: '',
        storage_path: '',
        remarks: ''
      }));

      const { data: inserted, error } = await sb
        .from('ws_minerals_submissions')
        .insert(insertRows)
        .select('id, company_id, project_id, company_name_template, company_name_master, template_version, scope_class, status, smelter_verification, reported_smelters_count, reported_cids, issue_details, file_name, storage_path, remarks, created_at, updated_at');

      if (error) throw error;

      (inserted || []).forEach(r => state.submissions.push(mapSubmissionRow(r, projectName)));
      renderSlotsTable();
      showToast(`Added ${selectedVendorNames.length} vendor(s) to project slots.`);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);
    } catch (err) {
      showToast(`[Add Vendor Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    }
  }

  let selectedMappingVendorName = '';

  function editSlotMasterMapping(slotId) {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (project?.['Status'] === 'Completed') {
      showToast('Completed project is locked. Master vendor mapping cannot be modified.', true);
      return;
    }

    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    const currentMaster = (slot['Company Name (Master)'] || '').trim();
    const activeVendors = getProjectScopedVendors().filter(v => v['Status'] === 'Active');
    const isActiveVendor = activeVendors.some(v => {
      const name = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      return name.trim().toLowerCase() === currentMaster.toLowerCase();
    });

    selectedMappingVendorName = isActiveVendor ? currentMaster : '';

    let modal = document.getElementById('modalMineralsEditMapping');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsEditMapping';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:520px; width:95%; max-height:85vh; display:flex; flex-direction:column; padding:18px 22px;">
          <div class="modal-header-row">
            <div class="modal-title-wrap">
              <span style="font-size:1.15rem;">✏️</span>
              <h3 class="modal-title-text">Map Master Vendor</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsEditMapping').style.display='none'">&times;</button>
          </div>

          <div class="mb-2">
            <label class="text-sm font-semibold text-muted mb-1" style="display:block;">Select from Vendor Master</label>
            <input type="text" id="inpEditMappingSearch" class="auth-input-field" placeholder="Search Vendor Name or Code..." oninput="MineralsSuite.filterMappingVendorList(this.value)">
          </div>

          <div class="table-wrapper" style="flex:1; max-height:320px; overflow-y:auto; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" style="table-layout:fixed; width:100%;">
              <colgroup>
                <col style="width: 60%;">
                <col style="width: 40%;">
              </colgroup>
              <thead>
                <tr>
                  <th class="data-table-th text-center" style="padding-left:12px;">Vendor Name (Master)</th>
                  <th class="data-table-th text-center">Vendor Code (Internal)</th>
                </tr>
              </thead>
              <tbody id="tblEditMappingVendorBody"></tbody>
            </table>
          </div>

          <div class="modal-footer-row flex-between" style="padding-top:10px;">
            <div class="flex-start gap-2">
              <span id="lblSelectedMappingName" class="text-sm font-semibold text-info">Selected: None</span>
              <button type="button" class="btn-act" onclick="MineralsSuite.clearMappingSelection()">Unmap</button>
            </div>
            <div class="flex-start gap-2">
              <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsEditMapping').style.display='none'">Cancel</button>
              <button type="button" class="btn-act btn-save-all" id="btnSubmitMappingModal">Apply Mapping</button>
            </div>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('inpEditMappingSearch').value = '';
    renderMappingVendorList('');
    updateMappingSelectionUI();

    document.getElementById('btnSubmitMappingModal').onclick = async () => {
      try {
        const sb = getSb();
        const { error } = await sb
          .from('ws_minerals_submissions')
          .update({ company_name_master: selectedMappingVendorName })
          .eq('id', slotId);

        if (error) throw error;

        slot['Company Name (Master)'] = selectedMappingVendorName;
        renderSlotsTable();
        renderAllSmeltersTable();
        renderUniqueSmeltersTable();
        modal.style.display = 'none';
        showToast(selectedMappingVendorName ? `Master vendor mapped to [${selectedMappingVendorName}]` : 'Master mapping cleared.');
      } catch (err) {
        showToast(`[Mapping Error] ${err.message}`, true);
      }
    };

    modal.style.display = 'flex';
  }

  function filterMappingVendorList(query) {
    clearTimeout(filterDebounceTimers['mappingVendor']);
    filterDebounceTimers['mappingVendor'] = setTimeout(() => renderMappingVendorList(query), 120);
  }

  function renderMappingVendorList(query) {
    const tbody = document.getElementById('tblEditMappingVendorBody');
    if (!tbody) return;

    const q = (query || '').toLowerCase().trim();
    const activeVendors = getProjectScopedVendors().filter(v => v['Status'] === 'Active');
    let html = '';

    activeVendors.forEach(v => {
      const vName = (v['Vendor Name (Master)'] || v['Master Vendor Name'] || '').trim();
      const vCode = (v['Vendor Code (Internal)'] || v['Internal Code'] || '').trim();

      if (q && !vName.toLowerCase().includes(q) && !vCode.toLowerCase().includes(q)) return;

      const isSelected = (selectedMappingVendorName && selectedMappingVendorName.toLowerCase() === vName.toLowerCase());
      const rowBg = isSelected ? 'background-color:#e0f2fe;' : '';

      html += `
        <tr style="cursor:pointer; ${rowBg}" onclick="MineralsSuite.selectMappingVendor('${vName.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}')">
          <td class="data-cell cell-left cell-ellipsis" style="padding-left:12px; font-weight:${isSelected ? '600' : 'normal'}; color:${isSelected ? '#0284c7' : '#0f172a'};" title="${escHtml(vName)}">
            ${isSelected ? '✓ ' : ''}${escHtml(vName)}
          </td>
          <td class="data-cell cell-center font-mono text-xs text-muted">
            ${escHtml(vCode || '-')}
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="2" class="empty-state-row text-sm">No active master vendors available.</td></tr>`;
  }

  function selectMappingVendor(vName) {
    selectedMappingVendorName = vName;
    renderMappingVendorList(document.getElementById('inpEditMappingSearch')?.value || '');
    updateMappingSelectionUI();
  }

  function updateMappingSelectionUI() {
    const lbl = document.getElementById('lblSelectedMappingName');
    if (lbl) {
      lbl.textContent = selectedMappingVendorName ? `Selected: ${selectedMappingVendorName}` : 'Selected: None (Unmapped)';
      lbl.style.color = selectedMappingVendorName ? '#0284c7' : '#94a3b8';
    }
  }

  function clearMappingSelection() {
    selectedMappingVendorName = '';
    renderMappingVendorList(document.getElementById('inpEditMappingSearch')?.value || '');
    updateMappingSelectionUI();
  }

  function openEditRemarksModal(slotId) {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (project?.['Status'] === 'Completed') {
      showToast('Completed project is locked. Remarks cannot be modified.', true);
      return;
    }

    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    editingSlotIdForRemarks = slotId;
    const companyLabel = slot['Company Name (Template)'] || slot['Company Name (Master)'] || 'Supplier Slot';
    const currentRemarks = slot['Remarks'] || '';

    let modal = document.getElementById('modalMineralsEditRemarks');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsEditRemarks';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:480px;">
          <div class="modal-header-row mb-3">
            <div class="modal-title-wrap">
              <span style="font-size:1.1rem;">📝</span>
              <h3 class="modal-title-text" id="lblEditRemarksTarget">Edit Remarks</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsEditRemarks').style.display='none'">&times;</button>
          </div>
          <div class="flex-col gap-2">
            <label class="text-sm font-medium text-muted">Remarks</label>
            <textarea id="taSlotRemarksContent" class="tbl-textarea-details" style="min-height:90px; padding:8px 10px; font-size:0.84rem;"></textarea>
          </div>
          <div class="modal-footer-row mt-3">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsEditRemarks').style.display='none'">Cancel</button>
            <button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitEditRemarksModal()">Apply & Save</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('lblEditRemarksTarget').textContent = `Edit Remarks: ${companyLabel}`;
    const ta = document.getElementById('taSlotRemarksContent');
    if (ta) {
      ta.value = currentRemarks;
      setTimeout(() => ta.focus(), 50);
    }
    modal.style.display = 'flex';
  }

  async function submitEditRemarksModal() {
    if (!editingSlotIdForRemarks) return;

    const slot = state.submissions.find(s => s['Slot ID'] === editingSlotIdForRemarks);
    if (!slot) return;

    const newRemarks = document.getElementById('taSlotRemarksContent')?.value.trim() || '';

    try {
      const sb = getSb();
      const { error } = await sb
        .from('ws_minerals_submissions')
        .update({ remarks: newRemarks })
        .eq('id', editingSlotIdForRemarks);

      if (error) throw error;

      slot['Remarks'] = newRemarks;
      renderSlotsTable();
      document.getElementById('modalMineralsEditRemarks').style.display = 'none';
      showToast('Remarks updated.');
    } catch (err) {
      showToast(`[Remarks Error] ${err.message}`, true);
    } finally {
      editingSlotIdForRemarks = null;
    }
  }

  function deleteSlot(slotId) {
    const project = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    if (project?.['Status'] === 'Completed') {
      showToast('Completed project is locked. Slot deletion is not permitted.', true);
      return;
    }

    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    const label = slot ? (slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'this slot') : 'this slot';

    openConfirmModal(
      'Delete Slot',
      `Delete supplier slot [${label}] and its reported smelters?`,
      async () => {
        try {
          const sb = getSb();
          // Soft Delete (status = 'Deleted')
          const { error } = await sb
            .from('ws_minerals_submissions')
            .update({ status: 'Deleted' })
            .eq('id', slotId);

          if (error) throw error;

          state.submissions = state.submissions.filter(s => s['Slot ID'] !== slotId);
          renderSlotsTable();
          renderAllSmeltersTable();
          renderUniqueSmeltersTable();
          showToast('Slot deleted.');
        } catch (err) {
          showToast(`[Delete Error] ${err.message}`, true);
        }
      },
      true
    );
  }

  // ==========================================
  // [핵심] 프로젝트 상태 수정 & Completed 스냅샷 처리
  // ==========================================
  function openEditProjectModal(projectId) {
    const project = state.projects.find(p => p['Project ID'] === projectId);
    if (!project) return;

    editingProjectId = projectId;

    let modal = document.getElementById('modalMineralsEditProject');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsEditProject';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:440px;">
          <div class="modal-header-row mb-3">
            <div class="modal-title-wrap">
              <span style="font-size:1.1rem;">📝</span>
              <h3 class="modal-title-text">Edit Project Details</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsEditProject').style.display='none'">&times;</button>
          </div>
          <div class="flex-col gap-3">
            <div class="modal-field">
              <div class="flex-between mb-1">
                <label class="text-sm font-medium text-muted">Project Identifier (Immutable)</label>
                <span class="text-xs text-muted">🔒 Locked</span>
              </div>
              <input type="text" id="inpEditProjName" class="auth-input-field" readonly style="background:#f1f5f9; color:#475569; cursor:not-allowed;">
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Project Status</label>
              <select id="selEditProjStatus" class="page-select" style="width:100%; height:36px; padding:6px 10px;">
                <option value="In Progress">In Progress</option>
                <option value="Completed">Completed</option>
              </select>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Project Remarks</label>
              <textarea id="taEditProjRemarks" class="tbl-textarea-details" style="min-height:90px; padding:8px 10px; font-size:0.84rem;"></textarea>
            </div>
          </div>
          <div class="modal-footer-row mt-3">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsEditProject').style.display='none'">Cancel</button>
            <button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitEditProjectModal()">Save Changes</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('inpEditProjName').value = project['Project Name'] || '';
    document.getElementById('selEditProjStatus').value = project['Status'] || 'In Progress';
    document.getElementById('taEditProjRemarks').value = project['Remarks'] || '';
    modal.style.display = 'flex';
  }

  async function submitEditProjectModal() {
    if (!editingProjectId) return;
    const targetProjId = editingProjectId;
    const project = state.projects.find(p => p['Project ID'] === targetProjId);
    if (!project) return;

    const oldStatus = project['Status'];
    const newStatus = document.getElementById('selEditProjStatus')?.value || 'In Progress';
    const newRemarks = document.getElementById('taEditProjRemarks')?.value.trim() || '';
    const ctx = getUserContext();

    try {
      const sb = getSb();
      let generatedSnapshot = null;

      if (newStatus === 'Completed' && oldStatus !== 'Completed') {
        // 프로젝트 디렉토리에서 바로 Completed로 전환하는 경우 해당 프로젝트의 전체 슬롯 데이터를 먼저 보장
        const { data: fullSlots, error: slotsErr } = await sb
          .from('ws_minerals_submissions')
          .select('id, company_id, project_id, company_name_template, company_name_master, template_version, scope_class, status, smelter_verification, reported_smelters_count, reported_cids, issue_details, file_name, storage_path, remarks, created_at, updated_at')
          .eq('project_id', targetProjId)
          .neq('status', 'Deleted');

        if (slotsErr) throw slotsErr;

        const mappedSlots = (fullSlots || []).map(r => mapSubmissionRow(r, project['Project Name']));
        state.submissions = [
          ...state.submissions.filter(s => s['Project ID'] !== targetProjId),
          ...mappedSlots
        ];

        const masterDb = window.consolidatedDataStore || [];
        const harvestDate = document.getElementById('smelterSummaryUpdateDate')?.textContent?.replace('Latest Harvest:', '').trim();
        generatedSnapshot = MineralsParser.buildProjectSnapshot(project, state.submissions, masterDb, ctx.userName, harvestDate);
      }

      const updatePayload = {
        status: newStatus,
        remarks: newRemarks
      };

      if (newStatus !== oldStatus) {
        updatePayload.status_changed_at = new Date().toISOString();
      }
      if (newStatus === 'Completed' && generatedSnapshot) {
        updatePayload.snapshot = generatedSnapshot;
      } else if (newStatus === 'In Progress') {
        updatePayload.snapshot = null;
      }

      const { error: updErr } = await sb
        .from('ws_minerals_projects')
        .update(updatePayload)
        .eq('id', targetProjId);

      if (updErr) throw updErr;

      if (newStatus !== oldStatus) {
        project['Status Changed'] = getKstTimestamp().slice(0, 10);
      }
      project['Status'] = newStatus;
      project['Remarks'] = newRemarks;
      renderProjectsDirectory();

      if (state.activeProjectId === targetProjId) {
        if (generatedSnapshot) {
          if (!state.activeProjectData) state.activeProjectData = { snapshot: null, backupsBySlotId: {} };
          state.activeProjectData.snapshot = generatedSnapshot;
        } else if (newStatus === 'In Progress' && state.activeProjectData?.snapshot) {
          state.activeProjectData.snapshot = null;
        }
        applyProjectLockState(project);
        renderSlotsTable();
        renderAllSmeltersTable();
        renderUniqueSmeltersTable();
      }

      document.getElementById('modalMineralsEditProject').style.display = 'none';
      showToast(newStatus === 'Completed' ? 'Project marked as Completed & Snapshot Frozen.' : 'Project details updated.');
    } catch (err) {
      showToast(`[Update Error] ${err.message}`, true);
    } finally {
      editingProjectId = null;
    }
  }

  function deleteProject(pId) {
    const project = state.projects.find(p => p['Project ID'] === pId);
    const pName = project ? project['Project Name'] : 'this project';

    openConfirmModal(
      'Delete Project',
      `Are you sure you want to delete [${pName}] and all its submission slots?`,
      async () => {
        try {
          const sb = getSb();
          // Soft Delete: 프로젝트와 하위 슬롯 모두 status = 'Deleted' 처리
          const { error: pErr } = await sb
            .from('ws_minerals_projects')
            .update({ status: 'Deleted' })
            .eq('id', pId);

          if (pErr) throw pErr;

          await sb
            .from('ws_minerals_submissions')
            .update({ status: 'Deleted' })
            .eq('project_id', pId)
            .neq('status', 'Deleted');

          state.projects = state.projects.filter(p => p['Project ID'] !== pId);
          state.submissions = state.submissions.filter(s => s['Project ID'] !== pId);
          renderProjectsDirectory();
          showToast('Project deleted.');
        } catch (err) {
          showToast(`[Delete Error] ${err.message}`, true);
        }
      },
      true
    );
  }

  function openCreateProjectModal() {
    const ctx = getUserContext();

    let modal = document.getElementById('modalMineralsCreateProject');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsCreateProject';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:440px;">
          <div class="modal-header-row mb-3">
            <h3 class="modal-title-text">📁 Create New Project</h3>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsCreateProject').style.display='none'">&times;</button>
          </div>
          <div class="flex-col gap-3">
            <div class="modal-field" id="wrapNewProjTenant" style="display:none;">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Company (Company ID)</label>
              <select id="selNewProjCompanyId" class="page-select" style="width:100%; height:36px; padding:6px 10px;"></select>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Project Name</label>
              <input type="text" id="inpNewProjName" class="auth-input-field" placeholder="e.g. Ford_Company Level" autofocus>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Reporting Scope</label>
              <select id="selNewProjScope" class="page-select" style="width:100%; height:36px; padding:6px 10px;">
                <option value="CMRT" selected>CMRT (Conflict Minerals: 3TG)</option>
                <option value="EMRT">EMRT (Extended Minerals: Cobalt, Mica, etc.)</option>
                <option value="AMRT">AMRT (Additional Minerals: Aluminum, etc.)</option>
              </select>
            </div>
            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Remarks (Optional)</label>
              <input type="text" id="inpNewProjRemarks" class="auth-input-field" placeholder="e.g. Due by Sep & Dec">
            </div>
          </div>
          <div class="modal-footer-row" style="margin-top:18px;">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsCreateProject').style.display='none'">Cancel</button>
            <button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitCreateProject()">Create Project</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    const tenantWrap = document.getElementById('wrapNewProjTenant');
    const tenantSel = document.getElementById('selNewProjCompanyId');
    if (ctx.isAdmin && tenantWrap && tenantSel) {
      tenantWrap.style.display = 'block';
      const list = state.tenants.length ? state.tenants : [{ company_id: ctx.companyId, company_name: ctx.companyName }];
      tenantSel.innerHTML = list.map(t => `<option value="${escHtml(t.company_id)}" ${t.company_id === ctx.companyId ? 'selected' : ''}>${escHtml(t.company_name)} (${escHtml(t.company_id)})</option>`).join('');
    } else if (tenantWrap) {
      tenantWrap.style.display = 'none';
    }

    document.getElementById('inpNewProjName').value = '';
    document.getElementById('selNewProjScope').value = 'CMRT';
    document.getElementById('inpNewProjRemarks').value = '';
    modal.style.display = 'flex';
  }

  async function submitCreateProject() {
    const rawName = document.getElementById('inpNewProjName')?.value.trim();
    const scope = document.getElementById('selNewProjScope')?.value || 'CMRT';
    const remarks = document.getElementById('inpNewProjRemarks')?.value.trim() || '';

    if (!rawName) {
      showToast('Please enter project name.', true);
      return;
    }

    const ctx = getUserContext();
    const selectedCompId = (ctx.isAdmin && document.getElementById('selNewProjCompanyId')?.value)
      ? document.getElementById('selNewProjCompanyId').value.trim()
      : ctx.companyId;

    updateSyncBadge('Creating Project...');
    document.getElementById('modalMineralsCreateProject').style.display = 'none';

    try {
      const sb = getSb();
      const [newProjId] = await allocateEntityIds('PRJ', 1);
      const { data: inserted, error } = await sb
        .from('ws_minerals_projects')
        .insert({
          id: newProjId,
          company_id: selectedCompId,
          project_name: rawName,
          scope: scope,
          status: 'In Progress',
          created_by: ctx.userName,
          remarks: remarks
        })
        .select('id, company_id, project_name, scope, status, created_by, status_changed_at, remarks, created_at, updated_at')
        .single();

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

  // ==========================================
  // 8. 제련소 검증 상세 모달 (Action Needed)
  // ==========================================
  function openSmelterVerificationModal(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    state.activeModalSlot = slot;
    const cids = Array.isArray(slot['Reported CIDs']) ? slot['Reported CIDs'] : [];

    let modalEl = document.getElementById('mineralsVerificationModal');
    if (!modalEl) {
      modalEl = document.createElement('div');
      modalEl.id = 'mineralsVerificationModal';
      modalEl.className = 'modal-overlay';
      modalEl.innerHTML = `
        <div class="modal-card" style="max-width:960px; width:95%; max-height:85vh; display:flex; flex-direction:column; padding:18px 22px;">
          <div class="modal-header-row">
            <div class="modal-title-wrap">
              <span style="font-size:1.2rem;">🏭</span>
              <h3 class="modal-title-text" id="minVerifModalTitle">Reported Smelter Inspection</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('mineralsVerificationModal').style.display='none'">&times;</button>
          </div>

          <div id="minVerifModalDisclaimerBar" class="text-body text-xs" style="display:none; background:#f8fafc; border:1px solid #cbd5e1; border-radius:6px; padding:8px 12px; margin-top:10px; line-height:1.45;"></div>

          <div class="flex-start gap-1" style="justify-content:flex-end; margin:10px 0 12px;">
            <button type="button" class="btn-action-soft" id="btnModalFilterExcept" onclick="MineralsSuite.toggleModalExceptConformant()">⚠️ Except Conformant</button>
            <button type="button" class="btn-action-soft" onclick="MineralsSuite.copyModalCidsOnly()" data-tooltip="Copy CIDs to paste directly into MRT">📋 Copy (CIDs only)</button>
            <button type="button" class="btn-action-soft" id="btnCopyModalAll" onclick="MineralsSuite.copyModalAll()" data-tooltip="Copy formatted table for Email / Outlook">📑 Copy (All)</button>
          </div>

          <div class="table-wrapper" style="flex:1; max-height:460px; overflow-y:auto; border:1px solid var(--border-gray); border-radius:6px;">
            <table class="data-table" id="minVerifModalTable" style="table-layout:fixed; width:100%;">
              <colgroup>
                <col style="width: 7%;">
                <col style="width: 10%;">
                <col style="width: 10%;">
                <col style="width: 14%;">
                <col style="width: 12%;">
                <col style="width: 9%;">
                <col style="width: auto;">
                <col style="width: 14%;">
              </colgroup>
              <thead>
                <tr>
                  <th class="data-table-th text-center">Metal</th>
                  <th class="data-table-th text-center">CID</th>
                  <th class="data-table-th text-center">DD Status</th>
                  <th class="data-table-th text-center">CAHRA Basis</th>
                  <th class="data-table-th text-center">SoCs</th>
                  <th class="data-table-th text-center">Level</th>
                  <th class="data-table-th text-center">Standard Facility Name</th>
                  <th class="data-table-th text-center">Country</th>
                </tr>
              </thead>
              <tbody id="minVerifModalTableBody"></tbody>
            </table>
          </div>
        </div>
      `;
      document.body.appendChild(modalEl);
    }

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');
    const companyLabel = slot['Company Name (Master)'] || slot['Company Name (Template)'] || 'Supplier';

    document.getElementById('minVerifModalTitle').textContent = `${companyLabel} (${cids.length} Facilities)`;

    const disclaimerBar = document.getElementById('minVerifModalDisclaimerBar');
    if (disclaimerBar) {
      if (isCompleted) {
        disclaimerBar.innerHTML = `
          🔒 <strong>Snapshot Record</strong><br>
          The smelter verification details below reflect the statuses at the time of project completion and may differ from current database records.
        `;
        disclaimerBar.style.display = 'block';
      } else {
        disclaimerBar.style.display = 'none';
      }
    }

    renderModalSmelterRows(slotId, cids, 'all');
    modalEl.style.display = 'flex';
  }

  let modalFilterExceptConf = false;

  function toggleModalExceptConformant() {
    if (!state.activeModalSlot) return;
    modalFilterExceptConf = !modalFilterExceptConf;

    const btn = document.getElementById('btnModalFilterExcept');
    if (btn) {
      if (modalFilterExceptConf) {
        btn.style.backgroundColor = '#fef3c7';
        btn.style.color = '#b45309';
        btn.style.borderColor = '#f59e0b';
        btn.style.fontWeight = '600';
      } else {
        btn.style.backgroundColor = '';
        btn.style.color = '';
        btn.style.borderColor = '';
        btn.style.fontWeight = '';
      }
    }

    const slotId = state.activeModalSlot['Slot ID'];
    const cids = Array.isArray(state.activeModalSlot['Reported CIDs']) ? state.activeModalSlot['Reported CIDs'] : [];
    renderModalSmelterRows(slotId, cids, modalFilterExceptConf ? 'except-conf' : 'all');
  }

  function renderModalSmelterRows(slotId, cids, filterType) {
    const tbody = document.getElementById('minVerifModalTableBody');
    if (!tbody) return;

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');

    let mappedRows = [];
    if (isCompleted && state.activeProjectData?.snapshot?.slotSmelters?.[slotId]) {
      mappedRows = state.activeProjectData.snapshot.slotSmelters[slotId];
    } else {
      const masterDb = window.consolidatedDataStore || [];
      mappedRows = MineralsParser.mapModalSmelterRows(cids, masterDb);
    }

    let html = '';
    mappedRows.forEach(r => {
      if (filterType === 'except-conf' && r.ddStatus === 'Conformant') return;

      const cleanVal = v => (!v || v === '-') ? '' : v;
      const metal = cleanVal(r.metal);
      const level = cleanVal(r.level);
      const country = cleanVal(r.country);
      const facName = cleanVal(r.facName);
      const socVal = (r.socs && r.socs.startsWith('Y')) ? r.socs : '';

      html += `
        <tr>
          <td class="data-cell cell-center">${escHtml(metal)}</td>
          <td class="data-cell cell-center font-mono">${r.cidHtml}</td>
          <td class="data-cell cell-center">${r.statusHtml}</td>
          <td class="data-cell cell-center">${r.cahraHtml}</td>
          <td class="data-cell cell-center text-danger">${escHtml(socVal)}</td>
          <td class="data-cell cell-center">${MineralsParser.getLevelBadge(level)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(facName)}">${escHtml(facName)}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(country)}">${escHtml(country)}</td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="8" class="empty-state-row text-sm">No facilities matching filter.</td></tr>`;
  }

  function copyModalCidsOnly() {
    const tbody = document.getElementById('minVerifModalTableBody');
    if (!tbody) return;

    const cids = [];
    tbody.querySelectorAll('tr').forEach(tr => {
      const cidEl = tr.querySelector('.clickable-cid');
      const text = cidEl ? (cidEl.getAttribute('data-cid') || cidEl.textContent.trim()) : '';
      if (text && text !== '-') cids.push(text);
    });

    if (!cids.length) {
      showToast('No CIDs to copy.', true);
      return;
    }
    navigator.clipboard.writeText(cids.join('\n')).then(() => showToast(`Copied ${cids.length} CIDs to clipboard!`));
  }

  async function copyModalAll() {
    const tbody = document.getElementById('minVerifModalTableBody');
    if (!tbody) return;

    const rowsData = [];
    const headers = ['Metal', 'CID', 'DD Status', 'CAHRA Basis', 'SoCs', 'Level', 'Standard Facility Name', 'Country'];

    tbody.querySelectorAll('tr').forEach(tr => {
      const cells = [];
      tr.querySelectorAll('td').forEach(td => {
        const badgeEl = td.querySelector('.clickable-cid');
        cells.push(badgeEl && badgeEl.getAttribute('data-cid') ? badgeEl.getAttribute('data-cid') : td.textContent.trim().replace(/\s+/g, ' '));
      });
      if (cells.length === headers.length) rowsData.push(cells);
    });

    if (!rowsData.length) {
      showToast('No inspection records to copy.', true);
      return;
    }

    const btn = document.getElementById('btnCopyModalAll');
    const ok = await MineralsParser.copyFormattedTable(headers, rowsData, btn, '📑 Copy (All)');
    if (ok) showToast(`Copied ${rowsData.length} inspection records!`);
  }

  // ==========================================
  // 8-1. 업로드 서류 원본 검증 드로어 (On-demand full_backup 단건 조회)
  // ==========================================
  async function openMrtInspectionDrawer(slotId) {
    const slot = state.submissions.find(s => s['Slot ID'] === slotId);
    if (!slot) return;

    let drawer = document.getElementById('modalMrtInspectionDrawer');
    if (!drawer) {
      drawer = document.createElement('div');
      drawer.id = 'modalMrtInspectionDrawer';
      drawer.className = 'modal-overlay';
      drawer.innerHTML = `
        <div class="modal-card" style="max-width:760px; width:95%; max-height:88vh; display:flex; flex-direction:column; padding:18px 22px;">
          <div class="modal-header-row">
            <div class="modal-title-wrap">
              <span style="font-size:1.2rem;">📑</span>
              <h3 class="modal-title-text" id="lblMrtInspectTitle">Template Declaration Details</h3>
            </div>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMrtInspectionDrawer').style.display='none'">&times;</button>
          </div>

          <div id="mrtInspectBodyContainer" style="flex:1; overflow-y:auto; padding-right:4px;">
            <div class="empty-state-row text-info text-base" style="padding:35px;">
              <div style="font-size:1.6rem; margin-bottom:8px;">⏳</div>
              <div>Loading declaration details from database...</div>
            </div>
          </div>

          <div class="modal-footer-row" style="padding-top:10px;">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMrtInspectionDrawer').style.display='none'">Close</button>
          </div>
        </div>
      `;
      document.body.appendChild(drawer);
    }

    const tmplName = slot['Company Name (Template)'] || 'Supplier';
    document.getElementById('lblMrtInspectTitle').textContent = `Declaration Inspection: ${tmplName}`;
    const container = document.getElementById('mrtInspectBodyContainer');
    container.innerHTML = `
      <div class="empty-state-row text-info text-base" style="padding:35px;">
        <div style="font-size:1.6rem; margin-bottom:8px;">⏳</div>
        <div>Loading declaration details from database...</div>
      </div>
    `;
    drawer.style.display = 'flex';

    let backupObj = state.activeProjectData?.backupsBySlotId?.[slotId] || null;

    if (!backupObj) {
      try {
        const sb = getSb();
        const { data, error } = await sb
          .from('ws_minerals_submissions')
          .select('full_backup')
          .eq('id', slotId)
          .single();

        if (!error && data?.full_backup) {
          backupObj = data.full_backup;
          if (!state.activeProjectData) state.activeProjectData = { snapshot: null, backupsBySlotId: {} };
          state.activeProjectData.backupsBySlotId[slotId] = backupObj;
        }
      } catch (err) {
        console.warn('[MineralsSuite] On-demand backup fetch error:', err);
      }
    }

    if (backupObj && window.MineralsParser && typeof window.MineralsParser.renderMrtInspectionHtml === 'function') {
      const slotBackup = {
        backup: backupObj,
        summary: {
          templateVersion: slot['Template Version'] || '-',
          scopeClass: slot['Scope Class'] || '-',
          companyNameTemplate: slot['Company Name (Template)'] || '-',
          fileName: slot['File Name'] || '-'
        }
      };
      container.innerHTML = window.MineralsParser.renderMrtInspectionHtml(slot, slotBackup);
    } else {
      container.innerHTML = `
        <div class="text-danger" style="background:#fef2f2; border:1px solid #fecaca; border-radius:6px; padding:16px; font-size:0.82rem;">
          <p class="font-bold mb-1" style="margin-top:0;">⚠️ Detailed Backup Data Not Found.</p>
          <p class="text-xs text-danger mb-2" style="margin-top:0; line-height:1.4;">
            Detailed template JSON backup is not stored for this submission.
          </p>
          <div class="text-body text-xs" style="background:#ffffff; border:1px solid #fed7aa; border-radius:4px; padding:10px;">
            <div><strong>Company:</strong> ${escHtml(slot['Company Name (Template)'] || '-')}</div>
            <div><strong>File:</strong> ${escHtml(slot['File Name'] || '-')}</div>
            <div><strong>Version:</strong> ${escHtml(slot['Template Version'] || '-')}</div>
            <div><strong>Slot ID:</strong> <span class="font-mono">${escHtml(slotId)}</span></div>
          </div>
        </div>
      `;
    }
  }

  // ==========================================
  // 9. 협력사 마스터 (Vendor Master Pool)
  // ==========================================
  function onVendorFilterChange(field, val) {
    state.filters.vendors[field] = (field === 'status') ? val.trim() : val.toLowerCase().trim();
    state.vendorsCurrentPage = 1;
    clearTimeout(filterDebounceTimers['vendors']);
    filterDebounceTimers['vendors'] = setTimeout(renderVendorMasterTable, 120);
  }

  function resetVendorFilters() {
    state.filters.vendors = { name: '', code: '', status: '', contact: '', remarks: '' };
    state.vendorsCurrentPage = 1;
    document.querySelectorAll('#mineralsVendorFilterRow input').forEach(inp => inp.value = '');
    document.querySelectorAll('#mineralsVendorFilterRow select').forEach(sel => sel.value = '');
    renderVendorMasterTable();
  }

  function getFilteredVendors() {
    const f = state.filters.vendors;
    return state.vendors.filter(v => {
      if (v['Status'] === 'Deleted') return false;
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = v['Vendor Code (Internal)'] || v['Internal Code'] || '';
      const rawStatus = String(v['Status'] || '').trim();
      const vRemarks = v['Remarks'] || '';

      const contactsArr = [];
      for (let i = 1; i <= 4; i++) {
        const name = v[`Contact ${i} Name`];
        const email = v[`Contact ${i} Email`];
        if (name || email) contactsArr.push(`${name || ''} ${email || ''}`);
      }
      const contactsText = contactsArr.join(' ');

      if (f.name && !vName.toLowerCase().includes(f.name)) return false;
      if (f.code && !vCode.toLowerCase().includes(f.code)) return false;

      if (f.status) {
        if (f.status === '(blank)') {
          if (rawStatus && rawStatus !== '-') return false;
        } else if (rawStatus.toLowerCase() !== f.status.toLowerCase()) {
          return false;
        }
      }

      if (f.contact && !contactsText.toLowerCase().includes(f.contact)) return false;
      if (f.remarks && !vRemarks.toLowerCase().includes(f.remarks)) return false;
      return true;
    });
  }

  function exportVendorMaster() {
    const matched = getFilteredVendors();
    if (!matched || matched.length === 0) {
      showToast('No matching vendor data to export.', true);
      return;
    }
    try {
      MineralsParser.exportVendorsToExcel(matched, 'Vendor_Master');
      showToast(`Exported ${matched.length} vendor(s) to Excel.`);
    } catch (err) {
      showToast(`[Export Error] ${err.message}`, true);
    }
  }

  function triggerVendorBulkUpload() {
    let input = document.getElementById('mineralsVendorFileInput');
    if (!input) {
      input = document.createElement('input');
      input.type = 'file';
      input.id = 'mineralsVendorFileInput';
      input.accept = '.xlsx, .xls';
      input.style.display = 'none';
      input.onchange = (e) => MineralsSuite.handleVendorFileInputChange(e);
      document.body.appendChild(input);
    }
    input.value = '';
    input.click();
  }

  async function handleVendorFileInputChange(e) {
    const files = e.target.files;
    if (!files || files.length === 0) return;
    const file = files[0];

    updateSyncBadge('Parsing Vendors...');
    try {
      const ctx = getUserContext();
      const targetCompanyId = ctx.companyId;
      const scopedExisting = state.vendors.filter(v => (!v['Company ID'] || v['Company ID'] === targetCompanyId));

      const parsed = await MineralsParser.parseVendorMasterFile(file, scopedExisting);
      const { toInsert, toUpdate, skipped, allPayloadVendors } = parsed;

      if (!allPayloadVendors || allPayloadVendors.length === 0) {
        showToast('No valid vendor records found to upload.', true);
        updateSyncBadge('Ready');
        return;
      }

      updateSyncBadge('Saving Vendors to DB...');
      const sb = getSb();

      const newVendorIds = (toInsert && toInsert.length > 0)
        ? await allocateEntityIds('VND', toInsert.length)
        : [];
      let newIdIdx = 0;

      const dbRows = allPayloadVendors.map(pv => {
        const finalId = String(pv.id || '').startsWith('vnd-')
          ? (newVendorIds[newIdIdx++] || pv.id)
          : pv.id;

        return {
          id: finalId,
          company_id: targetCompanyId,
          vendor_name: pv.name,
          vendor_code: pv.code || '',
          status: pv.status === 'Inactive' ? 'Inactive' : 'Active',
          contacts: Array.isArray(pv.contacts) ? pv.contacts.filter(c => c.name || c.email) : [],
          remarks: pv.remarks || ''
        };
      });

      const { error } = await sb
        .from('ws_minerals_vendors')
        .upsert(dbRows, { onConflict: 'id' });

      if (error) throw error;

      // DB 제약 반영 후 최신 목록 재조회
      const { data: refreshed, error: refErr } = await sb
        .from('ws_minerals_vendors')
        .select('*')
        .neq('status', 'Deleted')
        .order('vendor_name', { ascending: true });

      if (!refErr && refreshed) {
        state.vendors = refreshed.map(mapVendorRow);
      }

      renderVendorMasterTable();

      let msg = `Bulk Upload Complete: Added ${toInsert.length}, Updated ${toUpdate.length}`;
      if (skipped.length > 0) msg += `, Skipped ${skipped.length}`;
      showToast(msg);
      updateSyncBadge(`Saved: ${getKstTimestamp()}`);

      if (skipped.length > 0) {
        console.warn('[Vendor Bulk Upload Skipped Rows]', skipped);
      }
    } catch (err) {
      showToast(`[Upload Error] ${err.message}`, true);
      updateSyncBadge('Sync Error');
    } finally {
      e.target.value = '';
    }
  }

  function renderVendorMasterTable() {
    const tbody = document.getElementById('mineralsVendorTableBody');
    if (!tbody) return;

    const ctx = getUserContext();
    const f = state.filters.vendors;
    const optStatuses = new Set();

    state.vendors.forEach(v => {
      const st = String(v['Status'] || '').trim();
      if (st === 'Deleted') return;
      if (!st || st === '-') optStatuses.add('(blank)');
      else optStatuses.add(st);
    });

    populateSelectOptions('filterVendor_status', optStatuses, f.status);

    const matchedVendors = getFilteredVendors();

    state.filteredVendorsCount = matchedVendors.length;
    const totalPages = Math.max(1, Math.ceil(state.filteredVendorsCount / state.vendorsPageSize));
    if (state.vendorsCurrentPage > totalPages) state.vendorsCurrentPage = totalPages;
    if (state.vendorsCurrentPage < 1) state.vendorsCurrentPage = 1;

    const startIdx = (state.vendorsCurrentPage - 1) * state.vendorsPageSize;
    const pagedVendors = matchedVendors.slice(startIdx, startIdx + state.vendorsPageSize);

    let html = '';

    pagedVendors.forEach(v => {
      const vId = v['Vendor ID'];
      const vCompId = v['Company ID'] || '';
      const vName = v['Vendor Name (Master)'] || v['Master Vendor Name'] || '';
      const vCode = v['Vendor Code (Internal)'] || v['Internal Code'] || '';
      const rawStatus = String(v['Status'] || '').trim();
      const vRemarks = v['Remarks'] || '';

      let contactsHtml = '';
      for (let i = 1; i <= 4; i++) {
        const name = v[`Contact ${i} Name`];
        const email = v[`Contact ${i} Email`];
        if (name || email) {
          contactsHtml += `
            <div style="line-height:1.4;">
              <span class="text-body">${escHtml(name || 'Contact')}:</span>
              ${email ? `<a href="javascript:void(0)" onclick="MineralsSuite.copyEmail('${escHtml(email)}')" data-tooltip="Click to copy" class="font-mono text-info" style="text-decoration:underline;">${escHtml(email)}</a>` : ''}
            </div>
          `;
        }
      }

      let statusHtml = '';
      if (rawStatus === 'Active') statusHtml = '<span class="text-primary">Active</span>';
      else if (rawStatus === 'Inactive') statusHtml = '<span class="text-muted">Inactive</span>';
      else if (rawStatus && rawStatus !== '-') statusHtml = `<span class="text-muted">${escHtml(rawStatus)}</span>`;

      const tenantTag = (ctx.isAdmin && vCompId && vCompId !== ctx.companyId)
        ? `<span class="font-mono text-xs text-muted" style="background:#f1f5f9; padding:1px 5px; border-radius:4px; margin-left:4px;">${escHtml(vCompId)}</span>`
        : '';

      const codeClean = (vCode && vCode !== '-') ? vCode : '';
      const remarksClean = (vRemarks && vRemarks !== '-') ? vRemarks : '';

      html += `
        <tr>
          <td class="data-cell cell-left text-main" style="padding-left:12px;">${escHtml(vName)}${tenantTag}</td>
          <td class="data-cell cell-center font-mono text-muted">${escHtml(codeClean)}</td>
          <td class="data-cell cell-center">${statusHtml}</td>
          <td class="data-cell cell-left">${contactsHtml}</td>
          <td class="data-cell cell-left cell-ellipsis" title="${escHtml(remarksClean)}">${escHtml(remarksClean)}</td>
          <td class="data-cell cell-center">
            <button type="button" class="btn-row-action btn-edit" onclick="MineralsSuite.openEditVendorModal('${escHtml(vId)}')" title="Edit Vendor Details">📝</button>
          </td>
        </tr>
      `;
    });

    tbody.innerHTML = html || `<tr><td colspan="6" class="empty-state-row text-sm">No matching vendors found.</td></tr>`;

    const badgeTable = document.getElementById('mineralsVendorTableBadge');
    if (badgeTable) badgeTable.textContent = `${state.filteredVendorsCount} of ${state.vendors.length} vendors`;

    const pageInfo = document.getElementById('mineralsVendorsPageInfoDisplay');
    if (pageInfo) pageInfo.textContent = `Page ${state.vendorsCurrentPage} of ${totalPages}`;

    const btnPrev = document.getElementById('btnMineralsVendorsPrevPage');
    const btnNext = document.getElementById('btnMineralsVendorsNextPage');
    if (btnPrev) btnPrev.disabled = (state.vendorsCurrentPage <= 1);
    if (btnNext) btnNext.disabled = (state.vendorsCurrentPage >= totalPages);
  }

  function copyEmail(email) {
    if (!email) return;
    navigator.clipboard.writeText(email).then(() => showToast(`Copied to clipboard: ${email}`));
  }

  function openAddVendorModal() {
    editingVendorId = null;
    const ctx = getUserContext();
    openVendorFormModal('🏭 Add Vendor', ctx.companyId, '', '', 'Active', '', '', '', '', '', '', '', '', '');
  }

  function openEditVendorModal(vId) {
    const v = state.vendors.find(item => item['Vendor ID'] === vId);
    if (!v) return;

    editingVendorId = vId;
    openVendorFormModal(
      '📝 Edit Vendor',
      v['Company ID'] || getUserContext().companyId,
      v['Vendor Name (Master)'] || v['Master Vendor Name'] || '',
      v['Vendor Code (Internal)'] || v['Internal Code'] || '',
      v['Status'] || 'Active',
      v['Contact 1 Name'] || '',
      v['Contact 1 Email'] || '',
      v['Contact 2 Name'] || '',
      v['Contact 2 Email'] || '',
      v['Contact 3 Name'] || '',
      v['Contact 3 Email'] || '',
      v['Contact 4 Name'] || '',
      v['Contact 4 Email'] || '',
      v['Remarks'] || ''
    );
  }

  function openVendorFormModal(title, companyId, name, code, status, c1Name, c1Email, c2Name, c2Email, c3Name, c3Email, c4Name, c4Email, remarks) {
    const isEdit = Boolean(editingVendorId);
    const ctx = getUserContext();

    let modal = document.getElementById('modalMineralsVendorForm');
    if (!modal) {
      modal = document.createElement('div');
      modal.id = 'modalMineralsVendorForm';
      modal.className = 'modal-overlay';
      modal.innerHTML = `
        <div class="modal-card" style="max-width:540px; width:95%; max-height:90vh; display:flex; flex-direction:column; padding:18px 22px;">
          <div class="modal-header-row">
            <h3 class="modal-title-text" id="lblVendorFormTitle">Vendor Form</h3>
            <button type="button" class="drawer-close" onclick="document.getElementById('modalMineralsVendorForm').style.display='none'">&times;</button>
          </div>

          <div style="overflow-y:auto; padding-right:4px; display:flex; flex-direction:column; gap:10px;">
            <div class="modal-field" id="wrapVendorFormTenant" style="display:none;">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Company (Company ID)</label>
              <select id="selVendorFormCompanyId" class="page-select" style="width:100%; height:34px; padding:4px 8px;"></select>
            </div>

            <div class="flex-start gap-2">
              <div class="modal-field" style="flex:7;">
                <div class="flex-between mb-1">
                  <label class="text-sm font-medium text-muted">Vendor Name (Master)</label>
                  <span id="badgeVendorNameLock" class="text-xs text-muted" style="display:none;">🔒 Locked</span>
                </div>
                <input type="text" id="inpVendorFormName" class="auth-input-field">
              </div>
              <div class="modal-field" style="flex:5;">
                <label class="text-sm font-medium text-muted mb-1" style="display:block;">Vendor Code (Internal)</label>
                <input type="text" id="inpVendorFormCode" class="auth-input-field">
              </div>
            </div>

            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Status</label>
              <select id="selVendorFormStatus" class="page-select" style="width:100%; height:34px; padding:4px 8px;">
                <option value="Active">Active</option>
                <option value="Inactive">Inactive</option>
              </select>
            </div>

            <div class="bg-slate flex-col gap-2 p-2" style="border:1px solid var(--border-gray); border-radius:6px;">
              <span class="text-sm font-semibold text-main">Contacts Directory (Up to 4 Persons)</span>
              <div class="flex-start gap-1">
                <span class="text-xs text-muted" style="width:45px;">#1</span>
                <input type="text" id="inpVendorFormC1Name" class="auth-input-field" placeholder="Name" style="flex:4; background:#fff;">
                <input type="email" id="inpVendorFormC1Email" class="auth-input-field" placeholder="email@domain.com" style="flex:6; background:#fff;">
              </div>
              <div class="flex-start gap-1">
                <span class="text-xs text-muted" style="width:45px;">#2</span>
                <input type="text" id="inpVendorFormC2Name" class="auth-input-field" placeholder="Name" style="flex:4; background:#fff;">
                <input type="email" id="inpVendorFormC2Email" class="auth-input-field" placeholder="email@domain.com" style="flex:6; background:#fff;">
              </div>
              <div class="flex-start gap-1">
                <span class="text-xs text-muted" style="width:45px;">#3</span>
                <input type="text" id="inpVendorFormC3Name" class="auth-input-field" placeholder="Name" style="flex:4; background:#fff;">
                <input type="email" id="inpVendorFormC3Email" class="auth-input-field" placeholder="email@domain.com" style="flex:6; background:#fff;">
              </div>
              <div class="flex-start gap-1">
                <span class="text-xs text-muted" style="width:45px;">#4</span>
                <input type="text" id="inpVendorFormC4Name" class="auth-input-field" placeholder="Name" style="flex:4; background:#fff;">
                <input type="email" id="inpVendorFormC4Email" class="auth-input-field" placeholder="email@domain.com" style="flex:6; background:#fff;">
              </div>
            </div>

            <div class="modal-field">
              <label class="text-sm font-medium text-muted mb-1" style="display:block;">Remarks</label>
              <input type="text" id="inpVendorFormRemarks" class="auth-input-field">
            </div>
          </div>

          <div class="modal-footer-row" style="padding-top:10px;">
            <button type="button" class="btn-act" onclick="document.getElementById('modalMineralsVendorForm').style.display='none'">Cancel</button>
            <button type="button" class="btn-act btn-save-all" onclick="MineralsSuite.submitVendorFormModal()">Save Vendor</button>
          </div>
        </div>
      `;
      document.body.appendChild(modal);
    }

    document.getElementById('lblVendorFormTitle').textContent = title;

    const tenantWrap = document.getElementById('wrapVendorFormTenant');
    const tenantSel = document.getElementById('selVendorFormCompanyId');
    if (ctx.isAdmin && tenantWrap && tenantSel) {
      tenantWrap.style.display = 'block';
      const list = state.tenants.length ? state.tenants : [{ company_id: ctx.companyId, company_name: ctx.companyName }];
      tenantSel.innerHTML = list.map(t => `<option value="${escHtml(t.company_id)}" ${t.company_id === companyId ? 'selected' : ''}>${escHtml(t.company_name)} (${escHtml(t.company_id)})</option>`).join('');
      tenantSel.disabled = isEdit;
    } else if (tenantWrap) {
      tenantWrap.style.display = 'none';
    }

    const inpName = document.getElementById('inpVendorFormName');
    const lockBadge = document.getElementById('badgeVendorNameLock');
    inpName.value = name;
    if (isEdit) {
      inpName.readOnly = true;
      inpName.style.background = '#f1f5f9';
      inpName.style.color = '#475569';
      inpName.style.cursor = 'not-allowed';
      if (lockBadge) lockBadge.style.display = 'inline';
    } else {
      inpName.readOnly = false;
      inpName.style.background = '#ffffff';
      inpName.style.color = 'inherit';
      inpName.style.cursor = 'auto';
      if (lockBadge) lockBadge.style.display = 'none';
    }

    document.getElementById('inpVendorFormCode').value = code;
    document.getElementById('selVendorFormStatus').value = status;
    document.getElementById('inpVendorFormC1Name').value = c1Name;
    document.getElementById('inpVendorFormC1Email').value = c1Email;
    document.getElementById('inpVendorFormC2Name').value = c2Name;
    document.getElementById('inpVendorFormC2Email').value = c2Email;
    document.getElementById('inpVendorFormC3Name').value = c3Name;
    document.getElementById('inpVendorFormC3Email').value = c3Email;
    document.getElementById('inpVendorFormC4Name').value = c4Name;
    document.getElementById('inpVendorFormC4Email').value = c4Email;
    document.getElementById('inpVendorFormRemarks').value = remarks;

    modal.style.display = 'flex';
  }

  async function submitVendorFormModal() {
    const vName = document.getElementById('inpVendorFormName')?.value.trim();
    const vCode = document.getElementById('inpVendorFormCode')?.value.trim();
    const vStatus = document.getElementById('selVendorFormStatus')?.value || 'Active';
    const c1Name = document.getElementById('inpVendorFormC1Name')?.value.trim();
    const c1Email = document.getElementById('inpVendorFormC1Email')?.value.trim();
    const c2Name = document.getElementById('inpVendorFormC2Name')?.value.trim();
    const c2Email = document.getElementById('inpVendorFormC2Email')?.value.trim();
    const c3Name = document.getElementById('inpVendorFormC3Name')?.value.trim();
    const c3Email = document.getElementById('inpVendorFormC3Email')?.value.trim();
    const c4Name = document.getElementById('inpVendorFormC4Name')?.value.trim();
    const c4Email = document.getElementById('inpVendorFormC4Email')?.value.trim();
    const vRemarks = document.getElementById('inpVendorFormRemarks')?.value.trim();

    if (!vName) {
      showToast('Please enter vendor name.', true);
      return;
    }

    const ctx = getUserContext();
    const targetCompanyId = (ctx.isAdmin && document.getElementById('selVendorFormCompanyId')?.value)
      ? document.getElementById('selVendorFormCompanyId').value.trim()
      : ctx.companyId;
    const vendorId = editingVendorId || (await allocateEntityIds('VND', 1))[0];

    // 동일 테넌트(company_id) 내 중복 검사 1순위: Vendor Code
    if (vCode) {
      const lowerCode = vCode.toLowerCase();
      const duplicateCodeVendor = state.vendors.find(v => {
        if (v['Company ID'] && v['Company ID'] !== targetCompanyId) return false;
        if (editingVendorId && v['Vendor ID'] === editingVendorId) return false;
        const code = String(v['Vendor Code (Internal)'] || v['Internal Code'] || '').trim().toLowerCase();
        return code && code === lowerCode;
      });

      if (duplicateCodeVendor) {
        const existingName = duplicateCodeVendor['Vendor Name (Master)'] || duplicateCodeVendor['Master Vendor Name'] || 'Existing Vendor';
        showToast(`Vendor Code [${vCode}] is already in use by [${existingName}].`, true);
        document.getElementById('inpVendorFormCode')?.focus();
        return;
      }
    }

    // 동일 테넌트(company_id) 내 중복 검사 2순위: Vendor Name (신규 등록 시)
    if (!editingVendorId) {
      const lowerName = vName.toLowerCase();
      const isDuplicateName = state.vendors.some(v => {
        if (v['Company ID'] && v['Company ID'] !== targetCompanyId) return false;
        const name = String(v['Vendor Name (Master)'] || v['Master Vendor Name'] || '').trim().toLowerCase();
        return name === lowerName;
      });
      if (isDuplicateName) {
        showToast(`Vendor [${vName}] already exists in master pool.`, true);
        document.getElementById('inpVendorFormName')?.focus();
        return;
      }
    }

    const contactsArray = [
      { name: c1Name, email: c1Email },
      { name: c2Name, email: c2Email },
      { name: c3Name, email: c3Email },
      { name: c4Name, email: c4Email }
    ].filter(c => c.name || c.email);

    try {
      const sb = getSb();
      const { data: savedRow, error } = await sb
        .from('ws_minerals_vendors')
        .upsert({
          id: vendorId,
          company_id: targetCompanyId,
          vendor_name: vName,
          vendor_code: vCode || '',
          status: vStatus === 'Inactive' ? 'Inactive' : 'Active',
          contacts: contactsArray,
          remarks: vRemarks || ''
        }, { onConflict: 'id' })
        .select('*')
        .single();

      if (error) throw error;

      const mapped = mapVendorRow(savedRow);
      const existingIdx = state.vendors.findIndex(v => v['Vendor ID'] === vendorId);
      if (existingIdx !== -1) state.vendors[existingIdx] = mapped;
      else state.vendors.push(mapped);

      renderVendorMasterTable();
      document.getElementById('modalMineralsVendorForm').style.display = 'none';
      showToast(editingVendorId ? 'Vendor updated successfully.' : `Vendor registered: ${vName}`);
    } catch (err) {
      showToast(`[Save Vendor Error] ${err.message}`, true);
    } finally {
      editingVendorId = null;
    }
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
  // [다중 선택 드롭다운 엔진]
  // ==========================================
  function toggleDropdown(tableType, key) {
    const dd = document.getElementById(`${tableType}MsDropdown_${key}`);
    const btn = document.getElementById(`${tableType}MsBtn_${key}`);
    if (!dd || !btn) return;

    const isShowing = dd.classList.contains('show');
    document.querySelectorAll('.multiselect-dropdown.show').forEach(d => d.classList.remove('show'));

    if (!isShowing) {
      populateSingleDropdown(tableType, key);
      const r = btn.getBoundingClientRect();
      const top = (r.bottom + 2 + 250 > window.innerHeight && r.top > 250) ? r.top - 252 : r.bottom + 2;
      const left = (r.left + 240 > window.innerWidth) ? Math.max(10, window.innerWidth - 250) : r.left;
      dd.style.top = `${top}px`;
      dd.style.left = `${left}px`;
      dd.classList.add('show');
    }
  }

  function populateSingleDropdown(tableType, key) {
    const dd = document.getElementById(`${tableType}MsDropdown_${key}`);
    if (!dd) return;

    const currentProject = state.projects.find(p => p['Project ID'] === state.activeProjectId);
    const isCompleted = (currentProject?.['Status'] === 'Completed');
    const masterDb = window.consolidatedDataStore || [];

    let rowsSource = [];
    if (tableType === 'all') {
      rowsSource = (isCompleted && state.activeProjectData?.snapshot?.allSmelters)
        ? state.activeProjectData.snapshot.allSmelters
        : MineralsParser.aggregateAllSmelters(state.submissions, state.activeProjectId, masterDb).rows;
    } else {
      rowsSource = (isCompleted && state.activeProjectData?.snapshot?.uniqueSmelters)
        ? state.activeProjectData.snapshot.uniqueSmelters
        : MineralsParser.aggregateUniqueSmelters(state.submissions, state.activeProjectId, masterDb).rows;
    }

    const f = (tableType === 'all') ? state.filters.allSmelters : state.filters.uniqueSmelters;
    const currentSet = f[key] || new Set();

    const rawList = [];
    rowsSource.forEach(r => {
      if (key === 'supplier') {
        if (tableType === 'all' && r.supplierLabel) rawList.push(r.supplierLabel);
        else if (tableType === 'unique' && Array.isArray(r.suppliersArr)) r.suppliersArr.forEach(s => rawList.push(s));
      } else if (key === 'status') {
        rawList.push(r.ddStatus);
      } else if (key === 'cahra') {
        rawList.push(r.cahra);
      } else if (key === 'socs') {
        rawList.push(r.socs);
      } else if (key === 'level') {
        rawList.push(r.level);
      }
    });

    const uniqueSet = new Set();
    let hasEmpty = false;

    rawList.forEach(v => {
      const s = String(v || '').trim();
      if (!s || s === '-') {
        hasEmpty = true;
      } else {
        uniqueSet.add(s);
      }
    });

    const unique = Array.from(uniqueSet).sort((a, b) => a.localeCompare(b));
    if (hasEmpty) {
      unique.unshift('(blank)');
    }

    for (const v of currentSet) {
      if (v === '(blank)' && !hasEmpty) currentSet.delete(v);
      else if (v !== '(blank)' && !uniqueSet.has(v)) currentSet.delete(v);
    }

    const txt = document.getElementById(`${tableType}MsText_${key}`);
    if (txt) txt.textContent = currentSet.size ? `${currentSet.size} selected` : 'All';

    const itemsHtml = unique.map(v => {
      let lbl = escHtml(v);
      if (v === '(blank)') {
        lbl = '<span class="text-muted font-medium">(blank)</span>';
      } else if (key === 'status') {
        lbl = MineralsParser.getStatusBadge(v);
      } else if (key === 'cahra') {
        lbl = MineralsParser.getCahraBadge(v);
      } else if (key === 'level') {
        lbl = MineralsParser.getLevelBadge(v);
      } else if (key === 'socs' && v.startsWith('Y')) {
        lbl = `<span class="text-danger font-semibold">${escHtml(v)}</span>`;
      }
      return `
        <label class="multiselect-item">
          <input type="checkbox" value="${escHtml(v)}" ${currentSet.has(v) ? 'checked' : ''} onchange="MineralsSuite.toggleDropdownItem('${tableType}', '${key}', '${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'")}', this.checked)">
          <span>${lbl}</span>
        </label>
      `;
    }).join('');

    dd.innerHTML = `
      <label class="multiselect-item">
        <input type="checkbox" id="${tableType}ChkAll_${key}" ${!currentSet.size ? 'checked' : ''} onchange="MineralsSuite.selectAllDropdown('${tableType}', '${key}', this)">
        <span>(Select All)</span>
      </label>
      <hr style="margin:3px 0; border:0; border-top:1px solid #e5e7eb;">
      ${itemsHtml}
    `;
  }

  function selectAllDropdown(tableType, key, chk) {
    const f = (tableType === 'all') ? state.filters.allSmelters : state.filters.uniqueSmelters;
    if (!f[key]) f[key] = new Set();
    f[key].clear();

    document.querySelectorAll(`#${tableType}MsDropdown_${key} input[type="checkbox"]`).forEach(c => {
      if (c !== chk) c.checked = false;
    });

    const txt = document.getElementById(`${tableType}MsText_${key}`);
    if (txt) txt.textContent = 'All';

    if (tableType === 'all') renderAllSmeltersTable();
    else renderUniqueSmeltersTable();
  }

  function toggleDropdownItem(tableType, key, val, checked) {
    const f = (tableType === 'all') ? state.filters.allSmelters : state.filters.uniqueSmelters;
    if (!f[key]) f[key] = new Set();

    if (checked) f[key].add(val);
    else f[key].delete(val);

    const allChk = document.getElementById(`${tableType}ChkAll_${key}`);
    if (allChk) allChk.checked = !f[key].size;

    const txt = document.getElementById(`${tableType}MsText_${key}`);
    if (txt) txt.textContent = f[key].size ? `${f[key].size} selected` : 'All';

    if (tableType === 'all') renderAllSmeltersTable();
    else renderUniqueSmeltersTable();
  }

  // ==========================================
  // Public Interface
  // ==========================================
  return {
    init: init,
    switchSubTab: switchSubTab,
    switchProjectSubTab: switchProjectSubTab,
    goToProjectsDirectory: goToProjectsDirectory,
    openProjectWorkspace: openProjectWorkspace,
    renderProjectsDirectory: renderProjectsDirectory,
    onProjectFilterChange: onProjectFilterChange,
    resetProjectFilters: resetProjectFilters,
    goToProjectsPage: goToProjectsPage,
    changeProjectsPageSize: changeProjectsPageSize,
    getProjectsCurrentPage: () => state.projectsCurrentPage,
    renderSlotsTable: renderSlotsTable,
    onSlotFilterChange: onSlotFilterChange,
    resetSlotFilters: resetSlotFilters,
    downloadSubmissionFile: downloadSubmissionFile,
    renderAllSmeltersTable: renderAllSmeltersTable,
    onAllSmeltersFilterChange: onAllSmeltersFilterChange,
    resetAllSmeltersFilters: resetAllSmeltersFilters,
    filterAllSmeltersExceptConf: filterAllSmeltersExceptConf,
    exportAllSmeltersExcel: exportAllSmeltersExcel,
    renderUniqueSmeltersTable: renderUniqueSmeltersTable,
    onUniqueSmeltersFilterChange: onUniqueSmeltersFilterChange,
    resetUniqueSmeltersFilters: resetUniqueSmeltersFilters,
    filterUniqueSmeltersExceptConf: filterUniqueSmeltersExceptConf,
    toggleUniqueChangedOnlyFilter: toggleUniqueChangedOnlyFilter,
    exportUniqueSmeltersExcel: exportUniqueSmeltersExcel,
    copyUniqueCidsOnly: copyUniqueCidsOnly,
    copyUniqueSmeltersAll: copyUniqueSmeltersAll,
    renderVendorMasterTable: renderVendorMasterTable,
    onVendorFilterChange: onVendorFilterChange,
    resetVendorFilters: resetVendorFilters,
    goToVendorsPage: goToVendorsPage,
    changeVendorsPageSize: changeVendorsPageSize,
    getVendorsCurrentPage: () => state.vendorsCurrentPage,
    exportVendorMaster: exportVendorMaster,
    triggerVendorBulkUpload: triggerVendorBulkUpload,
    handleVendorFileInputChange: handleVendorFileInputChange,
    handleFileInputChange: handleFileInputChange,
    triggerSlotFileUpload: triggerSlotFileUpload,
    openSmelterVerificationModal: openSmelterVerificationModal,
    toggleModalExceptConformant: toggleModalExceptConformant,
    copyModalCidsOnly: copyModalCidsOnly,
    copyModalAll: copyModalAll,
    copyEmail: copyEmail,
    openCreateProjectModal: openCreateProjectModal,
    submitCreateProject: submitCreateProject,
    openEditProjectModal: openEditProjectModal,
    submitEditProjectModal: submitEditProjectModal,
    editSlotMasterMapping: editSlotMasterMapping,
    filterMappingVendorList: filterMappingVendorList,
    selectMappingVendor: selectMappingVendor,
    clearMappingSelection: clearMappingSelection,
    openEditRemarksModal: openEditRemarksModal,
    submitEditRemarksModal: submitEditRemarksModal,
    openAddSlotModal: openAddSlotModal,
    filterAddSlotVendorList: filterAddSlotVendorList,
    toggleAddSlotSelectAll: toggleAddSlotSelectAll,
    updateAddSlotSelectedCount: updateAddSlotSelectedCount,
    submitAddSlotModal: submitAddSlotModal,
    deleteProject: deleteProject,
    deleteSlot: deleteSlot,
    openAddVendorModal: openAddVendorModal,
    openEditVendorModal: openEditVendorModal,
    submitVendorFormModal: submitVendorFormModal,
    openMrtInspectionDrawer: openMrtInspectionDrawer,
    getActiveProjectData: () => state.activeProjectData,
    toggleDropdown: toggleDropdown,
    toggleDropdownItem: toggleDropdownItem,
    selectAllDropdown: selectAllDropdown
  };
})();

window.changeVendorsPageSize = function (newSize) {
  MineralsSuite.changeVendorsPageSize(newSize);
};

window.initMineralsModule = function () {
  MineralsSuite.init();
};
