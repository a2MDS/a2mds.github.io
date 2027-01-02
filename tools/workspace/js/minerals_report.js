/**
 * js/minerals_report.js
 * Printable A4 Executive Summary Report (PDF & Editable Word) with EN/KO Toggle
 */

window.MineralsReport = (function () {
  'use strict';

  function esc(val) {
    return String(val ?? '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function isFlaggedValue(raw) {
    const s = String(raw || '').trim();
    if (!s) return false;
    const low = s.toLowerCase();
    return low !== '-' && low !== 'n/a' && low !== 'no' && low !== 'none';
  }

  function isConformantStatus(raw) {
    return String(raw || '').trim().toLowerCase() === 'conformant';
  }

  function isActiveStatus(raw) {
    return String(raw || '').trim().toLowerCase() === 'active';
  }

  function isOtherMetal(metal) {
    return String(metal || '').trim().toLowerCase() === 'other';
  }

  async function openProjectSummaryReport(ctx) {
    const {
      state,
      showToast,
      ensureProjectBackupsLoaded,
      compareSlotsForDisplay,
      getSlotDeclarationMeta,
      getSlotQualityEval,
      formatSlotVersionNumber,
      getActiveSmelterRows
    } = ctx;

    if (!state.activeProjectId) {
      return showToast('No active project selected.', true);
    }

    try {
      if (!state.activeProjectData?.backupsLoaded) {
        showToast('Loading project data for report...');
        await ensureProjectBackupsLoaded();
      }

      const project = state.projects.find(p => p['Project ID'] === state.activeProjectId) || {};
      const projectName = cleanVal(project['Project Name']) || 'Responsible Minerals Project';
      const templateType = cleanVal(project['Scope'] || project['Template Type']) || 'CMRT';
      const projectStatus = cleanVal(project['Status']) || 'Ongoing';
      const issuedAt = typeof getKstDateOnly === 'function' ? getKstDateOnly() : new Date().toISOString().slice(0, 10);

      // Active slots (exclude Deleted & Archived)
      const activeSlots = state.submissions
        .filter(s => s['Project ID'] === state.activeProjectId && s['Status'] !== 'Deleted' && s['Status'] !== 'Archived')
        .sort(compareSlotsForDisplay);

      const totalSlots = activeSlots.length;
      const submittedSlots = activeSlots.filter(s => s['Status'] === 'Submitted');
      const pendingSlots = activeSlots.filter(s => s['Status'] !== 'Submitted');
      const responseRate = totalSlots > 0 ? Math.round((submittedSlots.length / totalSlots) * 100) : 0;

      // Smelters aggregation
      const uniqueSmelters = getActiveSmelterRows('unique') || [];
      const allSmelters = getActiveSmelterRows('all') || [];

      let confCount = 0;
      let activeCount = 0;
      let nonConfCount = 0;
      let cahraRiskCount = 0;
      let socCount = 0;

      const metalMap = new Map();
      const riskSmelters = [];

      uniqueSmelters.forEach(r => {
        const metal = cleanVal(r.metal) || 'Other';
        const status = cleanVal(r.liveStatus || r.ddStatus) || 'Unmatched';
        const cahraVal = cleanVal(r.cahra);
        const socVal = cleanVal(MineralsParser.normalizeSocValue(r.socs));
        const isConf = isConformantStatus(status);
        const isAct = isActiveStatus(status);
        const hasSoc = isFlaggedValue(socVal);
        // CAHRA is only flagged as risk when NOT RMAP Conformant
        const hasCahraRisk = isFlaggedValue(cahraVal) && !isConf;

        if (isConf) confCount++;
        else if (isAct) activeCount++;
        else nonConfCount++;

        if (hasCahraRisk) cahraRiskCount++;
        if (hasSoc) socCount++;

        if (!metalMap.has(metal)) {
          metalMap.set(metal, { metal, total: 0, conf: 0, active: 0, other: 0, cahra: 0, soc: 0 });
        }
        const mObj = metalMap.get(metal);
        mObj.total++;
        if (isConf) mObj.conf++;
        else if (isAct) mObj.active++;
        else mObj.other++;
        if (hasCahraRisk) mObj.cahra++;
        if (hasSoc) mObj.soc++;

        if (hasSoc || hasCahraRisk || !isConf) {
          const severity = (hasSoc ? 100 : 0) + (hasCahraRisk ? 50 : 0) + (!isConf && !isAct ? 20 : 10);
          riskSmelters.push({
            severity,
            metal,
            cid: cleanVal(r.cid) || '-',
            facName: cleanVal(r.facName) || '-',
            country: cleanVal(r.country) || '-',
            status,
            cahra: hasCahraRisk ? cahraVal : '',
            soc: hasSoc ? socVal : '',
            suppliersCount: (r.suppliersArr || []).length,
            suppliersText: cleanVal(r.suppliersText) || '-'
          });
        }
      });

      // Section 1 sort: 'Other' always last
      const metalRows = Array.from(metalMap.values()).sort((a, b) => {
        const aOther = isOtherMetal(a.metal) ? 1 : 0;
        const bOther = isOtherMetal(b.metal) ? 1 : 0;
        if (aOther !== bOther) return aOther - bOther;
        return a.metal.localeCompare(b.metal);
      });

      // Section 3 sort: 'Other' always last, then severity desc
      riskSmelters.sort((a, b) => {
        const aOther = isOtherMetal(a.metal) ? 1 : 0;
        const bOther = isOtherMetal(b.metal) ? 1 : 0;
        if (aOther !== bOther) return aOther - bOther;
        return b.severity - a.severity || a.metal.localeCompare(b.metal) || a.cid.localeCompare(b.cid);
      });

      const smeltersBySlotId = new Map();
      allSmelters.forEach(r => {
        const sid = r.slotId;
        if (!sid) return;
        if (!smeltersBySlotId.has(sid)) smeltersBySlotId.set(sid, []);
        smeltersBySlotId.get(sid).push(r);
      });

      let qualityWarnSuppliers = 0;
      let qualityOkSuppliers = 0;

      const supplierRows = activeSlots.map((slot, idx) => {
        const isSub = slot['Status'] === 'Submitted';
        const meta = getSlotDeclarationMeta(slot);
        const masterName = cleanVal(slot['Company Name (Master)']);
        const tmplName = cleanVal(slot['Company Name (Template)']);
        const displayName = masterName || tmplName || '-';
        const subName = (masterName && tmplName && masterName !== tmplName) ? tmplName : '';
        const ver = formatSlotVersionNumber(slot['Template Version']) || '-';
        const scope = meta.scope || '-';
        const minerals = meta.declaredMineralsShort || meta.declaredMineralsFull || '-';

        const issuesEn = [];
        const issuesKo = [];

        if (!isSub) {
          issuesEn.push('Pending submission');
          issuesKo.push('미제출 (회신 대기)');
        } else {
          const evalRes = typeof getSlotQualityEval === 'function' ? getSlotQualityEval(slot) : null;
          const nokChecks = evalRes?.checks ? evalRes.checks.filter(c => c.status === 'NOK') : [];
          if (nokChecks.length > 0) {
            qualityWarnSuppliers++;
            nokChecks.forEach(chk => {
              const txt = `${chk.label}: ${chk.detail}`;
              issuesEn.push(`[Quality] ${txt}`);
              issuesKo.push(`[품질] ${txt}`);
            });
          } else {
            qualityOkSuppliers++;
          }

          const sRows = smeltersBySlotId.get(slot['Slot ID']) || [];
          let sSocCount = 0;
          let sCahraCount = 0;
          let sNonConfCount = 0;
          let sActiveCount = 0;
          sRows.forEach(sr => {
            const st = cleanVal(sr.liveStatus || sr.ddStatus);
            const isConf = isConformantStatus(st);
            if (isFlaggedValue(MineralsParser.normalizeSocValue(sr.socs))) sSocCount++;
            if (isFlaggedValue(sr.cahra) && !isConf) sCahraCount++;
            if (isActiveStatus(st)) sActiveCount++;
            else if (!isConf) sNonConfCount++;
          });

          if (sSocCount) {
            issuesEn.push(`[SoC] ${sSocCount}`);
            issuesKo.push(`[우려제련소] ${sSocCount}건`);
          }
          if (sCahraCount) {
            issuesEn.push(`[CAHRA] ${sCahraCount}`);
            issuesKo.push(`[CAHRA] ${sCahraCount}건`);
          }
          if (sNonConfCount) {
            issuesEn.push(`[Non-Conformant] ${sNonConfCount}`);
            issuesKo.push(`[비적합/미확인] ${sNonConfCount}건`);
          }
          if (sActiveCount) {
            issuesEn.push(`[Active] ${sActiveCount}`);
            issuesKo.push(`[심사진행(Active)] ${sActiveCount}건`);
          }
        }

        return {
          no: idx + 1,
          displayName,
          subName,
          ver,
          scope,
          verScope: `${ver} / ${scope}`,
          minerals,
          status: cleanVal(slot['Status']) || 'Pending',
          issuesEn: issuesEn.length ? issuesEn : ['No issues'],
          issuesKo: issuesKo.length ? issuesKo : ['이슈 없음']
        };
      });

      const reportPayload = {
        meta: {
          projectName,
          templateType,
          projectStatus,
          issuedAt,
          isDemo: Boolean(state.isDemoMode)
        },
        kpi: {
          totalSlots,
          submittedCount: submittedSlots.length,
          pendingCount: pendingSlots.length,
          responseRate,
          uniqueSmeltersCount: uniqueSmelters.length,
          confCount,
          activeCount,
          nonConfCount,
          cahraRiskCount,
          socCount,
          qualityOkSuppliers,
          qualityWarnSuppliers
        },
        metalRows,
        supplierRows,
        riskSmelters
      };

      const win = window.open('', '_blank');
      if (!win) {
        return showToast('Popup blocked. Please allow popups for this site to view the report.', true);
      }

      win.document.open();
      win.document.write(buildPrintableHtml(reportPayload));
      win.document.close();
    } catch (e) {
      showToast(`[Report Error] ${e.message}`, true);
    }
  }

  function buildPrintableHtml(data) {
    const safeJson = JSON.stringify(data).replace(/</g, '\\u003c');
    const docTitle = esc(`${data.meta.projectName} - Summary Report (${data.meta.issuedAt})`);

    return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <title>${docTitle}</title>
  <link rel="stylesheet" href="https://cdn.jsdelivr.net/gh/orioncactus/pretendard/dist/web/static/pretendard.css">
  <style>
    @page {
      size: A4 portrait;
      margin: 11mm 12mm;
    }
    * {
      box-sizing: border-box;
      font-family: 'Pretendard', 'Malgun Gothic', -apple-system, BlinkMacSystemFont, 'Segoe UI', Arial, sans-serif;
    }
    body {
      margin: 0;
      padding: 0;
      color: #1e293b;
      background: #e2e8f0;
      font-size: 11px;
      line-height: 1.45;
      -webkit-print-color-adjust: exact;
      print-color-adjust: exact;
    }
    .toolbar {
      position: sticky;
      top: 0;
      z-index: 100;
      background: #0f172a;
      color: #ffffff;
      padding: 10px 20px;
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 12px;
      box-shadow: 0 2px 8px rgba(15, 23, 42, 0.25);
    }
    .toolbar-left {
      display: flex;
      align-items: center;
      gap: 10px;
      font-size: 13px;
      font-weight: 600;
    }
    .toolbar-actions {
      display: flex;
      align-items: center;
      gap: 8px;
    }
    .lang-group {
      display: inline-flex;
      background: #1e293b;
      border: 1px solid #334155;
      border-radius: 6px;
      padding: 2px;
    }
    .lang-btn {
      background: transparent;
      color: #cbd5e1;
      border: none;
      padding: 5px 12px;
      border-radius: 4px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .lang-btn.active {
      background: #16a34a;
      color: #ffffff;
    }
    .btn-print {
      background: #16a34a;
      color: #ffffff;
      border: none;
      padding: 7px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-print:hover { background: #15803d; }
    .btn-word {
      background: #2563eb;
      color: #ffffff;
      border: none;
      padding: 7px 14px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 600;
      cursor: pointer;
    }
    .btn-word:hover { background: #1d4ed8; }
    .btn-close {
      background: #334155;
      color: #e2e8f0;
      border: none;
      padding: 7px 12px;
      border-radius: 6px;
      font-size: 12px;
      cursor: pointer;
    }
    .page-sheet {
      width: 210mm;
      min-height: 297mm;
      margin: 16px auto 28px;
      background: #ffffff;
      padding: 12mm 13mm;
      box-shadow: 0 4px 20px rgba(15, 23, 42, 0.14);
    }
    .rpt-header {
      display: flex;
      justify-content: space-between;
      align-items: center;
      border-bottom: 2px solid #16a34a;
      padding-bottom: 11px;
      margin-bottom: 16px;
    }
    .rpt-brand {
      font-size: 11px;
      font-weight: 700;
      color: #16a34a;
      margin-bottom: 2px;
    }
    .rpt-title {
      margin: 0;
      font-size: 17px;
      color: #0f172a;
      letter-spacing: -0.01em;
    }
    .rpt-meta-row {
      margin-top: 5px;
      font-size: 10.5px;
      color: #475569;
    }
    .rpt-meta-right {
      text-align: right;
      white-space: nowrap;
      padding-left: 12px;
    }
    .brand-logo-box {
      display: inline-flex;
      align-items: center;
      font-size: 16px;
      font-weight: 700;
      color: #111827;
      padding-bottom: 3px;
      border-bottom: 2.5px solid #16a34a;
      white-space: nowrap;
      text-decoration: none;
    }
    .brand-logo-badge {
      background-color: #16a34a;
      color: #ffffff;
      border-radius: 5px;
      padding: 1.5px 5px;
      font-size: 14px;
      margin-right: 4px;
      line-height: 1.2;
    }
    .brand-logo-text-green {
      color: #16a34a;
      margin-left: 5px;
    }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 8px;
      margin-bottom: 22px;
    }
    .kpi-card {
      border: 1px solid #cbd5e1;
      border-radius: 5px;
      padding: 8px 10px;
      background: #f8fafc;
      break-inside: avoid;
    }
    .kpi-label {
      font-size: 9.5px;
      color: #64748b;
      font-weight: 600;
      margin-bottom: 4px;
    }
    .kpi-value {
      font-size: 15px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.25;
    }
    .kpi-sub {
      font-size: 9.5px;
      color: #475569;
      margin-top: 3px;
      line-height: 1.4;
    }
    .section-block {
      margin-bottom: 24px;
    }
    .section-title {
      font-size: 12px;
      font-weight: 700;
      color: #0f172a;
      margin: 0 0 8px;
      padding-left: 7px;
      border-left: 3px solid #16a34a;
      break-after: avoid;
    }
    table.rpt-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 9.8px;
      table-layout: fixed;
    }
    table.rpt-table thead {
      display: table-header-group;
    }
    table.rpt-table tr {
      break-inside: avoid;
    }
    table.rpt-table th {
      background: #f1f5f9;
      color: #334155;
      font-weight: 600;
      text-align: center;
      padding: 5px 6px;
      border: 1px solid #cbd5e1;
      word-break: break-word;
    }
    table.rpt-table td {
      padding: 4.5px 6px;
      border: 1px solid #e2e8f0;
      vertical-align: top;
      word-break: break-word;
      color: #1e293b;
      font-weight: 400;
    }
    .tc { text-align: center; }
    .tl { text-align: left; }
    .muted { color: #64748b; }
    .sub-line { font-size: 9px; color: #64748b; margin-top: 1px; }
    .issue-list {
      margin: 0;
      padding-left: 13px;
    }
    .issue-list li {
      margin-bottom: 1.5px;
    }
    .empty-note {
      font-size: 10.5px;
      color: #475569;
      padding: 8px 10px;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      background: #f8fafc;
    }
    .dd-action-box {
      margin-top: 8px;
      padding: 8px 11px;
      border: 1px solid #e2e8f0;
      border-radius: 4px;
      background: #f8fafc;
      font-size: 9.8px;
      line-height: 1.5;
      color: #334155;
      page-break-inside: avoid;
      break-inside: avoid;
    }
    .dd-action-title {
      font-size: 10px;
      font-weight: 700;
      color: #0f172a;
      margin-bottom: 4px;
    }
    .dd-action-list {
      margin: 0;
      padding-left: 14px;
    }
    .dd-action-list li {
      margin-bottom: 2.5px;
    }
    .dd-action-list li:last-child {
      margin-bottom: 0;
    }
    .rpt-footer {
      margin-top: 18px;
      padding-top: 9px;
      border-top: 1px solid #cbd5e1;
      text-align: center;
      font-size: 9.2px;
      color: #64748b;
    }
    @media print {
      body { background: #ffffff; }
      .toolbar { display: none !important; }
      .page-sheet {
        width: auto;
        min-height: auto;
        margin: 0;
        padding: 0;
        box-shadow: none;
      }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <div class="toolbar-left">
      <span id="tbTitle">Summary Report Preview</span>
    </div>
    <div class="toolbar-actions">
      <div class="lang-group">
        <button type="button" class="lang-btn active" id="btnLangEn" onclick="setLang('en')">English</button>
        <button type="button" class="lang-btn" id="btnLangKo" onclick="setLang('ko')">한국어</button>
      </div>
      <button type="button" class="btn-print" id="btnPrintPdf" onclick="window.print()">🖨️ Save as PDF</button>
      <button type="button" class="btn-word" id="btnDownloadWord" onclick="downloadWord()">📝 Download Word</button>
      <button type="button" class="btn-close" onclick="window.close()">Close</button>
    </div>
  </div>

  <div class="page-sheet" id="reportRoot"></div>

  <script>
    const DATA = ${safeJson};
    let currentLang = 'en';

    const I18N = {
      en: {
        tbTitle: 'Summary Report Preview',
        btnPrint: '🖨️ Save as PDF',
        btnWord: '📝 Download Word',
        reportTitle: 'Responsible Minerals Due Diligence Summary Report',
        project: 'Project',
        template: 'Template',
        status: 'Status',
        issued: 'Issued',
        demoTag: 'Sample Demo Data',
        kpiSurvey: 'Survey Progress',
        kpiSmelters: 'Unique Smelters (RMAP)',
        kpiRisk: 'Risk Screening',
        kpiQuality: 'Data Quality',
        submitted: 'Submitted',
        pending: 'Pending',
        conformant: 'Conformant',
        active: 'Active',
        otherNonConf: 'Non-Conf/Other',
        cahra: 'CAHRA',
        socs: 'SoCs',
        passed: 'Passed',
        warning: 'Warning',
        sec1: '1. Mineral & RMAP Status Summary',
        sec2: '2. Supplier Status & Detected Issues',
        sec3: '3. Non-Conformant Smelters Summary (SoC / CAHRA / Non-Conformant)',
        colMetal: 'Metal',
        colTotal: 'Total',
        colConf: 'Conformant',
        colActive: 'Active',
        colOther: 'Non-Conf/Other',
        colCahra: 'CAHRA',
        colSoc: 'SoCs',
        colConfRate: 'Conf. %',
        colNo: 'No.',
        colSupplier: 'Supplier (Master / Template)',
        colVerScope: 'Ver. / Scope',
        colMinerals: 'Minerals',
        colStatus: 'Status',
        colIssues: 'Detected Issues',
        colCid: 'CID',
        colFacility: 'Standard Facility Name',
        colCountry: 'Country',
        colDdStatus: 'DD Status',
        colRiskFlag: 'CAHRA / SoCs',
        colReportedBy: 'Reported By (Vendor)',
        noSmelters: 'No smelter records collected yet.',
        noSuppliers: 'No supplier slots in this project.',
        noRiskSmelters: 'All reported smelters are RMAP Conformant with no CAHRA or SoC flags.',
        ddActionTitle: 'Recommended Actions by DD Status',
        ddActionActive: 'Assessment is currently in progress. Continue monitoring for future RMAP status updates.',
        ddActionRemoved: 'Removed from the RMI database. Request the supplier to update with the latest smelter information.',
        ddActionOther: 'Communicate through the supplier to encourage RMAP assessment participation (Contact: RMIassessment@responsiblebusiness.org).',
        ddActionUnmatched: 'Not identified in the RMI database. Verify with the supplier whether the reported smelter information is accurate.',
        footerLeft: 'Generated by a2MDS Workspace · Responsible Minerals Suite'
      },
      ko: {
        tbTitle: '요약 보고서 미리보기',
        btnPrint: '🖨️ PDF 저장',
        btnWord: '📝 Word 다운로드',
        reportTitle: '책임광물 공급망 실사 요약 보고서',
        project: '프로젝트',
        template: '템플릿',
        status: '진행상태',
        issued: '발행일',
        demoTag: '샘플 데모 데이터',
        kpiSurvey: '조사 회수율',
        kpiSmelters: '고유 제련소 (RMAP)',
        kpiRisk: '리스크 스크리닝',
        kpiQuality: '데이터 품질',
        submitted: '제출',
        pending: '미제출',
        conformant: 'Conformant',
        active: 'Active',
        otherNonConf: 'Non-Conf/Other',
        cahra: 'CAHRA',
        socs: 'SoCs',
        passed: 'Passed',
        warning: 'Warning',
        sec1: '1. 광물별 고유 제련소 및 RMAP 현황',
        sec2: '2. 협력사별 진행 현황 및 발견 이슈',
        sec3: '3. 우려 제련소 요약 (SoCs / CAHRA / Non-Conformant)',
        colMetal: '광물',
        colTotal: '합계',
        colConf: 'Conformant',
        colActive: 'Active',
        colOther: '비적합/기타',
        colCahra: 'CAHRA',
        colSoc: 'SoCs',
        colConfRate: '적합률',
        colNo: 'No.',
        colSupplier: '협력사명 (Master / Template)',
        colVerScope: '버전 / 범위',
        colMinerals: '대상 광물',
        colStatus: '상태',
        colIssues: '발견 이슈',
        colCid: 'CID',
        colFacility: '표준 제련소명',
        colCountry: '국가',
        colDdStatus: 'DD 상태',
        colRiskFlag: 'CAHRA / SoCs',
        colReportedBy: '보고 협력사',
        noSmelters: '수집된 제련소 데이터가 없습니다.',
        noSuppliers: '등록된 협력사 슬롯이 없습니다.',
        noRiskSmelters: '보고된 모든 제련소가 RMAP 적합(Conformant)이며 CAHRA 및 우려 제련소 해당 사항이 없습니다.',
        ddActionTitle: 'DD 상태별 권장 후속 조치 (Action Guide)',
        ddActionActive: '심사 진행 중인 제련소입니다. 추후 RMAP 현황 변경 여부를 모니터링하시기 바랍니다.',
        ddActionRemoved: 'RMI 데이터베이스에서 삭제된 제련소입니다. 협력사를 통해 최신 제련소 정보로 업데이트가 필요합니다.',
        ddActionOther: '해당 시설이 RMAP 심사를 진행할 수 있도록 협력사를 통해 참여를 전파해 주시기 바랍니다. (심사 문의: RMIassessment@responsiblebusiness.org)',
        ddActionUnmatched: 'RMI 데이터베이스 기준 식별되지 않는 제련소입니다. 보고된 제련소 정보가 적합한지 확인이 필요합니다.',
        footerLeft: 'a2MDS Workspace · Responsible Minerals Suite 자동 생성 보고서'
      }
    };

    function e(v) {
      return String(v ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
    }

    function setLang(lang) {
      currentLang = lang;
      document.getElementById('btnLangEn').classList.toggle('active', lang === 'en');
      document.getElementById('btnLangKo').classList.toggle('active', lang === 'ko');
      render();
    }

    function buildBodyInnerHtml(forWord) {
      const t = I18N[currentLang];
      const m = DATA.meta;
      const k = DATA.kpi;

      const metalTableHtml = DATA.metalRows.length
        ? \`<table class="rpt-table" border="1" cellspacing="0" cellpadding="4">
            <thead>
              <tr>
                <th style="width:16%;">\${e(t.colMetal)}</th>
                <th style="width:10%;">\${e(t.colTotal)}</th>
                <th style="width:13%;">\${e(t.colConfRate)}</th>
                <th style="width:14%;">\${e(t.colConf)}</th>
                <th style="width:11%;">\${e(t.colActive)}</th>
                <th style="width:14%;">\${e(t.colOther)}</th>
                <th style="width:11%;">\${e(t.colCahra)}</th>
                <th style="width:11%;">\${e(t.colSoc)}</th>
              </tr>
            </thead>
            <tbody>
              \${DATA.metalRows.map(r => {
                const rate = r.total > 0 ? Math.round((r.conf / r.total) * 100) + '%' : '-';
                return \`<tr>
                  <td class="tl">\${e(r.metal)}</td>
                  <td class="tc">\${r.total}</td>
                  <td class="tc">\${rate}</td>
                  <td class="tc">\${r.conf}</td>
                  <td class="tc">\${r.active}</td>
                  <td class="tc">\${r.other}</td>
                  <td class="tc">\${r.cahra}</td>
                  <td class="tc">\${r.soc}</td>
                </tr>\`;
              }).join('')}
            </tbody>
          </table>\`
        : \`<div class="empty-note">\${e(t.noSmelters)}</div>\`;

      const supplierTableHtml = DATA.supplierRows.length
        ? \`<table class="rpt-table" border="1" cellspacing="0" cellpadding="4">
            <thead>
              <tr>
                <th style="width:5%;">\${e(t.colNo)}</th>
                <th style="width:22%;">\${e(t.colSupplier)}</th>
                <th style="width:12%;">\${e(t.colVerScope)}</th>
                <th style="width:10%;">\${e(t.colMinerals)}</th>
                <th style="width:10%;">\${e(t.colStatus)}</th>
                <th style="width:41%;">\${e(t.colIssues)}</th>
              </tr>
            </thead>
            <tbody>
              \${DATA.supplierRows.map(r => {
                const issues = currentLang === 'ko' ? r.issuesKo : r.issuesEn;
                const issuesHtml = issues.length === 1
                  ? e(issues[0])
                  : '<ul class="issue-list">' + issues.map(item => '<li>' + e(item) + '</li>').join('') + '</ul>';
                return \`<tr>
                  <td class="tc muted">\${r.no}</td>
                  <td class="tl">\${e(r.displayName)}\${r.subName ? '<div class="sub-line">' + e(r.subName) + '</div>' : ''}</td>
                  <td class="tc">\${e(r.ver)}<br>\${e(r.scope)}</td>
                  <td class="tc">\${e(r.minerals)}</td>
                  <td class="tc">\${e(r.status)}</td>
                  <td class="tl">\${issuesHtml}</td>
                </tr>\`;
              }).join('')}
            </tbody>
          </table>\`
        : \`<div class="empty-note">\${e(t.noSuppliers)}</div>\`;

      const riskTableHtml = DATA.riskSmelters.length
        ? \`<table class="rpt-table" border="1" cellspacing="0" cellpadding="4">
            <thead>
              <tr>
                <th style="width:5%;">\${e(t.colNo)}</th>
                <th style="width:9%;">\${e(t.colMetal)}</th>
                <th style="width:11%;">\${e(t.colCid)}</th>
                <th style="width:23%;">\${e(t.colFacility)}</th>
                <th style="width:11%;">\${e(t.colCountry)}</th>
                <th style="width:11%;">\${e(t.colDdStatus)}</th>
                <th style="width:12%;">\${e(t.colRiskFlag)}</th>
                <th style="width:18%;">\${e(t.colReportedBy)}</th>
              </tr>
            </thead>
            <tbody>
              \${DATA.riskSmelters.map((r, i) => {
                const flags = [];
                if (r.cahra) flags.push('CAHRA: ' + r.cahra);
                if (r.soc) flags.push('SoC: ' + r.soc);
                const flagHtml = flags.length ? flags.map(f => e(f)).join('<br>') : '-';
                return \`<tr>
                  <td class="tc muted">\${i + 1}</td>
                  <td class="tc">\${e(r.metal)}</td>
                  <td class="tc">\${e(r.cid)}</td>
                  <td class="tl">\${e(r.facName)}</td>
                  <td class="tc">\${e(r.country)}</td>
                  <td class="tc">\${e(r.status)}</td>
                  <td class="tc">\${flagHtml}</td>
                  <td class="tl">[\${r.suppliersCount}] \${e(r.suppliersText)}</td>
                </tr>\`;
              }).join('')}
            </tbody>
          </table>\`
        : \`<div class="empty-note">\${e(t.noRiskSmelters)}</div>\`;

      const buildDdActionGuideHtml = () => {
        if (!DATA.riskSmelters.length) return '';
        let hasActive = false;
        let hasRemoved = false;
        let hasUnmatched = false;
        const otherStatuses = [];

        DATA.riskSmelters.forEach(r => {
          const raw = String(r.status || '').trim();
          const low = raw.toLowerCase();
          if (!raw || raw === '-' || low === 'unmatched') {
            hasUnmatched = true;
          } else if (low === 'active') {
            hasActive = true;
          } else if (low === 'removed') {
            hasRemoved = true;
          } else if (low === 'conformant') {
            // Conformant rows appear only when flagged as SoC; no non-conformant DD action needed
          } else {
            if (!otherStatuses.includes(raw)) otherStatuses.push(raw);
          }
        });

        const items = [];
        if (hasActive) items.push({ label: 'Active', desc: t.ddActionActive });
        if (hasRemoved) items.push({ label: 'Removed', desc: t.ddActionRemoved });
        if (otherStatuses.length) items.push({ label: otherStatuses.join(' / '), desc: t.ddActionOther });
        if (hasUnmatched) items.push({ label: 'Unmatched', desc: t.ddActionUnmatched });

        if (!items.length) return '';
        if (forWord) {
          return \`<div style="margin-top:7pt; padding:6pt 8pt; border:1px solid #cbd5e1; background:#f8fafc; font-size:8.5pt; line-height:1.45; color:#334155;">
            <div style="font-size:8.8pt; font-weight:700; color:#0f172a; margin-bottom:3pt;">\${e(t.ddActionTitle)}</div>
            <ul style="margin:0; padding-left:14pt;">
              \${items.map(it => \`<li style="margin-bottom:2pt;"><strong>\${e(it.label)}:</strong> \${e(it.desc)}</li>\`).join('')}
            </ul>
          </div>\`;
        }
        return \`<div class="dd-action-box">
          <div class="dd-action-title">\${e(t.ddActionTitle)}</div>
          <ul class="dd-action-list">
            \${items.map(it => \`<li><strong>\${e(it.label)}:</strong> \${e(it.desc)}</li>\`).join('')}
          </ul>
        </div>\`;
      };

      const ddActionGuideHtml = buildDdActionGuideHtml();

      const metaLineText =
        e(t.project) + ': ' + e(m.projectName) +
        ' · ' + e(t.template) + ': ' + e(m.templateType) +
        ' · ' + e(t.status) + ': ' + e(m.projectStatus) +
        ' · ' + e(t.issued) + ': ' + e(m.issuedAt) + ' (KST)';

      const headerBlock = forWord
        ? \`<table style="width:100%; border-collapse:collapse; border-bottom:2px solid #16a34a; margin-bottom:14pt;">
            <tr>
              <td style="border:none; padding:0 0 8pt 0; vertical-align:middle;">
                <div style="font-size:10pt; font-weight:700; color:#16a34a;">a2MDS Workspace\${m.isDemo ? ' · ' + e(t.demoTag) : ''}</div>
                <div style="font-size:15pt; font-weight:700; color:#0f172a; margin-top:2pt;">\${e(t.reportTitle)}</div>
                <div style="font-size:9pt; color:#475569; margin-top:4pt;">\${metaLineText}</div>
              </td>
              <td style="border:none; padding:0 0 8pt 0; text-align:right; vertical-align:middle; white-space:nowrap;">
                <span style="display:inline-block; border-bottom:2pt solid #16a34a; padding-bottom:2pt; font-size:13pt; font-weight:700; color:#111827;"><span style="background:#16a34a; color:#ffffff; padding:1pt 4pt;">a2</span>&nbsp;MDS&nbsp;<span style="color:#16a34a;">Consulting</span></span>
              </td>
            </tr>
          </table>\`
        : \`<div class="rpt-header">
            <div>
              <div class="rpt-brand">a2MDS Workspace\${m.isDemo ? ' · ' + e(t.demoTag) : ''}</div>
              <h1 class="rpt-title">\${e(t.reportTitle)}</h1>
              <div class="rpt-meta-row">\${metaLineText}</div>
            </div>
            <div class="rpt-meta-right">
              <div class="brand-logo-box"><span class="brand-logo-badge">a2</span>MDS<span class="brand-logo-text-green">Consulting</span></div>
            </div>
          </div>\`;

      const kpiBlock = forWord
        ? \`<table style="width:100%; border-collapse:separate; border-spacing:6px 0; margin:0 -6px 16pt -6px;">
            <tr>
              <td style="width:25%; border:1px solid #cbd5e1; background:#f8fafc; padding:8px; vertical-align:top;">
                <div style="font-size:9.5px; color:#64748b; font-weight:600;">\${e(t.kpiSurvey)}</div>
                <div style="font-size:15px; font-weight:700; color:#0f172a; margin-top:3px;">\${k.responseRate}%</div>
                <div style="font-size:9.5px; color:#475569; margin-top:3px;">\${e(t.submitted)}: \${k.submittedCount} · \${e(t.pending)}: \${k.pendingCount}</div>
              </td>
              <td style="width:25%; border:1px solid #cbd5e1; background:#f8fafc; padding:8px; vertical-align:top;">
                <div style="font-size:9.5px; color:#64748b; font-weight:600;">\${e(t.kpiSmelters)}</div>
                <div style="font-size:15px; font-weight:700; color:#0f172a; margin-top:3px;">\${k.uniqueSmeltersCount}</div>
                <div style="font-size:9.5px; color:#475569; margin-top:3px;">\${e(t.conformant)}: \${k.confCount} · \${e(t.active)}: \${k.activeCount}<br>\${e(t.otherNonConf)}: \${k.nonConfCount}</div>
              </td>
              <td style="width:25%; border:1px solid #cbd5e1; background:#f8fafc; padding:8px; vertical-align:top;">
                <div style="font-size:9.5px; color:#64748b; font-weight:600;">\${e(t.kpiRisk)}</div>
                <div style="font-size:14px; font-weight:700; color:#0f172a; margin-top:3px;">\${e(t.socs)}: \${k.socCount}</div>
                <div style="font-size:9.5px; color:#475569; margin-top:3px;">\${e(t.cahra)}: \${k.cahraRiskCount}</div>
              </td>
              <td style="width:25%; border:1px solid #cbd5e1; background:#f8fafc; padding:8px; vertical-align:top;">
                <div style="font-size:9.5px; color:#64748b; font-weight:600;">\${e(t.kpiQuality)}</div>
                <div style="font-size:15px; font-weight:700; color:#0f172a; margin-top:3px;">\${k.qualityOkSuppliers}</div>
                <div style="font-size:9.5px; color:#475569; margin-top:3px;">\${e(t.passed)}: \${k.qualityOkSuppliers} · \${e(t.warning)}: \${k.qualityWarnSuppliers}</div>
              </td>
            </tr>
          </table>\`
        : \`<div class="kpi-grid">
            <div class="kpi-card">
              <div class="kpi-label">\${e(t.kpiSurvey)}</div>
              <div class="kpi-value">\${k.responseRate}%</div>
              <div class="kpi-sub">\${e(t.submitted)}: \${k.submittedCount} · \${e(t.pending)}: \${k.pendingCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">\${e(t.kpiSmelters)}</div>
              <div class="kpi-value">\${k.uniqueSmeltersCount}</div>
              <div class="kpi-sub">\${e(t.conformant)}: \${k.confCount} · \${e(t.active)}: \${k.activeCount}<br>\${e(t.otherNonConf)}: \${k.nonConfCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">\${e(t.kpiRisk)}</div>
              <div class="kpi-value">\${e(t.socs)}: \${k.socCount}</div>
              <div class="kpi-sub">\${e(t.cahra)}: \${k.cahraRiskCount}</div>
            </div>
            <div class="kpi-card">
              <div class="kpi-label">\${e(t.kpiQuality)}</div>
              <div class="kpi-value">\${k.qualityOkSuppliers}</div>
              <div class="kpi-sub">\${e(t.passed)}: \${k.qualityOkSuppliers} · \${e(t.warning)}: \${k.qualityWarnSuppliers}</div>
            </div>
          </div>\`;

      const footerBlock = forWord
        ? \`<div style="border-top:1px solid #cbd5e1; margin-top:18pt; padding-top:7pt; text-align:center; font-size:9pt; color:#64748b;">\${e(t.footerLeft)}</div>\`
        : \`<div class="rpt-footer">\${e(t.footerLeft)}</div>\`;

      return \`
        \${headerBlock}
        \${kpiBlock}

        <div class="section-block">
          <h2 class="section-title">\${e(t.sec1)}</h2>
          \${metalTableHtml}
        </div>

        <div class="section-block">
          <h2 class="section-title">\${e(t.sec2)} (\${DATA.supplierRows.length})</h2>
          \${supplierTableHtml}
        </div>

        <div class="section-block">
          <h2 class="section-title">\${e(t.sec3)} (\${DATA.riskSmelters.length})</h2>
          \${riskTableHtml}
          \${ddActionGuideHtml}
        </div>

        \${footerBlock}
      \`;
    }

    function render() {
      const t = I18N[currentLang];
      document.getElementById('tbTitle').textContent = t.tbTitle;
      document.getElementById('btnPrintPdf').textContent = t.btnPrint;
      document.getElementById('btnDownloadWord').textContent = t.btnWord;
      document.getElementById('reportRoot').innerHTML = buildBodyInnerHtml(false);
    }

    function downloadWord() {
      const wordBody = buildBodyInnerHtml(true);
      const wordDoc = \`<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word" xmlns="http://www.w3.org/TR/REC-html40">
<head>
  <meta charset="UTF-8">
  <style>
    @page Section1 { size: 210mm 297mm; margin: 12mm 12mm 12mm 12mm; }
    div.Section1 { page: Section1; }
    body, table, th, td, div, span, li, h2 {
      font-family: 'Pretendard', 'Malgun Gothic', Arial, sans-serif;
      color: #1e293b;
    }
    .section-block { margin-bottom: 18pt; }
    .section-title { font-size: 11.5pt; font-weight: 700; color: #0f172a; border-left: 3pt solid #16a34a; padding-left: 6pt; margin: 12pt 0 6pt 0; }
    table.rpt-table { width: 100%; border-collapse: collapse; font-size: 8.5pt; }
    table.rpt-table th { background: #f1f5f9; color: #334155; font-weight: 600; text-align: center; padding: 4pt; border: 1px solid #cbd5e1; }
    table.rpt-table td { padding: 3.5pt 4pt; border: 1px solid #e2e8f0; vertical-align: top; font-weight: 400; }
    .tc { text-align: center; }
    .tl { text-align: left; }
    .muted { color: #64748b; }
    .sub-line { font-size: 7.5pt; color: #64748b; }
    .issue-list { margin: 0; padding-left: 14pt; }
    .empty-note { font-size: 9pt; color: #475569; background: #f8fafc; border: 1px solid #e2e8f0; padding: 6pt; }
  </style>
</head>
<body><div class="Section1">\${wordBody}</div></body>
</html>\`;

      const cleanName = String(DATA.meta.projectName || 'Report').replace(/[^a-zA-Z0-9가-힣_-]/g, '_');
      const fileName = cleanName + '_Summary_Report_' + currentLang.toUpperCase() + '_' + String(DATA.meta.issuedAt || '').replace(/-/g, '') + '.doc';
      const blob = new Blob(['\\ufeff' + wordDoc], { type: 'application/msword;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = fileName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    }

    render();
  </script>
</body>
</html>`;
  }

  return {
    openProjectSummaryReport
  };
})();
