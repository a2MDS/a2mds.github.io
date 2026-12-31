/**
 * js/minerals_export.js
 * Excel Workbook Export & Email Clipboard Helpers for Responsible Minerals Suite
 */

window.MineralsExport = (function () {
  'use strict';

  async function exportProjectWorkbookExcel(ctx) {
    const {
      state,
      showToast,
      ensureProjectBackupsLoaded,
      compareSlotsForDisplay,
      getSlotDeclarationMeta,
      getSlotSmelterModalText,
      getSlotSmelterVariant,
      getSlotQualityLabel,
      formatSlotVersionNumber,
      getActiveSmelterRows,
      getActiveSheetRows
    } = ctx;

    if (typeof ensureExcelJsLoaded === 'function') {
      try { await ensureExcelJsLoaded(); } catch (e) { /* handled below */ }
    }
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

  function copyCidsFromContainer(selector, showToast) {
    const cids = Array.from(document.querySelectorAll(`${selector} .clickable-cid`))
      .map(el => el.getAttribute('data-cid') || el.textContent.trim())
      .filter(t => t && t !== '-');
    if (!cids.length) return showToast('No CIDs to copy.', true);
    copyTextToClipboard(cids.join('\n')).then(() => showToast(`Copied ${cids.length} CIDs to clipboard!`));
  }

  async function copyTableRows(selector, headers, btnId, label, showToast) {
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

  return {
    exportProjectWorkbookExcel,
    copyCidsFromContainer,
    copyTableRows
  };
})();
