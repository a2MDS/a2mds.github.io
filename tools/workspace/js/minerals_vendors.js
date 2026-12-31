/**
 * js/minerals_vendors.js
 * Vendor Master Pool Controller for Responsible Minerals Suite
 */

window.MineralsVendors = (function () {
  'use strict';

  function create(ctx) {
    const {
      state,
      getSb,
      getUserContext,
      allocateEntityIds,
      mapVendorRow,
      checkMultiMatch,
      guardDemoWrite,
      showToast,
      updateSyncBadge,
      SLOT_ACTION_ICONS,
      filterDebounceTimers
    } = ctx;

    let editingVendorId = null;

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
      try {
        MineralsParser.exportVendorsToExcel(matched, 'Vendor_Master');
        showToast(`Exported ${matched.length} vendor(s) to Excel.`);
      } catch (err) {
        showToast(`[Export Error] ${err.message}`, true);
      }
    }

    function triggerVendorBulkUpload() {
      if (guardDemoWrite()) return;
      let input = document.getElementById('mineralsVendorFileInput');
      if (!input) {
        input = document.createElement('input');
        input.type = 'file';
        input.id = 'mineralsVendorFileInput';
        input.accept = '.xlsx, .xls';
        input.style.display = 'none';
        input.onchange = e => MineralsSuite.handleVendorFileInputChange(e);
        document.body.appendChild(input);
      }
      input.value = '';
      input.click();
    }

    async function handleVendorFileInputChange(e) {
      const file = e.target.files?.[0];
      if (!file) return;
      updateSyncBadge('Parsing Vendors...');
      try {
        const targetCompanyId = getUserContext().companyId;
        const parsed = await MineralsParser.parseVendorMasterFile(
          file,
          state.vendors.filter(v => !v['Company ID'] || v['Company ID'] === targetCompanyId)
        );
        const { toInsert, toUpdate, skipped, allPayloadVendors } = parsed;
        if (!allPayloadVendors?.length) {
          showToast('No valid vendor records found to upload.', true);
          updateSyncBadge('Ready');
          return;
        }

        updateSyncBadge('Saving Vendors to DB...');
        const sb = getSb();
        const newIds = toInsert?.length ? await allocateEntityIds('VND', toInsert.length) : [];
        let newIdx = 0;

        const { error } = await sb.from('ws_minerals_vendors').upsert(
          allPayloadVendors.map(pv => ({
            id: String(pv.id || '').startsWith('vnd-') ? (newIds[newIdx++] || pv.id) : pv.id,
            company_id: targetCompanyId,
            vendor_name: pv.name,
            vendor_code: pv.code || '',
            status: pv.status === 'Inactive' ? 'Inactive' : 'Active',
            contacts: Array.isArray(pv.contacts) ? pv.contacts.filter(c => c.name || c.email) : [],
            remarks: pv.remarks || ''
          })),
          { onConflict: 'id' }
        );
        if (error) throw error;

        const { data: refreshed } = await sb
          .from('ws_minerals_vendors')
          .select('*')
          .eq('company_id', targetCompanyId)
          .neq('status', 'Deleted')
          .order('vendor_name', { ascending: true });
        if (refreshed) state.vendors = refreshed.map(mapVendorRow);
        renderVendorMasterTable();
        showToast(`Bulk Upload Complete: Added ${toInsert.length}, Updated ${toUpdate.length}${skipped.length ? `, Skipped ${skipped.length}` : ''}`);
        updateSyncBadge(`Saved: ${getKstTimestamp()}`);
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
          const name = trimVal(v[`Contact ${i} Name`]);
          const email = trimVal(v[`Contact ${i} Email`]);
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
      syncPaginationUI({
        infoId: 'mineralsVendorsPageInfoDisplay',
        prevId: 'btnMineralsVendorsPrevPage',
        nextId: 'btnMineralsVendorsNextPage',
        page: state.vendorsCurrentPage,
        totalPages
      });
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
        const dup = state.vendors.find(v =>
          (!v['Company ID'] || v['Company ID'] === targetCompanyId) &&
          (!editingVendorId || v['Vendor ID'] !== editingVendorId) &&
          trimVal(v['Vendor Code (Internal)'] || v['Internal Code']).toLowerCase() === vCode.toLowerCase()
        );
        if (dup) {
          showToast(`Vendor Code [${vCode}] is already in use by [${dup['Vendor Name (Master)'] || 'Existing Vendor'}].`, true);
          return;
        }
      }
      if (!editingVendorId && state.vendors.some(v =>
        (!v['Company ID'] || v['Company ID'] === targetCompanyId) &&
        trimVal(v['Vendor Name (Master)'] || v['Master Vendor Name']).toLowerCase() === vName.toLowerCase()
      )) {
        return showToast(`Vendor [${vName}] already exists in master pool.`, true);
      }

      const contacts = [1, 2, 3, 4].map(i => ({
        name: trimVal(document.getElementById(`inpVendorFormC${i}Name`)?.value),
        email: trimVal(document.getElementById(`inpVendorFormC${i}Email`)?.value)
      })).filter(c => c.name || c.email);

      try {
        const vendorId = editingVendorId || (await allocateEntityIds('VND', 1))[0];
        const { data: savedRow, error } = await getSb().from('ws_minerals_vendors')
          .upsert({
            id: vendorId,
            company_id: targetCompanyId,
            vendor_name: vName,
            vendor_code: vCode,
            status: vStatus === 'Inactive' ? 'Inactive' : 'Active',
            contacts,
            remarks: vRemarks
          }, { onConflict: 'id' })
          .select('*')
          .single();
        if (error) throw error;

        const mapped = mapVendorRow(savedRow);
        const idx = state.vendors.findIndex(v => v['Vendor ID'] === vendorId);
        if (idx !== -1) state.vendors[idx] = mapped;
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

    return {
      onVendorFilterChange,
      resetVendorFilters,
      getFilteredVendors,
      exportVendorMaster,
      triggerVendorBulkUpload,
      handleVendorFileInputChange,
      renderVendorMasterTable,
      copyEmail,
      copyVendorEmails,
      openAddVendorModal,
      openEditVendorModal,
      submitVendorFormModal,
      goToVendorsPage,
      changeVendorsPageSize
    };
  }

  return { create };
})();
